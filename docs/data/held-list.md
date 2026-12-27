# held-list

`@cplieger/ui/held-list`

A list that holds its place. While the reader is in it, a change that would add rows or move them waits behind one line above the list, such as "3 newer rows · Show", so nothing moves under them. Show puts the rows in their places and moves focus to the first. A list in insert mode, by default one whose new rows go at its end, a log oldest first, lets them in at once: at the edge the reader is on they show, and away from it the row the reader looks at stays still on screen and those the reader has not seen are counted on the same line, whose Show goes to the newest. The rows that stay glide to their new places, a new row fades in, and a row the app lets go of fades out. A conversation, a [list](list-row.md) of cards newest first, takes its arrivals this way in insert mode at its start. A row the app could not refresh is marked kept by `markKept()` in [list-row](list-row.md). It serves a `.cp-list` and the body of a `.cp-table` alike, and the app renders and changes every row itself. The [lists guide](../guide/lists.md) says when to use it.

```html
<ul class="cp-list" role="list" aria-label="Activity">
  <li>
    <div class="cp-list-row">
      <span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>
      <span class="cp-cell-stack"><span>Frieren, Season 1</span><small>Grabbed <time datetime="2026-11-12T14:02:00Z">14:02</time></small></span>
    </div>
  </li>
  <li>
    <div class="cp-list-row" data-kept>
      <span class="cp-icon" data-cp-icon="radio-tower" aria-hidden="true"></span>
      <span class="cp-cell-stack"><span>Sonarr's queue</span><small class="cp-kept">As of 03:00: Sonarr walk partial</small></span>
    </div>
  </li>
</ul>
```

```ts
import { enhanceHeldList } from "@cplieger/ui/held-list";
import { markKept } from "@cplieger/ui/list-row";

const log = enhanceHeldList(list, { signal: page.signal });
events.on("grab", (grab) => {
  log.change((leave) => {
    const item = renderRow(grab);
    list.prepend(item);
    for (const old of [...list.children].slice(50)) leave(old);
    return [item];
  });
});
// A row's own fields change at once, whatever is held.
events.on("checks", (run) => log.patch(() => paintChecks(rowFor(run), run)));

// The Library is a table, and its words are its own.
const library = enhanceHeldList(tbody, {
  words: { count: (n) => (n === 1 ? "1 row changed" : `${String(n)} rows changed`) },
  signal: page.signal,
});
library.change(() => moveToSortedPlace(row), 1);

// A pass's steps, oldest first: each goes in at once, followed into view
// while the reader is at the end, else counted.
const steps = enhanceHeldList(ol, { edge: "end", signal: page.signal });
steps.change(() => {
  const item = renderStep(step);
  ol.append(item);
  return [item];
});

markKept(row, { from: walk.lastComplete, reason: "Sonarr walk partial" });
markKept(row, null); // fresh again
```

## The parts

- The offer line is a `div.cp-list-pending` the module puts before the list, or for a table body right above the table's frame: before the `.cp-panel` the table opens, else before the table, under a heading or toolbar the panel holds. It holds a span with the count's words and a small plain Show button, which the count describes, so a screen reader hears "Show, 3 newer rows". It is drawn as a [table](table.md)'s `.cp-batchbar`, on the accent wash. It stays until Show or `discard()`, or in insert mode until the reader has seen the rows. In insert mode at the start edge it is `div.cp-list-pending[data-edge="start"]`, sticking at `--cp-sticky-top` under a batch bar in the same holder, so the two stack in one sticky region. At the end edge it goes after the list, as `div.cp-list-pending[data-edge="end"]`, pinned to its scroller's end.
- A kept row carries `data-kept`, in muted ink, and a `small.cp-kept` line in place of its second line, whose clock the stylesheet draws ([list-row](list-row.md)). In a table, every cell of a `tr[data-kept]` is muted. Markup the server writes takes the same attribute and line, without the script.

## API

- `enhanceHeldList(list, opts?)` takes a `ul.cp-list` or `ol.cp-list` of `li` rows, or the `tbody` of a `.cp-table`, and returns a `HeldList`. It adds nothing to the page until a change is held.
- `HeldListOptions` = `{ edge?, arrive?, beside?, words?, reading?, settle?, signal? }`.
  - `edge` is where the list's new rows go: `"start"`, by default, for a list newest first, or `"end"` for one oldest first.
  - `arrive` is `"hold"`, by default at the start edge, which holds a change while the reader is in the list until Show, or `"insert"`, by default at the end edge, which puts it in at once and counts what the reader is away from.
  - `beside` is the element the line goes before at the start edge, and after at the end, by default the list, or for a table body the `.cp-panel` its table opens, else the table.
  - `words` = `{ count?, show? }`. `count(n)` gives the count's words, by default "1 newer row" and "3 newer rows". `show` is the button's word, by default "Show". A `count` that throws is reported to the page as an uncaught error, and the default words take its place.
  - `reading()` says whether the reader is in the list in a way the module cannot see, such as in a row's menu that is open outside it.
  - `settle` is how long, in ms, the count stays the same before it is said, by default 500.
  - `signal` drops what is held or counted, removes the line, and removes the listeners and every `tabindex` the module gave. Focus on the offer moves as Show's would. A change after it runs at once and is not counted.
  - A second `enhanceHeldList` on the same list ends the first, as its `signal` would, so a change through the first handle then runs at once.
- `HeldList` = `{ change(apply, rows?), patch(apply), show(), held, discard() }`.
  - `change(apply, rows?)` is a change that adds, removes or moves rows. In hold mode it runs `apply` at once when the reader is not in the list and nothing is held. Otherwise it holds `apply` and adds `rows`, by default 1, to the count. In insert mode it runs `apply` at once and counts the rows it placed that the reader does not see, the last of them standing for the rest of `rows`. `apply(leave)` adds, moves or removes the rows, and may return the rows it placed so that Show focuses the first. With none returned, the list's new children are taken. A row it passes to `leave` fades out while the reader sees it, else goes at once. Rows the app has already put in are counted by an `apply` that only returns them.
  - `patch(apply)` runs `apply(leave)` at once, whatever is held: a change to rows already in the list that adds, removes and moves none, such as a row's own fields or a row the person acted on becoming its outcome. It is never counted, and the row the reader looks at stays where it is.
  - `show()` does what a press on Show does and leaves focus where it is, so an app can bring the reader to their own new row while the caret stays in a composer.
  - `held` is the number of rows held now, or in insert mode counted and not yet seen.
  - `discard()` drops every held or counted change and the offer, such as before the app replaces the list whole. Focus on the offer moves to the list, or at the end edge to the newest row.

## Behaviour

- The reader is in the list when, at the moment of the change, focus is inside it, the pointer is over it, or the view has scrolled past the list's start. The view is what the reader sees: the window, less what a pinch zoom or the on-screen keyboard hides, cut by every box around the list that clips. Each scroller's `scroll-padding-block-start` counts as covered, so a list under a sticky header is in once its start is under the header. A list that scrolls itself is in once it is scrolled. At the list's start, untouched, a change goes in at once, as a log with the newest first should.
- Once one change is held, every later one is held behind it, in order, so a change never runs before an earlier one it depends on. Leaving the list does not release them, because the Show button sits outside the list, and pointing at it would otherwise release the rows under the pointer.
- The line goes in without moving a row: the module scrolls the line's scroller by the line's height as it goes in, with the browser's own scroll anchoring off for that one write so the two never add up. The line does not glide in, since a growing line would push the list under the reader.
- The count's words are said politely through [announce](../feedback/announce.md) once they have stayed the same for `settle` ms, and never twice in a row, so a burst of changes is said once. The line is not a live region, because a region made in the same change that fills it is missed, and it holds a button.
- Show runs the held changes in order, removes the line and moves focus to the first row they returned, in the page's order, past a group's heading item, a `.cp-since`, the foot and a row fading out, as [load-more](load-more.md) and [keyed-list](keyed-list.md) do: to the row's first part that takes focus, such as its title link (a disabled control, or one the page does not show, is passed over), else the row, its `.cp-list-row` for an item, which takes `tabindex="-1"` until it loses focus. With no row returned, focus goes to the list the same way, so it never drops to the page.
- In insert mode the reader is at the new-rows edge while that edge of the list lies at most 2rem past what the scroller shows, its `scroll-padding` counted as covered, or inside it, as below a composer above the list in the same scroller. It is the scroll alone that decides, never focus or the pointer. At the edge, new rows show at once, uncounted. At the end edge the newest is scrolled into view, and a scroll the reader takes over by wheel, touch, pointer or a key stops following. Away from it, the row the reader looks at is held still on screen and the new rows out of view are counted. A counted row the reader sees, by scrolling or as the view grows, clear of the sticky line and of what a pinch zoom or the on-screen keyboard hides, drops from the count, as does a counted row that leaves unseen. The lowered count changes the line's words and is not said again. Reaching the edge clears the count and the line.
- The list sets `overflow-anchor: none`, since the module keeps the reader's place itself in every engine, and WebKit has no scroll anchoring.
- At the end edge nothing waits, since a row that goes in below the reader moves nothing they see. A row is below the reader when its end, plus its `scroll-margin-block-end`, is past the end of what a box around it that scrolls, or the window, shows, and that scroller can still scroll toward it. A scroller's `scroll-padding-block-end` counts as covered, as by a bar fixed at the window's foot or, on the page, the phone's home indicator, and the line is pinned above it. A host whose pinned foot covers the scroller's end gives its rows that margin. A host that follows the end scrolls there itself inside `apply`, and a row it scrolls into view is not counted.
- At the end edge the newest counted row is the last one `apply` returned, in the page's order. Show scrolls it into view at the view's end, smoothly unless the person asked for less motion, and moves focus to it, as Show at the start edge does, without a second scroll. A row that arrives during that scroll is followed, not counted, until the reader takes the scroll over. The count goes once the reader sees the newest row, by scrolling or as the view grows, and focus on the offer moves to it, so it never drops to the page.
- The module does nothing when it is imported.
