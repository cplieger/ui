/**
 * end.ts — finds the end part of a message row the thread parts write in.
 * @module
 * @internal
 */

import { rowOf } from "../list-row/row.js";

/** The `[data-part="end"]` of `el`'s row, `el` being the row or its item.
 *  @throws {TypeError} when the row has none. */
export function endOf(el: Element): HTMLElement {
  const end = rowOf(el).querySelector<HTMLElement>(':scope > [data-part="end"]');
  if (end === null) {
    throw new TypeError('thread: the row has no [data-part="end"]');
  }
  return end;
}
