import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, server } from "vitest/browser";

import { legendList } from "../legend/legend.js";
import { forgetMeasures } from "../scale/measure.js";
import { contrast } from "../../system/test-helpers/css.js";

import {
  AREA_ROOM,
  colourKey,
  drawPlot,
  drawSelection,
  frameLegend,
  readMetrics,
  sizeKey,
  writeLegend,
} from "./draw.js";
import { boxSegment, cellBox, hairline, num, snap, upright } from "./geometry.js";
import { layout, type Layout } from "./layout.js";
import { chartModel, type CellModel, type Model, type RectModel } from "./model.js";
import { bucketReading, cellReading, overall, readoutWidths } from "./readout.js";
import { navigator } from "./select.js";
import type { ChartFrame, ChartSpec, Mark } from "./spec.js";
import {
  binsFrame,
  boxes,
  categories,
  events,
  grid as gridFrame,
  ladder,
  named,
  points,
  seriesFrame,
  tree,
} from "./test-helpers/frames.js";
import { chartWords } from "./words.js";

const root = document.documentElement;
const words = chartWords();
const emulates = server.browser === "chromium";
let sheet: HTMLLinkElement;
const hosts: HTMLElement[] = [];

beforeEach(async () => {
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
  root.classList.add("cp");
});

afterEach(async () => {
  if (emulates) {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  }
  for (const h of hosts.splice(0)) {
    h.remove();
  }
  sheet.remove();
  root.classList.remove("cp");
  root.removeAttribute("data-theme");
  root.style.removeProperty("font-size");
  forgetMeasures();
});

interface Drawn {
  readonly figure: HTMLElement;
  readonly legend: HTMLElement;
  readonly plot: HTMLElement;
  readonly svg: SVGSVGElement;
  readonly model: Model;
  readonly lay: Layout;
}

function place(width: number, parent?: HTMLElement): HTMLElement {
  const box = parent ?? document.createElement("div");
  if (parent === undefined) {
    box.style.inlineSize = `${String(width)}px`;
    document.body.append(box);
    hosts.push(box);
  }
  return box;
}

// A chart drawn the way the module draws one, into a figure `width` px wide.
function draw(spec: ChartSpec, width = 600, parent?: HTMLElement, lang = "en"): Drawn {
  const box = place(width, parent);
  const figure = document.createElement("figure");
  figure.className = "cp-chart";
  figure.lang = lang;
  const caption = document.createElement("figcaption");
  caption.textContent = "A chart";
  const legend = legendList();
  legend.dataset["part"] = "legend";
  const plot = document.createElement("div");
  plot.dataset["part"] = "plot";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  plot.append(svg);
  figure.append(caption, legend, plot);
  box.append(figure);
  const model = chartModel(spec, lang, "UTC");
  const metrics = readMetrics(plot, lang);
  const lay = layout(
    model,
    words,
    metrics,
    plot.clientWidth,
    { axis: 0, label: 0 },
    plot.getBoundingClientRect().width,
  );
  drawPlot(svg, model, lay);
  const none = overall(model, words);
  if (none !== undefined) {
    frameLegend(
      legend,
      none,
      readoutWidths(model, words, readMetrics(legend, lang).measure),
      words.total,
    );
  }
  return { figure, legend, plot, svg, model, lay };
}

const per = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const starts = per(24, (i) => i * 900_000);
// Direct takes slot 4, not its place's 3.
const posts = (more: object = {}): Mark => ({
  mark: "rect",
  keys: [{ key: "Direct", slot: 4 }],
  ...more,
});
const stacked: ChartSpec = {
  x: { domain: [0, 24 * 900_000] },
  y: { label: "Posts", unit: { one: "post", other: "posts" } },
  data: binsFrame(
    starts,
    starts.map((t) => t + 900_000),
    [],
    {
      series: named(
        ["Announce", per(24, (i) => 3 + (i % 4))],
        ["Path", per(24, (i) => (i === 5 ? null : 2))],
        ["Direct", per(24, () => 1)],
      ),
    },
  ),
  mark: posts(),
};
// `spec` with frame notes keyed by their text, or refs keyed by their label.
const noted = (spec: ChartSpec, ...notes: (readonly [number, string])[]): ChartSpec =>
  ({
    ...spec,
    data: { ...(spec.data as ChartFrame), notes: notes.map(([at, key]) => ({ key, at })) },
  }) as ChartSpec;
const reffed = (spec: ChartSpec, ...refs: (readonly [number, string])[]): ChartSpec =>
  ({
    ...spec,
    data: { ...(spec.data as ChartFrame), refs: refs.map(([value, key]) => ({ key, value })) },
  }) as ChartSpec;

const minutes = per(360, (i) => i * 60_000);
const stepLine: ChartSpec = {
  x: { type: "time", domain: [0, 360 * 60_000] },
  y: { label: "Agents" },
  data: seriesFrame(minutes, [], {
    series: named(
      ["Live", minutes.map((_, i) => (i < 30 ? null : 4 + (i % 7)))],
      ["Active", minutes.map((_, i) => (i < 30 ? null : i % 5))],
    ),
  }),
  mark: { mark: "line", curve: "step" },
};

const strip = (names: readonly string[]): ChartSpec => ({
  x: { domain: [0, 360 * 60_000] },
  y: { type: "band", mono: true },
  data: events(
    Object.fromEntries(names.map((name, r) => [name, per(r * 3, (i) => (i + 1) * 3_000_000)])),
  ),
  mark: { mark: "dot" },
});

// A colour as the page resolves it on an element of the plot, or in `scheme`.
function token(
  at: Element,
  value: string,
  property: "color" | "backgroundColor" = "color",
  scheme?: "light" | "dark",
): string {
  const probe = document.createElement("span");
  probe.style.setProperty("forced-color-adjust", "none");
  if (scheme !== undefined) {
    probe.style.setProperty("color-scheme", scheme);
  }
  probe.style.setProperty(property === "color" ? "color" : "background-color", value);
  (at.closest('[data-part="plot"]') ?? at).append(probe);
  const out = getComputedStyle(probe)[property];
  probe.remove();
  return out;
}

const REGION = '[data-part="rest"] > [data-part="kept"]';
const rects = (p: Element | null | undefined) =>
  [...(p?.getAttribute("d") ?? "").matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)/g)].map((g) =>
    g.slice(1).map(Number),
  );
const spots = (d: Drawn) =>
  [...d.svg.querySelectorAll('[data-part="spot"] > path')]
    .map((p) => p.getAttribute("d") ?? "")
    .join("");

// Two full columns with a note at `at`.
const columns = (at: number, text: string): ChartSpec => ({
  data: binsFrame([0, 1], [1, 2], [[9, 9]], { axis: "value", notes: [{ key: "n", at }] }),
  mark: { mark: "rect" },
  y: { domain: [0, 9] },
  notes: [{ key: "n", text }],
});
// A note across both columns' edges, which takes a plate.
const across = columns(1, "Across both columns");

// A CSS colour's sRGB channels, read back through a canvas pixel.
function rgbOf(colour: string): number[] {
  const ctx = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 1, 1);
  return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

const series = (d: Drawn, part: string) => [
  ...d.svg.querySelectorAll<SVGPathElement>(`[data-part="${part}"] path`),
];

describe("the marks", () => {
  it("fills one path per stacked series in its slot", () => {
    const d = draw(stacked);
    const paths = series(d, "rect");
    expect(paths.map((p) => p.dataset["series"])).toEqual(["1", "2", "4"]);
    for (const p of paths) {
      expect(getComputedStyle(p).fill).toBe(
        token(p, `var(--cp-series-${p.dataset["series"] ?? ""})`),
      );
    }
  });

  it("stacks over a null segment from the segment under it", () => {
    const d = draw(stacked);
    const [announce, path, direct] = series(d, "rect").map((p) => p.getAttribute("d") ?? "");
    const rects = (s: string) => [...s.matchAll(/M[\d.]+ ([\d.]+)H[\d.]+V([\d.]+)/g)];
    expect(rects(announce ?? "")).toHaveLength(24);
    expect(rects(path ?? "")).toHaveLength(23);
    // Bucket 5: Direct sits on Announce, its bottom 1 px above Announce's top.
    const a = rects(announce ?? "")[5];
    const c = rects(direct ?? "")[5];
    expect(Number(c?.[2])).toBeCloseTo(Number(a?.[1]) - 1, 6);
  });

  it("sets a group's series side by side from the baseline, and keeps each sub-column or the chosen one", () => {
    const d = draw({ ...stacked, mark: posts({ arrange: "group" }) }, 600);
    const boxes = (p: Element | null | undefined) =>
      [...(p?.getAttribute("d") ?? "").matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)/g)].map((g) =>
        g.slice(1).map(Number),
      );
    const [announce, path, direct] = series(d, "rect").map(boxes);
    // Bucket 5: Path is null, so its slot stays empty between Announce and Direct.
    expect(path).toHaveLength(23);
    const a = announce?.[5] ?? [];
    const c = direct?.[5] ?? [];
    const base = d.lay.projection.yAt(0);
    expect(a[3]).toBeCloseTo(base, 6);
    expect(c[3]).toBeCloseTo(base, 6);
    // Announce 4 stands 4 times as tall as Direct 1, each from the baseline.
    expect(base - (a[1] ?? 0)).toBeCloseTo(4 * (base - (c[1] ?? 0)), 0);
    expect((c[0] ?? 0) - (a[2] ?? 0)).toBeGreaterThan(1);
    const nav = navigator(d.model, d.lay);
    const kept = (part: number | undefined) => {
      drawSelection(d.svg, d.model, d.lay, { kind: "rect", i: 5, part }, nav);
      return rects(d.svg.querySelector(REGION));
    };
    // Each drawn sub-column, Path's empty slot left out.
    const near = (v: number | undefined) => expect.closeTo(v ?? 0, 1);
    expect(kept(undefined).map((r) => r[0])).toEqual([near(a[0]), near(c[0])]);
    expect(kept(2)).toEqual([[near(c[0]), near(c[1]), near(c[2]), near(base)]]);
  });

  it("stacks each 100% bucket to the top of the axis, and keeps the bucket or a share", () => {
    const d = draw({ ...stacked, mark: posts({ arrange: "share" }) }, 600);
    const boxes = (p: Element | null | undefined) =>
      [...(p?.getAttribute("d") ?? "").matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)/g)].map((g) =>
        g.slice(1).map(Number),
      );
    const [announce, path, direct] = series(d, "rect").map(boxes);
    const top = d.lay.projection.yAt(1);
    const base = d.lay.projection.yAt(0);
    // Bucket 0: Announce 3, Path 2 and Direct 1 of 6, so a half, a third and a sixth.
    const h = base - top;
    expect(direct?.[0]?.[1]).toBeCloseTo(top, 1);
    expect(announce?.[0]?.[1]).toBeCloseTo(base - h / 2, 1);
    expect(path?.[0]?.[1]).toBeCloseTo(base - (5 / 6) * h, 1);
    // Bucket 5: Path is null, so Announce 4 and Direct 1 fill it.
    expect(announce?.[5]?.[1]).toBeCloseTo(base - (4 / 5) * h, 1);
    expect(direct?.[5]?.[1]).toBeCloseTo(top, 1);
    const nav = navigator(d.model, d.lay);
    const kept = (part: number | undefined) => {
      drawSelection(d.svg, d.model, d.lay, { kind: "rect", i: 0, part }, nav);
      return rects(d.svg.querySelector(REGION));
    };
    const near = (v: number) => expect.closeTo(v, 1);
    const [left = 0, , right = 0] = announce?.[0] ?? [];
    expect(kept(undefined)).toEqual([[near(left), near(top), near(right), near(base)]]);
    // A share keeps the segment as drawn, short of the gap below it.
    expect(kept(1)).toEqual([(path?.[0] ?? []).map(near)]);
    expect(path?.[0]?.[3]).toBeCloseTo(base - h / 2 - 1, 1);
  });

  it("draws bins as columns whatever a shape field holds, since the mark takes none", () => {
    const shaped = draw({ ...stacked, mark: posts({ shape: "area" }) }, 600);
    const plain = draw(stacked, 600);
    const paths = (d: Drawn) => series(d, "rect").map((p) => p.getAttribute("d"));
    expect(paths(shaped)).toEqual(paths(plain));
    expect(shaped.model.kind).toBe("stackedColumn");
  });

  it("fills an area's layers in their slots with no stroke, and spots each layer's top or the chosen one", () => {
    const x = per(60, (i) => i * 60_000);
    const d = draw({
      x: { type: "time" },
      data: seriesFrame(x, [], {
        series: named(["Gas", x.map(() => 4)], ["Wind", x.map((_, i) => (i === 30 ? null : 2))]),
      }),
      mark: { mark: "area", keys: [{ key: "Wind", slot: 3 }] },
    });
    const paths = series(d, "layers");
    expect(paths.map((p) => p.dataset["series"])).toEqual(["1", "3"]);
    for (const p of paths) {
      const cs = getComputedStyle(p);
      expect(cs.fill).toBe(token(p, `var(--cp-series-${p.dataset["series"] ?? ""})`));
      expect(cs.stroke).toBe("none");
      // The gap at sample 30 breaks both layers.
      expect((p.getAttribute("d")?.match(/Z/g) ?? []).length).toBe(2);
    }
    const f = d.lay.projection;
    const nav = navigator(d.model, d.lay);
    const spotsAt = (part: number | undefined, i = 10) => {
      drawSelection(d.svg, d.model, d.lay, { kind: "area", i, part }, nav);
      return [...spots(d).matchAll(/M([\d.]+) ([\d.]+)a/g)].map((g) => [
        Number(g[1]),
        Number(g[2]),
      ]);
    };
    const cx = f.xAt(10 * 60_000);
    expect(spotsAt(undefined)).toEqual([
      [expect.closeTo(cx - 4, 2), expect.closeTo(f.yAt(4), 2)],
      [expect.closeTo(cx - 4, 2), expect.closeTo(f.yAt(6), 2)],
    ]);
    expect(spotsAt(1)).toEqual([[expect.closeTo(cx - 4, 2), expect.closeTo(f.yAt(6), 2)]]);
    expect(spotsAt(undefined, 30)).toEqual([]);
  });

  it("spots a 100% stacked area's layer tops at their shares, none where the total is 0, and labels each layer from 30rem up", () => {
    const x = per(60, (i) => i * 60_000);
    const d = draw(
      {
        x: { type: "time" },
        data: seriesFrame(x, [], {
          series: named(
            ["Gas", x.map((_, i) => (i === 20 ? 0 : 1))],
            ["Wind", x.map((_, i) => (i === 20 ? 0 : 3))],
          ),
        }),
        mark: { mark: "area", arrange: "share", keys: [{ key: "Wind", slot: 3 }] },
      },
      600,
    );
    const f = d.lay.projection;
    const nav = navigator(d.model, d.lay);
    const spotsAt = (i: number) => {
      drawSelection(d.svg, d.model, d.lay, { kind: "area", i, part: undefined }, nav);
      return [...spots(d).matchAll(/M([\d.]+) ([\d.]+)a/g)].map((g) => Number(g[2]));
    };
    expect(spotsAt(10)).toEqual([expect.closeTo(f.yAt(0.25), 2), expect.closeTo(f.yAt(1), 2)]);
    expect(spotsAt(20)).toEqual([]);
    const ends = [...d.svg.querySelectorAll('[data-part="end"] text')].map((t) => t.textContent);
    expect(ends).toEqual(["Wind 75%", "Gas 25%"]);
  });

  it("strokes each line 2 px in its slot", () => {
    const d = draw(stepLine);
    const paths = series(d, "line");
    expect(paths.map((p) => p.dataset["series"])).toEqual(["1", "2"]);
    for (const p of paths) {
      const cs = getComputedStyle(p);
      expect(cs.fill).toBe("none");
      expect(cs.strokeWidth).toBe("2px");
      expect(cs.stroke).toBe(token(p, `var(--cp-series-${p.dataset["series"] ?? ""})`));
      expect(p.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+L/);
    }
  });

  it("draws a dot row as one path of round dots in the mark's slot, rows on hairlines", () => {
    const d = draw(strip(["silent", "lead-ui", "docs"]));
    const g = d.svg.querySelector('[data-part="dot"]');
    expect(g?.getAttribute("data-series")).toBe("1");
    const paths = series(d, "dot");
    expect(paths.map((p) => (p.getAttribute("d")?.match(/h0/g) ?? []).length)).toEqual([0, 3, 6]);
    const dot = getComputedStyle(paths[1] as Element);
    expect(dot.stroke).toBe(token(paths[1] as Element, "var(--cp-series-1)"));
    expect([dot.strokeWidth, dot.strokeLinecap]).toEqual(["6px", "round"]);
    expect(d.svg.querySelector('[data-part="rows"]')?.getAttribute("d")?.match(/M/g)).toHaveLength(
      3,
    );
  });

  it("draws rules 1 px dashed in ink, and a rule outside the domain as its label only", () => {
    const edges = ladder();
    const d = draw({
      x: { type: "log", domain: [1, edges.at(-1) ?? 0] },
      data: binsFrame(edges.slice(0, -1), edges.slice(1), [edges.slice(1).map(() => 2)], {
        axis: "value",
        unit: "seconds",
        refs: [
          { key: "median", value: 42 },
          { key: "p95", value: 4 * 86_400 },
        ],
      }),
      mark: { mark: "rect" },
      refs: [
        { key: "median", label: "Median" },
        { key: "p95", label: "95th percentile" },
      ],
    });
    const rules = [...d.svg.querySelectorAll('[data-part="rule"]')];
    expect(rules).toHaveLength(1);
    const cs = getComputedStyle(rules[0] as Element);
    expect(cs.strokeWidth).toBe("1px");
    expect(cs.strokeDasharray).toBe("4px, 3px");
    expect(cs.stroke).toBe(token(rules[0] as Element, "var(--cp-ink)"));
    const label = d.svg.querySelector('[data-part="rule-label"] text') as Element;
    expect(getComputedStyle(label).fill).toBe(token(label, "var(--cp-ink)"));
    const labels = [...d.svg.querySelectorAll('[data-part="rule-label"] text')].map(
      (t) => t.textContent,
    );
    expect(labels[1]).toMatch(/^95th percentile .+, off the axis$/);
  });

  it("cuts rects crossing a passed domain at the plot's edges, over neither gutter", () => {
    const d = draw({ ...stacked, x: { domain: [450_000, 23.5 * 900_000] } });
    const area = d.svg.querySelector('[data-part="area"]') as SVGSVGElement;
    for (const p of series(d, "rect")) {
      const box = p.getBBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(d.lay.projection.width + 1e-6);
    }
    expect(Number(area.getAttribute("width"))).toBe(d.lay.projection.width + 2 * AREA_ROOM);
    expect(Number(area.getAttribute("x"))).toBe(d.lay.left - AREA_ROOM);
  });

  it("writes only finite numbers into the drawing, for every mark on every scale", () => {
    const edges = ladder();
    // Refs keyed by their place, each on `axis`.
    const ruled = (spec: ChartSpec, axis: "x" | "y", ...values: number[]): ChartSpec =>
      ({
        ...reffed(spec, ...values.map((v, k) => [v, `${axis}${String(k)}`] as const)),
        refs: values.map((_, k) => ({ key: `${axis}${String(k)}`, axis })),
      }) as ChartSpec;
    const line = (x: number[], y: (number | null)[]) => seriesFrame(x, [y]);
    const specs: ChartSpec[] = [
      ruled(stacked, "x", 900_000, -5),
      ruled(stacked, "y", 99),
      ruled(
        {
          x: { type: "log", domain: [1, edges.at(-1) ?? 0] },
          data: binsFrame(
            edges.slice(0, -1),
            edges.slice(1),
            [edges.slice(1).map((_, i) => i % 3)],
            {
              axis: "value",
              unit: "seconds",
            },
          ),
          mark: { mark: "rect" },
        },
        "x",
        0.4,
        0,
        -1,
        9e9,
      ),
      ...(["linear", "log", "time"] as const).flatMap((type): ChartSpec[] => [
        ruled(
          {
            x: type === "log" ? { type, domain: [1, 100] } : { type },
            y: { type: "log" },
            data: line([0, 1, 10, 100, 200], [2, 0, -3, null, 8]),
            mark: { mark: "line" },
          },
          "y",
          0,
          4,
        ),
        {
          x: { type, reverse: true },
          y: { zero: false },
          data: line([1, 2, 3], [-2, Number.NaN, 5]),
          mark: { mark: "line", curve: "step" },
        },
        {
          x: type === "log" ? { type, domain: [1, 100] } : { type, reverse: true },
          data: seriesFrame(
            [0, 1, 10, 100, 200],
            [
              [2, 0, null, 3, 8],
              [1, Number.NaN, 4, 0, 2],
            ],
          ),
          mark: { mark: "area" },
        },
      ]),
      ruled(
        {
          y: { type: "band" },
          data: events({ a: [0, 1, 1, 50], b: [] }),
          mark: { mark: "dot" },
        },
        "x",
        0,
      ),
    ];
    for (const spec of specs) {
      const d = draw(spec);
      for (const el of [d.svg, ...d.svg.querySelectorAll("*")]) {
        for (const a of el.attributes) {
          expect(a.value, `${el.tagName} ${a.name}`).not.toMatch(/Infinity|NaN/);
        }
      }
    }
  });

  it("clips the marks to the plot's area while the axis labels sit outside it", () => {
    const d = draw(stacked);
    const area = d.svg.querySelector('[data-part="area"]') as SVGSVGElement;
    expect(getComputedStyle(area).overflow).toBe("hidden");
    expect(getComputedStyle(d.svg).overflow).toBe("visible");
  });

  it("puts gridlines in the line colour and the zero line in the strong border", () => {
    const d = draw(stacked);
    const grid = d.svg.querySelector('[data-part="grid"]') as Element;
    const zero = d.svg.querySelector('[data-part="zero"]') as Element;
    expect(getComputedStyle(grid).stroke).toBe(token(grid, "var(--cp-line)"));
    expect(getComputedStyle(zero).stroke).toBe(token(zero, "var(--cp-border-strong)"));
    const text = d.svg.querySelector('[data-part="y"] text') as Element;
    expect(getComputedStyle(text).fill).toBe(token(text, "var(--cp-ink-muted)"));
    expect(getComputedStyle(text).fontSize).toBe("13px");
  });
});

describe("the page's measures", () => {
  it("reads a dot row 24 px tall, taller at twice the text size", () => {
    const d = draw(strip(["a", "b"]));
    expect(readMetrics(d.plot, "en").row).toBe(24);
    root.style.fontSize = "32px";
    expect(readMetrics(d.plot, "en").row).toBeCloseTo(45.5, 6);
  });

  it("reads them again without changing the tree, so a page of charts restyles once per draw", () => {
    const d = draw(strip(["a", "b"]));
    const changes = new MutationObserver(() => undefined);
    changes.observe(d.figure, { subtree: true, childList: true, attributes: true });
    const again = readMetrics(d.plot, "en");
    expect(changes.takeRecords()).toEqual([]);
    expect(again.row).toBe(24);
    const height = d.plot.getBoundingClientRect().height;
    d.plot.replaceChildren(d.svg);
    expect(d.plot.getBoundingClientRect().height).toBe(height);
  });

  it("reads the group gutters, set in rem, back in px", () => {
    const parent = place(800);
    parent.style.setProperty("--cp-chart-axis-gutter", "8rem");
    parent.style.setProperty("--cp-chart-label-gutter", "5rem");
    const d = draw(stacked, 800, parent);
    expect(readMetrics(d.plot, "en")).toMatchObject({ axisGroup: 128, labelGroup: 80 });
  });

  it("takes a 240 px plot, or 200 px under 30rem", () => {
    expect(draw(stacked, 600).lay.projection.height).toBe(240);
    expect(draw(stacked, 400).lay.projection.height).toBe(200);
  });

  it("gives the plot pan-y pinch-zoom and a transparent 1 px border", () => {
    const cs = getComputedStyle(draw(stacked).plot);
    expect(cs.touchAction).toBe("pan-y pinch-zoom");
    expect(cs.borderTopWidth).toBe("1px");
    expect(cs.borderTopColor).toBe("rgba(0, 0, 0, 0)");
  });
});

describe("charts in a group", () => {
  const edges = (d: Drawn) => {
    const r = (d.svg.querySelector('[data-part="area"]') as Element).getBoundingClientRect();
    return [r.left, r.right];
  };

  it("share their plots' left and right edges through the group gutters", () => {
    const parent = place(900);
    parent.style.setProperty("--cp-chart-axis-gutter", "8rem");
    parent.style.setProperty("--cp-chart-label-gutter", "5rem");
    const bars = draw(stacked, 900, parent);
    const line = draw(stepLine, 900, parent);
    expect(edges(line)).toEqual(edges(bars));
  });

  it("cut a band name wider than the group gutter, so a strip and a column chart share their left edge", () => {
    const parent = place(600);
    parent.style.setProperty("--cp-chart-axis-gutter", "5rem");
    const bars = draw(stacked, 600, parent);
    const dots = draw(strip(["an-agent-with-a-very-long-name", "b"]), 600, parent);
    expect(edges(dots)[0]).toBe(edges(bars)[0]);
    const name = dots.svg.querySelector('[data-part="y"] text');
    expect(name?.textContent.endsWith("…")).toBe(true);
    expect(name?.hasAttribute("data-mono")).toBe(true);
  });

  const stack = (width: number): HTMLElement => {
    const box = document.createElement("div");
    box.className = "cp-chart-stack";
    box.style.inlineSize = `${String(width)}px`;
    document.body.append(box);
    hosts.push(box);
    return box;
  };
  const thousands: ChartSpec = {
    ...stepLine,
    y: { label: "Requests" },
    data: seriesFrame(minutes, [], {
      series: named(["All", minutes.map((_, i) => 12_000 + (i % 13) * 100)]),
    }),
    mark: { mark: "line" },
  };

  it.each([
    [900, 128, 80],
    [400, 80, 0],
  ])(
    "share their plots' edges in a .cp-chart-stack %i px wide, its gutters %i and %i px",
    (width, axis, label) => {
      const box = stack(width);
      const drawn = [
        draw(stacked, width, box),
        draw(strip(["an-agent-with-a-very-long-name", "b"]), width, box),
        draw(thousands, width, box),
      ];
      expect(drawn.map((d) => d.lay.gutters)).toEqual(drawn.map(() => ({ axis, label })));
      const [first, ...rest] = drawn.map(edges);
      for (const e of rest) {
        expect(e).toEqual(first);
      }
    },
  );
});

describe("labels", () => {
  const overlaps = (d: Drawn) => {
    const boxes = [...d.svg.querySelectorAll<SVGTextElement>('[data-part="x"] text')]
      .map((t) => t.getBBox())
      .sort((a, b) => a.x - b.x || a.y - b.y);
    return boxes.some((a, i) =>
      boxes.slice(i + 1).some((b) => b.x < a.x + a.width && Math.abs(b.y - a.y) < a.height / 2),
    );
  };

  it("keeps no two x labels overlapping at any width, ticks thinning as it narrows", () => {
    const wide = draw(stepLine, 1200);
    const narrow = draw(stepLine, 320);
    expect(overlaps(wide)).toBe(false);
    expect(overlaps(narrow)).toBe(false);
    expect(narrow.lay.xLabels.length).toBeLessThan(wide.lay.xLabels.length);
  });

  it("labels lines at their ends from 30rem up and drops them under it", () => {
    const wide = draw(stepLine, 600);
    expect(
      [...wide.svg.querySelectorAll('[data-part="end"] text')].map((t) => t.textContent),
    ).toHaveLength(2);
    const end = wide.svg.querySelector('[data-part="end"] text') as Element;
    expect(getComputedStyle(end).fill).toBe(token(end, "var(--cp-ink)"));
    const narrow = draw(stepLine, 400);
    expect(narrow.svg.querySelectorAll('[data-part="end"] text')).toHaveLength(0);
    expect(narrow.lay.gutters.label).toBe(0);
  });

  it("keeps the plot left to right under dir=rtl while the legend row mirrors", () => {
    const box = place(600);
    box.dir = "rtl";
    const d = draw(stacked, 600, box);
    const xs = [...d.svg.querySelectorAll<SVGTextElement>('[data-part="x"] text')].map(
      (t) => t.getBBox().x,
    );
    expect(xs).toEqual(xs.toSorted((a, b) => a - b));
    expect(d.lay.left).toBe(d.lay.gutters.axis);
    const [first, last] = [d.legend.firstElementChild, d.legend.lastElementChild].map((e) =>
      (e as Element).getBoundingClientRect(),
    );
    expect(first?.left).toBeGreaterThan(last?.left ?? 0);
  });
});

describe("notes", () => {
  it("writes each line of a note in the plot at its layout, ink on a halo of the surface", () => {
    const d = draw(noted(stacked, [9_000_000, "Deploy of the new feed reader at last"]));
    const lines = [
      ...d.svg.querySelectorAll<SVGTextElement>('[data-part="area"] [data-part="note"] text'),
    ];
    expect(lines.map((t) => t.textContent)).toEqual(d.lay.notes[0]?.lines.map((t) => t.text));
    expect(lines.length).toBeGreaterThan(1);
    const box = d.lay.notes[0]?.box;
    for (const t of lines) {
      expect(Number(t.getAttribute("x"))).toBeCloseTo(d.lay.projection.xAt(9_000_000), 1);
      expect(t.getAttribute("text-anchor")).toBe("middle");
      const cs = getComputedStyle(t);
      expect(cs.fill).toBe(token(t, "var(--cp-ink)"));
      expect(cs.stroke).toBe(token(t, "var(--cp-surface-page)"));
      expect(cs.strokeWidth).toBe("6px");
      expect(cs.paintOrder).toMatch(/^stroke/u);
      const b = t.getBBox();
      expect(b.width).toBeLessThanOrEqual(12 * 16 + 1);
      expect(b.y).toBeGreaterThanOrEqual((box?.top ?? 0) - 1);
      expect(b.y + b.height).toBeLessThanOrEqual((box?.bottom ?? 0) + 1);
    }
  });

  it("draws over the data mark, and leaves out a note off the domain", () => {
    const d = draw(noted(stacked, [30 * 900_000, "Later"], [900_000, "Early"]));
    const notes = [...d.svg.querySelectorAll('[data-part="area"] > [data-part="note"]')];
    expect(notes.map((n) => n.textContent)).toEqual(["Early"]);
    expect(notes[0]?.previousElementSibling?.getAttribute("data-part")).toBe("rect");
  });

  it("draws numbered markers under 30rem: a 20 px ink circle at its x on the top edge, its number in the surface", () => {
    const d = draw(noted(stacked, [9_000_000, "Deploy"], [12_600_000, "Rollback"]), 320);
    expect(d.lay.numbered).toBe(true);
    expect(d.svg.querySelector('[data-part="note"]')).toBeNull();
    const marks = [...d.svg.querySelectorAll('[data-part="area"] > [data-part="marker"]')];
    expect(marks.map((m) => m.textContent)).toEqual(["1", "2"]);
    const [first] = marks;
    const circle = first?.querySelector("path") as SVGPathElement;
    const b = circle.getBBox();
    expect(b.width).toBeCloseTo(20, 0);
    expect(b.x + b.width / 2).toBeCloseTo(d.lay.projection.xAt(9_000_000), 1);
    // At the top edge, held whole inside the area's clip.
    expect(b.y).toBeCloseTo(-AREA_ROOM, 1);
    expect(getComputedStyle(circle).fill).toBe(token(circle, "var(--cp-ink)"));
    const number = first?.querySelector("text") as Element;
    expect(getComputedStyle(number).fill).toBe(token(number, "var(--cp-surface-page)"));
    expect(getComputedStyle(number).fontSize).toBe("13px");
  });

  it("finds each note's layout once, so 20,000 numbered notes read the layout's notes a few times each", () => {
    const NOTES = 20_000;
    const d = draw(
      noted(stacked, ...per(NOTES, (k) => [(k % 24) * 900_000, `Deploy ${String(k)}`] as const)),
      320,
    );
    expect(d.lay.numbered).toBe(true);
    let reads = 0;
    const most = 4 * NOTES;
    const notes = new Proxy(d.lay.notes, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key) && ++reads > most) {
          throw new Error(`more than ${String(most)} reads`);
        }
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    drawPlot(svg, d.model, { ...d.lay, notes });
    expect(svg.querySelectorAll('[data-part="marker"]')).toHaveLength(NOTES);
    expect(reads).toBeLessThanOrEqual(most);
  });

  it("keeps a marker at the plot's edge whole inside the area's clip", () => {
    const d = draw(noted(stacked, [0, "Start"]), 320);
    const b = (d.svg.querySelector('[data-part="marker"] path') as SVGPathElement).getBBox();
    expect(b.x).toBeGreaterThanOrEqual(-AREA_ROOM - 0.01);
    expect(b.y + b.height).toBeLessThanOrEqual(d.lay.projection.height + AREA_ROOM + 0.01);
  });
});

describe("the label placer", () => {
  const ages: ChartSpec = {
    data: categories(["Japan", "Italy"], [], {
      series: named(["Women", [51.4, 49.5]], ["Men", [48.2, 46.9]]),
      notes: [{ key: "n", at: 51.4 }],
    }),
    mark: { mark: "point" },
    notes: [{ key: "n", text: "The oldest", side: "right" }],
  };

  it("draws a note clear of every dot on its row", () => {
    const d = draw(ages, 600);
    expect(d.lay.numbered).toBe(false);
    const text = d.svg.querySelector<SVGTextElement>('[data-part="note"] text');
    const b = text?.getBBox() as DOMRect;
    expect(b.width).toBeGreaterThan(0);
    const y = snap(d.lay.rows[0]?.y ?? 0, 1) + 0.5;
    for (const v of [51.4, 48.2]) {
      const x = d.lay.projection.xAt(v);
      const apart =
        b.x >= x + 5 || b.x + b.width <= x - 5 || b.y >= y + 5 || b.y + b.height <= y - 5;
      expect(apart, String(v)).toBe(true);
    }
  });

  it("writes a note inside one cell of a binned grid in the contrast colour of its step", () => {
    const d = draw({
      data: gridFrame({ edges: [0, 10, 20] }, { edges: [0, 1] }, [[1, 9]], {
        notes: [{ key: "n", at: 5 }],
      }),
      mark: { mark: "cell" },
      notes: [{ key: "n", text: "Low" }],
    });
    const note = d.svg.querySelector('[data-part="note"] text') as Element;
    expect(note.hasAttribute("data-halo")).toBe(false);
    const step = note.getAttribute("data-step") ?? "";
    expect(step).not.toBe("");
    const cell = d.svg.querySelector(`[data-part="cell"] path[data-step="${step}"]`) as Element;
    expect(
      contrast(getComputedStyle(note).fill, getComputedStyle(cell).fill),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("writes a note inside one column on its fill and one across two columns on a plate", () => {
    const one = draw(columns(0.5, "One")).svg.querySelector('[data-part="note"] text') as Element;
    expect(one.hasAttribute("data-halo")).toBe(false);
    const column = one.closest("svg")?.querySelector('[data-part="rect"] path') as Element;
    expect(
      contrast(getComputedStyle(one).fill, getComputedStyle(column).fill),
    ).toBeGreaterThanOrEqual(4.5);
    const two = draw(across).svg.querySelector('[data-part="note"] text') as Element;
    expect(two.hasAttribute("data-halo")).toBe(true);
    const cs = getComputedStyle(two);
    expect([cs.fill, cs.stroke, cs.strokeWidth]).toEqual([
      token(two, "var(--cp-ink)"),
      token(two, "var(--cp-surface-page)"),
      "6px",
    ]);
    expect(cs.paintOrder).toMatch(/^stroke/u);
  });
});

describe("small multiples' context", () => {
  const panels = (mark: "line" | "scatter"): ChartSpec => ({
    x: { label: "Month", domain: [0, 11] },
    y: { label: "Rate", domain: [0, 10] },
    mark: { mark },
    facets: {
      by: "series",
      context: true,
      panels: ["North", "South", "East"].map((key, k) => ({
        key,
        data:
          mark === "line"
            ? seriesFrame(
                per(12, (i) => i),
                [],
                { series: named([key, per(12, (i) => (i + k) % 10)]) },
              )
            : points([{ key, names: ["A", "B"], x: [2, 8], y: [k + 1, 9 - k] }]),
      })),
    },
  });
  // The first panel drawn with the others behind it, as the grid draws it.
  const behind = (mark: "line" | "scatter") => {
    const d = draw(panels(mark));
    const others = (d.model.facets?.panels ?? [])
      .slice(1)
      .flatMap((p) =>
        p.model.primary?.kind === "line" || p.model.primary?.kind === "scatter"
          ? [p.model.primary]
          : [],
      );
    drawPlot(d.svg, d.model, d.lay, others);
    return d.svg.querySelector<SVGPathElement>('[data-part="area"] > [data-part="context"]');
  };

  it("draws the other panels' lines in 1 px of the border colour, over the gridlines and under the data", () => {
    const context = behind("line");
    expect(context).not.toBeNull();
    const cs = getComputedStyle(context as SVGPathElement);
    expect(cs.stroke).toBe(token(context as Element, "var(--cp-border)"));
    expect(cs.strokeWidth).toBe("1px");
    expect(cs.fill).toBe("none");
    const parts = [...(context?.parentElement?.children ?? [])].map((c) =>
      c.getAttribute("data-part"),
    );
    expect(parts.indexOf("grid")).toBeLessThan(parts.indexOf("context"));
    expect(parts.indexOf("context")).toBeLessThan(parts.indexOf("line"));
    expect(context?.getAttribute("d")?.match(/M/gu)).toHaveLength(2);
  });

  it("draws the other panels' dots filled in the border colour, with no outline", () => {
    const context = behind("scatter");
    const cs = getComputedStyle(context as SVGPathElement);
    expect(cs.fill).toBe(token(context as Element, "var(--cp-border)"));
    expect(cs.stroke).toBe("none");
    // Two dots in each of the two other panels, each two 2 px arcs.
    expect(context?.getAttribute("d")?.match(/a2 2 /gu)).toHaveLength(8);
    expect(context?.hasAttribute("data-dots")).toBe(true);
  });

  it("draws no context with none to draw", () => {
    const d = draw(panels("line"));
    expect(d.svg.querySelector('[data-part="context"]')).toBeNull();
  });
});

describe("the legend row", () => {
  it("names each series in a chip with its slot's swatch, and the total", () => {
    const d = draw(stacked);
    const chips = [...d.legend.querySelectorAll(".cp-chip")];
    expect(chips.map((c) => c.getAttribute("data-series"))).toEqual(["1", "2", "4"]);
    expect(chips.map((c) => c.querySelector("bdi")?.textContent)).toEqual([
      "Announce",
      "Path",
      "Direct",
    ]);
    const swatch = chips[0]?.querySelector(".cp-swatch") as Element;
    expect(getComputedStyle(swatch).backgroundColor).toBe(
      token(swatch, "var(--cp-series-1)", "backgroundColor"),
    );
    expect(d.legend.querySelector('[data-part="total"]')?.textContent).toBe("Total 178");
  });

  it("gives a key past the nine series colours the overflow swatch and paints it so", () => {
    const keys = Array.from({ length: 9 }, (_, k) => ({ key: `k${String(k)}` }));
    const spec: ChartSpec = {
      ...stacked,
      data: binsFrame(
        starts,
        starts.map((t) => t + 900_000),
        [],
        { series: named(["k0", per(24, () => 1)], ["late", per(24, () => 2)]) },
      ),
      mark: posts({ keys }),
    };
    const d = draw(spec);
    const chips = [...d.legend.querySelectorAll(".cp-chip")];
    expect(chips.map((c) => c.getAttribute("data-series"))).toEqual(["1", "overflow"]);
    const swatch = chips[1]?.querySelector(".cp-swatch") as Element;
    expect(getComputedStyle(swatch).backgroundColor).toBe(
      token(swatch, "var(--cp-ink-muted)", "backgroundColor"),
    );
    const path = d.svg.querySelector('[data-part="rect"] path[data-series="overflow"]') as Element;
    expect(getComputedStyle(path).fill).toBe(token(path, "var(--cp-ink-muted)", "color"));
  });

  it("keeps its box the same size across every selection", () => {
    const d = draw(stacked, 420);
    const rect = d.model.marks[0] as RectModel;
    const size = () => {
      const r = d.legend.getBoundingClientRect();
      return [r.width, r.height];
    };
    const at = size();
    for (const i of rect.shown) {
      writeLegend(d.legend, bucketReading(d.model, rect, i, words));
      expect(size()).toEqual(at);
    }
  });
});

describe("surfaces", () => {
  // Each library surface a chart can sit in, built as an app writes it, with
  // the surface token under the chart: an in-flow surface paints none.
  const holders: [string, string, () => HTMLElement][] = [
    [
      "a list-detail's detail",
      "surface-raised",
      () => {
        const parent = place(700);
        parent.className = "cp-list-detail";
        const detail = document.createElement("div");
        detail.className = "cp-detail";
        parent.append(detail);
        return detail;
      },
    ],
    [
      "a gate's panel",
      "surface-raised",
      () => {
        const gate = place(700);
        gate.className = "cp-gate";
        const panel = document.createElement("div");
        panel.className = "cp-panel";
        gate.append(panel);
        return panel;
      },
    ],
    [
      "a boxed list's row, on the page",
      "surface-raised",
      () => {
        const list = document.createElement("ul");
        list.className = "cp-list";
        const item = document.createElement("li");
        list.append(item);
        place(700).append(list);
        return item;
      },
    ],
    ...(["", "own"] as const).map((own): [string, string, () => HTMLElement] => [
      own === "" ? "a card list's row" : "the reader's own card",
      own === "" ? "surface-raised" : "accent-wash",
      () => {
        const list = document.createElement("ul");
        list.className = "cp-list";
        list.dataset["surface"] = "card";
        const item = document.createElement("li");
        const row = document.createElement("div");
        row.className = "cp-list-row";
        row.toggleAttribute("data-own", own === "own");
        item.append(row);
        list.append(item);
        place(700).append(list);
        return row;
      },
    ]),
    [
      "a card list's row in a list-detail's detail",
      "surface-page",
      () => {
        const parent = place(700);
        parent.className = "cp-list-detail";
        const detail = document.createElement("div");
        detail.className = "cp-detail";
        const list = document.createElement("ul");
        list.className = "cp-list";
        list.dataset["surface"] = "card";
        const item = document.createElement("li");
        const row = document.createElement("div");
        row.className = "cp-list-row";
        item.append(row);
        list.append(item);
        detail.append(list);
        parent.append(detail);
        return row;
      },
    ],
    [
      "an accordion's section",
      "surface-raised",
      () => {
        const accordion = place(700);
        accordion.className = "cp-accordion";
        const details = document.createElement("details");
        details.open = true;
        details.append(document.createElement("summary"));
        accordion.append(details);
        return details;
      },
    ],
    [
      "a figure tile",
      "surface-raised",
      () => {
        const tile = place(700);
        tile.className = "cp-figure";
        return tile;
      },
    ],
    [
      "a popover",
      "surface-overlay",
      () => {
        const pop = place(700);
        pop.className = "cp-popover";
        pop.popover = "manual";
        pop.style.inlineSize = "700px";
        pop.showPopover();
        return pop;
      },
    ],
    [
      "a dialog",
      "surface-overlay",
      () => {
        const dialog = document.createElement("dialog");
        dialog.className = "cp-dialog";
        place(700).append(dialog);
        dialog.show();
        return dialog;
      },
    ],
  ];

  // A scatter's outlines paint the surface at every width, where a note's
  // halo becomes a marker under 30rem.
  it.each(holders)("outlines a scatter's dots in the surface under %s", (_, surface, holder) => {
    const d = draw(
      {
        x: { label: "Seeders" },
        y: { label: "Size" },
        data: points([{ key: "Releases", names: ["A", "B"], x: [1, 2], y: [3, 4] }]),
        mark: { mark: "scatter" },
      },
      700,
      holder(),
    );
    const dots = d.svg.querySelector('[data-part="scatter"] path') as Element;
    expect(getComputedStyle(dots).stroke).toBe(token(dots, `var(--cp-${surface})`));
  });

  // A surface token named alone as a fill, as `background: var(--cp-surface-raised)`,
  // the accent's wash a reader's own card paints, or an app's ground for a list,
  // without which the surface around it stays.
  const surfaceOf = (style: CSSStyleDeclaration): string | undefined =>
    ["background", "background-color"]
      .map(
        (p) =>
          /^var\(--cp-(?:surface-[a-z]+|accent-wash|look-list-surface, (?:transparent|var\(--cp-surface-raised\)))\)$/u.exec(
            style.getPropertyValue(p).trim(),
          )?.[0],
      )
      .find((v) => v !== undefined);

  function styleRules(rules: CSSRuleList): CSSStyleRule[] {
    return [...rules].flatMap((r) => [
      ...(r instanceof CSSStyleRule ? [r] : []),
      ...("cssRules" in r ? styleRules(r.cssRules as CSSRuleList) : []),
    ]);
  }

  it("sets the chart surface in every rule that paints a surface, to the token it paints", () => {
    const rules = styleRules(sheet.sheet!.cssRules);
    const painted = rules.filter((r) => surfaceOf(r.style) !== undefined);
    expect(painted.map((r) => r.selectorText)).toContain(
      ':where(.cp-list[data-surface="card"] > li) > .cp-list-row',
    );
    // A pseudo-element holds no element, so no chart can sit on it.
    const wrong = painted
      .filter((r) => !/::[\w-]+$/u.test(r.selectorText))
      .filter(
        (r) =>
          r.style.getPropertyValue("--cp-surface").trim() !==
          surfaceOf(r.style)?.replace(", transparent)", ", inherit)"),
      )
      .map((r) => r.selectorText);
    expect(wrong).toEqual([]);
    const stray = rules
      .filter((r) => r.style.getPropertyValue("--cp-surface") !== "")
      .filter((r) => r.selectorText !== ":root" && surfaceOf(r.style) === undefined)
      .map((r) => r.selectorText);
    expect(stray).toEqual([]);
  });
  it.each(["light", "dark"] as const)(
    "leaves the plot transparent inside .cp-detail in the %s theme",
    (t) => {
      root.dataset["theme"] = t;
      const parent = place(700);
      parent.className = "cp-list-detail";
      const detail = document.createElement("div");
      detail.className = "cp-detail";
      parent.append(detail);
      const d = draw(stacked, 700, detail);
      expect(getComputedStyle(d.svg).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      const filled = [...d.svg.querySelectorAll("path")].filter(
        (p) => getComputedStyle(p).fill !== "none",
      );
      expect(filled.every((p) => p.closest('[data-part="rect"]') !== null)).toBe(true);
    },
  );

  const palettes = ["light", "dark"] as const;
  const themes = ["light", "dark", undefined] as const;
  it.skipIf(!emulates).each(palettes.flatMap((p) => themes.map((t) => [p, t] as const)))(
    "draws the plot on the %s palette's side under forced colours, data-theme %s",
    async (palette, t) => {
      if (t !== undefined) {
        root.dataset["theme"] = t;
      }
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [
          { name: "forced-colors", value: "active" },
          { name: "prefers-color-scheme", value: palette },
        ],
      });
      const page = draw(stacked);
      const region = place(700);
      region.style.setProperty("--cp-surface", "var(--cp-surface-raised)");
      region.style.background = "var(--cp-surface-raised)";
      const raised = draw(stepLine, 700, region);
      for (const [d, surface] of [
        [page, "--cp-surface-page"],
        [raised, "--cp-surface-raised"],
      ] as const) {
        const cs = getComputedStyle(d.svg);
        expect(cs.getPropertyValue("forced-color-adjust")).toBe("none");
        expect(cs.backgroundColor).toBe(
          token(d.svg, `var(${surface})`, "backgroundColor", palette),
        );
        expect(getComputedStyle(d.plot).borderTopColor).toBe(token(d.plot, "CanvasText"));
      }
      const parts: [string, string, "fill" | "stroke"][] = [
        ['[data-part="rect"] path[data-series="2"]', "var(--cp-series-2)", "fill"],
        ['[data-part="y"] text', "var(--cp-ink-muted)", "fill"],
        ['[data-part="grid"]', "var(--cp-line)", "stroke"],
        ['[data-part="zero"]', "var(--cp-border-strong)", "stroke"],
        ['[data-part="ticks"]', "var(--cp-line)", "stroke"],
      ];
      for (const [selector, value, prop] of parts) {
        const el = page.svg.querySelector(selector) as Element;
        expect(getComputedStyle(el)[prop], selector).toBe(token(el, value, "color", palette));
      }
      const end = raised.svg.querySelector('[data-part="end"] text') as Element;
      expect(getComputedStyle(end).fill).toBe(token(end, "var(--cp-ink)", "color", palette));
      const note = draw(across).svg.querySelector('[data-part="note"] text[data-halo]') as Element;
      expect(getComputedStyle(note).fill).toBe(token(note, "var(--cp-ink)", "color", palette));
      expect(getComputedStyle(note).stroke).toBe(
        token(note, "var(--cp-surface-page)", "color", palette),
      );
      const numbered = draw(noted(stacked, [9_000_000, "Deploy"]), 320);
      const circle = numbered.svg.querySelector('[data-part="marker"] path') as Element;
      expect(getComputedStyle(circle).fill).toBe(token(circle, "var(--cp-ink)", "color", palette));
      const number = numbered.svg.querySelector('[data-part="marker"] text') as Element;
      expect(getComputedStyle(number).fill).toBe(
        token(number, "var(--cp-surface-page)", "color", palette),
      );
      const line = raised.svg.querySelector('[data-part="line"] path') as Element;
      expect(getComputedStyle(line).stroke).toBe(
        token(line, "var(--cp-series-1)", "color", palette),
      );
      for (const [link, part, value, prop] of [
        ["range", "link", "var(--cp-border-strong)", "stroke"],
        ["arrow", "arrow", "var(--cp-ink-muted)", "stroke"],
        ["arrow", "arrowhead", "var(--cp-ink-muted)", "fill"],
      ] as const) {
        const plot = draw({
          x: {},
          data: categories(["a"], [[1], [9]]),
          mark: { mark: "point", link },
        });
        const el = plot.svg.querySelector(`[data-part="${part}"]`) as Element;
        expect(getComputedStyle(el)[prop], part).toBe(token(el, value, "color", palette));
      }
      const bars = draw({ x: {}, data: categories(["a", "b"], [[3, 5]]), mark: { mark: "bar" } });
      drawSelection(
        bars.svg,
        bars.model,
        bars.lay,
        { kind: "bar", row: 1, part: undefined },
        navigator(bars.model, bars.lay),
      );
      const label = bars.svg.querySelector('[data-part="value"] text') as Element;
      expect(getComputedStyle(label).fill).toBe(token(label, "var(--cp-ink)", "color", palette));
      // Clear of every line, so on the bare surface with no plate.
      expect(getComputedStyle(label).stroke).toBe("none");
      const chosen = bars.svg.querySelector('[data-part="y"] > text[data-selected]') as Element;
      expect(getComputedStyle(chosen).fill).toBe(token(chosen, "var(--cp-ink)", "color", palette));
      drawSelection(
        bars.svg,
        bars.model,
        bars.lay,
        { kind: "bar", row: 1, part: 0 },
        navigator(bars.model, bars.lay),
        true,
      );
      const synced = bars.svg.querySelector('[data-part="rest"] > rect') as Element;
      expect(Number(getComputedStyle(synced).fillOpacity)).toBeGreaterThan(0.35);
      const faceted = draw({
        x: { label: "Month", domain: [0, 2] },
        y: { label: "Rate", domain: [0, 4] },
        mark: { mark: "line" },
        facets: {
          by: "series",
          context: true,
          panels: ["North", "South"].map((key, k) => ({
            key,
            data: seriesFrame([0, 1, 2], [], { series: named([key, [k, 2, 3 - k]]) }),
          })),
        },
      });
      const other = faceted.model.facets?.panels[1]?.model.primary;
      drawPlot(faceted.svg, faceted.model, faceted.lay, other?.kind === "line" ? [other] : []);
      const context = faceted.svg.querySelector('[data-part="context"]') as Element;
      expect(getComputedStyle(context).stroke).toBe(
        token(context, "var(--cp-border)", "color", palette),
      );
      const split = draw({
        x: {},
        data: categories(["a"], [[3], [5]]),
        mark: { mark: "bar", arrange: "split" },
      });
      const head = split.svg.querySelector('[data-part="head"] text') as Element;
      expect(getComputedStyle(head).fill).toBe(
        token(head, "var(--cp-ink-muted)", "color", palette),
      );
      const box = draw(latency(1));
      const median = box.svg.querySelector('[data-part="median"]') as Element;
      expect(getComputedStyle(median).fill).toBe(token(median, "var(--cp-ink)", "color", palette));
      const tree = draw(gdp);
      const tile = tree.svg.querySelector('[data-part="tree"] path[data-series="2"]') as Element;
      expect(getComputedStyle(tile).fill).toBe(token(tile, "var(--cp-series-2)", "color", palette));
      const name = tree.svg.querySelector('[data-part="tile"] text') as Element;
      const own = tree.svg.querySelector(
        `[data-part="tree"] path[data-series="${name.getAttribute("data-series") ?? ""}"]`,
      ) as Element;
      expect(
        contrast(getComputedStyle(name).fill, getComputedStyle(own).fill),
      ).toBeGreaterThanOrEqual(4.5);
      expect(getComputedStyle(name).stroke).toBe("none");
      const group = tree.svg.querySelector('[data-part="head"] text') as Element;
      expect(getComputedStyle(group).fill).toBe(
        token(group, "var(--cp-ink-muted)", "color", palette),
      );
    },
  );
});

describe("a bar chart", () => {
  const ages: ChartSpec = {
    x: {},
    data: categories(["Holy See", "Monaco", "Japan"], [[57.4, 54.5, 49.8]]),
    mark: { mark: "bar", keys: [{ key: "a", name: "Median age", slot: 2 }] },
  };

  it("draws one path of bars in the series' slot, values at their ends, an upright zero line", () => {
    const d = draw(ages, 600);
    const path = d.svg.querySelector('[data-part="bar"] > path');
    expect(path?.getAttribute("data-series")).toBe("2");
    expect(getComputedStyle(path as Element).fill).not.toBe("none");
    const values = [...d.svg.querySelectorAll('[data-part="value"] text')].map(
      (t) => t.textContent,
    );
    expect(values).toEqual(["57.4", "54.5", "49.8"]);
    expect(d.svg.querySelector('[data-part="rows"]')).toBeNull();
    expect(d.svg.querySelector('[data-part="grid"]')).toBeNull();
    const zero = d.svg.querySelector('[data-part="zero"]')?.getAttribute("d") ?? "";
    expect(zero).toMatch(/^M[\d.]+ 0V/u);
    expect(d.svg.querySelector('[data-part="x"]')?.childElementCount).toBe(0);
  });

  it("writes a y rule's label in the plot in ink on a halo of the surface, over the lines under it", () => {
    const d = draw(reffed(stepLine, [5, "Target"]));
    const label = d.svg.querySelector(
      '[data-part="area"] [data-part="rule-label"] text',
    ) as Element;
    expect(label.textContent).toMatch(/^Target /u);
    const cs = getComputedStyle(label);
    expect(cs.fill).toBe(token(label, "var(--cp-ink)"));
    expect(cs.stroke).toBe(token(label, "var(--cp-surface-page)"));
    expect(cs.strokeWidth).toBe("6px");
    expect(cs.paintOrder).toMatch(/^stroke/u);
  });

  it("writes value labels in ink, on a halo of the surface only where a rule crosses one", () => {
    const d = draw(reffed(ages, [51, "Median"]), 600);
    const [clear, , label] = [...d.svg.querySelectorAll('[data-part="value"] text')] as Element[];
    expect(clear?.hasAttribute("data-halo")).toBe(false);
    expect(getComputedStyle(clear as Element).stroke).toBe("none");
    expect(label?.textContent).toBe("49.8");
    expect(label?.hasAttribute("data-halo")).toBe(true);
    const cs = getComputedStyle(label as Element);
    expect(cs.fill).toBe(token(label as Element, "var(--cp-ink)"));
    expect(cs.stroke).toBe(token(label as Element, "var(--cp-surface-page)"));
    expect(cs.strokeWidth).toBe("6px");
    expect(cs.paintOrder).toMatch(/^stroke/u);
    const rule = d.svg.querySelector('[data-part="area"] > [data-part="rule"]') as Element;
    expect(
      rule.compareDocumentPosition(label as Element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("fills a diverging bar's bars below 0 in its below slot and signs its labels", () => {
    const d = draw(
      {
        data: categories(["Utah", "Texas", "Puerto Rico"], [[0.16, 0, -0.14]], { unit: "ratio" }),
        mark: { mark: "bar", keys: [{ key: "a", name: "Change", below: 3 }] },
      },
      600,
    );
    const paths = [...d.svg.querySelectorAll('[data-part="bar"] > path')];
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "3"]);
    const [up, down] = paths.map((p) => (p as SVGPathElement).getBBox());
    const zero = d.lay.projection.xAt(0);
    expect(up?.x).toBeCloseTo(zero);
    expect((down?.x ?? 0) + (down?.width ?? 0)).toBeCloseTo(zero);
    expect(getComputedStyle(paths[1] as Element).fill).not.toBe(
      getComputedStyle(paths[0] as Element).fill,
    );
    const values = [...d.svg.querySelectorAll('[data-part="value"] text')].map(
      (t) => t.textContent,
    );
    expect(values).toEqual(["+16%", "0%", "-14%"]);
  });

  it("draws vertical gridlines at the x ticks with labels off", () => {
    const d = draw({ ...ages, mark: { ...ages.mark, labels: false } as Mark }, 600);
    const grid = d.svg.querySelector('[data-part="grid"]')?.getAttribute("d") ?? "";
    expect(grid).toMatch(/^M[\d.]+ 0V/u);
    expect(d.svg.querySelector('[data-part="x"]')?.childElementCount).toBeGreaterThan(0);
  });

  it("keeps the selected row's bar and sets its name in ink at medium weight", () => {
    const d = draw(ages, 600);
    const nav = navigator(d.model, d.lay);
    drawSelection(d.svg, d.model, d.lay, { kind: "bar", row: 1, part: undefined }, nav);
    const [[left, top, right, bottom] = []] = rects(d.svg.querySelector(REGION));
    const cy = d.lay.rows[1]?.y ?? 0;
    expect(top).toBeCloseTo(cy - d.lay.bar / 2, 1);
    expect((bottom ?? 0) - (top ?? 0)).toBeCloseTo(d.lay.bar, 1);
    expect(left).toBeCloseTo(d.lay.projection.xAt(0), 1);
    expect(right).toBeCloseTo(d.lay.projection.xAt(54.5), 1);
    const names = [...d.svg.querySelectorAll('[data-part="y"] > text')];
    expect(names.map((n) => n.hasAttribute("data-selected"))).toEqual([false, true, false]);
    const style = getComputedStyle(names[1] as Element);
    expect(style.fontWeight).toBe("500");
    // Ink on the selected name, the muted ink on the others.
    expect(style.fill).not.toBe(getComputedStyle(names[0] as Element).fill);
    drawSelection(d.svg, d.model, d.lay, undefined, nav);
    expect(names.some((n) => n.hasAttribute("data-selected"))).toBe(false);
  });

  it("draws grouped bars in their slots one under another and keeps the row's bars or the chosen one", () => {
    const sexes: ChartSpec = {
      x: {},
      data: categories(["Japan", "Italy"], [], {
        series: named(["Female", [51.1, 48.6]], ["Male", [48.4, 45.1]]),
      }),
      mark: { mark: "bar", arrange: "group", keys: [{ key: "Male", slot: 3 }] },
    };
    const d = draw(sexes, 600);
    const paths = [...d.svg.querySelectorAll('[data-part="bar"] > path')];
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "3"]);
    const values = [...d.svg.querySelectorAll('[data-part="value"] text')].map(
      (t) => t.textContent,
    );
    expect(values).toEqual(["51.1", "48.4", "48.6", "45.1"]);
    const nav = navigator(d.model, d.lay);
    const kept = () => rects(d.svg.querySelector(REGION));
    const cy = d.lay.rows[0]?.y ?? 0;
    // Two 12 px bars and the 1 px between them.
    drawSelection(d.svg, d.model, d.lay, { kind: "bar", row: 0, part: undefined }, nav);
    expect(kept()).toHaveLength(2);
    expect(kept()[0]?.[1]).toBeCloseTo(cy - 12.5, 0);
    expect(kept()[1]?.[3]).toBeCloseTo(cy + 12.5, 0);
    expect(kept()[0]?.[2]).toBeCloseTo(d.lay.projection.xAt(51.1), 1);
    drawSelection(d.svg, d.model, d.lay, { kind: "bar", row: 0, part: 1 }, nav);
    expect(kept()).toHaveLength(1);
    expect((kept()[0]?.[3] ?? 0) - (kept()[0]?.[1] ?? 0)).toBeCloseTo(12, 0);
    expect(kept()[0]?.[2]).toBeCloseTo(d.lay.projection.xAt(48.4), 1);
  });

  const split: ChartSpec = {
    x: {},
    data: categories(["Instagram", "Facebook"], [], {
      series: named(["Daily", [34, 20]], ["Weekly", [8, 43]]),
    }),
    mark: { mark: "bar", arrange: "split", keys: [{ key: "Weekly", slot: 3 }] },
  };

  it("draws a split's panels side by side under their heads, a zero line and a kept bar each", () => {
    const d = draw(split, 600);
    const heads = [...d.svg.querySelectorAll('[data-part="head"] text')];
    expect(heads.map((t) => t.textContent)).toEqual(["Daily", "Weekly"]);
    const muted = getComputedStyle(d.svg.querySelector('[data-part="y"] > text') as Element).fill;
    expect(getComputedStyle(heads[0] as Element).fill).toBe(muted);
    const panels = d.lay.projection.panels ?? [];
    const paths = [...d.svg.querySelectorAll<SVGPathElement>('[data-part="bar"] > path')];
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "3"]);
    const [daily, weekly] = paths.map((p) => p.getBBox());
    expect(daily?.x).toBeCloseTo(panels[0]?.left ?? -1);
    expect(weekly?.x).toBeCloseTo(panels[1]?.left ?? -1);
    // The second panel starts 16 px past the first one's end.
    expect((panels[1]?.left ?? 0) - (panels[0]?.right ?? 0)).toBe(16);
    const zero = d.svg.querySelector('[data-part="zero"]')?.getAttribute("d") ?? "";
    expect(zero.match(/M/gu)).toHaveLength(2);
    const nav = navigator(d.model, d.lay);
    drawSelection(d.svg, d.model, d.lay, { kind: "bar", row: 0, part: undefined }, nav);
    // Each panel's bar, none spanning the gap between.
    const kept = rects(d.svg.querySelector(REGION));
    expect(kept).toHaveLength(2);
    expect(kept[1]?.[2]).toBeCloseTo(panels[1]?.at(8) ?? 0, 1);
  });

  it("draws a mirror's sides back to back, a baseline each in the spine and a kept bar per side", () => {
    const pyramid: ChartSpec = {
      x: {},
      data: categories(["90+", "45-50"], [], {
        series: named(["Male", [12, 40]], ["Female", [20, 36]]),
      }),
      mark: { mark: "bar", arrange: "mirror", keys: [{ key: "Female", slot: 3 }] },
    };
    const d = draw(pyramid, 320);
    const [male, female] = d.lay.projection.panels ?? [];
    const paths = [...d.svg.querySelectorAll<SVGPathElement>('[data-part="bar"] > path')];
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "3"]);
    const [left, right] = paths.map((p) => p.getBBox());
    expect((left?.x ?? 0) + (left?.width ?? 0)).toBeCloseTo(male?.right ?? -1);
    expect(left?.x).toBeCloseTo(male?.at(40) ?? -1);
    expect(right?.x).toBeCloseTo(female?.left ?? -1);
    expect((female?.left ?? 0) - (male?.right ?? 0)).toBe(8);
    // Each baseline is 1 px just outside its side's bars, inside the spine.
    const zero = d.svg.querySelector('[data-part="zero"]')?.getAttribute("d") ?? "";
    const xs = [...zero.matchAll(/M([\d.]+) /gu)].map((x) => Number(x[1]));
    expect(xs).toHaveLength(2);
    // Snapped to device px, each line's middle within half a px of the edge's.
    expect(Math.abs((xs[0] ?? 0) - (male?.right ?? 0) - 0.5)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((xs[1] ?? 0) - (female?.left ?? 0) + 0.5)).toBeLessThanOrEqual(0.5);
    const heads = [...d.svg.querySelectorAll('[data-part="head"] text')];
    expect(heads.map((t) => t.textContent)).toEqual(["Male", "Female"]);
    const nav = navigator(d.model, d.lay);
    drawSelection(d.svg, d.model, d.lay, { kind: "bar", row: 1, part: undefined }, nav);
    expect(rects(d.svg.querySelector(REGION))).toHaveLength(2);
  });

  it("folds a split on a phone into bars one under another, with no heads", () => {
    const d = draw(split, 320);
    expect(d.lay.projection.panels).toBeUndefined();
    expect(d.svg.querySelector('[data-part="head"]')?.childElementCount).toBe(0);
    const [daily, weekly] = [
      ...d.svg.querySelectorAll<SVGPathElement>('[data-part="bar"] > path'),
    ].map((p) => p.getBBox());
    expect(daily?.x).toBeCloseTo(d.lay.projection.xAt(0));
    expect(weekly?.x).toBeCloseTo(d.lay.projection.xAt(0));
    expect(weekly?.y ?? 0).toBeGreaterThan(daily?.y ?? 0);
  });

  it("draws a rule in every split panel, once folded, and either side of a diverging 0", () => {
    const aim = (spec: ChartSpec) => reffed(spec, [10, "Aim"]);
    const xs = (d: Drawn) => {
      const path = d.svg.querySelector('[data-part="rule"]')?.getAttribute("d") ?? "";
      // Each 1 px line's centre, half a px past the pixel edge it is snapped to.
      return [...path.matchAll(/M([\d.]+) /gu)].map((m) => Number(m[1]) - 0.5);
    };
    const panelled = draw(aim(split), 600);
    const panels = panelled.lay.projection.panels ?? [];
    expect(xs(panelled)).toEqual(panels.map((p) => snap(p.at(10), panelled.lay.projection.dpr)));
    expect(panelled.svg.querySelectorAll('[data-part="rule-label"] text')).toHaveLength(1);
    const folded = draw(aim(split), 320);
    expect(xs(folded)).toEqual([snap(folded.lay.projection.xAt(10), folded.lay.projection.dpr)]);
    const likert = draw(
      aim({
        x: {},
        data: categories(["Item 1"], [], { series: named(["Disagree", [30]], ["Agree", [40]]) }),
        mark: { mark: "bar", arrange: "diverge", left: 1 },
      }),
      600,
    );
    const f = likert.lay.projection;
    expect(xs(likert)).toEqual([snap(f.xAt(-10), f.dpr), snap(f.xAt(10), f.dpr)]);
  });

  it("sets the names above the bars on a phone", () => {
    const d = draw(ages, 320);
    expect(d.lay.left).toBe(0);
    const first = d.svg.querySelector('[data-part="y"] > text');
    expect(first?.getAttribute("text-anchor")).toBe("start");
    // A 19 px name line, 2 px, then a 24 px row: 45 px at 13 px text.
    expect(d.lay.projection.height).toBe(3 * 45);
  });
});

const latency = (count: number): ChartSpec => ({
  x: { label: "Latency" },
  data: boxes(
    ["search", "export", "login"],
    per(count, (k) => ({
      key: k === 0 ? "Before" : "After",
      low: [120, 300, 40],
      q1: [180, 900, 60],
      median: [240, 1400, 75],
      q3: [410, 2100, 90],
      high: [760, 4000, 130],
      outliers: [[1100, 2600], [], [400]],
    })),
  ),
  mark: { mark: "box", keys: [{ key: "After", slot: 4 }] },
});

describe("a box plot", () => {
  it("draws each series' boxes, whiskers and hollow outliers in its slot, the median in ink", () => {
    const d = draw(latency(2), 600);
    for (const part of ["box", "whisker", "outlier"]) {
      expect(
        series(d, part).map((p) => p.getAttribute("data-series")),
        part,
      ).toEqual(["1", "4"]);
    }
    const [box, whisker, outlier] = ["box", "whisker", "outlier"].map(
      (part) => series(d, part)[1] as Element,
    );
    const slot = token(box as Element, "var(--cp-series-4)");
    expect(getComputedStyle(box as Element).fill).toBe(slot);
    const w = getComputedStyle(whisker as Element);
    expect([w.stroke, w.strokeWidth, w.fill]).toEqual([slot, "2px", "none"]);
    const o = getComputedStyle(outlier as Element);
    expect([o.stroke, o.strokeWidth, o.fill]).toEqual([slot, "1.5px", "none"]);
    const median = d.svg.querySelector('[data-part="median"]') as Element;
    expect(getComputedStyle(median).fill).toBe(token(median, "var(--cp-ink)"));
    // Two series in three rows: six ticks, each 2 px wide and 3 px past its 10 px box.
    expect(median.getAttribute("d")?.match(/M/g)).toHaveLength(6);
    expect((median as SVGPathElement).getBBox().height).toBeGreaterThan(16);
  });

  it("draws upright gridlines at the x ticks, no row hairlines, and a zero line only where x holds 0", () => {
    const d = draw(latency(1), 600);
    const grid = d.svg.querySelector('[data-part="grid"]')?.getAttribute("d") ?? "";
    expect(grid).toMatch(/^M[\d.]+ 0V/u);
    expect(d.svg.querySelector('[data-part="rows"]')).toBeNull();
    expect(d.svg.querySelector('[data-part="value"]')).toBeNull();
    expect(d.lay.projection.height).toBe(3 * 24);
    // 40 to 4,000 nices down to 0 on a linear x, so the zero line stands there.
    expect(d.lay.xAxis.lo).toBe(0);
    expect(d.svg.querySelector('[data-part="zero"]')?.getAttribute("d")).toBe(
      `M${String(snap(d.lay.projection.xAt(0), 1) + 0.5)} 0V72`,
    );
    const log = draw({ ...latency(1), x: { type: "log", label: "Latency" } }, 600);
    expect(log.svg.querySelector('[data-part="zero"]')).toBeNull();
  });

  it("keeps the row's boxes, or the chosen series' box, with their whiskers, and turns its name ink", () => {
    const d = draw(latency(2), 600);
    const nav = navigator(d.model, d.lay);
    const kept = (part: number | undefined) => {
      drawSelection(d.svg, d.model, d.lay, { kind: "box", row: 1, part }, nav);
      return d.svg.querySelector(REGION)?.getAttribute("d") ?? "";
    };
    // A band across the plot at each box's height: one per series, or the chosen one alone.
    expect(kept(undefined).match(/M/g)).toHaveLength(2);
    expect(kept(1).match(/M/g)).toHaveLength(1);
    const m = d.model.marks[0];
    const box =
      m?.kind === "box" ? boxSegment(m, 1, 1, d.lay.projection, d.lay.rows[1]?.y ?? 0) : undefined;
    expect(box).toBeDefined();
    const { top, bottom } = box ?? { top: 0, bottom: 0 };
    const width = d.lay.projection.width;
    expect(kept(1)).toBe(`M0 ${num(top)}H${num(width)}V${num(bottom)}H0Z`);
    const names = [...d.svg.querySelectorAll('[data-part="y"] > text')];
    expect(names.map((n) => n.hasAttribute("data-selected"))).toEqual([false, true, false]);
  });

  it("draws an x rule down every row", () => {
    const d = draw(reffed(latency(1), [1000, "Target"]), 600);
    const rule = d.svg.querySelector('[data-part="area"] > [data-part="rule"]');
    const f = d.lay.projection;
    expect(rule?.getAttribute("d")).toBe(upright(f.xAt(1000), f.height, 1));
  });

  it("sets each name above its boxes on a phone", () => {
    const d = draw(latency(1), 320);
    expect(d.lay.gutters.axis).toBe(0);
    const names = [...d.svg.querySelectorAll('[data-part="y"] > text')];
    expect(names.map((n) => n.getAttribute("text-anchor"))).toEqual(["start", "start", "start"]);
  });
});

describe("a pie", () => {
  const land = (hole = false): ChartSpec => ({
    data: categories(
      ["Agriculture", "Forest", "Empty", "Housing & traffic", "Water", "Other land"],
      [[182_637, 106_839, 0, 50_000, null, 18_104]],
      { unit: "none" },
    ),
    mark: { mark: "pie", hole, unit: { other: "km²" }, keys: [{ key: "Forest", slot: 5 }] },
  });

  it("fills one path per slice above 0 in its slot, with no axis, gridline or tick", () => {
    const d = draw(land(), 600);
    const paths = series(d, "pie");
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "5", "3", "6"]);
    const forest = paths[1] as Element;
    expect(getComputedStyle(forest).fill).toBe(token(forest, "var(--cp-series-5)"));
    for (const part of ["grid", "zero", "rows"]) {
      expect(d.svg.querySelector(`[data-part="${part}"]`), part).toBeNull();
    }
    expect(d.svg.querySelector('[data-part="ticks"]')?.getAttribute("d")).toBe("");
    // The circle is as tall as the plot, centred on it.
    const box = (d.svg.querySelector('[data-part="pie"]') as SVGGElement).getBBox();
    expect(box.height).toBeCloseTo(240, 0);
    expect(box.x + box.width / 2).toBeCloseTo(d.lay.width / 2, 0);
  });

  it("labels the slices outside it in ink from 30rem, each joined to its rim by a muted leader", () => {
    const d = draw(land(), 600);
    const labels = [...d.svg.querySelectorAll('[data-part="end"] > text')];
    expect(labels).toHaveLength(2 * 4);
    expect(getComputedStyle(labels[0] as Element).fill).toBe(
      token(labels[0] as Element, "var(--cp-ink)"),
    );
    const leader = d.svg.querySelector('[data-part="leader"]') as Element;
    const l = getComputedStyle(leader);
    expect([l.stroke, l.strokeWidth, l.fill]).toEqual([
      token(leader, "var(--cp-ink-muted)"),
      "1px",
      "none",
    ]);
    expect(leader.getAttribute("d")?.match(/M/g)).toHaveLength(2 * 4);
  });

  it("draws no outside label on a phone", () => {
    const d = draw(land(), 288);
    expect(d.svg.querySelector('[data-part="end"] > text')).toBeNull();
    expect(d.svg.querySelector('[data-part="leader"]')).toBeNull();
    expect(d.lay.pie?.r).toBe(100);
  });

  it("writes a donut's total in its hole, the word muted over the value in ink at the larger size", async () => {
    // Measured in the face it is drawn in: the fallback's words are wider.
    await document.fonts.load('17px "Hanken Grotesk"');
    forgetMeasures();
    const d = draw(land(true), 600);
    const [label, total] = [...d.svg.querySelectorAll('[data-part="hole"] > text')];
    expect(label?.textContent).toBe("Total");
    expect(total?.textContent).toBe("357,580\u00A0km²");
    expect(getComputedStyle(label as Element).fill).toBe(
      token(label as Element, "var(--cp-ink-muted)"),
    );
    const t = getComputedStyle(total as Element);
    expect(t.fill).toBe(token(total as Element, "var(--cp-ink)"));
    expect(t.fontSize).toBe("17px");
    // The value fits the hole less 16 px, measured in the face it is drawn in.
    const inner = d.lay.pie?.inner ?? 0;
    expect((total as SVGTextElement).getComputedTextLength()).toBeLessThanOrEqual(2 * inner - 16);
    // A phone's 100 px hole leaves the total to the legend row.
    expect(draw(land(true), 288).svg.querySelector('[data-part="hole"]')).toBeNull();
  });
});

// The world's GDP by region and country, in USD.
const gdp: ChartSpec = {
  data: tree(
    {
      groups: [
        {
          key: "Asia",
          children: [
            { key: "China", value: 17.8e12 },
            { key: "Japan", value: 4.2e12 },
            { key: "India", value: 3.6e12 },
            { key: "Indonesia", value: 1.4e12 },
          ],
        },
        {
          key: "Americas",
          children: [
            { key: "United States", value: 27.4e12 },
            { key: "Brazil", value: 2.2e12 },
            { key: "Canada", value: 2.1e12 },
          ],
        },
        {
          key: "Europe",
          children: [
            { key: "Germany", value: 4.5e12 },
            { key: "France", value: 3e12 },
            { key: "Italy", value: 2.3e12 },
            { key: "Vatican City", value: 0 },
          ],
        },
      ],
    },
    { unit: "none" },
  ),
  mark: {
    mark: "tree",
    unit: { other: "USD" },
    format: { notation: "compact" },
    keys: [{ key: "Americas", slot: 2 }],
  },
};

describe("a treemap", () => {
  it("fills one path per slot with every tile of that slot, with no axis, gridline or tick", () => {
    const d = draw(gdp, 600);
    const paths = series(d, "tree");
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "2", "3"]);
    // A tile per drawn part, Vatican City's 0 drawing none.
    expect(paths.map((p) => p.getAttribute("d")?.match(/Z/g)?.length)).toEqual([4, 3, 3]);
    const americas = paths[1] as Element;
    expect(getComputedStyle(americas).fill).toBe(token(americas, "var(--cp-series-2)"));
    for (const part of ["grid", "zero", "rows"]) {
      expect(d.svg.querySelector(`[data-part="${part}"]`), part).toBeNull();
    }
    expect(d.svg.querySelector('[data-part="ticks"]')?.getAttribute("d")).toBe("");
    const box = (d.svg.querySelector('[data-part="tree"]') as SVGGElement).getBBox();
    expect([box.x, box.y, box.width, box.height]).toEqual([0, 18, d.lay.width, 222]);
  });

  it.each(["light", "dark"])(
    "labels each tile in its fill's contrast colour with no plate, %s, and heads each group in its muted name",
    (theme) => {
      root.setAttribute("data-theme", theme);
      const d = draw(gdp, 600);
      const labels = [...d.svg.querySelectorAll<SVGTextElement>('[data-part="tile"] > text')];
      expect(labels.map((t) => t.textContent)).toContain("United States");
      expect(labels.map((t) => t.textContent)).toContain("27T\u00A0USD");
      for (const label of labels) {
        const slot = label.getAttribute("data-series") ?? "";
        const tile = d.svg.querySelector(`[data-part="tree"] path[data-series="${slot}"]`);
        const t = getComputedStyle(label);
        expect(label.hasAttribute("data-halo"), label.textContent ?? "").toBe(false);
        expect(t.stroke).toBe("none");
        expect(contrast(t.fill, getComputedStyle(tile as Element).fill)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
      const heads = [...d.svg.querySelectorAll('[data-part="head"] > text')];
      expect(heads.map((h) => h.textContent)).toEqual(["Asia", "Americas", "Europe"]);
      const h = getComputedStyle(heads[0] as Element);
      expect(h.fill).toBe(token(heads[0] as Element, "var(--cp-ink-muted)"));
      expect(h.fontSize).toBe(getComputedStyle(labels[0] as Element).fontSize);
      // Each label stays inside its tile.
      labels.forEach((label, k) => {
        const b = label.getBBox();
        const tile = d.lay.tree?.tiles[d.lay.tree.labels[k]?.series ?? -1];
        expect(b.x + b.width).toBeLessThanOrEqual(tile?.right ?? 0);
      });
    },
  );

  it("gives a label on a tile the selection lightens the lightened fill's contrast colour", () => {
    root.setAttribute("data-theme", "dark");
    const d = draw(gdp, 600);
    drawSelection(d.svg, d.model, d.lay, { kind: "part", i: 0 }, navigator(d.model, d.lay));
    const labels = [...d.svg.querySelectorAll<SVGTextElement>('[data-part="tile"] > text')];
    const china = labels.filter((_, k) => d.lay.tree?.labels[k]?.series === 0);
    expect(china.length).toBeGreaterThan(0);
    const surface = rgbOf(token(d.svg, "var(--cp-surface-page)"));
    const rest = Number(getComputedStyle(d.svg).getPropertyValue("--cp-chart-rest"));
    for (const label of labels) {
      const chosen = china.includes(label);
      expect(label.hasAttribute("data-rest")).toBe(!chosen);
      const slot = label.getAttribute("data-series") ?? "";
      const tile = d.svg.querySelector(`[data-part="tree"] path[data-series="${slot}"]`);
      const fill = rgbOf(getComputedStyle(tile as Element).fill);
      const under = chosen
        ? fill
        : fill.map((v, c) => Math.round(rest * v + (1 - rest) * (surface[c] ?? 0)));
      const ink = getComputedStyle(label).fill;
      expect(contrast(ink, `rgb(${under.join(" ")})`)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("lays a phone's treemap on its 200 px plot", () => {
    const d = draw(gdp, 288);
    expect([d.lay.width, d.lay.height]).toEqual([286, 200]);
    expect(series(d, "tree")).toHaveLength(3);
  });
});

describe("a point chart", () => {
  const ages = (x: NonNullable<ChartSpec["x"]> = {}): ChartSpec => ({
    x,
    data: categories(["Holy See", "Monaco", "Japan"], [], {
      series: named(["Female", [60.4, 54.5, 51.1]], ["Male", [54.5, null, 48.4]]),
    }),
    mark: { mark: "point", keys: [{ key: "Male", slot: 3 }] },
  });

  it("draws a path of 10 px round dots per series in its slot on row hairlines", () => {
    const d = draw(ages(), 600);
    const paths = series(d, "point");
    expect(paths.map((p) => p.getAttribute("data-series"))).toEqual(["1", "3"]);
    expect(paths.map((p) => (p.getAttribute("d")?.match(/h0/g) ?? []).length)).toEqual([3, 2]);
    const dot = getComputedStyle(paths[1] as Element);
    expect(dot.stroke).toBe(token(paths[1] as Element, "var(--cp-series-3)"));
    expect([dot.strokeWidth, dot.strokeLinecap, dot.fill]).toEqual(["10px", "round", "none"]);
    expect(d.svg.querySelector('[data-part="rows"]')?.getAttribute("d")?.match(/M/g)).toHaveLength(
      3,
    );
    // The dots draw whole inside the plot, 7 px in from its ends.
    for (const p of paths) {
      const box = p.getBBox({ stroke: true });
      expect(box.x).toBeGreaterThanOrEqual(1.99);
      expect(box.x + box.width).toBeLessThanOrEqual(d.lay.projection.width - 1.99);
    }
  });

  it("draws upright gridlines at the x ticks, an x axis, and a zero line only for a 0 in x", () => {
    const d = draw(ages(), 600);
    const grid = d.svg.querySelector('[data-part="grid"]')?.getAttribute("d") ?? "";
    expect(grid).toMatch(/^M[\d.]+ 0V/u);
    expect(grid.match(/M/g)).toHaveLength(d.lay.xAxis.ticks.length);
    expect(d.svg.querySelector('[data-part="zero"]')).toBeNull();
    expect(d.svg.querySelector('[data-part="x"]')?.childElementCount).toBeGreaterThan(0);
    const zeroed = draw(ages({ zero: true }), 600);
    const zero = zeroed.svg.querySelector('[data-part="zero"]')?.getAttribute("d") ?? "";
    expect(zero).toBe(`M${String(snap(zeroed.lay.projection.xAt(0), 1) + 0.5)} 0V72`);
    const ticks = zeroed.lay.xAxis.ticks.filter((t) => t.value !== 0);
    expect(
      zeroed.svg.querySelector('[data-part="grid"]')?.getAttribute("d")?.match(/M/g),
    ).toHaveLength(ticks.length);
  });

  it("keeps each of the selected row's dots and sets its name at medium weight", () => {
    const d = draw(ages(), 600);
    const nav = navigator(d.model, d.lay);
    drawSelection(d.svg, d.model, d.lay, { kind: "point", row: 0, part: undefined }, nav);
    const region = d.svg.querySelector(REGION)?.getAttribute("d") ?? "";
    const xs = [...region.matchAll(/M([\d.]+) /g)].map((g) => Number(g[1])).sort((x, y) => x - y);
    const [male, female] = [d.lay.projection.xAt(54.5), d.lay.projection.xAt(60.4)];
    expect(xs).toEqual([expect.closeTo(male - 6, 0), expect.closeTo(female - 6, 0)]);
    const names = [...d.svg.querySelectorAll('[data-part="y"] > text')];
    expect(names.map((n) => n.hasAttribute("data-selected"))).toEqual([true, false, false]);
    expect(getComputedStyle(names[0] as Element).fontWeight).toBe("500");
    drawSelection(d.svg, d.model, d.lay, { kind: "point", row: 0, part: 1 }, nav);
    const one = d.svg.querySelector(REGION)?.getAttribute("d") ?? "";
    expect([...one.matchAll(/M([\d.]+) /g)].map((g) => Number(g[1]))).toEqual([
      expect.closeTo(male - 6, 0),
    ]);
    drawSelection(d.svg, d.model, d.lay, { kind: "point", row: 1, part: 1 }, nav);
    expect(d.svg.querySelector(REGION)).toBeNull();
  });

  const linked = (link: "range" | "arrow", male: (number | null)[]): ChartSpec => ({
    x: {},
    data: categories(["Holy See", "Monaco", "Japan"], [], {
      series: named(["Female", [60.4, 54.5, 51.1]], ["Male", male]),
    }),
    mark: { mark: "point", link, keys: [{ key: "Male", slot: 3 }] },
  });

  it("joins a range's two dots with a 4 px line under them, none at a gap", () => {
    const d = draw(linked("range", [54.5, null, 48.4]), 600);
    const link = d.svg.querySelector('[data-part="link"]') as SVGPathElement;
    const dots = d.svg.querySelector('[data-part="point"]');
    // Drawn before the dots, so they lie over its ends.
    expect(link.compareDocumentPosition(dots as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(link.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    const style = getComputedStyle(link);
    expect([style.strokeWidth, style.fill]).toEqual(["4px", "none"]);
    expect(style.stroke).toBe(token(link, "var(--cp-border-strong)"));
    const box = link.getBBox();
    const f = d.lay.projection;
    expect(box.x).toBeCloseTo(snap(f.xAt(48.4), f.dpr), 5);
    expect(box.x + box.width).toBeCloseTo(snap(f.xAt(60.4), f.dpr), 5);
    expect(d.svg.querySelector('[data-part="arrow"]')).toBeNull();
  });

  it("points an arrow from the first dot to an 8 px head at the second's edge, dropped when they crowd", () => {
    // Monaco's dots stand under 18 px apart, so only they draw.
    const d = draw(linked("arrow", [50, 54.6, 55]), 600);
    const f = d.lay.projection;
    const shaft = d.svg.querySelector('[data-part="arrow"]') as SVGPathElement;
    const head = d.svg.querySelector('[data-part="arrowhead"]') as SVGPathElement;
    expect(f.xAt(54.6) - f.xAt(54.5)).toBeLessThan(18);
    expect(head.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    expect(shaft.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    const style = getComputedStyle(shaft);
    expect([style.strokeWidth, style.fill]).toEqual(["2px", "none"]);
    expect(style.stroke).toBe(token(shaft, "var(--cp-ink-muted)"));
    expect(getComputedStyle(head).fill).toBe(token(head, "var(--cp-ink-muted)"));
    const heads = head.getBBox();
    // Holy See's head points left to its Male dot's edge; Japan's right to its.
    expect(heads.x).toBeCloseTo(snap(f.xAt(50), f.dpr) + 5, 5);
    expect(heads.x + heads.width).toBeCloseTo(snap(f.xAt(55), f.dpr) - 5, 5);
    expect(heads.height).toBeCloseTo(8 + (d.lay.rows[2]?.y ?? 0) - (d.lay.rows[0]?.y ?? 0), 0);
    expect(d.svg.querySelector('[data-part="link"]')).toBeNull();
  });

  it("sets the names above the dots on a phone", () => {
    const d = draw(ages(), 320);
    expect(d.lay.left).toBe(0);
    expect(d.svg.querySelector('[data-part="y"] > text')?.getAttribute("text-anchor")).toBe(
      "start",
    );
    // A 19 px name line, 2 px, the 10 px dots and 8 px: 39 px at 13 px text.
    expect(d.lay.projection.height).toBe(3 * 39);
  });
});

describe("a slope chart", () => {
  const pets = (right: readonly number[]): ChartSpec => ({
    y: { label: "Share of homes" },
    data: categories(["2005", "2015"], [], {
      series: named(
        ["Cats", [50, right[0] ?? null]],
        ["Dogs", [40, right[1] ?? null]],
        ["Horses", [null, right[2] ?? null]],
      ),
      refs: [{ key: "Target", value: 45 }],
    }),
    mark: {
      mark: "slope",
      keys: [
        { key: "Dogs", slot: 3 },
        { key: "Horses", slot: 5 },
      ],
    },
  });

  it("draws a 2 px line per series and 8 px round ends in its slot, over no axis or gridline", () => {
    const d = draw(pets([20, 10, 39]), 600);
    const lines = series(d, "slope");
    expect(lines.map((p) => p.getAttribute("data-series"))).toEqual(["1", "3", "5"]);
    expect(lines.map((p) => p.getAttribute("d") === "")).toEqual([false, false, true]);
    const line = getComputedStyle(lines[1] as Element);
    expect(line.stroke).toBe(token(lines[1] as Element, "var(--cp-series-3)"));
    expect([line.strokeWidth, line.fill]).toEqual(["2px", "none"]);
    const ends = series(d, "ends");
    expect(ends.map((p) => (p.getAttribute("d")?.match(/h0/g) ?? []).length)).toEqual([2, 2, 1]);
    const dot = getComputedStyle(ends[2] as Element);
    expect(dot.stroke).toBe(token(ends[2] as Element, "var(--cp-series-5)"));
    expect([dot.strokeWidth, dot.strokeLinecap, dot.fill]).toEqual(["8px", "round", "none"]);
    // Every end draws whole inside the plot's clip.
    for (const p of ends) {
      const box = p.getBBox({ stroke: true });
      expect(box.x).toBeGreaterThanOrEqual(-AREA_ROOM);
      expect(box.x + box.width).toBeLessThanOrEqual(d.lay.projection.width + AREA_ROOM);
    }
    for (const part of ["x", "y", "titles"]) {
      expect(d.svg.querySelector(`[data-part="${part}"]`)?.childElementCount).toBe(0);
    }
    for (const part of ["grid", "zero", "rows"]) {
      expect(d.svg.querySelector(`[data-part="${part}"]`)).toBeNull();
    }
    // The y rule runs across both columns.
    expect(d.svg.querySelector('[data-part="rule"]')?.getAttribute("d")).toBe(
      hairline(d.lay.projection.yAt(45), d.lay.projection.width, 1),
    );
  });

  it("names its columns above them and labels each end in ink beside it", () => {
    const d = draw(pets([20, 10, 39]), 600);
    const heads = [...d.svg.querySelectorAll('[data-part="head"] > text')];
    expect(heads.map((h) => h.textContent)).toEqual(["2005", "2015"]);
    const ends = [...d.svg.querySelectorAll('[data-part="end"] > text')];
    expect(ends.map((e) => e.textContent)).toEqual([
      "Cats 50",
      "Dogs 40",
      "Cats 20",
      "Dogs 10",
      "Horses 39",
    ]);
    const label = ends[0] as SVGTextElement;
    expect(getComputedStyle(label).fill).toBe(token(label, "var(--cp-ink)"));
    // "Cats 50" ends 8 px before the plot, centred on its dot.
    const plotLeft = d.lay.left;
    const box = label.getBBox();
    expect(box.x + box.width).toBeCloseTo(plotLeft - 8, 0);
    expect(box.y + box.height / 2).toBeCloseTo(d.lay.top + d.lay.projection.yAt(50), 0);
  });

  it("joins a label moved off its dot to it by a 1 px muted leader under the dots", () => {
    const d = draw(pets([34, 33, 31]), 600);
    const leader = d.svg.querySelector('[data-part="leader"]') as SVGPathElement;
    expect(leader.getAttribute("d")?.match(/M/g)).toHaveLength(2);
    const style = getComputedStyle(leader);
    expect([style.stroke, style.strokeWidth, style.fill]).toEqual([
      token(leader, "var(--cp-ink-muted)"),
      "1px",
      "none",
    ]);
    const area = d.svg.querySelector('[data-part="area"]') as Element;
    expect(leader.compareDocumentPosition(area) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(draw(pets([20, 10, 39]), 600).svg.querySelector('[data-part="leader"]')).toBeNull();
  });
});

describe("a scatter plot", () => {
  const countries = (
    x: NonNullable<ChartSpec["x"]> = {},
    y: NonNullable<ChartSpec["y"]> = {},
  ): ChartSpec => ({
    x: { label: "GDP per capita", ...x },
    y: { label: "Life expectancy", ...y },
    data: points([
      {
        key: "Europe",
        names: ["Albania", "Andorra", "Austria"],
        x: [18_920, 65_928, 61_000],
        y: [79.8, 84.1, 82],
      },
      { key: "Africa", names: ["Chad", "Kenya", "Mali"], x: [1_500, 5_200, null], y: [53, 62, 59] },
    ]),
    mark: {
      mark: "scatter",
      unit: { one: "country", other: "countries" },
      keys: [
        { key: "Europe", slot: 2 },
        { key: "Africa", slot: 5 },
      ],
    },
  });

  it("draws each series as one path of opaque circles in its slot, outlined in the surface", () => {
    const d = draw(countries());
    const paths = series(d, "scatter");
    expect(paths.map((p) => p.dataset["series"])).toEqual(["2", "5"]);
    // Mali has no x, so it draws no dot.
    expect(paths.map((p) => (p.getAttribute("d")?.match(/Z/g) ?? []).length)).toEqual([3, 2]);
    for (const p of paths) {
      const style = getComputedStyle(p);
      expect(style.fill).toBe(token(p, `var(--cp-series-${p.dataset["series"] ?? ""})`));
      expect([style.stroke, style.strokeWidth]).toEqual([token(p, "var(--cp-surface)"), "1px"]);
      expect([style.opacity, style.fillOpacity]).toEqual(["1", "1"]);
      // Every dot draws whole inside the plot.
      const box = p.getBBox({ stroke: true });
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(d.lay.projection.width);
      expect(box.y + box.height).toBeLessThanOrEqual(d.lay.projection.height);
    }
  });

  it("lays a later series' dot over an earlier one's, and a series' outlines over its own fills", () => {
    const d = draw({
      x: { label: "a", domain: [0, 100] },
      y: { label: "b", domain: [0, 100] },
      data: points([
        { key: "Europe", names: ["A", "B"], x: [50, 51], y: [50, 50] },
        { key: "Africa", names: ["C"], x: [52], y: [50] },
      ]),
      mark: { mark: "scatter" },
    });
    const [europe, africa] = series(d, "scatter");
    const f = d.lay.projection;
    const [a, b, c] = [50, 51, 52].map((v) => f.xAt(v));
    const cy = f.yAt(50);
    // B and C overlap: between their centres the pointer finds Africa's dot.
    const svg = d.svg.getBoundingClientRect();
    const hit = document.elementFromPoint(
      svg.left + d.lay.left + ((b ?? 0) + (c ?? 0)) / 2,
      svg.top + d.lay.top + cy,
    );
    expect(hit).toBe(africa);
    // A's outline crosses B's fill, and both lie in one path, whose strokes
    // all paint after its fills.
    const edge = new DOMPoint((a ?? 0) + 4, cy);
    expect((b ?? 0) - (a ?? 0)).toBeLessThan(8);
    expect(europe?.isPointInFill(edge)).toBe(true);
    expect(europe?.isPointInStroke(edge)).toBe(true);
    expect(getComputedStyle(europe as Element).paintOrder).toBe("normal");
  });

  it("draws gridlines at both axes' ticks and a zero line on each linear axis that holds 0", () => {
    const zeroed = draw(countries({ zero: true }, { zero: true }));
    const f = zeroed.lay.projection;
    const grid = zeroed.svg.querySelector('[data-part="grid"]')?.getAttribute("d") ?? "";
    const xTicks = zeroed.lay.xAxis.ticks.filter((t) => t.value !== 0);
    const yTicks = zeroed.lay.yAxis?.ticks.filter((t) => t.value !== 0) ?? [];
    expect(xTicks.length).toBeGreaterThan(1);
    expect(yTicks.length).toBeGreaterThan(1);
    expect(grid).toBe(
      [
        ...xTicks.map((t) => upright(t.at, f.height, f.dpr)),
        ...yTicks.map((t) => hairline(t.at, f.width, f.dpr)),
      ].join(""),
    );
    expect(zeroed.svg.querySelector('[data-part="zero"]')?.getAttribute("d")).toBe(
      upright(f.xAt(0), f.height, f.dpr) + hairline(f.yAt(0), f.width, f.dpr),
    );
    // With neither axis holding 0 there is no zero line.
    const away = draw(countries({ domain: [1_000, 70_000] }));
    expect(away.svg.querySelector('[data-part="zero"]')).toBeNull();
  });

  it("keeps a selected dot's colour in its place and lightens every other dot, with no mark or rule of its own", () => {
    const d = draw({
      x: { label: "a", domain: [0, 100] },
      y: { label: "b", domain: [0, 100] },
      data: points([
        { key: "Europe", names: ["A"], x: [40], y: [30] },
        { key: "Africa", names: ["B"], x: [41], y: [30] },
      ]),
      mark: { mark: "scatter" },
    });
    const f = d.lay.projection;
    drawSelection(
      d.svg,
      d.model,
      d.lay,
      { kind: "scatter", series: 0, i: 0 },
      navigator(d.model, d.lay),
    );
    // The selection draws no dot of its own and no rule: the rest lighten.
    expect(d.svg.querySelector('[data-part="selection"]')).toBeNull();
    const cx = f.xAt(40);
    const cy = f.yAt(30);
    const kept = d.svg.querySelector(REGION)?.getAttribute("d") ?? "";
    expect(kept.startsWith(`M${num(cx - 5)} ${num(cy)}a5 5 `)).toBe(true);
    drawSelection(d.svg, d.model, d.lay, undefined, navigator(d.model, d.lay));
    expect(d.svg.querySelector('[data-part="rest"]')).toBeNull();
    expect(d.svg.querySelector("[mask]")).toBeNull();
  });

  it("draws a gridline at every tick of a log axis and no zero line there", () => {
    const d = draw(countries({ type: "log" }, { zero: true }));
    const f = d.lay.projection;
    const grid = d.svg.querySelector('[data-part="grid"]')?.getAttribute("d") ?? "";
    for (const t of d.lay.xAxis.ticks) {
      expect(grid).toContain(upright(t.at, f.height, f.dpr));
    }
    expect(d.svg.querySelector('[data-part="zero"]')?.getAttribute("d")).toBe(
      hairline(f.yAt(0), f.width, f.dpr),
    );
  });
});

describe("a bubble chart", () => {
  const world: ChartSpec = {
    x: { label: "GDP per capita", domain: [0, 100] },
    y: { label: "Life expectancy", domain: [0, 100] },
    r: { label: "Population", format: { notation: "compact" } },
    data: points([
      { key: "Asia", names: ["Laos", "Nepal"], x: [50, 20], y: [50, 20], r: [90_000, 0] },
      { key: "Europe", names: ["Germany"], x: [52], y: [50], r: [1_440_000] },
    ]),
    mark: {
      mark: "scatter",
      keys: [
        { key: "Asia", slot: 3 },
        { key: "Europe", slot: 2 },
      ],
    },
  };
  it("paints the bubbles largest first across the series, so a small one lies on top", () => {
    const d = draw(world);
    const f = d.lay.projection;
    const paths = series(d, "scatter");
    // Nepal's size of 0 draws no dot; Laos, inside Germany, paints after it.
    expect(paths.map((p) => p.dataset["series"])).toEqual(["2", "3"]);
    const [germany, laos] = paths;
    const [lx, ly] = [f.xAt(50), f.yAt(50)];
    expect(germany?.getBBox().width).toBeCloseTo(48, 1);
    expect(laos?.getBBox().width).toBeCloseTo(12, 1);
    for (const p of paths) {
      const style = getComputedStyle(p);
      expect(style.fill).toBe(token(p, `var(--cp-series-${p.dataset["series"] ?? ""})`));
      expect([style.stroke, style.strokeWidth]).toEqual([token(p, "var(--cp-surface)"), "1px"]);
    }
    // At Laos's centre, inside Germany too, the page and the pointer both find Laos.
    const svg = d.svg.getBoundingClientRect();
    expect(document.elementFromPoint(svg.left + d.lay.left + lx, svg.top + d.lay.top + ly)).toBe(
      laos,
    );
    expect(navigator(d.model, d.lay).pick(lx, ly)).toEqual({ kind: "scatter", series: 0, i: 0 });
  });

  it("keeps a selected bubble to 1 px outside its edge", () => {
    const d = draw(world);
    const f = d.lay.projection;
    drawSelection(
      d.svg,
      d.model,
      d.lay,
      { kind: "scatter", series: 1, i: 0 },
      navigator(d.model, d.lay),
    );
    const [cx, cy] = [f.xAt(52), f.yAt(50)];
    const kept = d.svg.querySelector(REGION)?.getAttribute("d") ?? "";
    expect(kept.startsWith(`M${num(cx - 25)} ${num(cy)}a25 25 `)).toBe(true);
  });

  it("keys the sizes with two outlined circles on one baseline at the plot's sizes, hidden from readers", () => {
    for (const [width, largest] of [
      [600, 24],
      [300, 12],
    ] as const) {
      const d = draw(world, width);
      const key = sizeKey(d.model, d.lay);
      expect(key).toBeDefined();
      d.legend.append(key as HTMLElement);
      expect(key?.getAttribute("aria-hidden")).toBe("true");
      // 1.44M rounds down to 1M; a quarter of it draws half its radius.
      expect(key?.textContent).toBe("Population250K1M");
      const [small, large] = [...(key?.querySelectorAll("circle") ?? [])];
      const radius = largest * Math.sqrt(1_000_000 / 1_440_000);
      expect(Number(large?.getAttribute("r"))).toBeCloseTo(radius, 1);
      expect(Number(small?.getAttribute("r"))).toBeCloseTo(radius / 2, 1);
      const [a, b] = [small, large].map((c) => (c as SVGCircleElement).getBoundingClientRect());
      expect(a?.bottom).toBeCloseTo(b?.bottom ?? 0, 0);
      const style = getComputedStyle(large as Element);
      expect([style.fill, style.stroke, style.strokeWidth]).toEqual([
        "none",
        token(large as Element, "var(--cp-ink-muted)"),
        "1px",
      ]);
    }
    const plain = draw(stacked);
    expect(sizeKey(plain.model, plain.lay)).toBeUndefined();
  });
});

// Four hours of two days, Monday's first unsent.
const week = gridFrame({ names: ["0", "1", "2", "3"] }, { names: ["Mon", "Tue"] }, [
  [0, 3, 6, 9],
  [null, 12, 15, 18],
]);
// One row of two cells, a and b.
const pair = (values: (number | null)[]): Pick<ChartSpec, "data" | "mark"> => ({
  data: gridFrame({ names: ["a", "b"] }, { names: ["r"] }, [values]),
  mark: { mark: "cell" },
});

describe("a heatmap", () => {
  const grid = (colour: NonNullable<ChartSpec["colour"]>): ChartSpec => ({
    colour,
    data: week,
    mark: { mark: "cell" },
  });

  it.each(["sequential", "diverging"] as const)(
    "fills each class's cells with its step of the %s scale",
    (type) => {
      const d = draw(grid({ type, thresholds: [4, 8, 12, 16] }));
      const g = d.svg.querySelector('[data-part="cell"]');
      expect(g?.getAttribute("data-scale")).toBe(type);
      const paths = [...(g?.querySelectorAll<SVGPathElement>("path[data-step]") ?? [])];
      expect(paths.map((p) => p.dataset["step"])).toEqual(["1", "3", "5", "7", "9"]);
      const fills = paths.map((p) => getComputedStyle(p).fill);
      paths.forEach((p, k) => {
        expect(fills[k]).toBe(token(p, `var(--cp-${type}-${p.dataset["step"] ?? ""})`));
      });
      expect(new Set(fills).size).toBe(5);
    },
  );

  it("outlines a missing cell in the border colour with no fill", () => {
    const d = draw(grid({}));
    const missing = d.svg.querySelector<SVGPathElement>('[data-part="missing"]');
    expect(missing).not.toBeNull();
    const style = getComputedStyle(missing as SVGPathElement);
    expect([style.fill, style.stroke, style.strokeWidth]).toEqual([
      "none",
      token(missing as SVGPathElement, "var(--cp-border)"),
      "1px",
    ]);
  });

  it("names its rows and columns with no tick, gridline or row hairline, the gaps being the grid", () => {
    const d = draw(grid({}));
    expect([...d.svg.querySelectorAll('[data-part="y"] text')].map((t) => t.textContent)).toEqual([
      "Mon",
      "Tue",
    ]);
    expect([...d.svg.querySelectorAll('[data-part="x"] text')].map((t) => t.textContent)).toEqual([
      "0",
      "1",
      "2",
      "3",
    ]);
    expect(d.svg.querySelector('[data-part="ticks"]')?.getAttribute("d")).toBe("");
    for (const part of ["grid", "rows", "zero"]) {
      expect(d.svg.querySelector(`[data-part="${part}"]`)).toBeNull();
    }
  });
});

describe("a heatmap's selection and colour key", () => {
  const spec: ChartSpec = {
    colour: { label: "Posts", thresholds: [4, 8, 12, 16] },
    data: week,
    mark: { mark: "cell" },
  };
  // The key as the chart draws it, at the legend row's end.
  const keyed = (s: ChartSpec, width = 600) => {
    const d = draw(s, width);
    const key = colourKey(d.model, words, readMetrics(d.legend, "en").measure);
    if (key !== undefined) {
      d.legend.append(key);
    }
    return { ...d, key };
  };
  const box = (el: Element) => el.getBoundingClientRect();

  it("keeps the selected cell to its edges and turns its row and column names ink", () => {
    const d = draw(spec);
    drawSelection(
      d.svg,
      d.model,
      d.lay,
      { kind: "cell", row: 1, column: 2 },
      navigator(d.model, d.lay),
    );
    const kept = d.svg.querySelector(REGION)?.getAttribute("d") ?? "";
    const [x0, y0] = kept.slice(1).split(/[ H]/u).map(Number);
    const fill =
      d.lay.cells === undefined ? undefined : cellBox(d.lay.cells, 1, 2, d.lay.projection.dpr);
    expect([x0, y0]).toEqual([fill?.left ?? 0, fill?.top ?? 0]);
    const selected = [...d.svg.querySelectorAll("text[data-selected]")].map((t) => t.textContent);
    expect(selected).toEqual(["Tue", "2"]);
    const name = d.svg.querySelector('[data-part="x"] text[data-selected]') as Element;
    expect(getComputedStyle(name).fill).toBe(token(name, "var(--cp-ink)"));
    drawSelection(d.svg, d.model, d.lay, undefined, navigator(d.model, d.lay));
    expect(d.svg.querySelectorAll("text[data-selected]").length).toBe(0);
  });

  it("draws a swatch per class in its step, each threshold centred under its boundary", () => {
    const { key } = keyed(spec);
    expect(key?.getAttribute("aria-hidden")).toBe("true");
    expect(key?.querySelector('[data-part="label"]')?.textContent).toBe("Posts");
    const swatches = [...(key?.querySelectorAll<SVGRectElement>("rect[data-step]") ?? [])];
    expect(swatches.map((r) => r.dataset["step"])).toEqual(["1", "3", "5", "7", "9"]);
    swatches.forEach((r) => {
      expect([box(r).width, box(r).height]).toEqual([24, 12]);
      expect(getComputedStyle(r).fill).toBe(
        token(r, `var(--cp-sequential-${r.dataset["step"] ?? ""})`),
      );
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toEqual(["4", "8", "12", "16"]);
    labels.forEach((l, k) => {
      const centre = (box(l).left + box(l).right) / 2;
      const between =
        (box(swatches[k] as Element).right + box(swatches[k + 1] as Element).left) / 2;
      expect(Math.abs(centre - between)).toBeLessThan(0.6);
    });
    expect(key?.querySelector('[data-part="none"]')?.textContent).toBe("No data");
  });

  it("keeps the swatch of the selected cell's class, or the No data swatch for a missing cell, and lightens the rest", () => {
    const { legend, model } = keyed(spec);
    const m = model.marks[0] as CellModel;
    const swatches = [
      ...legend.querySelectorAll('[data-part="key"] :is([data-step], [data-part="missing"])'),
    ];
    const kept = () => swatches.map((r) => !r.hasAttribute("data-dim"));
    expect(legend.querySelector('[data-part="ring"]')).toBeNull();
    writeLegend(legend, cellReading(model, m, 1, 2, words));
    expect(kept()).toEqual([false, false, false, true, false, false]);
    expect(Number(getComputedStyle(swatches[0] as Element).opacity)).toBe(0.35);
    expect(Number(getComputedStyle(swatches[3] as Element).opacity)).toBe(1);
    writeLegend(legend, cellReading(model, m, 1, 0, words));
    expect(kept()).toEqual([false, false, false, false, false, true]);
    writeLegend(legend, overall(model, words) as NonNullable<ReturnType<typeof overall>>);
    expect(kept().every(Boolean)).toBe(true);
  });

  it("labels a diverging key's pivot under its middle swatch and thins crowded labels", () => {
    const diverging: ChartSpec = {
      colour: { type: "diverging", steps: 5, format: { maximumFractionDigits: 2 } },
      ...pair([-0.123, 0.987]),
    };
    const { key } = keyed(diverging);
    const middle = key?.querySelectorAll("rect[data-step]")[2] as Element;
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    const pivot = labels.find((l) => l.textContent === "0") as Element;
    expect(pivot).toBeDefined();
    expect(
      Math.abs(
        (box(pivot).left + box(pivot).right) / 2 - (box(middle).left + box(middle).right) / 2,
      ),
    ).toBeLessThan(0.6);
    for (let k = 1; k < labels.length; k++) {
      expect(box(labels[k] as Element).left).toBeGreaterThanOrEqual(
        box(labels[k - 1] as Element).right,
      );
    }
    expect(key?.querySelector('[data-part="none"]')).toBeNull();
  });

  it("keeps a diverging key's pivot when its crowded thresholds thin to the ends", () => {
    const { key } = keyed({
      colour: {
        type: "diverging",
        steps: 7,
        format: {
          style: "unit",
          unit: "celsius",
          maximumFractionDigits: 1,
          signDisplay: "exceptZero",
        },
      },
      ...pair([-2.6, 2.5]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toEqual(["-2.5°C", "0°C", "+2.5°C"]);
  });

  it("writes an inferred key's boundaries with the class width's fraction digits", () => {
    const { key } = keyed({
      // Three classes 0.5 wide from 0.
      colour: { steps: 3 },
      ...pair([0, 1.4]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toEqual(["0.5", "1.0"]);
  });

  it("writes an odd diverging key's half-class boundaries with no digit their values lack", () => {
    const { key } = keyed({
      // Five classes 2 wide about 0 break at -3, -1, 1 and 3; the pivot thins out -1 and 1.
      colour: { type: "diverging" },
      ...pair([-5, 5]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toEqual(["-3", "0", "3"]);
  });

  it("writes a computed pivot to three digits past its classes' width", () => {
    const { key } = keyed({
      // The mean of seven counts, 37.142857142857146, in classes 20 wide.
      colour: { type: "diverging", pivot: 260 / 7 },
      ...pair([12, 70]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toContain("37.143");
  });

  it.each([
    [5, ["-3", "0", "3"]],
    [4, ["-2", "0", "2"]],
  ])("writes a pivot just below 0 as 0, %i classes", (steps, kept) => {
    const { key } = keyed({
      colour: { type: "diverging", steps, pivot: -0.0001 },
      ...pair([-3, 3]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toEqual(kept);
  });

  it.each([
    [
      "a pivot just below 0 over a passed domain",
      { type: "diverging", steps: 5, pivot: -0.0001, domain: [-3, 3] },
      "0",
    ],
    ["a passed domain's boundary a hair from 0", { steps: 2, domain: [-0.1 - 0.2, 0.3] }, "0"],
    ["passed thresholds", { thresholds: [-1, -0.0001, 1] }, "-1 0 1"],
  ] as const)("writes %s without a signed zero", (_, colour, want) => {
    const { key } = keyed({
      colour,
      ...pair([-3, 3]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])].map(
      (l) => l.textContent,
    );
    expect(labels).toEqual(expect.arrayContaining(want.split(" ")));
    expect(labels.filter((t) => /^[-\u2212]0$/u.test(t))).toEqual([]);
  });

  it("writes boundaries finer than Intl's 100 fraction digits in scientific notation", () => {
    const { key } = keyed({
      // Four classes 2.5e-102 wide.
      colour: { steps: 4 },
      ...pair([0, 1e-101]),
    });
    const texts = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])].map(
      (l) => l.textContent,
    );
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.every((t) => ["2.5E-102", "5E-102", "7.5E-102"].includes(t))).toBe(true);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it.each([
    [4, ["0°C"]],
    [8, ["-3°C", "0°C", "+3°C"]],
  ])("keeps an even diverging key's pivot boundary through thinning, %i classes", (steps, kept) => {
    const { key } = keyed({
      colour: {
        type: "diverging",
        steps,
        format: { style: "unit", unit: "celsius", signDisplay: "exceptZero" },
      },
      ...pair([-2.6, 2.5]),
    });
    const labels = [...(key?.querySelectorAll('[data-part="thresholds"] > span') ?? [])];
    expect(labels.map((l) => l.textContent)).toEqual(kept);
  });
});

describe("a 2D histogram", () => {
  const spec: ChartSpec = {
    x: { type: "log" },
    data: gridFrame({ edges: [1_000, 10_000, 100_000] }, { edges: [-10, 0, 10, 20] }, [
      [1, 2],
      [3, 4],
      [5, 6],
    ]),
    mark: { mark: "cell" },
  };

  it("ticks its binned x and labels its binned y, with no gridline or zero line across the cells", () => {
    const d = draw(spec);
    expect(d.svg.querySelector('[data-part="ticks"]')?.getAttribute("d")).not.toBe("");
    expect([...d.svg.querySelectorAll('[data-part="y"] text')].map((t) => t.textContent)).toContain(
      "0",
    );
    for (const part of ["grid", "rows", "zero"]) {
      expect(d.svg.querySelector(`[data-part="${part}"]`)).toBeNull();
    }
    expect(d.svg.querySelectorAll('[data-part="cell"] path[data-step]').length).toBeGreaterThan(0);
  });
});
