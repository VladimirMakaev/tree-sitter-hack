<?hh
function f(): void { $x = <x:y a="b" {...$attrs} c={1}>text {$y} <!-- c --><z /></x:y>; }
