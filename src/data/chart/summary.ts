/**
 * summary.ts — a chart's words for a screen reader and for everyone: the
 * plot's short description and the visible summary under the title.
 * @module
 */

import type { Unit } from "../../core/format/format.js";
import { grainStep, writer } from "../scale/format.js";
import { grainsBetween } from "../scale/time.js";

import {
  barTotal,
  bucketTotal,
  bucketUnknown,
  cellCount,
  cellOrder,
  pointLink,
  sampleTotal,
  sampleValue,
  seriesSum,
  slopeChange,
  type BarModel,
  type BoxModel,
  type CalendarModel,
  type CellAxis,
  type CellModel,
  type DotModel,
  type FacetsModel,
  type Model,
  type PieModel,
  type PointModel,
  type RectModel,
  type SampleModel,
  type ScatterModel,
  type SeriesModel,
  type SlopeModel,
  type TreeModel,
} from "./model.js";
import {
  boxPart,
  bucketText,
  cellPlaceText,
  cellsText,
  cellValueText,
  changeText,
  daysText,
  counted,
  domainText,
  dotsText,
  lastSample,
  lastStack,
  linkText,
  dotValue,
  measureText,
  measuresOf,
  groupsText,
  partName,
  partsText,
  partAmount,
  panelCount,
  rowsText,
  sliceShare,
  totalWord,
  treeShare,
} from "./readout.js";
import type { Words } from "./words.js";

/** The one step between every neighbour in `steps`, or undefined when they differ. */
function evenStep(steps: readonly number[]): number | undefined {
  const first = steps[0];
  return first !== undefined && steps.every((s) => s === first) ? first : undefined;
}

// The one size of every span `[from, to)` of `spans`, in words: whole
// calendar units at a coarser grain than the minute, which a month's or a
// clock change's length in ms would hide, else a duration on a time x.
function sizeText(
  model: Model,
  spans: readonly (readonly [number, number])[],
  words: Words,
): string {
  const { grain } = model;
  if (model.x.type === "time" && grain !== "minute") {
    const count = evenStep(spans.map(([a, b]) => grainsBetween(a, b, grain, model.timeZone)));
    return count === undefined ? "" : words.every(grainStep(count, grain, model.locale));
  }
  const size = evenStep(spans.map(([a, b]) => b - a));
  if (size === undefined) {
    return "";
  }
  const text =
    model.x.type === "time" ? writer("duration", model.locale)(size / 1_000) : model.xText(size);
  return words.every(text);
}

function rectSummary(model: Model, m: RectModel, words: Words): string[] {
  const unit = model.spec.y?.unit;
  const total = m.shown.reduce((n, i) => n + bucketTotal(m, i), 0);
  const known = m.shown.some((i) => !bucketUnknown(m, i));
  const all = known ? counted(model.amountText(total), total, unit, model) : words.noData;
  const range = domainText(model, words);
  const part = (s: SeriesModel) => {
    const v = seriesSum(m, s);
    if (v === null) {
      return words.noData;
    }
    return m.arrange === "share" && total > 0 ? model.yText(v / total) : model.amountText(v);
  };
  const parts =
    known && m.series.length > 1 ? m.series.map((s) => `${s.name} ${part(s)}`).join(", ") : "";
  if (model.kind === "histogram") {
    const out = [words.binSummary(all, range)];
    if (parts !== "") {
      out.push(words.binParts(parts));
    }
    return out;
  }
  const every = sizeText(
    model,
    m.shown.map((i) => [m.x1[i] ?? 0, m.x2[i] ?? 0] as const),
    words,
  );
  const out = [words.stackSummary(all, every, range, parts)];
  // The open bucket is still filling, so a low count there is not a drop.
  const last = m.x1.length - 1;
  const closed = m.shown.filter((i) => !(m.open && i === last));
  if (m.arrange === "group") {
    // A group compares series, so its peak is one value, not a bucket's total.
    let peak: { i: number; s: SeriesModel; v: number } | undefined;
    for (const i of closed) {
      for (const s of m.series) {
        const v = s.y[i] ?? 0;
        if (v > (peak?.v ?? 0)) {
          peak = { i, s, v };
        }
      }
    }
    if (peak !== undefined) {
      const n = counted(model.amountText(peak.v), peak.v, unit, model);
      out.push(words.highest(peak.s.name, bucketText(model, m, peak.i, words), n));
    }
    return out;
  }
  let best = -1;
  for (const i of closed) {
    if (best === -1 || bucketTotal(m, i) > bucketTotal(m, best)) {
      best = i;
    }
  }
  if (best !== -1 && bucketTotal(m, best) > 0) {
    const n = bucketTotal(m, best);
    out.push(
      words.busiest(
        bucketText(model, m, best, words),
        counted(model.amountText(n), n, unit, model),
      ),
    );
  }
  return out;
}

// One series' last, low and high over the domain through `lineSeries`;
// `at(i)` is its value at sample `i`, null at a gap, written by `write`. An
// open last sample is still filling, so its value is no low or high.
function seriesSentence(
  m: SampleModel,
  name: string,
  at: (i: number) => number | null,
  last: number,
  write: (v: number) => string,
  words: Words,
): string {
  // A loop, since spreading a long series into Math.min overflows the stack.
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  const open = m.open ? m.x.length - 1 : -1;
  for (let i = m.from; i < m.to; i++) {
    const v = i === open ? null : at(i);
    if (v !== null) {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }
  const text = (v: number | null) => (v === null ? words.noData : write(v));
  const latest = text(last === -1 ? null : at(last));
  return words.lineSeries(
    name,
    last !== -1 && last === open ? words.soFar(latest) : latest,
    text(low <= high ? low : null),
    text(low <= high ? high : null),
  );
}

function lineSummary(model: Model, m: SampleModel, words: Words): string[] {
  const steps: (readonly [number, number])[] = [];
  for (let i = m.from + 1; i < m.to; i++) {
    steps.push([m.x[i - 1] ?? 0, m.x[i] ?? 0]);
  }
  const out = [words.lineSummary(domainText(model, words), sizeText(model, steps, words))];
  const yText = (v: number) => model.yText(v);
  for (const s of m.series) {
    // Under "share" a layer's share exists only where its stack is drawn.
    out.push(
      m.kind === "area" && m.arrange === "share"
        ? seriesSentence(m, s.name, (i) => sampleValue(m, s, i), lastStack(m), yText, words)
        : seriesSentence(m, s.name, (i) => s.y[i] ?? null, lastSample(m, s), yText, words),
    );
  }
  if (m.kind === "area" && m.series.length > 1) {
    const at = (i: number) => sampleTotal(m, i);
    const amount = (v: number) => model.amountText(v);
    out.push(seriesSentence(m, words.total, at, lastStack(m), amount, words));
  }
  return out;
}

/** Silent names shown before the rest are counted. */
const NAMED = 5;

function dotSummary(model: Model, m: DotModel, words: Words): string[] {
  const count = writer("number", model.locale);
  const rows = counted(count(m.rows.length), m.rows.length, model.spec.y?.unit, model);
  const dots = m.rows.reduce((n, r) => n + r.to - r.from, 0);
  const out = [
    words.dotSummary(domainText(model, words), rows, counted(count(dots), dots, m.unit, model)),
  ];
  let most: DotModel["rows"][number] | undefined;
  for (const r of m.rows) {
    if (most === undefined || r.to - r.from > most.to - most.from) {
      most = r;
    }
  }
  if (most !== undefined && most.to > most.from) {
    const n = most.to - most.from;
    out.push(words.most(most.name, counted(count(n), n, m.unit, model)));
  }
  const silent = m.rows.filter((r) => r.to === r.from).map((r) => r.name);
  if (silent.length > 0) {
    const names = silent.slice(0, NAMED).join(", ");
    const rest = silent.length - NAMED;
    out.push(words.silent(rest > 0 ? `${names} ${words.more(count(rest))}` : names));
  }
  return out;
}

// The rows holding the highest and the lowest of `at`, the first in the
// app's order on a tie, and how many rows hold a value; none when every
// row is a gap.
function barExtremes(
  names: readonly string[],
  at: (i: number) => number | null,
): { high: number; low: number; held: number } | undefined {
  let high = -1;
  let low = -1;
  let held = 0;
  names.forEach((_, i) => {
    const v = at(i);
    if (v === null) {
      return;
    }
    held += 1;
    if (high === -1 || v > (at(high) ?? v)) {
      high = i;
    }
    if (low === -1 || v < (at(low) ?? v)) {
      low = i;
    }
  });
  return high === -1 ? undefined : { high, low, held };
}

// One series' extremes in words; name is "" for a chart's one series. A
// lone row or rows all alike read once, since their highest and lowest
// would name one row twice or a tie as an extreme.
function extremesText(
  words: Words,
  name: string,
  e: { high: number; low: number; held: number },
  at: (i: number) => number | null,
  place: (i: number) => string,
  value: (i: number) => string,
  apart: (high: string, low: string) => string,
): string {
  if (e.held === 1) {
    return words.only(name, place(e.high));
  }
  return at(e.high) === at(e.low)
    ? words.alike(name, value(e.high))
    : apart(place(e.high), place(e.low));
}

function barSummary(model: Model, m: BarModel, words: Words): string[] {
  const names = model.y.type === "band" ? model.y.rows : [];
  const several = m.series.length > 1;
  const series = several ? words.seriesCount(writer("number", model.locale)(m.series.length)) : "";
  const out = [words.countSummary(rowsText(model, words), series)];
  const sentence = (name: string | undefined, at: (i: number) => number | null) => {
    const e = barExtremes(names, at);
    if (e === undefined) {
      return;
    }
    const value = (i: number) => model.xText(at(i) ?? 0);
    const place = (i: number) => `${names[i] ?? ""} ${value(i)}`;
    out.push(
      extremesText(words, name ?? "", e, at, place, value, (high, low) =>
        name === undefined ? words.extremes(high, low) : words.barSeries(name, high, low),
      ),
    );
  };
  for (const s of m.series) {
    // Under "share" a series' share exists only in a row whose total is above 0.
    const share = (i: number) => {
      const v = s.x[i] ?? null;
      const total = barTotal(m, i) ?? 0;
      return v === null || total <= 0 ? null : v / total;
    };
    sentence(several ? s.name : undefined, m.arrange === "share" ? share : (i) => s.x[i] ?? null);
  }
  if (several && (m.arrange === "stack" || m.arrange === "diverge" || m.arrange === "mirror")) {
    sentence(words.total, (i) => barTotal(m, i));
  }
  return out;
}

// The rows and series head, then each series' highest and lowest row, or
// on a time x its earliest and latest, since "highest" reads wrong of an
// instant; one series on a linear or log x through `extremes`; then a
// link's highest and lowest gap or change.
function pointSummary(model: Model, m: PointModel, words: Words): string[] {
  const names = model.y.type === "band" ? model.y.rows : [];
  const several = m.series.length > 1;
  const series = several ? words.seriesCount(writer("number", model.locale)(m.series.length)) : "";
  const out = [words.countSummary(rowsText(model, words), series)];
  const time = model.x.type === "time";
  for (const s of m.series) {
    const at = (i: number) => s.x[i] ?? null;
    const e = barExtremes(names, at);
    if (e === undefined) {
      continue;
    }
    const value = (i: number) => model.xText(at(i) ?? 0);
    const place = (i: number) => `${names[i] ?? ""} ${value(i)}`;
    out.push(
      extremesText(words, several ? s.name : "", e, at, place, value, (high, low) =>
        time
          ? words.spanSeries(s.name, low, high)
          : several
            ? words.barSeries(s.name, high, low)
            : words.extremes(high, low),
      ),
    );
  }
  const link = (i: number) => pointLink(m, i);
  const e = m.link === undefined ? undefined : barExtremes(names, link);
  if (e !== undefined) {
    const value = (i: number) => linkText(model, m, link(i) ?? 0);
    const place = (i: number) => `${names[i] ?? ""} ${value(i)}`;
    out.push(
      extremesText(words, totalWord(model, words), e, link, place, value, (high, low) =>
        words.barSeries(totalWord(model, words), high, low),
      ),
    );
  }
  return out;
}

// The columns and series head, each series' two ends and change, then the
// largest rise and fall, the first in series order on a tie; a series with
// a missing end has no change to rank.
function slopeSummary(model: Model, m: SlopeModel, words: Words): string[] {
  const n = m.series.length;
  const series = n > 1 ? words.seriesCount(writer("number", model.locale)(n)) : "";
  const out = [words.slopeSummary(domainText(model, words), series)];
  const end = (v: number | null | undefined) =>
    v === null || v === undefined ? words.noData : model.yText(v);
  let rise: { name: string; v: number } | undefined;
  let fall: { name: string; v: number } | undefined;
  for (const s of m.series) {
    const v = slopeChange(s);
    out.push(
      words.slopeSeries(s.name, end(s.y[0]), end(s.y[1]), v === null ? "" : changeText(model, v)),
    );
    if (v !== null && v > (rise?.v ?? 0)) {
      rise = { name: s.name, v };
    }
    if (v !== null && v < (fall?.v ?? 0)) {
      fall = { name: s.name, v };
    }
  }
  if (rise !== undefined) {
    out.push(words.rise(rise.name, changeText(model, rise.v)));
  }
  if (fall !== undefined) {
    out.push(words.fall(fall.name, changeText(model, fall.v)));
  }
  return out;
}

// The dots and series head, then each measure's highest and lowest dot, the
// first in series order, then the app's order, on a tie. A correlation is a
// statistic, which an app adds through its own summary.
function scatterSummary(model: Model, m: ScatterModel, words: Words): string[] {
  const n = m.series.length;
  const series = n > 1 ? words.seriesCount(writer("number", model.locale)(n)) : "";
  const out = [words.countSummary(dotsText(model, m, words), series)];
  const dots = m.series.flatMap((s, k) => (m.shown[k] ?? []).map((i) => ({ s, i })));
  const names = dots.map((d) => d.s.names[d.i] ?? "");
  for (const axis of measuresOf(m)) {
    const at = (j: number) => {
      const d = dots[j];
      return d === undefined ? null : dotValue(d.s, axis, d.i);
    };
    const e = barExtremes(names, at);
    if (e === undefined) {
      continue;
    }
    const write = axis === "x" ? model.xText : axis === "y" ? model.yText : model.rText;
    const value = (j: number) => write(at(j) ?? 0);
    const place = (j: number) => `${names[j] ?? ""} ${value(j)}`;
    const label = model.spec[axis]?.label ?? "";
    out.push(
      extremesText(words, label, e, at, place, value, (high, low) =>
        words.barSeries(label, high, low),
      ),
    );
  }
  return out;
}

// The rows and series head, then each series' rows with the highest and
// lowest median and the widest middle half, the first in the app's order on
// a tie, or a lone box whole; then the whiskers' convention.
function boxSummary(model: Model, m: BoxModel, words: Words): string[] {
  const names = model.y.type === "band" ? model.y.rows : [];
  const n = m.series.length;
  const series = n > 1 ? words.seriesCount(writer("number", model.locale)(n)) : "";
  const out = [words.countSummary(rowsText(model, words), series)];
  const t = model.xText;
  for (const s of m.series) {
    const median = (i: number) => s.boxes[i]?.median ?? null;
    const e = barExtremes(names, median);
    if (e === undefined) {
      continue;
    }
    if (e.held === 1) {
      out.push(words.only(s.name, `${names[e.high] ?? ""} ${boxPart(model, s, e.high, words)}`));
      continue;
    }
    const spread = (i: number) => {
      const b = s.boxes[i] ?? null;
      return b === null ? null : b.q3 - b.q1;
    };
    const w = barExtremes(names, spread)?.high ?? e.high;
    const wide = s.boxes[w];
    const place = (i: number) => `${names[i] ?? ""} ${t(median(i) ?? 0)}`;
    const widest = `${names[w] ?? ""} ${words.range(t(wide?.q1 ?? 0), t(wide?.q3 ?? 0))}`;
    out.push(words.boxSeries(s.name, place(e.high), place(e.low), widest));
  }
  if (m.whiskers !== undefined) {
    out.push(words.whiskersNote(m.whiskers));
  }
  return out;
}

// The cell count, then the highest and lowest cells in reading order, the
// first on a tie; a missing cell counts for nothing. No total, since cells
// need not add up.
function cellSummary(model: Model, m: CellModel, words: Words): string[] {
  let high: readonly [number, number] | undefined;
  let low: readonly [number, number] | undefined;
  const at = (c: readonly [number, number] | undefined) =>
    c === undefined ? null : (m.values[c[0]]?.[c[1]] ?? null);
  for (const c of cellOrder(model, m)) {
    const v = at(c);
    if (v === null) {
      continue;
    }
    if (high === undefined || v > (at(high) ?? v)) {
      high = c;
    }
    if (low === undefined || v < (at(low) ?? v)) {
      low = c;
    }
  }
  const place = (c: readonly [number, number] | undefined) =>
    c === undefined
      ? ""
      : `${cellPlaceText(model, m, c[0], c[1], words)}: ${cellValueText(model, at(c), words)}`;
  return [words.cellSummary(cellsText(model, m, words), place(high), place(low))];
}

// The day count, then the highest and lowest days, the earliest on a tie; a
// missing day and an open last day count for nothing.
function calendarSummary(model: Model, m: CalendarModel, words: Words): string[] {
  let high = -1;
  let low = -1;
  const last = m.open ? m.values.length - 1 : m.values.length;
  for (let i = 0; i < last; i++) {
    const v = m.values[i] ?? null;
    if (v === null) {
      continue;
    }
    if (high === -1 || v > (m.values[high] ?? v)) {
      high = i;
    }
    if (low === -1 || v < (m.values[low] ?? v)) {
      low = i;
    }
  }
  const place = (i: number) =>
    i === -1
      ? ""
      : `${model.dateText(m.day + i)}: ${cellValueText(model, m.values[i] ?? null, words)}`;
  return [words.cellSummary(daysText(model, m, words), place(high), place(low))];
}

// The whole, then each slice's share in the clockwise order.
function pieSummary(model: Model, m: PieModel, words: Words): string[] {
  const parts = m.slices.map((s, i) => `${s.name} ${sliceShare(model, m, i, words)}`);
  return [words.partsSummary(partAmount(model, m, m.total), parts.join(", "))];
}

/** A tree of one level's summary names this many of its largest parts:
 *  a sentence of every share in a treemap of many would not be read to
 *  its end, and the table holds them all. */
const LARGEST = 5;

// Two levels: the whole and each group's share, then the largest part. One
// level: the whole and its LARGEST largest parts, largest first, ties in
// the app's order, then how many more.
function treeSummary(model: Model, m: TreeModel, words: Words): string[] {
  const total = partAmount(model, m, m.total);
  const value = (i: number) => m.parts[i]?.value ?? null;
  const ranked = m.parts
    .map((_, i) => i)
    .filter((i) => value(i) !== null)
    .sort((a, b) => (value(b) ?? 0) - (value(a) ?? 0) || a - b);
  if (m.groups.length > 0) {
    const shares = m.groups.map((g) => `${g.name} ${treeShare(model, m, g.value)}`);
    const out = [words.partsSummary(total, shares.join(", "))];
    const top = ranked[0];
    const v = top === undefined ? 0 : (value(top) ?? 0);
    if (top !== undefined && v > 0) {
      out.push(
        words.largest(partName(m, top, words), partAmount(model, m, v), treeShare(model, m, v)),
      );
    }
    return out;
  }
  const named = ranked
    .slice(0, LARGEST)
    .map((i) => `${m.parts[i]?.name ?? ""} ${treeShare(model, m, value(i) ?? 0)}`);
  const rest = m.parts.length - named.length;
  if (rest > 0) {
    named.push(words.more(writer("number", model.locale)(rest)));
  }
  return [words.partsSummary(total, named.join(", "))];
}

/** Each rule's sentence, in frame order; under `facets` the chart's rules
 *  once, then each panel's own in panel order, its label after the panel's
 *  name through `panelAt`. */
export function ruleSentences(model: Model, words: Words): string[] {
  if (model.facets === undefined) {
    return [...rulesOf(model, model.marks, words), ...unplacedRules(model, words)];
  }
  // A panel's model holds its own marks, then the chart's, which are rules
  // alone beside facets.
  const { panels } = model.facets;
  const own = (p: Model) => p.marks.length - model.spec.marks.length;
  const [first] = panels;
  return [
    ...(first === undefined
      ? []
      : rulesOf(first.model, first.model.marks.slice(own(first.model)), words)),
    ...unplacedRules(model, words),
    ...panels.flatMap((p) => [
      ...rulesOf(p.model, p.model.marks.slice(0, own(p.model)), words, p.name),
      ...unplacedRules(p.model, words, p.name),
    ]),
  ];
}

// A ref the plot has no axis for, its value in the format of the values the
// frame's unit is on: a cell chart's colour, else the amounts.
function unplacedRules(model: Model, words: Words, panel?: string): string[] {
  const cells = model.primary?.kind === "cell" || model.primary?.kind === "calendar";
  return model.unplaced.rules.map((r) =>
    words.rule(
      panel === undefined ? r.label : words.panelAt(panel, r.label),
      cells ? model.colourText(r.value) : model.amountText(r.value),
    ),
  );
}

function rulesOf(model: Model, marks: Model["marks"], words: Words, panel?: string): string[] {
  const out: string[] = [];
  for (const m of marks) {
    if (m.kind === "rule") {
      const label = panel === undefined ? m.label : words.panelAt(panel, m.label);
      out.push(words.rule(label, m.axis === "x" ? model.xText(m.value) : model.yText(m.value)));
    }
  }
  return out;
}

/** Each note's sentence, in frame order: its x as the readings write it, on
 *  a scatter as its measure, on a calendar its instant's date; then each
 *  note the plot has no place for, at its plain value; in a panel of small
 *  multiples that place through `panelAt`. */
export function noteSentences(model: Model, words: Words, panel?: string): string[] {
  const out: string[] = [];
  const note = (at: string, text: string) =>
    words.note(panel === undefined ? at : words.panelAt(panel, at), text);
  for (const t of model.marks) {
    if (t.kind === "text") {
      const at =
        model.primary?.kind === "scatter" ? measureText(model, "x", t.x, words) : model.xText(t.x);
      out.push(note(at, t.text));
    }
  }
  const plain = writer("number", model.locale);
  for (const t of model.unplaced.notes) {
    out.push(note(plain(t.at), t.text));
  }
  return out;
}

/** Every panel's notes in panel order, each place after its panel's name. */
export function panelNotes(facets: FacetsModel, words: Words): string[] {
  return facets.panels.flatMap((p) => noteSentences(p.model, words, p.name));
}

// The data mark's own sentences, before the rules and notes.
function headSentences(model: Model, words: Words): string[] {
  const m = model.primary;
  return m?.kind === "rect"
    ? rectSummary(model, m, words)
    : m?.kind === "line" || m?.kind === "area"
      ? lineSummary(model, m, words)
      : m?.kind === "dot"
        ? dotSummary(model, m, words)
        : m?.kind === "bar"
          ? barSummary(model, m, words)
          : m?.kind === "point"
            ? pointSummary(model, m, words)
            : m?.kind === "slope"
              ? slopeSummary(model, m, words)
              : m?.kind === "scatter"
                ? scatterSummary(model, m, words)
                : m?.kind === "cell"
                  ? cellSummary(model, m, words)
                  : m?.kind === "calendar"
                    ? calendarSummary(model, m, words)
                    : m?.kind === "box"
                      ? boxSummary(model, m, words)
                      : m?.kind === "pie"
                        ? pieSummary(model, m, words)
                        : m?.kind === "tree"
                          ? treeSummary(model, m, words)
                          : [];
}

// These marks' sentence for one series starts with its name.
const NAMING = new Set(["line", "area", "box"]);

// The panel count, the sentences every panel writes alike, once, from two
// panels up, then each panel's own: led by its one series' sentence when
// that starts with the panel's name, so the name is written once, else
// after `panel`. A panel left with none says nothing, as the shared ones say it.
function facetSentences(model: Model, facets: FacetsModel, words: Words): string[] {
  const each = facets.panels.map((p) => headSentences(p.model, words));
  const [first = []] = each;
  const shared = new Set(
    each.length > 1 ? first.filter((s) => each.every((list) => list.includes(s))) : [],
  );
  const out = [words.facetSummary(panelCount(model, facets, words)), ...shared];
  facets.panels.forEach((p, k) => {
    const own = (each[k] ?? []).filter((s) => !shared.has(s));
    const m = p.model.primary;
    const series = m !== undefined && "series" in m ? m.series : [];
    const named = NAMING.has(m?.kind ?? "") && series.length === 1 && series[0]?.name === p.name;
    const heads = named ? own.filter((s) => s.startsWith(p.name)) : [];
    if (heads.length === 1) {
      for (const s of [...heads, ...own.filter((t) => !heads.includes(t))]) {
        out.push(s);
      }
    } else if (own.length > 0) {
      out.push(words.panel(p.name, own.join(" ")));
    }
  });
  return out;
}

// The names a mark draws in the overflow colour, in its order.
function overflowNames(model: Model): string[] {
  const m = model.primary;
  const list =
    m?.kind === "pie"
      ? m.slices
      : m?.kind === "tree"
        ? m.groups
        : m !== undefined && "series" in m
          ? m.series
          : [];
  return list.filter((s) => s.slot === "overflow").map((s) => s.name);
}

// The sentence naming every key drawn in the overflow colour, once under
// `facets`, since a key takes one colour in every panel.
function overflowSentences(models: readonly Model[], words: Words): string[] {
  const names = [...new Set(models.flatMap(overflowNames))];
  return names.length === 0 ? [] : [words.overflow(names.join(", "))];
}

/** The summary the chart writes for `model`, before the spec's own `summary`. */
export function generatedSummary(model: Model, words: Words): string {
  if (model.facets !== undefined) {
    return [
      ...facetSentences(model, model.facets, words),
      ...overflowSentences(
        model.facets.panels.map((p) => p.model),
        words,
      ),
      ...ruleSentences(model, words),
      ...panelNotes(model.facets, words),
    ].join(" ");
  }
  return [
    ...headSentences(model, words),
    ...overflowSentences([model], words),
    ...ruleSentences(model, words),
    ...noteSentences(model, words),
  ].join(" ");
}

/** The summary the figure shows: the spec's string, its function of the
 *  generated text, or the generated text. */
export function summaryOf(model: Model, words: Words): string {
  const own = model.spec.summary;
  const generated = generatedSummary(model, words);
  return typeof own === "string" ? own : typeof own === "function" ? own(generated) : generated;
}

// A cell chart's rows by its columns, each count in its axis's unit or
// bare; a binned axis's unit is its values', not its bins', so its count
// is bare.
function gridText(model: Model, m: CellModel, words: Words): string {
  const number = writer("number", model.locale);
  const count = (axis: CellAxis, unit: Unit | undefined) => {
    const n = cellCount(axis);
    return counted(number(n), n, "names" in axis ? unit : undefined, model);
  };
  return words.grid(count(m.y, model.spec.y?.unit), count(m.x, model.spec.x?.unit));
}

/** The plot's name: its kind, its series count from two up, and its x
 *  domain, or on a bar, point or box chart its row count, on a scatter its dot
 *  count, on a cell chart its rows by its columns, on a calendar its
 *  day count, on a pie its slice count and on a tree its group and part
 *  counts, since their x is no span. */
export function shortDescription(model: Model, words: Words): string {
  const m = model.primary;
  const kind = model.kind === undefined ? "" : words.kind[model.kind];
  const n =
    m === undefined ||
    m.kind === "dot" ||
    m.kind === "cell" ||
    m.kind === "calendar" ||
    m.kind === "pie" ||
    m.kind === "tree"
      ? 0
      : m.series.length;
  // A tree's groups take the series' place, before its parts.
  const series =
    m?.kind === "tree"
      ? groupsText(model, m, words)
      : n > 1
        ? words.seriesCount(writer("number", model.locale)(n))
        : "";
  const range =
    m?.kind === "bar" || m?.kind === "point" || m?.kind === "box"
      ? rowsText(model, words)
      : m?.kind === "scatter"
        ? dotsText(model, m, words)
        : m?.kind === "cell"
          ? gridText(model, m, words)
          : m?.kind === "calendar"
            ? daysText(model, m, words)
            : m?.kind === "pie" || m?.kind === "tree"
              ? partsText(model, m, words)
              : domainText(model, words);
  return words.shortDescription(kind, series, range);
}
