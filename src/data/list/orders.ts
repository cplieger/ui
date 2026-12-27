/**
 * orders.ts — the order of a list's rows: the one the server gave, which is
 * only told, or one by a column's own values, which the list makes itself.
 * @module
 */

import { safely } from "../../core/safely/safely.js";
import { sorted } from "./model.js";
import type { Column, HeadOrder } from "./rows.js";
import type { AllWords } from "./words.js";

export interface Order {
  /** A column's `sort`. */
  readonly by: string;
  readonly down: boolean;
}

/** An order by the place of its column. */
export interface ColumnOrder {
  readonly column: number;
  readonly down: boolean;
}

export interface OrdersEnv {
  /** Asks the app for rows in another order. */
  readonly ask: ((order: Order) => void) | undefined;
  /** Shows the rows in the order of now. */
  readonly changed: () => void;
  readonly lang: () => string | undefined;
  readonly words: Pick<AllWords, "sorted">;
}

export interface Orders<T> {
  /** The columns the rows can be sorted by. */
  readonly choices: readonly { readonly column: number; readonly head: string }[];
  now(): ColumnOrder | undefined;
  /** What the head of `column` shows and does. */
  head(column: number): HeadOrder | undefined;
  put(column: number, down: boolean): void;
  sort(items: readonly T[]): readonly T[];
  /** Takes the order the server gave, and says whether it is another one. */
  news(order: Order | undefined): boolean;
  /** The order of now, as it is said. */
  said(): string;
}

export function ordersOf<T>(columns: readonly Column<T>[], env: OrdersEnv): Orders<T> {
  let given: Order | undefined;
  /** By a column's own values. It stands before the server's. */
  let own: ColumnOrder | undefined;
  const now = (): ColumnOrder | undefined => {
    const column = columns.findIndex(({ sort }) => sort !== undefined && sort === given?.by);
    return own ?? (given === undefined || column === -1 ? undefined : { column, down: given.down });
  };
  const put = (column: number, down: boolean): void => {
    const sort = columns[column]?.sort;
    if (typeof sort === "string") {
      if (own !== undefined && given?.by === sort && given.down === down) {
        // The rows came in that order.
        own = undefined;
        env.changed();
      } else {
        env.ask?.({ by: sort, down });
      }
    } else if (sort !== undefined) {
      own = { column, down };
      env.changed();
    }
  };
  return {
    choices: columns.flatMap(({ head, sort }, column) =>
      sort === undefined ? [] : [{ column, head }],
    ),
    now,
    head: (column) => {
      const at = now();
      const mine = at?.column === column ? at : undefined;
      return columns[column]?.sort === undefined
        ? undefined
        : {
            now: mine === undefined ? undefined : mine.down ? "descending" : "ascending",
            press: () => {
              put(column, mine?.down === false);
            },
          };
    },
    put,
    sort: (items) => {
      const value = own === undefined ? undefined : columns[own.column]?.sort;
      return typeof value === "function"
        ? sorted(
            items,
            (item) =>
              safely(
                () => value(item),
                () => undefined,
              ),
            own?.down === true,
            env.lang(),
          )
        : items;
    },
    news: (order) => {
      if (order?.by === given?.by && order?.down === given?.down) {
        return false;
      }
      given = order;
      own = undefined;
      return true;
    },
    said: () => {
      const at = now();
      return at === undefined ? "" : env.words.sorted(columns[at.column]?.head ?? "", at.down);
    },
  };
}
