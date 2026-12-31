/**
 * options.ts — what an app gives the one list, and what it shows.
 * @module
 */

import type { Thing } from "../../core/shown/shown.js";
import type { Term } from "./around.js";
import type { Change, FieldValue, Refusal } from "./edits.js";
import type { GroupBy } from "./model.js";
import type { Order } from "./orders.js";
import type { Unfold } from "./panes.js";
import type { Column, RowOptions, RowParts } from "./rows.js";
import type { ManyAct } from "./ticks.js";
import type { ListWords } from "./words.js";

export interface ListOptions<T> extends RowOptions<T> {
  /** The list's name, as a screen reader says it. */
  readonly name: string;
  readonly key: (item: T) => string;
  /** What a row shows. One of `row` and `columns` is needed. Beside
   *  `columns`, it is what a narrow page shows. */
  readonly row?: RowParts<T>;
  /** Draws a table. On a narrow page the same columns are drawn as rows. */
  readonly columns?: readonly Column<T>[];
  readonly by?: GroupBy<T> & {
    /** The words of a group's heading. `now` gives the values of an item's
     *  fields as they stand, also those not saved yet. */
    readonly head?: (
      name: string,
      items: readonly T[],
      now: (item: T) => Readonly<Record<string, FieldValue>>,
    ) => Thing;
  };
  /** The key of the row an item stands under, which makes the list a tree.
   *  Not together with `by`, `columns` or `unfold`. */
  readonly parent?: (item: T) => string | undefined;
  /** The keys of the rows of a tree whose own rows are shown. The list reads
   *  it and writes to it, so two lists with the same one stand alike. */
  readonly open?: Set<string>;
  /** What can be done with several items at once. Each row then has a box. */
  readonly many?: readonly ManyAct<T>[];
  /** Saves what a person has changed in the columns' fields, all in one call.
   *  It settles once `show` has brought what is saved, or gives why nothing
   *  was. */
  readonly save?: (changes: readonly Change<T>[]) => Promise<readonly Refusal[] | undefined>;
  /** Saves each change by itself, as soon as it is made: a yes or no is a
   *  switch then. One that is refused goes back, with the reason under it. */
  readonly each?: boolean;
  /** What opens in a row, from a button at its start. */
  readonly unfold?: Unfold<T>;
  /** What stands there when there is no item. */
  readonly empty: Thing;
  /** Is told the order a person wants, by the `sort` name of its column. It
   *  calls `show` with the rows in that order. */
  readonly order?: (order: Order) => void;
  /** Is told which terms are left when a person takes one away. */
  readonly terms?: (left: readonly string[]) => void;
  /** Reads further rows and gives what to show then: all rows, those of
   *  before too. It is dropped when another set was asked for meanwhile. */
  readonly more?: (signal: AbortSignal) => Promise<Shown<T>>;
  /** Shows the page before or after the one that stands there, by `show` with
   *  another `set`, or gives `false` where nothing will come. With it the list has a pager under it, by `Shown.page`, in
   *  place of the button for further rows. */
  readonly turn?: (to: "before" | "after") => Promise<boolean>;
  /** Reads again after a failure. */
  readonly retry?: () => void;
  readonly words?: ListWords;
  readonly signal?: AbortSignal;
}

export interface Shown<T> {
  /** The items, or `undefined` while none have ever come. */
  readonly items?: readonly T[];
  /** Names the rows asked for, such as the search terms. Another name is
   *  another list and begins at its start; the same name is news for the one
   *  a person is reading. */
  readonly set?: string;
  /** Further rows are there to read. */
  readonly more?: boolean;
  /** How many rows the set has in all. Default: the items. */
  readonly total?: number;
  /** Where the items stand among all, for a list that shows one page at a time:
   *  how many are before the first, and whether there is a page on each side. */
  readonly page?: { readonly first: number; readonly before: boolean; readonly after: boolean };
  /** The order the server gave them. */
  readonly order?: Order;
  /** The terms in force that nothing else on the page shows. */
  readonly terms?: readonly Term[];
  /** Why the last reading failed, as a sentence. What is left out beside it,
   *  such as the items, stays as it was. */
  readonly failed?: string;
}

export interface List<T> {
  show(shown: Shown<T>): void;
}
