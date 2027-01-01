# Words

This page covers `web/words/en.json`, the one file with every word an app shows. It is for whoever writes or changes these words.

The file is an object of objects, and a word's key is the way to it. This file holds the words `pages.keys.title` and `pages.keys.empty`:

```json
{
  "pages": {
    "keys": {
      "title": "Keys",
      "empty": "No keys."
    }
  }
}
```

A word that has others below it stands under the empty name. Here `acts.films.move` is "Move", and `acts.films.move.archive` is "Archive":

```json
"films.move": { "": "Move", "archive": "Archive" }
```

A key can be written in one step or in several: `"films.move"` above is the same as `"move"` inside `"films"`.

The checker names each word that is missing, each that nothing uses, and each that stands there twice. So the file always holds what the pages need and nothing else. The built app has one language, English.

## Which key a word has

| Word for | Key | Example |
| --- | --- | --- |
| a sentence or label that a page names | `pages.<what the page says>` | `pages.films.empty` |
| the title of a page in the menu and in `back` | `pages.<page>.title` | `pages.films.title` |
| a question before an act | `pages.<words>.title`, `.press` and, if you want one, `.text` | `pages.queue.move.press` |
| a field of an answer | `fields.<schema>.<field>` | `fields.Film.added_at` |
| a search term, or a field of a question | `fields.<call>.<name>` | `fields.films.list.q` |
| a value of a fixed list | `values.<list>.<value>` | `values.FilmState.missing` |
| an act | `acts.<name>`, with [the act's name](acts.md) | `acts.films.hide` |
| an error code | `errors.<code>` | `errors.film_in_use` |
| what a backup counts or does not hold | `backups.<name>`, with [your app's name for it](settings.md#data) | `backups.notes` |
| a section of the settings, and what stands in it | [its own keys](settings.md#their-words) | `pages.settings.mail` |
| a problem or a warning of the app | `conditions.<code>` | `conditions.disk_low` |
| something else that waits for a person | `needs.<code>` | `needs.review_asked` |

`<schema>` and `<list>` are names from `components.schemas` in the API document. A key for `words` or `label` in a page is written without `pages` before it.

A value of a fixed list can have another word in one place. If `fields.<schema>.<field>.<value>` or `fields.<call>.<name>.<value>` exists, it is used there. Values without one keep the word of the list.

## Names to fill in

A name in braces is filled by the page, under `with`:

```json
"hidden": "“{title}” is hidden."
```

Every name in a sentence has to be filled. The checker says which one is not.

### Numbers and plurals

A sentence with a number has a form for each case:

```json
"saved": "{n, plural, =0 {Nothing had changed.} one {# film saved.} other {# films saved.}}"
```

- `#` is the number, written for the reader, such as 1,234.
- `=0` is for exactly this number. It comes before the words.
- `one` and `other` are the forms of English. `zero`, `two`, `few` and `many` are taken too.
- `other` is needed.
- A form can hold names in braces again.

This is a part of ICU's MessageFormat. It has no other forms, such as `select`.

The number under `with` is a field or another value. What stands in its `else` has to be a number too, and the form follows it.

## Error codes

Each error code that a call of your pages can answer needs the sentence `errors.<code>`. The codes of a call come from the generated client.

```json
"errors": {
  "film_in_use": "Somebody is watching it right now.",
  "films_moved": "The films were moved since you looked. Look again."
}
```

Such a sentence has no names to fill in.

## Problems and warnings

Each [condition that your server names](app.md#what-is-wrong-in-the-app) has the sentence `conditions.<code>`. A name in braces is a fact of the condition, and `{id}` is its `id`, such as the name of a file:

```json
"conditions": {
  "source_down": "{name} does not answer.",
  "disk_low": "The disk is nearly full: {free_bytes} are left."
}
```

A fact is written by the end of its name: `_bytes` as a size, `_ms` as a length of time, `_ratio` as a percentage and `_at` as a moment. Every other number is written for the reader, and it can choose between forms. Where the server leaves a fact out, a dash stands in its place.

A condition with the fact `reason` can have a sentence for each, where each asks for another step. The first one stands for every reason that has none:

```json
"conditions": {
  "source_refused": {
    "": "{name} refuses this app.",
    "wrong_key": "{name} does not know the API key. Enter the right one.",
    "too_old": "{name} is too old for this app. Update it."
  }
}
```

The package has such sentences for some codes of its own. With your own first sentence for one of these codes, only your own reasons are used.

## Words that come with the package

The package has sentences for error codes that are the same in every API built with [httpwire](https://github.com/cplieger/go/tree/main/httpwire), such as `not_found`, `rate_limited`, `store_full` and `stale_version`. It also has the titles of the settings and the account, and the words of [settings that every app calls the same](settings.md#their-words). Leave these out of your file. If you want other words for one, put it there under the same key, and yours is used. For a code that has no sentence yet, the checker says so.

The words that the parts of ui say by themselves, such as "Show more", "Undo", "Cancel" and "Try again", come with the package too. The words file cannot change them.
