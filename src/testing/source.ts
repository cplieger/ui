/** How a source writes a class, a style or an element; `value` is the class
 *  name, the property name or the element name, `""` when there is none. */
export type Form =
  | "class"
  | "template-style"
  | "key-style"
  | "css-text"
  | "attribute-style"
  | "sheet"
  | "insert-rule"
  | "style-element"
  | "property"
  | "element";

export interface Hit {
  readonly form: Form;
  readonly line: number;
  readonly value: string;
}

/** `text` with each comment blanked to spaces, its newlines kept, so a
 *  position in the result is on the same line as in `text`. */
export function code(_text: string): string {
  throw new Error("not built");
}

/** Every class literal, style write and element definition in a TypeScript
 *  source's text, comments left out. */
export function scan(_text: string): readonly Hit[] {
  throw new Error("not built");
}
