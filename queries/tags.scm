;; Definitions and references for code navigation.

(classish_declaration
  name: (name) @name) @definition.class

(enum_declaration
  name: (name) @name) @definition.enum

(enum_class_declaration
  name: (name) @name) @definition.enum

(alias_declaration
  name: (name) @name) @definition.type

(function_declaration
  declaration_header: (function_declaration_header
    name: (name) @name)) @definition.function

(methodish_declaration
  function_decl_header: (function_declaration_header
    name: (name) @name)) @definition.method

(function_call_expression
  receiver: (name) @name) @reference.call

(function_call_expression
  receiver: (member_selection_expression
    name: (name) @name)) @reference.call

(object_creation_expression
  object: (constructor_call
    type: (name) @name)) @reference.class
