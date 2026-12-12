/**
 * pins.ts — `mergePins()` keeps the rows a person acted on in a keyed
 * list's order after the app's keys stop holding them.
 * @module
 * @internal
 */

/**
 * The app's `keys` with each pin of `pins` they omit put back: directly
 * after the latest key in the result among those that came before it in
 * `last`, the last merged order, else at its index in `last`, clamped. The
 * omitted pins go in `last`'s order, so they keep their order among
 * themselves. A hole, an `undefined` key, is no key.
 */
export function mergePins(
  last: readonly (string | undefined)[],
  keys: readonly (string | undefined)[],
  pins: ReadonlySet<string>,
): (string | undefined)[] {
  const index = new Map<string, number>();
  keys.forEach((key, i) => {
    if (key !== undefined) {
      index.set(key, i);
    }
  });
  // Each key's place as a number: an app key's is its index, an omitted
  // pin's a little past the key it follows, so the latest of a pin's
  // predecessors is a running maximum over `last`.
  const step = 1 / (2 * (last.length + 2));
  const rank = new Map<string, number>();
  const after = new Map<string, string>();
  let latest: string | undefined;
  let lone: { readonly key: string; readonly at: number } | undefined;
  last.forEach((key, i) => {
    if (key === undefined) {
      return;
    }
    if (pins.has(key) && !index.has(key)) {
      if (latest === undefined) {
        // Only the first omitted pin can lack a predecessor: it is one to
        // every later key.
        lone = { key, at: Math.min(i, keys.length) };
        rank.set(key, lone.at - 0.5);
      } else {
        after.set(latest, key);
        rank.set(key, (rank.get(latest) ?? 0) + step);
      }
    }
    const r = rank.get(key) ?? index.get(key);
    if (r !== undefined && (latest === undefined || r > (rank.get(latest) ?? -Infinity))) {
      latest = key;
      rank.set(key, r);
    }
  });
  const out: (string | undefined)[] = [];
  const put = (key: string): void => {
    for (let k: string | undefined = key; k !== undefined; k = after.get(k)) {
      out.push(k);
    }
  };
  keys.forEach((key, i) => {
    if (lone?.at === i) {
      put(lone.key);
    }
    if (key === undefined) {
      out.push(undefined);
    } else {
      put(key);
    }
  });
  if (lone?.at === keys.length) {
    put(lone.key);
  }
  return out;
}
