<?hh
<<file: __EnableUnstableFeatures('union_intersection_type_hints')>>

type T = (I &);
type U = (I |);
type V = (I & J &);
type W = (
  I |
  J |
);
