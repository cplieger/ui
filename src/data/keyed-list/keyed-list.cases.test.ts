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

const FIELDS = ["name", "from", "via", "to", "focus", "foot", "moves", "throws"];

const strings = (v: unknown): boolean => Array.isArray(v) && v.every((s) => typeof s === "string");

/** What keeps `raw` from being a case this runner checks in full. */
function problems(raw: unknown): string[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return ["not an object"];
  }
  const c = raw as Record<string, unknown>;
  const out = Object.keys(c)
    .filter((k) => !FIELDS.includes(k))
    .map((k) => `${k} is not a field`);
  const check = (k: string, ok: (v: unknown) => boolean, required = false): void => {
    if (c[k] === undefined ? required : !ok(c[k])) {
      out.push(`${k} has the wrong type`);
    }
  };
  check("name", (v) => typeof v === "string", true);
  check("from", strings, true);
  check("to", strings, true);
  check("via", strings);
  check("focus", (v) => typeof v === "string");
  check("foot", (v) => typeof v === "boolean");
  check("moves", (v) => Number.isInteger(v) && Number(v) >= 0);
  check("throws", (v) => typeof v === "string");
  // The throwing branch asserts no moves and no focus, so either would go unchecked.
  if (c["throws"] !== undefined) {
    out.push(...["moves", "focus"].filter((k) => c[k] !== undefined).map((k) => `${k} on a throw`));
  }
  return out;
}

const entries: readonly unknown[] = ((raw: unknown) => (Array.isArray(raw) ? raw : []))(
  (data as { readonly cases?: unknown }).cases,
);
/** Each entry's problems by its index, so one bad entry cannot stop the others running. */
const invalid = entries.flatMap((e, i) => problems(e).map((p) => `cases[${String(i)}]: ${p}`));
const cases = entries.filter((e) => problems(e).length === 0) as readonly Case[];

/** A frozen copy of `keys`: the list may not change what it is given, and the
 *  expectations keep the case's own arrays. */
const given = (keys: readonly string[]): readonly string[] => Object.freeze([...keys]);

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

/** Asserts `list` holds the rows of `keys` in order, then `foot` itself when given. */
const expectRows = (list: HTMLElement, keys: readonly string[], foot: Element | null): void => {
  expect(keysOf(list)).toEqual([...keys, ...(foot === null ? [] : [null])]);
  expect(foot === null || list.lastElementChild === foot).toBe(true);
};

/** Runs the passes before the last, in reactive's order: `from`, the foot, `via`. */
const build = (c: Case): { list: HTMLUListElement; keyed: KeyedList; foot: Element | null } => {
  const list = document.createElement("ul");
  list.className = "cp-list";
  document.body.append(list);
  const keyed = enhanceKeyedList(list, { keys: given(c.from), row, window: false });
  expectRows(list, c.from, null);
  let foot: Element | null = null;
  if (c.foot === true) {
    foot = document.createElement("li");
    foot.className = "cp-list-foot";
    list.append(foot);
  }
  if (c.via !== undefined) {
    keyed.update(given(c.via));
    expectRows(list, c.via, foot);
  }
  return { list, keyed, foot };
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("keyed list: the shared reorder cases", () => {
  it("has cases with unique names", () => {
    expect(cases.length).toBeGreaterThan(0);
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
  });

  it("has cases whose every field this runner reads, in its type", () => {
    expect(invalid).toEqual([]);
  });

  for (const c of cases.filter((c) => c.throws !== undefined)) {
    it(c.name, () => {
      const { list, keyed, foot } = build(c);
      const shown = c.via ?? c.from;
      const rows = [...list.children].slice(0, shown.length);
      const length = keyed.length;
      const seen = new MutationObserver(() => undefined);
      seen.observe(list, { childList: true, attributes: true, characterData: true, subtree: true });

      expect(() => {
        keyed.update(given(c.to));
      }).toThrow(new TypeError(`enhanceKeyedList: the key "${c.throws ?? ""}" is given twice`));
      expect(seen.takeRecords()).toHaveLength(0);
      seen.disconnect();

      expect(keyed.length).toBe(length);
      expectRows(list, shown, foot);
      expect(
        shown.filter((k, i) => list.children[i] !== rows[i] || keyed.rowOf(k) !== rows[i]),
      ).toEqual([]);
      expect(shown.filter((k, i) => keyed.reveal(k, { scroll: false }) !== rows[i])).toEqual([]);
    });
  }

  for (const c of cases.filter((c) => c.throws === undefined)) {
    it(c.name, () => {
      const { list, keyed, foot } = build(c);
      const before = new Map((c.via ?? c.from).map((k, i) => [k, list.children[i]]));
      const held = c.focus === undefined ? undefined : before.get(c.focus);
      const button = held?.querySelector("button") ?? null;
      expect(c.focus === undefined || button !== null, `a button in row ${c.focus ?? ""}`).toBe(
        true,
      );
      button?.focus();
      expect(document.activeElement).toBe(button ?? document.body);
      const seen = new MutationObserver(() => undefined);
      seen.observe(list, { childList: true });

      keyed.update(given(c.to));
      const removed = seen.takeRecords().flatMap((r) => [...r.removedNodes]);
      seen.disconnect();

      expectRows(list, c.to, foot);
      const kept = c.to.map((k, i) => ({ k, i })).filter(({ k }) => before.has(k));
      expect(kept.filter(({ k, i }) => list.children[i] !== before.get(k))).toEqual([]);
      const retained = new Set<Node | undefined>(kept.map(({ k }) => before.get(k)));
      expect(removed.filter((n) => retained.has(n))).toHaveLength(c.moves ?? 0);
      expect(held !== undefined && removed.includes(held)).toBe(false);
      expect(document.activeElement).toBe(button ?? document.body);
    });
  }
});
