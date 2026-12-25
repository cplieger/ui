import { describe, expect, it } from "vitest";

import { heldAt } from "./editor.js";
import type { Page } from "./run.js";
import { copyHolds, mayAll, type Copy } from "./sections.js";

describe("what a value holds at a path", () => {
  it("takes each entry of a list and of a map, and no missing one", () => {
    const sites = [{ url: "a" }, { name: "no address" }, { url: "b" }];
    expect(heldAt({ sites }, "sites[].url")).toEqual(["a", "b"]);
    expect(heldAt({ sites: sites.toSpliced(1, 1) }, "sites[].url")).toEqual(["a", "b"]);
    expect(heldAt({ of: { x: { url: "a", n: 1 }, y: { n: 2 } } }, "of{}.url")).toEqual(["a"]);
  });

  it("knows no difference between ways to write nothing", () => {
    for (const nothing of [undefined, null, "", []]) {
      expect(heldAt({ list: nothing }, "list")).toEqual([]);
    }
    expect(heldAt({ service: { port: 0, on: false } }, "service.port")).toEqual([0]);
    expect(heldAt({ service: { port: 0, on: false } }, "service.on")).toEqual([false]);
  });
});

describe("whether a copy holds settings", () => {
  const copy = (...tables: readonly (readonly [string, number])[]): Copy => ({
    name: "c",
    version: "1",
    made: "",
    files: [{ size: 1, store: { tables: tables.map(([id, records]) => ({ id, records })) } }],
  });
  it("asks the tables of the settings, never another of the same name", () => {
    const history = ["app.settings.history", 3] as const;
    expect(copyHolds(copy(history, ["app.settings.search", 1]), ["search"])).toBe(true);
    expect(
      copyHolds(copy(history, ["app.settings.search", 0], ["app.search", 9]), ["search"]),
    ).toBe(false);
    expect(copyHolds(copy(["app.search", 9]), ["search"])).toBe(false);
  });
});

it("counts a part of the settings the person does not see, before all are offered", () => {
  const CALLS = { "settings.get_a": {}, "settings.save_a": {}, "settings.save_b": {} };
  const page = (...may: readonly string[]): Page =>
    ({ app: { api: { CALLS } }, may: (c: string) => may.includes(c) }) as unknown as Page;
  expect(mayAll(page("settings.get_a", "settings.save_a"))).toBe(false);
  expect(mayAll(page("settings.save_a", "settings.save_b"))).toBe(true);
});
