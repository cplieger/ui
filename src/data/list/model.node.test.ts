import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { changeOf, entriesOf, freshen, isHead, sorted, treeOf } from "./model.js";

interface Film {
  readonly id: string;
  readonly state: string;
}
const film = (id: string, state = "ok"): Film => ({ id, state });
const ids = (e: ReturnType<typeof entriesOf<Film>>): string[] =>
  e.entries.map((x) => (isHead(x) ? `# ${x.head} ${String(x.items.length)}` : x.item.id));
const key = (f: Film): string => f.id;
const by = { of: (f: Film): string => f.state, order: ["broken", "ok"] };

describe("entriesOf", () => {
  it("keeps the order the items come in", () => {
    expect(ids(entriesOf([film("b"), film("a")], key))).toEqual(["b", "a"]);
  });

  it("puts groups in their order, with how many each has, and leaves out empty ones", () => {
    const films = [film("a"), film("b", "broken"), film("c")];
    expect(ids(entriesOf(films, key, by))).toEqual(["# broken 1", "b", "# ok 2", "a", "c"]);
    expect(ids(entriesOf([film("a")], key, by))).toEqual(["# ok 1", "a"]);
  });

  it("puts a group nobody named after the named ones, and loses none of its rows", () => {
    expect(ids(entriesOf([film("x", "new"), film("a")], key, by))).toEqual([
      "# ok 1",
      "a",
      "# new 1",
      "x",
    ]);
  });

  it("names a key two items have and shows none of them", () => {
    expect(entriesOf([film("a"), film("b"), film("a", "broken")], key, by)).toEqual({
      entries: [],
      twice: "a",
    });
  });

  it("never mixes up a row and a head of the same name", () => {
    const { entries } = entriesOf([film("ok")], key, by);
    expect(new Set(entries.map((e) => e.id)).size).toBe(2);
  });

  it("shows every item once, whatever the groups", () => {
    const films = fc.uniqueArray(fc.record({ id: fc.string(), state: fc.string() }), {
      selector: (f) => f.id,
    });
    fc.assert(
      fc.property(films, fc.uniqueArray(fc.string()), (list, order) => {
        const { entries } = entriesOf(list, key, { of: by.of, order });
        const rows = entries.flatMap((e) => (isHead(e) ? [] : [e.item.id]));
        expect(rows.toSorted()).toEqual(list.map(key).toSorted());
        expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
      }),
    );
  });
});

describe("changeOf", () => {
  const of = (...films: Film[]): ReturnType<typeof entriesOf<Film>>["entries"] =>
    entriesOf(films, key, by).entries;

  it("says nothing moves when only fields change", () => {
    const next = entriesOf([{ ...film("a"), title: "new" } as Film], key, by).entries;
    expect(changeOf(of(film("a")), next)).toEqual({ added: [], moves: false });
  });

  it("names new rows and no heads", () => {
    const change = changeOf(of(film("a")), of(film("a"), film("b", "broken")));
    expect(change.added).toHaveLength(1);
    expect(change.moves).toBe(true);
  });

  it("sees a row that goes, and one that changes its group", () => {
    expect(changeOf(of(film("a"), film("b")), of(film("a")))).toEqual({ added: [], moves: true });
    expect(changeOf(of(film("a"), film("b")), of(film("a"), film("b", "broken")))).toEqual({
      added: [],
      moves: true,
    });
  });
});

describe("freshen", () => {
  it("rewrites the rows that stand, and a head has those under it", () => {
    const group = { of: (f: Film): string => f.id.slice(0, 1) };
    const last = entriesOf([film("a1"), film("b1"), film("b2")], key, group).entries;
    const next = entriesOf([film("a1", "new"), film("a2"), film("b2", "new")], key, group).entries;
    const now = freshen(last, next);
    expect(now.map((e) => (isHead(e) ? e.items.map(key) : [e.item.id, e.item.state]))).toEqual([
      ["a1"],
      ["a1", "new"],
      ["b1", "b2"],
      ["b1", "ok"],
      ["b2", "new"],
    ]);
  });
});

describe("sorted", () => {
  const by = (values: (string | number | null | undefined)[], down = false): unknown[] =>
    sorted(
      values.map((v) => ({ v })),
      ({ v }) => v,
      down,
      "sv",
    ).map(({ v }) => v);

  it("puts numbers before words, words in the language's order, and nothing at the end", () => {
    expect(by(["b", null, 10, "ö", 9, "z", "a10", "a9", ""])).toEqual([
      9,
      10,
      "a9",
      "a10",
      "b",
      "z",
      "ö",
      null,
      "",
    ]);
    expect(by([1, undefined, 2], true)).toEqual([2, 1, undefined]);
  });

  it("keeps the order of equals both ways", () => {
    const items = [
      ["x", 1],
      ["y", 1],
      ["z", 0],
    ] as const;
    expect(sorted(items, ([, n]) => n, false).map(([k]) => k)).toEqual(["z", "x", "y"]);
    expect(sorted(items, ([, n]) => n, true).map(([k]) => k)).toEqual(["x", "y", "z"]);
  });
});

describe("treeOf", () => {
  const tree = (links: Readonly<Record<string, string | undefined>>, ...open: string[]): string[] =>
    treeOf(
      Object.keys(links),
      (k) => k,
      (k) => links[k],
      new Set(open),
    ).map(
      ({ item, branch }) => `${item}${String(branch?.level)}${branch?.has === true ? "+" : ""}`,
    );

  it("loses no row: one without its parent and a ring stand at the top", () => {
    expect(tree({ a: "gone", b: "c", c: "b", d: "d" }, "b", "c", "d")).toEqual([
      "a1",
      "b1+",
      "c2+",
      "d1+",
    ]);
  });

  it("does not show those of a ring twice, nor what is under a closed one", () => {
    expect(tree({ b: "c", c: "b", e: "c" })).toEqual(["b1+"]);
    expect(tree({ a: undefined, b: "a", c: "b" }, "b")).toEqual(["a1+"]);
  });

  it("holds every item once when all are open, whatever the parents say", () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.nat(9), { nil: undefined }), { maxLength: 10 }),
        (parents) => {
          const links = Object.fromEntries(
            parents.map((up, i) => [
              `k${String(i)}`,
              up === undefined ? undefined : `k${String(up)}`,
            ]),
          );
          const rows = tree(links, ...Object.keys(links)).map((row) => row.slice(0, 2));
          expect(rows.toSorted()).toEqual(Object.keys(links).toSorted());
        },
      ),
    );
  });
});
