/**
 * select-panel.ts — `enhanceSelectPanel()` makes a `.cp-select-panel` panel
 * a choice of several from a long list: a field filters the options, Enter
 * or a press checks one, the form's submit applies the choice, and any other
 * close puts back the choice it opened with.
 * @module
 */

import { setAttr } from "../../core/tree/tree.js";
import { enhanceCombobox } from "../../forms/combobox/combobox.js";
import { holdPopup } from "../popup/popup.js";
import { until } from "../../core/lifetime/lifetime.js";

export interface SelectPanelOptions {
  /** The choice was applied by the form's submit, with the checked options
   *  in their order. The panel has closed and focus is back on its opener. */
  readonly onApply: (chosen: HTMLElement[]) => void;
  /** Removes the listeners and the active option. */
  readonly signal?: AbortSignal;
}

/**
 * `panel` is a `.cp-popover.cp-select-panel[data-variant="panel"]` opened
 * by a button's `popovertarget` or `commandfor`, holding a `<form>` with a
 * text `<input>`, a `role="listbox"` of `role="option"` rows checked by
 * `aria-selected`, and its submit button; a `p.cp-empty` shows, announced,
 * while none matches. The list is an inline `@cplieger/ui/combobox` of
 * several. Throws a `TypeError` when the form, field or listbox is missing.
 */
export function enhanceSelectPanel(panel: HTMLElement, options: SelectPanelOptions): void {
  const { onApply, signal } = options;
  const form = panel.querySelector("form");
  const field = panel.querySelector("input");
  const listbox = panel.querySelector<HTMLElement>('[role="listbox"]');
  if (form === null || field === null || listbox === null) {
    throw new TypeError(
      'enhanceSelectPanel: the panel needs a <form> with an <input> and a role="listbox"',
    );
  }
  if (signal?.aborted === true) {
    return;
  }
  const listen = until(signal);
  const empty = panel.querySelector<HTMLElement>(".cp-empty");
  const all = (): HTMLElement[] => [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
  const checked = (o: HTMLElement): boolean => o.getAttribute("aria-selected") === "true";
  let kept = new Map<HTMLElement, boolean>();
  let applied = false;

  holdPopup(panel, signal);
  const combo = enhanceCombobox(field, listbox, {
    inline: true,
    multiple: true,
    autoActivate: true,
    filter: true,
    // Checking is the whole act; the form's submit applies the choice.
    onAccept: () => undefined,
    ...(empty === null ? {} : { empty }),
    ...(signal === undefined ? {} : { signal }),
  });
  // The popover's own focusing steps move focus as it shows, in the task
  // that opens it.
  const marked = field.autofocus;
  field.autofocus = true;

  panel.addEventListener(
    "beforetoggle",
    (e) => {
      if (e.newState === "open") {
        kept = new Map(all().map((o) => [o, checked(o)]));
        applied = false;
        field.value = "";
        combo.refresh();
        return;
      }
      if (!applied) {
        for (const [o, was] of kept) {
          setAttr(o, "aria-selected", String(was));
        }
      }
      // The filter's match order goes, so `onApply` reads the list's own.
      field.value = "";
      combo.refresh();
      combo.close();
    },
    listen,
  );
  form.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      applied = true;
      panel.hidePopover();
      onApply(all().filter(checked));
    },
    listen,
  );
  signal?.addEventListener(
    "abort",
    () => {
      field.autofocus = marked;
    },
    { once: true },
  );
}
