# Values

This page covers how a page shows a value, where a value comes from, and how a condition is written. All pieces and acts use the same three forms.

## Something shown

The short form is a field: a text that begins with `/`, with one name for each step down. `"/title"` is the field `title`, and `"/owner/name"` is `name` inside `owner`. In a list it is a field of the row, elsewhere one of the answer.

The long form is an object. It shows one thing: a value, a sentence or each item of a list.

| Field | What it is | Default |
| --- | --- | --- |
| `field`, `path`, `is`, `read`, `offer`, `answer` | the value, from [one of these places](#where-a-value-comes-from) | one of them, or `words` or `each` |
| `of` | the read of the page that the `field` is in | the row or the answer that is shown |
| `show` | how the value is written | by its type, as below |
| `words` | the key of a sentence, below `pages` in the [words file](words.md) | none |
| `with` | what fills the names in the sentence, each something shown | none |
| `by` | a field with a fixed list. Each value has a sentence of its own, under `words` | none |
| `each` | a field that holds a list, to show each of its items | none |
| `most` | how many items of `each` are shown. The others are counted, as in "+2" | all |
| `when` | a [condition](#conditions) for showing it | always shown |
| `else` | something else to show when it has nothing or `when` does not hold | nothing |
| `label` | the key of its label, below `pages`, where one is needed | the field's own label |
| `go` | the page it leads to, as [a way](pages.md#ways-to-other-pages) | none |
| `link` | a field with an address outside that it leads to | none |

A missing field, `null`, an empty text and an empty list all count as nothing.

Some places always need something to show: the title of a page, a piece, a row, a group or a column, and each name in a sentence. The checker asks for an `else` there when the field can be missing:

```json
{ "field": "/studio", "else": { "words": "film.no_studio" } }
```

### How a value is written

| `show` | What it writes | For |
| --- | --- | --- |
| `count` | a number, such as 1,234.5 | numbers |
| `bytes` | a size, such as 536.9 MB, with 1,000 bytes to the kilobyte | numbers |
| `duration` | milliseconds as a time span, such as 1 min, 27 sec | numbers |
| `percent` | a share from 0 to 1, such as 51% | numbers |
| `ago` | how long ago, such as 4m ago | dates and times |
| `day` | the date, such as Nov 19, 2026 | dates and times |
| `time` | the date and the time | dates and times |
| `plain` | the value as it is, such as a year | everything |
| `code` | an id, a path or a command, in the font for code | texts |
| `short` | the first 7 characters, in the font for code | texts |
| `icon` | the icon that `looks` in [`app.json`](app.md#looks) gives the value | fixed lists |
| `markdown` | Markdown, only in `text` of the piece `text` | texts |
| `secret` | hidden, only in [what is shown once](acts.md#show-something-once) | texts |
| `picture` | a picture, [not drawn yet](pages.md#not-drawn-yet) | texts |

Without `show`, the API document decides. The first line that fits counts:

| Field in the API document | Written as |
| --- | --- |
| `format: password` or `writeOnly` | `secret` |
| a fixed list | its word, with its look |
| `format: date` | `day` |
| `format: date-time` | `ago` |
| a number whose name ends with `_ms` | `duration` |
| a number whose name ends with `bytes` | `bytes` |
| any other number | `count` |
| everything else | `plain` |

A yes or no written this way reads `true` or `false`. Show a sentence with a condition instead:

```json
{
  "words": "queue.watched",
  "when": { "field": "/watched", "is": true }
}
```

### Sentences

A sentence has names in braces, and `with` fills them. The words file holds `"“{title}” is hidden."` for this one:

```json
{ "words": "films.hidden", "with": { "title": "/title" } }
```

With `by`, the value of a field chooses the sentence. Here `film.kind` holds one for `film` and one for `series`:

```json
{
  "words": "film.kind",
  "by": "/kind",
  "with": { "year": { "field": "/year", "show": "plain" } },
  "when": { "field": "/year", "has": true }
}
```

The condition does two things. It hides the sentence without a year, and it tells the checker that `/year` is there, so the name needs no `else`.

### Each item of a list

`each` alone shows a list of plain texts, with commas between them:

```json
{ "each": "/tags", "most": 3, "label": "film.tags" }
```

Where the items are objects, the other fields say what to show of each. Here `/name` and `/url` are fields of the item:

```json
{ "each": "/copies", "field": "/name", "link": "/url", "else": { "words": "film.none" } }
```

`when`, `else`, `most` and `label` belong to the whole list, all others to its items.

## Where a value comes from

What a call takes, what a link carries and what a condition compares come from a source. A text is a field, as above. An object names one of these places:

| Source | What it is | Where it can stand |
| --- | --- | --- |
| `{ "field": "/id" }` | a field of the row, or of the answer that is shown | in a piece |
| `{ "field": "/version", "of": "films" }` | a field of the answer of the read `films` | everywhere on the page |
| `{ "path": "id" }` | a part of the page's address | everywhere on the page |
| `{ "is": 50 }` | this text, number, `true` or `false` | everywhere |
| `{ "read": "/checksum" }` | a field of what the act [read again](acts.md#read-again-before-a-question) | in an act with `read` |
| `{ "offer": "/folders" }` | a field of the row's [offer](api.md#offers) for the act | in an act that a row offers |
| `{ "answer": "/folder" }` | a field of the act's answer | in `then` of an act |
| `{ "chosen": "list", "each": { … } }` | what each chosen row sends | in an act on [several rows](acts.md#several-rows) |
| `{ "changed": { … } }` | what each changed row sends | in [`edit`](acts.md#fields-changed-in-rows) |

The checker holds each source against what stands there. It names a field that does not exist, a text where a number is needed, and a value that is not in a fixed list.

## Conditions

A condition names a `field` and says what has to be true of it:

| Field | It holds when the value |
| --- | --- |
| `is` | is this one |
| `in` | is one of this list |
| `has` | is there, with `true`, or is missing, with `false` |
| `over` | is a number above this one |

```json
"when": { "field": "/state", "in": ["present", "best"] }
```

`field` is a field, or another source such as `{ "offer": "/queue" }`. With several of the four in one condition, all have to hold. The same goes for several conditions under `all`:

```json
"when": { "all": [{ "field": "/kind", "is": "film" }, { "field": "/runtime_ms", "over": 0 }] }
```

A condition cannot say "one or the other" about two fields. Use `in` for several values of one field, and `else` for something shown.
