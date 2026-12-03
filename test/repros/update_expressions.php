<?hh

// hh's parser reads ++ and -- anywhere; its checks reject them outside a
// statement.
function f(int $v, vec<int> $a, int $i): void {
  g($v++);
  $x = $v--;
  $x = $v++ + 1;
  $y = 1 - --$v;
  $z = $a[$i++];
  $w = -$v++;
  await $v++;
}
