# list-row

`@cplieger/ui/list-row`

The list: one element for every set of items a person scans, picks or opens, such as conversations, problems, jobs, the day's history, uploaded files, a rail's filters, a settings page's categories and a library's posters. A `.cp-list` holds `li` items, each holding one `.cp-list-row`. The list's attributes set what every row in it looks like, and each row fills the same slots: a lead, a body, an end and a part under them. Entries a person reads, such as messages, are a [feed](feed.md), and values compared down columns are a [table](table.md).

```html
<h3 class="cp-list-heading">Today</h3>
<ul class="cp-list" aria-label="Conversations">
  <li>
    <a class="cp-list-row" href="/c/ui" aria-current="page" data-unread>
      <span class="cp-avatar" data-harmony="3">UI</span>
      <span class="cp-cell-stack">
        <span class="cp-truncate cp-mono" data-cut="start" dir="ltr" data-cp-tip="/workspace/ui">/workspace/ui</span>
        <small class="cp-truncate">@kiro: the list system</small>
      </span>
      <span data-part="end">
        <time datetime="2026-11-13T09:12:00Z">09:12</time>
        <span class="cp-cluster">
          <span class="cp-meta"><span class="cp-icon" data-cp-icon="users" aria-hidden="true"></span>5<span class="cp-visually-hidden"> participants</span></span>
          <span class="cp-badge" data-variant="quiet">3<span class="cp-visually-hidden"> unread</span></span>
        </span>
      </span>
    </a>
  </li>
  <li class="cp-list-foot"><button class="cp-button" data-size="sm" type="button">Show older</button></li>
</ul>
```

```ts
import { installRowActions, markKept, skeletonListRow } from "@cplieger/ui/list-row";

installRowActions();
markKept(row, { from: walk.lastComplete, reason: "Sonarr walk partial" });
markKept(row, null); // fresh again

const bones = skeletonListRow(list);
list.replaceChildren(...rows.map(() => bones.cloneNode(true)));
```

## The list's attributes

Each one is set on the `.cp-list` and applies to every row in it.

| Attribute | Values | Default | What it does |
| --- | --- | --- | --- |
| `data-density` | `compact`, `tall` | regular | Row height and the lead's size. Regular rows are 3.25rem, with an icon, a 2rem avatar or a cover 2.25rem tall. `compact` rows are a small control tall, 44px under a finger, and 50px with two lines, so each line's press areas keep 24px, with an icon, a swatch, a dot, a box, a 1.5rem avatar or a cover 1.5rem tall as their lead and the end along their one line, as a rail's filters and a popup's options are. `tall` rows are 4.5rem, with a 2.5rem avatar or a cover 3rem tall, for a list of posters. A cover keeps its 2:3 shape. |
| `data-surface` | `plain` | raised | `plain` drops the list's box, border and corners, so the list sits in a rail, a popover, a dialog or a panel. |
| `data-divider` | `none` | line | `none` drops the line between rows and gives each row the control's corners for its fill, as a rail draws its rows. |
| `data-layout` | `grid` | rows | `grid` lays the rows out as tiles in as many columns of `--cp-grid-min` (9.5rem) as fit, 12px apart, with no box, lines or fill: the cover on top at its 2:3 shape, the title in the heading weight and the facts under it, 8px apart, a chip in the cover at its top start. The cover takes the focus ring and grows a little under a mouse (not under reduced motion). A library's List and Grid views are this one attribute, switched by a `.cp-segmented[data-variant="icons"]`. |
| `data-variant` | `timeline` | none | Each row's lead is a round mark in its tone, and a line joins the marks in place of the line between rows, as a history of events is drawn. Its rows keep a 16px inset at every density so the line meets the marks. An event's words and its time start with their first line's cap height centred on the mark, so a one-line event's text and glyph share one centre and a longer one's glyph sits on its first line. With `data-surface="plain"` the marks sit at the list's edge, its heading lines up with them, and the rows take no fill under a mouse. An event's `<details>` opens its words in place under them, the summary an accent line after a chevron. |
| `aria-busy` | `true` | | The list is loading: its rows are skeletons (`data-skeleton`). |

A list with no items yet, such as a file field's before the first choice, draws nothing.

## The row's slots

- **Lead**, the first child, optional, sized by the list's density: a `.cp-icon` (in its `data-tone`'s colour when it has one), a `[data-part="mark"]` (a 2rem round in its `data-tone`'s wash holding a glyph in its ink, outlined in forced colours, as a timeline's events have), a `.cp-avatar`, a `.cp-cover`, a `.cp-swatch` or `.cp-dot`, a checkbox for a list whose rows are chosen, or the [reorder](reorder.md) handle and rank.
- **Body**, a `.cp-cell-stack`: the title, then up to two lines (`<small>` or `.cp-meta`). A title with a line under it, the kept line `markKept()` adds included, is an element such as a `<span>`, an `<a>` or a `<code>`. A title over one line sits tight at every height: each line is trimmed to its text, the two are `--cp-space-1` apart, and the room left is shared equally above and below them. Two lines take two of the row's lines whatever their fonts, so every two-line row is one height, a loading row's included. A title link's underline sits 1px under its baseline, so it stays clear of the line below. A press on either line's words is that line's: a link in a `<small>` or `.cp-meta` line answers on every word it draws, a long one wrapping onto more lines included, and the other line takes the space over the gap. Neither line is clipped, so marks stacked over capitals, scripts with no Latin cap height and a link's underline draw whole. An info glyph in either line answers on its side of the middle of the space between the lines, across a pointer's target size where the row has room. A link that is one of the two lines answers only on its side of that middle. A `<small>` line's only link answers across a pointer's target size (24px under a mouse, 44px under a finger), centred on its last line, except in a two-line list row, where it answers from that middle away from the other line. In a list row the press areas of a `<small>` line's link and of an info glyph stop at the row's edge, so a press on another row is never theirs, and the row's other parts, such as its lead, its end and its actions line, keep their own presses. The row keeps the height of its loaded content, so each answers across at least 24px of height under a mouse, and under a finger at least 27px in a regular list, 24px in a compact one and 35px in a tall one. That link counts under the inline exception of WCAG 2.5.5, as a link inside a line of text, and the info glyph falls short of it, as [accessibility](../accessibility.md#where-ui-falls-short) records. Two links in one line answer on their own words only, so neither takes the other's. The title of a row that stands alone, such as a component's status, may be an `<h2>` to `<h4>` with an `id` and `tabindex="-1"`, so a link elsewhere lands on it and the page focuses it on arrival. It keeps a row title's size and font in the medium weight, and a `div.cp-cell-stack` holds it. A name with no break point, such as a file's, wraps inside the row rather than widening it. A line in a `.cp-truncate` is cut at the row's edge, and a `.cp-truncate[data-cut="start"]` is cut at its start, so the end of a path or a name stays in view ("…/marotte/web"). Its full text stays in the page, so a screen reader reads it whole with the row. The app writes it in the line's `data-cp-tip` too, which [tooltip](../overlays/tooltip.md) shows under a mouse. In a `div.cp-list-row` the line also takes `tabindex="0"`, so a keyboard reaches the tip, and `data-cp-tip-toggle`, so a tap does. A line inside a whole-row link or button takes neither, since HTML lets nothing inside them take focus: the leaf the cut keeps names the row, and a screen reader reads the whole line with it. In a right-to-left page a line cut at its start keeps its left end, and machine text there carries `dir="ltr"` so it keeps its leaf on the right.
- **End**, a `[data-part="end"]`: a `<time>` over a `.cp-cluster` of counts (a `.cp-meta` with its icon, a `.cp-badge`) and a `.cp-state`. After the end, at most one of: one worded action (`.cp-button[data-size="sm"]`), one ⋯ button that opens the row's `.cp-menu` of actions (a quiet small `.cp-button` named and tipped "More for Frieren", which takes a fill of its own under the mouse), or a chevron for a row that opens a page, which faces the other way right to left. A state or a line whose words need explaining holds an info glyph, `.cp-info`, inside its own element, after its words ([tooltip](../overlays/tooltip.md)), never a button beside it. The step track's compact form, `.cp-track-compact`, stands in the place of the action it follows, as it does in a table's row. When the end and a button after it would leave the body under 4rem, as a failed upload's state and Retry do in a phone's narrow list, they wrap to a line of their own under the body, the button at the row's end, and the button never shrinks under its words.
- **Under**, optional: a direct `<progress>`, `.cp-track` or `<details>` child takes a line of its own across the row under its text, such as a running job's bar, and what follows it, such as how far the job is, lines up under it. An app writes `open` on a `<details>` when it renders a state that needs reading, such as a failing check.
- **Actions**, optional: a `.cp-cluster` with `data-part="actions"` after the end takes a line of its own under the row's lines, 8px below them, holding up to three small buttons or links, such as a failing component's remedies, with any `<details>` after it. It is for a row that stands alone or one of a few rows that each need more than one action. A list of many rows keeps one action or the ⋯ menu at each row's end.
- **Sentences**, optional: `data-lines="wrap"` on the row lets its body run to paragraphs, such as a problem's, with its `<time>` under them. A row that carries two sentences, each true since its own time, puts each `<time>` under its own `<p>`. From 40rem wide the row shows the exact time beside the relative one, "2 hours ago (12 Nov 2026, 14:02)", read from the time's `data-cp-tip`, which [relative-time](relative-time.md) sets in the locale's words. A screen reader still hears the time once.

## The row as a target

One rule decides every row's target, read from its markup, for list rows, a table's body rows and feed entries alike:

- **One action, whole.** `a.cp-list-row` or `button.cp-list-row` is the action itself. A `div.cp-list-row`, a `.cp-table` body `tr` or a `.cp-feed-entry` holding exactly one link or button, such as a title link or a lone Retry, is made that action by `installRowActions()`: the action's box covers the row, so a press anywhere in it follows the action, the row takes the one row fill under a mouse, and the action's focus ring is drawn round the row. The action stays the one Tab stop and the one element a screen reader meets.
- **Two actions or more**, such as a title link beside Grab and a ⋯ menu: no row fill and no row target. The title link underlines under a mouse like any link, and each control keeps its own hover.
- A row with no action changes nothing under the mouse.

A popover in the row, such as a ⋯ menu's, belongs to its opener, so its items are not counted. A focusable span, such as a cut line, an info glyph or a compact step track, is not an action: in a one-action row it sits over the action's box, so it keeps its own hover, press and tap, and its tip shows as anywhere else. The row's fill and pressed fill follow the action, so a mouse resting on or pressing such a span leaves the row as it is. A focusable span that holds the action, such as a cut title line round the title link, stays under the action's box, so the row stays whole. A part with a tip that is not focusable, such as a `<time>` holding the exact time, stays under the action's box, so a press on it follows the action, while a mouse resting on it still shows its tip ([tooltip](../overlays/tooltip.md)). A row whose controls change, such as a job that drops Stop as it ends, is read again.

## The row's states

- `aria-current="page"` marks the open row of a list that navigates (`"true"` when the list sits inside the open view), `aria-pressed="true"` a filter that is on, and `aria-selected="true"` a chosen option. The three share one look: the selected wash with the accent's darkest ink at the medium weight, its lines still muted and in the body weight, and a quiet count turns solid in the accent. A toggle's wash fades in and out over 240ms. In forced colours the row is outlined.
- `data-unread` sets the title in the heading weight.
- `data-kept` (from `markKept`) and `data-ended` set the row in muted ink, which still passes AA. A kept row's title link is muted too, and a step track in it, `.cp-track` under its text or `.cp-track-compact` at its end, goes grey with it, so the row's `.cp-kept` line says when all of it was true. A kept `tr` of a `.cp-table` mutes every cell the same way. A `.cp-track-compact[data-kept]` greys a compact track kept alone in a live row.
- `data-skeleton` draws the row as a loading placeholder: its lead in the skeleton's fill at the lead's size, and a `.cp-skeleton` bar per line of its `.cp-cell-stack` and its end. In a list row outside the grid layout, two shown lines take `calc(2lh + 0.125rem)` whatever their fonts. Other counts, and every line of a plain `.cp-cell-stack` in a [table](table.md) cell, are at least the stack's line tall. A title cell's two lines sit trimmed beside its cover, which sets the row's height, and a tile's lines keep their own heights. Every line is one line box tall, a loading line's bar included: a mark in a line, such as a chip, a badge, a state, a glyph, a dot, a key, an info glyph, a loader or a sparkline, is drawn inside it, at most the line's height and on its middle, so a loading row with as many bars is as tall as its loaded row, whether the row is a `div`, a link or a button. In two trimmed lines a mark, the kept line's clock included, is at most its line's cap height and the space between the lines, centred on the cap height, so it reaches half that space past its line and never into the other line: a chip there is about 14px tall. A `.cp-cluster` that wraps onto a second line grows its row by that line.
- An item whose own work is under way, done or failed carries the `.cp-state[data-cp-state]` mark in its end, with Retry as the row's one action when it failed.

## Groups and markers

- A group is a `.cp-list-heading` followed by its own `.cp-list`, such as one list per day. The heading is any heading element, small and in the heading weight, with more space above it than below. Over a list with no box it lines up with the rows' content.
- A long list of groups that a [keyed list](keyed-list.md) windows is one list, each heading an item of it: `<li><h3 class="cp-list-heading">Today</h3></li>`. The heading item draws no line above it, takes the same space above (none as the first item) and below, and lines up with the rows' content. In a boxed list the first one sits 12px under the box's edge, and in a timeline the line joins one group's marks only.
- `.cp-since` is the one "New since your last visit" line, which a list, a timeline or a [feed](feed.md) holds as an item where the new rows start, such as "Since your last visit, Sat 21:40" at the head of an activity log. It lines up with the rows' content, and its strong line stands in for the lines beside it, and a timeline's joining line stops at it.
- `.cp-list-foot` is the list's last item, holding one action for the whole list, such as Show older, centred. A list of groups, or a table, takes a `div.cp-list-foot` after them or after the table's `.cp-panel`, its action at their start edge. The groups are written side by side before the foot or inside one element. A page continues the last group with its rows and adds new groups after it. [load-more](load-more.md) drives it, and a feed's `.cp-feed-head` above its first entry.

## What each case writes

- A conversation is an `a.cp-list-row` with an optional avatar, a title, a preview line "@sender: subject", and an end of the time over the participants and a quiet unread badge, as above. A path title is `.cp-mono` and `dir="ltr"`, cut at its start with its full text in `data-cp-tip`. The participants are a `.cp-meta` with the `users` icon and " participants" for a screen reader, and the badge is left out at 0. The list takes [roving-focus](../core/roving-focus.md) for Up, Down, Home and End, and [keyed-list](keyed-list.md) with `window: false`, so a conversation with new activity moves to the top and keeps `aria-current` and focus. Show older is its `.cp-list-foot`.
- A rail's filters and a settings page's categories sit under a `.cp-list-heading` for the section, in a `ul.cp-list[data-surface="plain"][data-divider="none"][data-density="compact"]` of `a.cp-list-row[aria-current="page"]` for one choice written to the URL, or of `button.cp-list-row[aria-pressed]` for filters that are on or off each (a `<div role="group">` labelled by the heading's `id` names the group), with a `.cp-swatch` lead for a filter's tone and its count, a quiet `.cp-badge`, in the end. A settings page's `.cp-settings-nav` keeps its categories as tall as a control, 4px apart and inset 12px, beside a form of controls that tall. A category with unsaved changes holds a `.cp-dot` in its end with ", unsaved changes" for a screen reader.
- A problem is a `div.cp-list-row[data-lines="wrap"]` with a toned `.cp-icon`, a body of `<p>` and `<time>` (a pair for each sentence), the link to its fix, left out for a person who cannot fix it, and a `.cp-state` in the end for its kind.
- A history event is an item of an `ol.cp-list[data-variant="timeline"][data-surface="plain"]` under a `.cp-list-heading` for the day, each `div.cp-list-row[data-lines="wrap"]` holding its `[data-part="mark"][data-tone]` with the glyph, a `<div>` of its words in a `<p>` and an optional `<details>`, and its `<time>` in the end.
- A component's status is a one-row `ul.cp-list` of a `div.cp-list-row` with the component's icon, a `div.cp-cell-stack` of an `<h3 id tabindex="-1">` title, its reason and since when, a `.cp-state` in the end with no info glyph, the remedies in its actions part, and a `<details>` Show details, open while the state is not OK. The details' `.cp-facts` hold the check's rule as plain facts, "Checked: Every 15 minutes" and "Fails after: 2 unanswered checks in a row".
- A running job is a `div.cp-list-row` with its kind and its scope (a link when the scope is a page), its Stop button while it can be stopped, then a `<progress>` child and a `<small>` of how far it is and its phase, "12 of 40 · Searching providers". Ended, it takes `data-ended`, drops its bar and Stop, and shows its outcome as a `.cp-state` in its end and its cause as the body's last line. [jobs](../feedback/jobs.md) moves, stops and ends it.
- A file is a `div.cp-list-row` in a `ul.cp-list[data-density="compact"]`, with a `file-text` icon, the name in the body and its size in the end, as [file](../forms/file.md) writes them. An upload's row moves the size under the name, where a failure's reason takes its place, and holds the upload's state in its end.
- A library in grid view is a `ul.cp-list[data-layout="grid"]` of `a.cp-list-row` with a `.cp-cover` (its image or stand-in glyph, and a `.cp-chip` for its state) and a body of a `<strong>` title and a `<small>` of its facts. Its list view is the same items in a `data-density="tall"` list.

## Behaviours over any list

- [held-list](held-list.md) holds changes while the reader is in the list and offers them with a count, or for a list whose new rows go at its end lets them in and counts those below the reader. A [feed](feed.md) counts its arrivals on the same end edge.
- [keyed-list](keyed-list.md) keeps rows keyed through live updates, with focus and the reader's place kept, and draws only the rows in view of a long list.
- [load-more](load-more.md) adds the next page before the list's foot, or older entries before a feed's first from its head.
- [reorder](reorder.md) moves rows by handle and keys.
- [roving-focus](../core/roving-focus.md) gives a list one Tab stop and arrow keys.
- [relative-time](relative-time.md) keeps each `<time>` current.

## API

- `skeletonListRow(list, from?)` returns an `li` hidden from a screen reader, holding a `.cp-list-row[data-skeleton]` to clone once per row. It takes the shape of `from`, a loaded item, or else of the list's first loaded row. That shape is the lead's class with its `data-part`, `data-size` and `data-cp-icon-size`, and one bar per visible line of its `.cp-cell-stack` and of its end.
- A part with text of its own and no visible child gets one bar. Before any row has loaded, `data-row` on the list names the shape: `data-row="media"` gives a cover beside two lines, and a length, such as `data-row="4rem"`, makes the row that tall. With neither it is two lines and no lead.
- `markKept(row, kept, opts?)` marks an `li`, a `.cp-list-row` or the `tr` of a `.cp-table` kept: `kept` = `{ from, reason }`, where `from` is a `Date` or ms since the epoch. The row's visible `small` and `.cp-meta` lines in its first `.cp-cell-stack` give way to a `small.cp-kept` line, "Kept from 03:00: Sonarr walk partial", whose clock the stylesheet draws. The kept line is a line under the title, so a row the app may mark kept takes an element title in a `.cp-cell-stack`: in a table that is the title cell, whatever control columns, such as a selection box or an expand button, come before it. A row with no stack is only muted, its cells as they were, so the app gives a row it may mark kept a stack for the time and the reason. Null marks it fresh again and shows the lines it hid. Calling it again on a kept row rewrites its one line. It throws a `TypeError` for an invalid date.
- `KeptOptions` = `{ words?, locale? }`. `words(time, reason)` gives the line. `locale` is a BCP 47 language tag for the time, by default the browser's. The time is the time of day when it is today's, "03:00", and the date with the time on another day, "9 Nov 2026, 03:00".
- `installRowActions(opts?)` makes each one-action row in the page that action, whole, as "The row as a target" says: it marks the row `data-cp-row-action` and its action `data-cp-stretch`, which the stylesheet reads, and reads a row again when its controls change. `opts` = `{ signal? }`: the marks stay until every caller's signal has aborted, and a caller with no signal holds them for the page's life. Without it, only `a.cp-list-row` and `button.cp-list-row` take a row fill.
- The module does nothing when it is imported.
