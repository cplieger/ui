# parts

`@cplieger/ui/parts`

The small parts of a page: its head, facts about one thing, numbers, a text, and the filters of a list. You give each what it shows, and it draws itself, also while that is still read and when it cannot be. You write no markup.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

```ts
import { facts, figures, head, text } from "@cplieger/ui/parts";

const top = head(document.getElementById("head"), { retry: read, signal: page.signal });
top.show({ of: film.id });                                        // on its way
top.show({ of: film.id, is: { title: film.title, line: [film.studio], acts: [grab] } });
```

## What each shows

| Function | `is` |
| --- | --- |
| `head(host, options)` | `{ title, state?, line?, back?, acts? }`: the page's `h1`, its state and facts in one line under it, the page above it as `{ text, href }`, and what can be done. The act marked `first` is a button and the others stand in a menu, each as [list](../data/list.md)'s `acts` describes |
| `facts(host, options)` | a list of `{ label, value }`. A fact that says nothing is left out |
| `figures(host, { name, … })` | a list of `{ label, value, unit?, tone?, note?, href?, press?, on? }`. A number is written in the language of the page. `tone` colours it, so say in `note` what it means. `href` leads to what it counts, and `press` shows it on this page, with `on` for whether it does now. A number nobody knows is left out, and a zero stays |
| `text(host, { markdown?, … })` | a text, with its lines and paragraphs, or with `markdown: true` drawn by [markdown](../content/markdown.md) |
| `filters(host, { name, onChange, … })` | the filters of a list, as below |

A state, a line, a note and a value are [things](../data/list.md#things): a text, a link, a moment, a state in its tone.

## Filters

```ts
import { filters } from "@cplieger/ui/parts";

const side = filters(document.getElementById("side"), {
  name: "Filters of the library",
  onChange: (name, value, isTyping) => address.set(name, value, { later: isTyping }),
  signal: page.signal,
});
side.show({ is: [
  { name: "q", label: "Search titles", kind: "search", value: "akira" },
  { name: "state", label: "State", kind: "choices", value: ["missing"], choices: [
    { value: "missing", text: "Missing", count: 9 },
    { value: "best", text: "On the best", count: 268 },
  ] },
  { name: "sort", label: "Order", kind: "order", value: "-added", choices: orders },
] });
```

| `kind` | What it is | `value` |
| --- | --- | --- |
| `search` | A line to type in | the text |
| `choices` | Boxes to tick, each with its `count` where you give one. None is all of them | the values that are ticked |
| `choice` | One of several, after "Any" | the value |
| `yes` | A box: only those, or all | `true` |
| `order` | A menu, always at one of its choices | the value |

- `onChange(name, value, isTyping)` is told what a person sets, with `undefined` for a filter that is off. Show the filters at once with what is set, before you read anything: a tick or a choice that is not shown goes back. `isTyping` is true for each letter of a search, so wait a moment before you ask your server.
- A value that is set and is no choice any more stays in view, so it can be taken away.
- The list itself shows the terms that no part of the page shows, as `terms` of [list](../data/list.md).

## While it is read

`show` takes the same four members for each part:

- `is` is what it shows. Without it, something is on its way: nothing for 200ms, then a skeleton for at least 400ms. What stood there stays while it is read again.
- `of` names the thing, such as its id. With another name, what stood there goes at once.
- `failed` is why the last reading failed, as a sentence. It stands above what was there, with "Try again" where you give `retry`, and is said to a screen reader.
- `asOf` is when it was true, once nobody can say that it still is. Facts and figures are muted then, and every part says "As of 14:05".

`words` replaces "Try again" and "As of", `menu` the name of the button for the other acts, and `any` and `clear` the words of the filters. `signal` ends the part, and a second part on the same host takes its place.
