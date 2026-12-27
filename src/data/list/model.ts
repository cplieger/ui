/**
 * model.ts — what a list shows, worked out from its items without a page: the
 * order of heads and rows, and what a new set of items changes.
 * @module
 */

/** How items fall into groups. */
export interface GroupBy<T> {
  /** The name of an item's group. */
  readonly of: (item: T) => string;
  /** The groups' names in their order. One that is not named follows after
   *  them, in the order the items give. Default: the items' order alone. */
  readonly order?: readonly string[];
}

export interface HeadEntry<T> {
  readonly id: string;
  readonly head: string;
  readonly items: readonly T[];
}

export interface RowEntry<T> {
  readonly id: string;
  readonly item: T;
}

export type Entry<T> = HeadEntry<T> | RowEntry<T>;

export const isHead = <T>(entry: Entry<T>): entry is HeadEntry<T> => "head" in entry;

/** Rows and heads share one list, so their ids must not meet. */
const headId = (name: string): string => `head ${name}`;
const rowId = (key: string): string => `row ${key}`;

/**
 * The entries of `items` in the order they are shown. `twice` is a key two
 * items have: they cannot be told apart, so the list says so and shows none.
 */
export function entriesOf<T>(
  items: readonly T[],
  key: (item: T) => string,
  by?: GroupBy<T>,
): { readonly entries: readonly Entry<T>[]; readonly twice?: string } {
  const seen = new Set<string>();
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) {
      return { entries: [], twice: k };
    }
    seen.add(k);
  }
  const row = (item: T): RowEntry<T> => ({ id: rowId(key(item)), item });
  if (by === undefined) {
    return { entries: items.map(row) };
  }
  const groups = new Map<string, T[]>((by.order ?? []).map((name) => [name, []]));
  for (const item of items) {
    const name = by.of(item);
    const group = groups.get(name);
    if (group === undefined) {
      groups.set(name, [item]);
    } else {
      group.push(item);
    }
  }
  const entries: Entry<T>[] = [];
  for (const [name, group] of groups) {
    if (group.length > 0) {
      entries.push({ id: headId(name), head: name, items: group }, ...group.map(row));
    }
  }
  return { entries };
}

/** `last` as it stands, each row with what `next` says of it now. A head has
 *  the rows that stand under it, not those that still wait. */
export function freshen<T>(last: readonly Entry<T>[], next: readonly Entry<T>[]): Entry<T>[] {
  const now = new Map(next.map((e) => [e.id, e]));
  const rows = last.map((e) => (isHead(e) ? e : (now.get(e.id) ?? e)));
  return rows.map((e, i) => {
    if (!isHead(e)) {
      return e;
    }
    const end = rows.findIndex((other, at) => at > i && isHead(other));
    const under = rows.slice(i + 1, end === -1 ? undefined : end);
    return { ...e, items: under.flatMap((r) => (isHead(r) ? [] : [r.item])) };
  });
}

/** What `next` does to `last`: the rows that are new, and whether a row comes,
 *  goes or moves at all. A change of neither only rewrites rows in place. */
export function changeOf(
  last: readonly Entry<unknown>[],
  next: readonly Entry<unknown>[],
): { readonly added: readonly string[]; readonly moves: boolean } {
  const before = new Set(last.map((e) => e.id));
  return {
    added: next.filter((e) => !isHead(e) && !before.has(e.id)).map((e) => e.id),
    moves: last.length !== next.length || last.some((e, i) => e.id !== next[i]?.id),
  };
}
