<?hh

// hh reads `(readonly (` as `(readonly function (`.
function f(
  (readonly ((I): R) $g,
): void {}
