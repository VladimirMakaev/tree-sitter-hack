#!/usr/bin/env node
// Expected trees for CI, where hh_parse is not available.
//
//   npm run snapshots      # rewrite test/snapshots/hack-test.json.gz (needs hh_parse)
//
// The snapshot holds, for every input of the hack-test suite (hphp/hack/test,
// MIT licensed) that hh's parser accepts (script/hh-oracle.mjs), the SHA-1 of
// the input, its mapped tree (script/hh-tree.mjs) and whether hh's later
// checks report errors. Inputs of hphp/test are never snapshotted: their
// licenses do not allow it.
//
// Format (gzipped JSON): {hhvm, schema, kinds, fields, files: {name: [sha1,
// nodes, checked]}}, where checked is 1 if hh's checks report errors and nodes is a flat array of five numbers per node in preorder:
// kind index, start, end, field index + 1 (0 for none), depth.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import {oracle} from './hh-oracle.mjs';
import {SCHEMA} from './hh-tree.mjs';
import {HHVM_COMMIT, ROOT, suiteInputs} from './suites.mjs';

export const SNAPSHOT = path.join(ROOT, 'test/snapshots/hack-test.json.gz');

function sha1(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

export function loadSnapshots() {
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(SNAPSHOT)));
  const map = new Map();
  for (const [name, [hash, flat]] of Object.entries(data.files)) {
    map.set(name, {sha1: hash, checked: !!data.files[name][2],
      get nodes() { return unflatten(flat, data.kinds, data.fields); }});
  }
  map.hash = sha1;
  return map;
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
  const inputs = suiteInputs('hack-test');
  const results = await oracle(inputs.map(i => i.file), {progress: true});
  const kinds = new Map();
  const fields = new Map();
  const index = (map, k) => {
    if (!map.has(k)) map.set(k, map.size);
    return map.get(k);
  };
  const files = {};
  inputs.forEach((input, n) => {
    const r = results[n];
    if (!r.valid) return;
    const depth = [];
    const flat = [];
    r.nodes.forEach((node, i) => {
      depth[i] = node.parent < 0 ? 0 : depth[node.parent] + 1;
      flat.push(index(kinds, node.kind), node.start, node.end, node.field ? index(fields, node.field) + 1 : 0, depth[i]);
    });
    files[input.name] = [sha1(input.file), flat, r.errors.length ? 1 : 0];
  });
  const data = {hhvm: HHVM_COMMIT, schema: SCHEMA.version, kinds: [...kinds.keys()], fields: [...fields.keys()], files};
  fs.mkdirSync(path.dirname(SNAPSHOT), {recursive: true});
  fs.writeFileSync(SNAPSHOT, zlib.gzipSync(JSON.stringify(data), {level: 9}));
  console.log(`${Object.keys(files).length} of ${inputs.length} inputs; ${fs.statSync(SNAPSHOT).size} bytes`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
