// Smoke test for the C library: loads tree-sitter-hack into the tree-sitter
// runtime it is built with, checks the ABI version and parses Hack code.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <tree_sitter/api.h>

const TSLanguage *tree_sitter_hack(void);

static const char *SOURCE =
    "<?hh\n"
    "// A comment\n"
    "function greet(string $name): string {\n"
    "  return \"Hello, {$name}!\";\n"
    "}\n"
    "class C<T> { public function __construct(private T $x) {} }\n"
    "enum E: int { A = 1; }\n"
    "function f(vec<int> $v): void { $x = $v |> Vec\\map($$, $i ==> $i * 2); }\n";

int main(void) {
    const TSLanguage *language = tree_sitter_hack();
    uint32_t abi = ts_language_abi_version(language);
    if (abi != 15) {
        fprintf(stderr, "expected ABI 15, got %u\n", abi);
        return 1;
    }
    TSParser *parser = ts_parser_new();
    if (!ts_parser_set_language(parser, language)) {
        fprintf(stderr, "the runtime rejects the language\n");
        return 1;
    }
    TSTree *tree = ts_parser_parse_string(parser, NULL, SOURCE, (uint32_t)strlen(SOURCE));
    TSNode root = ts_tree_root_node(tree);
    char *text = ts_node_string(root);
    printf("%s\n", text);
    // A list of the markup_section, the comment and 4 declarations.
    TSNode declarations = ts_node_child_by_field_name(root, "declarations", (uint32_t)strlen("declarations"));
    int failed = ts_node_has_error(root) || strcmp(ts_node_type(root), "script") != 0 ||
                 ts_node_is_null(declarations) || strcmp(ts_node_type(declarations), "list") != 0 ||
                 ts_node_named_child_count(declarations) != 6;
    free(text);
    ts_tree_delete(tree);
    ts_parser_delete(parser);
    if (failed) {
        fprintf(stderr, "unexpected tree\n");
        return 1;
    }
    return 0;
}
