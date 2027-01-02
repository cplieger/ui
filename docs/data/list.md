# list

`@cplieger/ui/list`

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

The one list. You give it items and say how each is shown, and it draws itself: as rows or as a table, in groups, with what can be done with a row, while it loads, when it is empty and when a reading fails. You write no markup for it. The [lists guide](../guide/lists.md) says when to use it.

This page is new and still changes. A later version adds a board.

```html
<div id="films"></div>
```

```ts
import { list } from "@cplieger/ui/list";

const films = list(document.getElementById("films"), {
  name: "Films",
  key: (film) => film.id,
  columns: [
    { head: "Title", kind: "title", value: (film) => film.title, line: (film) => film.studio },
    { head: "State", kind: "state", value: (film) => ({ state: "Missing", tone: "danger" }) },
    { head: "Added", value: (film) => ({ at: film.added }) },
  ],
  go: (film) => `/films/${film.id}`,
  acts: (film) => [
    { name: "grab", label: "Grab", first: true, run: () => server.grab(film.id) },
    { name: "remove", label: "Remove", danger: true, run: () => server.remove(film.id) },
  ],
  empty: "No film matches.",
  signal: page.signal,
});

films.show({}); // nothing has come yet
films.show({ items: await server.films() });
```

## API

- `list(host, options)` draws into `host` and returns `{ show(shown) }`. Nothing shows until `show` is called.
- `show(shown)` is the one way to change the list. `Shown` = `{ items?, set?, more?, total?, order?, terms?, failed? }`.
  - `items` are the items in their order, or `undefined` while none have ever come. A first reading that takes over 200ms shows a skeleton, for at least 400ms.
  - `set` names the rows asked for, such as the search terms. Another name is another list, which begins at its start and says how many rows it has. The same name is news for the list a person is reading.
  - `more` says that further rows can be read.
  - `page` = `{ at, first, before?, after? }` is for a list with `turn`, which shows one page of the set at a time. `at` is its name: another name brings another page, whose rows take the place of these at once. `first` is how many rows of the set are before it. `before` and `after` are what `turn` is given for the page on each side, where there is one.
  - `total` is how many rows the set has in all, by default as many as `items`. While further rows can be read, the list says "50 of 412" with it.
  - `order` = `{ by, down }` is the order the server gave the rows, by a column's `sort` name. Another order is shown at once, also to a person who reads the list.
  - `terms` are the search terms in force that nothing else on the page shows, each `{ name, text }`. They stand above the rows, so no term is hidden.
  - `failed` is why the last reading failed, as a sentence. What you leave out beside it, such as `items`, stays as it was, unless `set` names another list.
- `ListOptions` = `{ name, key, row?, columns?, by?, parent?, open?, go?, current?, acts?, many?, save?, each?, unfold?, order?, terms?, fresh?, old?, empty, more?, turn?, retry?, words?, signal? }`.
  - `name` is the list's name for a screen reader.
  - `key(item)` tells items apart. When two have the same key, the list says so and shows no row.
  - `row` = `{ lead?, title, line?, facts?, state?, end? }` draws rows. Each part is a function that gives a [thing](#things). The title holds words, since the row's buttons are named by them. Beside `columns`, `row` is what a narrow page shows.
  - `columns` draws a table. A column is `{ head, value, line?, kind?, sort?, field? }`, and `kind` is `"title"`, `"number"` or `"state"`. `sort` makes the head a button that sorts: a function gives the value to sort by, and the list sorts its rows itself, or a name is what the server sorts by, and `order` is told. Where the list is under 44rem wide, the same columns are drawn as rows: the title and its line, the other values in one line and the states, so no value is left out, and the orders stand in a menu above them. A sign that nobody can see in a title is written out, as in a [question](../overlays/ask.md). The title names the row for a screen reader. In a table the title and its line keep one line each, and the [tip](../overlays/tooltip.md) of one that is cut shows the whole of it.
  - `by` = `{ of, order?, head?, level? }` puts the items into groups. `of(item)` names the item's group, `order` lists the names in their order, and `head(name, items, now)` gives the words of its heading, where `now(item)` holds the values of its fields as they stand, saved or not. A group with no item is not shown. `level` is the level of these headings, 2, 3 or 4, one below the heading the list stands under. Left out, it is 3.
  - `parent(item)` is the key of the row an item stands under, which makes the list a tree. A row with others under it has a button that shows them and puts them away. An item whose parent is not among the items stands at the top. A tree has no `by`, `columns` or `unfold`.
  - `open` is a `Set` of the keys whose rows are shown. The list reads it and writes to it, so keep it to show the tree again as a person left it, or give it to two lists that should stand alike.
  - `go(item)` is the address of the item's own page. The title leads there.
  - `current(item)` marks the row whose detail stands beside the list, with `true`, or whose page is open, with `"page"`.
  - `acts(item)` is what can be done with it, each `{ name, label, run, first?, danger?, on?, closed? }`. The one marked `first` is a button in the row and the others stand in the row's menu. The menu runs the act it showed when it opened, as long as the row still offers one of that name. `on` is for one that stays on until it is pressed again, such as a pin, and says whether it is on now. A row says it in words too, as one of its states. `closed` is why it cannot be done now, and stands with it in the menu. While `run` has not settled, its button reads busy and a second press does nothing. When `run` resolves with `false`, nothing was done, such as after a question that was declined.
  - `many` is what can be done with several items at once. Each row then has a box, a table's head has one for all shown, and a bar with the count and the acts stands above the rows while something is chosen. An act is `{ name, label, run(items, every), danger?, closed?, sends?, every? }`.
    - `closed(item)` is why it cannot be done with an item. The bar says how many cannot and why, and `run` gets the others. An empty text says no more than that it cannot.
    - `sends(item)` is what would be sent for an item, as a text. When it changes, or when no act can be done with the item any more, it is no longer chosen, and the list says so. An item that is only out of view stays chosen.
    - `closed` that throws counts as a reason, so nothing is sent that the app could not judge.
    - `every: true` is for an act that can take the whole set by its terms. Once all shown are chosen and `total` is higher, the bar offers all of them, and `run` gets `every` as `true`.
    - What was sent is no longer chosen once `run` has succeeded. It stays chosen when `run` fails or resolves with `false`. Clear and Escape give up all of it.
  - `save(changes)` saves what a person changed in the rows, all in one call. A column with `field` = `{ name, value(item), choices?(item), closed?(item) }` is a box for yes or no, or a choice where `choices` gives `{ value, text }`. While something is changed, a bar with the count, Discard and Save stands under the rows. A change is `{ key, item, values }`, with the new values by the fields' names. `item` is the one of the first change, with its version, so your server can refuse to write over what somebody else has saved since. After a refusal it is the item of now.
    - A change stays through news, another order and another set, and the bar says how many are not in view. Before a person leaves for another page, they are asked whether the changes may go. It goes when the server has the same value, when its choice is no longer among the `choices`, or when `closed` gives a reason, which stands under the field.
    - `save` settles once `show` has brought what is saved. When nothing was saved, it returns the reasons, each `{ key?, field?, text }`: they stand in the bar with the row and the field they are for, and at the field itself, and no change is lost. Until `save` has settled, nothing is sent a second time.
    - `each: true` saves each change as soon as it is made, for what takes effect at once, such as a tool that is on or off. A yes or no is a switch then, and there is no bar. One that is refused goes back and says why under it, and so does one that nobody has answered. What is changed while a save is on its way goes with the next one.
  - `unfold` = `{ open(host, item, signal), has?(item) }` is what opens in a row, from a button at its start. `open` fills `host`, which already stands in the page. `signal` ends when the row closes or its item goes. A function it returns gets the item again whenever new items come. What is open stays as it is, with what was typed in it, while the row is out of view, moves, or the list changes between rows and a table.
  - `order({ by, down })` is told the order a person wants. It calls `show` with the rows in that order, and the head changes then.
  - `terms(left)` is told the names that are left when a person takes a term away. Without it the terms have no button.
  - `fresh(item)` sets the title in the heading weight, and `old(item)` sets the row in muted ink.
  - `empty` is what stands there when there is no item.
  - `more(signal)` reads further rows and returns what `show` would be given: all rows, those of before too, and whether there are more. Its button is shown while `shown.more` is true. When another set was asked for meanwhile, `signal` has aborted and the page is dropped. A page with `failed`, or a call that throws, turns the button into another try.
  - `turn(to)` goes to another page: `to` is what `page` has for that side. The page comes by `show` with the same `set` and another `page.at`, and the pager is busy until then. Return a promise that resolves to `false` once it is certain that no page comes, such as after another search. Take it for a table that people compare, and `more` for rows they read on. A list has one of the two.
  - `retry()` reads again after a failure. With none, no button is shown.
  - `words` replaces every word the list says by itself. `ListWords` names them, those of the boxes and their bar under `ticks`.
  - `signal` ends everything in the list. What is drawn stays.

## Things

A part of a row is a thing: a text, a number, or one of these. Several are an array, and what is `null`, `undefined`, `false` or an empty text is left out.

| Thing | Shows |
| --- | --- |
| `{ text, href }` | a text that leads to a page of the app, and is the text alone with an address that [`gate`](../content/link.md) refuses |
| `{ text, out }` | a text that leads outside. An address that the [link check](../content/link.md) refuses is shown as text |
| `{ at }` | a moment, such as "3 hours ago", kept current |
| `{ state, tone?, icon? }` | a short word in its tone, after the tone's glyph or the icon named |
| `{ icon, tone? }` | an icon |
| `{ code }` | an id, a path or a command |

## Behaviour

- News never moves a row under a person who reads. While the focus or the pointer is in the list, a row's menu is open, or the list's start is out of view, rows that come, go or move wait behind an offer such as "2 new rows", as in [held-list](held-list.md). What changes inside a row shows at once, and a row that an act of the person's own has taken away goes at once.
- A row keeps its element through every change, so the focus, a selection and a press that began before the change stay. A row that moves to another group glides there.
- A long list draws only the rows in view, as in [keyed-list](keyed-list.md).
- With `turn` a pager stands under the rows, such as "51 to 100 of 412" with "Previous" and "Next". The page that comes is read from its top: its first row has the focus, and its range is said.
- "Show more" adds the rows after the others and moves the focus to the first of them, as in [load-more](load-more.md).
- A function of yours that throws for one item leaves the others as they are. That row reads "This row cannot be shown.", and the error is reported to the page as an uncaught one.
- A failure, an empty list and how many rows another set has are said through [announce](../feedback/announce.md), as well as shown.
- The focus never falls to the page. When what has it goes, the row, the last row or the empty list's words take it.
- When the list becomes narrow or wide enough to change between rows and a table, the focus goes to the same item.
- The module does nothing when it is imported.

## Tests

- Unit: `src/data/list/model.node.test.ts` for the order of groups and rows, `src/data/list/list.test.ts` for the list in a browser, `src/core/draw/draw.test.ts` for what stays when it is drawn again.
