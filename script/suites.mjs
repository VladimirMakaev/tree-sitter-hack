// Locates the public Hack inputs fetched by script/fetch-suites.sh.
//
// Suites:
//   hack-test  hphp/hack/test/**/*.{php,hack,hhi} (MIT). CI compares them with
//              the expected trees committed in test/snapshots.
//   hphp-test  hphp/test/**/*.{php,hack,hhi} (PHP 3.01 and Zend 2.00
//              licenses). Local runs only, with hh_parse; nothing from it is
//              committed.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SUITES = process.env.SUITES_DIR || path.join(ROOT, '.cache/suites');
export const HHVM = process.env.HHVM_DIR || path.join(SUITES, 'hhvm');
// The facebook/hhvm commit that fetch-suites.sh checks out.
export const HHVM_COMMIT = '507abc1229fcdbb5ff88936a1cee6d37e9ef4d93';

export const SUITE_DIRS = {
  'hack-test': 'hphp/hack/test',
  'hphp-test': 'hphp/test',
};

const INPUT = /\.(php|hack|hhi)$/;

export function walk(dir, accept, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '.git') continue;
      walk(p, accept, out);
    } else if (entry.isFile() && accept(p)) {
      out.push(p);
    }
  }
  return out;
}

// The inputs of a suite: [{name, file}], name relative to the hhvm checkout.
export function suiteInputs(suite) {
  const dir = path.join(HHVM, SUITE_DIRS[suite]);
  return walk(dir, p => INPUT.test(p)).sort().map(file => ({name: path.relative(HHVM, file), file}));
}

export function suiteExists(suite) {
  return fs.existsSync(path.join(HHVM, SUITE_DIRS[suite]));
}

// Reads an input as Latin-1, so that string offsets are byte offsets, as in
// Hack's parser, which reads bytes.
export function readInput(file) {
  return fs.readFileSync(file, 'latin1');
}
