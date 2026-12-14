/**
 * scene.ts — what a chart draws on its plot, as shapes in plot px: its
 * gridlines, and for a label the fills it may lie inside, the small marks
 * it must not cover and the lines it may cross.
 * @module
 */

import type { Point } from "../scale/reduce.js";

import { classOf } from "./classes.js";
import {
  areaShapes,
  barSegments,
  boxSegment,
  cellBox,
  dayBox,
  dotGroups,
  dotRadius,
  lineRuns,
  OUTLIER_RADIUS,
  pointAt,
  POINT_RADIUS,
  rectBoxes,
  ruleXs,
  scatterAt,
  snap,
  type Projection,
} from "./geometry.js";
import type { Layout } from "./layout.js";
import type { Model } from "./model.js";
import type { SeriesSlot } from "./plot.js";
import type { Box } from "./notes.js";

/** Where the plot's guide lines stand, in plot px before snapping: the
 *  gridlines, the zero lines and a band's row hairlines, each upright at an
 *  x or across at a y. */
export interface Guides {
  readonly grid: { readonly x: readonly number[]; readonly y: readonly number[] };
  readonly zero: { readonly x: readonly number[]; readonly y: readonly number[] };
  readonly rows: readonly number[];
}

/** The guides `lay` draws for `model`. A bar's, a point's and a box's value
 *  axis is x, so their gridlines and zero line stand upright, and a
 *  scatter's stand both ways; a point chart's, a box plot's and a scatter's
 *  zero is only a linear x's. A cell chart's gaps are its grid. Bars and
 *  cells fill their rows, and a box's whiskers lie on its row's line, so
 *  none draws a row's hairline. */
export function guides(model: Model, lay: Layout): Guides {
  const f = lay.projection;
  const m = model.primary;
  const gridX: number[] = [];
  const zeroX: number[] = [];
  if (m?.kind === "bar" || m?.kind === "point" || m?.kind === "box" || m?.kind === "scatter") {
    for (const t of lay.xAxis.ticks) {
      if (t.value !== 0 || model.x.type !== "linear") {
        gridX.push(t.at);
      }
    }
    if (m.kind !== "bar") {
      if (model.x.type === "linear" && lay.xAxis.lo <= 0 && lay.xAxis.hi >= 0) {
        zeroX.push(f.xAt(0));
      }
    } else if (lay.xAxis.lo <= 0 && lay.xAxis.hi >= 0) {
      // A mirror's baselines stand in its spine, each just outside its side's bars.
      const spine = m.arrange === "mirror";
      for (const p of f.panels ?? []) {
        zeroX.push(p.at(0) - (spine && !p.leftward ? 1 : 0));
      }
      if (f.panels === undefined) {
        zeroX.push(f.xAt(0));
      }
    }
  }
  const gridY: number[] = [];
  const zeroY: number[] = [];
  const y = m?.kind === "cell" ? undefined : lay.yAxis;
  for (const t of y?.ticks ?? []) {
    if (t.value === 0) {
      zeroY.push(t.at);
    } else {
      gridY.push(t.at);
    }
  }
  if (y !== undefined && zeroY.length === 0 && y.lo <= 0 && y.hi >= 0) {
    zeroY.push(f.yAt(0));
  }
  const rows =
    m?.kind === "bar" || m?.kind === "cell" || m?.kind === "box" ? [] : lay.rows.map((r) => r.y);
  return { grid: { x: gridX, y: gridY }, zero: { x: zeroX, y: zeroY }, rows };
}

/** A region a label may lie inside: its bounding box, its outline where it
 *  is not that box, and the series slot or scale step that fills it. */
export interface Fill {
  readonly box: Box;
  readonly outline?: readonly Point[];
  readonly series?: SeriesSlot;
  readonly step?: number;
}

export interface Line {
  readonly a: Point;
  readonly b: Point;
}

export interface Scene {
  readonly fills: readonly Fill[];
  /** Dots and other small marks, each its bounding box. */
  readonly marks: readonly Box[];
  /** Lines drawn over the fills: data lines, rules, whiskers, links and a
   *  missing cell's outline. */
  readonly lines: readonly Line[];
  /** The guides, drawn under the fills, which hide them. */
  readonly guides: readonly Line[];
}

/** A timeline dot's radius under its 6 px round cap. */
const DOT_RADIUS = 3;

const around = (x: number, y: number, r: number): Box => ({
  left: x - r,
  top: y - r,
  right: x + r,
  bottom: y + r,
});

const across = (y: number, from: number, to: number): Line => ({
  a: { x: from, y },
  b: { x: to, y },
});

const upright = (x: number, from: number, to: number): Line => ({
  a: { x, y: from },
  b: { x, y: to },
});

const outlined = (b: Box): Line[] => [
  across(b.top, b.left, b.right),
  across(b.bottom, b.left, b.right),
  upright(b.left, b.top, b.bottom),
  upright(b.right, b.top, b.bottom),
];

function bounds(points: readonly Point[]): Box {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  return { left, top, right, bottom };
}

// Each guide as the 1 px line `hairline` and `upright` draw it, on a device pixel.
function guideLines(g: Guides, f: Projection): Line[] {
  const at = (v: number) => snap(v, f.dpr) + 0.5;
  return [
    ...[...g.grid.x, ...g.zero.x].map((x) => upright(at(x), 0, f.height)),
    ...[...g.grid.y, ...g.zero.y, ...g.rows].map((y) => across(at(y), 0, f.width)),
  ];
}

/** What `lay` draws on its plot for `model`, but the notes and labels. A
 *  label's ground is read from it: `placeLabels` in layout.ts. */
export function sceneOf(model: Model, lay: Layout): Scene {
  const f = lay.projection;
  const fills: Fill[] = [];
  const marks: Box[] = [];
  const lines: Line[] = [];
  const ys = lay.rows.map((r) => r.y);
  const rowLine = (r: number) => snap(ys[r] ?? 0, f.dpr) + 0.5;
  // A missing cell draws only its outline.
  const edge = (b: Box) => {
    for (const l of outlined(b)) {
      lines.push(l);
    }
  };
  for (const m of model.marks) {
    switch (m.kind) {
      case "rect":
        for (const { series, box } of rectBoxes(m, f)) {
          fills.push({ box, series: m.series[series]?.slot ?? 1 });
        }
        break;
      case "line":
        m.series.forEach((_, k) => {
          for (const run of lineRuns(m, k, f)) {
            run.forEach((b, i) => {
              const a = run[i - 1];
              if (a !== undefined) {
                lines.push({ a, b });
              } else if (run.length === 1) {
                marks.push(around(b.x, b.y, 1));
              }
            });
          }
        });
        break;
      case "area":
        areaShapes(m, f).forEach((shapes, k) => {
          for (const outline of shapes) {
            fills.push({ box: bounds(outline), outline, series: m.series[k]?.slot ?? 1 });
          }
        });
        break;
      case "dot":
        m.rows.forEach((row, r) => {
          for (const g of dotGroups(row, f)) {
            marks.push(around(g.at, rowLine(r), DOT_RADIUS));
          }
        });
        break;
      case "bar":
        ys.forEach((cy, i) => {
          barSegments(m, i, f, cy, lay.bar).forEach((box, k) => {
            const s = m.series[k];
            if (box !== undefined && s !== undefined) {
              fills.push({ box, series: (s.x[i] ?? 0) < 0 ? s.below : s.slot });
            }
          });
        });
        break;
      case "point":
        ys.forEach((_, i) => {
          const at = m.series.map((_s, k) => pointAt(m, k, i, f));
          for (const x of at) {
            if (x !== undefined) {
              marks.push(around(x, rowLine(i), POINT_RADIUS));
            }
          }
          const [a, b] = at;
          if (m.link !== undefined && a !== undefined && b !== undefined) {
            lines.push(across(rowLine(i), Math.min(a, b), Math.max(a, b)));
          }
        });
        break;
      case "box":
        ys.forEach((cy, i) => {
          m.series.forEach((s, k) => {
            const g = boxSegment(m, k, i, f, cy);
            const b = s.boxes[i] ?? null;
            if (g === undefined || b === null) {
              return;
            }
            fills.push({ box: g, series: s.slot });
            const mid = snap((g.top + g.bottom) / 2, f.dpr);
            lines.push(
              across(mid, f.xAt(b.low), f.xAt(b.high)),
              upright(f.xAt(b.median), g.top, g.bottom),
            );
            for (const v of s.outliers[i] ?? []) {
              marks.push(around(f.xAt(v), mid, OUTLIER_RADIUS + 1));
            }
          });
        });
        break;
      case "scatter":
        for (const { series, i } of m.drawn) {
          const c = scatterAt(m, series, i, f);
          if (c !== undefined) {
            marks.push(around(c.x, c.y, dotRadius(m, series, i, f)));
          }
        }
        break;
      case "cell":
        if (lay.cells !== undefined) {
          const edges = lay.cells;
          m.values.forEach((row, r) => {
            row.forEach((v, c) => {
              const box = cellBox(edges, r, c, f.dpr);
              if (v === null) {
                edge(box);
              } else {
                fills.push({ box, step: m.classes.steps[classOf(m.classes, v)] ?? 1 });
              }
            });
          });
        }
        break;
      case "calendar":
        if (lay.days !== undefined) {
          const grid = lay.days;
          m.values.forEach((v, i) => {
            const box = dayBox(grid, i, f.dpr);
            if (v === null) {
              edge(box);
            } else {
              fills.push({ box, step: m.classes.steps[classOf(m.classes, v)] ?? 1 });
            }
          });
        }
        break;
      case "tree":
        lay.tree?.tiles.forEach((box, i) => {
          if (box !== undefined) {
            fills.push({ box, series: m.parts[i]?.slot ?? 1 });
          }
        });
        break;
      case "rule":
        if ("at" in m.place) {
          const at = m.place.at;
          for (const x of m.axis === "x" ? ruleXs(at, f) : []) {
            lines.push(upright(snap(x, f.dpr) + 0.5, 0, f.height));
          }
          if (m.axis === "y") {
            lines.push(across(snap(f.yAt(at), f.dpr) + 0.5, 0, f.width));
          }
        }
        break;
      case "slope":
      case "pie":
      case "text":
        break;
    }
  }
  return { fills, marks, lines, guides: guideLines(guides(model, lay), f) };
}

// Whether `a` and `b` share some area, an edge alone not counting.
export const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Whether line `l` passes through the inside of `b`, its edges not counting. */
export function crosses(l: Line, b: Box): boolean {
  // Liang–Barsky: the part of the line inside b's closed box, then whether
  // that part's middle lies inside its open one.
  let t0 = 0;
  let t1 = 1;
  const dx = l.b.x - l.a.x;
  const dy = l.b.y - l.a.y;
  for (const [p, q] of [
    [-dx, l.a.x - b.left],
    [dx, b.right - l.a.x],
    [-dy, l.a.y - b.top],
    [dy, b.bottom - l.a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
    } else {
      const t = q / p;
      if (p < 0) {
        t0 = Math.max(t0, t);
      } else {
        t1 = Math.min(t1, t);
      }
    }
  }
  if (t0 > t1) {
    return false;
  }
  const t = (t0 + t1) / 2;
  const x = l.a.x + t * dx;
  const y = l.a.y + t * dy;
  return x > b.left && x < b.right && y > b.top && y < b.bottom;
}

/** Whether `(x, y)` lies inside the closed shape through `outline`. */
export function within(outline: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  outline.forEach((p, k) => {
    const q = outline[k === 0 ? outline.length - 1 : k - 1] ?? p;
    if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) {
      inside = !inside;
    }
  });
  return inside;
}

/** The edges of a fill's outline. */
export function edges(fill: Fill): Line[] {
  const o = fill.outline;
  if (o === undefined) {
    return outlined(fill.box);
  }
  return o.map((b, k) => ({ a: o[k === 0 ? o.length - 1 : k - 1] ?? b, b }));
}
