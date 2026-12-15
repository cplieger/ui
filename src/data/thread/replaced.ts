/**
 * replaced.ts — `markReplaced()` writes the muted "Replaced" time after a
 * message row's own time, for a reader who read an earlier version.
 * @module
 * @internal
 */

import { dateWords } from "../../core/format/intl.js";
import { localeOf } from "../../core/locale/locale.js";
import { setAttr, setProp } from "../../core/tree/tree.js";
import { endOf } from "./end.js";
import { wordsOf, type ThreadWords } from "./words.js";

export interface ReplacedOptions {
  readonly words?: ThreadWords;
  /** A BCP 47 language tag for the exact time. Default: the `lang` round
   *  the row, else the page's. */
  readonly locale?: string;
}

/**
 * Puts `time[data-part="replaced"]` after the row's end's `<time>`, or
 * first in an end with none: the word, then the exact time `at` for a
 * screen reader and in `data-cp-tip`. A second call rewrites it, and null
 * takes it away. `el` is the row or its `li`.
 * @throws {TypeError} for an invalid date or a row with no end, before
 * any write.
 */
export function markReplaced(
  el: Element,
  at: Date | number | null,
  options: ReplacedOptions = {},
): void {
  const end = endOf(el);
  const prior = end.querySelector<HTMLTimeElement>(':scope > time[data-part="replaced"]');
  if (at === null) {
    prior?.remove();
    return;
  }
  // A Date clips a time past ±8.64e15 ms to NaN, as a finite check would not.
  const ms = new Date(at).getTime();
  if (Number.isNaN(ms)) {
    throw new TypeError("thread: not a valid date");
  }
  const locale =
    options.locale ??
    (end.closest("[lang]") === null ? localeOf(end.ownerDocument.documentElement) : localeOf(end));
  const exact = dateWords(ms, "datetime", locale);
  const hidden = document.createElement("span");
  hidden.className = "cp-visually-hidden";
  hidden.textContent = ` ${exact}`;
  const mark = prior ?? document.createElement("time");
  setAttr(mark, "data-part", "replaced");
  setProp(mark, "dateTime", new Date(ms).toISOString());
  setAttr(mark, "data-cp-tip", exact);
  mark.replaceChildren(wordsOf(options.words).replaced, hidden);
  if (prior === null) {
    const time = end.querySelector(":scope > time:not([data-part])");
    if (time === null) {
      end.prepend(mark);
    } else {
      time.after(mark);
    }
  }
}
