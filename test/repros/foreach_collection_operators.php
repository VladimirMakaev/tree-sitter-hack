<?hh

// The collection of a foreach ends at its first `as`.
function f1(vec<int> $a, vec<int> $b): void { foreach ($a ?? $b as $x) {} }
function f2(bool $c, vec<int> $a, vec<int> $b): void { foreach ($c ? $a : $b as $x) {} }
function f3(vec<int> $a): void { foreach ($a |> g($$) as $x) {} }
async function f4(Awaitable<vec<int>> $a): Awaitable<void> { foreach (await $a as $x) {} }
function f5(?vec<int> $a): void {
  foreach ($a as $k => $v) {}
  foreach ($a ?? vec[] as $k => $v) {}
}
function f6(mixed $a): void {
  foreach (($a as vec<int>) as $x) {}
  foreach (g($a as vec<int>) as $x) {}
  foreach ($a ?as vec<int> as $x) {}
}
async function f7(AsyncIterator<int> $a): Awaitable<void> { foreach ($a await as $x) {} }
function f8(vec<int> $a, vec<int> $b): void { foreach (!$a ? $a : $b as $x) {} }
function f9(?vec<int> $a): void { foreach ($a ?: vec[] as $x) {} }
function f10(mixed $a): void { foreach ($a is vec<_> ? $a : vec[] as $x) {} }
function f11(vec<int> $a, vec<int> $b): void { foreach ($a + $b as $x) {} }
function f12(?vec<int> $a): void {
  foreach (
    $a ?? vec[] as $x
  ) {}
}
function f13(?vec<(int, int)> $a): void { foreach ($a ?? vec[] as list($x, $y)) {} }
