#!/usr/bin/env node
// Lists the errors that Hack's parser reports when its tree is incomplete:
// a missing token or expression, an unexpected token, an unterminated
// literal. Reads the public parser sources of the pinned hhvm checkout
// (hphp/hack/src/parser: syntax_error.rs and core/*.rs) and writes
// script/hh-parser-errors.json.
//
//   bash script/fetch-suites.sh && node script/parser-errors.mjs
//
// tree-sitter-hack follows hh's parser, not hh's later syntax checks: an input
// is expected to parse when hh's tree has no `error` node and no skipped
// tokens and hh reports none of these errors (script/hh-oracle.mjs). hh's
// checks keep the tree as it is, so their errors do not count; neither do the
// parser's own checks that keep the tree (`new C;`, a declaration inside a
// function, `empty(...)`).

import fs from 'node:fs';
import path from 'node:path';

import {ROOT} from './hh-tree.mjs';
import {HHVM} from './suites.mjs';

const PARSER = path.join(HHVM, 'hphp/hack/src/parser');
const OUT = path.join(ROOT, 'script/hh-parser-errors.json');

// Messages of errors that leave the tree incomplete.
const INCOMPLETE = /\bis expected\b|\bare expected\b|^Expected |\bnot terminated\b|is invalid\.|needs at least|must begin with|unexpected token|cannot start with|is not valid as part of/;

function rustString(text) {
  // The pieces of a Rust string literal, a concat! of them or a format! string.
  return [...text.matchAll(/"((?:[^"\\]|\\[\s\S])*)"/g)].map(m => m[1]).join('')
    .replace(/\\\n\s*/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

function main() {
  const syntaxError = path.join(PARSER, 'syntax_error.rs');
  if (!fs.existsSync(syntaxError)) {
    console.error(`missing ${syntaxError}; run bash script/fetch-suites.sh`);
    process.exit(1);
  }
  const src = fs.readFileSync(syntaxError, 'utf8');
  const messages = new Map();
  for (const m of src.matchAll(/pub const (\w+): Error =([\s\S]*?);\n/g)) messages.set(m[1], rustString(m[2]));
  for (const m of src.matchAll(/pub fn (\w+)\([^)]*\)\s*->\s*Error\s*\{([\s\S]*?)\n\}/g)) {
    const fmt = m[2].match(/format!\(\s*((?:"(?:[^"\\]|\\.)*"\s*)+)/);
    if (fmt) messages.set(m[1], rustString(fmt[1]));
  }
  const used = new Set();
  for (const f of fs.readdirSync(path.join(PARSER, 'core')).filter(f => f.endsWith('.rs')).sort()) {
    for (const m of fs.readFileSync(path.join(PARSER, 'core', f), 'utf8').matchAll(/Errors::(\w+)/g)) used.add(m[1]);
  }
  const errors = [];
  for (const id of [...used].sort()) {
    const message = messages.get(id);
    if (message === undefined) throw new Error(`no message for ${id}`);
    if (!INCOMPLETE.test(message)) continue;
    const pattern = '^' + message.split('{}').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
    errors.push({id, message, pattern});
  }
  fs.writeFileSync(OUT, JSON.stringify({source: 'hphp/hack/src/parser (syntax_error.rs, core/*.rs)', errors}, null, 1) + '\n');
  console.log(`${errors.length} of ${used.size} parser errors leave the tree incomplete`);
}

main();
