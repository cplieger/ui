/**
 * gate.ts — the page that stands in front of an app: its name and one panel.
 * @module
 */

import { el } from "@cplieger/reactive/dom";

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
