// hh's list slots, delimited or not, derived from hh's schema
// (script/hh-schema.json) and the generated src/node-types.json.
//
// A list slot is a field that holds a `list` in src/node-types.json. It is
// delimited when, in hh's schema, the list sits directly between an opening
// and a closing token of the same parent: fields `left_X` and `right_X`, X one
// of paren, brace, bracket, angle and double_angle. Between the list and the
// closing token there may also be the `...` of an open shape or a tuple
// (fields `ellipsis` and `ellipsis_type`). A delimited list is one `list` node
// from the opening token to the closing token, present even when empty; the
// `...` is an anonymous token in it, and a shape type's `ellipsis_type` keeps
// its field there.

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'script/hh-schema.json'), 'utf8'));
const NODE_TYPES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/node-types.json'), 'utf8'));

const OPEN = /(?:^|_)left_(paren|brace|bracket|angle|double_angle)$/;
const INSIDE = new Set(['ellipsis', 'ellipsis_type']);

// [{kind, field, delimited, open, close, inside, reason}] in schema order.
export const LIST_SLOTS = [];
// kind -> Map(open field -> slot), for the delimited slots.
export const DELIMITED = new Map();

for (const type of NODE_TYPES) {
  if (!type.named || !type.fields) continue;
  const spec = SCHEMA.kinds[type.type];
  if (!spec) continue;
  for (const [field, f] of Object.entries(type.fields)) {
    if (!f.types.some(t => t.type === 'list')) continue;
    const i = spec.fields.indexOf(field);
    const slot = {kind: type.type, field, delimited: false, open: null, close: null, inside: []};
    const before = spec.fields[i - 1];
    const m = before && OPEN.exec(before);
    if (m) {
      let j = i + 1;
      const inside = [];
      while (INSIDE.has(spec.fields[j])) inside.push(spec.fields[j++]);
      if (spec.fields[j] === before.replace('left_', 'right_')) {
        Object.assign(slot, {delimited: true, open: before, close: spec.fields[j], inside});
      }
    }
    LIST_SLOTS.push(slot);
    if (slot.delimited) {
      if (!DELIMITED.has(slot.kind)) DELIMITED.set(slot.kind, new Map());
      DELIMITED.get(slot.kind).set(slot.open, slot);
    }
  }
}

// What is around a slot in hh's schema, for the README table.
export function neighbours(slot) {
  const fields = SCHEMA.kinds[slot.kind].fields;
  const i = fields.indexOf(slot.field);
  return [fields[i - 1] ?? null, fields[i + 1] ?? null];
}
