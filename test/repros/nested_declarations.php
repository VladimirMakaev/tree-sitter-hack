<?hh

function f(bool $b): void {
  class C {}
  function g(): void {}
  if ($b) {
    abstract class D {}
    interface I {}
  }
}
