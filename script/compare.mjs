#!/usr/bin/env node
// Compares tree-sitter-hack trees with the trees of Hack's own parser.
//
//   npm run compare                          # every suite present
//   npm run compare -- --suite hack-test     # one suite (repeatable)
//   npm run compare -- --json                # machine-readable output
//   npm run compare -- --max-errors 20       # print at most 20 mismatches
//   npm run compare -- --snapshots           # expected trees from test/snapshots
//   npm run compare -- --filter typecheck/   # inputs whose name contains this
//
// Suites (script/suites.mjs): hack-test (hphp/hack/test, MIT) and hphp-test
// (hphp/test, local only), fetched by script/fetch-suites.sh.
//
// For every input that hh_parse accepts (no errors with --full-fidelity-errors
// --allow-unstable-features), hh_parse's JSON tree is mapped to the tree that
// tree-sitter-hack should produce (script/hh-tree.mjs) and compared with the
// actual tree: node kinds, byte ranges and field names. Anonymous tokens and
// comments are not compared. An ERROR or MISSING node is a mismatch too.
//
// Without hh_parse (or with --snapshots), the expected trees of hack-test come
// from test/snapshots (script/snapshots.mjs).
//
// Exits with status 1 when any input mismatches, except the inputs listed with
// a reason in script/known-differences.txt.

import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

import {hasHhParse, oracle} from './hh-oracle.mjs';
import {SCHEMA} from './hh-tree.mjs';
import {loadSnapshots} from './snapshots.mjs';
import {ROOT, SUITE_DIRS, readInput, suiteExists, suiteInputs} from './suites.mjs';

const require = createRequire(import.meta.url);
const Parser = require('tree-sitter');

const TRIVIA = new Set(SCHEMA.trivia);

function parseArgs(argv) {
  const opts = {suites: [], json: false, maxErrors: 200, color: process.stdout.isTTY, snapshots: false, filter: null};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => (a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[++i]);
    if (a === '--suite' || a.startsWith('--suite=')) opts.suites.push(value());
    else if (a === '--json') opts.json = true;
    else if (a === '--max-errors' || a.startsWith('--max-errors=')) opts.maxErrors = Number(value());
    else if (a === '--filter' || a.startsWith('--filter=')) opts.filter = value();
    else if (a === '--snapshots') opts.snapshots = true;
    else if (a === '--no-color') opts.color = false;
    else if (a === '--help' || a === '-h') {
      console.log('usage: npm run compare -- [--suite NAME]... [--json] [--max-errors N] [--snapshots] [--filter TEXT]');
      console.log(`suites: ${Object.keys(SUITE_DIRS).join(', ')}`);
      process.exit(0);
    } else {
      console.error(`unknown argument: ${a}`);
      process.exit(2);
    }
  }
  for (const s of opts.suites) {
    if (!(s in SUITE_DIRS)) {
      console.error(`unknown suite: ${s} (suites: ${Object.keys(SUITE_DIRS).join(', ')})`);
      process.exit(2);
    }
  }
  if (opts.suites.length === 0) opts.suites = Object.keys(SUITE_DIRS).filter(suiteExists);
  return opts;
}

async function loadLanguage() {
  const mod = await import(path.join(ROOT, 'bindings/node/index.js'));
  return mod.default ?? mod;
}

// The named nodes of a tree-sitter tree, without comments: a preorder list of
// {kind, start, end, field, parent}. ERROR and MISSING nodes are kept.
export function actualNodes(tree) {
  const out = [];
  const cursor = tree.walk();
  const visit = parent => {
    const kind = cursor.nodeType;
    const missing = cursor.nodeIsMissing;
    let self = parent;
    if ((cursor.nodeIsNamed || missing) && !TRIVIA.has(kind)) {
      out.push({kind: missing ? `MISSING ${kind}` : kind, start: cursor.startIndex, end: cursor.endIndex,
        field: cursor.currentFieldName ?? null, parent});
      self = out.length - 1;
    }
    if (cursor.gotoFirstChild()) {
      do visit(self); while (cursor.gotoNextSibling());
      cursor.gotoParent();
    }
  };
  visit(-1);
  return out;
}

function pathOf(nodes, i) {
  const parts = [];
  for (let j = i; j >= 0; j = nodes[j].parent) parts.push(nodes[j].kind);
  return parts.reverse().join(' > ');
}

// Matches expected and actual nodes by kind and range; reports unmatched
// nodes on both sides and field differences of matched ones.
export function diff(expected, actual) {
  const key = n => `${n.kind}\u0000${n.start}\u0000${n.end}`;
  const pool = new Map();
  actual.forEach((n, i) => {
    const k = key(n);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(i);
  });
  const matchedActual = new Set();
  const mismatches = [];
  expected.forEach((n, i) => {
    const list = pool.get(key(n));
    if (list && list.length) {
      const j = list.shift();
      matchedActual.add(j);
      const a = actual[j];
      if (n.field !== a.field) {
        mismatches.push({type: 'field', kind: n.kind, start: n.start, end: n.end,
          expected: n.field, actual: a.field, expectedPath: pathOf(expected, i), actualPath: pathOf(actual, j)});
      }
    } else {
      mismatches.push({type: 'missing', kind: n.kind, start: n.start, end: n.end, field: n.field,
        expectedPath: pathOf(expected, i)});
    }
  });
  actual.forEach((n, j) => {
    if (!matchedActual.has(j)) {
      const type = n.kind === 'ERROR' ? 'error' : n.kind.startsWith('MISSING ') ? 'missing-node' : 'unexpected';
      mismatches.push({type, kind: n.kind, start: n.start, end: n.end, field: n.field,
        actualPath: pathOf(actual, j)});
    }
  });
  mismatches.sort((a, b) => a.start - b.start || b.end - a.end);
  return mismatches;
}

function lineCol(text, offset) {
  let line = 1;
  let last = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i + 1;
    }
  }
  return {line, col: offset - last + 1, lineStart: last};
}

function excerpt(text, start, end) {
  const {line, col, lineStart} = lineCol(text, start);
  let lineEnd = text.indexOf('\n', lineStart);
  if (lineEnd < 0) lineEnd = text.length;
  const src = text.slice(lineStart, lineEnd);
  const width = Math.max(1, Math.min(end, lineEnd) - Math.max(start, 0));
  const gutter = String(line).length;
  return `${' '.repeat(gutter)} |\n${line} | ${src.slice(0, 160)}\n${' '.repeat(gutter)} | ` +
    `${' '.repeat(Math.max(0, Math.min(col - 1, 160)))}${'^'.repeat(Math.min(width, 80))}`;
}

function describe(m) {
  const range = `[${m.start}, ${m.end})`;
  if (m.type === 'field') return `field      ${m.kind} ${range}: expected field \`${m.expected}\`, got \`${m.actual}\``;
  if (m.type === 'missing') return `missing    ${m.kind} ${range}${m.field ? ` (field \`${m.field}\`)` : ''}`;
  if (m.type === 'error') return `error      ERROR ${range}`;
  if (m.type === 'missing-node') return `inserted   ${m.kind} ${range}`;
  return `unexpected ${m.kind} ${range}${m.field ? ` (field \`${m.field}\`)` : ''}`;
}

export function loadKnownDifferences() {
  const known = new Map();
  const file = path.join(ROOT, 'script/known-differences.txt');
  if (!fs.existsSync(file)) return known;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('#');
    known.set((i < 0 ? t : t.slice(0, i)).trim(), i < 0 ? '' : t.slice(i + 1).trim());
  }
  return known;
}

// The expected result of every input: {valid, nodes} from hh_parse, or from
// the snapshots (inputs without a snapshot are invalid or unknown).
async function expectedTrees(suite, inputs, opts) {
  if (!opts.snapshots && hasHhParse()) {
    return oracle(inputs.map(i => i.file), {progress: !opts.json});
  }
  if (suite !== 'hack-test') throw new Error(`suite ${suite} needs hh_parse`);
  const snapshots = loadSnapshots();
  return inputs.map(input => {
    const snap = snapshots.get(input.name);
    if (!snap) return {valid: false, errors: ['no snapshot'], nodes: null};
    if (snap.sha1 !== snapshots.hash(input.file)) return {valid: false, errors: ['snapshot is stale'], nodes: null, stale: true};
    return {valid: true, errors: snap.checked ? ['(checks)'] : [], nodes: snap.nodes};
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const known = loadKnownDifferences();
  const stillKnown = new Set();
  const compared = new Set();
  const parser = new Parser();
  parser.setLanguage(await loadLanguage());
  const summary = [];
  const files = [];
  let printed = 0;
  const c = opts.color ? {red: s => `\x1b[31m${s}\x1b[0m`, dim: s => `\x1b[2m${s}\x1b[0m`, bold: s => `\x1b[1m${s}\x1b[0m`}
    : {red: s => s, dim: s => s, bold: s => s};

  for (const suite of opts.suites) {
    let inputs = suiteInputs(suite);
    if (opts.filter) inputs = inputs.filter(i => i.name.includes(opts.filter));
    const stats = {suite, inputs: inputs.length, compared: 0, matched: 0, mismatched: 0, withErrors: 0, known: 0,
      rejected: 0, stale: 0, checked: 0, kinds: new Map()};
    const expectedAll = await expectedTrees(suite, inputs, opts);
    for (let n = 0; n < inputs.length; n++) {
      const input = inputs[n];
      const expected = expectedAll[n];
      if (!expected.valid) {
        stats.rejected++;
        if (expected.stale) stats.stale++;
        continue;
      }
      stats.compared++;
      compared.add(input.name);
      if (expected.errors?.length) stats.checked++;
      const source = readInput(input.file);
      const tree = parser.parse(source, undefined, {bufferSize: Math.max(32 * 1024, source.length * 2 + 16)});
      const mismatches = diff(expected.nodes, actualNodes(tree));
      if (mismatches.length === 0) {
        stats.matched++;
        continue;
      }
      if (known.has(input.name)) {
        stats.known++;
        stillKnown.add(input.name);
        continue;
      }
      stats.mismatched++;
      if (mismatches.some(m => m.type === 'error' || m.type === 'missing-node')) stats.withErrors++;
      for (const m of mismatches) {
        const k = `${m.type} ${m.kind}`;
        stats.kinds.set(k, (stats.kinds.get(k) ?? 0) + 1);
      }
      files.push({suite, name: input.name, mismatches});
      if (!opts.json && printed < opts.maxErrors) {
        console.log(c.bold(`${input.name}`));
        for (const m of mismatches) {
          if (printed >= opts.maxErrors) break;
          printed++;
          const {line, col} = lineCol(source, m.start);
          console.log(`  ${line}:${col}  ${c.red(describe(m))}`);
          if (m.expectedPath) console.log(c.dim(`      expected: ${m.expectedPath}`));
          if (m.actualPath) console.log(c.dim(`      actual:   ${m.actualPath}`));
          console.log(excerpt(source, m.start, m.end).split('\n').map(l => `      ${l}`).join('\n'));
        }
        console.log();
      }
    }
    summary.push(stats);
  }

  const ran = opts.suites.map(s => SUITE_DIRS[s] + '/');
  // Known differences that were compared and match now (an input that hh's
  // parser rejects is not compared: it is in the list for the corpus).
  const fixed = opts.filter ? [] : [...known.keys()].filter(k => compared.has(k) && !stillKnown.has(k) &&
    ran.some(r => k.startsWith(r)));
  if (opts.json) {
    console.log(JSON.stringify({
      summary: summary.map(s => ({...s, kinds: Object.fromEntries(s.kinds)})),
      files,
      knownDifferences: [...stillKnown].map(k => ({file: k, reason: known.get(k)})),
      fixed,
    }, null, 2));
  } else {
    const total = files.reduce((n, f) => n + f.mismatches.length, 0);
    if (printed < total) console.log(c.dim(`(${total - printed} more mismatches not shown; use --max-errors)\n`));
    if (stillKnown.size) {
      console.log('Known differences (script/known-differences.txt):');
      for (const k of stillKnown) console.log(`  ${k} -- ${known.get(k)}`);
      console.log();
    }
    if (fixed.length) {
      console.log(c.red('Known differences that match now (remove them from script/known-differences.txt):'));
      for (const k of fixed) console.log(`  ${k}`);
      console.log();
    }
    console.log('| Suite | Inputs | hh\'s parser accepts | of which hh\'s checks reject | Matched | Mismatched | ' +
      'With ERROR/MISSING | Known differences | Top mismatch kinds |');
    console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
    for (const s of summary) {
      const top = [...s.kinds].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} (${n})`).join(', ');
      console.log(`| ${s.suite} | ${s.inputs} | ${s.compared} | ${s.checked} | ${s.matched} | ${s.mismatched} | ${s.withErrors} | ` +
        `${s.known} | ${top || '-'} |`);
    }
  }
  // Not process.exit(): it would cut off output piped to another process.
  process.exitCode = summary.some(s => s.mismatched > 0 || s.stale > 0) || fixed.length > 0 ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
