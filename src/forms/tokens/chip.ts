/**
 * chip.ts — the removable `.cp-token` chip that `./tokens` and
 * `./active-filters` share: the chips in force, the Remove button's dress,
 * the keys that remove a chip and its leaving.
 * @internal
 * @module
 */

import { dressGlyph } from "../../foundations/icons/glyph.js";

const LEAVING = "data-cp-leaving";

/** The chips of `box` in force, in order: a leaving chip is already gone. */
export function chipsOf(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(":scope > .cp-token")].filter(
    (c) => !c.hasAttribute(LEAVING),
  );
}

/** Gives `chip`'s Remove its type and `x` glyph, and the name `label`
 *  unless it has one. The button, or null for a chip without one. */
export function dressRemove(chip: HTMLElement, label: string): HTMLButtonElement | null {
  const button = chip.querySelector("button");
  if (button !== null) {
    button.type = "button";
    dressGlyph(button, "x");
    if (!button.hasAttribute("aria-label")) {
      button.setAttribute("aria-label", label);
    }
  }
  return button;
}

/** Whether a key pressed on a chip's Remove removes the chip. */
export const removesChip = (e: KeyboardEvent): boolean =>
  e.key === "Backspace" || e.key === "Delete";

/** Marks `chip` leaving, so `chipsOf` drops it and a form stops sending its
 *  hidden input, then removes it once its shrink settles. */
export function removeChip(chip: HTMLElement): void {
  chip.setAttribute(LEAVING, "");
  chip.querySelector("input")?.remove();
  const gone = (): void => {
    chip.remove();
  };
  void Promise.all(chip.getAnimations({ subtree: true }).map((a) => a.finished)).then(gone, gone);
}
