# The pages

A whole page from a file that says what to show. The app writes which call, which fields and which words; it writes no page code. A call, field, value or word that does not exist does not compile.

## Begin

One package brings everything the page needs. In a folder of its own, `web/`:

```sh
npm init -y && npm install @cplieger/ui && npm install --save-dev typescript
mkdir -p src brand && cp node_modules/@cplieger/ui/pages/index.html .
```

| File | Holds |
| --- | --- |
| `index.html` | the copied file; its title is the app's name |
| `brand/mark.svg` | the app's mark for every icon: one shape, drawn in `currentColor` |
| `tsconfig.json` | what the compiler checks, as below |
| `src/api.gen.ts` | the app's calls, written by the app itself: `h.Generate()` of `github.com/cplieger/go/api` |
| `src/words.ts`, `src/screens.ts`, `src/main.ts` | what the app says and shows, as below |
| `src/messages.ts` | one line, `import "@cplieger/ui/pages/worker";`, when the app sends messages |
| `src/app.css` | the two stylesheets and the app's colour |

```json
// tsconfig.json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "types": [],
    "strict": true,
    "noEmit": true
  },
  "include": ["src"]
}
```

```css
@import "@cplieger/ui/css/system";
@import "@cplieger/ui/pages/css";

:root {
  --cp-accent-h: 255;
  --cp-accent-c: 0.137;
}
```

The browser's own bars take the app's colour from a file made once, and again when the colour changes: `npx cp-shell-colours src/app.css theme-color.gen.json`.

### A list and a form

An app with the calls `titles.list`, `titles.get`, `titles.save` and `titles.search` shows them so:

```ts
// src/screens.ts
import { screensFor } from "@cplieger/ui/pages/screens";
import type { Calls, WORDS } from "./api.gen.js";
import type { words } from "./words.js";

const { list, form } = screensFor<Calls, typeof WORDS, typeof words>();

export const screens = {
  titles: list({
    path: "/",
    icon: "library",
    heading: "titles.heading",
    call: "titles.list",
    id: "id",
    title: "name",
    facts: ["titles.about"],
    when: "seen",
    search: "search",
    filters: [{ by: "state", values: "State", heading: "titles.state" }],
    sort: { by: "sort", values: "SortBy" },
    state: { field: "state", looks: { complete: "success", gaps: "warning", searching: "waiting" } },
    opens: { screen: "title", id: "id" },
    press: { word: "titles.find", icon: "search", call: "titles.search", with: { id: "id" }, not: { state: ["searching"] } },
  }),
  title: form({
    path: "/titles/:id",
    back: "titles",
    read: "titles.get",
    save: "titles.save",
    title: "name",
    fields: [
      { name: "name", word: "title.name" },
      { name: "year", word: "title.year" },
      { name: "note", word: "title.note", help: "title.note_help", long: true },
    ],
    keeps: { tags: true },
  }),
};
```

```ts
// src/words.ts
import type { Needed } from "@cplieger/ui/pages/screens";
import type { Calls, CODES, FIELD_CODES, WORDS } from "./api.gen.js";

export const words = {
  "titles.heading": "Library",
  "titles.about": "{kind}, {year}", // filled by the entry's fields
  "titles.state": "Subtitles",
  "titles.find": "Search now",
  "title.name": "Name",
  "title.year": "Year",
  "title.note": "Note",
  "title.note_help": "Only people with an account see it.",

  // The known words of a field: State.complete, for each value of State.
  "State.complete": "Complete",
  "State.gaps": "Gaps",
  "State.searching": "Searching",
  "SortBy.name": "By name",
  "SortBy.year": "By year",
  // What the app refuses, by its codes.
  "code.no_such_title": "This title is no longer there.",
} as const;
// On a line of its own: it names each sentence that is missing.
words satisfies Needed<typeof WORDS, typeof CODES, typeof FIELD_CODES, Calls>;
```

```ts
// src/main.ts
import { start } from "@cplieger/ui/pages";
import * as api from "./api.gen.js";
import { screens } from "./screens.js";
import { words } from "./words.js";

start({ name: "Library", letter: "L", api, words, screens });
```

The address chooses the screen; the app's name leads to the first one. With more than one list or overview, the bar shows those the person may see. A sentence may count, `{n, plural, one {# title} other {# titles}}`, and `{n, number}` writes a large number in groups.

### The calls behind it

| Call | Takes | Answers |
| --- | --- | --- |
| `titles.list` | `limit` and `next` (`api.Page` in Go), and what the screen names: `search`, `state`, `sort` | `items`, `next`, `total` (`api.List[Title]`) |
| `titles.get` | the `id` | the title |
| `titles.save` | the `id`, and a body with every field of the form and of `keeps`; `api.IfMatch` when two people may save at once | the title as it is now |
| `titles.search` | the `id` | nothing |

Two more belong to every page. `me.get` says who is there and what they may do; it comes with the sign-in of [access](https://github.com/cplieger/access). `changes.watch` tells the page what to read again; it comes with `Config.Changes` of `github.com/cplieger/go/api`, and a call names in `Shows` what makes its answer old.

### Check and build

In `web/`, `npx tsc` finds what does not fit. Run it before each build: the build itself packs the files and checks no types.

A small program of the app builds the page, `go run ./cmd/bundle`, with [webbundle](https://github.com/cplieger/go/tree/main/webbundle):

```go
var theme webbundle.ThemeColor // read from web/theme-color.gen.json
_, err := webbundle.Build(webbundle.Config{
	Src: "web", Out: "dist", APIPrefix: "/api",
	Entries: []webbundle.Entry{
		{Name: "app", Path: "src/main.ts", Kind: webbundle.Module},
		{Name: "app", Path: "src/app.css", Kind: webbundle.Style},
		// Only with src/messages.ts:
		{Name: "messages", Path: "src/messages.ts", Kind: webbundle.Classic, URL: "/messages-worker.js"},
	},
	Brand:      webbundle.Brand{Mark: "brand/mark.svg", Fill: "#3372bf"},
	ThemeColor: theme,
	Manifest:   webbundle.Manifest{Name: "Library", ShortName: "Library", Description: "Browse the library."},
})
```

The app hands `dist` to its server as `serve.Config.Files`, of `github.com/cplieger/go/api/serve`. It is read once, when the app starts, and every address of a screen, such as `/titles/7`, gets the page. The pages need no other entry: no script before the first paint, and no worker but the one for messages.

## What a list can say

| Option | Says |
| --- | --- |
| `path`, `icon`, `heading` | its address, and its sign and name in the bar |
| `call`, `id`, `title` | the call whose `items` it shows, the field that tells them apart, and the one that names them |
| `facts` | sentences under the title, filled by the entry's fields |
| `when` | a field with a time, said as "3 days ago" |
| `search`, `search_word` | the call's input that takes what is typed, and the words in the empty field |
| `filters` | for each, the call's input `by`, the name of its known words, `values`, and a heading. Several can be ticked, so the input is a list; in Go, `State []State` |
| `sort` | the input `by` and the name of its known words, `values` |
| `state` | a field of known words, and what each looks like |
| `opens` | the screen an entry opens, and the field that goes into its `:id` |
| `press`, `many`, `source` | what can be done to an entry, as below |

A state looks `neutral`, `success`, `warning` or `danger`: a sign beside its word, in a colour of its own. `waiting` turns, so it is for what the app is doing at this moment, never for what waits for a person.

The answer of the call can say more, and the page shows it: `total`, how many each filter would leave (`counts`), since when it is old (`as_of`), and which sources did not answer (`missing_sources`). They are fields of `api.List` in Go.

## What a form can say

| Option | Says |
| --- | --- |
| `path`, `back` | its address with `:id`, and the screen the way back leads to |
| `read`, `save` | the call that reads it, and the one that saves; both take the `:id` |
| `title`, `facts`, `state`, `press` | the head of the page, as in a list; `press` is one button here |
| `fields` | `name` and `word`, a `help` under it, `long` for a text of several lines, `suggest` for what is offered while one types |
| `keeps` | what the save takes and the form does not show |

How a field looks follows from its type: a text, a number, yes or no, one of the known words, several of them, or a list of short texts. Its limits come from the app: a fault stands at its field, in words. The bar with the button comes with the first change, and says when it is saved.

A name of a screen the app does not have, in `opens` or `back`, stops the page at its start, and the browser's log names it.

## What can be done to an entry

`press` is one button or several. In a list the first stands at the entry, the rest in a menu beside it; one whose `ask` says `danger: true` always stands in the menu. On an item page all of them stand beside the title. A form takes one.

```ts
press: [
  {
    word: "pulls.merge",
    call: "pulls.merge",
    with: { id: "id", version: "version" }, // each input of the call, and the field it comes from
    not: { state: ["merging", "merged"], mergable: [false] }, // when it is not offered
    ask: { title: "pulls.merge_ask", lead: "pulls.merge_lead" }, // asked first: names what exactly will be done
  },
],
many: [{ word: "pulls.hide", call: "pulls.hide", ids: "ids", of: "id", most: 100, and: { hidden: true } }],
source: { word: "pulls.source", field: "url" },
```

`many` puts a tick at every entry and a bar above the list. Its call takes the numbers in one list and answers `api.Many`: how many were done, and which were refused and why. The page says both, and what was refused stays ticked. `source` is the entry's page at the place it comes from, in a new tab.

Facts under a title are sentences filled by the entry's fields. Where the app says why with a code, `{ code: "why", values: "told" }` takes the sentence of that code, `Why.checks_failed`, and fills it with the values the app sent along. `{ each: "coverage", word: "titles.cover" }` says one sentence for each thing of a list: "English 12 of 12, French 3 of 12".

## One thing with its details, and an overview

Both are pages of parts, from `@cplieger/ui/pages/overview`. An item page stands on one call, an overview on several, and each call's parts are read again and fail by themselves.

```ts
import { pagesFor } from "@cplieger/ui/pages/overview";

const { item, overview, from } = pagesFor<api.Calls, typeof words>();
overview({
  path: "/overview",
  icon: "layout-dashboard",
  heading: "overview.heading",
  parts: [
    from("overview.get", {},
      { kind: "figures", heading: "overview.now", figures: [{ word: "overview.gaps", help: "overview.gaps_help", field: "gaps" }] },
      { kind: "columns", heading: "overview.days", about: "overview.days_help", unit: "overview.searches", none: "overview.none",
        of: "days", at: "day", every: "day", values: [{ field: "found", word: "overview.found" }] }),
  ],
});
```

| Part | Shows |
| --- | --- |
| `facts` | named values, each written as what it is: a time, a number, a known word, yes or no; with `as: "link"` an address elsewhere |
| `figures` | a few numbers, each with a sentence that says what it counts; one may lead to the list behind it |
| `rows` | a short list of the answer, with state, time, a way to each entry and a button; `all` leads to the whole list |
| `meters` | for each thing of a list how much is there: a name, a bar and "3 of 12" |
| `captions` | a video with its captions, which move on the picture at once and in the file only when saved |
| `pair` | two things side by side, where they differ in bold |
| `text` | a long text as it was written, such as the end of a log; with `as: "markdown"` its headings, lists, links and code, but no pictures |
| `columns` | so many in each day or hour; a day nobody counted is `null`, never 0 |
| `line` | how a number moved, with `steps` when it stays until it changes |
| `bars` | the largest first, each with its bar: `of: "decades", name: "decade", value: { field: "books", word: "overview.books" }` |
| `share` | the parts of a whole, named as in `bars` |

The rows of a chart are ordinary rows of an answer: no call needs a form of its own for it. A chart takes one to three values, because nobody tells more colours apart at a glance, says by its "i" what it shows, and can be read as a table. Its code is a file of its own that only such a page loads.

What every page does by itself:

- It says what it is loading, that there is nothing, that nothing matches, that it failed and why, that it is old, and which source is missing.
- It reads again what changed, keeps the rows still under the finger, and closes the connection while nobody looks.
- A press runs once. When the app does not answer, the entry says that it waits, and is read again.
- Back leads to the same entry of a list, with the filters, the place in the window and the focus.
- A form sends what the person read. When somebody else saved meanwhile, it can bring both together; where both changed the same field, the person's own value stays. It asks before it loses unsaved changes.
- Text from elsewhere stays text. An address that was not checked does not compile.

A field of several short texts can suggest while one types: `suggest: { call: "tags.list", value: "name", own: true }` takes what the call lists, and with `own` new words too.

A form shows some of what its save takes. The rest it names under `keeps`, `keeps: { tags: true }`: that goes back as it was read, and a form that forgets to name it does not compile.

## The ready screens

An app that has the calls gets their pages, with nothing to draw: `/account` for one's own sign-in, and the others behind `/settings`. Each kind of call comes with a package, whose README says how to add it:

| Page | Its calls come with |
| --- | --- |
| signing in, one's own account, people, keys, how people sign in, the security log | `door` of `github.com/cplieger/access` |
| the app's own settings, and changes to settings | `parts/settings` of `github.com/cplieger/go`, on `settings` of `github.com/cplieger/bolttable` |
| copies | `parts/copies` of `github.com/cplieger/go` |
| background jobs | `parts/jobs`, there |
| what is wrong now | `parts/problems`, there |
| messages | `parts/messages`, there |

The app writes only words for them: `set.<section>`, `set.<section>.<field>` with `.help` where it helps, `set.<section>.<list>.add`, `job.<kind>`, `problem.<code>` and `may.<permission>`. `Needed<typeof WORDS, typeof CODES, typeof FIELD_CODES, Calls>` asks for those of the settings. A section stands at `/settings/app/<section>`.

Two more helpers for them come from `screensFor`: `first` and `links`. A new app begins with its settings when it says which it needs first:

```ts
const { list, form, first, links } = screensFor<api.Calls, typeof api.WORDS, typeof words>();
start({ name: "Library", letter: "L", api, words, screens, first: first("connections", "folders", "languages") });
```

Whoever may save the first of them gets them one after another instead of the start page, then all of them once more to look over. That ends when the first one was saved once; each step can be left out, and everything stands in the settings as well. When there is a copy in which the first of them was saved, the first step offers to begin with it, to whoever may see and bring back copies.

A setting that asks for something one gets elsewhere, such as a key made on a site's page, can lead there. The word is the field's with `.get`, and every such word needs its address:

```ts
// words: "set.sites.key.get": "Make a key at the site"
start({ name: "Library", letter: "L", api, words, screens, links: links({ "set.sites.key.get": "https://example.org/account/keys" }) });
```

`start({ alive: () => player.playing })` says that somebody is there although they press nothing; what they press and type counts by itself, and so does a video that plays in a `captions` part.

The words in `index.html` stay where a page cannot start, and say which browsers can.

## Messages

An app that has the calls `messages.*` gets a bell in its bar, a note in the corner when something comes while somebody uses the page, and the page `/account/messages`: what came in the last 30 days, what one wants to hear, and whether this browser shows messages while the app is closed. What was seen in the page is not shown by the browser too.

The app writes two sentences for each kind of message, and nothing else:

```ts
"message.main_fails": "The main branch of {name} fails.", // filled with the message's values
"message.main_fails.name": "The main branch fails", // for the choice, and where no names may stand
```

The first may hold plain `{places}` only, no plural: the server fills it by itself for a message of the browser, while no page is open.

Such messages need one more file at the root of the app, `/messages-worker.js`. The build makes it of `src/messages.ts`. On an iPhone they work once the app is on the Home Screen, so the page needs a manifest with a name, a `start_url` and `"display": "standalone"`. They need https with a certificate the device trusts.

Each person chooses once for the page and their browsers: up to three presets, the quietest first, or `Custom`, kind by kind. A preset is offered only when it tells something, and more than the one before; kinds that are `Off` at first belong to none. What is about one's own sign-in always comes.

While messages wait that nobody has seen, the icon of the installed app has a dot, on an iPhone their number. It goes when they are seen in the app, or when the person signs out there.

The browser asks for its permission only after a person has pressed the button for it on that page, never by itself.

`shortcuts` in the manifest lead to their page in an installed app that is open already, too, in browsers that tell the page (`launchQueue`: Chrome and Edge): with `"launch_handler": { "client_mode": "focus-existing" }`, which webbundle writes, the browser only brings the window to the front, and the page goes there. Unsaved changes are asked about first.

## Signing in

The runner does it by itself, on the calls of [cplieger/access](https://github.com/cplieger/access): as a page before anything is shown, as a window over the page when the sign-in ended while something was typed or a press needs a fresh one. What was typed stays, hidden, for the same person alone; then the call is sent again.

An app that draws its own pages takes only this part:

```ts
import { signInPage } from "@cplieger/ui/pages/sign-in";

// when a call answers sign_in_needed or not_set_up
await signInPage({ name: "Library", letter: "L", api });
```

The page is loaded anew once somebody is in. It needs `system.css` and `pages.css`.

What such an app must still let people do, it does not build either: one's own account, people, keys, and the settings of the sign-in stand under one address of it.

```ts
import { accountPages } from "@cplieger/ui/pages/account";

accountPages({ name: "Terminal", letter: "T", api, at: "/account" });
```

The app serves `index.html` with this script at `/account` and everything under it, and puts a link there. The pages lead back to `/`, and look like the other apps' pages, not like this one.

`?lang=en-XA` shows the page in an artificial language with longer words, `?lang=ar-XB` from right to left, `?lang=en` in English again.

The page needs these rules from the server: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. It loads `system.css` of `@cplieger/ui`, then `pages.css`.
