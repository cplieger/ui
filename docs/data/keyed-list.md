# keyed-list

`@cplieger/ui/keyed-list`

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

A list whose rows are keyed. The app gives the rows' keys in order and makes each row once. On a live update it gives the keys again, and each drawn row keeps its element, so the app patches only the rows that changed. A reorder moves the other rows around the focused one, and the row at the top of the view stays where it was. A long list, such as tens of thousands of titles, draws only the rows in view, and a page the server has not sent yet shows as skeleton rows. It serves a `.cp-list` and the body of a `.cp-table` alike, and the app renders and patches every row itself. The [lists guide](../guide/lists.md) says when to use it.

```html
<span id="title-count"></span>
<ul class="cp-list" role="list" id="titles" data-virtual aria-label="Titles"></ul>
```

```ts
import { enhanceKeyedList } from "@cplieger/ui/keyed-list";

let searches = 0; // declared first: the first draw calls need() at once
const titles = enhanceKeyedList(list, {
  keys: page.ids, // undefined where a page has not come yet
  of: page.total,
  count: document.getElementById("title-count"),
  row: (id) => renderTitle(store.get(id)),
  need: (start, end) => {
    const asked = searches; // an older search's page is dropped
    void server.titles(search.value, start, end).then((page) => {
      if (asked === searches) titles.update(store.add(page));
    });
  },
  signal: page.signal,
});

events.on("title", (t) => {
  const row = titles.rowOf(t.id);
  if (row !== undefined) patchTitle(row, t); // only this row changes
  titles.update(store.ids());
});
search.addEventListener("input", () => {
  searches += 1;
  titles.reset(store.matching(search.value), store.total);
});

// A short list, such as a conversation list, keeps every row drawn.
const conversations = enhanceKeyedList(list, { keys, row, window: false });
```

## The parts

- `.cp-list[data-virtual]` is a long list's own scroller, `--cp-list-h` tall (22rem by default). Its rows stay in flow, each at its own height, between `li[data-part="spacer"]` items that stand for the rows out of view. A list that scrolls with the page, or inside a panel, needs no attribute.
- A table body windows the same way, with `tr[data-part="spacer"]` rows of one cell across the columns. `tbody[data-virtual]` holds the columns at the widths its head gives them, so they do not move as rows come into view and leave it.
- A row not loaded yet is a skeleton in the loaded rows' shape, hidden from a screen reader, so a row keeps its height when its data comes. A list draws [list-row](list-row.md)'s `skeletonListRow`, and a table body draws [table](table.md)'s `skeletonRow`. The first row the list draws, a heading passed over, gives every later skeleton its shape, even after that row has left the window. Once an `update()` or `reset()` drops that row's key, the skeletons keep its shape until a row of the new keys is drawn.
- A skeleton follows its model row: when the app patches that row into another shape, such as a second line, or the width, text size or pointer tier changes its height, every skeleton is drawn again in its new shape. When `row()` makes the model row's key anew after it left the window, the new row is the model; when it hands the model row's element to another key, the skeletons keep the shape the model gave. A table body's skeleton holds every column, each cell one row tall, and leaves out a column a cell from a row above spans down over, so no row adds a column. A list drawn whole, with `window: false`, measures the model once it is placed and follows its height while a skeleton shows. A table body not in a table yet draws a skeleton of one cell, or in its model row's cells, and takes the head's columns once it is in a table. A draw whose `row()` throws, on any of its rounds, puts the list back as it was and rethrows: its children, the marks the draw wrote on them, focus, a caret or selection inside them, the scroll, the count and every lookup (`length`, `rowOf()`). A first draw stops observing and drawing then; a throwing `update()` or `reset()` leaves the list as it was before the call, ready for the next one. Put `data-row` on the list or the table when its first rows may come unloaded, so the skeleton knows the shape before any row has loaded. Until a skeleton is measured its slot is the loaded rows' mean, so the scroll height does not jump when the first one is drawn. The list carries `aria-busy="true"` while one shows.

## API

- `enhanceKeyedList(container, opts)` takes a `ul.cp-list` or `ol.cp-list` of `li` rows, or the `tbody` of a `.cp-table`, and returns a `KeyedList`. The module owns the container's children from then on, but a `.cp-list-foot`, which stays last.
- `KeyedListOptions` = `{ keys, row, window?, need?, of?, count?, words?, overscan?, settle?, signal? }`.
  - `keys` are the rows' keys in order, each once, with `undefined` for a row not loaded yet. Its length is the list's. A key given twice throws a `TypeError`.
  - `row(key, index)` makes the row for `key`: an `li` in a list, a `tr` in a table body, else it throws a `TypeError`. An element that another drawn key's row still is throws a `TypeError` too, since one node cannot stand at two places; an element whose key left the list or the view may be given for another key, and a focused one keeps its focus. A press on a row that is given for another key, or dropped, before the release makes no click, so a release never runs the action of a record other than the one pressed. Only that press's own click is judged: a click no pointer made, from the keys, assistive technology or the app's `el.click()`, runs for the record the row holds then, even after a press that made no click, such as a Safari tap on a row's plain text. A press on the `.cp-list-foot` or another element the list does not key keeps its click. A group's heading is a row too, an `li` holding a `.cp-list-heading` (below). It is called when the row is first drawn, and the module keeps the element while the row is drawn. A row that leaves the view is dropped, and made again from the app's current data when it comes back. So what the reader changed in a row, such as a `<details>` they opened, is the app's state, kept by key, for `row()` to make the row with it again.
  - `window` draws only the rows in view and `overscan` each side, by default true. False draws every row, for a list short enough to draw whole that still needs its rows keyed. Firefox lays a list out in at most 9,999 rows ([bug 1752237](https://bugzilla.mozilla.org/show_bug.cgi?id=1752237)), so a list drawn whole stays under that. A list with `data-layout="grid"` is drawn whole, since its tiles share a line.
  - `need(start, end)` asks for the drawn rows from `start` to `end` (not including `end`) whose keys are `undefined`, once for each new span. A `reset()` asks again for its spans, even where an earlier set's request for the same places is still out. The module never fetches: the app answers with `update()`, and drops an answer to an earlier set's request, as the example does.
  - `of` is every row before any filter, for the count, by default the keys' length.
  - `count` is the element the count is written in. With none, nothing is written or said.
  - `words` = `{ count? }`. `count(n, of)` gives the count's words, by default "5 of 640 titles", its numbers grouped in the list's language (the nearest `lang`, as [format](../core/format.md) reads it), "1 title" for one, and the noun bound to its number by a no-break space.
  - `overscan` is how many rows are drawn past each edge of the view, by default 5.
  - `settle` is how long, in ms, a new set's count stays the same before it is said, by default 500.
  - `signal` removes the listeners and the observer. The drawn rows stay.
- `KeyedList` = `{ update(keys, of?), reset(keys, of?), rowOf(key), reveal(key, opts?), pin(key, pinned), length }`.
  - `update(keys, of?)` is a live change: the keys in their new order. A drawn row keeps its element and its attributes, so the only changes to the page are the app's own patches and the rows that move, come or go. The rows that stay glide to their new places, a new row fades in, and a row in view whose key left fades out (below). The count is written but not said.
  - `reset(keys, of?)` is a new set of rows, such as after a filter or a search: the view goes back to the list's start, and the count is written and said once it settles. Focus on a row whose key left moves to the new row in its place without scrolling the view away from the start. Nothing glides or fades, every pin is dropped, and a row still fading out goes at once.
  - An `update()` or `reset()` called while another draws, such as from `row()`, runs once that draw ends. When the draw throws, the calls waiting on it are dropped.
  - `rowOf(key)` is the drawn row of `key`, or a pinned row out of view, where the app patches a live change, or `undefined` otherwise.
  - `pin(key, pinned)` pins a row the person acted on, such as one that now shows its [outcome](../feedback/outcome.md), so it stays at its place through every `update()` that leaves its key out, as a server's next read leaves out a merged pull request. Each such pin goes directly after the latest key before it in the last order drawn, else at its last index. Its element is kept while the window leaves it out of view and drawn again as it was, without `row()`. `pin(key, false)` lets it go: one out of view goes at once, a drawn one at the next `update()` that leaves it out. A key not in the list is left alone.
  - `reveal(key, opts?)` draws `key`'s row at its place, scrolls it into view, and returns it, or `undefined` for a key not in the list. `opts` = `{ scroll? }`: `scroll: false` draws the row without scrolling, as a held change needs (below). A row drawn out of view stays drawn while it has focus, and leaves at the next draw otherwise.
  - `length` is the number of rows, drawn or not, the pinned ones included. The indices `row()`, `aria-posinset` and `aria-setsize` give count the pinned rows too, while `need()` asks in the app's own indices and the count words count the app's keys alone.

## Behaviour

- The rows in view are the ones that meet what the reader sees of the list: the window, less what a pinch zoom or the on-screen keyboard hides, cut by every box around the list that clips, and by the list itself when it scrolls. So the rows drawn never pass the window's height and `overscan` each side, however tall the list or a box around it is, a box that grows with its rows included. Rows may differ in height: a wrapped row, a row with its `<details>` open or a `<progress>` under it, a day's heading. Each drawn row's height is measured and kept by its key, again whenever it changes size, and a row not drawn yet counts as the mean of those measured, so the spacers stand for the rows they replace and a list scrolled end to end ends where it would with every row drawn. A new width, text size or pointer tier measures each row again as it is drawn.
- A change of height above the view, a row there growing or the mean moving as rows are measured, moves the scroller by the difference with `scrollBy()`, so the row at the top of the view stays still. The scroller is the list while its rows overflow it, else the nearest box around it that scrolls, else the page, so a list set to scroll whose box grows with its rows moves the page. `reset()` goes back to the list's start by `scrollBy()` too. Neither writes an absolute scroll offset, so a scroll the reader makes meanwhile is added to, never undone. `reveal()` is the one that moves the view to a place: it scrolls the row into view with `scrollIntoView()`.
- A scroll or a resize draws its rows in that frame's animation callbacks, before the frame is painted, never in its event: WebKit stops anchoring a scroller for good once a change is laid out inside its scroll event. So an app's own scroll listener sees the rows the last frame drew. A drawn row above the view that grows between draws is put back by `scrollBy()` once the frame is laid out, before it is painted, whether or not the browser anchors: Safari stops its own anchoring in every scroller of a page once it has laid out an element placed with `position-anchor`, as a list row's press areas are.
- Rows stay in flow and in order, so the reading order and the Tab order are the list's order, and a table keeps its columns. A windowed `li` carries `aria-setsize` and `aria-posinset`, and a windowed `tr` its `aria-rowindex` with the table's `aria-rowcount`, so a screen reader hears "41 of 20,000". The module adds no listener, tab stop or role to a row, so a row whose one interactive part is its title link keeps it as its only stop. Only drawn rows are in the Tab order, so Tab reaches the next row's part only while it is at most `overscan` rows on: give each row a part that takes focus, such as a log row's link in its words, or raise `overscan` past the longest run of rows without one.
- The focused row is the one holding the focus of the list's document, or of its shadow root when the list is in one. It stays drawn wherever the list scrolls, at its place between the spacers. A reorder moves the other rows around it and never the focused row itself, since putting a node back in the page drops its focus. When the focused row's key leaves the list, focus moves to the row now at its place, or the last row, the way a [held list](held-list.md)'s Show lands on a row: its first part that takes focus, else the row itself. With no row left it goes to the list.
- A key that moves focus into a row the list's edge cuts, such as a Tab onto the row past its last whole one, scrolls the whole row into view, so the ring drawn round the row stays whole; the browser alone would bring in only the focused control.
- On `update()` a row in view whose key left takes `data-cp-leaving` and `inert`, which takes it out of the accessibility tree, and fades out before it goes, the rows after it gliding up into its gap. While it fades it is out of `length`, the slots and the row counts, a second `update()` neither draws it twice nor drops a row, and it keeps its place by its neighbours: before the row that followed it, else after the row before it, on its side of the focused row; with neither drawn it goes at once. A test or any reader of the DOM counts live rows with `:not([data-cp-leaving])`. A row out of view, every row of an update while the list is `aria-busy="true"`, and every row of the first draw go at once. A key that comes back while its row fades gets a new row; when `row()` gives the fading row again, that row stays, its fade ended.
- On `update()` the row at the top of the view stays where it was, so rows that arrive or leave above it move nothing the reader sees. Of the rows in view, the one kept is the first that moved as most of them did, so a row that itself moved to the top is passed over. At the list's start nothing is kept, so a row put first shows. The browser's own scroll anchoring is off for each of the module's writes, so the two never add up.
- The module does nothing when it is imported.

## Groups

A long list of groups, such as an activity log by day, is one list whose rows include each group's heading: the app flattens the groups into one run of keys, and its `row()` makes an `li` holding the heading for a heading's key.

```ts
const log = enhanceKeyedList(list, {
  keys: days.flatMap((day) => [`day:${day.id}`, ...day.events.map((e) => e.id)]),
  row: (key) => (key.startsWith("day:") ? dayHeading(key) : eventRow(key)),
});
```

```html
<ol class="cp-list" role="list" data-divider="timeline" data-surface="plain" data-lines="wrap" data-virtual aria-label="Activity">
  <li><h3 class="cp-list-heading">Today</h3></li>
  <li><div class="cp-list-row">…</div></li>
</ol>
```

A heading item draws as a group's heading does (list-row's "Groups"), and a screen reader counts it among the list's items.

## With a held list

A list that both holds its place and keeps its rows keyed, such as a library, makes the keyed list's `update()` the held change, and returns the changed row so Show can focus it:

```ts
held.change(() => {
  library.update(store.ids());
  const row = library.reveal(changed.id, { scroll: false });
  return row === undefined ? [] : [row];
}, 1);
```

A row's own fields, such as checks turning green, change through the held list's `patch()` on `rowOf(key)`, which runs at once whatever is held. The same list and held list serve a table body.

The change runs at once when the reader is not in the list, so it must not scroll: `reveal()` with `scroll: false` draws the row at its place, wherever the view is, and the page stays still until the reader's Show focuses the row. A list drawn whole (`window: false`) can return `library.rowOf(changed.id)` instead, since every row is drawn.
