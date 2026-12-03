<?hh
function f(string $y): void {
  $x = <<<EOT
ab $y cd {$y} ef
EOT;
  $z = <<<'EOT'
raw $y
EOT;
}
