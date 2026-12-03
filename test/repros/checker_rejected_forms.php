<?hh

class C {
  int $untyped_visibility;
  const X;
  abstract public int $p;
}

function f(int $x): void {
  int $y = 1;
  $e = empty($x);
  $g = $_GET;
  $m = Map {1, 2};
  $s = shape(1 => 1);
  case 1: ;
  fallthrough;
  switch ($x) { echo 1; }
}
