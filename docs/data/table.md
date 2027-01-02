# table

`@cplieger/ui/table`

The parts of a `.cp-table` that need a script. `enhanceSort` runs sortable headers, and `enhanceBatchBar` runs the `.cp-batchbar` that acts on the selected rows. `enhanceRowDetail` opens the detail under a row that explains itself, and `skeletonRow` gives the row that stands for one while the table loads. The [lists guide](../guide/lists.md#tables) says how a table behaves, and the [inventory](../guide/inventory.md#lists-and-tables) lists its classes.

## Markup

```html
<section class="cp-batchbar" aria-label="Selected entries" hidden>
  <span class="cp-batch-count"></span>
  <button class="cp-button" data-variant="quiet" data-size="sm" type="button" data-batch-every hidden>Select all</button>
  <button class="cp-button" data-size="sm" type="button" data-batch-clear>Clear</button>
  <button class="cp-button" data-variant="primary" data-size="sm" type="button" data-batch-action="Grab">
    <span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>
    <span class="cp-roll">Grab</span>
  </button>
</section>
<h2 id="library-h" tabindex="-1">Library</h2>
<div class="cp-panel" data-flush>
  <table class="cp-table" aria-labelledby="library-h">
    <thead>
      <tr>
        <th scope="col" data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select all entries on this page"></label></th>
        <th scope="col" aria-sort="ascending"><button class="cp-sort" type="button">Title</button></th>
        <th scope="col" data-col="num"><button class="cp-sort" type="button">Size</button></th>
        <th scope="col" data-col="actions"><span class="cp-visually-hidden">Actions</span></th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select Mushishi"></label></td>
        <td>
          <div class="cp-title-cell">
            <span class="cp-cover" data-harmony="4" aria-hidden="true"><span class="cp-icon" data-cp-icon="tv"></span></span>
            <div class="cp-cell-stack"><a href="/series/mushishi" data-cp-tip="Mushishi">Mushishi</a><button type="button" class="cp-meta" data-cp-tip="TV, 2005, 26 episodes" data-cp-tip-toggle>TV, 2005, 26 episodes</button></div>
          </div>
        </td>
        <td data-col="num" data-sort="44.8">44.8 GB</td>
        <td data-col="actions">
          <div class="cp-toolbar">
            <button class="cp-button" data-size="sm" type="button" aria-label="Grab Mushishi">…</button>
            <button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="row-menu" aria-label="More for Mushishi">…</button>
          </div>
        </td>
      </tr>
    </tbody>
  </table>
</div>
```

- A table holds no `<caption>`: a heading outside it names it, through `aria-labelledby` on the table, and its range, such as "1 to 25 of 412", is the [pager](../guide/lists.md#tables)'s. The flush `.cp-panel` scrolls a table wider than it. [`enhanceScrollRegion`](#scroll-panel) makes it a region named by the same heading, and a stop for the keyboard, only while the table overflows it.
- A sortable header is a `<th>` holding a `<button class="cp-sort">` with the column's name. The stylesheet draws its arrow, shown on the column whose `<th>` carries `aria-sort`, and hidden from a screen reader, which reads the order from `aria-sort`.
- Each cell sits in the middle of its row's height, so a one-line cell centres beside a title and its line. A number (`data-col="num"`), select, actions or expand column, and a [ranked-bars](ranked-bars.md) column, hugs its widest cell at any table width, and the text columns take the table's leftover width. A number column ends its values and header together and never breaks a value from its unit. A `<time>` in a cell stays on one line. `data-align="start"`, `"center"` or `"end"` on a cell sets its alignment over its column's. A cell of running text with `data-cp-wrap` keeps a 12em floor once the table is wider than its box and scrolls, and a short cell with `data-cp-line`, such as a size or a date, stays on one line. The [markdown](../content/markdown.md) renderer writes both, and `data-col="num"` on a column of numbers.
- A line parts each row from the next, the head from the body, one body from the next and the last body from a `<tfoot>`, such as a chart's Total row. The last row shown has none, past a hidden detail row or an empty body, since the table's box draws that edge. A head row keeps its line under an empty corner cell too.
- `.cp-title-cell` puts a `.cp-cover` beside an element title and its line, or an icon or an `.cp-avatar` at a list row's sizes. The two lines sit tight as a list row's do: each is trimmed to its text, they are `--cp-space-1` apart, and they are centred beside the cover, which sets the row's height. A title link's underline stays clear of the line below, as in a list row. The cover is 2rem wide (`--cp-cover-row-w`) and 6px (`--cp-cover-inset`) from the row's top and bottom edges, its glyph at 16px. The two lengths are the shared cover tokens a list row's cover reads too. The cover's harmony colour, glyph and `<img>` are the cover's own, as the [inventory](../guide/inventory.md#lists-and-tables) describes.
- A title cell's title and its line keep one line each at every width, cut with an ellipsis as a list row's are, so every row is the cover's height, known before its data comes. A line is cut along its length only and takes the column's width, so its marks, other scripts and a link's underline draw whole, and the ellipsis comes only where its words run out of room. The full title stays in the link's name and on the page it opens. A cut line follows a list row's rule for one, in [list-row](list-row.md)'s Body: the app writes the title's full text in the link's `data-cp-tip`, and the line, outside any whole-row link, is a `<button type="button">` with its class, its full words in `data-cp-tip` and `data-cp-tip-toggle`, drawn as the text it holds, so a keyboard, a click and a tap toggle its tip. A focused line's ring goes round both lines, as in a list row. Under a finger a title cell's first line that is a link or a button answers across the cell, cover included: across its whole height over lines that hold no control, so it meets 44px, and down to the middle of the gap over a line that holds one, such as a cut line's tip toggle, which keeps its own press. The cover's height holds two controls about 30px each.
- Under 44rem the title cell is the column that narrows, so the table fits its panel, and a row's worded action that shows an icon at rest keeps only that icon, hiding its `.cp-roll` words. One whose icons are all parts (busy, done, on) or hidden keeps its words. Its `aria-label` names it, such as "Grab Mushishi", so give it the same words in `data-cp-tip`, as every icon-only control has.
- A row whose one action is a link or a button, such as its title link, is that action, whole, under `installRowActions()` from [list-row](list-row.md): a press anywhere in it follows the action, and it takes a list row's wash under a mouse ([list-row](list-row.md) "The row as a target"), as the row a keyboard is in does. A row of two actions or none takes no fill under a mouse, and its title link underlines like any link.
- A row whose link carries `aria-current="true"`, such as the entry open beside its detail in a [list and detail](../layout/list-detail.md), takes the selected wash, as a picked row does.
- A row's actions sit in a `.cp-toolbar`. Its worded action confirms in place with [confirm](../buttons/confirm.md), and its ⋯ buttons all open one `.cp-menu` through [menu](../overlays/menu.md). A row's one decision to press at once, marked `data-part="primary"` before its ⋯, is hidden under 30rem of the table's flush `.cp-panel`, and the ⋯ menu offers it first ([menu](../overlays/menu.md#a-rows-primary-beside-its-menu)).

## Loading

```ts
import { skeletonTiming } from "@cplieger/ui/skeleton";
import { skeletonRow, skeletonRows } from "@cplieger/ui/table";

// Rows on the page: each stands for itself, its height included.
const bones = skeletonRows(table, [...body.rows]);
const t = skeletonTiming(() => body.replaceChildren(...bones));

// No rows yet: one row in the table's shape, cloned.
const bone = skeletonRow(table);
body.replaceChildren(...Array.from({ length: 20 }, () => bone.cloneNode(true)));
```

- `skeletonRow(table, from?)` returns a `<tr data-skeleton aria-hidden="true">` in a loaded row's shape. A title cell holds a cover-sized bone beside a bar per line of the loaded title cell, a `.cp-cell-stack` a bar per line of the loaded stack, a run of bare text beside an element included, and any other cell one. A line that draws no box draws no bar: one hidden by the attribute, such as one a [kept](list-row.md) row hid, or by its style, and one taken out of flow. A stack or title cell that draws no box draws none for its lines either, nor a cover. A `display: contents` child draws a bar per line it holds. A loaded row out of the document has no style, so there only the `hidden` attribute is read. While the loaded row is laid out, the skeleton also takes its height, and each cell takes its loaded cell's width as its least, so a title wrapped onto more lines under a phone's width keeps its row's height and a column sized by its content, such as the actions, keeps its edges. Both are the row's laid-out sizes, which a transform or zoom above the table does not scale, and both hold only in that table's container at its width when they were taken: once that width changes, the skeleton and every clone of it in the table drop them and keep their shape, and so does a clone as it goes into another table, or into the table after its container's width changed. Give each row on the page its own skeleton, and clone one only for rows not drawn yet.
- `skeletonRows(table, rows)` gives `skeletonRow(table, row)` for each of `rows`, in order, laying out the head and each section once for them all, where a row at a time lays out its section down to that row: give a body's rows to it in one call, as the example does.
- The skeleton holds one cell per cell of the loaded row, at its colspan and rowspan, so a head cell spanning two columns keeps both cells' shapes. Each cell takes the loaded cell's `data-col` and `data-priority`, else those of the head cells over it in the head's last row, nearest the body, a cell spanning down from a row above included, in the head or in the body, so the same columns step aside. Each line of a plain `.cp-cell-stack` in a cell is at least the stack's line tall, whatever its font, as a list row's is, and a mark in a line, such as a chip, a badge, a state or a glyph, is drawn inside it rather than raising it. A title cell's two lines sit trimmed beside its cover, which sets the row's height, and a mark in one stays clear of the other, as in a list row. So loading and loaded rows are one height and the table keeps its size when the data comes. [skeleton](../feedback/skeleton.md) times it.
- `from`, a loaded row that may be out of the document, gives the shapes, else the table's first loaded body row, whose cells also stand for a missing head. Before any row has loaded, the head's cells and `data-row` on the table name them. `data-row="media"` gives the first column without a `data-col` a title cell with a cover and two bars, a table with no head its one cell, and every other cell one bar. A length, such as `data-row="4rem"`, makes every cell that tall.

## Sort

```ts
import { enhanceSort } from "@cplieger/ui/table";

enhanceSort(table, {
  onSort: (header, order) => navigate({ sort: header.dataset.key, order }),
  signal: page.signal,
});
```

- Each `.cp-sort` button keeps its column's words as its name, so the header, and every cell read with it, is named by the column alone. A press on an unsorted column sorts it ascending, and on the sorted one turns its order. `aria-sort` moves to the pressed header, and "Sorted by Size, ascending" is announced.
- Without `onSort`, the rows are reordered in the page and glide to their new places. A row sorts by its cell's `data-sort`, or else its text. Two numbers compare as numbers, numbers come before words, and words compare in the table's language, the `lang` of its nearest element that has one, numbers within them by value. A `data-part="detail"` row stays after the row before it. A sortable table nested in a cell sorts only its own rows.
- With `onSort`, the app orders the rows itself, such as by writing the sort into the URL and loading the page again.
- `words.sorted(column, order)` gives the announcement in another language.
- `signal` removes the listeners.

## Batch bar

```ts
import { enhanceSelectAll } from "@cplieger/ui/checkbox";
import { enhanceConfirm } from "@cplieger/ui/confirm";
import { enhanceBatchBar } from "@cplieger/ui/table";

const rows = () => table.querySelectorAll<HTMLInputElement>('tbody [data-col="select"] input');
enhanceSelectAll(all, rows, { signal: page.signal });
const bar = enhanceBatchBar(batchbar, { boxes: rows, all, total: () => results.total, signal: page.signal });
const grab = enhanceConfirm(grabButton, { busy: "Grabbing…", done: "Grabbed", onRest: bar.sync });
```

- The same bar acts on a list's picked rows: pass the boxes of its `label[data-part="select"]` leads, as [list-row](list-row.md#what-each-case-writes) writes them.
- The bar glides in once a row is selected and out once none is, its height and its fade on the medium length. It shows and hides at once in Firefox 159, which has no `interpolate-size`, and under reduced motion. `.cp-batch-count` reads "3 selected", and each `data-batch-action` button adds the count to its word, such as "Grab 3". A button whose confirm cycle runs keeps its words until `sync()`, so pass `bar.sync` as its `onRest`.
- Once the whole page is selected and `total()` is more than the page holds, the `data-batch-every` button offers "Select all 412 entries". Its press counts every matching row and moves focus to Clear. Changing a box ends it.
- Clear, and Escape while focus is in the bar or the boxes' table or list, clear the selection and return focus to the header box, or the first row's box without one. Escape is left alone while an automatic popover is open, which takes it to close, and when a handler has already prevented it.
- The header box is named "Select all 25 entries on this page".
- While the bar shows, a control in the rows of a table or list in the bar's holder, its parent element, scrolls clear of the bar when focus reaches it: the bar writes its height, as it wraps too, in `--cp-batch-h` on its holder, which the controls take as their `scroll-margin-block-start` on top of the root's scroll padding.
- Each change to the count is announced politely, once per press, and "Selection cleared" once none is left.
- `onChange({ count, everything })` runs after each change, once for a press that changes many boxes, with the selection it ends on. The returned bar reads `count` and `everything`, `sync()` shows the boxes' state after code changes them, and `clear()` clears.
- `words` gives `count`, `cleared`, `every`, `page` and `action` in another language.
- `signal` removes the listeners.

## Live rows

A table body takes the same live behaviour as a list: [keyed-list](keyed-list.md) keeps its rows keyed, and [held-list](held-list.md) holds a change while the reader is in the table, on one `tbody`. New and moved rows go through `held.change()` with `keyed.update()` inside it, a row's own fields through `held.patch()` on `keyed.rowOf(key)`, and a row the person acted on is pinned with `keyed.pin(key, true)` so it keeps its outcome and its place through every later read that leaves it out. Rows that stay glide to their new places, a sort's included, a new row fades in and a row that goes fades out. When the held list's offer and a batch bar show together over one table, they stack in one sticky region, the bar first.

```ts
const keyed = enhanceKeyedList(tbody, { keys: store.ids(), row: renderRow, window: false });
const held = enhanceHeldList(tbody, { arrive: "insert" });
events.on("pulls", () => held.change(() => keyed.update(store.ids())));
events.on("checks", (pr) => held.patch(() => paintChecks(keyed.rowOf(pr.id), pr)));
merged.then((pr) => held.patch(() => keyed.pin(pr.id, true)));
```

## Scroll panel

```ts
import { enhanceScrollRegion } from "@cplieger/ui/table";

enhanceScrollRegion(panel, { signal: page.signal });
```

- While the table overflows its flush `.cp-panel`, in either axis, the panel carries `tabindex="0"`, `role="region"` and the table's `aria-labelledby` or `aria-label`, so the arrow keys scroll it in every browser: Safari makes no scroller a stop by itself. A table that fits adds no stop and no landmark, once focus is off the panel.
- They start on, so a page can focus a panel it is still inserting. The watch follows the panel's size, the table's, rows added to it and a change to the table's name, until `signal` aborts, including while the panel is out of the document and after it is put back.
- `label` names the region when the table carries no name, and `namedBy` takes the name from another element than the panel's first child. A name the panel has of its own is kept.
- A `tabindex` or `role` the page gave the panel comes back while the table fits and once `signal` aborts. So does a name, but on a `div` without a role it comes back only when `signal` aborts: a screen reader says no name on a box that is nothing.
- A `.cp-table-scroll` takes it the same way, named by `label` or its table's name: the [markdown](../content/markdown.md#the-table-region) renderer calls it on each table region and code block it builds.

## Row detail

```html
<table class="cp-table">
  <thead>
    <tr>
      <th scope="col" data-col="expand"><span class="cp-visually-hidden">Why this rank</span></th>
      <th scope="col">Release</th>
      <th scope="col" data-col="num">Rank</th>
      <th scope="col" data-col="actions"><span class="cp-visually-hidden">Actions</span></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td data-col="expand">
        <button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-expanded="false" aria-controls="why-arid" aria-label="Why Arid's release ranks first">
          <span class="cp-icon" data-cp-icon="chevron-right" aria-hidden="true"></span>
        </button>
      </td>
      <td><div class="cp-cell-stack"><strong>[Arid] Frieren S01E04</strong><span class="cp-meta">English, ASS</span></div></td>
      <td data-col="num">1st</td>
      <td data-col="actions">
        <button class="cp-button" data-size="sm" type="button" aria-label="Download [Arid] Frieren S01E04">
          <span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>
          <span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>
          <span class="cp-roll">Download</span>
        </button>
      </td>
    </tr>
    <tr id="why-arid" data-part="detail" hidden>
      <td colspan="4">
        <div>
          <dl class="cp-facts" data-variant="compare">
            <dt>Episode</dt>
            <dd><span class="cp-state" data-tone="success"><span class="cp-icon" data-cp-icon="check" aria-hidden="true"></span>Same</span><small>S01E04 in both</small></dd>
            <dt>Release group</dt>
            <dd><span class="cp-state" data-tone="warning"><span class="cp-icon" data-cp-icon="triangle-alert" aria-hidden="true"></span>Differs</span><small>Arid's video, a fansub's subtitles</small></dd>
          </dl>
        </div>
      </td>
    </tr>
  </tbody>
</table>
```

```ts
import { enhanceRowDetail } from "@cplieger/ui/table";

enhanceRowDetail(table, { signal: page.signal });
```

- A row that explains itself has a first column, `data-col="expand"`, holding a quiet small button with the chevron. Its `aria-controls` names the `<tr data-part="detail">` that follows the row, and its name says what opens, such as "Why Arid's release ranks first". The chevron turns to point down while `aria-expanded` is `"true"`.
- The detail row has one cell across the table, holding one element, which takes the detail's padding and starts in line with the row's first data column. The row takes that element's height rather than the table's row height. What it explains is often a `.cp-facts` list with `data-variant="compare"`: each fact's label, a `.cp-state` word with its glyph, and a note.
- A press turns `aria-expanded` and shows or hides the row, and the stylesheet glides its element open or shut, its padding with its height, on the medium length, as every disclosure glides. The row stays drawn until the glide ends. A press during a glide turns back from where it is. A row shown at load or moved by a sort is drawn at once. Each row starts as its button's `aria-expanded` says. In Firefox 159, which has no `interpolate-size`, and under reduced motion, the row shows and hides at once.
- [Sort](#sort) keeps a detail row after its row.
- `signal` removes the listener.

## Outcome

A row action whose result is worth keeping in view, such as a download, sits in a `.cp-outcome` that settles in its cell into a link to the result, in the success tone, or its failed `.cp-state` above Retry, holding one width throughout. [outcome](../feedback/outcome.md) runs it.
