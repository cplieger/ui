// The reorder cases @cplieger/reactive runs against its reconcile(), run
// against the keyed list, so the two libraries' algorithms stay alike.
import { afterEach, describe, expect, it } from "vitest";

import data from "./reconcile-cases.json" with { type: "json" };
import { enhanceKeyedList, type KeyedList } from "./keyed-list.js";

interface Case {
  readonly name: string;
  /** The rows of the first pass. */
  readonly from: readonly string[];
  /** The rows of a pass between `from` and `to`. */
  readonly via?: readonly string[];
  /** The rows of the last pass. */
  readonly to: readonly string[];
  /** The row whose button holds focus before the last pass. */
  readonly focus?: string;
  /** An element without a key follows the rows of `from`. */
  readonly foot?: boolean;
  /** How many rows of the last two passes the last pass re-inserts. */
  readonly moves?: number;
  /** The last pass throws a TypeError naming this key. */
  readonly throws?: string;
}

const cases = data.cases as readonly Case[];

const row = (key: string): HTMLElement => {
  const li = document.createElement("li");
  li.dataset["key"] = key;
  const button = document.createElement("button");
  button.textContent = key;
  li.append(button);
  return li;
};

const keysOf = (list: HTMLElement): (string | null)[] =>
  [...list.children].map((el) => (el as HTMLElement).dataset["key"] ?? null);

const build = (c: Case): { list: HTMLUListElement; keyed: KeyedList } => {
  const list = document.createElement("ul");
  list.className = "cp-list";
  document.body.append(list);
  if (c.foot === true) {
    const foot = document.createElement("li");
    foot.className = "cp-list-foot";
    list.append(foot);
  }
  const keyed = enhanceKeyedList(list, { keys: c.from, row, window: false });
  if (c.via !== undefined) {
    keyed.update(c.via);
  }
  return { list, keyed };
};

const tailOf = (c: Case): null[] => (c.foot === true ? [null] : []);

afterEach(() => {
  document.body.replaceChildren();
});

describe("keyed list: the shared reorder cases", () => {
  it("has cases with unique names", () => {
    expect(cases.length).toBeGreaterThan(0);
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
  });

  it("has cases with only the fields this runner reads", () => {
    const known = new Set(["name", "from", "via", "to", "focus", "foot", "moves", "throws"]);
    for (const c of cases) {
      expect(
        Object.keys(c).filter((k) => !known.has(k)),
        c.name,
      ).toEqual([]);
    }
  });

  for (const c of cases.filter((c) => c.throws !== undefined)) {
    it(c.name, () => {
      const { list, keyed } = build(c);
      const seen = new MutationObserver(() => undefined);
      seen.observe(list, { childList: true });
      expect(() => {
        keyed.update(c.to);
      }).toThrow(new TypeError(`enhanceKeyedList: the key "${c.throws ?? ""}" is given twice`));
      expect(seen.takeRecords()).toHaveLength(0);
      expect(keysOf(list)).toEqual([...(c.via ?? c.from), ...tailOf(c)]);
    });
  }

  for (const c of cases.filter((c) => c.throws === undefined)) {
    it(c.name, () => {
      const { list, keyed } = build(c);
      const foot = c.foot === true ? list.lastElementChild : null;
      const before = new Map(
        [...list.children].map((el) => [(el as HTMLElement).dataset["key"] ?? null, el]),
      );
      const held = c.focus === undefined ? undefined : before.get(c.focus);
      const button = held?.querySelector("button");
      button?.focus();
      const seen = new MutationObserver(() => undefined);
      seen.observe(list, { childList: true });

      keyed.update(c.to);
      const moved = new Set(seen.takeRecords().flatMap((r) => [...r.removedNodes]));
      seen.disconnect();

      expect(keysOf(list)).toEqual([...c.to, ...tailOf(c)]);
      const kept = c.to.filter((k) => before.has(k));
      expect(kept.filter((k) => list.querySelector(`[data-key="${k}"]`) !== before.get(k))).toEqual(
        [],
      );
      expect(
        kept.filter((k) => {
          const el = before.get(k);
          return el !== undefined && moved.has(el);
        }),
      ).toHaveLength(c.moves ?? 0);
      expect(held !== undefined && moved.has(held)).toBe(false);
      expect(document.activeElement).toBe(button ?? document.body);
      expect(foot === null || list.lastElementChild === foot).toBe(true);
    });
  }
});
