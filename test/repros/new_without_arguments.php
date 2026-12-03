<?hh

function f(): void {
  $c = new C;
  $d = new D<int>;
  $e = (new $c->name);
}
