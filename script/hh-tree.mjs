// Maps Hack's full-fidelity JSON parse tree (hh_parse
// --full-fidelity-json-parse-tree) to the tree that tree-sitter-hack produces:
//
// - A node keeps the `kind` that hh_parse prints.
// - A child gets the field named by the schema, without the kind's prefix:
//   JSON key `function_call_receiver` becomes field `receiver`.
// - A `list` stays a `list` node with the list's field; its `list_item`s are
//   flattened into it: items and separators are children of the list, without
//   a field. A delimited list (script/list-slots.mjs) also takes the tokens
//   around it, and is there whenever they are, even with no items.
// - `missing` children are absent.
// - Tokens with variable text (names, variables, literals, XHP pieces) become
//   leaf nodes named after their token kind; fixed-text tokens (keywords,
//   punctuation) are anonymous and are not part of the mapped tree.
// - Trivia is not part of the mapped tree; comments are tree-sitter extras.
// - The zero-width end_of_file node is left out (script/naming.mjs).
//
// Every node gets the byte range of its tokens, without leading and trailing
// trivia, except that the script starts at the first comment, where
// tree-sitter's root node starts.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {DELIMITED} from './list-slots.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'script/hh-schema.json'), 'utf8'));

const VARIABLE_TOKENS = new Set(SCHEMA.variableTokens.filter(t => t !== 'end_of_file'));

// Node kinds of the mapped tree that are renamed or removed (none yet).
export const RENAMED = {};

// Returns the mapped tree as a flat preorder list of
// {kind, start, end, field, parent}; parent is an index into the list or -1.
export function mapTree(root) {
  const out = [];
  let firstToken = null;
  // Returns [start, end] of the tokens below `node`, or null if it has none.
  const visit = (node, field, parent) => {
    // Trees printed with --ignore-missing-json leave out missing children.
    if (node === undefined) return null;
    switch (node.kind) {
      case 'missing':
        return null;
      case 'list': {
        const entry = {kind: 'list', start: 0, end: 0, field, parent};
        const index = out.push(entry) - 1;
        let range = null;
        let outside = null;
        for (const el of node.elements) {
          // The script's end_of_file is left out: it ends the script, not the list.
          if (el.kind === 'end_of_file') outside = join(outside, visit(el, null, parent));
          else range = join(range, visit(el, null, index));
        }
        if (range === null) {
          out.splice(index);
          return outside;
        }
        [entry.start, entry.end] = range;
        return join(range, outside);
      }
      case 'list_item':
        return join(visit(node.list_item, null, parent), visit(node.list_separator, null, parent));
      case 'token': {
        const t = node.token;
        if (firstToken === null) firstToken = t;
        const start = t.offset + t.leading_width;
        const end = start + t.width;
        if (VARIABLE_TOKENS.has(t.kind)) out.push({kind: RENAMED[t.kind] ?? t.kind, start, end, field, parent});
        return [start, end];
      }
      case 'end_of_file':
        // Left out by tree-sitter-hack (script/naming.mjs).
        return visit(node.end_of_file_token, field, parent);
      default: {
        const spec = SCHEMA.kinds[node.kind];
        if (!spec) throw new Error(`unknown kind ${node.kind}`);
        const entry = {kind: RENAMED[node.kind] ?? node.kind, start: 0, end: 0, field, parent};
        const index = out.push(entry) - 1;
        let range = null;
        const delimited = DELIMITED.get(node.kind);
        for (let i = 0; i < spec.fields.length; i++) {
          const f = spec.fields[i];
          const slot = delimited?.get(f);
          if (slot) {
            // The opening token, the list, what is inside it and the closing token.
            const list = {kind: 'list', start: 0, end: 0, field: slot.field, parent: index};
            const at = out.push(list) - 1;
            let r = null;
            for (const g of [slot.open, slot.field, ...slot.inside, slot.close]) {
              const child = node[`${spec.prefix}_${g}`];
              if (child === undefined) continue;
              if (g !== slot.field) r = join(r, visit(child, g === 'ellipsis_type' ? g : null, at));
              else if (child.kind === 'list') for (const el of child.elements) r = join(r, visit(el, null, at));
              else r = join(r, visit(child, null, at));
            }
            if (r === null) out.splice(at);
            else [list.start, list.end] = r;
            range = join(range, r);
            i += 2 + slot.inside.length;
            continue;
          }
          const key = `${spec.prefix}_${f}`;
          const child = node[key];
          if (child === undefined) continue; // omitted missing child
          range = join(range, visit(child, f, index));
        }
        if (range === null) {
          out.splice(index);
          return null;
        }
        [entry.start, entry.end] = range;
        return range;
      }
    }
  };
  visit(root, null, -1);
  // A tree-sitter tree starts with the comments before the first token.
  const comment = firstToken?.leading.find(t => COMMENTS.has(t.kind));
  if (out.length && out[0].kind === 'script' && comment) out[0].start = comment.offset;
  return out;
}

const COMMENTS = new Set(SCHEMA.trivia.filter(t => !['whitespace', 'end_of_line'].includes(t)));

function join(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

// The trivia (comments and whitespace) of the tree, in source order:
// [{kind, start, end}].
export function triviaOf(root) {
  const out = [];
  const visit = node => {
    if (node === null || typeof node !== 'object') return;
    if (node.kind === 'token') {
      for (const t of [...node.token.leading, ...node.token.trailing]) out.push({kind: t.kind, start: t.offset, end: t.offset + t.width});
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'kind') continue;
      if (Array.isArray(v)) v.forEach(visit);
      else visit(v);
    }
  };
  visit(root);
  return out.sort((a, b) => a.start - b.start);
}
