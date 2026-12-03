<?hh
<<file:__EnableUnstableFeatures('match_statements')>>
function f(mixed $x): void { match ($x) { _: int => echo 1; $y => {} } }
