/**
 * words.charts.en.ts: what a chart writes and says about itself: in the line
 * under its name, in its table, and to somebody who reads it with the arrow
 * keys. Its values come in already written.
 * @module
 */

export const chartsEnglish = {
  "chart.chart": "chart", // the kind of thing, as "button" is one
  "chart.keys": "Arrow keys read the values. Tab leaves the chart.",
  "chart.columns": "Column chart",
  "chart.stacked": "Stacked column chart",
  "chart.line": "Line chart",
  "chart.steps": "Step line",
  "chart.series": "{n} series",
  "chart.short": "{kind}, {range}",
  "chart.short_series": "{kind}, {series}, {range}",
  "chart.at": "{at}: {parts}.",
  "chart.at_total": "{at}: {parts}. Total {total}.",
  "chart.one": "{at}: {name} {value}.",
  "chart.so_far": "{range}, so far", // the day is not over
  "chart.range": "{from} to {to}",
  "chart.total": "Total",
  "chart.no_data": "No data",
  "chart.every": "every {size}", // every 12 hr
  "chart.often": "{what}, {every}", // 640 searches, each day
  "chart.sum": "{total} from {range}: {parts}.",
  "chart.sum_alone": "{total} from {range}.",
  "chart.busiest": "Busiest: {range}, {n}.",
  "chart.moved": "{range}.",
  "chart.last": "{name}: last {last}, low {low}, high {high}.",
} as const;
