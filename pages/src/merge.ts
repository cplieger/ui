/**
 * merge.ts: one person's changes on top of what somebody else saved
 * meanwhile, so that neither loses anything they did not both change.
 * @module
 */

type Row = Readonly<Record<string, unknown>>;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** What tells one entry of a list from another: its id, or a plain value. */
const keyOf = (x: unknown): string | undefined => {
  if (!isRow(x)) {
    return JSON.stringify(x);
  }
  const { id } = x;
  return typeof id === "string" && id !== "" ? `id ${id}` : undefined;
};

/** `base` is what the person began with. Where both changed the same value,
 *  `mine` stays. */
export function merge(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (same(base, mine)) {
    return theirs;
  }
  if (isRow(base) && isRow(mine) && isRow(theirs)) {
    const names = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
    return Object.fromEntries([...names].map((k) => [k, merge(base[k], mine[k], theirs[k])]));
  }
  if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs)) {
    return lists(base, mine, theirs);
  }
  return mine;
}

function lists(
  base: readonly unknown[],
  mine: readonly unknown[],
  theirs: readonly unknown[],
): readonly unknown[] {
  if ([...base, ...theirs].some((x) => keyOf(x) === undefined)) {
    return mine; // entries that cannot be told apart
  }
  const by = (all: readonly unknown[]): Map<string | undefined, unknown> =>
    new Map(all.map((x) => [keyOf(x), x]));
  const [was, my, their] = [by(base), by(mine), by(theirs)];
  const stays = theirs
    .filter((x) => my.has(keyOf(x)) || !was.has(keyOf(x))) // else I removed it
    .map((x) => {
      const k = keyOf(x);
      return my.has(k) ? merge(was.get(k), my.get(k), x) : x;
    });
  const added = mine.filter((x) => {
    const k = keyOf(x);
    // New from me, or removed by them while I changed it.
    return k === undefined || (!their.has(k) && !(was.has(k) && same(was.get(k), x)));
  });
  return [...stays, ...added];
}
