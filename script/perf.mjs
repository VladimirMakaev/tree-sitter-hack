#!/usr/bin/env node
// Parse-speed comparison. Parses every file of hphp/hack/test that hh_parse
// accepts (the snapshot list; fetch the files with `npm run suites:fetch`)
// with this grammar and, optionally, other parser libraries, a few times each,
// and prints the best time, the speed and the number of files with an error.
//
//   tree-sitter build --output build/hack.so
//   node script/perf.mjs build/hack.so [other.so ...] [--runs N]
//
// Each library must export tree_sitter_hack. Uses the tree-sitter CLI.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadSnapshots} from './snapshots.mjs';
import {HHVM, ROOT} from './suites.mjs';

const args = process.argv.slice(2);
let runs = 3;
const libs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--runs') runs = Number(args[++i]);
  else libs.push(path.resolve(args[i]));
}
if (libs.length === 0) {
  console.error('usage: node script/perf.mjs <parser.so> [<parser.so> ...] [--runs N]');
  process.exit(2);
}

const snapshots = loadSnapshots();
const names = snapshots instanceof Map ? [...snapshots.keys()] : Object.keys(snapshots);
const files = names.map(name => path.join(HHVM, name)).filter(f => fs.existsSync(f));
if (files.length === 0) {
  console.error('No input files: run `npm run suites:fetch` first.');
  process.exit(2);
}
const bytes = files.reduce((n, f) => n + fs.statSync(f).size, 0);
const list = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tshack-perf-')), 'paths.txt');
fs.writeFileSync(list, files.join('\n') + '\n');

const cli = process.env.TREE_SITTER ?? 'tree-sitter';
console.log(`${files.length} files, ${(bytes / 1e6).toFixed(1)} MB, best of ${runs} runs`);
console.log('| Parser | Time (s) | Speed (MB/s) | Files with errors |');
console.log('| --- | ---: | ---: | ---: |');
for (const lib of libs) {
  let best = Infinity;
  let failed = 0;
  for (let r = 0; r < runs; r++) {
    const start = process.hrtime.bigint();
    let out;
    try {
      out = execFileSync(cli, ['parse', '--paths', list, '--lib-path', lib, '--lang-name', 'hack', '--quiet',
        '--stat'], {cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore']});
    } catch (e) {
      out = e.stdout ?? ''; // The CLI exits non-zero when a file has an error.
    }
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    best = Math.min(best, seconds);
    const m = out.match(/failed parses: (\d+)/);
    failed = m ? Number(m[1]) : NaN;
  }
  console.log(`| ${path.basename(lib)} | ${best.toFixed(2)} | ${(bytes / 1e6 / best).toFixed(1)} | ${failed} |`);
}
