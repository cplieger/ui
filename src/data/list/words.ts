/**
 * words.ts — every word the one list says by itself, for an app in another
 * language. What an item is called and what it shows come from the app.
 * @module
 */

import { number } from "../../core/format/format.js";

/** The words of the boxes and their bar. */
export interface TickWords {
  readonly count: (n: number, outOfView: number) => string;
  readonly every: (total: number) => string;
  readonly all: (n: number) => string;
  readonly one: (name: string) => string;
  readonly clear: string;
  readonly cleared: string;
  readonly act: (label: string, n: number) => string;
  readonly cannot: (n: number, reasons: readonly string[]) => string;
  readonly changed: (n: number) => string;
}

interface Words {
  /** The offer of what waits, for how many new rows. None is a change of the
   *  rows that are there. */
  readonly held: (rows: number) => string;
  /** The offer's button. */
  readonly show: string;
  /** The button for further rows, and while they are read. */
  readonly more: string;
  readonly loading: string;
  /** Said once further rows are in, and when they did not come. */
  readonly added: (rows: number) => string;
  readonly pageFailed: string;
  /** Another try after a failure. */
  readonly retry: string;
  /** Said for another set, for how many rows it has. */
  readonly count: (rows: number) => string;
  /** Stands in place of the rows when two of them have one key. */
  readonly twice: string;
  /** Stands in place of a row the app could not show. */
  readonly broken: string;
  /** The name of the column with the acts. */
  readonly actions: string;
  /** The name of a row's button, and of the one that opens its menu. */
  readonly act: (label: string, name: string) => string;
  readonly others: (name: string) => string;
  readonly menu: string;
}

export interface ListWords extends Partial<Words> {
  readonly ticks?: Partial<TickWords>;
}

const rows = (n: number, what = ""): string =>
  n === 1 ? `1 ${what}row` : `${number(n)} ${what}rows`;

const LIST: Words = {
  held: (n) => (n === 0 ? "The list has changed" : rows(n, "new ")),
  show: "Show",
  more: "Show more",
  loading: "Loading…",
  added: (n) => rows(n, "more "),
  pageFailed: "The next page did not load.",
  retry: "Try again",
  count: (n) => rows(n),
  twice: "Two rows of this list have the same key, so it cannot be shown.",
  broken: "This row cannot be shown.",
  actions: "Actions",
  act: (label, name) => `${label}: ${name}`,
  others: (name) => `More for ${name}`,
  menu: "More",
};

const TICKS: TickWords = {
  count: (n, out) => `${number(n)} selected${out === 0 ? "" : `, ${number(out)} not in view`}`,
  every: (n) => `Select all ${number(n)}`,
  all: (n) => `Select all ${number(n)} shown`,
  one: (name) => `Select ${name}`,
  clear: "Clear",
  cleared: "Selection cleared",
  act: (label, n) => `${label} ${number(n)}`,
  cannot: (n, reasons) => `${number(n)} cannot: ${reasons.join(" ")}`,
  changed: (n) =>
    n === 1
      ? "1 row has changed and is no longer selected"
      : `${number(n)} rows have changed and are no longer selected`,
};

export type AllWords = Words & { readonly ticks: TickWords };

/** The app's words, and ours where it gives none. */
export const wordsOf = (own: ListWords = {}): AllWords => ({
  ...LIST,
  ...own,
  ticks: { ...TICKS, ...own.ticks },
});
