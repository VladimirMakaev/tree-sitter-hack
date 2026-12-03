# tree-sitter-hack

A [tree-sitter](https://tree-sitter.github.io/) grammar for
[Hack](https://docs.hhvm.com/hack/), written from scratch to follow Hack's own
full-fidelity parser (`hh_parse`, in
[facebook/hhvm](https://github.com/facebook/hhvm/tree/master/hphp/hack/src/parser)):
the same node kinds, the same fields and the same tree shapes.

```hack
<?hh

function greet(string $name): string {
  return "Hello, {$name}!";
}
```

```
(script
  declarations: (list
    (markup_section suffix: (markup_suffix name: (name)))
    (function_declaration
      declaration_header: (function_declaration_header
        name: (name)
        parameter_list: (list
          (parameter_declaration
            type: (simple_type_specifier)
            name: (variable)))
        type: (simple_type_specifier))
      body: (compound_statement
        statements: (list
          (return_statement
            expression: (literal
              expression: (list
                (double_quoted_string_literal_head)
                (embedded_braced_expression
                  expression: (variable expression: (variable)))
                (double_quoted_string_literal_tail)))))))))
```

## Status

Every file of Hack's public tests that `hh_parse` accepts parses without an
`ERROR` or `MISSING` node, and its tree matches hh's: kinds, byte ranges and
fields, node for node (hhvm
[`507abc1`](https://github.com/facebook/hhvm/tree/507abc1229fcdbb5ff88936a1cee6d37e9ef4d93), full-fidelity schema
`2026-11-27-0001`).

| Suite | Inputs | hh accepts | Same tree | Known differences |
| --- | ---: | ---: | ---: | ---: |
| `hphp/hack/test` | 11,083 | 9,114 | 9,113 | 1 |
| `hphp/test` | 14,886 | 13,102 | 13,101 | 1 |
| `test/repros` | 54 | 54 | 54 | 0 |

The two known differences are the same construct (see
[Differences](#differences)). 215 of the 264 full-fidelity error cases parse
with an error; the 49 others have errors that hh finds with checks beyond its
grammar (see [Errors](#errors)).

## Usage

The package is `tree-sitter-hack` on npm, crates.io and PyPI, with bindings
for C, Rust, Python, Node, Go and Swift. `tree-sitter.json` claims the
`.hack`, `.hck` and `.hhi` extensions and files that start with `<?hh` or an
`hhvm` hashbang.

```sh
tree-sitter generate   # src/parser.c, from grammar.js
tree-sitter test       # test/corpus
tree-sitter parse file.hack
```

## Tests

- `test/corpus/full-fidelity-*.txt`: every input of
  [`hphp/hack/test/full_fidelity/cases`](https://github.com/facebook/hhvm/tree/507abc1229fcdbb5ff88936a1cee6d37e9ef4d93/hphp/hack/test/full_fidelity/cases),
  with hh's expected tree, or `:error` where hh expects errors (`npm run
  corpus` regenerates them from a checkout of the cases).
- `test/corpus/repros.txt`: synthetic inputs (`test/repros`) for constructs
  the cases miss, with `hh_parse`'s trees.
- `npm run compare`: parses the files of `hphp/hack/test` and, if fetched,
  `hphp/test`, and compares each tree with `hh_parse`'s: node kinds, byte
  ranges and fields. It prints a report per file and a summary (`--json` for
  a machine-readable one), and exits non-zero on a mismatch. `npm run
  suites:fetch` fetches the inputs at the pinned commit (`-- --hphp-test` adds
  `hphp/test`). Without `hh_parse`, `--snapshots` compares with the trees
  stored in `test/snapshots/hack-test.json.gz` (`hphp/hack/test` only, which is
  MIT licensed); CI runs this.
- `npm run generated`: 6,400 generated snippets for the two hard decisions of
  the grammar: whether `<` after a name starts type arguments, and where a
  keyword can be a name. `test/generated.json.gz` holds hh's verdict and
  tree for each; every snippet that hh accepts must give the same tree (all
  4,364 do), and of the 2,036 that hh rejects, 1,050 parse with an error
  here.
- `test/ast-grep`: ast-grep patterns with the matches they must find (see
  [ast-grep](#ast-grep)).

## Errors

tree-sitter-hack rejects what hh's parser rejects where the grammar can say
it: a call in a constant initializer, an assignment in an expression, a
write to `$this` or a call, a variadic parameter with a default value,
`empty(...)`, a property without a visibility, a modifier that a declaration
cannot have, a collection initializer for a class that is not a collection,
and so on. Such input parses with an `ERROR` or `MISSING` node.

hh also reports errors that depend on more than the grammar.
[`script/hh-only-errors.txt`](script/hh-only-errors.txt) lists the 49
full-fidelity error cases that parse without an error here, with the reason;
the corpus keeps them marked `:skip`.

| Reason | Cases |
| --- | ---: |
| Needs the names declared so far (redeclarations, duplicate names) | 9 |
| Depends on the kind or modifiers of the enclosing class (interface methods, abstract methods) | 8 |
| Needs the enclosing function or method (`$this` in a static method) | 5 |
| Position of a variadic parameter or a `fallthrough` in its list | 4 |
| Modifiers in any order without repeats (duplicate modifiers, two visibilities, abstract and private) | 4 |
| Needs the statements of a `concurrent` block | 3 |
| Depends on the current namespace, a method name or an attribute name | 5 |
| Needs the file's enabled unstable features | 2 |
| Case-insensitive keywords (`Namespace`), `namespace namespace\Foo` | 3 |
| Other: class constant and shape splat targets of assignments, `static::` in a default value, a dynamic method call with type arguments, compound module names, group use clauses | 6 |

## ast-grep

Hack variables start with `$`, so ast-grep needs an expando character for
its metavariables. tree-sitter-hack reads a name that starts with `µ` as a
variable where a variable can appear, and a metavariable that stands alone
in a list where a lone name is not Hack (a class body, a block, an enum, a
shape). Register the language with `µ` as the expando character:

```yaml
# sgconfig.yml
customLanguages:
  hack:
    libraryPath: hack.so   # tree-sitter build --output hack.so
    extensions: [hack, hck, hhi, php]
    expandoChar: µ
```

```sh
ast-grep run --custom-languages allow --lang hack --pattern 'class $C extends $P { $$$BODY }'
```

Lists are `list` nodes because a `field:` in an ast-grep rule checks only
the first child with that field. To test the items of a list, go through the
`list` node: `has: {field: argument_list, has: {regex: y}}` finds a call with
an argument that matches `y`, and `has: {field: modifiers, has: {regex:
^final$}}` a final class.

To see how a pattern parses, use `--debug-query=pattern`: it shows the
pattern that ast-grep matches with (`$X` as a metavariable). `--debug-query=ast`,
`cst` and `sexp` show the raw parse of the pattern text before ast-grep puts
`µ` for `$`, so they can show an `ERROR` where the pattern is fine.

`test/ast-grep/run.mjs` checks 28 patterns (expressions, names, types,
statements, members, parameters, arguments, attributes, class members) and 3
rules against expected matches with ast-grep 0.51.

## Performance

All 9,114 files of `hphp/hack/test` that hh accepts (9.3 MB), parsed with the
tree-sitter 0.27.2 CLI, best of three runs (`node script/perf.mjs`):

| Parser | Time | Speed | Files with an error |
| --- | ---: | ---: | ---: |
| tree-sitter-hack | 0.92 s | 10.1 MB/s | 0 |
| [slackhq/tree-sitter-hack](https://github.com/slackhq/tree-sitter-hack) `bc5b3a1` | 0.88 s | 10.6 MB/s | 1,642 |

`src/parser.c` has 9,200 states (slackhq's has 6,500).

## Naming

The tree is hh's full-fidelity parse tree (`hh_parse
--full-fidelity-json-parse-tree`), changed mechanically:

- a node has the `kind` that hh_parse prints (`function_call_expression`,
  `methodish_declaration`, `literal`, `markup_section`);
- a child has the field that hh's schema names, without the kind's prefix:
  hh's `function_call_receiver` is the field `receiver` of
  `function_call_expression`;
- a non-empty list is one `list` node with the list's field, as in hh; hh's
  `list_item` wrappers are flattened into it, so the items and separators of
  the list are its children, without a field (an empty list is absent);
- missing children are absent;
- tokens with variable text are named leaf nodes with hh's token kind names
  (`name`, `variable`, `decimal_literal`, `XHP_element_name`, ...); keywords
  and punctuation are anonymous; a child that is one of several keywords or
  operators (`operator`, `modifiers`, `keyword`) keeps its field;
- comments are extras named after hh's trivia kinds.

The table below is generated from hh's schema and `src/node-types.json` (`npm
run mapping-table`); CI checks that it is current.

| hh kind | tree-sitter-hack node | Fields | Children without a field (fixed tokens) |
| --- | --- | --- | --- |
| `list` | `list` | | The items and separators of a non-empty list |
| `end_of_file` | (none) | | hh ends every script with a zero-width `end_of_file` node; tree-sitter-hack leaves it out (see Differences). |
| `script` | `script` | `declarations` |  |
| `qualified_name` | `qualified_name` | `parts` |  |
| `module_name` | `module_name` | `parts` |  |
| `simple_type_specifier` | `simple_type_specifier` | `specifier` |  |
| `literal` | `literal` | `expression` |  |
| `prefixed_string` | `prefixed_string` | `name`, `str` |  |
| `prefixed_code` | `prefixed_code` | `body`, `prefix` | `left_backtick`, `right_backtick` |
| `variable` | `variable` | `expression` |  |
| `pipe_variable` | `pipe_variable` | `expression` |  |
| `file_attribute_specification` | `file_attribute_specification` | `attributes` | `left_double_angle`, `keyword`, `colon`, `right_double_angle` |
| `enum_declaration` | `enum_declaration` | `attribute_spec`, `base`, `enumerators`, `modifiers`, `name`, `type`, `use_clauses` | `keyword`, `colon`, `left_brace`, `right_brace` |
| `enum_use` | `enum_use` | `names` | `keyword`, `semicolon` |
| `enumerator` | `enumerator` | `name`, `value` | `equal`, `semicolon` |
| `enum_class_declaration` | `enum_class_declaration` | `attribute_spec`, `base`, `elements`, `extends_list`, `modifiers`, `name` | `enum_keyword`, `class_keyword`, `colon`, `extends`, `left_brace`, `right_brace` |
| `enum_class_enumerator` | `enum_class_enumerator` | `initializer`, `modifiers`, `name`, `type` | `semicolon` |
| `alias_declaration` | `alias_declaration` | `attribute_spec`, `constraint`, `generic_parameter`, `keyword`, `modifiers`, `module_kw_opt`, `name`, `type` | `equal`, `semicolon` |
| `context_alias_declaration` | `context_alias_declaration` | `as_constraint`, `attribute_spec`, `context`, `generic_parameter`, `name` | `keyword`, `equal`, `semicolon` |
| `case_type_declaration` | `case_type_declaration` | `attribute_spec`, `bounds`, `generic_parameter`, `modifiers`, `name`, `variants` | `case_keyword`, `type_keyword`, `as`, `equal`, `semicolon` |
| `case_type_variant` | `case_type_variant` | `type`, `where_clause` | `bar` |
| `property_declaration` | `property_declaration` | `attribute_spec`, `declarators`, `modifiers`, `type` | `semicolon` |
| `property_declarator` | `property_declarator` | `initializer`, `name` |  |
| `namespace_declaration` | `namespace_declaration` | `body`, `header` |  |
| `namespace_declaration_header` | `namespace_declaration_header` | `name` | `keyword` |
| `namespace_body` | `namespace_body` | `declarations` | `left_brace`, `right_brace` |
| `namespace_empty_body` | `namespace_empty_body` |  | `semicolon` |
| `namespace_use_declaration` | `namespace_use_declaration` | `clauses`, `kind` | `keyword`, `semicolon` |
| `namespace_group_use_declaration` | `namespace_group_use_declaration` | `clauses`, `kind`, `prefix` | `keyword`, `left_brace`, `right_brace`, `semicolon` |
| `namespace_use_clause` | `namespace_use_clause` | `alias`, `clause_kind`, `name` | `as` |
| `function_declaration` | `function_declaration` | `attribute_spec`, `body`, `declaration_header` |  |
| `function_declaration_header` | `function_declaration_header` | `contexts`, `modifiers`, `name`, `parameter_list`, `readonly_return`, `type`, `type_parameter_list`, `where_clause` | `keyword`, `left_paren`, `right_paren`, `colon` |
| `contexts` | `contexts` | `types` | `left_bracket`, `right_bracket` |
| `where_clause` | `where_clause` | `constraints` | `keyword` |
| `where_constraint` | `where_constraint` | `left_type`, `operator`, `right_type` |  |
| `methodish_declaration` | `methodish_declaration` | `attribute`, `function_body`, `function_decl_header`, `semicolon` |  |
| `methodish_trait_resolution` | `methodish_trait_resolution` | `attribute`, `function_decl_header`, `name` | `equal`, `semicolon` |
| `classish_declaration` | `classish_declaration` | `attribute`, `body`, `extends_keyword`, `extends_list`, `implements_keyword`, `implements_list`, `keyword`, `modifiers`, `name`, `type_parameters`, `xhp` |  |
| `class_alias_declaration` | `class_alias_declaration` | `keyword`, `name`, `original_name`, `original_type_parameters`, `type_parameters` | `attribute`, `modifiers`, `xhp`, `equal`, `semicolon` |
| `classish_body` | `classish_body` | `elements` | `left_brace`, `right_brace` |
| `trait_use` | `trait_use` | `names` | `keyword`, `semicolon` |
| `require_clause` | `require_clause` | `kind`, `name` | `keyword`, `semicolon` |
| `require_clause_constraint` | `require_clause_constraint` | `name`, `operator` | `keyword`, `this`, `semicolon` |
| `const_declaration` | `const_declaration` | `attribute_spec`, `declarators`, `modifiers`, `type_specifier` | `keyword`, `semicolon` |
| `constant_declarator` | `constant_declarator` | `initializer`, `name` |  |
| `type_const_declaration` | `type_const_declaration` | `attribute_spec`, `modifiers`, `name`, `type_constraints`, `type_parameters`, `type_specifier` | `keyword`, `type_keyword`, `equal`, `semicolon` |
| `context_const_declaration` | `context_const_declaration` | `constraint`, `ctx_list`, `modifiers`, `name`, `type_parameters` | `const_keyword`, `ctx_keyword`, `equal`, `semicolon` |
| `decorated_expression` | `decorated_expression` | `decorator`, `expression` |  |
| `named_argument` | `named_argument` | `expression`, `name` | `equal` |
| `parameter_declaration` | `parameter_declaration` | `attribute`, `call_convention`, `default_value`, `ellipsis`, `name`, `named`, `optional`, `pre_ellipsis`, `readonly`, `type`, `visibility` | `parameter_end` |
| `old_attribute_specification` | `old_attribute_specification` | `attributes` | `left_double_angle`, `right_double_angle` |
| `inclusion_expression` | `inclusion_expression` | `filename`, `require` |  |
| `inclusion_directive` | `inclusion_directive` | `expression` | `semicolon` |
| `compound_statement` | `compound_statement` | `statements` | `left_brace`, `right_brace` |
| `expression_statement` | `expression_statement` | `expression` | `semicolon` |
| `markup_section` | `markup_section` | `hashbang`, `suffix` |  |
| `markup_suffix` | `markup_suffix` | `name` | `less_than_question` |
| `unset_statement` | `unset_statement` | `variables` | `keyword`, `left_paren`, `right_paren`, `semicolon` |
| `using_statement_block_scoped` | `using_statement_block_scoped` | `await_keyword`, `body`, `expressions` | `using_keyword`, `left_paren`, `right_paren` |
| `using_statement_function_scoped` | `using_statement_function_scoped` | `await_keyword`, `expression` | `using_keyword`, `semicolon` |
| `while_statement` | `while_statement` | `body`, `condition` | `keyword`, `left_paren`, `right_paren` |
| `if_statement` | `if_statement` | `condition`, `else_clause`, `statement` | `keyword`, `left_paren`, `right_paren` |
| `else_clause` | `else_clause` | `statement` | `keyword` |
| `try_statement` | `try_statement` | `catch_clauses`, `compound_statement`, `finally_clause` | `keyword` |
| `catch_clause` | `catch_clause` | `body`, `type`, `variable` | `keyword`, `left_paren`, `right_paren` |
| `finally_clause` | `finally_clause` | `body` | `keyword` |
| `do_statement` | `do_statement` | `body`, `condition` | `keyword`, `while_keyword`, `left_paren`, `right_paren`, `semicolon` |
| `for_statement` | `for_statement` | `body`, `control`, `end_of_loop`, `initializer` | `keyword`, `left_paren`, `first_semicolon`, `second_semicolon`, `right_paren` |
| `foreach_statement` | `foreach_statement` | `await_keyword`, `body`, `collection`, `key`, `value` | `keyword`, `left_paren`, `as`, `arrow`, `right_paren` |
| `switch_statement` | `switch_statement` | `expression`, `sections` | `keyword`, `left_paren`, `right_paren`, `left_brace`, `right_brace` |
| `switch_section` | `switch_section` | `fallthrough`, `labels`, `statements` |  |
| `switch_fallthrough` | `switch_fallthrough` |  | `keyword`, `semicolon` |
| `case_label` | `case_label` | `expression` | `keyword`, `colon` |
| `default_label` | `default_label` |  | `keyword`, `colon` |
| `match_statement` | `match_statement` | `arms`, `expression` | `keyword`, `left_paren`, `right_paren`, `left_brace`, `right_brace` |
| `match_statement_arm` | `match_statement_arm` | `body`, `pattern` | `arrow` |
| `return_statement` | `return_statement` | `expression` | `keyword`, `semicolon` |
| `yield_break_statement` | `yield_break_statement` |  | `keyword`, `break`, `semicolon` |
| `throw_statement` | `throw_statement` | `expression` | `keyword`, `semicolon` |
| `break_statement` | `break_statement` |  | `keyword`, `semicolon` |
| `continue_statement` | `continue_statement` |  | `keyword`, `semicolon` |
| `echo_statement` | `echo_statement` | `expressions` | `keyword`, `semicolon` |
| `concurrent_statement` | `concurrent_statement` | `statement` | `keyword` |
| `simple_initializer` | `simple_initializer` | `value` | `equal` |
| `anonymous_class` | (none) | | In hh's schema, but hh's parser never produces it. |
| `anonymous_function` | `anonymous_function` | `async_keyword`, `attribute_spec`, `body`, `ctx_list`, `parameters`, `readonly_return`, `type`, `type_parameters`, `use` | `function_keyword`, `left_paren`, `right_paren`, `colon` |
| `anonymous_function_use_clause` | `anonymous_function_use_clause` | `variables` | `keyword`, `left_paren`, `right_paren` |
| `variable_pattern` | `variable_pattern` | `variable` |  |
| `constructor_pattern` | `constructor_pattern` | `constructor`, `members` | `left_paren`, `right_paren` |
| `refinement_pattern` | `refinement_pattern` | `specifier`, `variable` | `colon` |
| `lambda_expression` | `lambda_expression` | `async`, `attribute_spec`, `body`, `signature` | `arrow` |
| `lambda_signature` | `lambda_signature` | `contexts`, `function_keyword`, `parameters`, `readonly_return`, `type`, `type_parameters` | `left_paren`, `right_paren`, `colon` |
| `cast_expression` | `cast_expression` | `operand`, `type` | `left_paren`, `right_paren` |
| `scope_resolution_expression` | `scope_resolution_expression` | `name`, `operator`, `qualifier` |  |
| `member_selection_expression` | `member_selection_expression` | `name`, `object`, `operator` |  |
| `safe_member_selection_expression` | `safe_member_selection_expression` | `name`, `object`, `operator` |  |
| `embedded_member_selection_expression` | `embedded_member_selection_expression` | `name`, `object`, `operator` |  |
| `yield_expression` | `yield_expression` | `operand` | `keyword` |
| `prefix_unary_expression` | `prefix_unary_expression` | `operand`, `operator` |  |
| `postfix_unary_expression` | `postfix_unary_expression` | `operand`, `operator` |  |
| `binary_expression` | `binary_expression` | `left_operand`, `operator`, `right_operand` |  |
| `is_expression` | `is_expression` | `left_operand`, `operator`, `right_operand` |  |
| `as_expression` | `as_expression` | `left_operand`, `operator`, `right_operand` |  |
| `nullable_as_expression` | `nullable_as_expression` | `left_operand`, `operator`, `right_operand` |  |
| `conditional_expression` | `conditional_expression` | `alternative`, `consequence`, `test` | `question`, `colon` |
| `eval_expression` | `eval_expression` | `argument` | `keyword`, `left_paren`, `right_paren` |
| `isset_expression` | `isset_expression` | `argument_list` | `keyword`, `left_paren`, `right_paren` |
| `nameof_expression` | `nameof_expression` | `target` | `keyword` |
| `function_call_expression` | `function_call_expression` | `argument_list`, `receiver`, `type_args` | `left_paren`, `right_paren` |
| `function_pointer_expression` | `function_pointer_expression` | `receiver`, `type_args` |  |
| `parenthesized_expression` | `parenthesized_expression` | `expression` | `left_paren`, `right_paren` |
| `braced_expression` | `braced_expression` | `expression` | `left_brace`, `right_brace` |
| `et_splice_expression` | `et_splice_expression` | `expression` | `dollar`, `left_brace`, `right_brace` |
| `embedded_braced_expression` | `embedded_braced_expression` | `expression` | `left_brace`, `right_brace` |
| `list_expression` | `list_expression` | `members` | `keyword`, `left_paren`, `right_paren` |
| `collection_literal_expression` | `collection_literal_expression` | `initializers`, `name` | `left_brace`, `right_brace` |
| `object_creation_expression` | `object_creation_expression` | `object` | `new_keyword` |
| `constructor_call` | `constructor_call` | `argument_list`, `type` | `left_paren`, `right_paren` |
| `darray_intrinsic_expression` | `darray_intrinsic_expression` | `explicit_type`, `members` | `keyword`, `left_bracket`, `right_bracket` |
| `dictionary_intrinsic_expression` | `dictionary_intrinsic_expression` | `explicit_type`, `members` | `keyword`, `left_bracket`, `right_bracket` |
| `keyset_intrinsic_expression` | `keyset_intrinsic_expression` | `explicit_type`, `members` | `keyword`, `left_bracket`, `right_bracket` |
| `varray_intrinsic_expression` | `varray_intrinsic_expression` | `explicit_type`, `members` | `keyword`, `left_bracket`, `right_bracket` |
| `vector_intrinsic_expression` | `vector_intrinsic_expression` | `explicit_type`, `members` | `keyword`, `left_bracket`, `right_bracket` |
| `element_initializer` | `element_initializer` | `key`, `value` | `arrow` |
| `subscript_expression` | `subscript_expression` | `index`, `receiver` | `left_bracket`, `right_bracket` |
| `embedded_subscript_expression` | `embedded_subscript_expression` | `index`, `receiver` | `left_bracket`, `right_bracket` |
| `awaitable_creation_expression` | `awaitable_creation_expression` | `attribute_spec`, `compound_statement` | `async` |
| `xhp_children_declaration` | `xhp_children_declaration` | `expression` | `keyword`, `semicolon` |
| `xhp_children_parenthesized_list` | `xhp_children_parenthesized_list` | `xhp_children` | `left_paren`, `right_paren` |
| `xhp_category_declaration` | `xhp_category_declaration` | `categories` | `keyword`, `semicolon` |
| `xhp_enum_type` | `xhp_enum_type` | `like`, `values` | `keyword`, `left_brace`, `right_brace` |
| `xhp_lateinit` | `xhp_lateinit` |  | `at`, `keyword` |
| `xhp_required` | `xhp_required` |  | `at`, `keyword` |
| `xhp_class_attribute_declaration` | `xhp_class_attribute_declaration` | `attributes` | `keyword`, `semicolon` |
| `xhp_class_attribute` | `xhp_class_attribute` | `initializer`, `name`, `required`, `type` |  |
| `xhp_simple_class_attribute` | `xhp_simple_class_attribute` | `type` |  |
| `xhp_simple_attribute` | `xhp_simple_attribute` | `expression`, `name` | `equal` |
| `xhp_spread_attribute` | `xhp_spread_attribute` | `expression` | `left_brace`, `spread_operator`, `right_brace` |
| `xhp_open` | `xhp_open` | `attributes`, `name`, `right_angle` | `left_angle` |
| `xhp_expression` | `xhp_expression` | `body`, `close`, `open` |  |
| `xhp_close` | `xhp_close` | `name` | `left_angle`, `right_angle` |
| `type_constant` | `type_constant` | `left_type`, `right_type`, `separator` |  |
| `vector_type_specifier` | `vector_type_specifier` | `trailing_comma`, `type` | `keyword`, `left_angle`, `right_angle` |
| `keyset_type_specifier` | `keyset_type_specifier` | `trailing_comma`, `type` | `keyword`, `left_angle`, `right_angle` |
| `tuple_type_explicit_specifier` | `tuple_type_explicit_specifier` | `types` | `keyword`, `left_angle`, `right_angle` |
| `varray_type_specifier` | `varray_type_specifier` | `trailing_comma`, `type` | `keyword`, `left_angle`, `right_angle` |
| `function_ctx_type_specifier` | `function_ctx_type_specifier` | `variable` | `keyword` |
| `type_parameter` | `type_parameter` | `attribute_spec`, `constraints`, `name`, `reified`, `variance` |  |
| `type_constraint` | `type_constraint` | `keyword`, `type` |  |
| `context_constraint` | `context_constraint` | `ctx_list`, `keyword` |  |
| `darray_type_specifier` | `darray_type_specifier` | `key`, `trailing_comma`, `value` | `keyword`, `left_angle`, `comma`, `right_angle` |
| `dictionary_type_specifier` | `dictionary_type_specifier` | `members` | `keyword`, `left_angle`, `right_angle` |
| `closure_type_specifier` | `closure_type_specifier` | `contexts`, `parameter_list`, `readonly_keyword`, `readonly_return`, `return_type`, `type_parameters` | `outer_left_paren`, `function_keyword`, `inner_left_paren`, `inner_right_paren`, `colon`, `outer_right_paren` |
| `closure_parameter_type_specifier` | `closure_parameter_type_specifier` | `call_convention`, `ellipsis`, `name`, `named`, `optional`, `pre_ellipsis`, `readonly`, `type` |  |
| `tuple_or_union_or_intersection_element_type_specifier` | `tuple_or_union_or_intersection_element_type_specifier` | `ellipsis`, `optional`, `pre_ellipsis`, `type` |  |
| `type_refinement` | `type_refinement` | `members`, `type` | `keyword`, `left_brace`, `right_brace` |
| `type_in_refinement` | `type_in_refinement` | `constraints`, `name`, `type`, `type_parameters` | `keyword`, `equal` |
| `ctx_in_refinement` | `ctx_in_refinement` | `constraints`, `ctx_list`, `name`, `type_parameters` | `keyword`, `equal` |
| `classname_type_specifier` | `classname_type_specifier` | `trailing_comma`, `type` | `keyword`, `left_angle`, `right_angle` |
| `class_ptr_type_specifier` | `class_ptr_type_specifier` | `keyword`, `trailing_comma`, `type` | `left_angle`, `right_angle` |
| `field_specifier` | `field_specifier` | `name`, `question`, `type` | `arrow` |
| `absent_field_specifier` | `absent_field_specifier` | `name` | `keyword` |
| `field_initializer` | `field_initializer` | `name`, `value` | `arrow` |
| `shape_type_specifier` | `shape_type_specifier` | `ellipsis`, `ellipsis_type`, `fields` | `keyword`, `left_paren`, `right_paren` |
| `shape_splat_specifier` | `shape_splat_specifier` | `type` | `ellipsis` |
| `shape_splat_expression` | `shape_splat_expression` | `expression` | `ellipsis` |
| `shape_expression` | `shape_expression` | `ellipsis`, `fields` | `keyword`, `left_paren`, `right_paren` |
| `tuple_expression` | `tuple_expression` | `ellipsis`, `items` | `keyword`, `left_paren`, `right_paren` |
| `generic_type_specifier` | `generic_type_specifier` | `argument_list`, `class_type` |  |
| `nullable_type_specifier` | `nullable_type_specifier` | `type` | `question` |
| `like_type_specifier` | `like_type_specifier` | `type` | `tilde` |
| `attributized_specifier` | `attributized_specifier` | `attribute_spec`, `type` |  |
| `reified_type_argument` | `reified_type_argument` | `reified`, `type` |  |
| `type_arguments` | `type_arguments` | `types` | `left_angle`, `right_angle` |
| `type_parameters` | `type_parameters` | `parameters` | `left_angle`, `right_angle` |
| `tuple_type_specifier` | `tuple_type_specifier` | `types` | `left_paren`, `right_paren` |
| `union_type_specifier` | `union_type_specifier` | `types` | `left_paren`, `right_paren` |
| `intersection_type_specifier` | `intersection_type_specifier` | `types` | `left_paren`, `right_paren` |
| `error` | (none) | | hh's error recovery node; tree-sitter produces `ERROR` and `MISSING` nodes instead. |
| `list_item` | (none) | | Flattened into `list`: the items and separators of a list are children of its `list` node, without a field. |
| `enum_class_label` | `enum_class_label` | `expression`, `qualifier` | `hash` |
| `module_declaration` | `module_declaration` | `attribute_spec`, `name` | `new_keyword`, `module_keyword`, `left_brace`, `right_brace` |
| `module_membership_declaration` | `module_membership_declaration` | `name` | `module_keyword`, `semicolon` |
| `package_expression` | `package_expression` | `name` | `keyword` |

| hh token kind | tree-sitter-hack node |
| --- | --- |
| `error_token` | (none): Error recovery; tree-sitter produces `ERROR` nodes instead. |
| `name` | `name` |
| `variable` | `variable` |
| `decimal_literal` | `decimal_literal` |
| `octal_literal` | `octal_literal` |
| `hexadecimal_literal` | `hexadecimal_literal` |
| `binary_literal` | `binary_literal` |
| `floating_literal` | `floating_literal` |
| `single_quoted_string_literal` | `single_quoted_string_literal` |
| `double_quoted_string_literal` | `double_quoted_string_literal` |
| `double_quoted_string_literal_head` | `double_quoted_string_literal_head` |
| `string_literal_body` | `string_literal_body` |
| `double_quoted_string_literal_tail` | `double_quoted_string_literal_tail` |
| `heredoc_string_literal` | `heredoc_string_literal` |
| `heredoc_string_literal_head` | `heredoc_string_literal_head` |
| `heredoc_string_literal_tail` | `heredoc_string_literal_tail` |
| `nowdoc_string_literal` | `nowdoc_string_literal` |
| `boolean_literal` | `boolean_literal` |
| `XHP_category_name` | `XHP_category_name` |
| `XHP_element_name` | `XHP_element_name` |
| `XHP_class_name` | `XHP_class_name` |
| `XHP_string_literal` | `XHP_string_literal` |
| `XHP_body` | `XHP_body` |
| `XHP_comment` | `XHP_comment` |
| `hashbang` | `hashbang` |
| `end_of_file` | (none): The token of the `end_of_file` node, which tree-sitter-hack leaves out. |

| hh trivia kind | tree-sitter-hack node |
| --- | --- |
| `whitespace` | (none): whitespace |
| `end_of_line` | (none): whitespace |
| `delimited_comment` | `delimited_comment` |
| `single_line_comment` | `single_line_comment` |
| `fix_me` | `fix_me` |
| `ignore` | `ignore` |
| `ignore_error` | `ignore_error` |
| `fall_through` | `fall_through` |
| `extra_token_error` | (none): error recovery |

## Differences

| Difference | |
| --- | --- |
| `end_of_file` | hh ends every script with a zero-width `end_of_file` node, which holds nothing. tree-sitter-hack leaves it out: a zero-width last child would make every ast-grep pattern that is a whole statement or declaration two nodes (ast-grep's `MultipleNode` error). The script still ends at the end of the file. |
| `list_item` | Flattened into `list`. A non-empty list is one `list` node with the list's field, as in hh; its items and separators are children of the `list` node, without a field. (The list is kept because ast-grep's `field:` checks only the first child with a field.) |
| `hashbang` | hh's `#!` token also spans the blank lines before it; tree-sitter-hack's starts at `#!`, the blank lines being whitespace (so that a file can start with a blank line and a heredoc). The script then starts at `#!` too. |
| `script` | Starts at the first comment of the file, where tree-sitter's root node starts; hh starts it at the first token. |
| `context_const_declaration` | hh accepts an attribute before a context constant but drops it from its tree (as skipped tokens); tree-sitter-hack keeps it as an `old_attribute_specification` child without a field. |
| comments | Comments are extras named after hh's trivia kinds (`single_line_comment`, `delimited_comment`, `fix_me`, `ignore_error`, `ignore`, `fall_through`); whitespace is not a node. |

## License

MIT; see [LICENSE](LICENSE). The test corpus and the expected trees come from
Hack's MIT-licensed tests; see [THIRD_PARTY/NOTICE](THIRD_PARTY/NOTICE).
