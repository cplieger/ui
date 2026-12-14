/**
 * active-filters.ts — `enhanceActiveFilters()` runs a `.cp-active-filters`
 * row of `.cp-token` chips and its Clear filters. The app owns the filters
 * and the count. A press, Backspace or Delete on a chip's Remove ends its
 * filter and moves focus to the next chip, and the count written through
 * `setCount()` is announced once it stops changing.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { setAttr } from "../../core/tree/tree.js";
import { chipsOf, dressRemove, removeChip, removesChip } from "../../forms/tokens/chip.js";
import { isElement } from "../../core/realm/realm.js";

/** The words the row writes, each given the filter's words. */
export interface ActiveFiltersWords {
  /** A chip's Remove, unless the button is named already. Default "Remove
   *  {filter}". */
  readonly remove?: (filter: string) => string;
}

export interface ActiveFiltersOptions {
  /** The result count, such as "38 of 412", which `setCount()` writes. */
  readonly count: HTMLElement;
  /** Where focus goes once no filter is left. Default: the count, which
   *  takes `tabindex="-1"`. */
  readonly rest?: HTMLElement;
  /** After a press ends a filter, or Clear ends them all, with the values
   *  left in order. */
  readonly onChange?: (values: readonly string[]) => void;
  /** How long the count must stay the same before it is announced, in ms.
   *  Default 500. */
  readonly settle?: number;
  readonly words?: ActiveFiltersWords;
  /** Removes the listeners and drops a count not yet announced. */
  readonly signal?: AbortSignal;
}

export interface ActiveFilters {
  /** The `data-value` of each filter in force, in order. */
  readonly values: readonly string[];
  /** Writes the count, announced once it has stayed the same for `settle`
   *  ms. */
  setCount(text: string): void;
  /** Names the chips' Remove buttons and shows or hides Clear, after the app
   *  adds or replaces chips. */
  sync(): void;
}

/**
 * `row` holds a `.cp-token` for each filter, with its `data-value`, its
 * words in a `<span>` and a Remove `<button>`, then a `data-filters-clear`
 * button. A removed chip shrinks away as a token does.
 */
export function enhanceActiveFilters(
  row: HTMLElement,
  options: ActiveFiltersOptions,
): ActiveFilters {
  const { count, onChange, signal } = options;
  const settle = options.settle ?? 500;
  const removeWords = options.words?.remove ?? ((f: string) => `Remove ${f}`);
  const rest = options.rest ?? count;
  if (rest === count && !count.hasAttribute("tabindex")) {
    count.tabIndex = -1;
  }
  const clearButton = row.querySelector<HTMLButtonElement>("[data-filters-clear]");
  const chips = (): HTMLElement[] => chipsOf(row);
  const values = (): string[] => chips().map((c) => c.dataset["value"] ?? "");

  const sync = (): void => {
    for (const chip of chips()) {
      dressRemove(chip, removeWords(chip.textContent.trim()));
    }
    if (clearButton !== null) {
      setAttr(clearButton, "hidden", chips().length === 0 ? "" : null);
    }
  };

  let said = count.textContent;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const setCount = (text: string): void => {
    count.textContent = text;
    clearTimeout(timer);
    if (signal?.aborted === true) {
      return;
    }
    timer = setTimeout(() => {
      if (text !== said) {
        said = text;
        announce(text, "polite", { from: row });
      }
    }, settle);
  };

  /** The chip in force whose Remove `target` is in, if any. */
  const chipOf = (target: EventTarget | null): HTMLElement | undefined => {
    const chip = isElement(target) ? target.closest(".cp-token > button")?.parentElement : null;
    return chips().find((c) => c === chip);
  };
  const end = (chip: HTMLElement): void => {
    const all = chips();
    const next = all[all.indexOf(chip) + 1]?.querySelector("button");
    removeChip(chip);
    sync();
    (next ?? (all.length > 1 ? clearButton : null) ?? rest).focus();
    onChange?.(values());
  };

  const controller: ActiveFilters = {
    get values() {
      return values();
    },
    setCount,
    sync,
  };
  sync();
  if (signal?.aborted === true) {
    return controller;
  }

  row.addEventListener(
    "click",
    (e) => {
      const t = isElement(e.target) ? e.target : null;
      const chip = chipOf(t);
      if (chip !== undefined) {
        end(chip);
      } else if (clearButton !== null && t?.closest("[data-filters-clear]") === clearButton) {
        for (const c of chips()) {
          removeChip(c);
        }
        sync();
        rest.focus();
        onChange?.([]);
      }
    },
    until(signal),
  );
  row.addEventListener(
    "keydown",
    (e) => {
      const chip = chipOf(e.target);
      if (chip !== undefined && removesChip(e)) {
        e.preventDefault();
        end(chip);
      }
    },
    until(signal),
  );
  whenAborted(signal, () => {
    clearTimeout(timer);
  });
  return controller;
}
