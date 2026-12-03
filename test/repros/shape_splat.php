<?hh
function f(shape('a' => int) $s): void { $t = shape(...$s, 'b' => 2); }
