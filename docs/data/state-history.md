# state-history

`@cplieger/ui/state-history`

The states of one thing over time, such as a service's last 25 checks, as a strip of one cell per observation in its state's colour. The strip has no axis. Its name sums the states up in words, a legend pairs each colour with its word, and a Table view chip shows the same observations as a table, so colour is never the only channel. The [charts guide](../guide/charts.md#outside-a-chart) says when to use it, and the [inventory](../guide/inventory.md#charts-and-figures) lists its class.

## Script

```html
<div class="cp-heading-row">
  <h3>Sonarr</h3>
  <button class="cp-filter-chip" type="button" aria-pressed="false" hidden><span class="cp-icon" data-cp-icon="check" aria-hidden="true"></span>Table view</button>
</div>
```

```ts
import { createStateHistory } from "@cplieger/ui/state-history";

const strip = createStateHistory(
  checks.map((c) => ({ state: c.state, label: c.at })),
  {
    name: "Sonarr, the last 25 checks",
    states: {
      ok: { tone: "success", word: "Answered" },
      slow: { tone: "warning", word: "Slow" },
      down: { tone: "danger", word: "Failed" },
      skipped: { tone: "neutral", word: "Not checked" },
    },
    toggle,
    signal: page.signal,
  },
);
card.append(strip);
```

- `createStateHistory(points, options)` returns a `.cp-state-history` element and adds nothing to the page. `points` are the observations, oldest first, each naming its key in `states`. A key `states` lacks throws a `RangeError`.
- `states` gives each state its `tone`, one of `success`, `warning`, `danger`, `neutral` and `accent`, and its `word`. The summary and the legend list the states in this order and name only those that occur. The order is the object's key order, which puts integer-like keys such as `503` first, ascending.
- The strip is an `<svg>` with `role="img"`, named by `name` and the count of each state, such as "Sonarr, the last 25 checks: 22 answered, 1 slow, 1 failed, 1 not checked".
- The table is a `.cp-table` named by `name`, written as a [chart](chart.md)'s table view is. It lists the newest first, one row per observation, headed by its point's `label`, such as its time. Without one, the rows read "Check 25, the latest", "Check 24" and so on.
- `toggle` is the Table view button that shows the table in place of the strip and the legend, and back, by its `aria-pressed`, as a [share bar](share-bar.md)'s and a chart's do. Write it `hidden`, and the script shows it. Starting it pressed starts on the table. A `.cp-filter-chip` gives it the pressed fill and check. Without a toggle the table stays hidden, and the strip's name and the legend say the states.
- `words` gives the words in another language: `tally(count, word)` for a state's share of the name, `point` and `state` for the table's headers, and `label(n, latest)` for a row with no label, counting from 1 for the oldest.
- `signal` removes the toggle's listener, hides it and shows the strip.
- A state history to update builds a new one and replaces the old one.

## Look

- The strip is the width of its box and 1.75rem tall, its cells a hair apart with rounded corners. A cell takes its tone's solid colour, and a neutral one, such as a check that did not run, takes the line colour.
- The legend is the one [`.cp-legend`](../guide/inventory.md#legend): a wrapping row of a chip per state in its tone, each its square swatch of its cells' colour and its word.
- The table sits in a flush `.cp-panel`, which scrolls a table wider than itself, in the strip's and the legend's place.
- In forced colours each cell and swatch keeps its colour inside an outline.
