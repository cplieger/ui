/**
 * sheet.ts — the filters of a page: beside its list where there is room, else
 * in a sheet behind a button.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { closeDialog } from "@cplieger/ui/dialog";

const WORDS = {
  filters: (n: number) => (n === 0 ? "Filters" : `Filters, ${String(n)}`),
  close: "Close",
  clear: "Clear all",
  done: "Done",
};

/** Below it, the filters stand in the sheet. ui hides its button from there
 *  up (`.cp-rail-toggle`). */
const NARROW = "(width < 60rem)";

export interface Sheet {
  /** Where the filters stand while there is room. */
  readonly beside: HTMLElement;
  /** What stands above the list: the button and the sheet. */
  readonly above: HTMLElement;
  /** Shows how many filters are set. */
  count(n: number): void;
}

let ids = 0;

/** Puts `filters` where the window has room for them, until `signal` ends.
 *  `clear` takes all of them away. */
export function sheetOf(filters: HTMLElement, clear: () => void, signal: AbortSignal): Sheet {
  ids += 1;
  const id = `filters-${String(ids)}`;
  const beside = el("div");
  const body = el("div", { className: "cp-dialog-body" });
  const label = el("span");
  const button = (words: string, press: () => void, variant?: string): HTMLElement =>
    el(
      "button",
      { type: "button", className: "cp-button", "data-variant": variant, onclick: press },
      words,
    );
  const close = (): void => {
    closeDialog(dialog);
  };
  const dialog = el(
    "dialog",
    { className: "cp-dialog", id, "data-variant": "sheet", "aria-labelledby": `${id}-title` },
    el(
      "div",
      { "data-part": "frame" },
      el(
        "header",
        null,
        el("h2", { id: `${id}-title` }, WORDS.filters(0)),
        button(WORDS.close, close, "quiet"),
      ),
      body,
      el("footer", null, button(WORDS.clear, clear), button(WORDS.done, close, "primary")),
    ),
  ) as HTMLDialogElement;
  const above = el(
    "div",
    null,
    el(
      "button",
      {
        type: "button",
        className: "cp-button cp-rail-toggle",
        commandfor: id,
        command: "show-modal",
      },
      el("span", { className: "cp-icon", "data-cp-icon": "funnel", "aria-hidden": "true" }),
      label,
    ),
    dialog,
  );
  const narrow = matchMedia(NARROW);
  const place = (): void => {
    beside.hidden = narrow.matches;
    above.hidden = !narrow.matches;
    (narrow.matches ? body : beside).append(filters);
    if (!narrow.matches && dialog.open) {
      close();
    }
  };
  narrow.addEventListener("change", place, { signal });
  place();
  return {
    beside,
    above,
    count: (n) => {
      label.textContent = WORDS.filters(n);
    },
  };
}
