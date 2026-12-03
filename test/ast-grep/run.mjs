#!/usr/bin/env node
// Runs ast-grep with tree-sitter-hack as a custom language (sgconfig.yml) and
// checks that every case of cases.json matches exactly the listed nodes, given
// by the first line of each match. A case is a `pattern`, run over
// source.php, or a `rule` (the `rule` of an ast-grep rule file), run over its
// `source`.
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
for (const {pattern, rule, source, matches} of cases) {
  const label = pattern ?? JSON.stringify(rule);
  let input = 'source.php';
  let args = ['run', '--custom-languages', 'allow', '--lang', 'hack', '--pattern', pattern];
  const temporary = [];
  if (rule) {
    input = '.case.php';
    fs.writeFileSync(path.join(DIR, input), source);
    // JSON is YAML.
    fs.writeFileSync(path.join(DIR, '.case-rule.yml'), JSON.stringify({id: 'case', language: 'hack', rule}));
    temporary.push(input, '.case-rule.yml');
    args = ['scan', '--custom-languages', 'allow', '--rule', '.case-rule.yml'];
  }
  let out;
  try {
    out = execFileSync(AST_GREP, [...args, '--json=compact', input], {cwd: DIR, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']});
  } catch (e) {
    // ast-grep exits with status 1 when nothing matches.
    if (e.status === 1 && e.stdout && !e.stderr.trim()) {
      out = e.stdout;
    } else {
      console.log(`FAIL ${label}\n  ast-grep failed: ${(e.stderr || e.message).trim().split('\n').slice(0, 4).join(' ')}`);
      failures++;
      continue;
    }
  } finally {
    for (const f of temporary) fs.rmSync(path.join(DIR, f), {force: true});
  }
  const got = JSON.parse(out).map(m => (m.text.includes('\n') ? m.text.split('\n')[0] : m.text));
  const want = matches.map(m => (m.includes('\n') ? m.split('\n').slice(0, 2).join('\n') : m));
  const norm = list => list.map(s => s.split('\n')[0]).sort();
  if (JSON.stringify(norm(got)) === JSON.stringify(norm(want))) {
    console.log(`ok   ${label} (${got.length})`);
  } else {
    failures++;
    console.log(`FAIL ${label}\n  expected: ${JSON.stringify(norm(want))}\n  actual:   ${JSON.stringify(norm(got))}`);
  }
}
console.log(`${cases.length - failures} of ${cases.length} cases match as expected`);
process.exitCode = failures ? 1 : 0;
