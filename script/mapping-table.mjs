#!/usr/bin/env node
// Prints the naming table (hh kind -> tree-sitter-hack node and fields) as
// Markdown, from hh's schema (script/hh-schema.json) and the generated
// src/node-types.json.
//
//   npm run mapping-table            # print the table
//   npm run mapping-table -- --check # check that README.md has it, and that
//                                    # every node type is accounted for

import fs from 'node:fs';
import path from 'node:path';

import {ROOT, SCHEMA} from './hh-tree.mjs';
import {LIST_SLOTS, neighbours} from './list-slots.mjs';
import {DIFFERENCES, NOT_PRODUCED, TOKENS_NOT_PRODUCED} from './naming.mjs';

const nodeTypes = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/node-types.json'), 'utf8'));
const named = new Map(nodeTypes.filter(t => t.named).map(t => [t.type, t]));
const code = s => '`' + s + '`';
const problems = [];

const out = [];
out.push('| hh kind | tree-sitter-hack node | Fields | Children without a field (fixed tokens) |', '| --- | --- | --- | --- |');
// hh's list is not in its schema.
if (!named.has('list')) problems.push('list is not a node type');
out.push(`| ${code('list')} | ${code('list')} | | The items and separators of a list, and the tokens around a delimited list (see List slots) |`);
for (const [kind, spec] of Object.entries(SCHEMA.kinds)) {
  if (NOT_PRODUCED[kind]) {
    out.push(`| ${code(kind)} | (none) | | ${NOT_PRODUCED[kind]} |`);
    continue;
  }
  const t = named.get(kind);
  if (!t) {
    problems.push(`hh kind ${kind} is not a node type`);
    out.push(`| ${code(kind)} | **missing** | | |`);
    continue;
  }
  const fields = Object.keys(t.fields ?? {});
  for (const f of fields) if (!spec.fields.includes(f)) problems.push(`${kind}: field ${f} is not in hh's schema`);
  const fixed = spec.fields.filter(f => !fields.includes(f));
  out.push(`| ${code(kind)} | ${code(kind)} | ${fields.map(code).join(', ')} | ${fixed.map(code).join(', ')} |`);
}
out.push('', '### List slots', '');
out.push('A delimited list is one `list` node from its opening to its closing token, present even when empty; an',
  'undelimited list is a `list` node only when it has items. A slot is delimited when the list sits directly between',
  "`left_X` and `right_X` children in hh's schema (and before the `...` of an open shape or a tuple, which is in the",
  'list).', '');
out.push('| hh kind | Field | Delimited | Between (in hh\'s schema) |', '| --- | --- | --- | --- |');
for (const slot of [...LIST_SLOTS].sort((a, b) => (a.kind + a.field).localeCompare(b.kind + b.field))) {
  const [before, after] = neighbours(slot);
  const around = slot.delimited ? [slot.open, ...slot.inside, slot.close] : [before ?? '(start)', after ?? '(end)'];
  out.push(`| ${code(slot.kind)} | ${code(slot.field)} | ${slot.delimited ? 'yes' : 'no'} | ${around.map(code).join(', ')} |`);
}
out.push('', '| hh token kind | tree-sitter-hack node |', '| --- | --- |');
for (const token of SCHEMA.variableTokens) {
  if (TOKENS_NOT_PRODUCED[token]) {
    out.push(`| ${code(token)} | (none): ${TOKENS_NOT_PRODUCED[token]} |`);
  } else if (named.has(token)) {
    out.push(`| ${code(token)} | ${code(token)} |`);
  } else {
    problems.push(`hh token ${token} is not a node type`);
    out.push(`| ${code(token)} | **missing** |`);
  }
}
out.push('', '| hh trivia kind | tree-sitter-hack node |', '| --- | --- |');
for (const trivia of SCHEMA.trivia) {
  const node = ['whitespace', 'end_of_line'].includes(trivia) ? '(none): whitespace'
    : trivia === 'extra_token_error' ? '(none): error recovery' : code(trivia);
  if (node.startsWith('`') && !named.has(trivia)) problems.push(`hh trivia ${trivia} is not a node type`);
  out.push(`| ${code(trivia)} | ${node} |`);
}
out.push('', '## Differences', '', '| Difference | |', '| --- | --- |');
for (const [what, why] of DIFFERENCES) out.push(`| ${what} | ${why} |`);

// Every named node type must be an hh kind, token or trivia.
const known = new Set(['list', ...Object.keys(SCHEMA.kinds), ...SCHEMA.variableTokens, ...SCHEMA.trivia]);
for (const type of named.keys()) {
  if (!known.has(type) && !type.startsWith('_')) problems.push(`node type ${type} is not an hh kind, token or trivia`);
}

const table = out.join('\n');
if (process.argv.includes('--check')) {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  if (!readme.includes(table)) problems.push('README.md does not have the current table (npm run mapping-table)');
  for (const p of problems) console.error(p);
  process.exitCode = problems.length ? 1 : 0;
} else {
  console.log(table);
  for (const p of problems) console.error(`warning: ${p}`);
}
