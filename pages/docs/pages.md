# Pages

This page covers a file in `web/pages/`: the page's name and address, what it reads and where its pieces stand. It is for whoever adds or changes a page. What stands inside a piece is in [Pieces](pieces.md).

```json
{
  "page": "films",
  "at": "/films",
  "title": { "words": "films.title" },
  "data": {
    "films": {
      "call": "films.list",
      "address": ["q", "state", "kind", "watched", "sort"],
      "with": { "limit": { "is": 50 } }
    },
    "sums": { "call": "films.sums", "same_as": "films" }
  },
  "pieces": {
    "filters": { "piece": "filters", "data": "films", "counts": "sums" }
  },
  "zones": {
    "zone": "stack",
    "of": ["figures", { "zone": "aside", "side": "filters", "main": "list" }]
  }
}
```

The example leaves out the pieces `figures` and `list`.

| Field | What it is | Default |
| --- | --- | --- |
| `page` | the page's name, which is the name of its file without `.json` | required |
| `at` | its address | none, and then the build stops |
| `title` | its title, as [something shown](values.md) | required |
| `data` | what it reads, by names you choose | nothing |
| `pieces` | what it shows, by names you choose | required |
| `zones` | where each piece stands | required |
| `stands` | the page it stands in, and how | none |
| `values` | values a person tries out on the page | none |
| `acts` | acts that happen on opening or on leaving | none |

A page's name has only letters, digits and `_`, and begins with no digit.

The title is the page's heading and its name in the browser tab. A page with the piece `head` has its heading there. The title always needs something to show, so a field that can be missing needs an `else`. A title from an answer names it with `of`:

```json
{ "field": "/title", "of": "film" }
```

`stands`, `values` and `acts` wait for a later version: see [Not drawn yet](#not-drawn-yet).

## The address

An address begins with `/`. A part that begins with `:` is an argument, which the page takes with `path`:

```json
{
  "page": "film",
  "at": "/films/:id",
  "data": {
    "film": { "call": "films.get", "with": { "id": { "path": "id" } } }
  }
}
```

| Part | What it matches |
| --- | --- |
| `films` | itself: letters, digits, `_`, `.`, `-` and `~` |
| `:id` | one part |
| `:id?` | one part or none, as the last part only |
| `:path*` | all that is left, as the last part only |

The checker refuses an address that the server could not give to one page alone:

- one that begins like a path of your API, such as `/api`, or with `assets`, `licenses`, `index.html`, `home.html`, `bundle.json` or `favicon.ico`
- `/` in an app with [a home that is a program](app.md#a-home-that-is-a-program)
- in an app with accounts, `/sign-in`, `/setup`, `/invite` and `/register`
- one that shares some addresses with that of another page, where neither is the narrower one. `/films/new` beside `/films/:id` is fine

## What a page reads

Each entry in `data` is one read. A piece names the read it shows.

| Field | What it is | Default |
| --- | --- | --- |
| `call` | the `operationId` of a `GET` call | required |
| `with` | what the call takes, by its names, each from [a source](values.md#where-a-value-comes-from) | nothing |
| `address` | the search terms that stand in the page's address, by the call's names | none |
| `same_as` | another read of the page, whose search terms this one takes too | none |
| `slow` | `{ "words": … }`, the key of a sentence for a read that takes long | none |
| `on` | `"press"`: it is read only once somebody presses | at once |

- The checker names each value the call needs and does not get, each it does not take, and each of the wrong kind.
- One fixed value for a parameter that takes a list is sent as a list of one.
- A read can take a field of another read's answer, with `{ "field": "/film_id", "of": "entry" }`. It then waits for that answer.
- A read that no piece shows and no other read uses gives a note.

A search term under `address` can be set by the [filters](pieces.md#filters), by a [figure](pieces.md#figures), by the head of a column, or by a [way from another page](#ways-to-other-pages). A person can then share the address, and Back takes the last choice away. Letters typed into a search field are no step for Back. A term that stands in the address and in no filter is shown above the list with a button to remove it, but for `sort`.

The page reads again after each act. It also reads again when the server [says that something has changed](api.md#changes-that-show-by-themselves). What stood there stays until the new answer has come.

## Ways to other pages

A row, a figure, a value or an act leads to another page with `go`:

```json
"go": { "page": "film", "with": { "id": "/id" } }
```

| Field | What it is | Default |
| --- | --- | --- |
| `page` | the name of the page | required |
| `with` | its arguments and search terms, each from [a source](values.md#where-a-value-comes-from) | nothing |
| `terms` | a field of the row with an object in it, such as a saved search. Each of its fields is a search term of the other page | none |

`with` takes the parts of the other page's address and every search term that stands in it. This one opens the films with a filter set:

```json
"go": { "page": "films", "with": { "kind": "/kind" } }
```

Where a value for a needed part is missing in the data, no link is drawn.

## Zones

`zones` is the name of one piece, or a zone with others in it. Every piece stands in exactly one place.

| Zone | How it draws what is in it | Fields |
| --- | --- | --- |
| `stack` | one below the other | `of`, a list |
| `grid` | side by side, in as many columns as fit | `of`, a list |
| `aside` | a narrow part beside a wide one | `side` and `main` |

```json
{ "zone": "aside", "side": "filters", "main": "list" }
```

In an `aside`, `side` stands at the start of the line, and with `"at": "end"` at its end. In a window under 60rem, filters that are the `side` stand behind a button "Filters".

Each entry of `of`, `side` and `main` can be a zone again.

## Not drawn yet

The checker knows everything in this section and names each of the following as a fault, with `this cannot be drawn yet`:

| What | Where |
| --- | --- |
| a page without `at` | the page |
| `values`, `acts` | the page |
| `"on": "press"` | a read |
| `tools`, `into` | every piece |
| `"as": "board"`, `"as": "tree"`, more than one look in `as`, rows beside `columns`, `parent`, `"choose": "one"` | the piece `list` |
| the zone `tabs` | `zones` |
| `meter`, `"show": "picture"` | something shown |
| `"show": "markdown"` | everywhere but in `text` of the piece `text` |
| `"show": "secret"`, and a field that the API marks as a secret | everywhere but in `facts` of [what comes after an act](acts.md#show-something-once) |
| a search term for a number or a time | the piece `filters` |
| a call that answers with a file | an act |
| a [home that is a program](app.md#a-home-that-is-a-program) in an app where people sign in | the app file |
| `settings`, `jobs`, `account`, `notifications` and `backup`, the ready pages of ui | the menu, and every way that a page names |

The three fields of a page in this list are written like this:

| Field | What it holds |
| --- | --- |
| `stands` | `in`, one or several pages, and `as`: `beside`, `window` or `row`, or `part` in a ready page of ui. `with` gives the page around it the parts of its address |
| `values` | each value by its name, with an optional `start`, which is [a source](values.md#where-a-value-comes-from) and `unsaved`, which is `true` or `false` |
| `acts` | [acts](acts.md) with `"on": "open"` or `"on": "leave"` |

For these the checker has a note, and the build goes on without them:

| What | What happens |
| --- | --- |
| `stands` | the page opens as a whole page |
| `slow` | its words are not shown |
| `lines` of the piece `text` | the whole text is shown |
| the look of a word, under `looks.words` in `app.json` | the word stands alone |
| `go` of an error, under `errors` in `app.json` | the sentence stands without a way to that page |
