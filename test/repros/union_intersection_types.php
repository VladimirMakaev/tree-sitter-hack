<?hh
<<file:__EnableUnstableFeatures('union_intersection_type_hints')>>
function f((A | B) $x, (C & D) $y): void {}
