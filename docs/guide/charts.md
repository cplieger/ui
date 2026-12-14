# Charts

Which drawing answers which question. A [chart](../data/chart.md) draws a plot with axes, or a pie or treemap of one whole. A [figure](inventory.md#charts-and-figures), a [sparkline](../data/sparkline.md), [ranked bars](../data/ranked-bars.md), a [share bar](../data/share-bar.md), a [state history](../data/state-history.md) and a [meter](../data/meter.md) answer the questions a chart does not. Each page holds its element's markup and API, and [chart](../data/chart.md#drawing-rules) its drawing rules.

Pick a chart by the question its data answers, after [Datawrapper's guide to chart types](https://www.datawrapper.de/blog/chart-types-guide) and the [Financial Times Visual Vocabulary](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary). Readers know line, column and bar charts best, and those make comparing easiest, so prefer one of them unless another answers the question better. Outside the chart: a number now is a `.cp-figure`, with a [sparkline](../data/sparkline.md) for how it moved. One share of one whole inside a figure is a [share bar](../data/share-bar.md). Long names and exact numbers go in a table with [ranked bars](../data/ranked-bars.md).

## Change over time

| Question | Chart | Write |
| --- | --- | --- |
| How did an amount move? | Line chart | `line` |
| How did a level that holds between changes move, such as members live? | Step line | `line`, `curve: "step"` |
| How much happened in each bucket, and of which kind? | Column chart, stacked when it has several series | `rect` |
| How did the parts of a sampled amount move, such as memory by process? | Stacked area chart | `area` |
| How did the shares of a whole move? | 100% stacked area or column chart | `area` or `rect`, `arrange: "share"` |
| How do two or three series compare in each bucket? | Grouped column chart | `rect`, `arrange: "group"` |
| What changed between two moments, for a few series? | Slope chart | `slope` |
| What changed between two moments, for many categories? | Arrow plot | `point`, `link: "arrow"` |
| Who acted when? | Timeline strip | `dot` |
| Which days, or which hours of the week, are busy? | Calendar heatmap, or a heatmap of hour by weekday | `cell` of a calendar frame, or of a grid frame |
| How did each of many series move, when their lines tangle on one plot? | Small multiples | `facets` |

- **Bars or an area for buckets.** Bars when buckets are few, often empty, or hold small bursty counts: a gap says a bucket is empty, and an area would break into slivers. The area when buckets are many and rarely empty, where the gaps between bars are noise. Both read and list the same numbers.
- An area chart shows the change of the total well and the change of each part less well ([FT Visual Vocabulary, Change over time](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary)). Only the lowest part sits on a flat baseline, so put the part compared most first.
- Grouped columns make the series of each bucket easy to compare, and suit few buckets and two or three series. Do not use them to compare totals, which a stack shows ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)).
- A slope chart is a line chart with everything between its two ends erased, for when the ups and downs between them do not matter ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)). An arrow plot fits more categories in less room.

## Comparing categories

| Question | Chart | Write |
| --- | --- | --- |
| How much does each category hold? | Bar chart | `bar` |
| How does each category split into parts? | Stacked bar chart | `bar` with several series |
| Which part is larger, category by category? | Grouped bar chart | `bar`, `arrange: "group"` |
| What share does each part take of each category? | 100% stacked bar chart | `bar`, `arrange: "share"` |
| How do the parts compare across categories, each part on its own baseline? | Split bar chart | `bar`, `arrange: "split"` |
| Several values per category, a scale that need not start at 0, or little room | Dot plot | `point` |
| How wide is the gap between two values in each category? | Range plot | `point`, `link: "range"` |

- Bars grow down the page, so they suit a phone better than columns, which squeeze sideways ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)).
- Sort bars by value, largest first, unless the categories have an order of their own, such as age groups, answers on a scale or weekdays. The chart keeps the order it is sent, so an update never moves a row under the reader ([FT Visual Vocabulary, Ranking](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary)).
- A dot plot reads well with three dots a row, five at most ([Datawrapper: dot plot](https://www.datawrapper.de/academy/how-to-create-a-dot-plot)). A split bar chart grows harder to read on a phone with each part, so keep it to five or six ([Datawrapper: split bars](https://www.datawrapper.de/academy/how-to-create-a-split-bar-chart)). On a phone the chart folds its panels into grouped bars.

## Above or below a middle

| Question | Chart | Write |
| --- | --- | --- |
| How far above or below 0 is each category? | Diverging bar chart | `bar` with values either side of 0, a key's `below` for the negative slot |
| How do answers from disagree to agree split in each group? | Diverging stacked bar chart | `bar`, `arrange: "diverge"` |
| How do two groups compare along the same categories, such as a population by age and sex? | Population pyramid | `bar`, `arrange: "mirror"` |
| How do values either side of a middle fall across two categories? | Heatmap on a diverging scale | `cell`, `colour: { type: "diverging" }` |

## Spread of values

| Question | Chart | Write |
| --- | --- | --- |
| How are waits or sizes spread? | Histogram | `rect` of a bins frame of `axis: "value"`, on a log x |
| How do several categories' spreads compare? | Box plot | `box` |
| Where do the items of a scatter plot crowd, when the dots overlap? | 2D histogram | `cell` of a grid frame of bins' `edges` |

- The chart computes nothing statistical. The app sends a histogram's bins.
- The app sends a box plot's five numbers and outliers, and names its whiskers' convention in `whiskers`.

## Relating two measures

| Question | Chart | Write |
| --- | --- | --- |
| Does one measure go with another across items? | Scatter plot | `scatter` |
| The same, with a third measure for each item | Bubble chart | `scatter` of points carrying `r` |

- Many readers find scatter plots hard. Introduce the topic with a simpler chart first ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)).
- Past a few thousand dots that overlap, a 2D histogram shows where they crowd.

## Parts of a whole

| Question | Chart | Write |
| --- | --- | --- |
| What makes up the whole? | Share bar, one bar with no axis | [`@cplieger/ui/share-bar`](../data/share-bar.md) |
| How do a few parts make one whole, as a chart? | Pie chart, or a donut chart with the total in its hole | `pie`, `hole: true` |
| How do many parts, or parts in groups, make one whole? | Treemap | `tree` |
| How do several wholes split into the same parts? | 100% stacked bar chart | `bar`, `arrange: "share"` |
| How did a whole's parts change over time? | 100% stacked area or column chart | `area` or `rect`, `arrange: "share"` |

Pies and donuts, after [Datawrapper's advice](https://www.datawrapper.de/blog/pie-charts):

- A pie works best with five slices at most. Past five, group the smallest into "Other", or use a stacked bar chart, whose labels stay tidier ([Datawrapper: pie charts](https://www.datawrapper.de/blog/pie-charts), [how to create a pie chart](https://www.datawrapper.de/academy/how-to-create-a-pie-chart)).
- A pie shows values near a quarter, a half or three quarters well, and shares that differ little badly: compare those in a bar chart.
- Two values are one number and the rest of 100%: write the number instead of drawing it.
- One pie shows one whole. Two polls compare in a 100% stacked bar chart, not in two pies.
- The slices are parts of one whole that exclude each other, never the answers to a question that allowed several ([Datawrapper: how to create a donut chart](https://www.datawrapper.de/academy/how-to-create-a-donut-chart)).
- The chart keeps the slices in the order sent, clockwise from 12 o'clock, so put the slice that matters most first.

A treemap holds more parts than a pie and can nest them in groups, which suits a whole in groups and its parts ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)). It is harder to read than a bar chart, and hard to read with many small tiles ([FT Visual Vocabulary, Part-to-whole](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary)), whose labels the chart leaves out when they cannot fit. Send the largest parts first, since its tiles come out squarest that way, and group the smallest into "Other".

## Many series, one chart each

`facets` draws one panel per series or per category, every panel on the chart's scales, so equal lengths are equal values in every panel ([Small multiples](../data/chart.md#small-multiples)). Use it when lines tangle on one plot or a stack has too many parts to read. Panels show each line's shape and make comparing two lines at one moment hard, so keep them small and few, check the scroll on a phone, sort them meaningfully, and add `context` to repeat every line faintly behind each panel ([Datawrapper: small multiple line charts](https://www.datawrapper.de/blog/what-to-consider-when-creating-small-multiple-line-charts/)). Panels never take a y scale of their own, since readers assume one. A pie per category shows how shares differ across a few wholes, though a 100% stacked bar chart compares them more easily ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)). Charts of different measures over one time range are separate charts in a [`.cp-chart-stack`](../data/chart.md#charts-together), each on its own y scale.

## Marking a moment or a level

| Question | Mark | Write |
| --- | --- | --- |
| Where is a threshold, a median or a target? | Rule | a frame ref, `{ key, value }`, and its `refs` entry |
| What explains a spike or an outlier? | Note | a frame note, `{ key, at }`, and its `notes` entry |

Refs and notes come in the frame, since the server computes a median or a p95 and knows when a deploy happened, and the spec gives their words by key: `refs: [{ key: "p95", label: "95th percentile" }]` labels a ref, and `notes: [{ key: "deploy", text: "Deploy" }]` writes a note, each by its key when no entry names it. A rule draws as a 1px dashed line in `--cp-ink`, apart from the solid gridlines and zero line, with its label in the same ink. A note is a place on x alone, so it sits at that place on the plot's top edge. A ref or a note the chart has no place for, such as a ref beside a pie or a note on a slope, is given in the summary and the table instead. On a phone, or when notes would overlap, every note becomes a numbered marker with the notes listed below the plot.

## Not offered

| Type | Use instead |
| --- | --- |
| Maps: choropleth, symbol and locator maps | A bar chart of the regions sorted by value, or a table with [ranked bars](../data/ranked-bars.md). A map needs shapes and a projection that this module does not carry. |
| Stream graphs | A stacked area chart, or small multiples of area charts. Exact values are hard to read in a stream graph ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)): no layer sits on a flat baseline, so none can be read against the axis. |
| Marimekko charts | A 100% stacked bar chart beside a bar chart of the totals, or a treemap of groups. A Marimekko challenges the reader to compare absolute and relative values at once, as widths and heights ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)). |
| Parliament charts | A bar chart of the seats, as election results are almost always shown ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)), or a 100% stacked bar chart against a majority ref. |
| Waffle and pictogram charts | A [share bar](../data/share-bar.md) for the shares of one whole, or a pie as a chart, a 100% stacked bar chart for several, a bar chart for counts. Both trade readability for illustration ([Datawrapper](https://www.datawrapper.de/blog/chart-types-guide)). |
| Connected scatter plots | Two line charts over the same time x, one per measure. A connected scatter plot carries time only in its path's order, which a reader must trace dot by dot. |
| Radar charts | A dot plot with a row per variable and a dot per series, or small multiples of bar charts. A radar's outline depends on the order of its axes ([FT Visual Vocabulary, Magnitude](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary)). |
| 3D charts | The same chart in two dimensions. A third value is a bubble's size, a heatmap's colour or a panel of small multiples. Projection distorts the data: a slice at the front of a tilted pie looks larger than it is, and a bar shorter ([Claus Wilke on 3D charts](https://clauswilke.com/dataviz/no-3d.html)). |

Niche statistical types such as violin plots and dendrograms are not offered either, as Datawrapper's guide leaves them out for a mainstream audience. A box plot compares spreads.

## Outside a chart

Pick the form by the question the data answers, after [Datawrapper's guide to chart types](https://www.datawrapper.de/blog/chart-types-guide). A chart with axes, or a pie or treemap of one whole, is a [chart](../data/chart.md), whose [Choosing a chart](charts.md) says which form answers which question, from stacked columns per time bucket and bars by category to a timeline strip of who acts when. Outside it:

- A number now is a [`.cp-figure`](inventory.md#charts-and-figures), with a [sparkline](../data/sparkline.md) for how it moved over the range.
- A count that is almost always zero, such as failed checks, is a `.cp-figure`, since a chart of zeros says less than the number.
- Long names and exact numbers go in a table with [ranked bars](../data/ranked-bars.md).
- A share of one whole is a [share bar](../data/share-bar.md). A state over time, such as a service's last checks, is a [state history](../data/state-history.md) strip. A value against its ceiling is a [meter](../data/meter.md).
