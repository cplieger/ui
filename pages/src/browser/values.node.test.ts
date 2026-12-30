import { describe, expect, test } from "vitest";

import type { From, Test } from "../plan.ts";
import { argsOf, at, holds, isMissing, valueOf } from "./values.ts";

describe("at", () => {
  const film = { item: { title: "Heat", cast: ["Al"] }, "": "empty" };

  test("follows a pointer to what stands there", () => {
    expect(at(film, "/item/title")).toBe("Heat");
    expect(at(film, "/item/cast/0")).toBe("Al");
    expect(at(film, "")).toBe(film);
  });

  test("finds nothing where nothing is, and no name every object has", () => {
    expect(at(film, "/item/year/first")).toBeUndefined();
    expect(at(film, "/constructor")).toBeUndefined();
    expect(at(null, "/item")).toBeUndefined();
  });
});

describe("valueOf", () => {
  const here = {
    row: { id: 1 },
    data: { film: { id: 2 } },
    path: { id: "3" },
    values: { offset: 4, place: { id: 5 } },
    read: { id: 6 },
    offer: { id: 7 },
    answer: { id: 8 },
    chosen: { films: [{ row: { id: 9, tag: "a" } }, { row: { id: 10 } }] },
    changed: [{ row: { id: 11 }, values: { tag: "new" } }],
  };
  const each: Readonly<Record<string, From>> = {
    film_id: { from: "field", at: "/id" },
    tag: { from: "field", at: "/tag" },
    page: { from: "path", name: "id" },
  };

  test.each<[From, unknown]>([
    [{ from: "is", value: false }, false],
    [{ from: "field", at: "/id" }, 1],
    [{ from: "field", at: "/id", of: "film" }, 2],
    [{ from: "field", at: "/id", of: "toString" }, undefined],
    [{ from: "path", name: "id" }, "3"],
    [{ from: "value", name: "offset" }, 4],
    [{ from: "value", name: "place", at: "/id" }, 5],
    [{ from: "read", at: "/id" }, 6],
    [{ from: "offer", at: "/id" }, 7],
    [{ from: "answer", at: "/id" }, 8],
    [
      { from: "chosen", piece: "films", each },
      [
        { film_id: 9, tag: "a", page: "3" },
        { film_id: 10, tag: undefined, page: "3" },
      ],
    ],
    [{ from: "chosen", piece: "others", each }, []],
    [{ from: "changed", each }, [{ film_id: 11, tag: "new", page: "3" }]],
  ])("takes %j", (from, value) => {
    expect(valueOf(from, here)).toEqual(value);
  });
});

describe("isMissing", () => {
  test.each([[undefined], [null], [""], [[]]])("%j is nothing", (value) => {
    expect(isMissing(value)).toBe(true);
  });
  test.each([[0], [false], [" "], [[""]], [{}]])("%j is something", (value) => {
    expect(isMissing(value)).toBe(false);
  });
});

describe("holds", () => {
  const here = { row: { state: "open", size: 3, tags: [], done: false } };
  const where = (name: string, rest: Omit<Test, "value">): Test => ({
    value: { from: "field", at: `/${name}` },
    ...rest,
  });

  test.each<[Test, boolean]>([
    [where("state", { is: "open" }), true],
    [where("state", { is: "shut" }), false],
    [where("done", { is: false }), true],
    [where("size", { is: "3" }), false],
    [where("state", { in: ["shut", "open"] }), true],
    [where("state", { in: ["shut"] }), false],
    [where("state", { has: true }), true],
    [where("state", { has: false }), false],
    [where("tags", { has: true }), false],
    [where("tags", { has: false }), true],
    [where("size", { over: 2 }), true],
    [where("size", { over: 3 }), false],
    [where("state", { over: 0 }), false],
  ])("%j: %j", (one, does) => {
    expect(holds([one], here)).toBe(does);
  });

  test("asks for all of them, and holds without any", () => {
    const [open, large] = [where("state", { is: "open" }), where("size", { over: 9 })];
    expect(holds([open, large], here)).toBe(false);
    expect(holds(undefined, here)).toBe(true);
  });
});

describe("argsOf", () => {
  test("puts each value in its place and leaves out what nobody has", () => {
    const row = { id: 7, tag: "x", note: null };
    const args = ["id", "tag", "note", "size"].map((name) => ({
      to: name === "id" ? ["film_id"] : ["body", name],
      value: { from: "field", at: `/${name}` } as const,
    }));
    const made = argsOf(args, { row });
    expect(made).toEqual({ film_id: 7, body: { tag: "x", note: null } });
    expect(Object.keys(made["body"] as object)).toEqual(["tag", "note"]);
  });

  test("makes no body where nothing stands in it", () => {
    const value = { from: "field", at: "/size" } as const;
    expect(Object.keys(argsOf([{ to: ["body", "size"], value }], { row: {} }))).toEqual([]);
  });

  test("takes a name that every object has as a name like any other", () => {
    const value = { from: "field", at: "/size" } as const;
    const made = argsOf([{ to: ["__proto__", "polluted"], value }], { row: { size: 1 } });
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(JSON.stringify(made)).toBe('{"__proto__":{"polluted":1}}');
  });
});
