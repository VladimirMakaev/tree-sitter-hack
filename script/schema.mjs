#!/usr/bin/env node
// Regenerates script/hh-schema.json from Hack's public full-fidelity schema
// (hphp/hack/src/parser/js/full_fidelity_schema.json in facebook/hhvm, MIT).
//
//   node script/schema.mjs <path to full_fidelity_schema.json>
//
// The output keeps only what the grammar and the comparison need: every
// syntax kind with its field prefix and child names, the token kinds and the
// trivia kinds.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const src = process.argv[2];
if (!src) {
  console.error('usage: node script/schema.mjs <full_fidelity_schema.json>');
  process.exit(2);
}
const schema = JSON.parse(fs.readFileSync(src, 'utf8'));
const kinds = {};
for (const k of schema.AST) {
  if (['token', 'missing', 'syntax_list'].includes(k.type_name)) continue;
  // The JSON parse tree names a node by its description, which differs from
  // the type name for a few expressions (literal_expression -> literal).
  kinds[k.description] = {typeName: k.type_name, prefix: k.prefix, fields: k.fields.map(f => f.field_name)};
}
const variableTokens = [];
const fixedTokens = {};
for (const t of schema.tokens) {
  if (t.token_text === null) variableTokens.push(snake(t.token_kind));
  else fixedTokens[t.token_kind] = t.token_text;
}
const out = {
  version: schema.version,
  trivia: schema.trivia.map(t => t.trivia_type_name),
  variableTokens,
  fixedTokens,
  kinds,
};
fs.writeFileSync(path.join(ROOT, 'script/hh-schema.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`schema ${schema.version}: ${Object.keys(kinds).length} kinds, ` +
  `${variableTokens.length} variable-text tokens, ${Object.keys(fixedTokens).length} fixed tokens`);

// The JSON parse tree names variable-text tokens in snake case, keeping the
// XHP prefix upper case: XHPElementName -> XHP_element_name.
function snake(kind) {
  if (kind === 'EndOfFile') return 'end_of_file';
  if (kind === 'ErrorToken') return 'error_token';
  const lower = k => k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
  return kind.startsWith('XHP') ? `XHP_${lower(kind.slice(3))}` : lower(kind);
}
