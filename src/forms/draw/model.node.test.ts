import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  at,
  changes,
  fresh,
  marked,
  markOf,
  merge,
  named,
  out,
  same,
  set,
  type Shape,
  type Values,
} from "./model.js";

const FIELDS: readonly Shape[] = [
  { name: "name" },
  { name: "limits.memory" },
  { name: "tags" },
  { name: "wishes", ordered: true },
  { name: "sites", key: "id", ordered: true, rows: [{ name: "url" }, { name: "priority" }] },
  { name: "rules", rows: [{ name: "from" }, { name: "to" }] },
];
const STORED: Values = {
  id: 7,
  name: "Akira",
  limits: { memory: 8, cpus: 2 },
  tags: ["a", "b"],
  wishes: ["ja", "en"],
  sites: [
    { id: 1, url: "one", priority: 1 },
    { id: 2, url: "two", priority: 2 },
    { id: 3, url: "three", priority: 3 },
  ],
  rules: [{ from: "x", to: "y" }],
};
const stored = marked(FIELDS, STORED);
const plain = (values: Values): unknown => JSON.parse(JSON.stringify(values));
const urls = (values: Values): unknown =>
  (at(values, "sites") as readonly Values[]).map(({ url }) => url);
/** `values` with the things of `sites` in another order or number. */
const sites = (values: Values, edit: (list: Values[]) => Values[]): Values =>
  set(values, "sites", edit([...(at(values, "sites") as readonly Values[])]));

describe("a path", () => {
  it("reads and writes what stands there, and changes nothing else", () => {
    expect(at(STORED, "sites[1].url")).toBe("two");
    expect(at(STORED, "limits.memory")).toBe(8);
    expect(at(STORED, "sites[9].url")).toBeUndefined();
    expect(at(STORED, "name.length")).toBeUndefined();
    expect(at(STORED, "constructor")).toBeUndefined();
    const other = set(STORED, "sites[1].url", "zwei");
    expect(at(other, "sites[1].url")).toBe("zwei");
    expect(at(STORED, "sites[1].url")).toBe("two");
    expect(other["limits"]).toBe(STORED["limits"]);
    expect(at(other, "sites[0]")).toBe(at(STORED, "sites[0]"));
    expect(set({}, "a.b[0].c", 1)).toEqual({ a: { b: [{ c: 1 }] } });
  });
});

describe("same", () => {
  it.each<[Values["x"], Values["x"], boolean, boolean]>([
    ["", undefined, false, true],
    [null, "", false, true],
    [[], undefined, false, true],
    [0, "", false, false],
    [false, undefined, false, false],
    [["a", "b"], ["b", "a"], false, true],
    [["a", "b"], ["b", "a"], true, false],
    [["a", "a"], ["a", "b"], false, false],
    [[{ a: 1 }, { a: 2 }], [{ a: 2 }, { a: 1 }], false, false],
    [{ a: "" }, {}, false, true],
    [{ a: 1 }, { a: 2 }, false, false],
  ])("holds %j and %j apart or together (ordered %s): %s", (a, b, ordered, is) => {
    expect(same(a, b, ordered)).toBe(is);
    expect(same(b, a, ordered)).toBe(is);
  });
});

describe("changes", () => {
  it("names each changed field by its path", () => {
    const now = set(set(stored, "limits.memory", 9), "sites[1].url", "zwei");
    expect(changes(FIELDS, stored, now)).toEqual([
      { path: "limits.memory", what: "changed" },
      { path: "sites[1].url", what: "changed" },
    ]);
    expect(changes(FIELDS, stored, stored)).toEqual([]);
  });

  it("tells a thing that is new, gone or moved from one that is changed", () => {
    const added = sites(stored, (list) => [fresh({ url: "new" }), ...list]);
    expect(changes(FIELDS, stored, added)).toEqual([{ path: "sites[0]", what: "added" }]);
    const removed = sites(stored, (list) => list.slice(1));
    expect(changes(FIELDS, stored, removed)).toEqual([{ path: "sites", what: "removed" }]);
    const moved = sites(stored, ([a, b, c]) => [b, a, c] as Values[]);
    expect(changes(FIELDS, stored, moved)).toEqual([{ path: "sites", what: "moved" }]);
  });

  it("counts nothing of a field that is not shown", () => {
    const now = set(stored, "limits.memory", 9);
    expect(changes(FIELDS, stored, now, ({ name }) => name !== "limits.memory")).toEqual([]);
  });
});

describe("out", () => {
  it("holds the shown fields, each thing with its id, and nothing else", () => {
    const now = sites(set(stored, "name", "B"), ([a]) => [a as Values, fresh({ url: "new" })]);
    expect(plain(out(FIELDS, now, ({ name }) => name !== "tags" && name !== "priority"))).toEqual({
      name: "B",
      limits: { memory: 8 },
      wishes: ["ja", "en"],
      sites: [{ id: 1, url: "one" }, { url: "new" }],
      rules: [{ from: "x", to: "y" }],
    });
  });
});

describe("merge", () => {
  it("takes theirs where a person has touched nothing and keeps what they typed", () => {
    const mine = set(stored, "name", "mine");
    const theirs = marked(FIELDS, set(STORED, "limits.memory", 16));
    const { values, elsewhere } = merge(FIELDS, stored, theirs, mine);
    expect(at(values, "name")).toBe("mine");
    expect(at(values, "limits")).toEqual({ memory: 16, cpus: 2 });
    expect(elsewhere.size).toBe(0);
  });

  it("says what stands elsewhere where both changed one field, and not where both say the same", () => {
    const theirs = marked(FIELDS, set(STORED, "name", "theirs"));
    expect(merge(FIELDS, stored, theirs, set(stored, "name", "mine")).elsewhere).toEqual(
      new Map([["name", "theirs"]]),
    );
    expect(merge(FIELDS, stored, theirs, set(stored, "name", "theirs")).elsewhere.size).toBe(0);
  });

  it("follows each thing by its id through moves on both sides", () => {
    const mine = set(stored, "sites[2].url", "drei");
    const theirs = marked(
      FIELDS,
      sites(STORED, ([a, b, c]) => [c, { id: 4, url: "four" }, a, b] as Values[]),
    );
    const { values } = merge(FIELDS, stored, theirs, mine);
    expect(urls(values)).toEqual(["drei", "four", "one", "two"]);
  });

  it("keeps a person's order, with what others added after its neighbour", () => {
    const mine = sites(stored, ([a, b, c]) => [c, b, a] as Values[]);
    const theirs = marked(FIELDS, sites(STORED, ([a, b, c]) => [a, b, { id: 4, url: "four" }, c] as Values[]));
    expect(urls(merge(FIELDS, stored, theirs, mine).values)).toEqual(["three", "two", "four", "one"]);
  });

  it("keeps a thing they removed only where the person changed it, and says so", () => {
    const theirs = marked(FIELDS, sites(STORED, ([, , c]) => [c] as Values[]));
    const { values, elsewhere } = merge(FIELDS, stored, theirs, set(stored, "sites[1].url", "zwei"));
    expect(urls(values)).toEqual(["zwei", "three"]);
    expect([...elsewhere]).toEqual([["sites[0]", undefined]]);
  });

  it("leaves out what the person removed and keeps what they added", () => {
    const mine = sites(stored, ([a, , c]) => [a, fresh({ url: "new" }), c] as Values[]);
    expect(urls(merge(FIELDS, stored, stored, mine).values)).toEqual(["one", "new", "three"]);
  });

  it("takes a list without ids as one value", () => {
    const mine = set(stored, "rules", [{ from: "x", to: "z" }]);
    const theirs = marked(FIELDS, set(STORED, "rules", [{ from: "a", to: "b" }]));
    const { values, elsewhere } = merge(FIELDS, stored, theirs, mine);
    expect(at(values, "rules[0].to")).toBe("z");
    expect([...elsewhere.keys()]).toEqual(["rules"]);
  });

  it("holds what was typed again while a save was on its way", () => {
    // 10 is stored, 20 was sent, 10 is typed again: a change once 20 is stored.
    const sent = set(stored, "limits.memory", 20);
    const back = marked(FIELDS, set(STORED, "limits.memory", 20));
    expect(at(merge(FIELDS, sent, back, stored).values, "limits.memory")).toBe(8);
  });

  it("changes nothing where nobody else saved, and gives theirs where the person did nothing", () => {
    const thing = fc.record({ id: fc.integer({ min: 1, max: 6 }), url: fc.constantFrom("a", "b", "c") });
    const values = fc.record({
      name: fc.constantFrom("", "a", "b"),
      wishes: fc.uniqueArray(fc.constantFrom("ja", "en", "de")),
      sites: fc.uniqueArray(thing, { selector: ({ id }) => id }),
    });
    fc.assert(
      fc.property(values, values, (a, b) => {
        const [x, y] = [marked(FIELDS, a), marked(FIELDS, b)];
        expect(plain(merge(FIELDS, x, x, y).values)).toEqual(plain(y));
        expect(plain(merge(FIELDS, x, y, x).values)).toEqual(plain(y));
        expect(merge(FIELDS, x, x, y).elsewhere.size + merge(FIELDS, x, y, x).elsewhere.size).toBe(0);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("named", () => {
  it("gives a new thing the id the server gave it, so it is the same one afterwards", () => {
    const mine = sites(stored, (list) => [...list, fresh({ url: "four" }), fresh({ url: "five" })]);
    const back = marked(
      FIELDS,
      sites(STORED, (list) => [...list, { id: 4, url: "four" }, { id: 5, url: "five" }]),
    );
    const typedOn = set(mine, "sites[4].url", "fünf");
    const [sent, now] = [named(FIELDS, mine, back, mine), named(FIELDS, mine, back, typedOn)];
    expect(markOf(at(now, "sites[4]"))).toBe(markOf(at(back, "sites[4]")));
    const { values } = merge(FIELDS, sent, back, now);
    expect(urls(values)).toEqual(["one", "two", "three", "four", "fünf"]);
    expect(at(values, "sites[4].id")).toBe(5);
    expect(changes(FIELDS, back, values)).toEqual([{ path: "sites[4].url", what: "changed" }]);
  });
});
