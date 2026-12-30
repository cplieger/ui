import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  at,
  changes,
  laid,
  marked,
  merge,
  named,
  only,
  out,
  same,
  set,
  standOf,
  taken,
  type Shape,
  type Values,
  whole,
} from "./model.js";

const FIELDS: readonly Shape[] = [
  { name: "name" },
  { name: "limits.memory" },
  { name: "tags" },
  { name: "wishes", ordered: true },
  { name: "sites", key: "id", ordered: true, rows: [{ name: "url" }, { name: "priority" }] },
  { name: "rules", rows: [{ name: "from" }, { name: "to" }] },
];
const LISTS = FIELDS.filter(({ rows }) => rows !== undefined);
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
const all = (): boolean => true;
const plain = (values: Values): unknown => JSON.parse(JSON.stringify(values));
const urls = (values: Values): unknown =>
  (at(values, "sites") as readonly Values[]).map(({ url }) => url);
/** `values` with the things of `sites` in another order or number. */
const sites = (values: Values, edit: (list: Values[]) => Values[]): Values =>
  marked(LISTS, set(values, "sites", edit([...(at(values, "sites") as readonly Values[])])));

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

describe("a file", () => {
  it("is the same only as itself, and is kept as it is", () => {
    const [one, other] = [new File(["a"], "a.srt"), new File(["a"], "a.srt")];
    expect([same(one, one), same(one, other), same([one], [other])]).toEqual([true, false, false]);
    expect(at(set({}, "file", one), "file")).toBe(one);
    expect(out([{ name: "file" }], { file: one }).values["file"]).toBe(one);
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
    const added = sites(stored, (list) => [{ url: "new" }, ...list]);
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
    const now = sites(set(stored, "name", "B"), ([a]) => [a as Values, { url: "new" }]);
    const { values } = out(
      FIELDS,
      only(FIELDS, now, ({ name }) => name !== "tags" && name !== "priority"),
    );
    expect(plain(values)).toEqual({
      name: "B",
      limits: { memory: 8 },
      wishes: ["ja", "en"],
      sites: [{ id: 1, url: "one" }, { url: "new" }],
      rules: [{ from: "x", to: "y" }],
    });
    // A new one has none, and says none.
    expect(Object.keys(at(values, "sites[1]") as Values)).toEqual(["url"]);
  });
});

describe("what is stored, with what was sent laid over it", () => {
  const LIST = [
    { name: "name" },
    { name: "sites", key: "url", rows: [{ name: "url" }, { name: "every" }] },
  ];
  it("leaves a list that is no list yet as it is, sent or not", () => {
    const old = { name: "a", sites: null };
    expect(whole(LIST, old, { name: "b" })).toEqual({ name: "b", sites: null });
    const held = only(LIST, old, () => true);
    expect(held).toEqual(old);
    expect(out(LIST, held).values).toEqual(old);
    expect(whole(LIST, old, held)).toEqual(old);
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
    const theirs = marked(
      FIELDS,
      sites(STORED, ([a, b, c]) => [a, b, { id: 4, url: "four" }, c] as Values[]),
    );
    expect(urls(merge(FIELDS, stored, theirs, mine).values)).toEqual([
      "three",
      "two",
      "four",
      "one",
    ]);
  });

  it("keeps a thing they removed only where the person changed it, and says so", () => {
    const theirs = marked(
      FIELDS,
      sites(STORED, ([, , c]) => [c] as Values[]),
    );
    const { values, elsewhere } = merge(
      FIELDS,
      stored,
      theirs,
      set(stored, "sites[1].url", "zwei"),
    );
    expect(urls(values)).toEqual(["zwei", "three"]);
    expect([...elsewhere]).toEqual([["sites[0]", undefined]]);
  });

  it("leaves out what the person removed and keeps what they added", () => {
    const mine = sites(stored, ([a, , c]) => [a, { url: "new" }, c] as Values[]);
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
    // 8 is stored, 20 was sent, 8 is typed again: a change once 20 is stored.
    const sent = only(FIELDS, set(stored, "limits.memory", 20), all);
    const back = marked(FIELDS, set(STORED, "limits.memory", 20));
    const before = laid(FIELDS, stored, sent);
    expect(at(merge(FIELDS, before, back, stored).values, "limits.memory")).toBe(8);
  });

  it("changes nothing where nobody else saved, and gives theirs where the person did nothing", () => {
    const thing = fc.record({
      id: fc.integer({ min: 1, max: 6 }),
      url: fc.constantFrom("a", "b", "c"),
    });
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
        expect(merge(FIELDS, x, x, y).elsewhere.size + merge(FIELDS, x, y, x).elsewhere.size).toBe(
          0,
        );
      }),
      { numRuns: 1000 },
    );
  });
});

describe("the answer to a save of one's own", () => {
  /** What stands in the form once `back` is the answer to `sent`. */
  const answered = (sent: Values, back: Values, now: Values, old = stored): Values =>
    merge(FIELDS, laid(FIELDS, old, sent), back, now).values;

  it("is taken where nothing was typed since, and leaves what was", () => {
    const sent = only(FIELDS, set(stored, "name", " nas "), all);
    const back = marked(FIELDS, set(STORED, "name", "nas"));
    expect(at(answered(sent, back, set(stored, "name", " nas ")), "name")).toBe("nas");
    expect(at(answered(sent, back, set(stored, "name", " nas 2")), "name")).toBe(" nas 2");
  });

  it("empties a field that was hidden and that the server has emptied", () => {
    const sent = only(FIELDS, stored, ({ name }) => name !== "tags");
    const back = marked(FIELDS, set(STORED, "tags", []));
    expect(at(answered(sent, back, stored), "tags")).toEqual([]);
  });

  it("brings what somebody else put into a field that a row hid", () => {
    const sent = only(FIELDS, stored, (_, path) => !path.endsWith("priority"));
    const back = marked(FIELDS, set(STORED, "sites[1].priority", 9), {}, stored);
    expect(at(answered(sent, back, stored), "sites[1].priority")).toBe(9);
  });

  it("keeps the fields beside one that was sent", () => {
    const fields: readonly Shape[] = [
      { name: "sites", key: "id", rows: [{ name: "limit.a" }, { name: "limit.b" }] },
    ];
    const old = marked(fields, { sites: [{ id: 1, limit: { a: 1, b: 2 } }] });
    const sent = only(fields, set(old, "sites[0].limit.a", 5), (_, path) => !path.endsWith("b"));
    expect(plain(laid(fields, old, sent))).toEqual({ sites: [{ id: 1, limit: { a: 5, b: 2 } }] });
  });
});

describe("a list both have ordered anew", () => {
  it("says so, unless both have the same order", () => {
    const order = (...ids: readonly number[]): Values =>
      sites(stored, (all) => ids.map((id) => all[id - 1] ?? {}));
    const both = (theirs: Values, mine: Values): boolean =>
      merge(FIELDS, stored, theirs, mine).elsewhere.has("sites");
    expect(both(order(2, 1, 3), order(3, 2, 1))).toBe(true);
    expect(both(order(2, 1, 3), order(2, 1, 3))).toBe(false);
    expect(both(order(2, 1, 3), stored)).toBe(false);
    expect(both(stored, order(2, 1, 3))).toBe(false);
  });
});

describe("a secret", () => {
  const SECRET: readonly Shape[] = [
    { name: "token", secret: true },
    { name: "sites", key: "id", rows: [{ name: "url" }, { name: "key", secret: true }] },
  ];
  const data: Values = {
    sites: [
      { id: 1, url: "one" },
      { id: 2, url: "two" },
    ],
  };
  const read = marked(SECRET, data, { token: "usable", "sites[1].key": "again" });

  it("stands as its state, and goes out only when it is to be another", () => {
    expect(at(read, "token")).toEqual({ state: "usable" });
    expect(at(read, "sites[0].key")).toEqual({ state: "not_set" });
    expect(at(read, "sites[1].key")).toEqual({ state: "again" });
    expect(plain(out(SECRET, read).values)).toEqual(data);
    const now = set(set(read, "token", { state: "usable", clear: true }), "sites[1].key", {
      state: "again",
      text: "new",
    });
    const sent = out(SECRET, now);
    expect(sent.clear).toEqual(["token"]);
    expect(at(sent.values, "sites[1].key")).toBe("new");
    expect(changes(SECRET, read, now).map(({ path }) => path)).toEqual(["token", "sites[1].key"]);
  });

  it("sends nothing for one that is still to be typed, and counts it", () => {
    const now = set(read, "token", { state: "usable", text: "" });
    expect(at(out(SECRET, now).values, "token")).toBeUndefined();
    expect(changes(SECRET, read, now)).toHaveLength(1);
  });

  it("moves with its thing", () => {
    const now = sites(
      set(read, "sites[1].key", { state: "again", text: "for two" }),
      ([a, b]) => [b, a] as Values[],
    );
    expect(plain(out(SECRET, now).values)).toEqual({
      sites: [
        { id: 2, url: "two", key: "for two" },
        { id: 1, url: "one" },
      ],
    });
  });

  it("is wanted no more once it was sent, and a newer one stays", () => {
    const now = set(read, "token", { state: "usable", text: "first" });
    const sent = laid(SECRET, read, only(SECRET, now, all));
    const back = marked(SECRET, data, { token: "usable" });
    expect(at(merge(SECRET, sent, back, now).values, "token")).toEqual({ state: "usable" });
    const newer = set(read, "token", { state: "usable", text: "second" });
    expect(at(merge(SECRET, sent, back, newer).values, "token")).toMatchObject({
      text: "second",
    });
  });

  it("is stored no more with a row that is gone, which is a new one then", () => {
    const mine = set(read, "sites[1].url", "zwei");
    const { values } = merge(
      SECRET,
      read,
      marked(SECRET, { sites: [{ id: 1, url: "one" }] }),
      mine,
    );
    expect(plain(at(values, "sites[1]") as Values)).toEqual({
      url: "zwei",
      key: { state: "not_set" },
    });
  });

  it("leaves a row that is gone the key a person has typed", () => {
    const fields: readonly Shape[] = [
      { name: "hosts", key: "name", rows: [{ name: "name" }, { name: "port" }] },
    ];
    const old = marked(fields, { hosts: [{ name: "nas", port: 1 }] });
    const { values } = merge(fields, old, { hosts: [] }, set(old, "hosts[0].port", 2));
    expect(plain(values)).toEqual({ hosts: [{ name: "nas", port: 2 }] });
  });

  it("says nothing of what somebody else has made of it but its state", () => {
    const back = marked(SECRET, data, { token: "not_set" });
    const now = set(read, "token", { state: "usable", text: "mine" });
    const { values, elsewhere } = merge(SECRET, read, back, now);
    expect(at(values, "token")).toMatchObject({ state: "not_set", text: "mine" });
    expect(elsewhere.size).toBe(0);
  });
});

describe("the mark of a row", () => {
  const list = (values: Values): readonly Values[] => at(values, "sites") as readonly Values[];
  const stands = (values: Values): string[] =>
    list(values).map((_, i) => standOf(values, `sites[${String(i)}].url`));

  it("is kept by the row with its id, wherever it stands and whatever it was before", () => {
    const now = sites(stored, (all) => [...all, { url: "new" }]);
    const [one, two, three, added] = stands(now);
    const back = named(FIELDS, now, {
      sites: [...(STORED["sites"] as readonly Values[]), { id: 9, url: "new" }],
    });
    expect(list(back)[3]).toMatchObject({ id: 9, url: "new" });
    const read = marked(
      FIELDS,
      { sites: [{ id: 9 }, { id: 3 }, { id: 8 }, { id: 1 }, { id: 2 }] },
      {},
      back,
    );
    const now2 = stands(read);
    expect([now2[0], now2[1], now2[3], now2[4]]).toEqual([added, three, one, two]);
    expect(new Set(now2).size).toBe(5);
  });

  it("gives a new row the id of the one that holds the same, else of the one at its place", () => {
    const old = STORED["sites"] as readonly Values[];
    const now = sites(stored, (all) => [...all, { url: "x" }, { url: "y" }, { url: "z" }]);
    const ids = (back: readonly Values[], fields = FIELDS): unknown =>
      list(named(fields, now, { sites: back })).map(({ id }) => id);
    const [x, y, z] = [
      { id: 7, url: "x" },
      { id: 8, url: "y" },
      { id: 9, url: "z" },
    ];
    expect(ids([z, ...old, y, x])).toEqual([1, 2, 3, 7, 8, 9]);
    // One the server has written otherwise is the one that is left.
    expect(ids([...old, { id: 8, url: "Y" }, z, x])).toEqual([1, 2, 3, 7, 8, 9]);
    const two = [...old, { id: 7, url: "X" }, { id: 8, url: "Y" }, z];
    expect(ids(two)).toEqual([1, 2, 3, 7, 8, 9]);
    const loose = FIELDS.map(({ ordered: _, ...field }) => field);
    // What stands beside the address tells which is which, where it is not the same.
    const priced = sites(stored, (all) => [
      ...all,
      { url: " x", priority: 7 },
      { url: " y", priority: 8 },
    ]);
    const trimmed = [...old, { id: 5, url: "y", priority: 8 }, { id: 6, url: "x", priority: 7 }];
    const found = named(loose, priced, { sites: trimmed });
    expect(list(found).map(({ id }) => id)).toEqual([1, 2, 3, 6, 5]);
    expect(ids(two, loose)).toEqual([1, 2, 3, undefined, undefined, 9]);
    expect(ids([...old, x])).toEqual([1, 2, 3, 7, undefined, undefined]);
    // One of two that nobody knows is no better than a guess.
    const one = sites(stored, (all) => [...all, { url: "x" }]);
    const both = { sites: [...old, { id: 7, url: "X" }, { id: 8, url: "W" }] };
    expect(list(named(FIELDS, one, both)).map(({ id }) => id)).toEqual([1, 2, 3, undefined]);
  });

  it("finds a new row beside its secret, and the new rows in it", () => {
    const fields: readonly Shape[] = [
      {
        name: "sites",
        key: "id",
        rows: [
          { name: "url" },
          { name: "key", secret: true },
          { name: "wishes", key: "id", rows: [{ name: "language" }] },
        ],
      },
    ];
    const secret = { state: "not_set", text: "k" } as const;
    const sent: Values = {
      sites: [
        { url: "a", key: secret, wishes: [{ language: "de" }] },
        { url: "b", key: secret, wishes: [] },
      ],
    };
    const back = named(fields, sent, {
      sites: [
        { id: 1, url: "b", wishes: [] },
        { id: 2, url: "a", wishes: [{ id: 5, language: "de" }] },
      ],
    });
    expect(back).toMatchObject({
      sites: [{ id: 2, url: "a", key: secret, wishes: [{ id: 5, language: "de" }] }, { id: 1 }],
    });
  });

  it("stays with a row that has no id yet when the same is read again", () => {
    const now = marked(FIELDS, { sites: [{ url: "a" }, { id: 1 }, { url: "b" }] });
    const again = marked(FIELDS, { sites: [{ id: 1 }, { url: "a" }, { url: "b" }] }, {}, now);
    const [a, one, b] = stands(now);
    expect(stands(again)).toEqual([one, a, b]);
  });

  it("hangs on the place in a list without ids", () => {
    const at0 = (values: Values): string => standOf(values, "rules[0].from");
    expect(at0(marked(FIELDS, STORED, {}, stored))).toBe(at0(stored));
    expect(at0(marked(FIELDS, STORED))).not.toBe(at0(stored));
  });

  it("cannot tell two rows apart that have one id, and says so", () => {
    expect(() => marked(FIELDS, { sites: [{ id: 1 }, { id: 1 }] })).toThrow(TypeError);
  });
});

describe("what was sent, once the server has taken it", () => {
  it("holds each secret as it is then, in rows too, and all else as it was", () => {
    const fields: readonly Shape[] = [
      { name: "a", secret: true },
      { name: "b", secret: true },
      { name: "c", secret: true },
      { name: "sites", key: "id", rows: [{ name: "url" }, { name: "key", secret: true }] },
    ];
    const kept: Values = {
      a: { state: "usable", clear: true },
      b: { state: "again" },
      sites: [
        { id: 1, url: "one", key: { state: "not_set", text: "k" } },
        { id: 2, url: "two", key: { state: "usable", text: "" } },
      ],
    };
    expect(taken(fields, kept)).toEqual({
      a: { state: "not_set" },
      b: { state: "again" },
      sites: [
        { id: 1, url: "one", key: { state: "usable" } },
        { id: 2, url: "two", key: { state: "usable" } },
      ],
    });
  });
});
