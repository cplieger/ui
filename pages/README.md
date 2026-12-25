# The pages

A whole page from a file that says what to show. The app writes which call, which fields and which words; it writes no page code.

```ts
import * as api from "./api.gen.js"; // written by the api library
import { screensFor } from "@cplieger/ui/pages/screens";
import { start } from "@cplieger/ui/pages";
import { words } from "./words.js";

const { list, form } = screensFor<api.Calls, typeof api.WORDS, typeof words>();
start({
  name: "Library",
  letter: "L",
  api,
  words,
  screens: {
    titles: list({ path: "/", icon: "library", heading: "titles.heading", call: "titles.list", id: "id", title: "name" }),
  },
});
```

A call, field, value or word that does not exist does not compile. So does a known word of a field, a refusal or a field fault without a sentence: `words satisfies Needed<typeof WORDS, typeof CODES, typeof FIELD_CODES>`.

## Begin

One package brings everything the page needs. In a folder of its own, `web/`:

```sh
npm init -y && npm install @cplieger/ui
mkdir -p src brand && cp node_modules/@cplieger/ui/pages/index.html .
```

| File | Holds |
| --- | --- |
| `index.html` | the copied file; its title is the app's name |
| `brand/mark.svg` | the app's mark, one shape in one colour, for every icon |
| `src/api.gen.ts` | the app's calls, written by the app itself: `h.Generate()` of `github.com/cplieger/go/api` |
| `src/words.ts`, `src/screens.ts` | what the app says and shows, as below |
| `src/main.ts` | `start({ ... })`, as below |
| `src/messages.ts` | one line, `import "@cplieger/ui/pages/worker";`, when the app sends messages |
| `src/app.css` | the two stylesheets and the app's colour |

```css
@import "@cplieger/ui/css/system";
@import "@cplieger/ui/pages/css";

:root {
  --cp-accent-h: 255;
  --cp-accent-c: 0.137;
}
```

The browser's own bars take the app's colour from a file made once, and again when the colour changes: `npx cp-shell-colours src/app.css theme-color.gen.json`.

A small program of the app builds all of it, `go run ./cmd/bundle`, with [webbundle](https://github.com/cplieger/go/tree/main/webbundle):

```go
var theme webbundle.ThemeColor // read from web/theme-color.gen.json
_, err := webbundle.Build(webbundle.Config{
	Src: "web", Out: "dist", APIPrefix: "/api",
	Entries: []webbundle.Entry{
		{Name: "app", Path: "src/main.ts", Kind: webbundle.Module},
		{Name: "app", Path: "src/app.css", Kind: webbundle.Style},
		{Name: "messages", Path: "src/messages.ts", Kind: webbundle.Classic, URL: "/messages-worker.js"},
	},
	Brand:      webbundle.Brand{Mark: "brand/mark.svg", Fill: "#3372bf"},
	ThemeColor: theme,
	Manifest:   webbundle.Manifest{Name: "Library", ShortName: "Library", Description: "Browse the library."},
})
```

The app hands `dist` to its server as `serve.Config.Files`, of `github.com/cplieger/go/api/serve`. It is read once, when the app starts.

## What can be done to an entry

`press` is one button or several. The first stands at the entry, the rest in a menu beside it; one that takes something away always stands in the menu. On an item page all of them stand under the title.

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
| `bars` | the largest first, each with its bar |
| `share` | the parts of a whole |

The rows of a chart are ordinary rows of an answer: no call needs a form of its own for it. A chart takes one to three values, because nobody tells more colours apart at a glance, says by its "i" what it shows, and can be read as a table. Its code is a file of its own that only such a page loads.

What every page does by itself:

- It says what it is loading, that there is nothing, that nothing matches, that it failed and why, that it is old, and which source is missing.
- It reads again what changed, keeps the rows still under the finger, and closes the connection while nobody looks.
- A press runs once. When the app does not answer, the entry says that it waits, and is read again.
- Back leads to the same entry, with the filters, the place in the window and the focus.
- A form sends what the person read, keeps both people's changes when two save, and asks before it loses unsaved ones.
- Text from elsewhere stays text. An address that was not checked does not compile.

A field of several short texts can suggest while one types: `suggest: { call: "tags.list", value: "name", own: true }` takes what the call lists, and with `own` new words too.

A form shows some of what its save takes. The rest it names under `keeps`, `keeps: { tags: true }`: that goes back as it was read, and a form that forgets to name it does not compile.

## The ready screens

Behind `/settings`, in every app that has the calls: the app's own settings, what is wrong now, people, keys, how people sign in, copies, background jobs, changes to settings, and the security log; and `/account` for one's own sign-in. An app writes only words for them: `set.<section>`, `set.<section>.<field>` with `.help` where it helps, `set.<section>.<list>.add`, `job.<kind>`, `problem.<code>` and `may.<permission>`. `Needed<typeof WORDS, typeof CODES, typeof FIELD_CODES, Calls>` asks for those of the settings.

A new app begins with its settings when it says which it needs first:

```ts
const { list, form, first } = screensFor<api.Calls, typeof api.WORDS, typeof words>();
start({ name: "Library", letter: "L", api, words, screens, first: first("connections", "folders", "languages") });
```

Whoever may save the first of them gets them one after another instead of the start page, then all of them once more to look over. That ends when the first one was saved once; each step can be left out, and everything stands in the settings as well. When there is a copy in which these settings were saved, the first step offers to begin with it.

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

Each person chooses once for the page and their browsers: up to three presets, the quietest first, or `Custom`, kind by kind. A preset for a level the app has no kinds of is not offered, so none of them means silence. What is about one's own sign-in always comes.

The browser asks for its permission only after a person has pressed the button for it on that page, never by itself.

`shortcuts` in the manifest lead to their page in an installed app that is open already, too: with `"launch_handler": { "client_mode": "focus-existing" }`, which webbundle writes, the browser only brings the window to the front, and the page goes there. Unsaved changes are asked about first.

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
