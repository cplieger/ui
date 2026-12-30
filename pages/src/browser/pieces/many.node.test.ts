import { describe, expect, test, vi } from "vitest";

import type { Act } from "../../plan.ts";
import type { Here } from "../values.ts";
import { manyOf } from "./many.ts";

interface Row {
  readonly id: number;
  readonly version?: number;
  readonly offers?: readonly object[];
}
const merge: Act = {
  name: "merge",
  label: "acts.merge",
  offer: "merge",
  does: {
    call: "merge",
    args: [
      { to: ["ifMatch"], value: { from: "field", at: "/version", of: "all" } },
      { to: ["id"], value: { from: "path", name: "id" } },
      {
        to: ["body", "items"],
        value: { from: "chosen", piece: "table", each: { id: { from: "field", at: "/id" } } },
      },
    ],
  },
};
const single: Act = {
  ...merge,
  name: "one",
  when: [{ value: { from: "field", at: "/open" }, is: true }],
};

/** The act on several rows, of which each came with the version it names. */
function many(act: Act, singles: readonly Act[] = []) {
  const run = vi.fn((_act: Act, _here: Here, _options?: unknown) => Promise.resolve(true));
  const view = (version: number | undefined): Here => ({
    data: { all: { version } },
    path: { id: `of ${String(version)}` },
  });
  const [made] = manyOf(
    [act],
    {
      here: (row) => ({ ...view(9), row }),
      came: (rows) => view(Math.min(...rows.map((row) => (row as Row).version ?? 9))),
      acts: () => singles,
      title: (row) => `Row ${String((row as Row).id)}`,
    },
    {
      piece: "table",
      app: {
        words: { "acts.merge": "Merge", "errors.busy": "It is busy." },
        looks: {},
        href: () => undefined,
      },
      run,
    },
  );
  return { made: made!, run };
}
const row = (id: number, offer: object | undefined, more: Partial<Row> & object = {}): Row => ({
  id,
  ...(offer && { offers: [{ call: "merge", ...offer }] }),
  ...more,
});

describe("an act on several rows", () => {
  test("cannot be done with a row that does not offer it, or says why not now", () => {
    const { made } = many(merge);
    expect(made.closed?.(row(1, {}))).toBeUndefined();
    expect(made.closed?.(row(1, undefined))).toBe("");
    expect(made.closed?.(row(1, { blocked: "busy" }))).toBe("It is busy.");
  });

  test("cannot be done where the act of a single row it stands for cannot", () => {
    const { made } = many({ ...merge, one: "one" }, [single]);
    expect(made.closed?.(row(1, {}, { open: true } as object))).toBeUndefined();
    expect(made.closed?.(row(1, {}, { open: false } as object))).toBe("");
    expect(many({ ...merge, one: "one" }).made.closed?.(row(1, {}))).toBe("");
  });

  test("keeps a row chosen while only the version of the page is another", () => {
    const { made } = many(merge);
    expect(made.sends?.(row(1, {}, { version: 1 }))).toBe(made.sends?.(row(1, {}, { version: 2 })));
    expect(made.sends?.(row(1, {}))).not.toBe(made.sends?.(row(2, {})));
  });

  test("goes out with what stood round the oldest of its rows", async () => {
    const { made, run } = many(merge);
    await made.run([row(1, {}, { version: 2 }), row(2, {}, { version: 1 })], false);
    const [, here, options] = run.mock.calls[0]!;
    expect(here.data).toEqual({ all: { version: 1 } });
    expect(here.path).toEqual({ id: "of 1" });
    expect(here.row).toBeUndefined();
    expect(here.chosen?.["table"]).toHaveLength(2);
    expect(options).toMatchObject({ titles: ["Row 1", "Row 2"] });
  });

  test("has of their offers what all say alike", async () => {
    const { made, run } = many(merge);
    const offer = { queue: true, to: "dev", how: { methods: ["merge", "squash"] } };
    const other = { ...offer, to: "main", how: { methods: ["squash"] } };
    await made.run([row(1, offer), row(2, other)], false);
    expect(run.mock.calls[0]?.[1].offer).toEqual({
      call: "merge",
      queue: true,
      how: { methods: ["squash"] },
    });
  });
});

test("what the row offers for the single act counts for its condition too", () => {
  const { offer: _, ...bare } = merge;
  const when = [{ value: { from: "offer", at: "/fast" }, is: true }] as const;
  const { made } = many({ ...bare, one: "one", when }, [{ ...merge, name: "one" }]);
  const row = (fast: boolean): Row => ({ id: 1, offers: [{ call: "merge", fast }] });
  expect(made.closed?.(row(true))).toBeUndefined();
  expect(made.closed?.(row(false))).toBe("");
});
