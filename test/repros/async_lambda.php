<?hh
function f(): void { $g = async function(int $x): Awaitable<int> ==> $x; $h = async ($x) ==> await g($x); }
