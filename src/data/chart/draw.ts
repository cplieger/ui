/**
 * draw.ts — a chart's SVG and its legend row from a layout: attribute and
 * text writes only, and the metrics a layout needs, read outside any draw.
 * @module
 */

import { writer } from "../scale/format.js";
import { legendEntry } from "../legend/legend.js";
import { fontMeasure, type Measure } from "../scale/measure.js";

import {
  areaPaths,
  arrowPaths,
  barPaths,
  boxPaths,
  boxSegment,
  barSegments,
  bubblePaths,
  bucketEdges,
  calendarPaths,
  cellBox,
  cellPaths,
  contextPath,
  dayBox,
  dotGroups,
  dotPath,
  dotRadius,
  groupEdges,
  hairline,
  linePath,
  num,
  POINT_RADIUS,
  pointAt,
  piePaths,
  slicePath,
  stackSegments,
  pointPaths,
  rangePath,
  rectPaths,
  rulePath,
  ruleXs,
  scatterAt,
  scatterPaths,
  SLOPE_RADIUS,
  slopeEnds,
  slopePaths,
  snap,
  type Segment,
  tickPath,
  treePaths,
  upright,
} from "./geometry.js";
import { dayPlace } from "./calendar.js";
import type { Layout, Leader, Metrics, Note, Text } from "./layout.js";
import {
  drawnTotal,
  drawnValue,
  sampleValue,
  type LineModel,
  type Model,
  type ScatterModel,
} from "./model.js";
import type { SeriesSlot } from "./plot.js";
import { MARKER_RADIUS } from "./notes.js";
import { guides } from "./scene.js";
import { sliceAngles } from "./pie.js";
import type { Reading, Widths } from "./readout.js";
import type { Words } from "./words.js";
import type { Navigator, Selection } from "./select.js";

const SVG = "http://www.w3.org/2000/svg";

function svgEl(name: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

const px = (style: CSSStyleDeclaration, name: string, fallback: number): number => {
  const v = Number.parseFloat(style.getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
};

/**
 * What a layout reads from the page for `plot` (the chart's
 * `[data-part="plot"]`), in `locale`: its fonts, its line, row and plot
 * heights, the group gutters, the pointer's hit size, the root's rem and
 * the device pixel ratio. A layout read, so it runs on a render or a
 * resize, never inside a draw.
 */
export function readMetrics(plot: HTMLElement, locale: string | undefined): Metrics {
  // The face probes stay in the plot, out of its layout, so a repeat read
  // changes no tree: a page of charts would otherwise restyle per chart.
  let probe = plot.querySelector<HTMLElement>(":scope > span[data-mono]");
  let holeProbe = plot.querySelector<HTMLElement>(":scope > span[data-hole]");
  if (probe === null || holeProbe === null) {
    probe = document.createElement("span");
    probe.dataset["mono"] = "";
    holeProbe = document.createElement("span");
    holeProbe.dataset["hole"] = "";
    for (const p of [probe, holeProbe]) {
      Object.assign(p.style, { position: "absolute", visibility: "hidden" });
    }
    plot.append(probe, holeProbe);
  }
  const style = getComputedStyle(plot);
  const size = Number.parseFloat(style.fontSize) || 13;
  const read = {
    row: px(style, "--cp-chart-row", 24),
    nameLine: Math.ceil(size * px(style, "--cp-leading-ui", 1.35)),
    axisGroup: px(style, "--cp-chart-axis-gutter", 0),
    labelGroup: px(style, "--cp-chart-label-gutter", 0),
    height: px(style, "--cp-chart-height", 240),
    hit: px(style, "--cp-hit-min", 24),
    rem: Number.parseFloat(getComputedStyle(plot.ownerDocument.documentElement).fontSize) || 16,
  };
  const measure = fontMeasure(plot, locale);
  const mono = fontMeasure(probe, locale);
  const hole = fontMeasure(holeProbe, locale);
  const holeSize = Number.parseFloat(getComputedStyle(holeProbe).fontSize) || 16;
  return {
    measure,
    mono,
    hole,
    holeLine: Math.ceil(holeSize * 1.3),
    lineHeight: Math.ceil(size * 1.3),
    ...read,
    dpr: window.devicePixelRatio || 1,
  };
}

// A label on a scale step names the scale on its group, as a cell's does.
function texts(part: string, list: readonly Text[], mono = false, scale?: string): SVGElement {
  const g = svgEl("g", { "data-part": part });
  for (const t of list) {
    const text = svgEl("text", { x: num(t.x), y: num(t.y), "text-anchor": t.anchor });
    if (mono) {
      text.setAttribute("data-mono", "");
    }
    const ground = t.ground;
    if (ground === "halo") {
      text.setAttribute("data-halo", "");
    } else if (ground !== undefined) {
      text.setAttribute("data-on", "");
      if ("step" in ground) {
        text.setAttribute("data-step", String(ground.step));
        g.setAttribute("data-scale", scale ?? "sequential");
      } else {
        text.setAttribute("data-series", String(ground.series));
      }
    }
    text.textContent = t.text;
    g.append(text);
  }
  return g;
}

// A note's numbered marker at its point, moved in by up to AREA_ROOM px at
// the plot's edge so the area's clip never cuts the circle.
function marker(note: Note, f: Layout["projection"]): SVGElement {
  const r = MARKER_RADIUS;
  const inside = (v: number, hi: number) =>
    Math.min(Math.max(v, r - AREA_ROOM), Math.max(hi + AREA_ROOM - r, r - AREA_ROOM));
  const cx = inside(note.point.x, f.width);
  const cy = inside(note.point.y, f.height);
  const g = svgEl("g", { "data-part": "marker" });
  g.append(svgEl("path", { d: ring(cx, cy, r) }));
  // In Latin digits, as the notes list's decimal markers are, so a marker matches its item.
  g.append(texts("number", [{ text: String(note.number), x: cx, y: cy, anchor: "middle" }]));
  return g;
}

/** The px the area's clip leaves past each side of the plot: a line's or an
 *  area's selection spot, radius 4 and half its 2 px stroke, which also hold
 *  a dot's 3 px radius and a line's cap, so a mark at the plot's edge draws whole. */
export const AREA_ROOM = 5;

// The plot's marks inside a nested SVG that clips them to the plot outset
// by AREA_ROOM; its user space keeps 0 0 at the plot's corner.
function plotArea(
  model: Model,
  lay: Layout,
  others: readonly (LineModel | ScatterModel)[],
): SVGElement {
  const f = lay.projection;
  const w = num(f.width + 2 * AREA_ROOM);
  const h = num(f.height + 2 * AREA_ROOM);
  const area = svgEl("svg", {
    "data-part": "area",
    x: num(lay.left - AREA_ROOM),
    y: num(lay.top - AREA_ROOM),
    width: w,
    height: h,
    viewBox: `${String(-AREA_ROOM)} ${String(-AREA_ROOM)} ${w} ${h}`,
  });
  const guide = guides(model, lay);
  const grid = [
    ...guide.grid.x.map((x) => upright(x, f.height, f.dpr)),
    ...guide.grid.y.map((y) => hairline(y, f.width, f.dpr)),
  ];
  const zero = [
    ...guide.zero.x.map((x) => upright(x, f.height, f.dpr)),
    ...guide.zero.y.map((y) => hairline(y, f.width, f.dpr)),
  ].join("");
  const rows = guide.rows.map((y) => hairline(y, f.width, f.dpr));
  const primary = model.primary;
  if (grid.length > 0) {
    area.append(svgEl("path", { "data-part": "grid", d: grid.join("") }));
  }
  if (rows.length > 0) {
    area.append(svgEl("path", { "data-part": "rows", d: rows.join("") }));
  }
  if (zero !== "") {
    area.append(svgEl("path", { "data-part": "zero", d: zero }));
  }
  if (others.length > 0) {
    const context = svgEl("path", { "data-part": "context", d: contextPath(others, f) });
    if (primary?.kind === "scatter") {
      context.setAttribute("data-dots", "");
    }
    area.append(context);
  }
  const notes = new Map(lay.notes.map((n) => [n.mark, n]));
  const scale =
    primary?.kind === "cell" || primary?.kind === "calendar" ? primary.classes.type : undefined;
  model.marks.forEach((m, index) => {
    switch (m.kind) {
      case "rect": {
        const g = svgEl("g", { "data-part": "rect" });
        rectPaths(m, f).forEach((d, k) => {
          g.append(svgEl("path", { "data-series": String(m.series[k]?.slot ?? 1), d }));
        });
        area.append(g);
        break;
      }
      case "line": {
        const g = svgEl("g", { "data-part": "line" });
        m.series.forEach((s, k) => {
          g.append(svgEl("path", { "data-series": String(s.slot), d: linePath(m, k, f) }));
        });
        area.append(g);
        break;
      }
      case "area": {
        // "area" names the clipping svg, so the layers' group takes "layers".
        const g = svgEl("g", { "data-part": "layers" });
        areaPaths(m, f).forEach((d, k) => {
          g.append(svgEl("path", { "data-series": String(m.series[k]?.slot ?? 1), d }));
        });
        area.append(g);
        break;
      }
      case "dot": {
        const g = svgEl("g", { "data-part": "dot", "data-series": String(m.slot) });
        m.rows.forEach((row, r) => {
          const cy = snap(lay.rows[r]?.y ?? 0, f.dpr) + 0.5;
          g.append(svgEl("path", { d: dotPath(dotGroups(row, f), cy) }));
        });
        area.append(g);
        break;
      }
      case "bar": {
        const g = svgEl("g", { "data-part": "bar" });
        const ys = lay.rows.map((r) => r.y);
        for (const p of barPaths(m, ys, lay.bar, f)) {
          g.append(svgEl("path", { "data-series": String(p.slot), d: p.d }));
        }
        area.append(g);
        break;
      }
      case "point": {
        const ys = lay.rows.map((r) => r.y);
        // A link lies under its dots, which cover its ends.
        if (m.link === "range") {
          area.append(svgEl("path", { "data-part": "link", d: rangePath(m, ys, f) }));
        } else if (m.link === "arrow") {
          const { shafts, heads } = arrowPaths(m, ys, f);
          area.append(
            svgEl("path", { "data-part": "arrow", d: shafts }),
            svgEl("path", { "data-part": "arrowhead", d: heads }),
          );
        }
        const g = svgEl("g", { "data-part": "point" });
        pointPaths(m, ys, f).forEach((d, k) => {
          g.append(svgEl("path", { "data-series": String(m.series[k]?.slot ?? 1), d }));
        });
        area.append(g);
        break;
      }
      case "box": {
        // Each median tick lies over its box's cut, past its edges.
        const { series, medians } = boxPaths(
          m,
          lay.rows.map((r) => r.y),
          f,
        );
        const parts = (
          part: "whisker" | "box" | "outlier",
          key: "whiskers" | "boxes" | "outliers",
        ) => {
          const g = svgEl("g", { "data-part": part });
          for (const p of series) {
            g.append(svgEl("path", { "data-series": String(p.slot), d: p[key] }));
          }
          return g;
        };
        area.append(
          parts("whisker", "whiskers"),
          parts("box", "boxes"),
          parts("outlier", "outliers"),
          svgEl("path", { "data-part": "median", d: medians }),
        );
        break;
      }
      case "slope": {
        // Every line lies under every end, so no line crosses a dot.
        const { lines, ends } = slopePaths(m, f);
        const g = svgEl("g", { "data-part": "slope" });
        const dots = svgEl("g", { "data-part": "ends" });
        m.series.forEach((s, k) => {
          const slot = String(s.slot);
          g.append(svgEl("path", { "data-series": slot, d: lines[k] ?? "" }));
          dots.append(svgEl("path", { "data-series": slot, d: ends[k] ?? "" }));
        });
        area.append(g, dots);
        break;
      }
      case "scatter": {
        const g = svgEl("g", { "data-part": "scatter" });
        if (m.size === undefined) {
          scatterPaths(m, f).forEach((d, k) => {
            g.append(svgEl("path", { "data-series": String(m.series[k]?.slot ?? 1), d }));
          });
        } else {
          for (const p of bubblePaths(m, f)) {
            g.append(svgEl("path", { "data-series": String(p.slot), d: p.d }));
          }
        }
        area.append(g);
        break;
      }
      case "cell": {
        if (lay.cells === undefined) {
          break;
        }
        const g = svgEl("g", { "data-part": "cell", "data-scale": m.classes.type });
        const { classes, missing } = cellPaths(m, lay.cells, f.dpr);
        for (const c of classes) {
          g.append(svgEl("path", { "data-step": String(c.step), d: c.d }));
        }
        if (missing !== "") {
          g.append(svgEl("path", { "data-part": "missing", d: missing }));
        }
        area.append(g);
        break;
      }
      case "calendar": {
        if (lay.days === undefined) {
          break;
        }
        const g = svgEl("g", { "data-part": "cell", "data-scale": m.classes.type });
        const { classes, missing } = calendarPaths(m, lay.days, f.dpr);
        for (const c of classes) {
          g.append(svgEl("path", { "data-step": String(c.step), d: c.d }));
        }
        if (missing !== "") {
          g.append(svgEl("path", { "data-part": "missing", d: missing }));
        }
        area.append(g);
        break;
      }
      case "pie": {
        if (lay.pie === undefined) {
          break;
        }
        const g = svgEl("g", { "data-part": "pie" });
        for (const p of piePaths(m, lay.pie)) {
          g.append(svgEl("path", { "data-series": String(p.slot), d: p.d }));
        }
        area.append(g);
        if (lay.hole !== undefined) {
          const hole = texts("hole", [lay.hole.label, lay.hole.total]);
          hole.lastElementChild?.setAttribute("data-hole", "");
          area.append(hole);
        }
        break;
      }
      case "tree": {
        if (lay.tree === undefined) {
          break;
        }
        const g = svgEl("g", { "data-part": "tree" });
        for (const p of treePaths(m, lay.tree.tiles)) {
          g.append(svgEl("path", { "data-series": String(p.slot), d: p.d }));
        }
        area.append(g, texts("tile", lay.tree.labels));
        break;
      }
      case "rule":
        if ("at" in m.place) {
          const at = m.place.at;
          const d =
            m.axis === "x"
              ? ruleXs(at, f)
                  .map((x) => rulePath("x", x, f))
                  .join("")
              : rulePath("y", f.yAt(at), f);
          area.append(svgEl("path", { "data-part": "rule", d }));
        }
        break;
      case "text": {
        const note = notes.get(index);
        if (note !== undefined) {
          area.append(lay.numbered ? marker(note, f) : texts("note", note.lines, false, scale));
        }
        break;
      }
    }
  });
  if (lay.valueLabels.length > 0) {
    area.append(texts("value", lay.valueLabels));
  }
  if (lay.plotLabels.length > 0) {
    area.append(texts("rule-label", lay.plotLabels, false, scale));
  }
  return area;
}

const leaderPath = (list: readonly Leader[]): string =>
  list.map((l) => `M${num(l.from.x)} ${num(l.from.y)}L${num(l.to.x)} ${num(l.to.y)}`).join("");

/** Draws `model` laid out as `lay` into `svg`, replacing what it held,
 *  with `others`, small multiples' other panels' marks, faintly behind it. */
export function drawPlot(
  svg: SVGSVGElement,
  model: Model,
  lay: Layout,
  others: readonly (LineModel | ScatterModel)[] = [],
): void {
  const from = lay.clip === true ? lay.left : 0;
  const width = lay.clip === true ? lay.projection.width : lay.width;
  svg.setAttribute("width", num(width));
  svg.setAttribute("height", num(lay.height));
  svg.setAttribute("viewBox", `${num(from)} 0 ${num(width)} ${num(lay.height)}`);
  // A band x labels its columns, as a band y its rows, with no tick.
  const primary = model.primary;
  const band = primary?.kind === "cell" && "names" in primary.x;
  const ticks = svgEl("path", {
    "data-part": "ticks",
    transform: `translate(${num(lay.left)} ${num(lay.top + lay.projection.height)})`,
    d:
      band || lay.ticks === false
        ? ""
        : tickPath(
            lay.xAxis.ticks.map((t) => t.at),
            lay.projection.dpr,
          ),
  });
  const plot = plotArea(model, lay, others);
  svg.replaceChildren(
    texts("y", lay.yLabels, lay.mono),
    ticks,
    texts("x", lay.xLabels),
    texts("titles", lay.titles),
    texts("rule-label", lay.ruleLabels),
    texts("head", lay.heads),
    plot,
    texts("end", lay.endLabels),
  );
  if (lay.leaders.length > 0) {
    // Before the plot, so the dots cover the leaders' ends.
    plot.before(svgEl("path", { "data-part": "leader", d: leaderPath(lay.leaders) }));
  }
}

const ring = (cx: number, cy: number, radius: number): string => {
  const r = Number(num(radius));
  return `M${num(cx - r)} ${num(cy)}a${String(r)} ${String(r)} 0 1 0 ${String(2 * r)} 0a${String(r)} ${String(r)} 0 1 0 ${String(-2 * r)} 0`;
};

const box = (g: Segment): string =>
  `M${num(g.left)} ${num(g.top)}H${num(g.right)}V${num(g.bottom)}H${num(g.left)}Z`;

// The plot's mark groups, which a selection lightens outside its region;
// gridlines, rules, notes and labels stay as they are.
const MARKS = new Set([
  "rect",
  "line",
  "layers",
  "dot",
  "bar",
  "link",
  "arrow",
  "arrowhead",
  "point",
  "whisker",
  "box",
  "outlier",
  "median",
  "slope",
  "ends",
  "scatter",
  "cell",
  "pie",
  "tree",
]);

/** The region of the plot `sel` keeps at full colour: the bucket or its segment, a group's sub-columns or the
 *  chosen one, a bar row's bars or the chosen one, a point or box row's
 *  series or the chosen one, a scatter's dot, a cell, a day, a slice, a
 *  tile or a group, a slope column's ends, a timeline dot, or a row's band.
 *  Empty for a line's or an area's x, which `spots` marks instead. */
function selectionRegion(model: Model, lay: Layout, sel: Selection, nav: Navigator): Kept[] {
  const f = lay.projection;
  const m = model.primary;
  if (sel.kind === "rect" && m?.kind === "rect") {
    if (m.arrange === "group") {
      const subs = groupEdges(m, sel.i, f);
      return m.series.flatMap((s, k) => {
        const v = s.y[sel.i] ?? 0;
        const sub = subs[k];
        const chosen = sel.part === undefined || sel.part === k;
        return chosen && v > 0 && sub !== undefined
          ? [{ ...sub, top: f.yAt(v), bottom: f.yAt(0) }]
          : [];
      });
    }
    if (sel.part !== undefined) {
      const g = stackSegments(m, sel.i, f)[sel.part];
      return g === undefined ? [] : [g];
    }
    const { left, right } = bucketEdges(m, sel.i, f);
    const total = m.series.reduce((sum, s) => sum + Math.max(drawnValue(m, s, sel.i), 0), 0);
    return total > 0 ? [{ left, right, top: f.yAt(total), bottom: f.yAt(0) }] : [];
  }
  if (sel.kind === "bar" && m?.kind === "bar") {
    const cy = lay.rows[sel.row]?.y ?? 0;
    return barSegments(m, sel.row, f, cy, lay.bar).filter(
      (g, k): g is Segment => g !== undefined && (sel.part === undefined || sel.part === k),
    );
  }
  if (sel.kind === "point" && m?.kind === "point") {
    const cy = snap(lay.rows[sel.row]?.y ?? 0, f.dpr) + 0.5;
    return m.series.flatMap((_, k) => {
      const at = sel.part === undefined || sel.part === k ? pointAt(m, k, sel.row, f) : undefined;
      return at === undefined ? [] : [{ cx: at, cy, r: POINT_RADIUS + 1 }];
    });
  }
  if (sel.kind === "box" && m?.kind === "box") {
    // A series' band across the plot, so its whiskers and outliers keep
    // their colour with its box.
    const cy = lay.rows[sel.row]?.y ?? 0;
    return m.series.flatMap((_, k) => {
      const g =
        sel.part === undefined || sel.part === k ? boxSegment(m, k, sel.row, f, cy) : undefined;
      return g === undefined ? [] : [{ ...g, left: 0, right: f.width }];
    });
  }
  if (sel.kind === "scatter" && m?.kind === "scatter") {
    const c = scatterAt(m, sel.series, sel.i, f);
    return c === undefined ? [] : [{ cx: c.x, cy: c.y, r: dotRadius(m, sel.series, sel.i, f) + 1 }];
  }
  if (sel.kind === "cell" && m?.kind === "cell") {
    return lay.cells === undefined ? [] : [cellBox(lay.cells, sel.row, sel.column, f.dpr)];
  }
  if (sel.kind === "day" && m?.kind === "calendar") {
    return lay.days === undefined ? [] : [dayBox(lay.days, sel.i, f.dpr)];
  }
  if (sel.kind === "slice" && m?.kind === "pie") {
    const s = sliceAngles(m).find((a) => a.index === sel.i);
    return s === undefined || lay.pie === undefined
      ? []
      : [{ d: slicePath(lay.pie, s.from, s.to) }];
  }
  if ((sel.kind === "part" || sel.kind === "group") && m?.kind === "tree") {
    const b = sel.kind === "part" ? lay.tree?.tiles[sel.i] : lay.tree?.groups[sel.i];
    return b === undefined || (sel.kind === "group" && (m.groups[sel.i]?.value ?? 0) <= 0)
      ? []
      : [b];
  }
  if (sel.kind === "slope" && m?.kind === "slope") {
    // A chosen series is drawn again over the rest by `drawSelection`.
    return sel.part !== undefined
      ? []
      : m.series.flatMap((_, k) => {
          const p = slopeEnds(m, k, f)[sel.i];
          return p === undefined ? [] : [{ cx: p.x, cy: p.y, r: SLOPE_RADIUS + 1 }];
        });
  }
  if (sel.kind === "row" || sel.kind === "dot") {
    const ys = lay.rows.map((r) => r.y);
    const cy = ys[sel.row] ?? 0;
    if (sel.kind === "dot") {
      const at = nav.at(sel);
      return at === undefined ? [] : [{ cx: at, cy: snap(cy, f.dpr) + 0.5, r: DOT_REACH }];
    }
    // Half way to each neighbour row, or the plot's edge.
    const top = sel.row > 0 ? (cy + (ys[sel.row - 1] ?? 0)) / 2 : 0;
    const bottom = sel.row < ys.length - 1 ? (cy + (ys[sel.row + 1] ?? 0)) / 2 : f.height;
    return [{ left: 0, right: f.width, top, bottom }];
  }
  return [];
}

/** A part of a selection's kept region: a box, a circle or a slice's path. */
type Kept =
  | Segment
  | { readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly d: string };

const keptPath = (list: readonly Kept[]): string =>
  list.map((k) => ("d" in k ? k.d : "cx" in k ? ring(k.cx, k.cy, k.r) : box(k))).join("");

// Whether (x, y) lies in the kept region; a label lies inside a fill, and
// no slice holds one.
const inKept = (list: readonly Kept[], x: number, y: number): boolean =>
  list.some((k) =>
    "d" in k
      ? false
      : "cx" in k
        ? Math.hypot(x - k.cx, y - k.cy) <= k.r
        : x >= k.left && x <= k.right && y >= k.top && y <= k.bottom,
  );

// A dot's 3 px radius and the 1 px its round cap antialiases past it.
const DOT_REACH = 4;
const SPOT_RADIUS = 4;

/** A line's points or an area's layer tops at `sel`'s x, the chosen one's
 *  alone when a series is chosen, each a dot in its series' fill. */
function spots(model: Model, lay: Layout, sel: Selection): SVGElement[] {
  const f = lay.projection;
  const m = model.primary;
  const at: { slot: SeriesSlot; y: number }[] = [];
  if (sel.kind === "area" && m?.kind === "area" && drawnTotal(m, sel.i) !== null) {
    let top = 0;
    m.series.forEach((s, k) => {
      top += sampleValue(m, s, sel.i) ?? 0;
      if (sel.part === undefined || sel.part === k) {
        at.push({ slot: s.slot, y: f.yAt(top) });
      }
    });
  }
  if (sel.kind === "line" && m?.kind === "line") {
    m.series.forEach((s, k) => {
      const v = s.y[sel.i];
      if ((sel.part === undefined || sel.part === k) && v !== null && v !== undefined) {
        at.push({ slot: s.slot, y: f.yAt(v) });
      }
    });
  }
  if (
    at.length === 0 ||
    (m?.kind !== "line" && m?.kind !== "area") ||
    (sel.kind !== "line" && sel.kind !== "area")
  ) {
    return [];
  }
  const cx = f.xAt(m.x[sel.i] ?? 0);
  return at.map((p) =>
    svgEl("path", { "data-series": String(p.slot), d: ring(cx, p.y, SPOT_RADIUS) }),
  );
}

// A mask's id is the document's, so each plot keeps its own.
const maskIds = new WeakMap<SVGSVGElement, string>();
let maskSeq = 0;

/**
 * Draws `sel` over the plot `drawPlot` drew in `svg`, replacing the last:
 * the marks outside its region lighten under one alpha mask, a chosen slope
 * series is drawn again over the rest, and a line's or area's points at its
 * x take a dot each; none with no selection. A `synced` selection is
 * another panel's, which the stylesheet lightens less.
 */
export function drawSelection(
  svg: SVGSVGElement,
  model: Model,
  lay: Layout,
  sel: Selection | undefined,
  nav: Navigator,
  synced = false,
): void {
  svg.toggleAttribute("data-synced", synced && sel !== undefined);
  const area = svg.querySelector('[data-part="area"]');
  area?.querySelector(':scope > [data-part="selection"]')?.remove();
  area?.querySelector(':scope > [data-part="rest"]')?.remove();
  // A bar, point or box row's selection, and a cell's row and column, show
  // by their names' weight too, not by colour alone.
  const bandY = model.y.type === "band";
  // A calendar names its weekdays in every block, so the day's own block's name turns.
  const day =
    sel?.kind === "day" && lay.days !== undefined ? dayPlace(lay.days.weeks, sel.i) : undefined;
  svg.querySelectorAll('[data-part="y"] > text').forEach((name, r) => {
    const row =
      sel?.kind === "bar" ||
      sel?.kind === "point" ||
      sel?.kind === "box" ||
      (sel?.kind === "cell" && bandY);
    name.toggleAttribute(
      "data-selected",
      (row && sel.row === r) || (day !== undefined && day.block * 7 + day.row === r),
    );
  });
  svg.querySelectorAll('[data-part="x"] > text').forEach((name, k) => {
    const c = lay.xLabels[k]?.column;
    name.toggleAttribute("data-selected", sel?.kind === "cell" && c === sel.column);
  });
  const chosen = sel?.kind === "slope" ? sel.part : sel?.kind === "slice" ? sel.i : undefined;
  svg.querySelectorAll('[data-part="end"] > text').forEach((label, k) => {
    const s = lay.endLabels[k]?.series;
    label.toggleAttribute("data-selected", s !== undefined && s === chosen);
  });
  // A tree's selected part's label, both its lines, or its group's head.
  svg.querySelectorAll('[data-part="tile"] > text').forEach((label, k) => {
    const p = lay.tree?.labels[k]?.series;
    label.toggleAttribute("data-selected", sel?.kind === "part" && p === sel.i);
  });
  if (lay.tree !== undefined) {
    svg.querySelectorAll('[data-part="head"] > text').forEach((head, k) => {
      const g = lay.heads[k]?.series;
      head.toggleAttribute("data-selected", sel?.kind === "group" && g === sel.i);
    });
  }
  const marks = [...(area?.children ?? [])].filter((el) =>
    MARKS.has(el.getAttribute("data-part") ?? ""),
  );
  const m = model.primary;
  const s = m?.kind === "slope" && chosen !== undefined ? m.series[chosen] : undefined;
  const kept = sel === undefined ? [] : selectionRegion(model, lay, sel, nav);
  const region = keptPath(kept);
  const id = maskIds.get(svg) ?? `cp-chart-rest-${String(++maskSeq)}`;
  maskIds.set(svg, id);
  const lighten = area !== null && (region !== "" || s !== undefined);
  for (const el of marks) {
    if (lighten) {
      el.setAttribute("mask", `url(#${id})`);
    } else {
      el.removeAttribute("mask");
    }
  }
  // A label on a fill the selection lightens takes the lightened fill's contrast colour.
  area?.querySelectorAll("text[data-on]").forEach((t) => {
    const x = Number(t.getAttribute("x"));
    const y = Number(t.getAttribute("y"));
    t.toggleAttribute("data-rest", lighten && !inKept(kept, x, y));
  });
  if (area === null || sel === undefined) {
    return;
  }
  if (lighten) {
    const f = lay.projection;
    const room = {
      x: String(-AREA_ROOM),
      y: String(-AREA_ROOM),
      width: num(f.width + 2 * AREA_ROOM),
      height: num(f.height + 2 * AREA_ROOM),
    };
    const mask = svgEl("mask", {
      "data-part": "rest",
      id,
      maskUnits: "userSpaceOnUse",
      ...room,
    });
    mask.append(svgEl("rect", room));
    if (region !== "") {
      mask.append(svgEl("path", { "data-part": "kept", d: region }));
    }
    area.prepend(mask);
  }
  const g = svgEl("g", { "data-part": "selection" });
  if (m?.kind === "slope" && s !== undefined) {
    // The chosen series lies over the others where lines cross.
    const { lines, ends } = slopePaths({ ...m, series: [s] }, lay.projection);
    const slot = String(s.slot);
    const line = svgEl("g", { "data-part": "slope" });
    line.append(svgEl("path", { "data-series": slot, d: lines[0] ?? "" }));
    const dots = svgEl("g", { "data-part": "ends" });
    dots.append(svgEl("path", { "data-series": slot, d: ends[0] ?? "" }));
    g.append(line, dots);
  }
  const dots = spots(model, lay, sel);
  if (dots.length > 0) {
    const spot = svgEl("g", { "data-part": "spot" });
    for (const dot of dots) {
      spot.append(dot);
    }
    g.append(spot);
  }
  if (g.childElementCount === 0) {
    return;
  }
  // After the last mark, so rules, notes and labels stay over it.
  const last = marks.at(-1);
  if (last === undefined) {
    area.append(g);
  } else {
    last.after(g);
  }
}

function span(part: string): HTMLSpanElement {
  const el = document.createElement("span");
  el.dataset["part"] = part;
  return el;
}

// A slot of the legend row, which is a list.
function slot(part: string): HTMLLIElement {
  const el = document.createElement("li");
  el.dataset["part"] = part;
  return el;
}

function bdi(text: string): HTMLElement {
  const el = document.createElement("bdi");
  el.textContent = text;
  return el;
}

// A slot of the row itself never holds more than the row's width, so a long
// place, such as a 2D histogram's two bins, wraps on a phone instead of
// widening the page. min() since a min-inline-size beats any max.
const rowHeld = (px: number): string => `min(${num(px)}px, 100%)`;

/**
 * Builds the legend row's entries for readings shaped like `reading`: the
 * panel slot under `facets`, the x slot, a chip per named series with its
 * swatch, a bare value for a lone series, and a stack's total, each slot
 * kept at its width in `widths`.
 * With `chooses`, each chip name keeps the width its chosen weight needs.
 */
export function frameLegend(
  legend: HTMLElement,
  reading: Reading,
  widths: Widths,
  total: string,
  chooses = false,
): void {
  const at = slot("at");
  at.style.minInlineSize = rowHeld(widths.at);
  const parts = document.createDocumentFragment();
  if (reading.panel !== undefined) {
    const panel = slot("panel");
    panel.style.minInlineSize = rowHeld(widths.panel ?? 0);
    parts.append(panel);
  }
  parts.append(at);
  reading.entries.forEach((e, k) => {
    if (e.name === undefined) {
      const value = slot("value");
      value.style.minInlineSize = rowHeld(widths.values[k] ?? 0);
      parts.append(value);
      return;
    }
    const value = span("value");
    value.style.minInlineSize = `${num(widths.values[k] ?? 0)}px`;
    const entry = legendEntry({ "data-series": String(e.slot ?? 1) }, e.name, value);
    if (chooses) {
      entry.querySelector("bdi")?.setAttribute("data-name", e.name);
    }
    parts.append(entry);
  });
  if (reading.total !== undefined) {
    const whole = slot("total");
    const value = span("value");
    value.style.minInlineSize = `${num(widths.total)}px`;
    whole.append(total, " ", value);
    parts.append(whole);
  }
  legend.replaceChildren(parts);
  writeLegend(legend, reading);
}

// The largest of 1, 2 and 5 times a power of ten at or below `v`, above 0.
function roundDown(v: number): number {
  let p = 10 ** Math.floor(Math.log10(v));
  p = p * 10 <= v ? p * 10 : p > v ? p / 10 : p;
  const lead = v / p;
  return p * (lead >= 5 ? 5 : lead >= 2 ? 2 : 1);
}

/**
 * A bubble chart's size key, for the legend row's end: the r label, then a
 * circle for the r domain's high end rounded down to 1, 2 or 5 times a power
 * of ten and one for a quarter of that, each drawn at the size `lay` draws
 * it, with its value. `aria-hidden`, since every reading and the table give
 * each size. Undefined without bubbles.
 */
export function sizeKey(model: Model, lay: Layout): HTMLElement | undefined {
  const m = model.primary;
  const largest = lay.projection.bubble;
  if (m?.kind !== "scatter" || m.size === undefined || largest === undefined) {
    return undefined;
  }
  const { hi } = m.size;
  const top = roundDown(hi);
  const key = slot("size");
  key.setAttribute("aria-hidden", "true");
  key.append(model.spec.r?.label ?? "");
  for (const v of [top / 4, top]) {
    const r = largest * Math.sqrt(v / hi);
    // The 1 px outline lies half outside the circle's edge.
    const side = num(2 * r + 1);
    const svg = svgEl("svg", { width: side, height: side, viewBox: `0 0 ${side} ${side}` });
    svg.append(svgEl("circle", { cx: num(r + 0.5), cy: num(r + 0.5), r: num(r) }));
    const value = document.createElement("span");
    value.textContent = model.rText(v);
    key.append(svg, value);
  }
  return key;
}

/** A colour key swatch's size and the margin its svg keeps round it, in px. */
const SWATCH_W = 24;
const SWATCH_H = 12;
const SWATCH_PAD = 2;
/** The space between two swatches, as between two cells. */
const GAP_PX = 1;
/** The least room between two of the key's labels, in px. */
const KEY_LABEL_GAP = 4;

// The labels of `at` (centres in px) whose `widths` keep KEY_LABEL_GAP
// apart: all, every second from the first, or the first and last, each with
// `kept`, a diverging key's pivot, which no thinning drops; else `kept`
// alone, or the first alone without one.
function thinned(at: readonly number[], widths: readonly number[], kept?: number): number[] {
  const clear = (keep: readonly number[]) =>
    keep.every((k, j) => {
      const prev = keep[j - 1];
      return (
        prev === undefined ||
        (at[k] ?? 0) - (at[prev] ?? 0) >=
          ((widths[k] ?? 0) + (widths[prev] ?? 0)) / 2 + KEY_LABEL_GAP
      );
    });
  const all = at.map((_, k) => k);
  const ends = all.length < 2 ? all : [0, all.length - 1];
  const tries = [all, all.filter((k) => k % 2 === 0), ends].map((keep) =>
    kept === undefined || keep.includes(kept) ? keep : [...keep, kept].sort((a, b) => a - b),
  );
  return tries.find(clear) ?? (kept === undefined ? ends.slice(0, 1) : [kept]);
}

function swatchSvg(width: number): SVGElement {
  const h = num(SWATCH_H + 2 * SWATCH_PAD);
  const w = num(width);
  return svgEl("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}` });
}

/**
 * A cell chart's colour key, for the legend row's end: the colour scale's
 * label, a swatch per class in class order with each boundary's value under
 * it (thinned when they would touch), a diverging scale's pivot under the
 * middle swatch of an odd count or the middle boundary of an even one, kept
 * through any thinning, and a No data swatch when a cell is missing.
 * `aria-hidden`, since every reading and the table give each value.
 * Undefined without a cell mark, a grid's or a calendar's.
 */
export function colourKey(model: Model, words: Words, measure: Measure): HTMLElement | undefined {
  const m = model.primary;
  if (m?.kind !== "cell" && m?.kind !== "calendar") {
    return undefined;
  }
  const { classes } = m;
  const key = slot("key");
  key.setAttribute("aria-hidden", "true");
  const label = model.spec.colour?.label;
  if (label !== undefined && label !== "") {
    const head = span("label");
    head.textContent = label;
    key.append(head);
  }
  const n = classes.steps.length;
  const x = (k: number) => SWATCH_PAD + k * (SWATCH_W + GAP_PX);
  const scale = span("scale");
  const svg = swatchSvg(x(n) - GAP_PX + SWATCH_PAD);
  const g = svgEl("g", { "data-scale": classes.type });
  classes.steps.forEach((step, k) => {
    g.append(
      svgEl("rect", {
        "data-step": String(step),
        x: num(x(k)),
        y: num(SWATCH_PAD),
        width: num(SWATCH_W),
        height: num(SWATCH_H),
      }),
    );
  });
  svg.append(g);
  const write =
    classes.digits === undefined
      ? model.colourText
      : writer(model.spec.colour?.format, model.locale, { digits: classes.digits });
  const marks: { at: number; text: string }[] = classes.thresholds.map((t, k) => ({
    at: x(k + 1) - GAP_PX / 2,
    text: write(t),
  }));
  const pivot = model.spec.colour?.pivot ?? 0;
  let kept: number | undefined;
  if (classes.type === "diverging" && model.spec.colour?.thresholds === undefined) {
    if (n % 2 === 1) {
      kept = (n - 1) / 2;
      marks.splice(kept, 0, { at: x(kept) + SWATCH_W / 2, text: write(pivot) });
    } else {
      // `classes` makes an even count's middle boundary the pivot itself.
      kept = n / 2 - 1;
    }
  }
  const labels = span("thresholds");
  const keep = thinned(
    marks.map((t) => t.at),
    marks.map((t) => measure.number(t.text)),
    kept,
  );
  for (const k of keep) {
    const t = marks[k];
    if (t !== undefined) {
      const el = document.createElement("span");
      el.textContent = t.text;
      // The SVG keeps left-to-right geometry under right-to-left text, as the plot does.
      el.style.left = `${num(t.at)}px`;
      labels.append(el);
    }
  }
  scale.append(svg, labels);
  key.append(scale);
  const missing =
    m.kind === "calendar" ? m.values.includes(null) : m.values.some((row) => row.includes(null));
  if (missing) {
    const none = span("none");
    const box = swatchSvg(SWATCH_W + 2 * SWATCH_PAD);
    box.append(
      svgEl("path", {
        "data-part": "missing",
        d: `M${num(SWATCH_PAD + 0.5)} ${num(SWATCH_PAD + 0.5)}h${num(SWATCH_W - 1)}v${num(SWATCH_H - 1)}h${num(1 - SWATCH_W)}Z`,
      }),
    );
    const text = document.createElement("span");
    text.textContent = words.noData;
    none.append(box, text);
    key.append(none);
  }
  return key;
}

/** Writes `reading` into a legend row `frameLegend` built for its shape. */
export function writeLegend(legend: HTMLElement, reading: Reading): void {
  if (reading.panel !== undefined) {
    legend.querySelector(':scope > [data-part="panel"]')?.replaceChildren(bdi(reading.panel));
  }
  const at = legend.querySelector('[data-part="at"]');
  at?.replaceChildren(bdi(reading.at));
  const values = legend.querySelectorAll('[data-part="value"]');
  reading.entries.forEach((e, k) => {
    const el = values[k];
    if (el !== undefined) {
      el.textContent = e.value;
      if (e.name !== undefined) {
        el.parentElement?.toggleAttribute("data-selected", reading.chosen === k);
      }
    }
  });
  const total = values[reading.entries.length];
  if (total !== undefined) {
    total.textContent = reading.total ?? "";
  }
  // The other swatches lighten while a class is selected, as the plot's marks do.
  const swatches = legend.querySelectorAll(
    '[data-part="key"] :is([data-step], [data-part="missing"])',
  );
  swatches.forEach((swatch, k) => {
    const chosen = swatch.matches('[data-part="missing"]') ? -1 : k;
    swatch.toggleAttribute("data-dim", reading.swatch !== undefined && reading.swatch !== chosen);
  });
}
