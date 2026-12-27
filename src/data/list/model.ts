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
  /** Where it stands in a tree: how deep, from 1, and whether rows are under
   *  it and shown. */
  readonly branch?: { readonly level: number; readonly has: boolean; readonly open: boolean };
}

export type Entry<T> = HeadEntry<T> | RowEntry<T>;

export const isHead = <T>(entry: Entry<T>): entry is HeadEntry<T> => "head" in entry;

/** Rows and heads share one list, so their ids must not meet. */
const headId = (name: string): string => `head ${name}`;
export const rowId = (key: string): string => `row ${key}`;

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

/**
 * `items` as a tree: each under the one `parent` names, in the order they
 * come, and what is under a row only while its key is in `open`. One whose
 * parent is not among them stands at the top, and so does a ring of parents.
 */
export function treeOf<T>(
  items: readonly T[],
  key: (item: T) => string,
  parent: (item: T) => string | undefined,
  open: ReadonlySet<string>,
): readonly RowEntry<T>[] {
  const keys = new Set(items.map(key));
  const under = new Map<string, T[]>();
  const top: T[] = [];
  for (const item of items) {
    const up = parent(item);
    if (up === undefined || !keys.has(up)) {
      top.push(item);
    } else {
      const kids = under.get(up);
      if (kids === undefined) {
        under.set(up, [item]);
      } else {
        kids.push(item);
      }
    }
  }
  const rows: RowEntry<T>[] = [];
  const seen = new Set<string>();
  const put = (item: T, level: number, shown: boolean): void => {
    const k = key(item);
    if (seen.has(k)) {
      return;
    }
    seen.add(k);
    const kids = under.get(k) ?? [];
    const branch = { level, has: kids.length > 0, open: open.has(k) };
    if (shown) {
      rows.push({ id: rowId(k), item, branch });
    }
    for (const kid of kids) {
      put(kid, level + 1, shown && branch.open);
    }
  };
  // Those of a ring are reached from no top.
  for (const item of [...top, ...items]) {
    put(item, 1, true);
  }
  return rows;
}

/** A value to sort by. Nothing stands at the end, in either order. */
export type SortValue = string | number | null | undefined;

/** `items` by what `value` gives for each, numbers before words, words as
 *  `lang` orders them. Items with the same value keep their order. */
export function sorted<T>(
  items: readonly T[],
  value: (item: T) => SortValue,
  down: boolean,
  lang?: string,
): readonly T[] {
  const { compare } = new Intl.Collator(lang, { numeric: true });
  const sign = down ? -1 : 1;
  const rank = (v: SortValue): number => (typeof v === "number" ? 0 : 1);
  const none = (v: SortValue): boolean => v === undefined || v === null || v === "";
  const by = (a: SortValue, b: SortValue): number => {
    if (none(a) || none(b)) {
      return Number(none(a)) - Number(none(b));
    }
    const apart =
      typeof a === "number" && typeof b === "number"
        ? a - b
        : rank(a) - rank(b) || compare(String(a), String(b));
    return sign * apart;
  };
  const values = new Map(items.map((item) => [item, value(item)]));
  return items.toSorted((a, b) => by(values.get(a), values.get(b)));
}

/** `last` as it stands, each row with what `next` says of it now. A head has
 *  the rows that stand under it, not those that still wait. */
export function freshen<T>(last: readonly Entry<T>[], next: readonly Entry<T>[]): Entry<T>[] {
  const now = new Map(next.map((e) => [e.id, e]));
  const rows: Entry<T>[] = [];
  let under: T[] = [];
  for (const e of last.toReversed()) {
    if (isHead(e)) {
      rows.push({ ...e, items: under.toReversed() });
      under = [];
    } else {
      const row = now.get(e.id) ?? e;
      rows.push(row);
      if (!isHead(row)) {
        under.push(row.item);
      }
    }
  }
  return rows.toReversed();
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
