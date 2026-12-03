/**
 * @file Hack grammar for tree-sitter, following Hack's full-fidelity parser
 * @author Vladimir Makaev <vmakaev@gmail.com>
 * @license MIT
 *
 * Node kinds, field names and tree shapes follow the full-fidelity parse tree
 * that Hack's own parser produces (`hh_parse --full-fidelity-json-parse-tree`),
 * with these mechanical changes:
 *
 * - a child gets the field named by the schema without the kind's prefix
 *   (`function_call_receiver` becomes `receiver`);
 * - `list` and `list_item` wrappers are flattened into their parent;
 * - missing children are absent;
 * - tokens with variable text (names, variables, literals, XHP pieces) are
 *   named leaf nodes; keywords and punctuation are anonymous.
 *
 * README.md lists the few deliberate differences.
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Operator precedences of Hack's parser (hphp/hack/src/parser/operator.rs).
const PREC = {
  include: 1,
  print: 5,
  assignment: 6,
  pipe: 7,
  conditional: 8,
  coalesce: 9,
  logical_or: 10,
  logical_and: 11,
  bit_or: 12,
  bit_xor: 13,
  bit_and: 14,
  equality: 15,
  comparison: 16,
  shift: 17,
  additive: 18,
  multiplicative: 19,
  unary: 20,
  is: 21,
  cast: 22, // also @, prefix ++ and --, and **
  await: 23, // also delay, readonly, postfix ++ and --
  clone: 24, // also nameof
  call: 26, // also enum class labels
  new: 27,
  member: 28,
  index: 29,
  scope: 30,
  dollar: 31,
  package: 32,
};

// A name starts with a letter, an underscore or any byte from 0x7f up (any
// non-ASCII character), and continues with those and digits.
const NAME_START = '[^\\x00-\\x40\\x5b-\\x5e\\x60\\x7b-\\x7e]';
const NAME_CHAR = '[^\\x00-\\x2f\\x3a-\\x40\\x5b-\\x5e\\x60\\x7b-\\x7e]';
const NAME = NAME_START + NAME_CHAR + '*';
// An XHP name: a label, then `:` or `-` and another label, any number of times.
const XHP_NAME = NAME + '(?:[:-]' + NAME + ')*';

// Keywords that name a primitive type.
const PRIMITIVE_TYPES = ['arraykey', 'bool', 'boolean', 'darray', 'dict', 'double', 'float', 'int', 'integer',
  'keyset', 'mixed', 'noreturn', 'num', 'real', 'resource', 'string', 'this', 'varray', 'vec', 'void', 'xhp'];

// Keywords that can be the class of a generic type (`int<...>` parses).
const GENERIC_KEYWORDS = ['arraykey', 'binary', 'bool', 'boolean', 'category', 'double', 'float', 'int', 'integer',
  'mixed', 'noreturn', 'num', 'real', 'resource', 'string', 'void', 'xhp'];

// Keywords that Hack reads as a name where a name is expected in an
// expression (non-reserved keywords).
const NON_RESERVED = ['arraykey', 'attribute', 'binary', 'bool', 'boolean', 'category', 'children', 'classname',
  'darray', 'dict', 'double', 'enum', 'fallthrough', 'file', 'float', 'int', 'integer', 'is', 'keyset', 'match',
  'mixed', 'newctx', 'newtype', 'noreturn', 'num', 'parent', 'real', 'reify', 'resource', 'self', 'string', 'super',
  'this', 'type', 'varray', 'vec', 'void', 'with', 'where', 'xhp', 'internal', 'let', 'optional', 'absent'];

// Every keyword of Hack's lexer (Hack reads any of them as a name in some
// positions, such as the name of a constant).
const KEYWORDS = [
  '__construct', 'absent', 'abstract', 'arraykey', 'as', 'async', 'attribute', 'await', 'binary', 'bool',
  'boolean', 'break', 'case', 'catch', 'category', 'children', 'class', 'classname', 'clone', 'concurrent',
  'const', 'continue', 'ctx', 'darray', 'default', 'delay', 'dict', 'do', 'double', 'echo',
  'else', 'empty', 'endif', 'enum', 'eval', 'extends', 'fallthrough', 'file', 'final', 'finally',
  'float', 'for', 'foreach', 'function', 'global', 'if', 'implements', 'include', 'include_once', 'inout',
  'instanceof', 'insteadof', 'int', 'integer', 'interface', 'internal', 'is', 'isset', 'keyset', 'lateinit',
  'let', 'list', 'match', 'mixed', 'module', 'named', 'nameof', 'namespace', 'new', 'newctx',
  'newtype', 'noreturn', 'num', 'optional', 'package', 'parent', 'print', 'private', 'protected', 'public',
  'readonly', 'real', 'reify', 'require', 'require_once', 'required', 'resource', 'return', 'self', 'shape',
  'static', 'string', 'super', 'switch', 'this', 'throw', 'trait', 'try', 'tuple', 'type',
  'unset', 'use', 'using', 'var', 'varray', 'vec', 'void', 'where', 'while', 'with',
  'xhp', 'yield',
];

// Every spelling of a word in upper and lower case letters.
function anyCase(word) {
  let out = [''];
  for (const c of word) out = out.flatMap(p => [p + c, p + c.toUpperCase()]);
  return out;
}

function functionHeader($, named, modifiers) {
  return seq(
    optional(field('modifiers', alias(modifiers, $.list))),
    'function',
    ...(named ? [field('name', choice($.name, '__construct'))] : []),
    optional(field('type_parameter_list', $.type_parameters)),
    field('parameter_list', list($, '_parameters_parens')),
    optional(field('contexts', $.contexts)),
    optional($._return_type),
    optional(field('where_clause', $.where_clause)),
  );
}


function listMembers(member) {
  return choice(seq(optional(member), repeat1(seq(',', optional(member)))), member);
}

function cxIntrinsic($, keyword, members) {
  return seq(
    keyword,
    optional(field('explicit_type', $.type_arguments)),
    field('members', list($, members)),
  );
}

function classishNameAndParents($, canExtend, canImplement) {
  return [
    field('name', choice($.name, $.XHP_class_name, $._reserved_type_name)),
    optional(field('type_parameters', $.type_parameters)),
    ...(canExtend ? [optional(seq(
      field('extends_keyword', 'extends'),
      field('extends_list', list($, '_type_specifier_list')),
    ))] : []),
    ...(canImplement ? [optional(seq(
      field('implements_keyword', 'implements'),
      field('implements_list', list($, '_type_specifier_list')),
    ))] : []),
  ];
}

// The kinds of types.
const TYPE_KINDS = [
  'simple_type_specifier', 'generic_type_specifier', 'type_constant', 'nullable_type_specifier', 'like_type_specifier', 'attributized_specifier', 'tuple_type_specifier', 'union_type_specifier', 'intersection_type_specifier', 'closure_type_specifier', 'shape_type_specifier', 'vector_type_specifier', 'keyset_type_specifier', 'varray_type_specifier', 'darray_type_specifier', 'dictionary_type_specifier', 'tuple_type_explicit_specifier', 'classname_type_specifier', 'class_ptr_type_specifier', 'type_refinement',
];

function sep1(separator, rule) {
  return seq(rule, repeat(seq(separator, rule)));
}

// One or more items separated by commas, with an optional trailing comma.
function commaSep1Trailing(rule) {
  return seq(rule, repeat(seq(',', rule)), optional(','));
}

// A possibly empty comma list in field `name`.
function commaList(name, rule) {
  return optional(field(name, commaSep1Trailing(rule)));
}

// hh wraps every non-empty list in a `list` node (its `list_item`s are
// flattened into it): `name` is the hidden rule of the items and separators,
// and of the tokens around them for a delimited list.
function list($, name) {
  return alias($[name], $.list);
}

export default grammar({
  name: 'hack',

  word: $ => $.name,

  externals: $ => [
    $.hashbang,
    $._dollar_dollar,
    $.double_quoted_string_literal,
    $.double_quoted_string_literal_head,
    $.string_literal_body,
    $.double_quoted_string_literal_tail,
    $.heredoc_string_literal,
    $.heredoc_string_literal_head,
    $.heredoc_string_literal_tail,
    $.nowdoc_string_literal,
    $._embedded_arrow,
    $._embedded_left_bracket,
    $.XHP_body,
    $.XHP_comment,
    $._question_as,
    $._type_arguments_less_than,
    $._metavariable,
    $._collection_values,
    $._collection_keys_and_values,
    $._collection_any,
    // The backticks of an expression tree, and `${` in one: the scanner keeps
    // track of whether it is in an expression tree.
    $._expression_tree_open,
    $._expression_tree_close,
    $._splice_open,
    $._splice_close,
    // The `as` of a foreach, where the collection can end: Hack ends the
    // collection at its first `as`, so `$a ?? $b as $x` is not `$b as ...`.
    $._foreach_as,
    // Never read: a rule that ends with it rejects what it starts with, like
    // Hack's parser does (`empty(...)`, a superglobal).
    $._never,
    $._error_sentinel,
  ],

  extras: $ => [
    /[ \t\r\n]/,
    $.single_line_comment,
    $.fall_through,
    $.delimited_comment,
    $.fix_me,
    $.ignore_error,
    $.ignore,
  ],

  // `_expression` is not a supertype: it also holds the rules that reject
  // what Hack's parser reads and rejects.
  supertypes: $ => [
    $._declaration,
    $._statement,
    $._type_specifier,
  ],

  inline: $ => [
    $._class_name,
  ],

  conflicts: $ => [
    [$._expression, $.lambda_signature],
    [$._expression, $.parameter_declaration],
    [$.simple_type_specifier, $._expression],
    [$.simple_type_specifier, $.generic_type_specifier],
    [$.simple_type_specifier, $.generic_type_specifier, $._expression],
    [$.simple_type_specifier, $.type_constant],
    [$.simple_type_specifier, $.type_constant, $.generic_type_specifier],
    [$.function_call_expression, $.function_pointer_expression],
    [$._expression, $.function_call_expression, $.function_pointer_expression],
    [$.tuple_type_specifier, $.union_type_specifier, $.intersection_type_specifier],
    [$.qualified_name],
    [$.scope_resolution_expression, $.generic_type_specifier],
    [$._expression, $.generic_type_specifier],
    [$._modifier, $.anonymous_function],
    [$._type_arguments_receiver, $._expression_generic_type_specifier],
    [$._modifier, $.lambda_expression, $.anonymous_function],
    [$.match_statement, $._non_reserved_keyword],
    [$._non_reserved_keyword, $.darray_intrinsic_expression],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.darray_intrinsic_expression],
    [$._non_reserved_keyword, $.dictionary_intrinsic_expression],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.dictionary_intrinsic_expression],
    [$._non_reserved_keyword, $.keyset_intrinsic_expression],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.keyset_intrinsic_expression],
    [$._non_reserved_keyword, $.varray_intrinsic_expression],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.varray_intrinsic_expression],
    [$._non_reserved_keyword, $.vector_intrinsic_expression],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.vector_intrinsic_expression],
    [$.inclusion_directive, $._expression],
    [$.constructor_call, $._class_name_type_specifier],
    [$.constructor_call, $._designator_scope_resolution],
    [$._expression, $.type_constant],
    [$._type_arguments_receiver, $.generic_type_specifier, $._expression_generic_type_specifier],
    [$._parameter_name, $.variable],
    [$.variable, $.type_constant],
    [$.parameter_declaration, $._non_reserved_keyword],
    [$._non_reserved_keyword, $.class_ptr_type_specifier],
    [$._non_reserved_keyword, $.simple_type_specifier],
    [$._non_reserved_keyword, $.generic_type_specifier],
    [$._non_reserved_keyword, $.type_constant],
    [$._non_reserved_keyword, $.classname_type_specifier],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.darray_intrinsic_expression, $.darray_type_specifier],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.dictionary_intrinsic_expression, $.dictionary_type_specifier],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.keyset_intrinsic_expression, $.keyset_type_specifier],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.varray_intrinsic_expression, $.varray_type_specifier],
    [$._non_reserved_keyword, $._type_arguments_receiver, $.vector_intrinsic_expression, $.vector_type_specifier],
    [$.literal, $.simple_type_specifier],
    [$._expression, $._prefix_type_specifier],
    [$.parameter_declaration, $._non_reserved_keyword, $.tuple_or_union_or_intersection_element_type_specifier],
    [$.parameter_declaration, $.tuple_or_union_or_intersection_element_type_specifier],
    [$._statement_expression, $.parenthesized_expression],
    [$._non_reserved_keyword, $._optional_expression],
    [$._type_specifier, $.type_constant],
    [$._expression, $.type_constant, $._shape_key_constant],
    [$._non_reserved_keyword, $.absent_field_specifier],
    [$._parameter_name, $.tuple_or_union_or_intersection_element_type_specifier],
    [$._scope_member_name, $.type_constant],
    [$.shape_expression, $.shape_type_specifier],
    [$.qualified_name, $.simple_type_specifier],
    [$.qualified_name, $._expression],
    [$._parameter_name, $.closure_parameter_type_specifier],
    [$.parameter_declaration, $.closure_parameter_type_specifier],
    [$._expression, $.simple_type_specifier, $.type_constant],
    [$._non_reserved_keyword, $.simple_type_specifier, $.type_constant],
    [$._non_reserved_keyword, $.darray_intrinsic_expression, $.simple_type_specifier],
    [$._non_reserved_keyword, $.dictionary_intrinsic_expression, $.simple_type_specifier],
    [$._non_reserved_keyword, $.keyset_intrinsic_expression, $.simple_type_specifier],
    [$._non_reserved_keyword, $.varray_intrinsic_expression, $.simple_type_specifier],
    [$._non_reserved_keyword, $.vector_intrinsic_expression, $.simple_type_specifier],
    [$._null, $._keyword_as_name],
    [$._keyword_as_name, $.simple_type_specifier],
    [$._keyword_as_name, $.classname_type_specifier],
    [$._scope_member_name, $._shape_key_constant],
    [$.qualified_name, $.constructor_call],
    [$.type_arguments, $.darray_type_specifier],
    [$.type_arguments, $.dictionary_type_specifier],
    [$.generic_type_specifier, $._expression_generic_type_specifier],
    [$.lambda_signature, $.tuple_type_specifier],
    [$._modifier, $.enum_class_enumerator],
    [$.switch_fallthrough, $._non_reserved_keyword],
    [$._expression, $._shape_key_constant],
    [$.type_arguments, $.keyset_type_specifier],
    [$.type_arguments, $.varray_type_specifier],
    [$.type_arguments, $.vector_type_specifier],
    [$.constructor_call, $._designator],
    [$.constructor_call, $._designator_subscript],
    [$.constructor_call, $._designator_member_selection],
    [$.constructor_call, $._designator_safe_member_selection],
    [$.qualified_name, $._qualified_name_from_root],
    [$.qualified_name, $._qualified_name_from_namespace],
    [$.trait_use, $.simple_type_specifier],
    [$.qualified_name, $.constructor_call, $._qualified_name_from_root],
    [$._type_arguments_receiver, $.generic_type_specifier],
    [$.function_pointer_expression, $._expression_generic_type_specifier],
    [$.namespace_declaration_header, $._expression],
    [$._expression, $.lambda_expression],
    [$._modifier, $._visibility],
    [$._modifier, $._property_modifiers],
    [$._type_specifier, $.type_refinement],
    [$._modifier, $.const_declaration, $.type_const_declaration],
    [$._lvalue_variable, $.variable],
    [$.alias_declaration, $.case_type_declaration, $.enum_declaration, $.enum_class_declaration, $._toplevel_function_header, $.classish_declaration],
    [$.enum_class_declaration, $.classish_declaration],
    [$.alias_declaration, $.case_type_declaration, $.enum_declaration, $.enum_class_declaration, $.classish_declaration],
    [$._toplevel_function_header, $.lambda_expression, $.anonymous_function],
    [$._lvalue, $._expression],
    [$._lvalue, $.prefix_unary_expression],
    [$._parameter_name, $._lvalue_variable, $.variable],
    [$._rejected_variable, $._rejected_expression],
    [$.lambda_signature],
    [$.lambda_signature, $.anonymous_function],
    [$._lvalue, $._unset_target],
    [$.literal, $._plain_string_literal],
    [$._expression, $.field_initializer],
    [$.braced_expression, $.et_splice_expression],
    [$._parameter_name, $._lvalue_variable],
    [$._list_members, $._lvalue_list],
    [$.list_expression, $._lvalue_list],
    [$._namespace_use, $._declaration],
    [$.enum_class_declaration, $.const_declaration, $.classish_declaration],
    [$._list_members, $._lvalue_list_members],
    [$._qualified_name_parts],
    [$._shape_expression_fields],
    [$._type_specifier_list, $._type_arguments_types],
    [$.keyset_type_specifier, $._type_arguments_types],
    [$._shape_expression_fields, $._shape_type_specifier_fields],
    [$.varray_type_specifier, $._type_arguments_types],
    [$.vector_type_specifier, $._type_arguments_types],
    [$._expression, $._qualified_name_parts],
    [$.simple_type_specifier, $._qualified_name_parts],
    [$._shape_type_specifier_fields],
    [$.simple_type_specifier, $._trait_use_names],
    [$.darray_type_specifier, $._type_arguments_types],
    [$.parameter_declaration, $._non_reserved_keyword, $.tuple_or_union_or_intersection_element_type_specifier, $.closure_parameter_type_specifier],
    [$.parameter_declaration, $.tuple_or_union_or_intersection_element_type_specifier, $.closure_parameter_type_specifier],
    [$.tuple_or_union_or_intersection_element_type_specifier, $.closure_parameter_type_specifier],
    [$._list_members_parens, $._lvalue_list_members_parens],
    [$._shape_expression_fields_parens, $._shape_type_specifier_fields_parens],
    [$._parameters_parens, $._closure_type_specifier_parameter_list_parens],
    // (end of conflicts)
  ],

  rules: {
    // ------------------------------------------------------------------
    // Script

    // hh ends the script with a zero-width end_of_file node; tree-sitter-hack
    // leaves it out (README.md: Differences).
    // Once a file has a namespace in braces, all its code is in such
    // namespaces (but `use`, file attributes and `module`).
    script: $ => optional(field('declarations', list($, '_script_declarations'))),

    _script_declarations: $ => choice(
      seq($.markup_section, optional($._script_body)),
      $._script_body,
    ),

    _script_body: $ => choice(
      repeat1(choice($._declaration, $._metavariable_name)),
      seq(
        repeat($._namespace_use),
        alias($._bracketed_namespace, $.namespace_declaration),
        repeat(choice(alias($._bracketed_namespace, $.namespace_declaration), $._namespace_use)),
      ),
    ),

    _namespace_use: $ => choice($.namespace_use_declaration, $.namespace_group_use_declaration,
      $.file_attribute_specification, $.module_membership_declaration),

    markup_section: $ => choice(
      seq(field('hashbang', $.hashbang), optional(field('suffix', $.markup_suffix))),
      field('suffix', $.markup_suffix),
    ),

    // Hack's lexer reads the language name right after `<?`, with no trivia.
    markup_suffix: $ => prec.right(seq(
      '<?',
      optional(field('name', alias(token.immediate(new RegExp(NAME_START + '+')), $.name))),
    )),

    // ------------------------------------------------------------------
    // Lexical

    name: _ => new RegExp(NAME),

    // A variable; also an ast-grep metavariable (`µX`), written with the
    // expando character µ that ast-grep puts for `$` in patterns. Where a
    // variable can appear, a name that starts with µ is read as a variable.
    _variable_token: _ => token(prec(1, new RegExp('\\$' + NAME + '|\u00b5+' + NAME))),

    decimal_literal: _ => /[1-9][0-9]*|0/,
    // Hack reads 09 as an octal literal and reports the digit later.
    octal_literal: _ => /0[0-9]+/,
    hexadecimal_literal: _ => /0[xX][0-9a-fA-F]+/,
    binary_literal: _ => /0[bB][01]+/,
    floating_literal: _ => token(choice(
      /[0-9]+\.[0-9]*([eE][+-]?[0-9]+)?/,
      /\.[0-9]+([eE][+-]?[0-9]+)?/,
      /[0-9]+[eE][+-]?[0-9]+/,
    )),
    single_quoted_string_literal: _ => /'([^'\\]|\\[\s\S])*'/,
    // Hack reads true, false and null in any case. Every spelling is a keyword,
    // so that it can still be a name where only a name can appear.
    _boolean_literal: $ => choice(...[...anyCase('true'), ...anyCase('false')].map(b => alias(b, $.boolean_literal))),
    _null: _ => choice(...anyCase('null').map(n => alias(n, 'null'))),

    single_line_comment: _ => token(seq('//', /[^\r\n]*/)),
    fall_through: _ => token(prec(1, seq('//', /[ \t]*/, 'FALLTHROUGH', /[^\r\n]*/))),
    delimited_comment: _ => token(seq('/*', /[^*]*\*+([^/*][^*]*\*+)*/, '/')),
    fix_me: _ => token(prec(1, seq('/*', /[ \t]*/, 'HH_FIXME', /[^*]*\*+([^/*][^*]*\*+)*/, '/'))),
    ignore_error: _ => token(prec(2, seq('/*', /[ \t]*/, 'HH_IGNORE_ERROR', /[^*]*\*+([^/*][^*]*\*+)*/, '/'))),
    ignore: _ => token(prec(1, seq('/*', /[ \t]*/, 'HH_IGNORE', /[^*]*\*+([^/*][^*]*\*+)*/, '/'))),

    XHP_class_name: _ => new RegExp(':' + XHP_NAME),
    // Over `name` where both can be read: after a type, Hack reads an XHP
    // attribute name where `with` could start a refinement.
    XHP_element_name: _ => token(prec(1, new RegExp(XHP_NAME))),
    XHP_category_name: _ => new RegExp('%' + XHP_NAME),
    XHP_string_literal: _ => /"[^"]*"/,

    qualified_name: $ => field('parts', list($, '_qualified_name_parts')),

    // A qualified name that ends with `\`, before the braces of a group use.
    _group_use_prefix: $ => field('parts', list($, '_group_use_prefix_parts')),

    module_name: $ => field('parts', list($, '_module_name_parts')),

    _class_name: $ => choice($.name, $.qualified_name),

    // ------------------------------------------------------------------
    // Declarations

    _declaration: $ => choice(
      $.inclusion_directive,
      $.alias_declaration,
      $.context_alias_declaration,
      $.case_type_declaration,
      $.enum_declaration,
      $.enum_class_declaration,
      alias($._unbracketed_namespace, $.namespace_declaration),
      $.namespace_use_declaration,
      $.namespace_group_use_declaration,
      $.classish_declaration,
      $.class_alias_declaration,
      $.function_declaration,
      $.const_declaration,
      $.file_attribute_specification,
      $.module_declaration,
      $.module_membership_declaration,
      $._statement,
    ),

    // An ast-grep metavariable that stands alone in a list where a lone name
    // is not Hack: `class $C { $$$BODY }`. The scanner reads it only before
    // the end of the list (`}`, `)`, `]`, `,` or the end of the pattern).
    _metavariable_name: $ => alias($._metavariable, $.name),

    // At the top level, Hack reads `require ...;` as a directive.
    inclusion_directive: $ => prec.dynamic(1, seq(
      field('expression', $.inclusion_expression),
      ';',
    )),

    file_attribute_specification: $ => seq(
      '<<',
      'file',
      ':',
      field('attributes', list($, '_file_attribute_specification_attributes')),
      '>>',
    ),

    old_attribute_specification: $ => seq(
      field('attributes', list($, '_file_attribute_specification_attributes_double_angles1')),
    ),

    // Modifiers of declarations and class members. Hack's parser reads any of
    // them before any declaration and reports misplaced ones later.
    _modifiers: $ => repeat1($._modifier),

    // The modifiers of interfaces, traits, enums and type aliases.
    _toplevel_modifiers: _ => repeat1(choice('internal', 'public')),

    _modifier: _ => choice('abstract', 'async', 'final', 'internal', 'private', 'protected', 'public',
      'readonly', 'static'),

    // Only a newtype has constraints; a type alias is not a type constant.
    // `module newtype` has no modifiers.
    alias_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      choice(
        seq(
          optional(field('modifiers', alias($._toplevel_modifiers, $.list))),
          field('keyword', 'type'),
          field('name', $.name),
          optional(field('generic_parameter', $.type_parameters)),
        ),
        seq(
          choice(optional(field('modifiers', alias($._toplevel_modifiers, $.list))), field('module_kw_opt', 'module')),
          field('keyword', 'newtype'),
          field('name', $.name),
          optional(field('generic_parameter', $.type_parameters)),
          optional(field('constraint', list($, '_alias_declaration_constraint'))),
        ),
      ),
      '=',
      field('type', $._aliased_type),
      ';',
    ),

    _aliased_type: $ => choice(...TYPE_KINDS.filter(k => k !== 'type_constant').map(k => $[k])),

    context_alias_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      'newctx',
      field('name', $.name),
      optional(field('generic_parameter', $.type_parameters)),
      optional(field('as_constraint', list($, '_context_alias_declaration_as_constraint'))),
      optional(seq('=', field('context', $.contexts))),
      ';',
    ),

    case_type_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('modifiers', alias($._toplevel_modifiers, $.list))),
      'case',
      'type',
      field('name', $.name),
      optional(field('generic_parameter', $.type_parameters)),
      optional(seq('as', field('bounds', list($, '_type_specifier_list')))),
      '=',
      field('variants', list($, '_case_type_variants')),
      ';',
    ),

    _case_type_variant_with_bar: $ => alias($._case_type_variant_bar, $.case_type_variant),

    _case_type_variant_bar: $ => seq(
      '|',
      field('type', $._type_specifier),
      optional(field('where_clause', $.where_clause)),
    ),

    case_type_variant: $ => seq(
      field('type', $._aliased_type),
      optional(field('where_clause', $.where_clause)),
    ),

    enum_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('modifiers', alias($._toplevel_modifiers, $.list))),
      'enum',
      field('name', $.name),
      ':',
      field('base', $._type_specifier),
      optional(field('type', $.type_constraint)),
      '{',
      optional(field('use_clauses', list($, '_enum_declaration_use_clauses'))),
      optional(field('enumerators', list($, '_enum_declaration_enumerators'))),
      '}',
    ),

    enum_use: $ => seq(
      'use',
      field('names', list($, '_type_specifier_list')),
      ';',
    ),

    enumerator: $ => seq(
      // Any keyword but `class`.
      field('name', choice($.name, alias(choice(...KEYWORDS.filter(k => k !== 'class'), ...anyCase('null'),
        ...anyCase('true'), ...anyCase('false')), $.name), seq('class', $._never))),
      '=',
      field('value', $._constant_expression),
      ';',
    ),

    enum_class_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('modifiers', list($, '_enum_class_modifiers'))),
      'enum',
      'class',
      field('name', $.name),
      ':',
      field('base', $._type_specifier),
      optional(seq(
        'extends',
        field('extends_list', list($, '_type_specifier_list')),
      )),
      field('elements', list($, '_enum_class_declaration_elements_braces')),
    ),

    enum_class_enumerator: $ => seq(
      optional(field('modifiers', list($, '_abstract_modifiers'))),
      field('type', $._type_specifier),
      field('name', choice($.name, alias($._keyword_as_name, $.name))),
      optional(field('initializer', $.simple_initializer)),
      ';',
    ),

    namespace_declaration: $ => seq(
      field('header', $.namespace_declaration_header),
      field('body', choice($.namespace_body, $.namespace_empty_body)),
    ),

    _bracketed_namespace: $ => seq(
      field('header', $.namespace_declaration_header),
      field('body', $.namespace_body),
    ),

    _unbracketed_namespace: $ => seq(
      field('header', $.namespace_declaration_header),
      field('body', $.namespace_empty_body),
    ),

    namespace_declaration_header: $ => seq(
      'namespace',
      optional(field('name', choice($._class_name, alias($._non_reserved_keyword, $.name)))),
    ),

    namespace_body: $ => seq(
      field('declarations', list($, '_namespace_body_declarations_braces')),
    ),

    namespace_empty_body: _ => ';',

    // `use function f;` is a function use declaration, not a function clause.
    _namespace_use_kind: _ => prec(1, choice('namespace', 'function', 'type', 'const')),

    namespace_use_declaration: $ => seq(
      'use',
      optional(field('kind', $._namespace_use_kind)),
      field('clauses', list($, '_namespace_use_declaration_clauses')),
      ';',
    ),

    namespace_group_use_declaration: $ => seq(
      'use',
      optional(field('kind', $._namespace_use_kind)),
      field('prefix', alias($._group_use_prefix, $.qualified_name)),
      field('clauses', list($, '_namespace_use_declaration_clauses_braces1')),
      ';',
    ),

    namespace_use_clause: $ => seq(
      optional(field('clause_kind', choice('function', 'const'))),
      field('name', choice($._class_name, $.XHP_class_name)),
      optional(seq('as', field('alias', choice($.name, $.XHP_class_name)))),
    ),

    module_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      'new',
      'module',
      field('name', $.module_name),
      '{',
      '}',
    ),

    module_membership_declaration: $ => seq(
      'module',
      field('name', $.module_name),
      ';',
    ),

    // A concrete constant has an initializer; an abstract one may have one
    // (a default, with an unstable feature of Hack).
    const_declaration: $ => choice(
      seq(
        optional(field('attribute_spec', $.old_attribute_specification)),
        'const',
        optional(field('type_specifier', $._type_specifier)),
        field('declarators', list($, '_const_declaration_declarators')),
        ';',
      ),
      seq(
        optional(field('attribute_spec', $.old_attribute_specification)),
        field('modifiers', list($, '_abstract_modifiers')),
        'const',
        optional(field('type_specifier', $._type_specifier)),
        field('declarators', list($, '_const_declaration_declarators2')),
        ';',
      ),
    ),

    constant_declarator: $ => seq(
      field('name', $._constant_name),
      field('initializer', alias($._constant_initializer, $.simple_initializer)),
    ),

    _abstract_constant_declarator: $ => seq(
      field('name', $._constant_name),
      optional(field('initializer', alias($._constant_initializer, $.simple_initializer))),
    ),

    _constant_name: $ => choice($.name, alias($._keyword_as_name, $.name)),

    simple_initializer: $ => seq(
      '=',
      field('value', $._expression),
    ),

    // Functions

    function_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      field('declaration_header', alias($._toplevel_function_header, $.function_declaration_header)),
      field('body', choice($._function_body, ';')),
    ),

    function_declaration_header: $ => functionHeader($, true, $._modifiers),

    // A method may have no name.
    _nameless_function_header: $ => functionHeader($, false, $._modifiers),

    // A function takes only `async`, `internal` and `public`.
    _toplevel_function_header: $ => functionHeader($, true, $._function_modifiers),

    _return_type: $ => seq(
      ':',
      choice(
        seq(field('readonly_return', 'readonly'), optional(field('type', $._return_type_specifier))),
        field('type', $._return_type_specifier),
      ),
    ),

    // A return type of `noreturn` is a bare token.
    _return_type_specifier: $ => choice($._type_specifier, prec(1, 'noreturn')),

    // A variadic parameter (`T ...$x`) has no default value. A splat
    // parameter is `... T $x`.
    parameter_declaration: $ => seq(
      optional(field('attribute', $.old_attribute_specification)),
      optional(field('visibility', choice('public', 'private', 'protected', 'internal'))),
      optional(field('optional', 'optional')),
      optional(field('call_convention', 'inout')),
      optional(field('named', 'named')),
      optional(field('readonly', 'readonly')),
      choice(
        seq(field('type', $._type_specifier), optional($._parameter_name),
          optional(field('default_value', alias($._constant_initializer, $.simple_initializer)))),
        seq($._parameter_name, optional(field('default_value', alias($._constant_initializer, $.simple_initializer)))),
        seq(optional(field('type', $._type_specifier)), field('ellipsis', '...'), optional($._parameter_name)),
        seq(field('pre_ellipsis', '...'), field('type', $._type_specifier), optional($._parameter_name),
          optional(field('default_value', alias($._constant_initializer, $.simple_initializer)))),
      ),
    ),

    _parameter_name: $ => field('name', choice(alias($._variable_token, $.variable), $._rejected_variable)),

    _rejected_variable: $ => seq($._superglobal, $._never),

    contexts: $ => seq(
      field('types', list($, '_contexts_types_brackets')),
    ),

    _context: $ => choice(
      $.simple_type_specifier,
      $.type_constant,
      // `[$f::C]`: the context of a parameter.
      alias($._parameter_context_constant, $.type_constant),
      $.function_ctx_type_specifier,
      $.generic_type_specifier,
    ),

    _parameter_context_constant: $ => seq(
      field('left_type', alias($._variable_token, $.variable)),
      field('separator', '::'),
      field('right_type', $.name),
    ),

    function_ctx_type_specifier: $ => seq(
      'ctx',
      field('variable', alias($._variable_token, $.variable)),
    ),

    // The constraints may be absent, and need no commas between them.
    where_clause: $ => seq(
      'where',
      optional(field('constraints', list($, '_where_clause_constraints'))),
    ),

    where_constraint: $ => seq(
      field('left_type', $._type_specifier),
      field('operator', choice('as', 'super', '=')),
      field('right_type', $._type_specifier),
    ),

    // Classes

    // Only a class may be `abstract`, `final` or `xhp`; an interface
    // implements nothing, and a trait extends nothing.
    classish_declaration: $ => seq(
      optional(field('attribute', $.old_attribute_specification)),
      choice(
        seq(
          optional(field('modifiers', list($, '_class_modifiers'))),
          optional(field('xhp', 'xhp')),
          field('keyword', 'class'),
          ...classishNameAndParents($, true, true),
        ),
        seq(
          optional(field('modifiers', alias($._toplevel_modifiers, $.list))),
          field('keyword', 'interface'),
          ...classishNameAndParents($, true, false),
        ),
        seq(
          optional(field('modifiers', alias($._toplevel_modifiers, $.list))),
          field('keyword', 'trait'),
          ...classishNameAndParents($, false, true),
        ),
      ),
      field('body', $.classish_body),
    ),

    // Without attributes or modifiers, which Hack rejects.
    class_alias_declaration: $ => seq(
      field('keyword', choice('class', 'interface')),
      field('name', $.name),
      optional(field('type_parameters', $.type_parameters)),
      '=',
      field('original_name', $._class_name),
      optional(field('original_type_parameters', $.type_parameters)),
      ';',
    ),

    // Hack rejects these keywords as class names.
    _reserved_type_name: $ => seq(choice('arraykey', 'bool', 'darray', 'float', 'int', 'mixed', 'noreturn', 'num',
      'parent', 'resource', 'self', 'this', 'varray', 'void', ...anyCase('null'), ...anyCase('true'),
      ...anyCase('false')), $._never),

    classish_body: $ => seq(
      field('elements', list($, '_classish_body_elements_braces')),
    ),

    _classish_element: $ => choice(
      $.methodish_declaration,
      $.methodish_trait_resolution,
      $.property_declaration,
      $.const_declaration,
      $.type_const_declaration,
      $.context_const_declaration,
      $.trait_use,
      $.require_clause,
      $.require_clause_constraint,
      $.xhp_class_attribute_declaration,
      $.xhp_category_declaration,
      $.xhp_children_declaration,
    ),

    methodish_declaration: $ => seq(
      optional(field('attribute', $.old_attribute_specification)),
      field('function_decl_header', choice(
        $.function_declaration_header,
        alias($._nameless_function_header, $.function_declaration_header),
      )),
      choice(
        field('function_body', $._function_body),
        field('semicolon', ';'),
      ),
    ),

    methodish_trait_resolution: $ => seq(
      optional(field('attribute', $.old_attribute_specification)),
      field('function_decl_header', $.function_declaration_header),
      '=',
      field('name', alias($._trait_method_name, $.scope_resolution_expression)),
      ';',
    ),

    _trait_method_name: $ => seq(
      field('qualifier', alias($._name_type_specifier, $.simple_type_specifier)),
      field('operator', '::'),
      field('name', $.name),
    ),

    property_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      field('modifiers', alias($._property_modifiers, $.list)),
      optional(field('type', $._property_type)),
      field('declarators', list($, '_property_declaration_declarators')),
      ';',
    ),

    // At least one visibility, and no modifier that properties cannot have.
    _property_modifiers: $ => seq(
      repeat(choice('static', 'readonly')),
      $._visibility,
      repeat(choice('static', 'readonly', $._visibility)),
    ),

    _visibility: _ => choice('public', 'private', 'protected', 'internal'),

    // A property type has no attribute.
    _property_type: $ => choice(...TYPE_KINDS.filter(k => k !== 'attributized_specifier').map(k => $[k])),

    property_declarator: $ => seq(
      field('name', alias($._variable_token, $.variable)),
      optional(field('initializer', alias($._constant_initializer, $.simple_initializer))),
    ),

    type_const_declaration: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('modifiers', list($, '_abstract_modifiers'))),
      'const',
      'type',
      field('name', $.name),
      optional(field('type_parameters', $.type_parameters)),
      optional(field('type_constraints', list($, '_alias_declaration_constraint'))),
      optional(seq('=', field('type_specifier', $._type_specifier))),
      ';',
    ),

    context_const_declaration: $ => seq(
      // hh's parser accepts an attribute here but drops it from its tree.
      optional($.old_attribute_specification),
      optional(field('modifiers', alias($._modifiers, $.list))),
      'const',
      'ctx',
      field('name', $.name),
      optional(field('type_parameters', $.type_parameters)),
      optional(field('constraint', list($, '_context_alias_declaration_as_constraint'))),
      optional(seq('=', field('ctx_list', $.contexts))),
      ';',
    ),

    trait_use: $ => seq(
      'use',
      field('names', list($, '_trait_use_names')),
      ';',
    ),

    require_clause: $ => seq(
      'require',
      field('kind', choice('extends', 'implements', 'class')),
      // Hack reads a keyword here as a name: `require extends this;`.
      field('name', choice($._type_specifier, prec(1, alias($._keyword_as_name, $.name)))),
      ';',
    ),

    require_clause_constraint: $ => seq(
      'require',
      'this',
      field('operator', 'as'),
      field('name', $._type_specifier),
      ';',
    ),

    // XHP class members

    xhp_class_attribute_declaration: $ => seq(
      'attribute',
      field('attributes', list($, '_xhp_class_attribute_declaration_attributes')),
      ';',
    ),

    xhp_class_attribute: $ => seq(
      field('type', choice($._type_specifier, $.xhp_enum_type, alias($._var_type_specifier, $.simple_type_specifier))),
      field('name', $.XHP_element_name),
      optional(field('initializer', alias($._constant_initializer, $.simple_initializer))),
      optional(field('required', choice($.xhp_required, $.xhp_lateinit))),
    ),

    _var_type_specifier: _ => field('specifier', 'var'),

    xhp_simple_class_attribute: $ => field('type', $.simple_type_specifier),

    xhp_enum_type: $ => seq(
      optional(field('like', '~')),
      'enum',
      field('values', list($, '_xhp_enum_type_values_braces1')),
    ),

    xhp_required: _ => seq('@', 'required'),

    xhp_lateinit: _ => seq('@', 'lateinit'),

    xhp_category_declaration: $ => seq(
      'category',
      field('categories', list($, '_xhp_category_declaration_categories')),
      ';',
    ),

    xhp_children_declaration: $ => seq(
      'children',
      field('expression', choice('empty', $._xhp_children_expression)),
      ';',
    ),

    _xhp_children_expression: $ => choice(
      $.xhp_children_parenthesized_list,
      $._xhp_children_term,
      $._xhp_children_postfix,
      $._xhp_children_binary,
    ),

    _xhp_children_term: $ => choice($.name, $.XHP_class_name, $.XHP_category_name),

    xhp_children_parenthesized_list: $ => seq(
      field('xhp_children', list($, '_xhp_children_parenthesized_list_xhp_children_parens1')),
    ),

    _xhp_children_postfix: $ => alias($._xhp_children_postfix_expression, $.postfix_unary_expression),

    _xhp_children_postfix_expression: $ => prec(2, seq(
      field('operand', choice($.xhp_children_parenthesized_list, $._xhp_children_term)),
      field('operator', choice('*', '?', '+')),
    )),

    _xhp_children_binary: $ => alias($._xhp_children_binary_expression, $.binary_expression),

    _xhp_children_binary_expression: $ => prec.left(1, seq(
      field('left_operand', $._xhp_children_expression),
      field('operator', '|'),
      field('right_operand', $._xhp_children_expression),
    )),

    // ------------------------------------------------------------------
    // Statements

    _statement: $ => choice(
      $.compound_statement,
      $.expression_statement,
      $.if_statement,
      $.while_statement,
      $.do_statement,
      $.for_statement,
      $.foreach_statement,
      $.switch_statement,
      $.match_statement,
      $.try_statement,
      $.return_statement,
      $.yield_break_statement,
      $.throw_statement,
      $.break_statement,
      $.continue_statement,
      $.echo_statement,
      $.concurrent_statement,
      $.unset_statement,
      $.using_statement_block_scoped,
    ),

    // The body of a function, a method, a lambda or an async block: the one
    // place for `using $x = ...;` without a block.
    _function_body: $ => alias($._function_block, $.compound_statement),

    _function_block: $ => seq(
      field('statements', list($, '_function_block_statements_braces')),
    ),

    compound_statement: $ => seq(
      field('statements', list($, '_compound_statement_statements_braces')),
    ),

    expression_statement: $ => seq(
      optional(field('expression', $._statement_expression)),
      ';',
    ),

    // Expressions that write to an lvalue can only be statements (or the
    // initializer and step of a for loop, or the subject of using).
    _statement_expression: $ => choice(
      $._expression,
      $._assignment,
      $._update,
    ),

    _assignment: $ => alias($._assignment_expression, $.binary_expression),

    _assignment_expression: $ => prec.right(PREC.assignment, seq(
      field('left_operand', $._lvalue),
      field('operator', choice('=', '+=', '-=', '*=', '/=', '**=', '.=', '%=', '&=', '|=', '^=', '<<=', '>>=',
        '??=')),
      // Hack rejects `$a = $b = 1`.
      field('right_operand', $._expression),
    )),

    _update: $ => choice(
      alias($._postfix_update_expression, $.postfix_unary_expression),
      alias($._prefix_update_expression, $.prefix_unary_expression),
    ),

    _postfix_update_expression: $ => prec(PREC.await, seq(
      field('operand', $._lvalue),
      field('operator', choice('++', '--')),
    )),

    _prefix_update_expression: $ => prec(PREC.cast, seq(
      field('operator', choice('++', '--')),
      field('operand', $._lvalue),
    )),

    // What Hack lets an assignment or `++` write to: not `$this`, `?->`, a
    // call or a literal.
    _lvalue: $ => choice(
      alias($._lvalue_variable, $.variable),
      alias($._lvalue_subscript, $.subscript_expression),
      $.member_selection_expression,
      $.scope_resolution_expression,
      alias($._lvalue_list, $.list_expression),
      $.tuple_expression,
      $.shape_expression,
      alias($._lvalue_parenthesized, $.parenthesized_expression),
      alias($._dollar_expression, $.prefix_unary_expression),
    ),

    _lvalue_variable: $ => field('expression', alias($._variable_token, $.variable)),

    _lvalue_subscript: $ => prec(PREC.index, seq(
      field('receiver', $._lvalue),
      '[',
      optional(field('index', $._expression)),
      ']',
    )),

    _lvalue_parenthesized: $ => seq(
      '(',
      field('expression', $._lvalue),
      ')',
    ),

    // An `inout` argument: a variable or an element of one.
    _inout_lvalue: $ => choice(
      alias($._inout_variable, $.variable),
      $._rejected_variable,
      alias($._inout_subscript, $.subscript_expression),
      alias($._inout_parenthesized, $.parenthesized_expression),
      alias($._dollar_expression, $.prefix_unary_expression),
    ),

    _inout_variable: $ => field('expression', alias($._variable_token, $.variable)),

    _inout_subscript: $ => prec(PREC.index, seq(
      field('receiver', $._inout_lvalue),
      '[',
      field('index', $._expression),
      ']',
    )),

    _inout_parenthesized: $ => seq(
      '(',
      field('expression', $._inout_lvalue),
      ')',
    ),

    // `unset` takes elements of containers.
    _unset_target: $ => choice(
      alias($._lvalue_subscript, $.subscript_expression),
      alias($._unset_parenthesized, $.parenthesized_expression),
    ),

    _unset_parenthesized: $ => seq(
      '(',
      field('expression', $._unset_target),
      ')',
    ),

    if_statement: $ => prec.right(seq(
      'if',
      '(',
      field('condition', $._expression),
      ')',
      field('statement', $._statement),
      optional(field('else_clause', $.else_clause)),
    )),

    else_clause: $ => seq(
      'else',
      field('statement', $._statement),
    ),

    while_statement: $ => seq(
      'while',
      '(',
      field('condition', $._expression),
      ')',
      field('body', $._statement),
    ),

    do_statement: $ => seq(
      'do',
      field('body', $._statement),
      'while',
      '(',
      field('condition', $._expression),
      ')',
      ';',
    ),

    for_statement: $ => seq(
      'for',
      '(',
      optional(field('initializer', list($, '_for_statement_initializer'))),
      ';',
      optional(field('control', $._expression)),
      ';',
      optional(field('end_of_loop', list($, '_for_statement_initializer'))),
      ')',
      field('body', $._statement),
    ),

    foreach_statement: $ => seq(
      'foreach',
      '(',
      field('collection', $._expression),
      optional(field('await_keyword', 'await')),
      alias($._foreach_as, 'as'),
      optional(seq(field('key', $._expression), '=>')),
      field('value', $._expression),
      ')',
      field('body', $._statement),
    ),

    switch_statement: $ => seq(
      'switch',
      '(',
      field('expression', $._expression),
      ')',
      field('sections', list($, '_switch_statement_sections_braces')),
    ),

    switch_section: $ => prec.right(seq(
      field('labels', list($, '_switch_section_labels')),
      optional(field('statements', list($, '_compound_statement_statements'))),
      optional(field('fallthrough', $.switch_fallthrough)),
    )),

    // Preferred over an expression statement naming a constant `fallthrough`.
    switch_fallthrough: _ => prec.dynamic(1, seq('fallthrough', ';')),

    case_label: $ => seq(
      'case',
      field('expression', $._expression),
      ':',
    ),

    default_label: _ => seq('default', ':'),

    // Preferred over a call of a function named `match`.
    match_statement: $ => prec.dynamic(1, seq(
      'match',
      '(',
      field('expression', $._expression),
      ')',
      field('arms', list($, '_match_statement_arms_braces1')),
    )),

    match_statement_arm: $ => seq(
      field('pattern', $._pattern),
      '=>',
      field('body', $._statement),
    ),

    _pattern: $ => choice(
      $.variable_pattern,
      $.constructor_pattern,
      $.refinement_pattern,
    ),

    variable_pattern: $ => field('variable', alias($._variable_token, $.variable)),

    constructor_pattern: $ => seq(
      field('constructor', $._class_name),
      optional(seq(field('members', list($, '_constructor_pattern_members_parens')))),
    ),

    refinement_pattern: $ => seq(
      field('variable', choice($.name, alias($._variable_token, $.variable))),
      ':',
      field('specifier', $._type_specifier),
    ),

    try_statement: $ => seq(
      'try',
      field('compound_statement', $.compound_statement),
      optional(field('catch_clauses', list($, '_try_statement_catch_clauses'))),
      optional(field('finally_clause', $.finally_clause)),
    ),

    catch_clause: $ => seq(
      'catch',
      '(',
      field('type', $._type_specifier),
      field('variable', alias($._variable_token, $.variable)),
      ')',
      field('body', $.compound_statement),
    ),

    finally_clause: $ => seq(
      'finally',
      field('body', $.compound_statement),
    ),

    return_statement: $ => seq(
      'return',
      optional(field('expression', $._expression)),
      ';',
    ),

    yield_break_statement: _ => seq('yield', 'break', ';'),

    throw_statement: $ => seq(
      'throw',
      field('expression', $._expression),
      ';',
    ),

    break_statement: _ => seq('break', ';'),

    continue_statement: _ => seq('continue', ';'),

    echo_statement: $ => seq(
      'echo',
      field('expressions', list($, '_echo_statement_expressions')),
      ';',
    ),

    // A block of one or more expression statements.
    concurrent_statement: $ => seq(
      'concurrent',
      field('statement', alias($._concurrent_block, $.compound_statement)),
    ),

    _concurrent_block: $ => seq(
      field('statements', list($, '_concurrent_block_statements_braces1')),
    ),

    unset_statement: $ => seq(
      'unset',
      field('variables', list($, '_unset_statement_variables_parens')),
      ';',
    ),

    using_statement_block_scoped: $ => seq(
      optional(field('await_keyword', 'await')),
      'using',
      field('expressions', list($, '_for_statement_initializer_parens1')),
      field('body', $._statement),
    ),

    // `using (e);` is this, not a block-scoped using with an empty body.
    using_statement_function_scoped: $ => prec.dynamic(1, seq(
      optional(field('await_keyword', 'await')),
      'using',
      field('expression', $._statement_expression),
      ';',
    )),

    // ------------------------------------------------------------------
    // Constant expressions: what Hack allows in the initializer of a
    // constant, property, enumerator or XHP attribute, and as the default
    // value of a parameter. Literals without interpolation, names, class
    // constants, `nameof`, arithmetic, comparisons, `?:`, collections of
    // constants, calls of `array_mark_legacy`, `array_unmark_legacy`,
    // `UNSAFE_CAST` and `UNSAFE_NONNULL_CAST`, and `new` (in enum classes).
    // The nodes are those of the same expressions anywhere else.

    _constant_initializer: $ => seq(
      '=',
      field('value', $._constant_expression),
    ),

    _constant_expression: $ => choice(
      alias($._cx_literal, $.literal),
      $.name,
      $.qualified_name,
      $.prefixed_string,
      alias($._cx_prefix_unary, $.prefix_unary_expression),
      alias($._cx_binary, $.binary_expression),
      alias($._cx_conditional, $.conditional_expression),
      alias($._cx_parenthesized, $.parenthesized_expression),
      alias($._cx_collection, $.collection_literal_expression),
      alias($._cx_tuple, $.tuple_expression),
      alias($._cx_vec, $.vector_intrinsic_expression),
      alias($._cx_keyset, $.keyset_intrinsic_expression),
      alias($._cx_varray, $.varray_intrinsic_expression),
      alias($._cx_dict, $.dictionary_intrinsic_expression),
      alias($._cx_darray, $.darray_intrinsic_expression),
      alias($._cx_shape, $.shape_expression),
      alias($._cx_scope_resolution, $.scope_resolution_expression),
      alias($._cx_nameof, $.nameof_expression),
      alias($._cx_call, $.function_call_expression),
      // Allowed in enum classes.
      $.object_creation_expression,
    ),

    _cx_literal: $ => field('expression', choice(
      $.decimal_literal,
      $.octal_literal,
      $.hexadecimal_literal,
      $.binary_literal,
      $.floating_literal,
      $.single_quoted_string_literal,
      $.double_quoted_string_literal,
      $.heredoc_string_literal,
      $.nowdoc_string_literal,
      $._boolean_literal,
      $._null,
    )),

    _cx_prefix_unary: $ => prec.right(PREC.unary, seq(
      field('operator', choice('!', '~', '-', '+')),
      field('operand', $._constant_expression),
    )),

    _cx_binary: $ => choice(
      ...[
        [PREC.conditional, '?:'],
        [PREC.logical_or, '||'],
        [PREC.logical_and, '&&'],
        [PREC.bit_or, '|'],
        [PREC.bit_xor, '^'],
        [PREC.bit_and, '&'],
        [PREC.equality, choice('==', '===', '!=', '!==')],
        [PREC.comparison, choice('<=>', '<', '<=', '>', '>=')],
        [PREC.shift, choice('<<', '>>')],
        [PREC.additive, choice('+', '-', '.')],
        [PREC.multiplicative, choice('*', '/', '%')],
      ].map(([p, op]) => prec.left(p, seq(
        field('left_operand', $._constant_expression),
        field('operator', op),
        field('right_operand', $._constant_expression),
      ))),
      prec.right(PREC.cast, seq(
        field('left_operand', $._constant_expression),
        field('operator', '**'),
        field('right_operand', $._constant_expression),
      )),
    ),

    _cx_conditional: $ => prec.left(PREC.conditional, seq(
      field('test', $._constant_expression),
      '?',
      optional(field('consequence', $._constant_expression)),
      ':',
      field('alternative', $._constant_expression),
    )),

    _cx_parenthesized: $ => seq(
      '(',
      field('expression', $._constant_expression),
      ')',
    ),

    _cx_collection: $ => choice(
      seq(
        $._collection_values,
        field('name', $._collection_name),
        field('initializers', list($, '_cx_members_braces')),
      ),
      seq(
        $._collection_keys_and_values,
        field('name', $._collection_name),
        field('initializers', list($, '_cx_elements_braces')),
      ),
    ),

    _cx_element: $ => seq(
      field('key', $._constant_expression),
      '=>',
      field('value', $._constant_expression),
    ),

    _cx_tuple: $ => seq(
      'tuple',
      field('items', list($, '_cx_members_parens')),
    ),

    _cx_vec: $ => cxIntrinsic($, 'vec', '_cx_members_brackets'),
    _cx_keyset: $ => cxIntrinsic($, 'keyset', '_cx_members_brackets'),
    _cx_varray: $ => cxIntrinsic($, 'varray', '_cx_members_brackets'),
    _cx_dict: $ => cxIntrinsic($, 'dict', '_cx_elements_brackets'),
    _cx_darray: $ => cxIntrinsic($, 'darray', '_cx_elements_brackets'),

    _cx_shape: $ => seq(
      'shape',
      field('fields', list($, '_cx_shape_fields_parens')),
    ),

    _cx_field: $ => seq(
      field('name', choice(alias($._plain_string_literal, $.literal),
        alias($._cx_scope_resolution, $.scope_resolution_expression), alias($._cx_nameof, $.nameof_expression))),
      '=>',
      field('value', $._constant_expression),
    ),

    _cx_shape_splat: $ => seq(
      '...',
      field('expression', $._constant_expression),
    ),

    _cx_scope_resolution: $ => prec(PREC.scope, seq(
      field('qualifier', choice($.name, $.qualified_name, $.XHP_class_name, 'self', 'parent', 'static')),
      field('operator', '::'),
      field('name', choice($.name, 'class')),
    )),

    _cx_nameof: $ => prec.right(PREC.clone, seq(
      'nameof',
      field('target', choice($.name, $.qualified_name, $.XHP_class_name, alias('self', $.name))),
    )),

    _cx_call: $ => prec(PREC.call, seq(
      field('receiver', choice(
        alias(choice('array_mark_legacy', 'array_unmark_legacy', 'UNSAFE_CAST', 'UNSAFE_NONNULL_CAST'), $.name),
        $.qualified_name,
      )),
      optional(field('type_args', $.type_arguments)),
      field('argument_list', list($, '_cx_members_parens')),
    )),

    // ------------------------------------------------------------------
    // Expressions

    _expression: $ => choice(
      $.literal,
      $.variable,
      $.pipe_variable,
      $.name,
      $.qualified_name,
      $.XHP_class_name,
      alias($._keyword_name, $.name),
      // Hack reads a lone `namespace` as an expression, and `async` that
      // starts no lambda or async block as a name.
      'namespace',
      alias('async', $.name),
      $._rejected_expression,
      $.prefixed_string,
      $.prefixed_code,
      $.collection_literal_expression,
      $.parenthesized_expression,
      $.cast_expression,
      $.lambda_expression,
      $.anonymous_function,
      $.awaitable_creation_expression,
      $.function_call_expression,
      $.function_pointer_expression,
      $.member_selection_expression,
      $.safe_member_selection_expression,
      $.scope_resolution_expression,
      $.subscript_expression,
      $.object_creation_expression,
      $.prefix_unary_expression,
      $.binary_expression,
      $.is_expression,
      $.as_expression,
      $.nullable_as_expression,
      $.conditional_expression,
      $.yield_expression,
      $.inclusion_expression,
      $.isset_expression,
      $.eval_expression,
      $.nameof_expression,
      $.package_expression,
      $.enum_class_label,
      $.list_expression,
      $.vector_intrinsic_expression,
      $.dictionary_intrinsic_expression,
      $.keyset_intrinsic_expression,
      $.varray_intrinsic_expression,
      $.darray_intrinsic_expression,
      $.tuple_expression,
      $.shape_expression,
      $.xhp_expression,
      $.et_splice_expression,
    ),

    // What Hack's parser reads and rejects in an expression: `empty(...)`,
    // `unset(...)` and the superglobals.
    _rejected_expression: $ => seq(choice('empty', 'unset', $._superglobal), $._never),

    // Strings with the precedence of variables: they win over a variable of
    // the same length, and a longer variable (`$_POST_KEYS`) wins over them.
    _superglobal: _ => choice(...['$GLOBALS', '$_SERVER', '$_GET', '$_POST', '$_FILES', '$_ENV', '$prosecco_tap']
      .map(name => token(prec(1, name)))),

    // Keywords that Hack reads as a name in an expression.
    _keyword_name: $ => choice('self', 'parent', 'static', $._non_reserved_keyword),

    _non_reserved_keyword: _ => choice(...NON_RESERVED.filter(k => !['self', 'parent'].includes(k))),

    // Any keyword, as a name.
    _keyword_as_name: _ => choice(...KEYWORDS, ...anyCase('null'), ...anyCase('true'), ...anyCase('false')),

    literal: $ => field('expression', choice(
      $.decimal_literal,
      $.octal_literal,
      $.hexadecimal_literal,
      $.binary_literal,
      $.floating_literal,
      $.single_quoted_string_literal,
      $.double_quoted_string_literal,
      $.heredoc_string_literal,
      $.nowdoc_string_literal,
      $._boolean_literal,
      $._null,
      list($, '_interpolated_string'),
      list($, '_interpolated_heredoc'),
    )),

    _plain_string_literal: $ => field('expression', choice($.single_quoted_string_literal,
      $.double_quoted_string_literal)),

    _interpolated_string: $ => seq(
      $.double_quoted_string_literal_head,
      repeat(choice($._embedded_expression, $.string_literal_body)),
      $.double_quoted_string_literal_tail,
    ),

    _interpolated_heredoc: $ => seq(
      $.heredoc_string_literal_head,
      repeat(choice($._embedded_expression, $.string_literal_body)),
      $.heredoc_string_literal_tail,
    ),

    _embedded_expression: $ => choice(
      $._embedded_variable,
      $.embedded_member_selection_expression,
      $.embedded_subscript_expression,
      $.embedded_braced_expression,
      seq('$', $.embedded_braced_expression),
    ),

    _embedded_variable: $ => alias($._embedded_variable_expression, $.variable),

    _embedded_variable_expression: $ => field('expression', alias($._variable_token, $.variable)),

    embedded_member_selection_expression: $ => seq(
      field('object', $._embedded_variable),
      field('operator', alias($._embedded_arrow, '->')),
      field('name', $.name),
    ),

    embedded_subscript_expression: $ => seq(
      field('receiver', $._embedded_variable),
      alias($._embedded_left_bracket, '['),
      field('index', choice(
        $.name,
        $._embedded_variable,
        alias($._embedded_integer, $.literal),
      )),
      ']',
    ),

    // In a string, Hack reads `[01]` as a decimal literal.
    _embedded_integer: $ => field('expression', choice(
      alias(/[0-9]+/, $.decimal_literal),
      $.hexadecimal_literal,
      $.binary_literal,
    )),

    embedded_braced_expression: $ => seq(
      '{',
      field('expression', $._expression),
      '}',
    ),

    variable: $ => field('expression', choice(alias($._variable_token, $.variable), alias($._this, $.variable))),

    // `$this`, which Hack does not let a program write to.
    _this: _ => token(prec(1, '$this')),

    pipe_variable: $ => field('expression', alias($._dollar_dollar, '$$')),

    prefixed_string: $ => seq(
      field('name', $._class_name),
      field('str', alias($._prefixed_string_literal, $.literal)),
    ),

    _prefixed_string_literal: $ => field('expression', choice(
      $.single_quoted_string_literal,
      $.double_quoted_string_literal,
      list($, '_interpolated_string'),
    )),

    // The scanner closes an expression tree at a backtick that can close it,
    // as Hack reads `A`B`1``.
    prefixed_code: $ => seq(
      optional(field('prefix', alias($._prefix_type_specifier, $.simple_type_specifier))),
      $._expression_tree_open,
      field('body', choice($._expression, $.compound_statement)),
      $._expression_tree_close,
    ),

    // The scanner marks the name of a Hack collection: `Map {k => v}` and
    // `ImmMap`, or `Vector {v}`, `ImmVector`, `Set`, `ImmSet` and `Pair`; in
    // an expression tree, of any class.
    collection_literal_expression: $ => choice(
      seq(
        $._collection_values,
        field('name', $._collection_name),
        field('initializers', list($, '_echo_statement_expressions_braces')),
      ),
      seq(
        $._collection_keys_and_values,
        field('name', $._collection_name),
        field('initializers', list($, '_collection_literal_expression_initializers2_braces')),
      ),
      // In an expression tree, any class.
      seq(
        $._collection_any,
        field('name', $._collection_name),
        field('initializers', list($, '_collection_literal_expression_initializers3_braces')),
      ),
    ),

    // A class name, so that nothing after the zero-width token starts another
    // collection literal.
    _collection_name: $ => choice(
      alias($._name_type_specifier, $.simple_type_specifier),
      alias($._collection_generic_type, $.generic_type_specifier),
    ),

    _collection_generic_type: $ => seq(
      field('class_type', $._class_name),
      field('argument_list', $.type_arguments),
    ),

    element_initializer: $ => seq(
      field('key', $._expression),
      '=>',
      field('value', $._expression),
    ),

    parenthesized_expression: $ => seq(
      '(',
      field('expression', $._expression),
      ')',
    ),

    braced_expression: $ => seq(
      '{',
      field('expression', $._expression),
      '}',
    ),

    cast_expression: $ => prec.right(PREC.cast, seq(
      '(',
      field('type', choice('bool', 'boolean', 'double', 'float', 'real', 'int', 'integer', 'string', 'binary')),
      ')',
      field('operand', $._expression),
    )),

    lambda_expression: $ => prec.right(seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('async', 'async')),
      field('signature', choice(
        $.lambda_signature,
        alias($._variable_token, $.variable),
      )),
      '==>',
      field('body', choice($._expression, $._function_body)),
    )),

    lambda_signature: $ => seq(
      optional(seq(
        field('function_keyword', 'function'),
        optional(field('type_parameters', $.type_parameters)),
      )),
      field('parameters', list($, '_parameters_parens')),
      optional(field('contexts', $.contexts)),
      optional($._return_type),
    ),

    anonymous_function: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('async_keyword', 'async')),
      'function',
      optional(field('type_parameters', $.type_parameters)),
      field('parameters', list($, '_parameters_parens')),
      optional(field('ctx_list', $.contexts)),
      optional($._return_type),
      optional(field('use', $.anonymous_function_use_clause)),
      field('body', $._function_body),
    ),

    anonymous_function_use_clause: $ => seq(
      'use',
      field('variables', list($, '_anonymous_function_use_clause_variables_parens')),
    ),

    awaitable_creation_expression: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      'async',
      field('compound_statement', $._function_body),
    ),

    function_call_expression: $ => prec(PREC.call, choice(
      seq(
        field('receiver', $._expression),
        field('argument_list', list($, '_function_call_expression_argument_list_parens')),
      ),
      // Over a call of a function pointer, as Hack reads `f<T>()`.
      prec.dynamic(1, seq(
        field('receiver', $._type_arguments_receiver),
        field('type_args', $.type_arguments),
        field('argument_list', list($, '_function_call_expression_argument_list_parens')),
      )),
    )),

    // What Hack's parser reads type arguments after in an expression.
    _type_arguments_receiver: $ => choice(
      $.name,
      alias($._keyword_name, $.name),
      // `vec<>` is a function pointer to the function `vec`.
      alias(choice('darray', 'dict', 'keyset', 'varray', 'vec'), $.name),
      $.qualified_name,
      // Not `$o->$m`: Hack takes no type arguments on dynamic calls.
      alias($._named_member_selection, $.member_selection_expression),
      alias($._named_safe_member_selection, $.safe_member_selection_expression),
      $.scope_resolution_expression,
    ),

    _dynamic_member_selection: $ => prec(PREC.member, seq(
      field('object', $._expression),
      field('operator', '->'),
      field('name', choice(alias($._variable_token, $.variable), $.braced_expression)),
    )),

    _dynamic_safe_member_selection: $ => prec(PREC.member, seq(
      field('object', $._expression),
      field('operator', '?->'),
      field('name', choice(alias($._variable_token, $.variable), $.braced_expression)),
    )),

    _named_member_selection: $ => prec(PREC.member, seq(
      field('object', $._expression),
      field('operator', '->'),
      field('name', $.name),
    )),

    _named_safe_member_selection: $ => prec(PREC.member, seq(
      field('object', $._expression),
      field('operator', '?->'),
      field('name', $.name),
    )),

    _argument: $ => choice(
      $._expression,
      $.decorated_expression,
      $.named_argument,
    ),

    decorated_expression: $ => choice(
      seq(field('decorator', '...'), field('expression', $._expression)),
      seq(field('decorator', 'inout'), field('expression', $._inout_lvalue)),
    ),

    named_argument: $ => seq(
      field('name', $.name),
      '=',
      field('expression', $._expression),
    ),

    // A function pointer may name a method dynamically: `$o->$m<>`.
    function_pointer_expression: $ => prec(PREC.call, seq(
      field('receiver', choice($._type_arguments_receiver, alias($._dynamic_member_selection,
        $.member_selection_expression), alias($._dynamic_safe_member_selection, $.safe_member_selection_expression))),
      field('type_args', $.type_arguments),
    )),

    member_selection_expression: $ => prec(PREC.member, seq(
      field('object', $._expression),
      field('operator', '->'),
      field('name', $._member_name),
    )),

    safe_member_selection_expression: $ => prec(PREC.member, seq(
      field('object', $._expression),
      field('operator', '?->'),
      field('name', $._member_name),
    )),

    _member_name: $ => choice(
      $.name,
      $.XHP_class_name,
      alias($._variable_token, $.variable),
      $.braced_expression,
      alias($._dollar_member_name, $.prefix_unary_expression),
    ),

    _dollar_member_name: $ => seq(
      field('operator', '$'),
      field('operand', choice($.braced_expression, $.variable, alias($._dollar_member_name, $.prefix_unary_expression))),
    ),

    scope_resolution_expression: $ => prec(PREC.scope, seq(
      // `self`, `parent` and `static` stay keywords before `::`.
      field('qualifier', choice($._expression, $._expression_generic_type, 'self', 'parent', 'static')),
      field('operator', '::'),
      field('name', $._scope_member_name),
    )),

    _scope_member_name: $ => choice(
      $.name,
      'class',
      alias($._variable_token, $.variable),
      $.braced_expression,
      alias($._dollar_member_name, $.prefix_unary_expression),
    ),

    subscript_expression: $ => prec(PREC.index, seq(
      field('receiver', $._expression),
      '[',
      optional(field('index', $._expression)),
      ']',
    )),

    // Hack requires arguments after `new C`.
    object_creation_expression: $ => prec.right(PREC.new, seq(
      'new',
      field('object', alias($._constructor_call_with_arguments, $.constructor_call)),
    )),

    _constructor_call_with_arguments: $ => seq(
      field('type', $._designator),
      field('argument_list', list($, '_function_call_expression_argument_list_parens')),
    ),

    // Also an attribute: `<<A>>` or `<<A(1)>>`.
    constructor_call: $ => choice(
      seq(
        field('type', $._designator),
        field('argument_list', list($, '_function_call_expression_argument_list_parens')),
      ),
      // Without arguments (an attribute, or an error after `new`), Hack reads
      // the expression after `new`, with names as bare names.
      field('type', choice(
        $._class_name,
        $.XHP_class_name,
        alias(choice('self', 'parent', 'static'), $.name),
        alias($._non_reserved_keyword, $.name),
        $._designator_expression,
      )),
    ),

    // What `new` instantiates: a class name, or an expression without calls
    // (Hack parses it with the precedence of `new`).
    _designator: $ => choice(
      alias($._class_name_type_specifier, $.simple_type_specifier),
      $.generic_type_specifier,
      // `new self<T>()`, `new parent<T>()`.
      alias($._self_generic_type, $.generic_type_specifier),
      'self',
      'parent',
      'static',
      $.XHP_class_name,
      alias($._qualified_name_from_namespace, $.qualified_name),
      // `new attribute()`: a non-reserved keyword is a name.
      alias($._non_reserved_keyword, $.name),
      $._designator_expression,
    ),

    _self_generic_type: $ => seq(
      field('class_type', choice('self', 'parent')),
      field('argument_list', $.type_arguments),
    ),

    _designator_expression: $ => choice(
      $.variable,
      $.pipe_variable,
      $.parenthesized_expression,
      alias($._designator_member_selection, $.member_selection_expression),
      alias($._designator_safe_member_selection, $.safe_member_selection_expression),
      alias($._designator_scope_resolution, $.scope_resolution_expression),
      alias($._designator_subscript, $.subscript_expression),
      alias($._designator_dollar, $.prefix_unary_expression),
    ),

    _designator_member_selection: $ => seq(
      field('object', $._designator_expression),
      field('operator', '->'),
      field('name', $._member_name),
    ),

    _designator_safe_member_selection: $ => seq(
      field('object', $._designator_expression),
      field('operator', '?->'),
      field('name', $._member_name),
    ),

    _designator_scope_resolution: $ => seq(
      field('qualifier', choice($._designator_expression, $._class_name, 'self', 'parent', 'static')),
      field('operator', '::'),
      field('name', $._scope_member_name),
    ),

    _designator_subscript: $ => seq(
      field('receiver', $._designator_expression),
      '[',
      optional(field('index', $._expression)),
      ']',
    ),

    _designator_dollar: $ => prec.right(seq(
      field('operator', '$'),
      field('operand', $._designator_expression),
    )),

    prefix_unary_expression: $ => choice(
      ...[
        [PREC.print, 'print'],
        [PREC.unary, choice('!', '~', '-', '+')],
        [PREC.cast, '@'],
        [PREC.await, choice('await', 'delay', 'readonly')],
        [PREC.clone, 'clone'],
      ].map(([p, op]) => prec.right(p, seq(field('operator', op), field('operand', $._expression)))),
      $._dollar_expression,
    ),

    // `$$x`: Hack takes a variable, an element, a braced expression or
    // another `$` after `$`.
    _dollar_expression: $ => prec.right(PREC.dollar, seq(
      field('operator', '$'),
      field('operand', choice($.variable, $.subscript_expression, $.literal,
        $.pipe_variable, alias($._dollar_expression, $.prefix_unary_expression))),
    )),

    binary_expression: $ => choice(
      ...[
        [PREC.pipe, choice('|>', '|?>')],
        [PREC.conditional, '?:'],
        [PREC.logical_or, '||'],
        [PREC.logical_and, '&&'],
        [PREC.bit_or, '|'],
        [PREC.bit_xor, '^'],
        [PREC.bit_and, '&'],
        [PREC.equality, choice('==', '===', '!=', '!==')],
        [PREC.comparison, choice('<=>', '<', '<=', '>', '>=')],
        [PREC.shift, choice('<<', '>>')],
        [PREC.additive, choice('+', '-', '.')],
        [PREC.multiplicative, choice('*', '/', '%')],
      ].map(([p, op]) => prec.left(p, seq(
        field('left_operand', $._expression),
        field('operator', op),
        field('right_operand', $._expression),
      ))),
      ...[
        [PREC.coalesce, '??'],
        [PREC.cast, '**'],
      ].map(([p, op]) => prec.right(p, seq(
        field('left_operand', $._expression),
        field('operator', op),
        field('right_operand', $._expression),
      ))),
    ),

    is_expression: $ => prec.left(PREC.is, seq(
      field('left_operand', $._expression),
      field('operator', 'is'),
      field('right_operand', $._type_specifier),
    )),

    as_expression: $ => prec.left(PREC.is, seq(
      field('left_operand', $._expression),
      field('operator', 'as'),
      field('right_operand', $._type_specifier),
    )),

    nullable_as_expression: $ => prec.left(PREC.is, seq(
      field('left_operand', $._expression),
      field('operator', alias($._question_as, '?as')),
      field('right_operand', $._type_specifier),
    )),

    conditional_expression: $ => prec.left(PREC.conditional, seq(
      field('test', $._expression),
      '?',
      optional(field('consequence', $._expression)),
      ':',
      field('alternative', $._expression),
    )),

    yield_expression: $ => prec.right(seq(
      'yield',
      optional(field('operand', choice($._expression, $.element_initializer))),
    )),

    inclusion_expression: $ => prec.right(PREC.include, seq(
      field('require', choice('include', 'include_once', 'require', 'require_once')),
      field('filename', $._expression),
    )),

    isset_expression: $ => seq(
      'isset',
      field('argument_list', list($, '_function_call_expression_argument_list_parens')),
    ),

    eval_expression: $ => seq(
      'eval',
      '(',
      field('argument', $._expression),
      ')',
    ),

    nameof_expression: $ => prec.right(PREC.clone, seq(
      'nameof',
      field('target', $._expression),
    )),

    package_expression: $ => seq(
      'package',
      field('name', choice($.name, 'default')),
    ),

    enum_class_label: $ => prec(PREC.call, seq(
      optional(field('qualifier', $._expression)),
      '#',
      field('expression', $.name),
    )),

    list_expression: $ => seq(
      'list',
      field('members', list($, '_list_members_parens')),
    ),

    // list($a, , $b): members may be empty.
    _list_members: $ => listMembers($._expression),

    _lvalue_list_members: $ => listMembers($._lvalue),

    // A list that is written to holds what can be written to.
    _lvalue_list: $ => seq(
      'list',
      field('members', list($, '_lvalue_list_members_parens')),
    ),

    vector_intrinsic_expression: $ => prec.dynamic(1, seq(
      'vec',
      optional(field('explicit_type', $.type_arguments)),
      field('members', list($, '_echo_statement_expressions_brackets')),
    )),

    keyset_intrinsic_expression: $ => prec.dynamic(1, seq(
      'keyset',
      optional(field('explicit_type', $.type_arguments)),
      field('members', list($, '_echo_statement_expressions_brackets')),
    )),

    varray_intrinsic_expression: $ => prec.dynamic(1, seq(
      'varray',
      optional(field('explicit_type', $.type_arguments)),
      field('members', list($, '_echo_statement_expressions_brackets')),
    )),

    dictionary_intrinsic_expression: $ => prec.dynamic(1, seq(
      'dict',
      optional(field('explicit_type', $.type_arguments)),
      field('members', list($, '_collection_literal_expression_initializers2_brackets')),
    )),

    darray_intrinsic_expression: $ => prec.dynamic(1, seq(
      'darray',
      optional(field('explicit_type', $.type_arguments)),
      field('members', list($, '_collection_literal_expression_initializers2_brackets')),
    )),

    tuple_expression: $ => seq(
      'tuple',
      field('items', list($, '_tuple_expression_items_parens')),
    ),

    _optional_tuple_item: $ => alias($._optional_expression, $.prefix_unary_expression),

    _optional_expression: $ => seq(
      field('operator', 'optional'),
      field('operand', $._expression),
    ),

    shape_expression: $ => seq(
      'shape',
      field('fields', list($, '_shape_expression_fields_parens')),
    ),

    _optional_shape_field: $ => seq(
      field('operator', '?'),
      field('operand', choice($.field_initializer, $.variable)),
    ),

    // A field name is a string, a class constant or `nameof C`.
    field_initializer: $ => seq(
      field('name', choice(alias($._plain_string_literal, $.literal), $.scope_resolution_expression,
        $.nameof_expression)),
      '=>',
      field('value', $._expression),
    ),

    shape_splat_expression: $ => seq(
      '...',
      field('expression', $._expression),
    ),

    // Only in an expression tree.
    et_splice_expression: $ => seq(
      $._splice_open,
      field('expression', $._expression),
      $._splice_close,
    ),

    // XHP

    xhp_expression: $ => choice(
      field('open', alias($._xhp_open_self_closing, $.xhp_open)),
      seq(
        field('open', $.xhp_open),
        optional(field('body', list($, '_xhp_expression_body'))),
        field('close', $.xhp_close),
      ),
    ),

    xhp_open: $ => seq(
      '<',
      field('name', choice($.XHP_element_name, alias($.XHP_class_name, $.XHP_element_name))),
      optional(field('attributes', list($, '_xhp_open_attributes'))),
      field('right_angle', '>'),
    ),

    _xhp_open_self_closing: $ => seq(
      '<',
      field('name', choice($.XHP_element_name, alias($.XHP_class_name, $.XHP_element_name))),
      optional(field('attributes', list($, '_xhp_open_attributes'))),
      field('right_angle', '/>'),
    ),

    xhp_simple_attribute: $ => seq(
      field('name', $.XHP_element_name),
      '=',
      field('expression', choice($.XHP_string_literal, $.braced_expression)),
    ),

    xhp_spread_attribute: $ => seq(
      '{',
      '...',
      field('expression', $._expression),
      '}',
    ),

    // A `}` in the body is a token of its own, as in hh.
    _xhp_body_element: $ => choice(
      $.XHP_body,
      $.XHP_comment,
      $.braced_expression,
      $.xhp_expression,
      '}',
    ),

    xhp_close: $ => seq(
      '</',
      field('name', choice($.XHP_element_name, alias($.XHP_class_name, $.XHP_element_name))),
      '>',
    ),

    // ------------------------------------------------------------------
    // Types

    _type_specifier: $ => choice(
      $.simple_type_specifier,
      $.generic_type_specifier,
      $.type_constant,
      $.nullable_type_specifier,
      $.like_type_specifier,
      $.attributized_specifier,
      $.tuple_type_specifier,
      $.union_type_specifier,
      $.intersection_type_specifier,
      $.closure_type_specifier,
      $.shape_type_specifier,
      $.vector_type_specifier,
      $.keyset_type_specifier,
      $.varray_type_specifier,
      $.darray_type_specifier,
      $.dictionary_type_specifier,
      $.tuple_type_explicit_specifier,
      $.classname_type_specifier,
      $.class_ptr_type_specifier,
      $.type_refinement,
    ),

    // A class name read as a type: a simple type specifier holding the name.
    _name_type_specifier: $ => field('specifier', choice($._class_name, $.XHP_class_name)),

    _prefix_type_specifier: $ => field('specifier', $._class_name),

    // `new namespace\\C()` keeps the bare qualified name.
    _class_name_type_specifier: $ => field('specifier', choice($.name, alias($._qualified_name_from_root, $.qualified_name))),

    _qualified_name_from_namespace: $ => field('parts', list($, '_qualified_name_from_namespace_parts')),

    _qualified_name_from_root: $ => field('parts', list($, '_qualified_name_from_root_parts')),

    simple_type_specifier: $ => choice(
      field('specifier', choice(
        $._class_name,
        $.XHP_class_name,
        $._null,
        'this',
        'namespace',
        ...GENERIC_KEYWORDS,
      )),
      // vec, dict and the like without type arguments.
      prec(-1, field('specifier', choice('darray', 'dict', 'keyset', 'varray', 'vec'))),
    ),

    generic_type_specifier: $ => seq(
      field('class_type', choice($._class_name, $.XHP_class_name, ...GENERIC_KEYWORDS)),
      field('argument_list', $.type_arguments),
    ),

    // Hack's type parser reads every `::` that follows a type name.
    type_constant: $ => prec.dynamic(1, seq(
      field('left_type', choice($.name, $.qualified_name, $.XHP_class_name, 'this', 'self', 'parent',
        $.type_constant)),
      field('separator', '::'),
      field('right_type', $.name),
    )),

    _expression_generic_type: $ => alias($._expression_generic_type_specifier, $.generic_type_specifier),

    // Preferred over a function pointer before `::` and `{`, as Hack's parser
    // reads `C<T>::f()`, `$o->m<T>::f()` and `Vector<T> {}`.
    _expression_generic_type_specifier: $ => prec(PREC.call, prec.dynamic(1, seq(
      field('class_type', $._type_arguments_receiver),
      field('argument_list', $.type_arguments),
    ))),

    // The `<` of type arguments is an external token: like Hack's parser, the
    // scanner reads `<` after a name as the start of type arguments when a
    // valid type argument list follows, and as an operator otherwise.
    type_arguments: $ => seq(
      field('types', list($, '_type_arguments_types_angles')),
    ),

    reified_type_argument: $ => seq(
      field('reified', 'reify'),
      field('type', $._type_specifier),
    ),

    type_parameters: $ => seq(
      field('parameters', list($, '_type_parameters_parameters_angles1')),
    ),

    type_parameter: $ => seq(
      optional(field('attribute_spec', $.old_attribute_specification)),
      optional(field('reified', 'reify')),
      optional(field('variance', choice('+', '-'))),
      field('name', $.name),
      optional(field('constraints', list($, '_alias_declaration_constraint'))),
    ),

    type_constraint: $ => seq(
      field('keyword', choice('as', 'super')),
      field('type', $._type_specifier),
    ),

    context_constraint: $ => seq(
      field('keyword', choice('as', 'super')),
      field('ctx_list', $.contexts),
    ),

    // Below a refinement: `?T with {...}` is `?(T with {...})`.
    nullable_type_specifier: $ => prec(-1, seq(
      '?',
      field('type', $._type_specifier),
    )),

    like_type_specifier: $ => prec(-1, seq(
      '~',
      field('type', $._type_specifier),
    )),

    // An attribute before a parameter belongs to the parameter.
    attributized_specifier: $ => prec(-1, seq(
      field('attribute_spec', $.old_attribute_specification),
      field('type', $._type_specifier),
    )),

    tuple_type_specifier: $ => seq(
      field('types', list($, '_tuple_type_specifier_types_parens')),
    ),

    union_type_specifier: $ => seq(
      field('types', list($, '_union_types_parens1')),
    ),

    intersection_type_specifier: $ => seq(
      field('types', list($, '_intersection_types_parens1')),
    ),

    tuple_or_union_or_intersection_element_type_specifier: $ => seq(
      optional(field('optional', 'optional')),
      optional(field('pre_ellipsis', '...')),
      field('type', $._type_specifier),
      optional(field('ellipsis', '...')),
    ),

    // As in hh, `(readonly (` reads as `(readonly function (`: hh takes the
    // token after `readonly` as the `function` keyword.
    closure_type_specifier: $ => seq(
      '(',
      choice(
        seq(optional(field('readonly_keyword', 'readonly')), 'function'),
        seq(field('readonly_keyword', 'readonly'), '('),
      ),
      optional(field('type_parameters', $.type_parameters)),
      field('parameter_list', list($, '_closure_type_specifier_parameter_list_parens')),
      optional(field('contexts', $.contexts)),
      ':',
      optional(field('readonly_return', 'readonly')),
      field('return_type', $._type_specifier),
      ')',
    ),

    // Only a named parameter has a name, and it needs one (unless variadic).
    closure_parameter_type_specifier: $ => choice(
      seq(
        optional(field('optional', 'optional')),
        optional(field('call_convention', 'inout')),
        optional(field('readonly', 'readonly')),
        optional(field('pre_ellipsis', '...')),
        field('type', $._type_specifier),
        optional(field('ellipsis', '...')),
      ),
      seq(
        optional(field('optional', 'optional')),
        field('named', 'named'),
        optional(field('readonly', 'readonly')),
        field('type', $._type_specifier),
        choice(
          field('name', alias($._variable_token, $.variable)),
          field('ellipsis', '...'),
        ),
      ),
      field('ellipsis', '...'),
    ),

    shape_type_specifier: $ => seq(
      'shape',
      field('fields', list($, '_shape_type_specifier_fields_parens')),
    ),

    field_specifier: $ => seq(
      optional(field('question', '?')),
      field('name', choice($._expression, alias($._shape_key_constant, $.scope_resolution_expression))),
      '=>',
      field('type', $._type_specifier),
    ),

    // `C::KEY` as a shape key, read without deciding first whether `C` starts
    // an expression or a type.
    _shape_key_constant: $ => seq(
      field('qualifier', choice($.name, $.qualified_name, $.XHP_class_name, 'self', 'parent', 'static')),
      field('operator', '::'),
      field('name', choice($.name, 'class')),
    ),

    absent_field_specifier: $ => seq(
      'absent',
      field('name', $._expression),
    ),

    shape_splat_specifier: $ => seq(
      '...',
      field('type', $._type_specifier),
    ),

    vector_type_specifier: $ => seq(
      'vec',
      alias($._type_arguments_less_than, '<'),
      field('type', $._type_specifier),
      optional(field('trailing_comma', ',')),
      '>',
    ),

    keyset_type_specifier: $ => seq(
      'keyset',
      alias($._type_arguments_less_than, '<'),
      field('type', $._type_specifier),
      optional(field('trailing_comma', ',')),
      '>',
    ),

    varray_type_specifier: $ => seq(
      'varray',
      alias($._type_arguments_less_than, '<'),
      field('type', $._type_specifier),
      optional(field('trailing_comma', ',')),
      '>',
    ),

    darray_type_specifier: $ => seq(
      'darray',
      alias($._type_arguments_less_than, '<'),
      field('key', $._type_specifier),
      ',',
      field('value', $._type_specifier),
      optional(field('trailing_comma', ',')),
      '>',
    ),

    dictionary_type_specifier: $ => seq(
      'dict',
      field('members', list($, '_type_specifier_list_angles1')),
    ),

    tuple_type_explicit_specifier: $ => seq(
      'tuple',
      field('types', list($, '_type_specifier_list_angles1')),
    ),

    classname_type_specifier: $ => prec.right(seq(
      'classname',
      optional(seq(
        alias($._type_arguments_less_than, '<'),
        field('type', $._type_specifier),
        optional(field('trailing_comma', ',')),
        '>',
      )),
    )),

    class_ptr_type_specifier: $ => seq(
      field('keyword', choice('class', 'enum')),
      alias($._type_arguments_less_than, '<'),
      field('type', $._type_specifier),
      optional(field('trailing_comma', ',')),
      '>',
    ),

    // Hack refines the innermost type: `?T with {...}` is `?(T with {...})`.
    type_refinement: $ => seq(
      // Not a refinement: Hack rejects chained refinements.
      // Not a refinement (Hack rejects chained ones), and not `?T`, `~T` or
      // `<<A>> T`, which refine their inner type.
      field('type', choice(...TYPE_KINDS.filter(k => !['type_refinement', 'nullable_type_specifier',
        'like_type_specifier', 'attributized_specifier'].includes(k)).map(k => $[k]))),
      'with',
      field('members', list($, '_refinement_members_braces')),
    ),

    type_in_refinement: $ => seq(
      'type',
      field('name', $.name),
      optional(field('type_parameters', $.type_parameters)),
      choice(
        field('constraints', list($, '_alias_declaration_constraint')),
        seq('=', field('type', $._type_specifier)),
      ),
    ),

    ctx_in_refinement: $ => seq(
      'ctx',
      field('name', $.name),
      optional(field('type_parameters', $.type_parameters)),
      choice(
        field('constraints', list($, '_context_alias_declaration_as_constraint')),
        seq('=', field('ctx_list', $.contexts)),
      ),
    ),

    // ------------------------------------------------------------------
    // The items and separators of hh's lists; each is a `list` node where it
    // is used (see `list`).

    _parameters: $ => commaSep1Trailing($.parameter_declaration),

    _function_modifiers: $ => repeat1(choice('async', 'internal', 'public')),

    _enum_class_modifiers: $ => repeat1(choice('abstract', 'internal', 'public')),

    _class_modifiers: $ => repeat1(choice('abstract', 'final', 'internal', 'public')),

    _abstract_modifiers: $ => repeat1('abstract'),

    _type_specifier_list: $ => commaSep1Trailing($._type_specifier),

    _cx_members: $ => commaSep1Trailing($._constant_expression),

    _cx_elements: $ => commaSep1Trailing(alias($._cx_element, $.element_initializer)),

    _qualified_name_parts: $ => choice(
      seq(
        optional('\\'),
        choice($.name, 'namespace'),
        repeat1(seq('\\', $.name)),
      ),
      seq('\\', $.name),
    ),

    _group_use_prefix_parts: $ => seq(
      optional('\\'),
      choice($.name, 'namespace'),
      repeat(seq('\\', $.name)),
      '\\',
    ),

    _qualified_name_from_namespace_parts: $ => seq(
      'namespace',
      repeat1(seq('\\', $.name)),
    ),

    _qualified_name_from_root_parts: $ => choice(
      seq(
        optional('\\'),
        $.name,
        repeat1(seq('\\', $.name)),
      ),
      seq('\\', $.name),
    ),

    _module_name_parts: $ => seq(
      $.name,
      repeat(seq('.', $.name)),
    ),

    _union_types: $ => choice(
      seq($.tuple_or_union_or_intersection_element_type_specifier, repeat1(seq('|', $.tuple_or_union_or_intersection_element_type_specifier))),
      seq($.tuple_or_union_or_intersection_element_type_specifier, '|'),
    ),

    _intersection_types: $ => choice(
      seq($.tuple_or_union_or_intersection_element_type_specifier, repeat1(seq('&', $.tuple_or_union_or_intersection_element_type_specifier))),
      seq($.tuple_or_union_or_intersection_element_type_specifier, '&'),
    ),

    _refinement_members: $ => seq(sep1(';', choice($.type_in_refinement, $.ctx_in_refinement)), optional(';')),

    _case_type_variants: $ => choice(seq($.case_type_variant, repeat($._case_type_variant_with_bar)), repeat1($._case_type_variant_with_bar)),

    _file_attribute_specification_attributes: $ => commaSep1Trailing($.constructor_call),

    _alias_declaration_constraint: $ => repeat1($.type_constraint),

    _context_alias_declaration_as_constraint: $ => repeat1($.context_constraint),

    _enum_declaration_use_clauses: $ => repeat1($.enum_use),

    _enum_declaration_enumerators: $ => repeat1(choice($.enumerator, $._metavariable_name)),

    _enum_class_declaration_elements: $ => repeat1(choice($.enum_class_enumerator, $.type_const_declaration, $._metavariable_name)),

    _namespace_body_declarations: $ => repeat1(choice($._declaration, alias($._bracketed_namespace, $.namespace_declaration),
        $._metavariable_name)),

    _namespace_use_declaration_clauses: $ => commaSep1Trailing($.namespace_use_clause),

    _const_declaration_declarators: $ => commaSep1Trailing($.constant_declarator),

    _const_declaration_declarators2: $ => commaSep1Trailing(alias($._abstract_constant_declarator, $.constant_declarator)),

    _contexts_types: $ => commaSep1Trailing($._context),

    _where_clause_constraints: $ => seq($.where_constraint, repeat(seq(optional(','), $.where_constraint)), optional(',')),

    _classish_body_elements: $ => repeat1(choice($._classish_element, $._metavariable_name)),

    _property_declaration_declarators: $ => commaSep1Trailing($.property_declarator),

    _trait_use_names: $ => commaSep1Trailing(choice($._type_specifier, prec(1, $.XHP_class_name))),

    _xhp_class_attribute_declaration_attributes: $ => commaSep1Trailing(choice($.xhp_class_attribute, $.xhp_simple_class_attribute)),

    _xhp_enum_type_values: $ => commaSep1Trailing($.literal),

    _xhp_category_declaration_categories: $ => commaSep1Trailing($.XHP_category_name),

    _xhp_children_parenthesized_list_xhp_children: $ => commaSep1Trailing($._xhp_children_expression),

    _function_block_statements: $ => repeat1(choice($._statement, $.using_statement_function_scoped, $._metavariable_name)),

    _compound_statement_statements: $ => repeat1(choice($._statement, $._metavariable_name)),

    _for_statement_initializer: $ => commaSep1Trailing($._statement_expression),

    _switch_statement_sections: $ => repeat1(choice($.switch_section, $._metavariable_name)),

    _switch_section_labels: $ => repeat1(choice($.case_label, $.default_label)),

    _match_statement_arms: $ => repeat1(choice($.match_statement_arm, $._metavariable_name)),

    _constructor_pattern_members: $ => commaSep1Trailing($._pattern),

    _try_statement_catch_clauses: $ => repeat1($.catch_clause),

    _echo_statement_expressions: $ => commaSep1Trailing($._expression),

    _concurrent_block_statements: $ => repeat1(choice($.expression_statement, $._metavariable_name)),

    _unset_statement_variables: $ => commaSep1Trailing($._unset_target),

    _cx_shape_fields: $ => commaSep1Trailing(choice(
        alias($._cx_field, $.field_initializer),
        alias($._cx_shape_splat, $.shape_splat_expression),
      )),

    _collection_literal_expression_initializers2: $ => commaSep1Trailing($.element_initializer),

    _collection_literal_expression_initializers3: $ => commaSep1Trailing(choice($._expression, $.element_initializer)),

    _anonymous_function_use_clause_variables: $ => commaSep1Trailing(alias($._variable_token, $.variable)),

    _function_call_expression_argument_list: $ => commaSep1Trailing($._argument),

    _tuple_expression_items: $ => commaSep1Trailing(choice($._expression, $._optional_tuple_item)),

    _shape_expression_fields: $ => commaSep1Trailing(choice(
        $.field_initializer,
        $.shape_splat_expression,
        $.variable,
        $._metavariable_name,
        alias($._optional_shape_field, $.prefix_unary_expression),
      )),

    _xhp_expression_body: $ => repeat1($._xhp_body_element),

    _xhp_open_attributes: $ => repeat1(choice($.xhp_simple_attribute, $.xhp_spread_attribute)),

    _type_arguments_types: $ => commaSep1Trailing(choice($._type_specifier, $.reified_type_argument)),

    _type_parameters_parameters: $ => commaSep1Trailing($.type_parameter),

    _tuple_type_specifier_types: $ => commaSep1Trailing($.tuple_or_union_or_intersection_element_type_specifier),

    _closure_type_specifier_parameter_list: $ => commaSep1Trailing($.closure_parameter_type_specifier),

    _shape_type_specifier_fields: $ => commaSep1Trailing(choice(
        $.field_specifier,
        $.absent_field_specifier,
        $.shape_splat_specifier,
        $._metavariable_name,
      )),

    _ctx_in_refinement_constraints: $ => repeat1($.context_constraint),

    // Delimited lists: hh's list with the tokens around it, present even when
    // empty (see README.md: Naming). The `...` that ends an open shape or a
    // tuple is in the list, before `)`; a shape type's `ellipsis_type` keeps its
    // field there.

    _shape_expression_fields_parens: $ => seq('(', optional($._shape_expression_fields), optional('...'), ')'),

    _shape_type_specifier_fields_parens: $ => seq(
      '(',
      optional($._shape_type_specifier_fields),
      optional(seq(optional(field('ellipsis_type', $._type_specifier)), '...')),
      ')',
    ),

    _tuple_expression_items_parens: $ => seq('(', optional($._tuple_expression_items), optional('...'), ')'),

    _cx_shape_fields_parens: $ => seq('(', optional($._cx_shape_fields), ')'),

    _parameters_parens: $ => seq('(', optional($._parameters), ')'),

    _file_attribute_specification_attributes_double_angles1: $ => seq('<<', $._file_attribute_specification_attributes, '>>'),

    _enum_class_declaration_elements_braces: $ => seq('{', optional($._enum_class_declaration_elements), '}'),

    _namespace_body_declarations_braces: $ => seq('{', optional($._namespace_body_declarations), '}'),

    _namespace_use_declaration_clauses_braces1: $ => seq('{', $._namespace_use_declaration_clauses, '}'),

    _contexts_types_brackets: $ => seq('[', optional($._contexts_types), ']'),

    _classish_body_elements_braces: $ => seq('{', optional($._classish_body_elements), '}'),

    _xhp_enum_type_values_braces1: $ => seq('{', $._xhp_enum_type_values, '}'),

    _xhp_children_parenthesized_list_xhp_children_parens1: $ => seq('(', $._xhp_children_parenthesized_list_xhp_children, ')'),

    _function_block_statements_braces: $ => seq('{', optional($._function_block_statements), '}'),

    _compound_statement_statements_braces: $ => seq('{', optional($._compound_statement_statements), '}'),

    _switch_statement_sections_braces: $ => seq('{', optional($._switch_statement_sections), '}'),

    _match_statement_arms_braces1: $ => seq('{', $._match_statement_arms, '}'),

    _constructor_pattern_members_parens: $ => seq('(', optional($._constructor_pattern_members), ')'),

    _concurrent_block_statements_braces1: $ => seq('{', $._concurrent_block_statements, '}'),

    _unset_statement_variables_parens: $ => seq('(', optional($._unset_statement_variables), ')'),

    _for_statement_initializer_parens1: $ => seq('(', $._for_statement_initializer, ')'),

    _cx_members_braces: $ => seq('{', optional($._cx_members), '}'),

    _cx_elements_braces: $ => seq('{', optional($._cx_elements), '}'),

    _cx_members_parens: $ => seq('(', optional($._cx_members), ')'),

    _echo_statement_expressions_braces: $ => seq('{', optional($._echo_statement_expressions), '}'),

    _collection_literal_expression_initializers2_braces: $ => seq('{', optional($._collection_literal_expression_initializers2), '}'),

    _collection_literal_expression_initializers3_braces: $ => seq('{', optional($._collection_literal_expression_initializers3), '}'),

    _anonymous_function_use_clause_variables_parens: $ => seq('(', optional($._anonymous_function_use_clause_variables), ')'),

    _function_call_expression_argument_list_parens: $ => seq('(', optional($._function_call_expression_argument_list), ')'),

    _list_members_parens: $ => seq('(', optional($._list_members), ')'),

    _lvalue_list_members_parens: $ => seq('(', optional($._lvalue_list_members), ')'),

    _echo_statement_expressions_brackets: $ => seq('[', optional($._echo_statement_expressions), ']'),

    _collection_literal_expression_initializers2_brackets: $ => seq('[', optional($._collection_literal_expression_initializers2), ']'),

    _type_arguments_types_angles: $ => seq(alias($._type_arguments_less_than, '<'), optional($._type_arguments_types), '>'),

    _type_parameters_parameters_angles1: $ => seq('<', $._type_parameters_parameters, '>'),

    _tuple_type_specifier_types_parens: $ => seq('(', optional($._tuple_type_specifier_types), ')'),

    _union_types_parens1: $ => seq('(', $._union_types, ')'),

    _intersection_types_parens1: $ => seq('(', $._intersection_types, ')'),

    _closure_type_specifier_parameter_list_parens: $ => seq('(', optional($._closure_type_specifier_parameter_list), ')'),

    _type_specifier_list_angles1: $ => seq(alias($._type_arguments_less_than, '<'), $._type_specifier_list, '>'),

    _refinement_members_braces: $ => seq('{', optional($._refinement_members), '}'),

    _cx_members_brackets: $ => seq('[', optional($._cx_members), ']'),

    _cx_elements_brackets: $ => seq('[', optional($._cx_elements), ']'),
  },
});
