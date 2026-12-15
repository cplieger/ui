/**
 * rows.ts — the row editor `./pairs` and `./rules` share: the rows a list
 * holds, a row's arrival and leaving on the motion every list body takes,
 * and a row's fields as the unsaved-changes guard reads and writes them.
 * @internal
 * @module
 */

import { flipRows, leave } from "../../core/flip-rows/flip-rows.js";
import { placeKey } from "../form/pieces.js";
import { isTag } from "../../core/realm/realm.js";

export type RowControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const LEAVING = "data-cp-leaving";

/** Gives `list` the list role, keeping a role the page gave. */
export function asList(list: HTMLElement): void {
  // WebKit reads a list drawn with no markers as a group unless its role
  // says list: https://scottohara.me/blog/2019/01/12/lists-and-safari.html
  if (!list.hasAttribute("role")) {
    list.setAttribute("role", "list");
  }
}

/** The children of `parent` matching `selector` in force, in order: a
 *  leaving row is already gone. */
export function rowsOf(parent: Element, selector: string): HTMLElement[] {
  return [...parent.querySelectorAll<HTMLElement>(`:scope > ${selector}`)].filter(
    (r) => !r.hasAttribute(LEAVING),
  );
}

/** Appends `row` to `parent`, fading in as a list body's new row does. */
export function addRow(parent: Element, row: Element): void {
  flipRows(parent, () => {
    parent.append(row);
  });
}

/**
 * Starts `row`'s leaving, as a list body's row leaves, and returns the row
 * in force after it, else the one before it, else null. Its fields leave
 * their form at once, so a submit during the fade never sends them.
 */
export function removeRow(row: HTMLElement, selector: string): HTMLElement | null {
  const parent = row.parentElement;
  const live = parent === null ? [] : rowsOf(parent, selector);
  const at = live.indexOf(row);
  // A `form` naming no element gives a control no form owner:
  // https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#reset-the-form-owner
  for (const [, c] of fieldsOf(row)) {
    c.setAttribute("form", "");
  }
  leave(row);
  return live[at + 1] ?? live[at - 1] ?? null;
}

/** Removes `parent`'s leaving rows at once, for a write that puts rows back
 *  with no animation. */
export function settle(parent: Element): void {
  for (const r of parent.querySelectorAll(`:scope > [${LEAVING}]`)) {
    r.remove();
  }
}

/** A row's fields, each keyed by its name, or by placeKey(i) when it has none. */
export function fieldsOf(row: Element): [string, RowControl][] {
  return [...row.querySelectorAll<RowControl>("input, select, textarea")]
    .filter((c) => c.type !== "button" && c.type !== "submit" && c.type !== "reset")
    .map((c, i) => [c.name === "" ? placeKey(i) : c.name, c]);
}

const ticked = (c: RowControl): c is HTMLInputElement =>
  isTag(c, "input") && (c.type === "checkbox" || c.type === "radio");

/** A field's value as the guard holds it: a box or a radio by whether it
 *  is checked. */
export const readField = (c: RowControl): string => (ticked(c) ? String(c.checked) : c.value);

export function writeField(c: RowControl, v: string): void {
  if (ticked(c)) {
    c.checked = v === "true";
  } else {
    c.value = v;
  }
}
