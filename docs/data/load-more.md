# load-more

`@cplieger/ui/load-more`

The next page of a list, one press at a time. A button in the list's foot, such as "Show older", adds the page after the last row. A page only ever goes in at the list's end: a newest-first list, such as a conversation's messages, takes its older ones at its foot like every other list. A press turns the button busy, puts the page in, moves focus to the first item it added and says how many came. The button then takes the page's words, or goes with its part once no page is left. A page that fails is said, and the button reads Retry. The app fetches each page and renders its items itself. One module serves jobs, conversations, an activity log and a conversation's older messages. The [lists guide](../guide/lists.md) says when to use it.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

```html
<ul class="cp-list" role="list" aria-label="Conversations">
  <li><a class="cp-list-row" href="/c/ui">…</a></li>
  <li class="cp-list-foot"><button class="cp-button" type="button">Show older</button></li>
</ul>
```

```ts
import { enhanceLoadMore } from "@cplieger/ui/load-more";

enhanceLoadMore(showOlder, {
  load: async (signal) => {
    const page = await api.conversations({ before: cursor, signal });
    cursor = page.next;
    return { items: page.rows.map(renderRow), more: page.next !== null };
  },
  signal: view.signal,
});
```

## The parts

- `li.cp-list-foot` is a list's last item, a row of its own that is the one button: it spans the list, one control tall for the pointer tier (44px under a finger), its words centred, with a row's fill under a mouse, divided from the rows above as a row is. Write its button as a plain `.cp-button`: the foot sets its size, words and fill. A list of groups, such as a history's days, is one list whose headings are items of it (`<li><h3 class="cp-list-heading">Today</h3></li>`), so a page's rows go before the foot and continue the last day, and a page that starts a new day brings its heading item first. One page can do both. A windowed list, whose items a [keyed-list](keyed-list.md) owns, takes a `div.cp-list-foot` after it, the same row, and a page's rows go at its end. A `.cp-table` takes a `div.cp-list-foot` after it, or after the `.cp-panel` that holds it, divided by their edge, and a page's rows go at the end of its last body, which the module adds before any `tfoot` when the table has only its head. A page's `tbody` elements go after its last body. A table whose rows a [held-list](held-list.md) also watches writes that body empty in its first render, so both modules work on the same one.
- Day separators, a group's heading items and the "New since your last visit" marker can come with a page and are not counted.
- The module gives a button that has only words the `.cp-roll` they roll in and a `spinner-arc` that turns while it is busy, which the stylesheet draws. A button whose markup holds them already, as a [confirm](../buttons/confirm.md) button's does, keeps its own, and a busy icon span with no `data-cp-icon` takes `spinner-arc`. The button fills its row, with each state's spinner and words centred in it, so its words roll up and down and never slide sideways.

## API

- `enhanceLoadMore(button, opts)` wires `button`. It throws a `TypeError` when the button is in no list's foot, or its `div.cp-list-foot` follows no list, table or panel holding a table, and `list` is not given.
- `LoadMoreOptions` = `{ load, list?, words?, signal? }`.
  - `load(signal)` fetches the next page and resolves to `{ items, more, label? }`. `items` are the elements to add in their order. One already in the list, such as a row a [keyed-list](keyed-list.md) drew or a row the app put in the list itself, stays where it is. `more` says whether another page is left. `label` gives the button new words from now on, such as "Show the last 3". A rejection is the failed state. `signal` aborts when the module's signal does.
  - `list` is where the items go. By default, the list a `li.cp-list-foot` ends, or what a `div.cp-list-foot` follows: a list takes them at its end, before the foot, and a table, or a panel holding one, in its last body. A table given as `list` takes a page's rows in its last body and its bodies after its last body. A body the module adds goes before any `tfoot`. The list is looked up again for each page, so an app may draw it as another element in between.
  - `words` = `{ count?, busy?, failed?, retry? }`. `count(n)` is said once a page of `n` rows or entries is in, by default "1 more row" or "20 more rows". `busy` is the button's words while it loads, by default "Loading…". `failed` is said when a page fails, by default "The next page did not load.". It is a sentence, or a function given what `load` rejected with that returns one, so the server's reason can be said ("Older messages could not be loaded. The store is busy."). `retry` is the button's words after a failure, by default "Retry".
  - `signal` ends a load under way, drops a page that comes after it, puts the button at rest and removes its listener.

## Behaviour

- A press runs one load at a time, and a press while one runs does nothing. The button reads busy, with `aria-busy="true"`, only once the load has run 150ms, so a fast page never flashes it, and then for at least 400ms.
- Once a page is in, focus moves to its first item. In a row that is the row's first part that takes focus, such as its link (a disabled control, or one the page does not show, is passed over), else the row itself, which takes `tabindex="-1"` until it loses focus. For a page that starts a new group its heading. So the reader goes on reading from where the page starts. Focus moves only while it is still on the button or on the page. A reader who moved it elsewhere during the load keeps it there.
- The count is said politely through [announce](../feedback/announce.md). Only the rows and entries count: not a group's heading item, a day separator or the `.cp-since` line, nor a table's head or foot rows, nor the steps of a row's track or the items of a list in its `<details>`. A page item that holds a table, such as a day's `.cp-panel`, counts the table's body rows. A page with no rows says nothing.
- When `more` is false the foot goes. Focus on its button moves to the last row, so it never drops to the page.
- A failed page is said with `failed`, and the button reads `retry` and loads the same page again on a press. A page that loads after that gives it back its words.
- The module does nothing when it is imported.
