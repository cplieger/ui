/**
 * gate.ts — the page that stands in front of an app: its name and one panel.
 * @module
 */

import { el } from "@cplieger/reactive/dom";

/** An answer that comes faster than this has no word that one waits, in ms. */
const SLOW_MS = 300;

/** Says in `box` that one waits, once that takes a moment, until what it answers
 *  is called. */
export function waitIn(box: HTMLElement): () => void {
  const words = el("p", { role: "status" });
  box.append(words);
  const late = setTimeout(() => {
    words.textContent = "Loading…";
  }, SLOW_MS);
  return () => {
    clearTimeout(late);
    words.remove();
  };
}

/** `isLong` for a panel with steps, one after another. */
export function gateOf(
  name: string,
  isLong = false,
): { readonly root: HTMLElement; readonly panel: HTMLElement } {
  const panel = el("div", { className: "cp-panel" });
  const root = el(
    "main",
    { className: "cp-gate", ...(isLong && { "data-variant": "steps" }) },
    el(
      "span",
      { className: "cp-wordmark" },
      el("span", { className: "cp-mark", "aria-hidden": "true" }, name.slice(0, 1)),
      name,
    ),
    panel,
  );
  return { root, panel };
}
