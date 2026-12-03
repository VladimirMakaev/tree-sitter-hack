<?hh

function f(): void {
  using (g()) h();
  using (g())
  using (h()) {
    i();
  }
}
