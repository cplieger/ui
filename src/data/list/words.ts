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
  /** The pager: its name, its two buttons, and which rows stand there. */
  readonly pager: string;
  readonly before: string;
  readonly after: string;
  readonly range: (first: number, last: number, total: number) => string;
  /** Another try after a failure. */
  readonly retry: string;
  /** Said for another set, for how many rows it has. */
  readonly count: (rows: number) => string;
  /** Stands in place of the rows when two of them have one key. */
  readonly twice: string;
  /** Stands in place of a row the app could not show. */
  readonly broken: string;
  /** Why something cannot be done, where the app could not say it. */
  readonly unclear: string;
  /** The name of the column with the acts. */
  readonly actions: string;
  /** The name of a row's button, and of the one that opens its menu. */
  readonly act: (label: string, name: string) => string;
  readonly others: (name: string) => string;
  readonly menu: string;
  /** The name of the button that opens a row. */
  readonly open: (name: string) => string;
  /** The name of the button that shows what is under a row of a tree. */
  readonly under: (name: string) => string;
  /** The name of the column with the buttons that open a row. */
  readonly details: string;
  /** The terms in force, the button that takes one away, and that for all. */
  readonly terms: string;
  readonly remove: (term: string) => string;
  readonly clearTerms: string;
  /** Said when the list is in another order. */
  readonly sorted: (column: string, down: boolean) => string;
  /** The order on a narrow page: its name, what it reads while the list has
   *  none of its columns' orders, and the button that turns it. */
  readonly sortBy: string;
  readonly unsorted: string;
  readonly turn: (down: boolean) => string;
  /** The name of a field in a row, by its column's head. */
  readonly field: (head: string, name: string) => string;
  /** The bar while changes wait: its name, how many, and its buttons. */
  readonly unsaved: string;
  readonly changes: (n: number, outOfView: number) => string;
  readonly save: string;
  readonly discard: string;
  /** At a field that is saved at once, when nobody has answered. */
  readonly unsent: string;
  /** Said when a field can no longer be changed and its change is gone. */
  readonly dropped: (n: number) => string;
  /** How many rows stand there, of how many. */
  readonly of: (rows: number, total: number) => string;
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
  pager: "Pages",
  before: "Previous",
  after: "Next",
  range: (first, last, total) => `${number(first)} to ${number(last)} of ${number(total)}`,
  retry: "Try again",
  count: (n) => rows(n),
  twice: "Two rows of this list have the same key, so it cannot be shown.",
  broken: "This row cannot be shown.",
  unclear: "It cannot be checked now.",
  actions: "Actions",
  act: (label, name) => `${label} ${name}`,
  others: (name) => `More for ${name}`,
  menu: "More",
  open: (name) => `Details of ${name}`,
  under: (name) => `What is under ${name}`,
  details: "Details",
  terms: "Filters in force",
  remove: (term) => `Remove ${term}`,
  clearTerms: "Clear filters",
  sorted: (column, down) => `Sorted by ${column}, ${down ? "descending" : "ascending"}`,
  sortBy: "Sort by",
  unsorted: "Default order",
  turn: (down) => (down ? "Descending, turn the order" : "Ascending, turn the order"),
  field: (head, name) => `${head}, ${name}`,
  unsaved: "Unsaved changes",
  changes: (n, out) =>
    `${n === 1 ? "1 unsaved change" : `${number(n)} unsaved changes`}${out === 0 ? "" : `, ${number(out)} not in view`}`,
  save: "Save",
  discard: "Discard",
  unsent: "This could not be saved. Try again.",
  dropped: (n) =>
    n === 1
      ? "1 change is gone, since it cannot be made any more"
      : `${number(n)} changes are gone, since they cannot be made any more`,
  of: (n, total) => `${number(n)} of ${number(total)}`,
};

const TICKS: TickWords = {
  count: (n, out) => `${number(n)} selected${out === 0 ? "" : `, ${number(out)} not in view`}`,
  every: (n) => `Select all ${number(n)}`,
  all: (n) => `Select all ${number(n)} shown`,
  one: (name) => `Select ${name}`,
  clear: "Clear",
  cleared: "Selection cleared",
  act: (label, n) => `${label} ${number(n)}`,
  cannot: (n, reasons) =>
    reasons.length === 0 ? `${number(n)} cannot` : `${number(n)} cannot: ${reasons.join(" ")}`,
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
