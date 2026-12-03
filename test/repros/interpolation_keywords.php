<?hh

// In a string, a keyword after `->` or as a bare index is a name.
function f(C $x, dict<string, string> $a): void {
  $s = "a $x->namespace b";
  $s = "if($x->then, $x->else)";
  $s = "($x->const)";
  $s = "ns=$a[namespace]&class=$a[class]";
  $s = "$x->Function {$x->static} $a[list]";
  $h = <<<EOT
$x->list $x->use $a[new]
EOT;
}
