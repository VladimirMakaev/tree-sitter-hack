// Runs hh_parse on public inputs and caches the result: whether hh's parser
// accepts the input, its errors and its mapped tree (script/hh-tree.mjs).
//
// tree-sitter-hack follows hh's parser, not hh's later syntax checks. An input
// is valid when hh's tree has no `error` node and no skipped tokens and hh
// reports no error that leaves its tree incomplete, such as a missing token
// (script/hh-parser-errors.json); errors of hh's checks do not count.
//
// The cache lives in .cache/hh, keyed by the hash of the input's bytes and
// its file extension (hh_parse reads .hack files without a `<?hh` header).

import {execFile} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import {ROOT, mapTree} from './hh-tree.mjs';
import {LIST_SLOTS} from './list-slots.mjs';

const INCOMPLETE = JSON.parse(fs.readFileSync(path.join(ROOT, 'script/hh-parser-errors.json'), 'utf8'))
  .errors.map(e => new RegExp(e.pattern));

// Whether hh's JSON tree has an `error` node or skipped tokens.
export function damaged(node) {
  if (node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(damaged);
  if (node.kind === 'error') return true;
  if (node.kind === 'token') {
    return [...node.token.leading, ...node.token.trailing].some(t => t.kind === 'extra_token_error');
  }
  for (const [k, v] of Object.entries(node)) if (k !== 'kind' && damaged(v)) return true;
  return false;
}

// Whether an hh error (`(l,c)-(l,c) message`) leaves the tree incomplete.
export function incomplete(error) {
  const message = error.replace(/^\(\d+,\d+\)-\(\d+,\d+\) /, '');
  return INCOMPLETE.some(re => re.test(message));
}

export const HH_PARSE = process.env.HH_PARSE ?? 'hh_parse';
export const HH_FLAGS = ['--full-fidelity-errors', '--allow-unstable-features', '--full-fidelity-json-parse-tree'];
const CACHE = path.join(ROOT, '.cache/hh');

export function hasHhParse() {
  try {
    return fs.statSync(HH_PARSE.includes('/') ? HH_PARSE : whichSync(HH_PARSE)).isFile();
  } catch {
    return false;
  }
}

function whichSync(cmd) {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const p = path.join(dir, cmd);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`${cmd} not found`);
}

// The cache holds mapped trees, so the key covers the mapping code too.
const MAPPING = crypto.createHash('sha1');
for (const f of ['hh-tree.mjs', 'list-slots.mjs', 'hh-schema.json', 'hh-oracle.mjs', 'hh-parser-errors.json']) {
  MAPPING.update(fs.readFileSync(path.join(ROOT, 'script', f)));
}
MAPPING.update(JSON.stringify(LIST_SLOTS));
const MAPPING_HASH = MAPPING.digest('hex');

function cacheKey(file, bytes) {
  return crypto.createHash('sha1').update(MAPPING_HASH).update(path.extname(file)).update('\0').update(bytes)
    .digest('hex');
}

// Runs hh_parse on one file: {valid, errors: [string], nodes}.
function runOne(file) {
  return new Promise(resolve => {
    execFile(HH_PARSE, [...HH_FLAGS, file], {encoding: 'latin1', maxBuffer: 1 << 30}, (err, stdout) => {
      if (err && !stdout) {
        resolve({valid: false, errors: [`hh_parse failed: ${err.message.split('\n')[0]}`], nodes: null});
        return;
      }
      const lines = stdout.split('\n').filter(l => l.length);
      const json = lines.pop();
      let nodes = null;
      let tree = null;
      try {
        tree = JSON.parse(json);
        nodes = mapTree(tree);
      } catch (e) {
        resolve({valid: false, errors: [...lines, `mapping failed: ${e.message}`], nodes: null});
        return;
      }
      const valid = !damaged(tree) && !lines.some(incomplete);
      resolve({valid, errors: lines, nodes});
    });
  });
}

// Returns the hh result for every file, in order, from the cache or hh_parse.
export async function oracle(files, {jobs = Math.max(1, os.cpus().length - 2), progress = false} = {}) {
  fs.mkdirSync(CACHE, {recursive: true});
  const results = new Array(files.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      const file = files[i];
      const bytes = fs.readFileSync(file);
      const key = cacheKey(file, bytes);
      const cached = path.join(CACHE, key.slice(0, 2), `${key}.json.gz`);
      if (fs.existsSync(cached)) {
        results[i] = JSON.parse(zlib.gunzipSync(fs.readFileSync(cached)));
      } else {
        results[i] = await runOne(file);
        fs.mkdirSync(path.dirname(cached), {recursive: true});
        fs.writeFileSync(cached, zlib.gzipSync(JSON.stringify(results[i])));
      }
      if (progress && ++done % 1000 === 0) process.stderr.write(`hh_parse: ${done}/${files.length}\n`);
    }
  };
  await Promise.all(Array.from({length: Math.min(jobs, files.length)}, worker));
  return results;
}
