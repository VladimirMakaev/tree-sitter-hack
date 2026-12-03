#!/usr/bin/env node
// Runs ast-grep with tree-sitter-hack as a custom language (sgconfig.yml) over
// source.php, and checks that every pattern of cases.json matches exactly the
// listed nodes, given by the first line of each match.
//
//   tree-sitter build --output test/ast-grep/hack.so && node test/ast-grep/run.mjs
//
// Hack variables start with `$`, so ast-grep metavariables are rewritten to
// the expando character µ before the pattern is parsed (sgconfig.yml).

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const AST_GREP = process.env.AST_GREP ?? 'ast-grep';
const cases = JSON.parse(fs.readFileSync(path.join(DIR, 'cases.json'), 'utf8'));
let failures = 0;
for (const {pattern, matches} of cases) {
  let out;
  try {
    out = execFileSync(AST_GREP, ['run', '--custom-languages', 'allow', '--lang', 'hack', '--pattern', pattern,
      '--json=compact', 'source.php'], {cwd: DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  } catch (e) {
    // ast-grep exits with status 1 when nothing matches.
    if (e.status === 1 && e.stdout && !e.stderr.trim()) {
      out = e.stdout;
    } else {
      console.log(`FAIL ${pattern}\n  ast-grep failed: ${(e.stderr || e.message).trim().split('\n').slice(0, 4).join(' ')}`);
      failures++;
      continue;
    }
  }
  const got = JSON.parse(out).map(m => (m.text.includes('\n') ? m.text.split('\n')[0] : m.text));
  const want = matches.map(m => (m.includes('\n') ? m.split('\n').slice(0, 2).join('\n') : m));
  const norm = list => list.map(s => s.split('\n')[0]).sort();
  if (JSON.stringify(norm(got)) === JSON.stringify(norm(want))) {
    console.log(`ok   ${pattern} (${got.length})`);
  } else {
    failures++;
    console.log(`FAIL ${pattern}\n  expected: ${JSON.stringify(norm(want))}\n  actual:   ${JSON.stringify(norm(got))}`);
  }
}
console.log(`${cases.length - failures} of ${cases.length} patterns match as expected`);
process.exitCode = failures ? 1 : 0;
