#!/usr/bin/env node
// Converts Hack's full-fidelity parser tests into tree-sitter corpus tests.
//
//   bash script/fetch-suites.sh && npm run corpus
//
// Every input of hphp/hack/test/full_fidelity/cases (MIT licensed, fetched at
// the pinned hhvm commit) becomes a test in test/corpus/full-fidelity-*.txt:
//
// - an input that Hack's parser accepts gets its expected tree
//   (*.php.json.exp), mapped with the naming rules of script/hh-tree.mjs,
//   with comments placed where tree-sitter puts extras (in the smallest node
//   that has tokens on both sides of them). hh's parser accepts an input when
//   its tree has no `error` node and no skipped tokens and its expected errors
//   (*.php.errors.exp) have none that leaves the tree incomplete
//   (script/hh-oracle.mjs): errors of hh's later checks do not count;
// - any other input becomes an `:error` test: the parse must have an error.
//
// Inputs listed in script/known-differences.txt are left out.
//
// With hh_parse on PATH, the synthetic inputs of test/repros (written for this
// repository) also become test/corpus/repros.txt, with hh_parse's trees.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {damaged, HH_FLAGS, hasHhParse, HH_PARSE, incomplete} from './hh-oracle.mjs';

import {loadKnownDifferences} from './compare.mjs';
import {DELIMITED} from './list-slots.mjs';
import {SCHEMA, ROOT} from './hh-tree.mjs';
import {HHVM, walk} from './suites.mjs';

const CASES = path.join(HHVM, 'hphp/hack/test/full_fidelity/cases');
const OUT = path.join(ROOT, 'test/corpus');
const VARIABLE_TOKENS = new Set(SCHEMA.variableTokens.filter(t => t !== 'end_of_file'));
const COMMENTS = new Set(SCHEMA.trivia.filter(t => !['whitespace', 'end_of_line', 'extra_token_error'].includes(t)));

// The mapped tree with its tokens: {kind, field, children, named} for nodes,
// {token: true, named, kind, field, start, end, leading, trailing} for tokens.
function buildTree(json) {
  const visit = (node, field, out) => {
    // The expected trees leave out missing children.
    if (node === undefined) return;
    switch (node.kind) {
      case 'missing':
        return;
      case 'list': {
        // A `list` node with the list's field; the script's end_of_file
        // follows it.
        const entry = {kind: 'list', field, children: [], named: true};
        const after = [];
        for (const el of node.elements) visit(el, null, el.kind === 'end_of_file' ? after : entry.children);
        if (entry.children.length) out.push(entry);
        out.push(...after);
        return;
      }
      case 'list_item':
        visit(node.list_item, null, out);
        visit(node.list_separator, null, out);
        return;
      case 'token': {
        const t = node.token;
        const start = t.offset + t.leading_width;
        const named = VARIABLE_TOKENS.has(t.kind);
        out.push({token: true, named, kind: t.kind, field, start, end: start + t.width,
          leading: t.leading, trailing: t.trailing});
        return;
      }
      case 'end_of_file':
        // Left out by tree-sitter-hack; its token stays for comment placement.
        visit(node.end_of_file_token, field, out);
        return;
      default: {
        const spec = SCHEMA.kinds[node.kind];
        const entry = {kind: node.kind, field, children: [], named: true};
        const delimited = DELIMITED.get(node.kind);
        for (let i = 0; i < spec.fields.length; i++) {
          const f = spec.fields[i];
          const slot = delimited?.get(f);
          if (slot) {
            // A delimited list takes the tokens around it (script/list-slots.mjs).
            const list = {kind: 'list', field: slot.field, children: [], named: true};
            for (const g of [slot.open, slot.field, ...slot.inside, slot.close]) {
              const child = node[`${spec.prefix}_${g}`];
              if (child === undefined) continue;
              if (g !== slot.field) visit(child, g === 'ellipsis_type' ? g : null, list.children);
              else if (child.kind === 'list') for (const el of child.elements) visit(el, null, list.children);
              else visit(child, null, list.children);
            }
            if (list.children.length) entry.children.push(list);
            i += 2 + slot.inside.length;
            continue;
          }
          const child = node[`${spec.prefix}_${f}`];
          if (child !== undefined) visit(child, f, entry.children);
        }
        if (entry.children.length) out.push(entry);
      }
    }
  };
  const out = [];
  visit(json, null, out);
  return out[0];
}

// Places the comments of the tree as children of the smallest node with
// tokens on both sides, as tree-sitter does with extras.
function placeComments(root) {
  const tokens = [];
  const parent = new Map();
  const visit = node => {
    if (node.token) {
      tokens.push(node);
      return;
    }
    for (const c of node.children) {
      parent.set(c, node);
      visit(c);
    }
  };
  visit(root);
  const ancestors = n => {
    const out = [];
    for (let p = parent.get(n); p; p = parent.get(p)) out.push(p);
    return out;
  };
  const place = (comment, before, after) => {
    let lca = root;
    if (before && after) {
      const up = new Set(ancestors(before));
      lca = ancestors(after).find(a => up.has(a)) ?? root;
    }
    const node = {comment: true, kind: comment.kind, start: comment.offset};
    const startOf = n => (n.token || n.comment ? n.start : startOf(n.children[0]));
    const i = lca.children.findIndex(c => startOf(c) > node.start);
    lca.children.splice(i < 0 ? lca.children.length : i, 0, node);
  };
  tokens.forEach((t, i) => {
    for (const trivia of t.leading) if (COMMENTS.has(trivia.kind)) place(trivia, tokens[i - 1], t);
    for (const trivia of t.trailing) if (COMMENTS.has(trivia.kind)) place(trivia, t, tokens[i + 1]);
  });
}

// The tree as tree-sitter prints it in tests: named nodes and fields.
function sexp(node, indent = 0) {
  const pad = '  '.repeat(indent);
  const head = node.field ? `${node.field}: ` : '';
  if (node.comment) return `${pad}(${node.kind})`;
  if (node.token) return `${pad}${head}(${node.kind})`;
  const kids = node.children.filter(c => c.named || c.comment).map(c => sexp(c, indent + 1));
  return kids.length ? `${pad}${head}(${node.kind}\n${kids.join('\n')})` : `${pad}${head}(${node.kind})`;
}

function delimiters(input) {
  // Inputs with lines of === or --- need a suffix on the delimiters.
  return /^(===|---)/m.test(input) ? '|||' : '';
}

function corpusTest(name, input, tree, error) {
  const suffix = delimiters(input);
  const bar = '='.repeat(72) + suffix;
  const body = `${input}${input.endsWith('\n') ? '' : '\n'}---${suffix}\n\n`;
  if (error) return `${bar}\n${name}\n:error\n${bar}\n${body}`;
  placeComments(tree);
  return `${bar}\n${name}\n${bar}\n${body}${sexp(tree)}\n`;
}

function repros() {
  const dir = path.join(ROOT, 'test/repros');
  const tests = [];
  for (const file of fs.readdirSync(dir).filter(f => /\.(php|hack)$/.test(f)).sort()) {
    const out = execFileSync(HH_PARSE, [...HH_FLAGS, path.join(dir, file)], {encoding: 'latin1'});
    const lines = out.split('\n').filter(Boolean);
    const json = lines.pop();
    if (damaged(JSON.parse(json)) || lines.some(incomplete)) {
      throw new Error(`hh's parser rejects test/repros/${file}: ${lines.find(incomplete) ?? 'error node'}`);
    }
    const input = fs.readFileSync(path.join(dir, file), 'latin1');
    tests.push(corpusTest(file.replace(/\.php$/, ''), input, buildTree(JSON.parse(json)), false));
  }
  fs.writeFileSync(path.join(OUT, 'repros.txt'), tests.join('\n'), 'latin1');
  console.log(`${tests.length} tests from test/repros`);
}

function main() {
  if (!fs.existsSync(CASES)) {
    console.error(`missing ${CASES}; run bash script/fetch-suites.sh`);
    process.exit(1);
  }
  const known = loadKnownDifferences();
  let checked = 0;
  const groups = new Map();
  let valid = 0;
  let errors = 0;
  let skipped = 0;
  for (const file of walk(CASES, p => p.endsWith('.php')).sort()) {
    const rel = path.relative(CASES, file);
    const name = path.relative(HHVM, file);
    if (known.has(name)) {
      skipped++;
      continue;
    }
    const jsonFile = `${file}.json.exp`;
    const errorsFile = `${file}.errors.exp`;
    if (!fs.existsSync(jsonFile)) {
      skipped++;
      continue;
    }
    const input = fs.readFileSync(file, 'latin1');
    // Some expected trees follow the errors they have.
    const jsonText = fs.readFileSync(jsonFile, 'utf8');
    const json = JSON.parse(jsonText.slice(jsonText.search(/^\{/m)));
    const hhErrors = fs.existsSync(errorsFile)
      ? fs.readFileSync(errorsFile, 'utf8').split('\n').filter(l => l.trim() && !l.startsWith(' ')) : [];
    const hasErrors = damaged(json) || hhErrors.some(incomplete);
    if (hasErrors) errors++;
    else valid++;
    if (!hasErrors && hhErrors.length) checked++;
    const test = corpusTest(rel, input, hasErrors ? null : buildTree(json), hasErrors);
    const group = rel.includes(path.sep) ? rel.split(path.sep)[0] : 'cases';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(test);
  }
  fs.mkdirSync(OUT, {recursive: true});
  for (const f of fs.readdirSync(OUT)) if (f.startsWith('full-fidelity-')) fs.unlinkSync(path.join(OUT, f));
  for (const [group, tests] of groups) {
    fs.writeFileSync(path.join(OUT, `full-fidelity-${group}.txt`), tests.join('\n'), 'latin1');
  }
  console.log(`${valid} tests with trees (${checked} with errors of hh's checks), ${errors} error tests, ` +
    `${skipped} inputs left out, ${groups.size} files`);
  if (hasHhParse()) repros();
  else console.log('hh_parse not found: test/corpus/repros.txt left as it is');
}

main();
