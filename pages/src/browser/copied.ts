/**
 * copied.ts — a text for a person to take elsewhere, with a button that copies it.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { enhanceCopy } from "@cplieger/ui/copy";

interface Copied {
  readonly label: string;
  readonly value: string;
  readonly signal: AbortSignal;
  /** Called once it was copied. */
  readonly onCopy?: () => void;
}

export function toCopy({ label, value, ...options }: Copied): HTMLElement {
  const source = el("code", {}, value);
  const button = el(
    "button",
    { className: "cp-button cp-copy", type: "button" },
    el("span", { className: "cp-icon", "data-cp-icon": "copy", "aria-hidden": "true" }),
    el("span", {
      className: "cp-icon",
      "data-cp-icon": "check",
      "data-part": "done",
      "aria-hidden": "true",
    }),
    "Copy",
  ) as HTMLButtonElement;
  enhanceCopy(button, { source, ...options });
  return el(
    "div",
    { className: "cp-field" },
    el("span", { className: "cp-label" }, label),
    el("div", { className: "cp-code", role: "group", "aria-label": label }, source, button),
  );
}
