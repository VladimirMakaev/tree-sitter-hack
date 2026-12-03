#!/usr/bin/env node
// Generated snippets: every reading of `<` (type arguments or comparison),
// every keyword in every position where Hack may read it as a name, and
// `++`/`--` and assignments in every expression position.
//
//   npm run generated                 # check every snippet
//   npm run generated -- --json       # machine-readable result
//   npm run generated -- --list       # print the snippets
//   npm run generated -- --update     # recompute test/generated.json.gz (needs hh_parse)
//
// The snippets are synthetic and deterministic: receivers, type argument
// lists, continuations and contexts around `<` (every pair of forms, plus a
// fixed-seed sample of combinations), each keyword of Hack in about twenty
// name positions, and each update and assignment form in each operator and
// statement position. test/generated.json.gz records, for each snippet,
// hh_parse's verdict and mapped tree (script/hh-tree.mjs). A snippet that hh
// accepts must parse to the same tree (kinds, ranges and fields); a snippet
// that hh rejects is counted, and must not crash. The exit code is non-zero
// on any difference.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';

import {actualNodes, diff} from './compare.mjs';
import {ROOT} from './hh-tree.mjs';

const require = createRequire(import.meta.url);
const Parser = require('tree-sitter');
const EXPECTED = path.join(ROOT, 'test/generated.json.gz');

// --- The `<` snippets -------------------------------------------------------

// What may come before `<`: names, members and scope resolutions take type
// arguments; variables and literals do not.
const RECEIVERS = [
  'f', '\\f', 'A\\f', 'namespace\\f', '$o->m', '$o?->m', 'C::m', 'self::m', 'static::m', 'parent::m',
  'vec', 'dict', 'keyset', '$o->m()->n', 'C::m()->n', 'C<int>::m', '$x', '1', 'FOO', '(f)',
];

// Type argument lists, each the text between `<` and `>`.
const TYPES = [
  'int', 'T', 'int, string', 'int,', '', '?int', '~int', 'vec<int>', 'C<D<int>>', 'C<D<E<int>>>',
  'dict<string, vec<int>>', "shape('a' => int)", "shape('a' => int, ...)", '(int, string)',
  '(function(int): void)', '(function(int $x)[]: void)', 'this::T', 'C::T', '\\A\\B', ':x:y-z',
  '<<__Soft>> int', 'classname<C>', 'C with { type T = int }', '(int | string)', 'keyset<arraykey>',
  'reify T', '_', 'mixed...', '1', '$y', 'int > 0',
];

// What follows the closing `>`.
const CONTINUATIONS = ['(1)', '()', '', '::f()', ' { 1 }', '[0]', ' > 0', ' + 1', '->p', ' |> $$'];

// Where the expression appears; `X` stands for it.
const CONTEXTS = [
  '$r = X;', 'f(X);', 'return X;', '$r = vec[X];', '$r = $a ? X : 0;', 'if (X) {}', '$r = (X);', 'echo X, 1;',
];

// Comparisons and lookalikes, as whole expressions.
const COMPARISONS = [
  '$a < $b', '$a < $b > $c', 'A < B', 'A < B > C', 'A < 1', 'A < 1 > 2', 'f(a < b, c > d)', 'f($a < $b, $c > $d)',
  '$a << $b', '$a <= $b', '$a <=> $b', 'A <= B', 'A << B', 'A<B>> 1', '$a < -1', 'C::X < 2', '$o->p < 2',
  '$o->p < $q', 'f() < 1', 'A < B && C > D', '$x < vec[1]', 'C::m<int>() < 1',
];

// A fixed-seed generator for the sample of combinations.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function lessThanSnippets() {
  const out = new Set();
  const wrap = (context, expr) => `function g(): void { ${context.replace('X', expr)} }`;
  for (const r of RECEIVERS) for (const t of TYPES) out.add(wrap(CONTEXTS[0], `${r}<${t}>(1)`));
  for (const r of RECEIVERS) for (const c of CONTINUATIONS) out.add(wrap(CONTEXTS[0], `${r}<int>${c}`));
  for (const t of TYPES) for (const c of CONTINUATIONS) out.add(wrap(CONTEXTS[0], `f<${t}>${c}`));
  for (const x of CONTEXTS) {
    for (const r of RECEIVERS) out.add(wrap(x, `${r}<int>()`));
    for (const c of CONTINUATIONS) out.add(wrap(x, `f<int>${c}`));
    for (const e of COMPARISONS) out.add(wrap(x, e));
  }
  const rand = random(20261203);
  const pick = list => list[Math.floor(rand() * list.length)];
  for (let i = 0; i < 1500; i++) out.add(wrap(pick(CONTEXTS), `${pick(RECEIVERS)}<${pick(TYPES)}>${pick(CONTINUATIONS)}`));
  return [...out];
}

// --- The keyword snippets ---------------------------------------------------

const KEYWORDS = [
  'abstract', 'arraykey', 'as', 'async', 'attribute', 'await', 'binary', 'bool', 'boolean', 'break', 'case',
  'catch', 'category', 'children', 'class', 'classname', 'clone', 'concurrent', 'const', '__construct',
  'continue', 'ctx', 'darray', 'default', 'delay', 'dict', 'do', 'double', 'echo', 'else', 'empty', 'endif',
  'enum', 'eval', 'extends', 'fallthrough', 'false', 'file', 'final', 'finally', 'float', 'for', 'foreach',
  'function', 'global', 'if', 'implements', 'include', 'include_once', 'inout', 'instanceof', 'insteadof',
  'int', 'integer', 'interface', 'is', 'isset', 'keyset', 'lateinit', 'list', 'match', 'mixed', 'module',
  'named', 'nameof', 'namespace', 'new', 'newctx', 'newtype', 'noreturn', 'null', 'num', 'parent', 'print',
  'private', 'protected', 'public', 'real', 'reify', 'require', 'require_once', 'required', 'resource',
  'return', 'self', 'shape', 'static', 'string', 'super', 'switch', 'this', 'throw', 'trait', 'true', 'try',
  'tuple', 'type', 'unset', 'use', 'using', 'var', 'varray', 'vec', 'void', 'with', 'where', 'while', 'xhp',
  'yield', 'readonly', 'internal', 'package', 'let', 'optional', 'absent', 'NULL', 'True',
];

// Positions of a name; `K` stands for the keyword.
const POSITIONS = [
  'function g(C $x): void { $x->K; }',
  'function g(C $x): void { $x->K(); }',
  'function g(?C $x): void { $x?->K(); }',
  'function g(): void { C::K; }',
  'function g(): void { C::K(); }',
  'class C { public function K(): void {} }',
  'class C { const int K = 1; }',
  'class C { const K = 1; }',
  'abstract class C { abstract const type K; }',
  'enum E: int { K = 1; }',
  'enum class E: int { int K = 1; }',
  'function g(): void { E#K; }',
  'const int K = 1;',
  'function K(): void {}',
  'class K {}',
  'function g(): void { K(1); }',
  'function g(): void { $x = K; }',
  'function g(): void { f(K = 1); }',
  'function g<K>(): void {}',
  '<<K>> function g(): void {}',
  'function g(): void { new K(); }',
  'function g(mixed $x): void { $x is K; }',
  'type K = int;',
  'namespace K;',
  'use K;',
  'function g(): void { $x = <x K="a" />; }',
  'class :x { attribute int K; }',
  'function g(): void { $x = shape(\'a\' => 1); $x[K]; }',
  'function g(): void { $x = "{$y->K}"; }',
  'function g(): void { A\\K(); }',
  // Interpolation in strings and heredocs.
  'function g(C $x): string { return "a $x->K b"; }',
  'function g(C $x): string { return "($x->K)"; }',
  'function g(dict<string, string> $a): string { return "a=$a[K]&b"; }',
  'function g(C $x): string { return "{$x->K}s"; }',
  'function g(): string { return "${K}"; }',
  'function g(C $x, dict<string, string> $a): string {\n  return <<<EOT\n$x->K $a[K]\nEOT;\n}',
  'function g(C $x): string {\n  return <<<EOT\n{$x->K}\nEOT;\n}',
];

// --- `++`, `--` and assignments -----------------------------------------------

// Updates and assignments, as expressions; `V` is the operand.
const UPDATES = [
  'V++', 'V--', '++V', '--V', 'V++ + 1', 'V-- - 1', '1 + ++V', '1 - --V', 'V++ - -1', '- -V', '-V++', '!V--',
  '+ +V', 'V+++V', 'V---V', 'V = 1', 'V += 1', 'V ??= 1', 'V = V2 = 1', '!V = f()', 'V .= V2++',
  'await V++', '(V++)', 'V++ ?? 0', 'V++ ? 1 : 2', 'V++ |> $$', 'V++ is int', 'V++ as int', 'clone V++',
];

// Operands that can be updated or assigned to.
const OPERANDS = ['$v', '$a[0]', '$o->p', 'C::$s', '$a[$i++]'];

// Positions of an expression; `X` stands for it.
const UPDATE_CONTEXTS = [
  'X;', '$r = X;', 'g(X);', 'g(1, X);', 'return X;', '$r = vec[X];', '$r = $c ? X : 0;', 'if (X) {}',
  'for (X; X; X) {}', 'echo X;', '$r = $a[X];', '$r = shape(\'k\' => X);', 'throw X;', 'g(inout $v, X);',
  '$r = () ==> X;', '$r = $x ?? X;', '$r = 1 + X * 2;',
];

function updateSnippets() {
  const out = [];
  for (const u of UPDATES) {
    for (const c of UPDATE_CONTEXTS) {
      for (const v of OPERANDS) out.push(`function g(): void { ${c.replaceAll('X', u.replaceAll('V2', '$w').replaceAll('V', v))} }`);
    }
  }
  return out;
}

function keywordSnippets() {
  const out = [];
  for (const p of POSITIONS) for (const k of KEYWORDS) out.push(p.replaceAll('K', k));
  return out;
}

export function snippets() {
  return [...lessThanSnippets(), ...keywordSnippets(), ...updateSnippets()].map(s => `<?hh\n${s}\n`);
}

const key = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

// --- Running ----------------------------------------------------------------

async function update(list) {
  const {oracle} = await import('./hh-oracle.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tshack-generated-'));
  const files = list.map((s, i) => {
    const f = path.join(dir, `${i}.php`);
    fs.writeFileSync(f, s, 'latin1');
    return f;
  });
  const results = await oracle(files, {progress: true});
  fs.rmSync(dir, {recursive: true});
  const kinds = new Map();
  const fields = new Map();
  const index = (map, k) => {
    if (!map.has(k)) map.set(k, map.size);
    return map.get(k);
  };
  const entries = {};
  results.forEach((r, i) => {
    if (!r.valid) {
      entries[key(list[i])] = 0;
      return;
    }
    const depth = [];
    const flat = [];
    r.nodes.forEach((node, j) => {
      depth[j] = node.parent < 0 ? 0 : depth[node.parent] + 1;
      flat.push(index(kinds, node.kind), node.start, node.end, node.field ? index(fields, node.field) + 1 : 0, depth[j]);
    });
    entries[key(list[i])] = flat;
  });
  const data = {kinds: [...kinds.keys()], fields: [...fields.keys()], snippets: entries};
  fs.writeFileSync(EXPECTED, zlib.gzipSync(JSON.stringify(data), {level: 9}));
  const valid = results.filter(r => r.valid).length;
  console.log(`${list.length} snippets, ${valid} accepted by hh; ${fs.statSync(EXPECTED).size} bytes`);
}

function unflatten(flat, kinds, fields) {
  const nodes = [];
  const stack = [];
  for (let i = 0; i < flat.length; i += 5) {
    const depth = flat[i + 4];
    stack.length = depth;
    nodes.push({kind: kinds[flat[i]], start: flat[i + 1], end: flat[i + 2],
      field: flat[i + 3] ? fields[flat[i + 3] - 1] : null, parent: depth ? stack[depth - 1] : -1});
    stack.push(nodes.length - 1);
  }
  return nodes;
}

async function main() {
  const args = process.argv.slice(2);
  const list = snippets();
  if (args.includes('--list')) {
    for (const s of list) console.log(s.slice(5).trimEnd());
    return;
  }
  if (args.includes('--update')) {
    await update(list);
    return;
  }
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(EXPECTED)));
  const mod = await import(path.join(ROOT, 'bindings/node/index.js'));
  const parser = new Parser();
  parser.setLanguage(mod.default ?? mod);
  const stats = {snippets: list.length, accepted: 0, matched: 0, mismatched: 0, rejected: 0, rejectedWithError: 0,
    unknown: 0};
  const failures = [];
  for (const s of list) {
    const expected = data.snippets[key(s)];
    if (expected === undefined) {
      stats.unknown++;
      failures.push({snippet: s, problem: 'not in test/generated.json.gz (npm run generated -- --update)'});
      continue;
    }
    const tree = parser.parse(s);
    if (expected === 0) {
      stats.rejected++;
      if (tree.rootNode.hasError) stats.rejectedWithError++;
      continue;
    }
    stats.accepted++;
    const mismatches = diff(unflatten(expected, data.kinds, data.fields), actualNodes(tree));
    if (mismatches.length === 0) {
      stats.matched++;
    } else {
      stats.mismatched++;
      failures.push({snippet: s, mismatches: mismatches.slice(0, 5)});
    }
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify({stats, failures}, null, 2));
  } else {
    for (const f of failures.slice(0, 50)) {
      console.log(f.snippet.slice(5).trimEnd());
      if (f.problem) console.log(`  ${f.problem}`);
      for (const m of f.mismatches ?? []) {
        console.log(`  ${m.type} ${m.kind} [${m.start}, ${m.end}) ${m.expected ?? ''} ${m.actual ?? ''}`);
      }
    }
    console.log(`${stats.snippets} snippets: hh accepts ${stats.accepted} (${stats.matched} match, ` +
      `${stats.mismatched} differ); hh rejects ${stats.rejected} (${stats.rejectedWithError} with an error here)`);
  }
  process.exitCode = stats.mismatched || stats.unknown ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
