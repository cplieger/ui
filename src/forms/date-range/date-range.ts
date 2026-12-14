/**
 * date-range.ts — `enhanceDateRange()` ties two native date fields to the
 * quick ranges beside them: a quick range fills both dates, typing a date
 * clears the quick range, and an end before the start is an error on the
 * end, as `./form` shows errors.
 * @module
 */

import { instances, until } from "../../core/lifetime/lifetime.js";
import { clearError, showError } from "../form/field-error.js";
import { isTag } from "../../core/realm/realm.js";

export interface DateRangeOptions {
  /** The end field's error when it comes before the start. Default "The
   *  end comes before the start." */
  readonly order?: string;
  /** Today, for the quick ranges. Default: the clock. */
  readonly today?: () => Date;
  /** The first day the app has data for. With it, "all" fills the range
   *  from that day to today, so the fields say what any time covers; without
   *  it, "all" leaves both dates empty. */
  readonly earliest?: Date;
  /** Removes the listener. */
  readonly signal?: AbortSignal;
}

const record = instances();

/** A local date as a date field's value, "2026-11-15". */
function day(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * `range` holds two `<input type="date">`, the start then the end, and may
 * hold radios for the quick ranges, each valued by how many days it spans
 * up to today, or `"all"` for any time. Fewer than two dates throw a
 * `TypeError`. A second call on the same range replaces the first.
 */
export function enhanceDateRange(range: HTMLElement, options: DateRangeOptions = {}): void {
  const { today = () => new Date(), earliest } = options;
  const order = options.order ?? "The end comes before the start.";
  const [from, to] = [...range.querySelectorAll<HTMLInputElement>('input[type="date"]')];
  if (from === undefined || to === undefined) {
    throw new TypeError(
      'date-range: the range needs two <input type="date">, the start and the end',
    );
  }
  const signal = record.replace(range, options.signal);
  if (signal === null) {
    return;
  }
  const quick = (): HTMLInputElement[] => [
    ...range.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ];
  const check = (): void => {
    if (from.value !== "" && to.value !== "" && to.value < from.value) {
      showError(to, order, undefined, "date-range");
    } else {
      clearError(to, "date-range");
    }
  };
  let filling = false;
  const fill = (value: string, tell = true): void => {
    const n = Number(value);
    if (value === "all" && earliest !== undefined) {
      from.value = day(earliest);
      to.value = day(today());
    } else if (value === "all" || !Number.isFinite(n) || n < 1) {
      from.value = "";
      to.value = "";
    } else {
      const end = today();
      const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (n - 1));
      from.value = day(start);
      to.value = day(end);
    }
    check();
    if (!tell) {
      return;
    }
    // A fill is a change of both dates, told as typing would tell it.
    filling = true;
    for (const f of [from, to]) {
      f.dispatchEvent(new Event("input", { bubbles: true }));
      f.dispatchEvent(new Event("change", { bubbles: true }));
    }
    filling = false;
  };
  range.addEventListener(
    "change",
    (e) => {
      const t = e.target;
      if (!isTag(t, "input") || filling) {
        return;
      }
      if (t.type === "radio" && t.checked) {
        fill(t.value);
      } else if (t === from || t === to) {
        for (const r of quick()) {
          r.checked = false;
        }
        check();
      }
    },
    until(signal),
  );
  const chosen = quick().find((r) => r.checked);
  if (chosen === undefined) {
    check();
  } else {
    fill(chosen.value, false);
  }
}
