/**
 * glyph.ts — the decorative icon span a module puts in the markup it makes,
 * drawn by the icon list in `icons.css`, so it paints with no icon script.
 * @module
 */

import type { IconName } from "./icons.js";

/** A `span.cp-icon` naming `name`, hidden from assistive technology. */
export function glyph(name: IconName): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "cp-icon";
  span.dataset["cpIcon"] = name;
  span.setAttribute("aria-hidden", "true");
  return span;
}

/** Gives `button` the `name` glyph first unless it holds an icon already. */
export function dressGlyph(button: Element, name: IconName): void {
  if (button.querySelector(":scope > .cp-icon") === null) {
    button.prepend(glyph(name));
  }
}
