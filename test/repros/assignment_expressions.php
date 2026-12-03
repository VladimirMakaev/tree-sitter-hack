<?hh

function f(): void {
  $a = $b = 1;
  if (!$x = g()) {}
  $c = $a || $d = 2;
  $e = list($p, $q) = $r;
  f() = 1;
}
