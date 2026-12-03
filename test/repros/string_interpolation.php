<?hh
function f(string $y, vec<int> $v, C $c): void { $x = "a $y b {$v[0]} c $v[1] d $c->p e ${y} f"; }
