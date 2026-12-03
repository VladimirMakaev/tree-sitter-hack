// The naming rules shared by the comparison, the corpus converter and the
// README table: how hh's full-fidelity tree maps to tree-sitter-hack.
//
// Every hh syntax kind keeps its name (the `kind` that hh_parse prints) and
// every child keeps the schema's name without the kind's prefix as its field.
// The tables below list the exceptions.

// hh kinds that tree-sitter-hack does not produce, with the reason.
export const NOT_PRODUCED = {
  end_of_file: "hh ends every script with a zero-width `end_of_file` node; tree-sitter-hack leaves it out (see Differences).",
  list_item: 'Flattened into `list`: the items and separators of a list are children of its `list` node, without a field.',
  error: "hh's error recovery node; tree-sitter produces `ERROR` and `MISSING` nodes instead.",
  anonymous_class: "In hh's schema, but hh's parser never produces it.",
};

// hh token kinds that tree-sitter-hack does not produce.
export const TOKENS_NOT_PRODUCED = {
  end_of_file: 'The token of the `end_of_file` node, which tree-sitter-hack leaves out.',
  error_token: 'Error recovery; tree-sitter produces `ERROR` nodes instead.',
};

// Deliberate differences, for the README.
export const DIFFERENCES = [
  ['`end_of_file`', "hh ends every script with a zero-width `end_of_file` node, which holds nothing. tree-sitter-hack leaves it out: a zero-width last child would make every ast-grep pattern that is a whole statement or declaration two nodes (ast-grep's `MultipleNode` error). The script still ends at the end of the file."],
  ['`list_item`', 'Flattened into `list`: a list is one `list` node with the list\'s field, its items and separators children of it without a field. (Lists are kept because ast-grep\'s `field:` checks only the first child with a field.)'],
  ['delimited lists', 'hh puts the tokens around a list (`(` `)`, `{` `}`, `[` `]`, `<` `>`, `<<` `>>`) in the parent, and has no list when it is empty. tree-sitter-hack puts them in the `list` node, which is there even when empty: `f()` is `argument_list: (list)` with `(` and `)` in it. The `...` of an open shape or a tuple is an anonymous token in the list, before `)`, and a shape type\'s `ellipsis_type` keeps its field there. With the tokens in the list, ast-grep matches the arity of a list: `g($A)` does not match `g(1, 2)`. See List slots.'],
  ['`hashbang`', 'hh\'s `#!` token also spans the blank lines before it; tree-sitter-hack\'s starts at `#!`, the blank lines being whitespace (so that a file can start with a blank line and a heredoc). The script then starts at `#!` too.'],
  ['`script`', 'Starts at the first comment of the file, where tree-sitter\'s root node starts; hh starts it at the first token.'],
  ['`context_const_declaration`, `enum_class_enumerator`', 'hh accepts an attribute before a context constant or an enum class enumerator but drops it from its tree (as skipped tokens); tree-sitter-hack keeps it as an `old_attribute_specification` child without a field.'],
  ['uppercase keywords', 'hh reads an uppercase spelling of a reserved keyword as the keyword everywhere, so `class Namespace {}` is an error; tree-sitter-hack reads it as the keyword where a keyword can appear, and as a name elsewhere.'],
  ['`enum`', 'hh reads `enum` at the start of a statement as the start of an enum declaration, so `enum();` is an error; tree-sitter-hack reads it as a call.'],
  ['comments', 'Comments are extras named after hh\'s trivia kinds (`single_line_comment`, `delimited_comment`, `fix_me`, `ignore_error`, `ignore`, `fall_through`); whitespace is not a node.'],
];
