/**
 * refocus.ts — where focus goes when a repaint hides the control that held it, such as a
 * save bar's Discard: a hidden control drops focus to the body and a screen reader loses its place.
 * @internal
 * @module
 */

import { isHTML } from "../../core/realm/realm.js";

const FOCUSABLE = "input:not([type='hidden']), select, textarea, button, a[href], [tabindex]";

function firstShown(el: Element): HTMLElement | undefined {
  return [el, ...el.querySelectorAll(FOCUSABLE)].find(
    (c): c is HTMLElement =>
      isHTML(c) &&
      c.matches(FOCUSABLE) &&
      c.tabIndex >= 0 &&
      !c.matches(":disabled") &&
      c.checkVisibility(),
  );
}

/** Whether `el` holds focus and shows, read before a repaint. */
export function holdsFocus(el: Element | null): el is HTMLElement {
  return isHTML(el) && el === el.ownerDocument.activeElement && el.checkVisibility();
}

/**
 * After a repaint hid `held`, which held focus: focuses the first of
 * `changed` that shows (a field, or the first control of a chips or rows
 * field's box), else the first control of `form` that shows. Does nothing
 * while `held` shows or once focus went elsewhere.
 */
export function refocus(
  form: HTMLFormElement,
  held: HTMLElement,
  changed: readonly Element[],
): void {
  const now = held.ownerDocument.activeElement;
  if (held.checkVisibility() || (now !== held && now !== null && now !== held.ownerDocument.body)) {
    return;
  }
  for (const el of [...changed, form]) {
    const target = firstShown(el);
    if (target !== undefined) {
      target.focus();
      return;
    }
  }
}
