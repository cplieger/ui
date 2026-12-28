import { describe, expect, it } from "vitest";

import { shownIn, type Entry, type Field } from "./fields.js";
import type { Values } from "./model.js";

const yes = (name: string, when?: Field["when"]): Field => ({
  name,
  label: name,
  kind: "yes",
  ...(when !== undefined && { when }),
});
const shown = (entries: readonly Entry[], now: Values): string[] => [...shownIn(entries, now)];

describe("the fields that are shown", () => {
  it("follow what stands in the others", () => {
    const fields = [yes("a"), yes("b", (now) => now["a"] === true)];
    expect(shown(fields, { a: true })).toEqual(["a", "b"]);
    expect(shown(fields, { a: false })).toEqual(["a"]);
  });

  it("see nothing in a field that is not shown, whatever stands in it", () => {
    const fields = [
      yes("c", (now) => now["b"] === true),
      yes("b", (now) => now["a"] === true),
      yes("a"),
    ];
    expect(shown(fields, { a: true, b: true })).toEqual(["c", "b", "a"]);
    expect(shown(fields, { a: false, b: true })).toEqual(["a"]);
  });

  it("go with their group", () => {
    const fields: Entry[] = [
      yes("a"),
      {
        group: "G",
        when: (now) => now["a"] === true,
        fields: [yes("b"), yes("c", (now) => now["b"] === true)],
      },
    ];
    expect(shown(fields, { a: true, b: true })).toEqual(["a", "b", "c"]);
    expect(shown(fields, { a: false, b: true })).toEqual(["a"]);
  });

  it("come and go along a chain, however long it is", () => {
    // Each is shown while the one before it is not.
    const fields = ["a", "b", "c", "d", "e", "f"].map((name, i, all) =>
      yes(name, (now) => (i === 0 ? false : now[all[i - 1] ?? ""] === undefined)),
    );
    const now = Object.fromEntries(fields.map(({ name }) => [name, true]));
    expect(shown(fields, now)).toEqual(["b", "d", "f"]);
  });

  it("end hidden where two of them hide each other", () => {
    const fields = [
      yes("a", (now) => now["b"] !== true),
      yes("b", (now) => now["a"] !== true),
      yes("c"),
    ];
    expect(shown(fields, { a: true, b: true })).toEqual(["c"]);
    expect(shown(fields, { a: true, b: false })).toEqual(["a", "c"]);
  });
});
