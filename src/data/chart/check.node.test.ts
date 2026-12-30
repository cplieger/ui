import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { MAX_CALENDAR_DAYS, MAX_ROWS } from "../frame/limits.js";

import { check, sharedRefs } from "./check.js";
import { chartModel } from "./model.js";
import { noteJoin } from "./notes.js";
import type { ChartSpec } from "./spec.js";
import { generatedSummary, noteSentences, ruleSentences } from "./summary.js";
import { tableModel } from "./table.js";
import {
  binsFrame,
  calendar,
  categories,
  events,
  grid,
  points,
  seriesFrame,
  tree,
  unitBins,
} from "./test-helpers/frames.js";
import { chartWords } from "./words.js";

const spec = (v: unknown) => v as ChartSpec;
const build = (v: unknown) => chartModel(spec(v), "en", "UTC");
const en = chartWords();

const HOUR = 3_600_000;
const line = (more: object = {}) => ({
  data: seriesFrame([0, HOUR, 2 * HOUR], [[1, 2, 3]], { unit: "seconds" }),
  mark: { mark: "line" },
  x: { type: "time" },
  ...more,
});

describe("the door's shape", () => {
  it("refuses the old marks list and a spec with neither data nor facets", () => {
    expect(() => check({ marks: [{ mark: "line", x: [0], series: [] }] })).toThrow(
      /mark must be an object/,
    );
    expect(() => check({ mark: { mark: "line" } })).toThrow(
      new TypeError("renderChart: data must be given, or facets whose panels each hold their data"),
    );
  });

  it("takes steps from a line alone", () => {
    const data = seriesFrame([0, 1], [[1, 2]]);
    expect(() => check({ data, mark: { mark: "line", curve: "step" } })).not.toThrow();
    expect(() => check({ data, mark: { mark: "area", curve: "step" } })).toThrow(
      /mark\.curve has no place on an area/,
    );
  });

  it("refuses data beside facets", () => {
    const data = seriesFrame([0], [[1]]);
    expect(() =>
      check({
        data,
        mark: { mark: "line" },
        facets: { by: "category", panels: [{ key: "a", data }] },
      }),
    ).toThrow(/data has no place beside facets/);
  });

  it("refuses a mark on a frame type it does not take, naming data.type", () => {
    expect(() => check({ data: seriesFrame([0], [[1]]), mark: { mark: "bar" } })).toThrow(
      /data\.type must be "categories", not "series"/,
    );
    expect(() => check({ data: categories(["a"], [[1]]), mark: { mark: "cell" } })).toThrow(
      /data\.type must be "grid" or "calendar"/,
    );
    expect(() => check({ data: seriesFrame([0], [[1]]), mark: { mark: "flow" } })).toThrow(
      /mark\.mark must be/,
    );
  });

  it("refuses an x.type that contradicts the frame", () => {
    const time = binsFrame([0], [HOUR], [[1]]);
    expect(() => check({ data: time, mark: { mark: "rect" }, x: { type: "linear" } })).toThrow(
      /x\.type must be "time", since data\.axis is "time"/,
    );
    expect(() =>
      check({ data: unitBins([[1]]), mark: { mark: "rect" }, x: { type: "time" } }),
    ).toThrow(/x\.type must be "linear" or "log"/);
    expect(() =>
      check({ data: events({ a: [0] }), mark: { mark: "dot" }, x: { type: "linear" } }),
    ).toThrow(/x\.type must be "time" under a dot mark/);
  });

  it("sets x's type from a bins frame's axis and a dot's instants", () => {
    expect(check({ data: binsFrame([0], [HOUR], [[1]]), mark: { mark: "rect" } }).x?.type).toBe(
      "time",
    );
    expect(check({ data: unitBins([[1]]), mark: { mark: "rect" } }).x?.type).toBeUndefined();
    expect(check({ data: events({ a: [0] }), mark: { mark: "dot" } }).x?.type).toBe("time");
  });
});

describe("keys", () => {
  it("names and slots the frame's keys, the key itself by default", () => {
    const plot = check({
      data: seriesFrame(
        [0, 1],
        [
          [1, 2],
          [3, 4],
        ],
      ),
      mark: { mark: "line", keys: [{ key: "b", name: "Bee", slot: 4 }, { key: "gone" }] },
    });
    const [first] = plot.marks;
    expect(first?.mark === "line" ? first.series : undefined).toEqual([
      { name: "a", slot: 2, y: [1, 2] },
      { name: "Bee", slot: 4, y: [3, 4] },
    ]);
  });

  it("refuses two entries of one key and a field the mark's entries do not take", () => {
    const data = seriesFrame([0], [[1]]);
    expect(() =>
      check({ data, mark: { mark: "line", keys: [{ key: "a" }, { key: "a" }] } }),
    ).toThrow(RangeError);
    expect(() =>
      check({ data: events({ a: [0] }), mark: { mark: "dot", keys: [{ key: "a", slot: 2 }] } }),
    ).toThrow(/mark\.keys\[0\]\.slot has no place on a dot mark/);
    expect(() => check({ data, mark: { mark: "line", keys: [{ key: "a", below: 2 }] } })).toThrow(
      /mark\.keys\[0\]\.below has no place outside a bar mark/,
    );
    expect(() =>
      check({
        data: categories(["x"], [[1], [2]]),
        mark: { mark: "bar", keys: [{ key: "a", below: 2 }] },
      }),
    ).toThrow(/below has no place beside other series/);
  });

  it("draws a series past the nine slots in the overflow slot", () => {
    const ten = Array.from({ length: 10 }, () => [1]);
    const plot = check({ data: seriesFrame([0], ten), mark: { mark: "line" } });
    const [input] = plot.marks;
    expect(input?.mark === "line" ? input.series.map((s) => s.slot).at(-1) : undefined).toBe(
      "overflow",
    );
  });
});

describe("units and domains", () => {
  it("defaults the axis the frame's unit is on to its format", () => {
    expect(check(line()).y?.format).toBe("duration");
    expect(check(line({ y: { format: "number" } })).y?.format).toBe("number");
    const ratio = categories(["a"], [[0.5]], { unit: "ratio" });
    expect(check({ data: ratio, mark: { mark: "bar" } }).x?.format).toBe("percent");
    const two = categories(["a", "b"], [[0.5, 0.6]], { unit: "ratio" });
    expect(check({ data: two, mark: { mark: "slope" } }).y?.format).toBe("percent");
    const waits = unitBins([[1]], { unit: "seconds" });
    expect(check({ data: waits, mark: { mark: "rect" } }).x?.format).toBe("duration");
    const cells = grid({ names: ["a"] }, { names: ["b"] }, [[1]], { unit: "seconds" });
    expect(check({ data: cells, mark: { mark: "cell" } }).colour?.format).toBe("duration");
    const p = points([{ key: "a", names: ["n"], x: [1], y: [2] }], {
      units: { x: "seconds", y: "count" },
    });
    const scatter = check({
      data: p,
      mark: { mark: "scatter" },
      x: { label: "X" },
      y: { label: "Y" },
    });
    expect([scatter.x?.format, scatter.y?.format]).toEqual(["duration", undefined]);
    const parts = tree({ parts: [{ key: "a", value: 1 }] }, { unit: "ratio" });
    const [whole] = check({ data: parts, mark: { mark: "tree" } }).marks;
    expect(whole?.mark === "tree" ? whole.format : undefined).toBe("percent");
  });

  it("keeps a share's own y, which writes shares", () => {
    const data = seriesFrame(
      [0, 1],
      [
        [1, 2],
        [3, 4],
      ],
      { unit: "seconds" },
    );
    expect(check({ data, mark: { mark: "area", arrange: "share" } }).y?.format).toBeUndefined();
  });

  it("takes the frame's domain, unless x passes its own", () => {
    const data = seriesFrame([1, 2], [[1, 2]], { domain: [0, 10] });
    expect(check({ data, mark: { mark: "line" } }).x?.domain).toEqual([0, 10]);
    expect(check({ data, mark: { mark: "line" }, x: { domain: [1, 5] } }).x?.domain).toEqual([
      1, 5,
    ]);
  });
});

describe("refs and notes", () => {
  it("draws a ref on the axis the unit is on, or the one its encoding names", () => {
    const data = seriesFrame([0, 1], [[1, 2]], { refs: [{ key: "p95", value: 1.5 }] });
    expect(check({ data, mark: { mark: "line" } }).marks[1]).toEqual({
      mark: "rule",
      y: 1.5,
      label: "p95",
    });
    expect(
      check({ data, mark: { mark: "line" }, refs: [{ key: "p95", label: "Slow", axis: "x" }] })
        .marks[1],
    ).toEqual({ mark: "rule", x: 1.5, label: "Slow" });
    const waits = unitBins([[1, 2]], { refs: [{ key: "median", value: 1 }] });
    expect(check({ data: waits, mark: { mark: "rect" } }).marks[1]).toEqual({
      mark: "rule",
      x: 1,
      label: "median",
    });
  });

  it("refuses a ref axis the mark has no continuous scale for", () => {
    const data = categories(["a"], [[1]], { refs: [{ key: "m", value: 1 }] });
    expect(() => check({ data, mark: { mark: "bar" }, refs: [{ key: "m", axis: "y" }] })).toThrow(
      /refs\[0\]\.axis "y" has no place beside a bar mark/,
    );
  });

  const refs = [
    { key: "budget", value: 0.5 },
    { key: "cap", value: 100 },
  ];
  const two = [
    [1, 2],
    [3, 4],
  ];
  it.each([
    ["an area", seriesFrame([0, 1], two, { refs }), "area"],
    ["a rect over time", binsFrame([0, 1], [1, 2], two, { refs }), "rect"],
    ["a bar", categories(["a", "b"], two, { refs }), "bar"],
  ])("gives a ref beside %s share in the frame's number, off the share axis", (_, data, mark) => {
    const model = build({ data, mark: { mark, arrange: "share" } });
    expect(model.marks.map((m) => m.kind)).not.toContain("rule");
    expect(model.unplaced.rules).toEqual([
      { label: "budget", value: 0.5 },
      { label: "cap", value: 100 },
    ]);
    expect(ruleSentences(model, en)).toEqual(["budget 0.5.", "cap 100."]);
  });

  const waits = [
    [1800, 3600, 900],
    [1800, 1800, 2700],
  ];
  const p95 = { refs: [{ key: "p95", value: 3600 }], unit: "seconds" };
  const totals = (model: ReturnType<typeof build>) =>
    tableModel(model, en).rows.map((r) => r.cells.at(-1)?.parts);
  it.each([
    ["an area", seriesFrame([0, 1, 2], waits, p95), "area"],
    ["a rect over time", binsFrame([0, 1, 2], [1, 2, 3], waits, p95), "rect"],
    ["a bar", categories(["a", "b", "c"], waits, p95), "bar"],
  ])("writes a ref and the totals beside %s share in the frame's unit", (_, data, mark) => {
    const model = build({ data, mark: { mark, arrange: "share" } });
    expect(ruleSentences(model, en)).toEqual(["p95 1\u00A0hr."]);
    expect(totals(model)).toEqual([["1\u00A0hr"], ["1\u00A0hr, 30\u00A0min"], ["1\u00A0hr"]]);
  });

  it("writes an area share's totals in the summary in the frame's unit", () => {
    const model = build({
      data: seriesFrame([0, 1, 2], waits, p95),
      mark: { mark: "area", arrange: "share" },
    });
    expect(generatedSummary(model, en)).toContain(
      "Total: last 1\u00A0hr, low 1\u00A0hr, high 1\u00A0hr, 30\u00A0min.",
    );
  });

  it("writes a ref beside a share of ratios as a percent, a frame value", () => {
    const ratios = [
      [0.2, 0.4, 0.1],
      [0.3, 0.3, 0.6],
    ];
    const data = seriesFrame([0, 1, 2], ratios, {
      refs: [{ key: "p95", value: 0.5 }],
      unit: "ratio",
    });
    const model = build({ data, mark: { mark: "area", arrange: "share" } });
    expect(ruleSentences(model, en)).toEqual(["p95 50%."]);
    expect(totals(model)).toEqual([["50%"], ["70%"], ["70%"]]);
  });

  it("writes a histogram share's totals as counts, whatever the unit of its bins", () => {
    const model = build({
      data: unitBins(waits, { unit: "seconds" }),
      mark: { mark: "rect", arrange: "share" },
    });
    expect(totals(model)).toEqual([["3,600"], ["5,400"], ["3,600"]]);
  });

  it("draws a ref on a histogram share's x, which carries the frame's unit", () => {
    const waits = unitBins(two, { refs });
    expect(check({ data: waits, mark: { mark: "rect", arrange: "share" } }).marks[1]).toEqual({
      mark: "rule",
      x: 0.5,
      label: "budget",
    });
  });

  it("refuses a ref on a share axis, which holds shares", () => {
    const data = seriesFrame(
      [0, 1],
      [
        [1, 2],
        [3, 4],
      ],
      { refs: [{ key: "m", value: 1 }] },
    );
    expect(() =>
      check({ data, mark: { mark: "area", arrange: "share" }, refs: [{ key: "m", axis: "y" }] }),
    ).toThrow(
      new TypeError(
        'renderChart: refs[0].axis "y" has no place under arrange "share", whose y holds shares, not the frame\'s values',
      ),
    );
  });

  it("gives the refs and notes a chart cannot place in the summary instead", () => {
    const data = categories(["a", "b"], [[1, 2]], {
      refs: [{ key: "target", value: 2 }],
      notes: [{ key: "cut", at: 1 }],
    });
    const model = build({ data, mark: { mark: "pie" }, notes: [{ key: "cut", text: "Cut" }] });
    expect(model.unplaced).toEqual({
      rules: [{ label: "target", value: 2 }],
      notes: [{ text: "Cut", at: 1 }],
    });
    expect(model.marks.map((m) => m.kind)).toEqual(["pie"]);
    expect(ruleSentences(model, en).join(" ")).toContain("target");
    expect(noteSentences(model, en).join(" ")).toContain("Cut");
  });

  it("sets a note at its x on the top edge, joining the stop there", () => {
    const data = seriesFrame([0, 1, 2], [[1, 2, 3]], { notes: [{ key: "deploy", at: 1 }] });
    const model = build({
      data,
      mark: { mark: "line" },
      notes: [{ key: "deploy", side: "below" }],
    });
    const note = model.marks[1];
    expect(note).toEqual({ kind: "text", x: 1, text: "deploy", side: "below" });
    expect(note?.kind === "text" ? noteJoin(model, note) : undefined).toEqual({
      kind: "stop",
      i: 1,
    });
  });

  it("refuses a note at or below 0 on a log x", () => {
    const data = unitBins([[1]], { notes: [{ key: "n", at: 0 }] });
    expect(() =>
      check({ data: { ...data, x1: [1], x2: [2] }, mark: { mark: "rect" }, x: { type: "log" } }),
    ).toThrow(/data\.notes\[0\]\.at must be above 0 on a log x/);
  });

  it("holds every instant of a time x within Date, by its field", () => {
    const data = seriesFrame([0, 1], [[1, 2]], { notes: [{ key: "n", at: 9e15 }] });
    expect(() => check({ data, mark: { mark: "line" }, x: { type: "time" } })).toThrow(
      /data\.notes\[0\]\.at/,
    );
  });
});

describe("limits at the door", () => {
  it("refuses a band of more than MAX_ROWS names, naming data.names", () => {
    const names = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `n${String(i)}`);
    const data = categories(names, [names.map(() => 1)]);
    expect(() => check({ data, mark: { mark: "bar" } })).toThrow(RangeError);
    expect(() => check({ data, mark: { mark: "bar" } })).toThrow(/data\.names/);
  });

  it("refuses a calendar of more than MAX_CALENDAR_DAYS days, naming data.values", () => {
    const data = calendar(
      0,
      Array.from({ length: MAX_CALENDAR_DAYS + 1 }, () => 1),
    );
    expect(() => check({ data, mark: { mark: "cell" } })).toThrow(RangeError);
    expect(() => check({ data, mark: { mark: "cell" } })).toThrow(/data\.values/);
  });
});

describe("a calendar's zone", () => {
  it("lays out its days in its frame's zone, whatever the chart's", () => {
    // Midnight of 2026-03-01 in Paris is 23:00 UTC the day before.
    const start = Date.UTC(2026, 1, 28, 23);
    const data = calendar(start, [1, 2], { zone: "Europe/Paris" });
    const model = chartModel(spec({ data, mark: { mark: "cell" } }), "en", "UTC");
    expect(model.timeZone).toBe("Europe/Paris");
    expect(model.xText(start)).toContain("March 1");
  });
});

describe("facets", () => {
  // A panel whose one series has the panel's key.
  const panel = (key: string, values: number[]) => ({
    key,
    data: {
      ...seriesFrame([0, 1], [values], { refs: [{ key: "goal", value: 2 }] }),
      series: [{ key, values }],
    },
  });

  it("names each panel by its key's words, by default", () => {
    const model = build({
      mark: { mark: "line", keys: [{ key: "p", name: "Alpha" }] },
      facets: {
        by: "series",
        panels: [panel("p", [1, 2]), { ...panel("q", [3, 4]), name: "Q" }],
      },
    });
    expect(model.facets?.panels.map((p) => p.name)).toEqual(["Alpha", "Q"]);
  });

  it("refuses a missing or repeated panel key", () => {
    const mark = { mark: "line" };
    expect(() =>
      check({ mark, facets: { by: "category", panels: [{ data: seriesFrame([0], [[1]]) }] } }),
    ).toThrow(/facets\.panels\[0\]\.key must be a string/);
    expect(() =>
      check({ mark, facets: { by: "category", panels: [panel("p", [1, 2]), panel("p", [3, 4])] } }),
    ).toThrow(/facets\.panels\[1\]\.key "p" must be unique/);
  });

  it("refuses panels of mixed frame types, naming the panel", () => {
    const cells = grid({ names: ["a"] }, { names: ["b"] }, [[1]]);
    expect(() =>
      check({
        mark: { mark: "cell" },
        facets: {
          by: "category",
          panels: [
            { key: "g", name: "G", data: cells },
            { key: "k", name: "K", data: calendar(0, [1]) },
          ],
        },
      }),
    ).toThrow(/facets\.panels\[1\]\.data\.type must be "grid"/);
  });

  it("takes calendar panels whose open is false and absent as one calendar", () => {
    const panels = [
      { key: "p", name: "P", data: calendar(0, [1], { open: false }) },
      { key: "q", name: "Q", data: calendar(0, [2]) },
    ];
    expect(() =>
      check({ mark: { mark: "cell" }, facets: { by: "category", panels } }),
    ).not.toThrow();
    expect(() =>
      check({
        mark: { mark: "cell" },
        facets: {
          by: "category",
          panels: [panels[1], { ...panels[0], data: calendar(0, [1], { open: true }) }],
        },
      }),
    ).toThrow(/facets\.panels\[1\]\.data\.open must be facets\.panels\[0\]'s/);
  });

  it("draws a ref every panel holds at one value once, as the chart's", () => {
    const plot = check({
      mark: { mark: "line" },
      facets: { by: "series", panels: [panel("p", [1, 2]), panel("q", [3, 4])] },
    });
    expect(plot.marks).toEqual([{ mark: "rule", y: 2, label: "goal" }]);
    expect(plot.facets?.panels.map((p) => p.marks.length)).toEqual([1, 1]);
  });

  it("keeps a panel's own ref whose key a shared ref holds at another value", () => {
    const at = (key: string, refs: { key: string; value: number }[]) => ({
      key,
      data: { ...seriesFrame([0, 1], [[1, 2]], { refs }), series: [{ key, values: [1, 2] }] },
    });
    const plot = check({
      mark: { mark: "line" },
      facets: {
        by: "series",
        panels: [
          at("p", [
            { key: "goal", value: 1 },
            { key: "goal", value: 2 },
          ]),
          at("q", [{ key: "goal", value: 1 }]),
        ],
      },
    });
    expect(plot.marks).toEqual([{ mark: "rule", y: 1, label: "goal" }]);
    expect(plot.facets?.panels.map((p) => p.marks.slice(1))).toEqual([
      [{ mark: "rule", y: 2, label: "goal" }],
      [],
    ]);
  });

  it("shares a ref as often as every panel holds it", () => {
    const goal = { key: "goal", value: 1 };
    expect(sharedRefs([[goal, goal], [goal]])).toEqual({ shared: [goal], own: [[goal], []] });
  });

  it("reads each ref a fixed number of times, however many the panels hold", () => {
    let reads = 0;
    const counted = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        get key() {
          reads += 1;
          return "r";
        },
        get value() {
          reads += 1;
          return i;
        },
      }));
    const panels = [counted(300), counted(300), counted(300)];
    const { shared, own } = sharedRefs(panels);
    expect(shared).toHaveLength(300);
    expect(own).toEqual([[], [], []]);
    expect(reads).toBeLessThanOrEqual(4 * 900);
  });

  it("refuses panels whose frames' units differ", () => {
    expect(() =>
      check({
        mark: { mark: "line" },
        facets: {
          by: "series",
          panels: [
            panel("p", [1, 2]),
            { key: "q", data: seriesFrame([0, 1], [[3, 4]], { unit: "seconds" }) },
          ],
        },
      }),
    ).toThrow(
      new TypeError(
        "renderChart: facets.panels[1].data.unit must be facets.panels[0]'s; the panels share one set of scales",
      ),
    );
  });

  it("refuses bins panels on a time axis and a value axis, in either order", () => {
    const time = { key: "t", name: "T", data: binsFrame([0, HOUR], [HOUR, 2 * HOUR], [[1, 2]]) };
    const value = { key: "v", name: "V", data: unitBins([[1, 2]]) };
    for (const panels of [
      [time, value],
      [value, time],
    ]) {
      expect(() => check({ mark: { mark: "rect" }, facets: { by: "category", panels } })).toThrow(
        new TypeError(
          "renderChart: facets.panels[1].data.axis must be facets.panels[0]'s; the panels share one set of scales",
        ),
      );
    }
  });

  it("refuses points panels whose units differ, in either order", () => {
    const group = (key: string, r?: number[]) => ({
      key: "g",
      names: [key],
      x: [1],
      y: [2],
      ...(r === undefined ? {} : { r }),
    });
    const at = (key: string, data: object) => ({ key, name: key.toUpperCase(), data });
    const plain = at("p", points([group("p")]));
    const seconds = at("s", points([group("s")], { units: { x: "seconds", y: "none" } }));
    const sized = at("r", points([group("r", [3])]));
    for (const panels of [
      [plain, seconds],
      [seconds, plain],
      [plain, sized],
      [sized, plain],
    ]) {
      const labels = { x: { label: "X" }, y: { label: "Y" }, r: { label: "R" } };
      expect(() =>
        check({ mark: { mark: "scatter" }, ...labels, facets: { by: "series", panels } }),
      ).toThrow(
        new TypeError(
          "renderChart: facets.panels[1].data.units must be facets.panels[0]'s; the panels share one set of scales",
        ),
      );
    }
  });
});

describe("a frame's read", () => {
  const partial = { state: "partial", as_of: "2026-11-18T14:05:00Z", reason: "rate_limited" };

  it("carries a read that was not whole to the plot, with no panel", () => {
    const data = { ...seriesFrame([0, HOUR], [[1, 2]]), read: partial };
    expect(check(line({ data })).reads).toEqual([{ panel: "", read: partial }]);
    expect(check(line()).reads).toEqual([]);
  });

  it("carries each panel's read after its name, in panel order, and none for a whole one", () => {
    const panel = (key: string, read?: object) => ({
      key,
      data: { ...seriesFrame([0, 1], [[1, 2]], { series: [{ key, values: [1, 2] }] }), read },
    });
    const plot = check({
      mark: { mark: "line" },
      facets: {
        by: "series",
        panels: [panel("a"), panel("b", partial), panel("c", { state: "blind", as_of: null })],
      },
    });
    expect(plot.reads).toEqual([
      { panel: "b", read: partial },
      { panel: "c", read: { state: "blind", as_of: null } },
    ]);
  });

  it("refuses a frame's read the contract refuses, naming the panel", () => {
    expect(() =>
      check({
        mark: { mark: "line" },
        facets: {
          by: "category",
          panels: [
            {
              key: "a",
              data: { ...seriesFrame([0], [[1]]), read: { state: "complete", as_of: null } },
            },
          ],
        },
      }),
    ).toThrow(/facets\.panels\[0\]\.data\.read\.state must be/);
  });
});

describe("chartdata's frame fixtures", () => {
  const dir = join(import.meta.dirname, "..", "frame", "contract", "fixtures");
  const fixture = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(join(dir, `frame-${name}.json`), "utf8")) as Record<string, unknown>;
  // The frame types no chart mark draws.
  const ELSEWHERE = new Set(["flow", "flow-stages", "states", "value"]);
  const labels = { x: { label: "X" }, y: { label: "Y" }, r: { label: "R" } };
  const cases: readonly (readonly [string, string, object])[] = [
    ["bins", "rect", {}],
    ["series", "line", {}],
    ["series", "area", {}],
    ["series-read", "line", {}],
    ["categories", "bar", {}],
    ["categories", "point", {}],
    ["boxes", "box", {}],
    ["points", "scatter", labels],
    ["grid", "cell", {}],
    ["calendar", "cell", {}],
    ["tree", "tree", {}],
    ["tree-groups", "tree", {}],
    ["events", "dot", {}],
  ];

  it("names a mark for every fixture of a frame type the chart draws", () => {
    const names = readdirSync(dir)
      .filter((f) => f.startsWith("frame-"))
      .map((f) => f.slice("frame-".length, -".json".length))
      .filter((n) => !ELSEWHERE.has(n));
    expect(new Set(cases.map(([name]) => name))).toEqual(new Set(names));
  });

  it.each(cases)("draws frame-%s.json under a %s mark", (name, mark, more) => {
    expect(() => build({ data: fixture(name), mark: { mark }, ...more })).not.toThrow();
  });

  // A pie divides one series and a slope joins two columns, so each takes
  // the part of frame-categories.json it can draw.
  it("draws frame-categories.json's first series under a pie mark", () => {
    const data = fixture("categories");
    const [first] = data["series"] as unknown[];
    expect(() =>
      build({ data: { ...data, series: [first] }, mark: { mark: "pie" } }),
    ).not.toThrow();
  });

  it("draws frame-categories.json's first two names under a slope mark", () => {
    const data = fixture("categories");
    const series = (data["series"] as { key: string; values: unknown[] }[]).map((s) => ({
      ...s,
      values: s.values.slice(0, 2),
    }));
    const names = (data["names"] as string[]).slice(0, 2);
    expect(() =>
      build({ data: { ...data, names, series }, mark: { mark: "slope" } }),
    ).not.toThrow();
  });
});
