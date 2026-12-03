// External scanner for tree-sitter-hack.
//
// Hack's lexer (hphp/hack/src/parser/core/lexer.rs) reads a few tokens with
// rules that a context-free lexer cannot express; this scanner reads them:
//
// - a `#!` line at the start of the file;
// - `$$` (the pipe variable), which is `$` followed by a variable in `$$x`;
// - double-quoted strings and heredocs, split into head, body and tail
//   pieces around embedded expressions, nowdocs, and the `->` and `[` that
//   continue an embedded variable;
// - XHP body text and XHP comments, where `//` and `/*` are text;
// - `?as`, which is `?` followed by a name in `?asx`;
// - `<` after a name in an expression, which starts type arguments when a
//   valid type argument list follows (Hack's parser tries to read one) and is
//   an operator otherwise;
// - an ast-grep metavariable that stands alone where a lone name is not
//   Hack (`$$$BODY` in a class body, after ast-grep rewrites `$` to `µ`).

#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum TokenType {
  HASHBANG,
  DOLLAR_DOLLAR,
  DQ_LITERAL,
  DQ_HEAD,
  STRING_BODY,
  DQ_TAIL,
  HEREDOC_LITERAL,
  HEREDOC_HEAD,
  HEREDOC_TAIL,
  NOWDOC_LITERAL,
  EMBEDDED_ARROW,
  EMBEDDED_LEFT_BRACKET,
  XHP_BODY,
  XHP_COMMENT,
  QUESTION_AS,
  TYPE_ARGUMENTS_LESS_THAN,
  METAVARIABLE,
  COLLECTION_VALUES,
  COLLECTION_KEYS_AND_VALUES,
  COLLECTION_ANY,
  EXPRESSION_TREE_OPEN,
  EXPRESSION_TREE_CLOSE,
  SPLICE_OPEN,
  SPLICE_CLOSE,
  FOREACH_AS,
  NEVER,
  ERROR_SENTINEL,
};

// The strings being read: a stack, since an embedded braced expression can
// hold another string.
#define MAX_DEPTH 32
#define MAX_LABEL 64

typedef struct {
  bool heredoc;
  uint8_t label_length;
  char label[MAX_LABEL];
} String;

// Expression trees and the splices in them nest: bit i of `nesting` is set if
// level i is an expression tree, clear if it is a splice.
#define MAX_NESTING 32

typedef struct {
  uint32_t nesting;
  uint8_t nesting_depth;
  uint8_t depth;
  String strings[MAX_DEPTH];
} Scanner;

static inline void advance(TSLexer *lexer) { lexer->advance(lexer, false); }

static inline bool in_expression_tree(const Scanner *scanner) {
  return scanner->nesting_depth > 0 && (scanner->nesting >> (scanner->nesting_depth - 1)) & 1;
}

static inline bool push_nesting(Scanner *scanner, bool expression_tree) {
  if (scanner->nesting_depth >= MAX_NESTING) return false;
  uint32_t bit = 1u << scanner->nesting_depth;
  scanner->nesting = expression_tree ? scanner->nesting | bit : scanner->nesting & ~bit;
  scanner->nesting_depth++;
  return true;
}

static inline void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

// A name starts with a letter, `_` or any character from 0x7f up.
static inline bool is_name_start(int32_t c) {
  return c == '_' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c >= 0x7f;
}

static inline bool is_name_char(int32_t c) { return is_name_start(c) || (c >= '0' && c <= '9'); }

static inline bool is_newline(int32_t c) { return c == '\n' || c == '\r'; }

static void skip_whitespace(TSLexer *lexer) {
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t' || lexer->lookahead == '\r' ||
         lexer->lookahead == '\n') {
    skip(lexer);
  }
}

// Consumes a newline (\n, \r or \r\n).
static void advance_newline(TSLexer *lexer) {
  if (lexer->lookahead == '\r') {
    advance(lexer);
    if (lexer->lookahead == '\n') advance(lexer);
  } else if (lexer->lookahead == '\n') {
    advance(lexer);
  }
}

// At the start of a line: whether the heredoc label follows, then a newline
// or `;` and a newline. Consumes the label (and more when it does not match);
// the caller marks the end first.
static bool scan_heredoc_tail(TSLexer *lexer, const String *s) {
  for (unsigned i = 0; i < s->label_length; i++) {
    if (lexer->lookahead != (unsigned char)s->label[i]) return false;
    advance(lexer);
  }
  lexer->mark_end(lexer);
  if (is_newline(lexer->lookahead)) return true;
  if (lexer->lookahead == ';') {
    advance(lexer);
    return is_newline(lexer->lookahead);
  }
  return false;
}

// Reads the text of a string up to its end or to an embedded expression.
// `start` is true when the opening delimiter was just read: then the piece is
// a head, or the whole literal if the string has no embedded expression.
static bool scan_string_text(Scanner *scanner, TSLexer *lexer, const String *s, bool start,
                             bool at_line_start, bool has_text) {
  has_text = has_text || start;
  lexer->mark_end(lexer);
  for (;;) {
    int32_t c = lexer->lookahead;
    if (lexer->eof(lexer)) return false;
    if (s->heredoc && at_line_start && c == (unsigned char)s->label[0]) {
      if (scan_heredoc_tail(lexer, s)) {
        lexer->result_symbol = start ? HEREDOC_LITERAL : HEREDOC_TAIL;
        if (!start) scanner->depth--;
        return true;
      }
      // Not the end: the label characters are text.
      lexer->mark_end(lexer);
      has_text = true;
      at_line_start = false;
      continue;
    }
    at_line_start = false;
    if (!s->heredoc && c == '"') {
      advance(lexer);
      lexer->mark_end(lexer);
      lexer->result_symbol = start ? DQ_LITERAL : DQ_TAIL;
      if (!start) scanner->depth--;
      return true;
    }
    if (c == '\\') {
      advance(lexer);
      if (!lexer->eof(lexer)) {
        at_line_start = is_newline(lexer->lookahead);
        if (lexer->lookahead == '\r') {
          advance(lexer);
          if (lexer->lookahead == '\n') advance(lexer);
        } else {
          advance(lexer);
        }
      }
      lexer->mark_end(lexer);
      has_text = true;
      continue;
    }
    if (c == '$' || c == '{') {
      advance(lexer);
      int32_t d = lexer->lookahead;
      bool embedded = c == '$' ? (is_name_start(d) || d == '{') : d == '$';
      if (embedded) break;
      lexer->mark_end(lexer);
      has_text = true;
      continue;
    }
    if (is_newline(c)) {
      advance_newline(lexer);
      at_line_start = true;
    } else {
      advance(lexer);
    }
    lexer->mark_end(lexer);
    has_text = true;
  }
  // An embedded expression follows the text read so far.
  if (!has_text) return false;
  if (start) {
    lexer->result_symbol = s->heredoc ? HEREDOC_HEAD : DQ_HEAD;
    if (scanner->depth < MAX_DEPTH) {
      scanner->strings[scanner->depth++] = *s;
    }
  } else {
    lexer->result_symbol = STRING_BODY;
  }
  return true;
}

// At `<<<`: a heredoc or a nowdoc.
static bool scan_heredoc(Scanner *scanner, TSLexer *lexer, const bool *valid_symbols) {
  for (int i = 0; i < 3; i++) {
    if (lexer->lookahead != '<') return false;
    advance(lexer);
  }
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t') advance(lexer);
  int32_t quote = 0;
  if (lexer->lookahead == '\'' || lexer->lookahead == '"') {
    quote = lexer->lookahead;
    advance(lexer);
  }
  String s = {.heredoc = true, .label_length = 0};
  if (!is_name_start(lexer->lookahead)) return false;
  while (is_name_char(lexer->lookahead)) {
    if (s.label_length == MAX_LABEL) return false;
    s.label[s.label_length++] = (char)lexer->lookahead;
    advance(lexer);
  }
  if (quote) {
    if (lexer->lookahead != quote) return false;
    advance(lexer);
  }
  if (!is_newline(lexer->lookahead)) return false;
  advance_newline(lexer);
  if (quote == '\'') {
    if (!valid_symbols[NOWDOC_LITERAL]) return false;
    // A nowdoc: lines up to the label.
    for (;;) {
      if (scan_heredoc_tail(lexer, &s)) {
        lexer->result_symbol = NOWDOC_LITERAL;
        return true;
      }
      while (!lexer->eof(lexer) && !is_newline(lexer->lookahead)) advance(lexer);
      if (lexer->eof(lexer)) return false;
      advance_newline(lexer);
    }
  }
  if (!valid_symbols[HEREDOC_LITERAL] && !valid_symbols[HEREDOC_HEAD]) return false;
  return scan_string_text(scanner, lexer, &s, true, true, false);
}

// Skips whitespace and comments, consuming them.
static void skip_trivia(TSLexer *lexer) {
  for (;;) {
    int32_t c = lexer->lookahead;
    if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
      advance(lexer);
    } else if (c == '/') {
      advance(lexer);
      if (lexer->lookahead == '/') {
        while (!lexer->eof(lexer) && !is_newline(lexer->lookahead)) advance(lexer);
      } else if (lexer->lookahead == '*') {
        advance(lexer);
        int32_t prev = 0;
        while (!lexer->eof(lexer) && !(prev == '*' && lexer->lookahead == '/')) {
          prev = lexer->lookahead;
          advance(lexer);
        }
        if (!lexer->eof(lexer)) advance(lexer);
      } else {
        // A lone `/` cannot appear in a type; the caller sees it next.
        return;
      }
    } else {
      return;
    }
  }
}

#define MAX_TYPE_DEPTH 64
#define MAX_TYPE_LOOKAHEAD 65536

// At `<` after a name in an expression: whether a type argument list
// follows, closed by its matching `>`. Reads the `<` as the token and looks
// ahead over the tokens that can appear in types.
static bool scan_type_arguments(TSLexer *lexer) {
  advance(lexer);
  lexer->mark_end(lexer);
  char stack[MAX_TYPE_DEPTH];
  unsigned depth = 0;
  stack[depth++] = '<';
  if (lexer->lookahead == '=') return false; // <= and <=>
  if (lexer->lookahead == '<') {
    // Only `<<<` starts type arguments with an attribute; `<<` is a shift.
    advance(lexer);
    if (lexer->lookahead != '<') return false;
    stack[depth++] = '<';
  }
  for (unsigned steps = 0; steps < MAX_TYPE_LOOKAHEAD; steps++) {
    skip_trivia(lexer);
    int32_t c = lexer->lookahead;
    if (lexer->eof(lexer)) return false;
    if (is_name_start(c) || c == '\\') {
      while (is_name_char(lexer->lookahead) || lexer->lookahead == '\\') advance(lexer);
      continue;
    }
    switch (c) {
      case '<':
      case '(':
      case '[':
      case '{':
        if (depth == MAX_TYPE_DEPTH) return false;
        stack[depth++] = (char)c;
        advance(lexer);
        break;
      case '>':
        if (stack[depth - 1] != '<') return false;
        depth--;
        advance(lexer);
        if (depth == 0) return true;
        break;
      case ')':
      case ']':
      case '}': {
        char open = c == ')' ? '(' : c == ']' ? '[' : '{';
        if (depth <= 1 || stack[depth - 1] != open) return false;
        depth--;
        advance(lexer);
        break;
      }
      case '=':
        advance(lexer);
        if (lexer->lookahead == '>') {
          // => only in a shape.
          if (stack[depth - 1] != '(') return false;
          advance(lexer);
        } else if (stack[depth - 1] != '{') {
          return false; // = only in a refinement
        }
        break;
      case ';':
        if (stack[depth - 1] != '{') return false;
        advance(lexer);
        break;
      case '-':
        // Only inside an XHP class name: `:x:y-z`.
        advance(lexer);
        if (!is_name_start(lexer->lookahead)) return false;
        break;
      case '|':
      case '&':
        // Only in a parenthesized union or intersection: not `||` or `&&`.
        advance(lexer);
        if (stack[depth - 1] != '(' || lexer->lookahead == c) return false;
        break;
      case ':':
        // `::`, an XHP class name, or the return type of a function type.
        advance(lexer);
        if (lexer->lookahead == ':') {
          advance(lexer);
        } else if (!is_name_start(lexer->lookahead) && stack[depth - 1] != '(') {
          return false;
        }
        break;
      case ',':
      case '?':
      case '~':
      case '@':
        advance(lexer);
        break;
      case '.':
        for (int i = 0; i < 3; i++) {
          if (lexer->lookahead != '.') return false;
          advance(lexer);
        }
        break;
      case '\'':
      case '"': {
        // A shape key.
        if (stack[depth - 1] != '(') return false;
        int32_t quote = c;
        advance(lexer);
        while (!lexer->eof(lexer) && lexer->lookahead != quote) {
          if (lexer->lookahead == '\\') advance(lexer);
          if (!lexer->eof(lexer)) advance(lexer);
        }
        if (lexer->eof(lexer)) return false;
        advance(lexer);
        break;
      }
      case '$':
        // A parameter name in a function type, or `ctx $f` in contexts.
        if (depth < 2) return false;
        advance(lexer);
        if (!is_name_start(lexer->lookahead)) return false;
        while (is_name_char(lexer->lookahead)) advance(lexer);
        break;
      default:
        return false;
    }
  }
  return false;
}

void *tree_sitter_hack_external_scanner_create(void) {
  Scanner *scanner = calloc(1, sizeof(Scanner));
  return scanner;
}

void tree_sitter_hack_external_scanner_destroy(void *payload) { free(payload); }

unsigned tree_sitter_hack_external_scanner_serialize(void *payload, char *buffer) {
  Scanner *scanner = payload;
  unsigned size = 0;
  memcpy(&buffer[size], &scanner->nesting, sizeof scanner->nesting);
  size += sizeof scanner->nesting;
  buffer[size++] = (char)scanner->nesting_depth;
  buffer[size++] = (char)scanner->depth;
  for (unsigned i = 0; i < scanner->depth; i++) {
    const String *s = &scanner->strings[i];
    if (size + 2 + s->label_length > TREE_SITTER_SERIALIZATION_BUFFER_SIZE) break;
    buffer[size++] = (char)s->heredoc;
    buffer[size++] = (char)s->label_length;
    memcpy(&buffer[size], s->label, s->label_length);
    size += s->label_length;
  }
  return size;
}

void tree_sitter_hack_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  Scanner *scanner = payload;
  scanner->depth = 0;
  scanner->nesting = 0;
  scanner->nesting_depth = 0;
  if (length < sizeof scanner->nesting + 2) return;
  unsigned size = 0;
  memcpy(&scanner->nesting, &buffer[size], sizeof scanner->nesting);
  size += sizeof scanner->nesting;
  scanner->nesting_depth = (uint8_t)buffer[size++];
  uint8_t depth = (uint8_t)buffer[size++];
  for (unsigned i = 0; i < depth && size + 2 <= length; i++) {
    String *s = &scanner->strings[i];
    s->heredoc = buffer[size++];
    s->label_length = (uint8_t)buffer[size++];
    if (size + s->label_length > length) break;
    memcpy(s->label, &buffer[size], s->label_length);
    size += s->label_length;
    scanner->depth = (uint8_t)(i + 1);
  }
}

// Reads a name, keeping it in `word` in lower case if it fits (an empty
// `word` otherwise). False if there is no name.
static bool read_lower_name(TSLexer *lexer, char *word, unsigned size) {
  unsigned n = 0;
  bool fits = true;
  if (!is_name_start(lexer->lookahead)) return false;
  while (is_name_char(lexer->lookahead)) {
    int32_t c = lexer->lookahead;
    if (n + 1 >= size || c > 127) fits = false;
    if (fits) word[n++] = (char)(c >= 'A' && c <= 'Z' ? c + 32 : c);
    advance(lexer);
  }
  word[fits ? n : 0] = 0;
  return true;
}

// Before the name of a collection literal: a zero-width token for the kind of
// its initializers, if the name is `Map` or `ImmMap` (keys and values) or
// `Vector`, `ImmVector`, `Set`, `ImmSet` or `Pair` (values), in any case,
// alone or after `HH\` or `\HH\`, and `{` (after type arguments) follows.
// Hack rejects collection initializers of any other class.
static bool scan_collection_name(TSLexer *lexer, bool in_expression_tree) {
  lexer->mark_end(lexer);
  char word[16];
  bool leading_backslash = lexer->lookahead == '\\';
  if (leading_backslash) advance(lexer);
  if (!read_lower_name(lexer, word, sizeof word)) return false;
  if (lexer->lookahead == '\\') {
    if (strcmp(word, "hh") != 0) return false;
    advance(lexer);
    if (!read_lower_name(lexer, word, sizeof word)) return false;
  } else if (leading_backslash) {
    return false;
  }
  if (lexer->lookahead == '\\') return false;
  enum TokenType kind;
  if (strcmp(word, "vec") == 0 || strcmp(word, "dict") == 0 || strcmp(word, "keyset") == 0) {
    return false;
  } else if (in_expression_tree) {
    // Keywords that a block follows.
    static const char *const keywords[] = {"async", "concurrent", "do", "else", "finally", "try"};
    for (unsigned i = 0; i < sizeof keywords / sizeof keywords[0]; i++) {
      if (strcmp(word, keywords[i]) == 0) return false;
    }
    kind = COLLECTION_ANY;
  } else if (strcmp(word, "map") == 0 || strcmp(word, "immmap") == 0) {
    kind = COLLECTION_KEYS_AND_VALUES;
  } else if (strcmp(word, "vector") == 0 || strcmp(word, "immvector") == 0 || strcmp(word, "set") == 0 ||
             strcmp(word, "immset") == 0 || strcmp(word, "pair") == 0) {
    kind = COLLECTION_VALUES;
  } else {
    return false;
  }
  skip_trivia(lexer);
  if (lexer->lookahead == '<') {
    unsigned depth = 0;
    for (unsigned i = 0; i < MAX_TYPE_LOOKAHEAD && !lexer->eof(lexer); i++) {
      int32_t c = lexer->lookahead;
      if (c == ';' || c == '{' || c == '}') return false;
      advance(lexer);
      if (c == '<') {
        depth++;
      } else if (c == '=' && lexer->lookahead == '>') {
        advance(lexer); // => in a shape
      } else if (c == '>' && --depth == 0) {
        break;
      }
    }
    if (depth != 0) return false;
    skip_trivia(lexer);
  }
  if (lexer->lookahead != '{') return false;
  lexer->result_symbol = kind;
  return true;
}

bool tree_sitter_hack_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  Scanner *scanner = payload;

  // Error recovery: let the internal lexer read.
  if (valid_symbols[ERROR_SENTINEL]) return false;

  // Inside a string, after an embedded expression.
  if ((valid_symbols[STRING_BODY] || valid_symbols[DQ_TAIL] || valid_symbols[HEREDOC_TAIL]) &&
      scanner->depth > 0) {
    const String *s = &scanner->strings[scanner->depth - 1];
    if (valid_symbols[EMBEDDED_ARROW] && lexer->lookahead == '-') {
      advance(lexer);
      if (lexer->lookahead == '>') {
        advance(lexer);
        lexer->mark_end(lexer);
        if (is_name_start(lexer->lookahead)) {
          lexer->result_symbol = EMBEDDED_ARROW;
          return true;
        }
      }
      // Text: read on from here.
      String copy = *s;
      return scan_string_text(scanner, lexer, &copy, false, false, true);
    }
    if (valid_symbols[EMBEDDED_LEFT_BRACKET] && lexer->lookahead == '[') {
      advance(lexer);
      lexer->mark_end(lexer);
      lexer->result_symbol = EMBEDDED_LEFT_BRACKET;
      return true;
    }
    String copy = *s;
    return scan_string_text(scanner, lexer, &copy, false, false, false);
  }

  if (valid_symbols[HASHBANG] && (lexer->lookahead == '#' || lexer->lookahead == ' ' || lexer->lookahead == '\t' ||
                                  is_newline(lexer->lookahead))) {
    // Hack's #! token starts at the start of the file and spans the blank
    // lines before it.
    while (lexer->lookahead == ' ' || lexer->lookahead == '\t' || is_newline(lexer->lookahead)) advance(lexer);
    if (lexer->lookahead != '#') return false;
    advance(lexer);
    if (lexer->lookahead != '!') return false;
    while (!lexer->eof(lexer) && !is_newline(lexer->lookahead)) advance(lexer);
    lexer->mark_end(lexer);
    lexer->result_symbol = HASHBANG;
    return true;
  }

  if (valid_symbols[XHP_BODY] || valid_symbols[XHP_COMMENT]) {
    skip_whitespace(lexer);
    int32_t c = lexer->lookahead;
    if (lexer->eof(lexer)) return false;
    if (c == '<') {
      advance(lexer);
      if (!valid_symbols[XHP_COMMENT] || lexer->lookahead != '!') return false;
      advance(lexer);
      if (lexer->lookahead != '-') return false;
      advance(lexer);
      if (lexer->lookahead != '-') return false;
      advance(lexer);
      // Up to the first -->.
      unsigned dashes = 0;
      for (;;) {
        if (lexer->eof(lexer)) return false;
        if (lexer->lookahead == '>' && dashes >= 2) {
          advance(lexer);
          lexer->mark_end(lexer);
          lexer->result_symbol = XHP_COMMENT;
          return true;
        }
        dashes = lexer->lookahead == '-' ? dashes + 1 : 0;
        advance(lexer);
      }
    }
    if (c == '{' || c == '}' || !valid_symbols[XHP_BODY]) return false;
    while (!lexer->eof(lexer) && lexer->lookahead != ' ' && lexer->lookahead != '\t' &&
           !is_newline(lexer->lookahead) && lexer->lookahead != '{' && lexer->lookahead != '}' &&
           lexer->lookahead != '<') {
      advance(lexer);
    }
    lexer->mark_end(lexer);
    lexer->result_symbol = XHP_BODY;
    return true;
  }

  skip_whitespace(lexer);

  // The `as` of a foreach wherever the collection can end there.
  if (valid_symbols[FOREACH_AS] && lexer->lookahead == 'a') {
    advance(lexer);
    if (lexer->lookahead != 's') return false;
    advance(lexer);
    if (is_name_char(lexer->lookahead)) return false;
    lexer->mark_end(lexer);
    lexer->result_symbol = FOREACH_AS;
    return true;
  }

  if ((valid_symbols[COLLECTION_VALUES] || valid_symbols[COLLECTION_KEYS_AND_VALUES] ||
       valid_symbols[COLLECTION_ANY]) &&
      (lexer->lookahead == '\\' || (is_name_start(lexer->lookahead) && lexer->lookahead != 0xB5))) {
    if (in_expression_tree(scanner)) {
      if (!valid_symbols[COLLECTION_ANY]) return false;
    } else if (!valid_symbols[COLLECTION_VALUES] && !valid_symbols[COLLECTION_KEYS_AND_VALUES]) {
      return false;
    }
    return scan_collection_name(lexer, in_expression_tree(scanner));
  }

  // The `}` that closes a splice.
  if (valid_symbols[SPLICE_CLOSE] && lexer->lookahead == '}' && scanner->nesting_depth > 0 &&
      !in_expression_tree(scanner)) {
    advance(lexer);
    lexer->mark_end(lexer);
    scanner->nesting_depth--;
    lexer->result_symbol = SPLICE_CLOSE;
    return true;
  }

  // A backtick closes the expression tree we are in, if it can; it opens one
  // otherwise (in a block or a splice in an expression tree too). As in
  // Hack, `A`B`1``` is `A`B` followed by `1`.
  if (lexer->lookahead == '`') {
    if (valid_symbols[EXPRESSION_TREE_CLOSE] && in_expression_tree(scanner)) {
      advance(lexer);
      lexer->mark_end(lexer);
      scanner->nesting_depth--;
      lexer->result_symbol = EXPRESSION_TREE_CLOSE;
      return true;
    }
    if (valid_symbols[EXPRESSION_TREE_OPEN] && push_nesting(scanner, true)) {
      advance(lexer);
      lexer->mark_end(lexer);
      lexer->result_symbol = EXPRESSION_TREE_OPEN;
      return true;
    }
    return false;
  }

  // An ast-grep metavariable (µ, µµ or µµµ and a name in capitals) followed
  // by the end of its list: `}`, `)`, `]`, `,` or the end of the pattern.
  if (valid_symbols[METAVARIABLE] && lexer->lookahead == 0xB5) {
    while (lexer->lookahead == 0xB5) advance(lexer);
    while ((lexer->lookahead >= 'A' && lexer->lookahead <= 'Z') || (lexer->lookahead >= '0' && lexer->lookahead <= '9') ||
           lexer->lookahead == '_') {
      advance(lexer);
    }
    if (is_name_char(lexer->lookahead)) return false;
    lexer->mark_end(lexer);
    while (lexer->lookahead == ' ' || lexer->lookahead == '\t' || is_newline(lexer->lookahead)) advance(lexer);
    int32_t c = lexer->lookahead;
    if (lexer->eof(lexer) || c == '}' || c == ')' || c == ']' || c == ',') {
      lexer->result_symbol = METAVARIABLE;
      return true;
    }
    return false;
  }

  switch (lexer->lookahead) {
    case '$':
      if (!valid_symbols[DOLLAR_DOLLAR] && !valid_symbols[SPLICE_OPEN]) return false;
      advance(lexer);
      if (lexer->lookahead == '{') {
        // `${`: a splice, only in an expression tree.
        if (!valid_symbols[SPLICE_OPEN] || !in_expression_tree(scanner) || !push_nesting(scanner, false)) {
          return false;
        }
        advance(lexer);
        lexer->mark_end(lexer);
        lexer->result_symbol = SPLICE_OPEN;
        return true;
      }
      if (!valid_symbols[DOLLAR_DOLLAR] || lexer->lookahead != '$') return false;
      advance(lexer);
      // `$$x`, `$$$` and `$${` start with `$`.
      if (lexer->lookahead == '$' || lexer->lookahead == '{' || is_name_start(lexer->lookahead)) return false;
      lexer->mark_end(lexer);
      lexer->result_symbol = DOLLAR_DOLLAR;
      return true;
    case '"':
      if (!valid_symbols[DQ_LITERAL] && !valid_symbols[DQ_HEAD]) return false;
      advance(lexer);
      {
        String s = {.heredoc = false, .label_length = 0};
        return scan_string_text(scanner, lexer, &s, true, false, false);
      }
    case '<':
      if (valid_symbols[TYPE_ARGUMENTS_LESS_THAN]) {
        if (!scan_type_arguments(lexer)) return false;
        lexer->result_symbol = TYPE_ARGUMENTS_LESS_THAN;
        return true;
      }
      if (!valid_symbols[HEREDOC_LITERAL] && !valid_symbols[HEREDOC_HEAD] && !valid_symbols[NOWDOC_LITERAL]) {
        return false;
      }
      return scan_heredoc(scanner, lexer, valid_symbols);
    case '?':
      if (!valid_symbols[QUESTION_AS]) return false;
      advance(lexer);
      if (lexer->lookahead != 'a') return false;
      advance(lexer);
      if (lexer->lookahead != 's') return false;
      advance(lexer);
      if (is_name_char(lexer->lookahead)) return false;
      lexer->mark_end(lexer);
      lexer->result_symbol = QUESTION_AS;
      return true;
    default:
      return false;
  }
}
