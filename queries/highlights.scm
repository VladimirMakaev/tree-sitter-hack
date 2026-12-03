;; Syntax highlighting for Hack.

; Comments
[
  (single_line_comment)
  (delimited_comment)
] @comment

; Literals
[
  (decimal_literal)
  (octal_literal)
  (hexadecimal_literal)
  (binary_literal)
  (floating_literal)
] @number

[
  (single_quoted_string_literal)
  (double_quoted_string_literal)
  (double_quoted_string_literal_head)
  (double_quoted_string_literal_tail)
  (string_literal_body)
  (heredoc_string_literal)
  (heredoc_string_literal_head)
  (heredoc_string_literal_tail)
  (nowdoc_string_literal)
  (XHP_string_literal)
] @string

(boolean_literal) @boolean

; Variables
(variable) @variable

(parameter_declaration
  name: (variable) @variable.parameter)

; Types
(simple_type_specifier
  specifier: (name) @type)

(generic_type_specifier
  class_type: (name) @type)

(classish_declaration
  name: (name) @type.definition)

(enum_declaration
  name: (name) @type.definition)

(alias_declaration
  name: (name) @type.definition)

; Functions
(function_declaration_header
  name: (name) @function)

(methodish_declaration
  function_decl_header: (function_declaration_header
    name: (name) @function.method))

(function_call_expression
  receiver: (name) @function.call)

(function_call_expression
  receiver: (member_selection_expression
    name: (name) @function.method.call))

(member_selection_expression
  name: (name) @property)

(scope_resolution_expression
  name: (name) @constant)

(constant_declarator
  name: (name) @constant)

(enumerator
  name: (name) @constant)

; XHP
[
  (XHP_class_name)
  (XHP_element_name)
] @tag

(XHP_body) @string.special

; Keywords
[
  "__construct"
  "absent"
  "abstract"
  "arraykey"
  "as"
  "async"
  "attribute"
  "await"
  "binary"
  "bool"
  "boolean"
  "break"
  "case"
  "catch"
  "category"
  "children"
  "class"
  "classname"
  "clone"
  "concurrent"
  "const"
  "continue"
  "ctx"
  "darray"
  "default"
  "delay"
  "dict"
  "do"
  "double"
  "echo"
  "else"
  "empty"
  "endif"
  "enum"
  "eval"
  "extends"
  "fallthrough"
  "file"
  "final"
  "finally"
  "float"
  "for"
  "foreach"
  "function"
  "global"
  "if"
  "implements"
  "include"
  "include_once"
  "inout"
  "instanceof"
  "insteadof"
  "int"
  "integer"
  "interface"
  "internal"
  "is"
  "isset"
  "keyset"
  "lateinit"
  "let"
  "list"
  "match"
  "mixed"
  "module"
  "named"
  "nameof"
  "namespace"
  "new"
  "newctx"
  "newtype"
  "noreturn"
  "num"
  "optional"
  "package"
  "parent"
  "print"
  "private"
  "protected"
  "public"
  "readonly"
  "real"
  "reify"
  "require"
  "require_once"
  "required"
  "resource"
  "return"
  "self"
  "shape"
  "static"
  "string"
  "super"
  "switch"
  "this"
  "throw"
  "trait"
  "try"
  "tuple"
  "type"
  "unset"
  "use"
  "using"
  "var"
  "varray"
  "vec"
  "void"
  "where"
  "while"
  "with"
  "xhp"
  "yield"
] @keyword

[
  "!"
  "!="
  "!=="
  "$"
  "$$"
  "%"
  "%="
  "&"
  "&&"
  "&="
  "*"
  "**"
  "**="
  "*="
  "+"
  "++"
  "+="
  "-"
  "--"
  "-="
  "."
  "..."
  ".="
  "/"
  "/="
  "/>"
  ":"
  "<"
  "</"
  "<<="
  "<="
  "<=>"
  "<?"
  "="
  "=="
  "==="
  "==>"
  "=>"
  ">"
  ">="
  ">>="
  "?"
  "?:"
  "??"
  "??="
  "@"
  "^"
  "^="
  "|"
  "|="
  "|>"
  "|?>"
  "||"
  "~"
] @operator

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

[
  ","
  ";"
  "::"
  "->"
  "?->"
] @punctuation.delimiter
