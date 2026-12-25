/**
 * charts.ts: the charts of a page, drawn from the rows a call gives. Loaded
 * only by pages that have one. At most three colours, every number readable
 * as a table, and what a chart shows said by the "i" beside its name.
 * @module
 */

import { renderChart, type ChartWords } from "../../src/data/chart/chart.js";
import { enhanceRankedBars } from "../../src/data/ranked-bars/ranked-bars.js";
import { enhanceShareBar } from "../../src/data/share-bar/share-bar.js";
import { h, link, uid } from "./draw.js";
import { foreign, type Row } from "./entry.js";
import { keepFocus } from "./sheet.js";
import type { Page } from "./run.js";
import type { Shape } from "./screens.js";

interface Series {
  readonly field: string;
  readonly word: string;
}
interface Drawing {
  readonly heading: string;
  readonly about: string;
  readonly unit: string;
  readonly none: string;
  readonly of: string;
}
interface TimeChart extends Drawing {
  readonly kind: "columns" | "line";
  readonly at: string;
  readonly every?: "day" | "hour";
  readonly steps?: true;
  readonly values: readonly Series[];
}
interface NameChart extends Drawing {
  readonly kind: "bars" | "share";
  readonly name: string;
  readonly value: Series;
  readonly opens?: { readonly screen: string; readonly id: string };
}
export type ChartPart = TimeChart | NameChart;
type Fields = Readonly<Record<string, Shape>>;
type Draw = (row: Row, fields: Fields) => void;

/** The forms of what is counted, one for each kind of number a language has. */
function unitOf(page: Page, word: string): { readonly other: string } {
  const rules = new Intl.PluralRules(page.lang);
  const forms: Record<string, string> = { other: page.say(word, { count: 1.5 }) };
  for (let n = 0; n <= 120; n += 1) {
    forms[rules.select(n)] ??= page.say(word, { count: n });
  }
  return { ...forms, other: page.say(word, { count: 100 }) };
}
/** The chart's own words, from the word file. */
function wordsOf(page: Page, part: TimeChart): ChartWords {
  const { say } = page.said;
  const { every } = part;
  const often = (what: string, each: string): string =>
    each === "" ? what : say("chart.often", { what, every: each });
  return {
    chart: say("chart.chart"),
    howTo: say("chart.keys"),
    kind: {
      column: say("chart.columns"),
      stackedColumn: say("chart.stacked"),
      line: say("chart.line"),
      step: say("chart.steps"),
    },
    seriesCount: (n) => say("chart.series", { n }),
    shortDescription: (kind, series, range) =>
      say(series === "" ? "chart.short" : "chart.short_series", { kind, series, range }),
    reading: (at, parts, total) =>
      say(total === "" ? "chart.at" : "chart.at_total", { at, parts, total }),
    segment: (at, name, value) => say("chart.one", { at, name, value }),
    soFar: (range) => say("chart.so_far", { range }),
    range: (from, to) => say("chart.range", { from, to }),
    total: say("chart.total"),
    noData: say("chart.no_data"),
    every: (size) =>
      every === undefined
        ? say("chart.every", { size })
        : say(every === "hour" ? "page.hourly" : "page.daily"),
    stackSummary: (total, each, range, parts) =>
      say(parts === "" ? "chart.sum_alone" : "chart.sum", {
        total: often(total, each),
        range,
        parts,
      }),
    busiest: (range, n) => say("chart.busiest", { range, n }),
    lineSummary: (range, each) => say("chart.moved", { range: often(range, each) }),
    lineSeries: (name, last, low, high) => say("chart.last", { name, last, low, high }),
  };
}
const info = (page: Page, part: Drawing): HTMLElement =>
  h(
    "button",
    {
      type: "button",
      class: "cp-info",
      "data-cp-tip": page.say(part.about),
      "data-cp-tip-toggle": "",
    },
    h(
      "span",
      { class: "cp-visually-hidden" },
      page.say("page.about", { what: page.say(part.heading) }),
    ),
  );
const tableSwitch = (page: Page): HTMLButtonElement =>
  h(
    "button",
    { class: "cp-filter-chip", type: "button", "aria-pressed": "false", hidden: "" },
    h("span", { class: "cp-icon", "data-cp-icon": "check", "aria-hidden": "true" }),
    page.say("page.as_table"),
  );
const numberOf = (v: unknown): number | null => (typeof v === "number" ? v : null);

export function chart(page: Page, part: ChartPart, room: HTMLElement, signal: AbortSignal): Draw {
  return "at" in part ? overTime(page, part, room, signal) : byName(page, part, room, signal);
}

function overTime(page: Page, part: TimeChart, room: HTMLElement, signal: AbortSignal): Draw {
  const toggle = tableSwitch(page);
  const figure = h(
    "figure",
    { class: "cp-chart" },
    h("figcaption", {}, page.say(part.heading)),
    h("div", { class: "cp-toolbar" }, info(page, part), toggle),
  );
  room.replaceChildren(figure);
  const drawn = renderChart(figure, null, {
    signal,
    toggle,
    locale: page.lang,
    // A day is a date and not a moment: each is 24 hours of this clock.
    ...(part.every === "day" ? { timeZone: "UTC" } : {}),
    words: wordsOf(page, part),
  });
  const title = figure.querySelector('[data-part="title"]');
  title?.setAttribute("role", "heading");
  title?.setAttribute("aria-level", "2");
  const unit = unitOf(page, part.unit);
  const keys = part.values.map((v) => ({ key: v.field, name: page.say(v.word) }));
  return (row) => {
    const found = row[part.of];
    const start = (r: Row): number => Date.parse(String(r[part.at]));
    const all = ((Array.isArray(found) ? found : []) as readonly Row[]).filter(
      (r) => !Number.isNaN(start(r)),
    );
    const x = all.map((r) =>
      part.every === "day" ? Date.parse(String(r[part.at]).slice(0, 10)) : start(r),
    );
    const series = part.values.map((v) => ({
      key: v.field,
      values: all.map((r) => numberOf(r[v.field])),
    }));
    const common = {
      y: { label: keys.length === 1 ? (keys[0]?.name ?? "") : "", unit },
      empty: page.say(part.none),
    };
    if (part.kind === "line") {
      drawn.update({
        ...common,
        x: { type: "time" },
        data: { type: "series", name: part.heading, unit: "count", x, series },
        mark: { mark: "line", curve: part.steps === true ? "step" : "linear", keys },
      });
      return;
    }
    const long = part.every === "hour" ? 3_600_000 : 86_400_000;
    const last = all.at(-1);
    drawn.update({
      ...common,
      data: {
        type: "bins",
        name: part.heading,
        unit: "count",
        axis: "time",
        x1: x,
        x2: x.map((t) => t + long),
        series,
        open: last !== undefined && start(last) + long > Date.now(),
      },
      mark: { mark: "rect", keys },
    });
  };
}

function byName(page: Page, part: NameChart, room: HTMLElement, signal: AbortSignal): Draw {
  const id = uid("chart");
  const body = h("tbody", {});
  const table = h(
    "table",
    { class: "cp-table", "aria-labelledby": id },
    h(
      "thead",
      {},
      h(
        "tr",
        {},
        h(
          "th",
          { scope: "col" },
          h("span", { class: "cp-visually-hidden" }, page.say("page.name")),
        ),
        h(
          "th",
          { scope: "col", "data-col": "num", "data-bar": "value" },
          page.say(part.value.word),
        ),
      ),
    ),
    body,
  );
  const none = h("p", { class: "cp-meta", hidden: "" }, page.say(part.none));
  const toggle = tableSwitch(page);
  const host = part.kind === "share" ? h("div", { class: "cp-share" }, table) : table;
  room.replaceChildren(
    h(
      "div",
      { class: part.kind === "bars" ? "cp-stack cp-page-bars" : "cp-stack" },
      h(
        "div",
        { class: "cp-heading-row" },
        h("h2", { id, tabindex: "-1" }, page.say(part.heading)),
        h("div", { class: "cp-toolbar" }, info(page, part), part.kind === "share" && toggle),
      ),
      none,
      host,
    ),
  );
  let on = false;
  return (row, fields) => {
    const found = row[part.of];
    const shapes = page.shape(page.items(fields[part.of]));
    const all = ((Array.isArray(found) ? found : []) as readonly Row[])
      .map((r) => ({ r, n: numberOf(r[part.value.field]) }))
      .toSorted((a, b) => (b.n ?? -1) - (a.n ?? -1));
    none.hidden = all.length > 0;
    host.hidden = all.length === 0;
    const lines = all.map(({ r, n }, i) => {
      const raw = foreign(String(r[part.name]));
      const name = page.word(shapes[part.name]?.r, raw);
      const to =
        part.opens === undefined ? undefined : page.at(part.opens.screen, String(r[part.opens.id]));
      return h(
        "tr",
        // Three colours; the rest share a grey and stand by their names.
        { "data-series": part.kind !== "share" ? undefined : i < 3 ? String(i + 1) : "overflow" },
        h(
          "th",
          { scope: "row" },
          to === undefined ? h("bdi", {}, name) : link(to, {}, h("bdi", {}, name)),
        ),
        h(
          "td",
          { "data-col": "num", "data-bar": "value" },
          n === null
            ? h("span", { class: "cp-meta" }, page.say("page.not_counted"))
            : h("data", { value: String(n) }, new Intl.NumberFormat(page.lang).format(n)),
        ),
      );
    });
    keepFocus(body, () => {
      body.replaceChildren(...lines);
    });
    if (!on) {
      on = true;
      if (part.kind === "share") {
        enhanceShareBar(host, { toggle, signal });
      } else {
        enhanceRankedBars(table, { signal });
      }
    }
  };
}
