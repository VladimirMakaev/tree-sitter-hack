<?hh
<<file:__EnableUnstableFeatures('shape_and_tuple_destructuring')>>
function f(shape('x' => int, ?'y' => int) $s): void { shape('x' => $x, ?'y' => $y) = $s; }
