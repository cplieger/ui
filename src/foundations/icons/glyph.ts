/**
 * glyph.ts — the decorative icon span a module puts in the markup it makes,
 * drawn by the icon list in `icons.css`, so it paints with no icon script.
 * @module
 */

import type { IconName } from "./icons.js";

/** A `span.cp-icon[data-cp-icon=name]`, hidden from readers, with
 *  `data-part` set when `part` is given. */
export function glyph(name: IconName, part?: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "cp-icon";
  span.dataset["cpIcon"] = name;
  if (part !== undefined) {
    span.dataset["part"] = part;
  }
  span.setAttribute("aria-hidden", "true");
  return span;
}

/** Gives `button` the `name` glyph first unless it holds an icon already. */
export function dressGlyph(button: Element, name: IconName): void {
  if (button.querySelector(":scope > .cp-icon") === null) {
    button.prepend(glyph(name));
  }
}
