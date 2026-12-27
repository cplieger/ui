# frame

`@cplieger/ui/frame`

The types of the chart data frames a Go service builds with [`github.com/cplieger/go/chartdata/v2`](https://github.com/cplieger/go/blob/chartdata/v2.0.0-dev.1/chartdata/docs/frames.md) and sends as JSON. A frame holds the data one chart draws and nothing about how it looks: the page picks the mark, the words and the colours. The subpath holds those types, `applyEvent`, which applies an event the service sends to a frame already drawn, and `readCount`, `readRead` and `describeRead` for a read beside a figure ([Read state](#read-state)). The module is `github.com/cplieger/go/chartdata/v2`. The [charts guide](../guide/charts.md) says when to use it.

The subpath imports `parseInstant` from `@cplieger/httpwire`, an optional peer of ui, so install it beside ui.

```ts
import type { BinsFrame } from "@cplieger/ui/frame";
import { renderChart } from "@cplieger/ui/chart";

const posts = (await (await fetch("/api/posts")).json()) as BinsFrame;
renderChart(
  figure,
  { data: posts, mark: { mark: "rect", keys: [{ key: "direct", name: "Direct" }] } },
  { signal: page.signal },
);
```

- Every type chartdata's contract generates is exported under its own name: the twelve frames (`SeriesFrame`, `BinsFrame`, `CategoriesFrame`, `BoxesFrame`, `PointsFrame`, `GridFrame`, `CalendarFrame`, `TreeFrame`, `FlowFrame`, `EventsFrame`, `StatesFrame` and `ValueFrame`), their parts, `FrameType`, `FrameAxis`, `FrameEventKind`, `FrameEvent`, `ReadState`, `Read` and `Count`. `Frame` is the union of the twelve frames.
- A frame's `type` is its own frame type's name, such as `"bins"`, so TypeScript narrows a `Frame` by it. The chart checks `type` against its mark when it is drawn.
- An instant on an axis is a Unix time in milliseconds, and one held as chartdata's `UnixMilli`, a series' or bins frame's `resets`, a calendar's `start`, an events row's `at`, a states frame's `at` and a `reset` event's `at`, is a whole number of them within ±(2^53−1). A read's `as_of` is an RFC 3339 string instead, read by `@cplieger/httpwire`'s `parseInstant`, so an `as_of` with more than nine fraction digits is a `TypeError`, as any text that is not an instant is. A quantity is in its base unit: seconds, bytes, a ratio from 0 to 1, a count, or a plain number. A gap is `null`. A frame's `unit` names that base unit, and the chart picks a value axis's format from it.
- The chart draws nine of the frames, each under the marks [chart](chart.md#data-and-marks) names for it: a `BinsFrame` as rects, a `SeriesFrame` as a line or an area, an `EventsFrame` as dots, a `CategoriesFrame` as bars, points, a slope or a pie, a `PointsFrame` as a scatter, a `GridFrame` or a `CalendarFrame` as cells, a `BoxesFrame` as boxes, and a `TreeFrame` as a treemap. No element draws a `FlowFrame`, a `StatesFrame` or a `ValueFrame` yet.
- The types are generated from `github.com/cplieger/go/chartdata/v2` at `v2.0.0-dev.1`, the version a service sending these frames requires. The chart reads a frame by the rules chartdata's constructors hold it to and refuses one it cannot draw with a `TypeError` or a `RangeError` naming the field, such as `data.series[1].values`.
- A frame holds at most chartdata's limits: 1,000,000 values, refs and notes included, 1,000 categories, series of a categories frame, grid rows or timeline rows, 2,500 boxes, 6,994 calendar days, and no value beyond ±1e300. chartdata's constructors refuse a frame past them, so a frame a service sends reaches the chart's refusal only as one of the panels of small multiples, which hold the chart's ceilings together. The page's `mark.keys`, `refs` and `notes` add no values.
- chartdata's [contract page](https://github.com/cplieger/go/blob/chartdata/v2.0.0-dev.1/chartdata/docs/contract.md) covers how the types and their fixtures are generated.

## Events

A service keeps a drawn chart current with a `FrameEvent` on its own event stream, as chartdata's [events page](https://github.com/cplieger/go/blob/chartdata/v2.0.0-dev.1/chartdata/docs/events.md) describes. `applyEvent(frame, event)` returns the frame the event makes of the drawn one, of the same type, and leaves the drawn frame unchanged. An event's `key` names the chart it is for, which need not be the frame's `name`, and `applyEvent` does not check it: on a stream several charts share, the page applies only the events of its chart's key. The result's type is the frame type's own, whose `read` is optional, since a `set` with no `read` marks the frame whole. The result shares the parts the event leaves as they were, so treat both frames as read-only. `frame` must be one the chart reads, such as the frame it drew or an earlier result: `applyEvent` reads the event and does not check the frame.

```ts
import { type ChartSpec, renderChart } from "@cplieger/ui/chart";
import { applyEvent, type SeriesFrame } from "@cplieger/ui/frame";

const KEY = "waits"; // the key the service sends this chart's events under
let drawn = (await (await fetch("/api/waits")).json()) as SeriesFrame;
const spec: ChartSpec = { data: drawn, mark: { mark: "line", keys: [{ key: "p95", name: "p95" }] } };
const chart = renderChart(figure, spec, { signal: page.signal });
source.addEventListener("frame", (e) => {
  const event: unknown = JSON.parse(e.data);
  if (!keyed(event, KEY)) {
    return; // another chart's event on the shared stream
  }
  drawn = applyEvent(drawn, event);
  chart.update({ ...spec, data: drawn });
});

const keyed = (event: unknown, key: string): boolean =>
  typeof event === "object" && event !== null && (event as { key?: unknown }).key === key;
```

- `append` adds a column to a `SeriesFrame` or a bin to a `BinsFrame`. Its `x` comes after the last column's, or its bin starts after the last bin starts and ends at or after the last bin ends. The frame keeps its span: its domain, or its x extent when it has none, slides to end at the new column or bin. A frame with no domain takes the slid span as its domain, so every later append keeps the same span however far apart the columns come. A frame with no x extent yet, an empty one or a `SeriesFrame` of one column, has no span to keep: it drops nothing and gains no domain. The columns before the new start drop, as do the bins ending at or before it and the resets before it. The new column is complete, so `open` is cleared.
- `replace` gives the last column or bin the event's values, and a bin its new edges, ordered against the bin before. `open: true` marks it still filling, and an event without it clears the mark.
- `reset` adds `at` to a `SeriesFrame`'s or a `BinsFrame`'s resets, in order and once. A `StatesFrame` gains a gap there, a `null` key at `at`, and an observation already at that instant becomes the gap.
- `set` draws the frame it carries, read as the chart reads a frame. A frame drawn with a domain, including one it took from an append, keeps its span, ending where the new frame's domain ends. When the new frame has a domain, the columns, bins and resets before its start drop. The result's `read` is the new frame's, so a `set` with none marks the frame whole again. `append`, `replace` and `reset` keep the drawn frame's `read`.
- A `SeriesFrame` and a `BinsFrame` take every kind, a `StatesFrame` takes `reset` and `set`, and every other frame takes only `set`.
- chartdata leaves an empty `values` out, so an `append` or a `replace` to a frame with no series takes an event without `values`. An event to a frame with series must carry them.
- An event is read as a frame is: one that breaks a rule throws a `TypeError` or a `RangeError` naming the field, such as `applyEvent: event.values[0] must be finite`. A kind the frame does not take, a field of another kind or another frame type, an `x` or bin out of order, and a result past chartdata's limits are refused the same way. A field the contract does not name is ignored.

## Read state

A service marks a frame built from a read that was not whole with `read`, `{ state, as_of, reason? }`, and an API row carries a `Count` for a count read elsewhere, or a `Read` beside another figure, as chartdata's [read-state page](https://github.com/cplieger/go/blob/chartdata/v2.0.0-dev.1/chartdata/docs/read-state.md) describes. `state` is one of `complete`, `partial`, `blind`, `unread`, `unsupported` and `excluded`, `as_of` is the last whole read's instant as an RFC 3339 string, `null` before the first, and `reason` is the app's code for why the read is not whole.

```ts
import { announce } from "@cplieger/ui/announce";
import { describeRead, readCount } from "@cplieger/ui/frame";

// On each refresh of the tile: value is its data-part="value", number the
// <data> in it, and kept its small.cp-kept.
const open = readCount(row.open); // {"value":412,"state":"partial","as_of":"2026-11-18T14:05:00Z"}
value.hidden = open.value === null;
number.textContent = open.value === null ? "" : String(open.value);
const line = open.state === "complete" ? "" : describeRead(open, { locale: "en-GB", timeZone: "UTC" });
if (kept.dataset.filled === "" && line !== kept.textContent) {
  announce(line === "" ? "Read complete" : line, "polite", { from: kept });
}
kept.dataset.filled = ""; // the first fill is the page's load, not a change
kept.hidden = line === "";
kept.textContent = line; // "Partial read, last complete read at 18 Nov, 14:05"
```

- `readCount(v)` and `readRead(v)` return a checked copy of a `Count` or a `Read`, and throw a `TypeError` or a `RangeError` naming the field that breaks chartdata's rule, such as `readCount: count.value must be null before the first whole read, when as_of is`. A frame's `read` is checked the same way when the chart or `applyEvent` reads the frame, and a frame's `read` never names `complete`, since a whole read adds none.
- `describeRead(read, { locale, timeZone })` writes a read's English line: its state, "Partial read", "Read failed", "Not read yet", "Not supported by this source", "Left out of the read" or "Read complete", then "last complete read at" and the time, its date and time with the year outside this year, in `timeZone`, the page's by default: "Partial read, last complete read at 18 Nov, 14:05", or "Read complete at 18 Nov, 14:05". An unread read with a last complete one opens "Not read this time". Before the first complete read the state stands alone. Pass the time zone the page's other times use, such as its charts' `timeZone`. The reason is a code, so its words are the app's to add, such as "Partial read, last complete read at 18 Nov, 14:05: Sonarr rate limited".
- A count whose read was not whole shows its last whole value, never 0 or a dash, with its line in a `small.cp-kept` under the value in its `.cp-figure` ([inventory](../guide/inventory.md)), whose clock the stylesheet draws. Before the first whole read there is no value, so the figure holds its label and the line, with its value part hidden. A 0 is a value, shown as any other.
- Each refresh sets both parts again, as the example does: the line goes when the read turns complete, and the value part comes back with the first whole read. After the first fill, a change of the line is said once through `announce`, politely, "Read complete" when it goes, since a reader on the tile hears no change to it otherwise. The first fill says nothing, as on the chart, so a dashboard of partial tiles stays quiet at load.
- The chart writes a frame's read under its summary itself, as [chart](chart.md) describes.
