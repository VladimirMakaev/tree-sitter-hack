<?hh

<<Attr(1), Other>>
final class Tagged {}

class Base extends ParentClass implements I {
  const int LIMIT = 10;
  private vec<int> $items = vec[];

  public function count(int $x, string $y): int {
    $n = Vec\map($this->items, $i ==> $i * 2) |> C\count($$);
    if ($n > self::LIMIT) {
      log('too many', $n);
      return $n;
    }
    return $x + 1;
  }
}

enum Color: string {
  RED = 'red';
  BLUE = 'blue';
}

function main(Base $b, ?Color $c): void {
  try {
    $b->count(0, '');
  } catch (Exception $e) {
    throw $e;
  }
  $s = shape('a' => 1, 'b' => $b->count(1, 'x'));
  foreach (vec[1, 2] as $v) {
    echo "value: $v\n";
  }
  $t = $b?->count(2, 'y');
}
