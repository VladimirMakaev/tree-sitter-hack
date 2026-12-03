<?hh
class C { public readonly function f(readonly D $d): readonly D { return readonly $d->g(); } }
