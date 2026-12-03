<?hh

function f<T>(): void where T super I T as J {}

function g<T, U>(): void
where
  T as I
  U = T {}
