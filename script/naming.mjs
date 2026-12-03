// The naming rules shared by the comparison, the corpus converter and the
// README table: how hh's full-fidelity tree maps to tree-sitter-hack.
//
// Every hh syntax kind keeps its name (the `kind` that hh_parse prints) and
// every child keeps the schema's name without the kind's prefix as its field.
// The tables below list the exceptions.

// hh kinds that tree-sitter-hack does not produce, with the reason.
export const NOT_PRODUCED = {
  list_item: 'Lists are flattened: the items and separators of a list are children of the node that holds the list.',
  error: "hh's error recovery node; tree-sitter produces `ERROR` and `MISSING` nodes instead.",
  anonymous_class: "In hh's schema, but hh's parser never produces it.",
};

// hh token kinds that tree-sitter-hack does not produce.
export const TOKENS_NOT_PRODUCED = {
  error_token: 'Error recovery; tree-sitter produces `ERROR` nodes instead.',
};

// Deliberate differences, for the README.
export const DIFFERENCES = [
  ['`script`', 'Starts at the first comment of the file, where tree-sitter\'s root node starts; hh starts it at the first token.'],
  ['`context_const_declaration`', 'hh accepts an attribute before a context constant but drops it from its tree (as skipped tokens); tree-sitter-hack keeps it as an `old_attribute_specification` child without a field.'],
  ['comments', 'Comments are extras named after hh\'s trivia kinds (`single_line_comment`, `delimited_comment`, `fix_me`, `ignore_error`, `ignore`, `fall_through`); whitespace is not a node.'],
];
