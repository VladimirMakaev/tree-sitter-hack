<?hh

final class Box<T> {
  public static function make(): Box<T> {
    return new self<T>();
  }
}

class Base<T> {}

class Sub<T> extends Base<T> {
  public function make(): Base<T> {
    return new parent<T>();
  }
}
