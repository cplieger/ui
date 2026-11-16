/**
 * Checks that an app draws its screens with the design language only: the
 * stylesheet's classes, ui's own inline properties and elements, and no
 * stylesheet of the app's own beyond its seeds, tones and glyphs.
 * `checkDOM` runs on a rendered screen in any of the three engines,
 * `checkSource` on one source file's text and `checkCSS` on the app's sheet.
 * @module
 */

export { ELEMENTS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";

/** One way a screen, source or sheet steps outside the design language. */
export interface Finding {
  readonly rule: "class" | "style" | "element" | "css";
  /** The node, `path:line` or rule the finding is about. */
  readonly where: string;
  readonly detail: string;
}

export interface CheckDOMOptions {
  /** The bundle's style entry URLs; a linked sheet outside them is reported. */
  readonly styles?: readonly string[];
}

export interface CheckCSSOptions {
  /** The glyphs the app declares, each allowed one `[data-cp-icon]` rule. */
  readonly glyphs?: readonly string[];
}

/** Reports every class, inline property, element and sheet under `root`, its
 *  open shadow roots and the document that the design language does not own. */
export function checkDOM(_root: ParentNode, _o: CheckDOMOptions = {}): readonly Finding[] {
  throw new Error("not built");
}

/** Reports the class literals outside `SYSTEM_CLASSES` and the style writes in
 *  one TypeScript source, read as text. */
export function checkSource(_path: string, _text: string): readonly Finding[] {
  throw new Error("not built");
}

/** Reports every rule of an app's stylesheet beyond its seeds, its own tones
 *  and the glyphs it declares. */
export function checkCSS(_css: string, _o: CheckCSSOptions = {}): readonly Finding[] {
  throw new Error("not built");
}
