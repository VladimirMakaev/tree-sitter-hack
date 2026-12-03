<?hh

// Without an `if`, hh reads `elseif (...)` as a call; before a variable, it
// ends the statement without a `;` (and its checks reject it).
function f(): void {
  elseif (g()) $x = 1;
  elseif (g());
  Foo::bar() $y = 2;
}
