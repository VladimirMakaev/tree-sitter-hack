<?hh

function f(): void {
  g(<:ui:box:item />);
  g(<:ui:box>text</:ui:box>);
}
