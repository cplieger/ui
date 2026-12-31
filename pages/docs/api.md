# The API behind the pages

This page covers what the pages need of your OpenAPI document, your generated client and your server's answers. It is for whoever builds the API. With a Go server, [wiregen](https://pkg.go.dev/github.com/cplieger/go/wiregen/v3) writes the document and the client.

## The document

- The document is JSON, with `paths` and a version in `info`.
- A page names a call by its `operationId`. A call without one cannot be used.
- A `GET` call reads, and only such a call can stand in `data`. Every other call changes something, and only such a call can be an act.
- A call takes its path and query parameters, the fields of its JSON body and the header `If-Match`. Other headers are the client's own. If a field of the body has the name of a parameter, it is `body.<name>` in a page.
- The answer is the `application/json` schema of the first response with a 2xx code.

### Names in the document

The labels, words and looks of your app are found by names from the document. So these two need a schema of their own under `components.schemas`, used with `$ref`:

- every object whose fields need a label, such as `Film` for `fields.Film.title`
- every fixed list of values, such as `FilmState` for `values.FilmState.missing`

A fixed list is a schema with `enum`, `x-extensible-enum` or `const`. When a server sends a value that a page does not know, the page shows that value as it is.

`required` decides whether a field can be missing. A field that is not required, or that can be `null`, needs a way out in places that always show something: see [Something shown](values.md#something-shown).

## The client

The generated client is one TypeScript file. The checker reads it as text, and the build takes its endpoints. For the call `films.hide_many` it holds:

```ts
export const WIRE_VERSION = "1.0";
const filmsHideManyCodes = ["film_in_use"] as const;
export const filmsHideManyEndpoint = { request, decode };
```

- `WIRE_VERSION` is the version in `info` of the document. If the two differ, make both again.
- `…Codes` lists every error code the call can answer. Each needs [a sentence](words.md#error-codes).
- `…Endpoint` builds the request and reads the answer, as `clientRequest` of [`@cplieger/reactive/fetch`](https://github.com/cplieger/reactive) takes them.
- A call's name becomes a function's name where each `.` and `_` goes and the next letter is a capital.

Your server answers with the header `Wire-Version`, which holds the same version. An error is a JSON object with the texts `code`, `message`, `remediation` and `request_id`, in [httpwire's form](https://github.com/cplieger/go/blob/dev/httpwire/docs/concepts/envelope.md). If it names fields under `fields`, the page shows each sentence at the field it is for.

## Lists

An answer with rows has these fields:

| Field | What it is |
| --- | --- |
| `items` | the rows. A list can name another field with `rows` |
| `total` | how many rows there are in all, for the line "50 of 412" |
| `next_cursor` | where the next rows begin, or nothing at the end. The page sends it back as the parameter `cursor` |
| `prev_cursor` | where the rows before these begin, or nothing at the start. For a table |
| `offset` | how many rows there are before these. For a table |
| `facets` | how many rows each choice of a filter has, by the term and the value |

For `facets`, an answer such as `{ "facets": { "state": { "missing": 4, "best": 268 } } }` puts the numbers beside the boxes of the term `state`.

A table shows one part at a time, with "51 to 100 of 412" under it, "Previous" and "Next". For that its answer needs all of `total`, `next_cursor`, `prev_cursor` and `offset`, and its call the parameter `cursor`. The place stands in the address as `cursor`, so Back leads to the part before and a reload to the same one. When its rows are gone, the page shows the part before, and when your server answers with `cursor_invalid`, the first one. Every other list grows with "Show more".

If your server sends the header `List-Version` and it changes between two parts of a list, the page reads the list again from the start. It does the same on the error code `cursor_invalid`.

## Offers

A row can say what can be done with it. It then has a field `offers`, a list with one object for each call:

```json
{
  "offers": [
    { "call": "films.move", "folders": ["a", "b"] },
    { "call": "films.delete", "blocked": "film_in_use" }
  ]
}
```

| Field | What it is |
| --- | --- |
| `call` | the `operationId`, from a fixed list of all calls a row can offer |
| `blocked` | why it cannot be done now, or nothing. It is one of a fixed list of error codes |
| others | what the act needs, such as choices for a [question](acts.md#fields-to-fill-in) |

- An act for a call in that fixed list is shown only in a row that offers it. An act for any other call is shown in every row.
- A blocked act stays in view and cannot be pressed. It shows the sentence of its code.
- Each code in the list for `blocked` has to be one that a call in the list for `call` can answer.
- A call that rows can offer and no act takes gives a note.

The same works for the answer under a [`head`](pieces.md#head).

## Changes that show by themselves

A page reads again after its own acts. For a change that comes from elsewhere, the server has to say so. Two things are needed:

- the document has the calls `lists.live` and `lists.now`, as [`@cplieger/httpwire/lists`](https://github.com/cplieger/go/tree/main/httpwire) speaks with them
- a `GET` call names under `x-changes` the lists it shows, such as `"x-changes": ["films"]`

Such a call is then read again as soon as one of its lists changes.

## Accounts

If the document has the `GET` call `auth.state`, the app has accounts. The page then asks a person to sign in before it shows anything, and again when the sign-in has ended. The other calls for accounts have to stand beside it, under the same path: with `/api/auth/state`, that path is `/api/auth`. [`@cplieger/access`](https://www.npmjs.com/package/@cplieger/access) calls them.

The addresses `/sign-in`, `/setup`, `/invite` and `/register` belong to the accounts, and no page can have them.

`x-access` on a call says who may make it. The checker refuses a page that uses a call with the class `key`, `host` or `none`, since nobody in a browser can make it. This does not hide anything from a person: see [Who may see what](acts.md#who-may-see-what).
