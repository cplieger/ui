# Pieces

This page covers the six pieces a page is made of, with all their fields. It is for whoever decides what a page shows. A piece draws itself, also while its data is on the way and when the reading fails.

Every piece has these fields:

| Field | What it is | Default |
| --- | --- | --- |
| `piece` | `list`, `facts`, `figures`, `filters`, `head` or `text` | required |
| `data` | the name of the read it shows | required |
| `title` | a heading above it, as [something shown](values.md) | none |
| `when` | a [condition](values.md#conditions) on the answer. Without it holding, the piece is hidden | always shown |

In the tables below, "shown" means [something shown](values.md): a field such as `"/title"`, or an object that says more. "One or several" means one of them, or a list.

`tools` and `into` belong to every piece too, and are [not drawn yet](pages.md#not-drawn-yet).

## list

Rows of the same kind, as rows or as a table.

```json
{
  "piece": "list",
  "data": "films",
  "key": "/id",
  "as": "table",
  "columns": [
    { "title": "/title", "line": ["/studio", { "field": "/year", "show": "plain" }] },
    "/state", { "value": "/size_bytes", "label": "films.size" }, "/added_at"
  ],
  "go": { "page": "film", "with": { "id": "/id" } },
  "empty": { "words": "films.empty" }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `key` | the field that tells rows apart, or several that do so together. It is never missing | required |
| `empty` | what stands there when there is no row, shown | required |
| `rows` | the field of the answer that holds the rows | `/items` |
| `as` | `"rows"` or `"table"` | `"rows"` |
| `row` | how a row looks. Needed for `rows` | none |
| `columns` | the columns. Needed for `table` | none |
| `by` | the field that puts rows into groups, or an object that says more | no groups |
| `go` | the page a row leads to, as [a way](pages.md#ways-to-other-pages) | none |
| `kinds` | what is different for rows of one kind | none |
| `mark` | which rows are new or old | none |
| `acts` | what can be done with a row, see [Acts](acts.md) | none |
| `choose` | `"many"`: a person can choose several rows | none |
| `many` | what can be done with the chosen rows, see [Several rows](acts.md#several-rows) | none |
| `edit` | fields that are changed in the rows, see [Fields changed in rows](acts.md#fields-changed-in-rows) | none |

A field inside a list is one of the row, not of the answer. A field of the answer is reached with `of` and the name of the read.

An answer that comes in parts gets a button for the next ones, and a table a way to the parts before and after: see [Lists](api.md#lists).

### Rows

```json
"row": {
  "lead": { "field": "/kind", "show": "icon" },
  "title": "/title",
  "line": "/studio",
  "facts": ["/size_bytes", "/runtime_ms"],
  "state": "/state",
  "end": "/added_at"
}
```

| Field | What it is | Takes |
| --- | --- | --- |
| `title` | names the row. It always needs something to show | shown, required |
| `lead` | what stands before the title | shown |
| `line` | a line under the title | one or several |
| `facts` | short facts about it | one or several |
| `state` | how it stands | one or several |
| `end` | what stands at the end of the row | one or several |

### Columns

A column is something shown, or an object:

| Field | What it is | Default |
| --- | --- | --- |
| `title` | what names the row. Exactly one column has it, in place of `value` | none |
| `value` | what the column shows | none |
| `line` | a second line under it, one or several | none |
| `label` | the key of the column's head, below `pages` in the words file | the field's own label |

The label of a field has the key `fields.<schema>.<field>`: see [Words](words.md#which-key-a-word-has).

Where the list has little room, it draws the same columns as rows. A list with both `columns` and `row` draws `row` there.

The head of a column sorts the list when two things hold. The search term `sort` stands in the page's address, and its fixed list in the API has a value named like the last part of the column's field. The API sorts the other way round for the same value with `-` before it: `title` and `-title`. Without a choice, the first value of that list counts as the order.

### Groups

`by` is a field, or an object with these fields:

```json
"by": {
  "field": "/folder",
  "facts": { "words": "folders.free" },
  "count": { "field": "/watched", "words": "folders.count" }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `field` | the field whose value names the group | required |
| `title` | another heading, shown, from the group's first row | the value, or its word |
| `facts`, `state` | what stands beside the heading, one or several, from the group's first row | none |
| `count` | how many rows have `true` in `field`. `words` is the key of a sentence with `{n}` for them and `{all}` for all rows | none |

Groups by a field with a fixed list stand in the order of that list.

### Kinds of rows

Where a list mixes several kinds, `kinds` names under `by` the field that tells them apart. Under each value of it stands what is different:

```json
"kinds": {
  "by": "/kind",
  "film": {
    "row": { "line": ["/studio", "/runtime_ms"] },
    "go": { "page": "film", "with": { "id": "/id" } }
  }
}
```

- `row` replaces only the parts it names.
- `acts` are added to those of the list.
- `go` stands in place of the list's.

### Marks

`mark` takes two [conditions](values.md#conditions). A row where `new` holds has its title in a heavier weight, and one where `old` holds is muted.

```json
"mark": {
  "new": { "field": "/fresh", "is": true },
  "old": { "field": "/hidden", "is": true }
}
```

## facts

Facts about one thing, each with its label.

```json
{ "piece": "facts", "data": "film", "items": ["/folder", { "each": "/tags", "most": 3, "label": "film.tags" }] }
```

`items` is a list of what is shown. A field has [its own label](words.md#which-key-a-word-has), and `label` gives another one. Something that is no field, such as a sentence, needs `label`. A fact with nothing to show is left out.

## figures

A few numbers in a row.

```json
{
  "piece": "figures",
  "data": "sums",
  "items": [
    { "value": "/count" },
    { "label": "films.missing", "value": "/missing", "sets": { "state": "missing" } },
    { "value": "/size_bytes" }
  ]
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `items` | the figures, as below | required |
| `above_zero` | with `true`, a figure is shown only while its value is above 0 | `false` |

| Field of a figure | What it is | Default |
| --- | --- | --- |
| `value` | the number, shown | required |
| `label` | the key of its label, below `pages` | the field's own label |
| `reading` | a note under it, shown | none |
| `sets` | search terms that a press sets, by their names. Each value is a text, also `"true"` | none |
| `go` | the page it leads to | none |

`sets` works on the terms in the address of the read that the piece shows. For a read with `same_as`, these are the terms of the other one.

## filters

The search terms of a read, for a person to set.

```json
{ "piece": "filters", "data": "films", "counts": "sums" }
```

| Field | What it is | Default |
| --- | --- | --- |
| `terms` | which terms stand here, in this order | all in the read's `address` |
| `counts` | the read whose answer says how many rows each choice has. It needs `same_as` with the read under `data` | the read under `data`, if its answer has `facets` |

The type of the parameter decides what a term looks like:

| Parameter | What stands there |
| --- | --- |
| a text | a line to type in |
| a list of values from a fixed list | boxes to tick |
| a list of free texts, such as names | boxes to tick, one for each text that [`facets`](api.md#lists) counts. Without them there is nothing to choose from |
| one value of a fixed list | one choice, or any |
| the same, with the name `sort` | the order, always at one choice |
| `true` or `false` | one box |

The label of a term has the key `fields.<call>.<term>`. The numbers come from [`facets`](api.md#lists) in the answer.

## head

The top of a page: its title, how the thing it shows stands, and what can be done with it. Over a list, it holds the buttons that are for no row, such as "Add a film".

```json
{
  "piece": "head",
  "data": "film",
  "back": { "page": "films" },
  "state": "/state",
  "line": ["/studio", "/runtime_ms"]
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `back` | the page above this one, as [a way](pages.md#ways-to-other-pages). Its label is that page's title, `pages.<page>.title` | none |
| `state` | how it stands, one or several | none |
| `line` | facts in one line under the title, one or several | none |
| `acts` | what can be done with it, see [Acts](acts.md) | none |

The heading is the `title` of the page itself.

## text

A longer text.

```json
{
  "piece": "text",
  "data": "film",
  "title": { "words": "film.note" },
  "text": { "field": "/note", "show": "markdown" },
  "empty": { "words": "film.no_note" }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `text` | the text, shown. With `"show": "markdown"` it is drawn from Markdown | required |
| `empty` | what stands there without a text, shown | nothing |
| `lines` | how many lines to show at first. It is [not drawn yet](pages.md#not-drawn-yet) | all |
