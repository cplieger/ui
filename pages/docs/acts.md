# Acts

This page covers what a person can do on a page. That is a button or a menu entry with its question and its message, for one row or several, and fields changed in the rows of a table.

An act stands in `acts` of a [`head`](pieces.md#head), of a [`list`](pieces.md#list) or of a [kind of row](pieces.md#kinds-of-rows), or in `many` of a list. An act in `acts` of a list stands in every row. One that is for no row, such as "Add a film", stands in a `head` over the list, with the same `data`. An act does one of three things:

| Field | What it does |
| --- | --- |
| `call` | calls the API, by the `operationId` of a call that is no `GET` |
| `go` | opens another page, as [a way](pages.md#ways-to-other-pages) |
| `copy` | copies a field, such as `"/id"` |

These fields say more:

| Field | What it is | Default |
| --- | --- | --- |
| `as` | a second name, where the same call, page or `copy` stands twice | none |
| `when` | a [condition](values.md#conditions). Without it holding, the act is not shown | always shown |
| `first` | with `true` it is a button of its own, and the others stand in a menu. The only act of a row or a head is a button without it | `false` |

And these belong to a `call`:

| Field | What it is | Default |
| --- | --- | --- |
| `with` | what the call takes, by its names, each from [a source](values.md#where-a-value-comes-from) | nothing |
| `ask` | a [question](#questions) before it | none |
| `read` | a [call to read](#read-again-before-a-question) before the question | none |
| `then` | [what comes after](#after-an-act) | none |
| `undo` | the name of the act that [takes it back](#undo) | none |
| `one` | in `many`: the name of the act for a single row that it stands for | none |

The label of an act has the key `acts.<name>` in the words file. The name is the call, `go.<page>` or `copy`, with `.` and its `as` behind it. So the two acts below have the labels `acts.copy` and `acts.go.films.kind`:

```json
"acts": [
  { "copy": "/id" },
  { "go": { "page": "films", "with": { "kind": "/kind" } }, "as": "kind" }
]
```

## What happens on a press

1. The act reads what `read` names, and asks what `ask` says.
2. It sends the call.
3. The page reads again. The button is free once the page shows what was done.
4. The words of `then` are shown.

When the server refuses, the sentence for its error code is shown, and in a question with fields it stands there or at the field. When somebody else was faster, the page is read again as well: see [Error codes](app.md#error-codes). When no answer comes, the page is read again and says that it shows what the server has now.

## Questions

`ask` puts a question before the call:

```json
{
  "call": "films.delete",
  "with": { "id": "/id" },
  "ask": { "words": "queue.delete", "with": { "title": "/title" }, "danger": true }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `words` | the key, below `pages`, that holds the question's `title`, its `press` and, if you want one, its `text` | required |
| `with` | what fills the names in these three, each [something shown](values.md) | none |
| `facts` | what else to show, one or several, each with a label | none |
| `fields` | what to fill in, one or several | none |
| `danger` | with `true`, the button is drawn as a dangerous one | `false` |

`press` is the word on the button. For the question above, the words file holds:

```json
"delete": { "title": "Delete “{title}”?", "press": "Delete" }
```

### Fields to fill in

A field of a question is a value that the call takes. Its name is enough, or an object says where its choices come from:

```json
"fields": [{ "name": "folder", "from": { "offer": "/folders" } }, "note", "keep"]
```

The type in the API document decides what the field looks like:

| Type | Field |
| --- | --- |
| a text | a line to type in |
| a number | a number |
| `true` or `false` | a box, which starts empty |
| a fixed list | a choice |
| any of these with `from` | a choice |

- A field that the API requires has to be filled in. An empty one is not sent.
- Its label has the key `fields.<call>.<name>`, such as `fields.films.move.note`.
- A value that is a whole object or a list cannot be asked for.

`from` takes the choices from another call, or from the row's [offer](api.md#offers):

| Field | What it is | Default |
| --- | --- | --- |
| `call` | a call to read. Its choices are in `items` of the answer, and all parts of it are read | none |
| `value` | the field of an item that is sent. Needed with `call` | none |
| `label` | the field of an item that is shown | the one under `value` |
| `with` | what the call takes | nothing |
| `offer` | in place of the others: the field of the offer that holds the list of choices | none |

A field with choices from an offer always has to be filled in. If there is one choice, it is made already.

### Read again before a question

What stands on the page may be some minutes old. With `read`, the act reads the thing again first, and its question and its call take fields from that answer:

```json
{
  "call": "films.move",
  "as": "archive",
  "read": { "call": "films.get", "with": { "id": "/id" } },
  "with": { "id": "/id", "folder": { "is": "archive" }, "checksum": { "read": "/checksum" } },
  "ask": { "words": "queue.archive", "facts": { "read": "/checksum", "show": "short" } }
}
```

Every value that is read again and sent has to stand in `facts`, with no condition. The checker holds you to it, so that nobody agrees to something they did not see.

## After an act

| Field of `then` | What it is | Default |
| --- | --- | --- |
| `words` | the key of a message, below `pages` | none |
| `with` | what fills its names, each something shown | none |
| `facts` | what to show once, one or several, each with a label | none |
| `go` | the page to open | the page stays |

A field from the call's answer is named with `answer`:

```json
"then": { "words": "queue.moved", "with": { "folder": { "answer": "/folder" } } }
```

`go` opens the page only if the person has not left in the meantime.

### Undo

An act with `undo` asks nothing before. It says what it did, with "Undo" beside it for 10 seconds:

```json
"acts": [
  {
    "call": "films.hide",
    "with": { "id": "/id" },
    "when": { "field": "/hidden", "is": false },
    "undo": "films.show",
    "then": { "words": "films.hidden", "with": { "title": "/title" } }
  },
  { "call": "films.show", "with": { "id": "/id" }, "when": { "field": "/hidden", "is": true } }
]
```

The other act stands beside it, in the same list, and for an act in `many` in `many` too. An act with `undo` needs `words` in `then`. It has no `ask`, and no `facts` in `then`.

### Show something once

`facts` in `then` open in a dialog that stays until the person closes it. A field that the API marks with `format: password` is a secret. It stands in a box with a button to copy it, and a line says that it is shown only now.

```json
{
  "call": "keys.create",
  "first": true,
  "ask": { "words": "keys.create", "fields": "name" },
  "then": { "words": "keys.created", "facts": [{ "answer": "/name" }, { "answer": "/secret" }] }
}
```

`words` is then the title of the dialog. Without `words`, the title is the label of the act. A secret cannot stand in the words of a message.

## Several rows

With `"choose": "many"`, each row of a list has a box, and `many` says what can be done with the chosen ones:

```json
{
  "choose": "many",
  "acts": [{ "call": "films.hide", "with": { "id": "/id" }, "when": { "field": "/hidden", "is": false } }],
  "many": [
    {
      "call": "films.hide_many",
      "one": "films.hide",
      "with": { "films": { "chosen": "list", "each": { "id": "/id" } } },
      "then": { "words": "films.hidden_many", "with": { "n": { "answer": "/saved" } } }
    }
  ]
}
```

- `chosen` is the name of the piece whose rows are chosen. `each` says what every row sends, by the names the API gives one item. The call gets them as one list.
- `one` names the act for a single row, in `acts` of the same list or of a kind of its rows. A row where that act is not shown, or cannot be done now, is left out, and the page says how many are.
- A question before it names the chosen rows by their titles by itself.
- The act has no row of its own. Its question can name fields with `of` or `read`, and its message also with `answer`, and never a field of a row.

## Fields changed in rows

With `edit`, a person changes fields in the columns of a table and saves all changes with one call.

```json
{
  "columns": [{ "title": "/title" }, "/watched", "/quality", "/folder"],
  "edit": {
    "call": "films.save",
    "fields": [
      "/watched",
      {
        "field": "/quality",
        "closed": { "when": { "field": "/locked", "is": true }, "words": "folders.locked" }
      },
      { "field": "/folder", "from": { "call": "folders.list", "value": "/id", "label": "/name" } }
    ],
    "with": {
      "changes": { "changed": { "id": "/id" } },
      "If-Match": { "field": "/version", "of": "films" }
    },
    "then": { "words": "folders.saved", "with": { "n": { "answer": "/saved" } } }
  }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `call` | the call that saves | required |
| `fields` | the fields that can be changed, one or several | required |
| `with` | what the call takes. One value is `changed`, with what tells each row apart | nothing |
| `ask`, `then` | as for any act | none |

A field that can be changed is a yes or no, one with a fixed list, or one with choices `from` a call. A column has to show it. A free text cannot be changed here. The object form of a field has these fields:

| Field | What it is | Default |
| --- | --- | --- |
| `field` | the field of the row | required |
| `from` | a `call` with its choices, [as in a question](#fields-to-fill-in) | the field's own list |
| `closed` | `when` it cannot be changed, and the key of the `words` that say why | never |

Each changed row sends what stands in `changed` and the fields that were changed, by their names. For the example, the call gets `{ "changes": [{ "id": "7", "watched": true }] }`.

`If-Match` sends the version the person has seen, so your server can refuse to write over what somebody else has saved since. The checker asks for it when the API requires that header.

A bar under the table has the buttons "Discard" and "Save". The act still needs a word under `acts.<call>`, which names it in a message.

## Who may see what

A page has no field for the rights of a person. Your server decides what each may do, and the page follows it in three ways:

- **What a row offers.** When the rows of your API carry [`offers`](api.md#offers), an act is shown only in a row that offers it. An offer that is blocked stays in view and says why.
- **What a condition says.** With `when`, an act is shown only if a field of the row allows it.
- **What the server refuses.** An act that is shown and not allowed is refused by your server. The page shows the sentence for its error code.

An act with neither an offer nor a condition is shown to everybody.
