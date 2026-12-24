# @cplieger/pages

A whole page from a file that says what to show. The app writes which call, which fields and which words; it writes no page code.

```ts
import * as api from "./api.gen.js"; // written by the api library
import { screensFor } from "@cplieger/pages/screens";
import { start } from "@cplieger/pages";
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

What every page does by itself:

- It says what it is loading, that there is nothing, that nothing matches, that it failed and why, that it is old, and which source is missing.
- It reads again what changed, keeps the rows still under the finger, and closes the connection while nobody looks.
- A press runs once. When the app does not answer, the entry says that it waits, and is read again.
- Back leads to the same entry, with the filters, the place in the window and the focus.
- A form sends what the person read, keeps both people's changes when two save, and asks before it loses unsaved ones.
- Text from elsewhere stays text. An address that was not checked does not compile.

A form shows some of what its save takes. The rest it names under `keeps`, `keeps: { tags: true }`: that goes back as it was read, and a form that forgets to name it does not compile.

## The ready screens

Behind `/settings`, in every app that has the calls: the app's own settings, what is wrong now, people, keys, how people sign in, copies, background jobs, changes to settings, and the security log; and `/account` for one's own sign-in. An app writes only words for them: `set.<section>`, `set.<section>.<field>` with `.help` where it helps, `set.<section>.<list>.add`, `job.<kind>`, `problem.<code>` and `may.<permission>`. `Needed<typeof WORDS, typeof CODES, typeof FIELD_CODES, Calls>` asks for those of the settings.

`start({ alive: () => player.playing })` says that somebody is there although they press nothing; what they press and type counts by itself.

`index.html` in this folder is the one file an app keeps itself. Its words stay where a page cannot start, and say which browsers can.

## Signing in

The runner does it by itself, on the calls of [cplieger/access](https://github.com/cplieger/access): as a page before anything is shown, as a window over the page when the sign-in ended while something was typed or a press needs a fresh one. What was typed stays, hidden, for the same person alone; then the call is sent again.

An app that draws its own pages takes only this part:

```ts
import { signInPage } from "@cplieger/pages/sign-in";

// when a call answers sign_in_needed or not_set_up
await signInPage({ name: "Library", letter: "L", api });
```

The page is loaded anew once somebody is in. It needs `system.css` and `pages.css`.

What such an app must still let people do, it does not build either: one's own account, people, keys, and the settings of the sign-in stand under one address of it.

```ts
import { accountPages } from "@cplieger/pages/account";

accountPages({ name: "Terminal", letter: "T", api, at: "/account" });
```

The app serves `index.html` with this script at `/account` and everything under it, and puts a link there. The pages lead back to `/`, and look like the other apps' pages, not like this one.

`?lang=en-XA` shows the page in an artificial language with longer words, `?lang=ar-XB` from right to left, `?lang=en` in English again.

The page needs these rules from the server: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. It loads `system.css` of `@cplieger/ui`, then `pages.css`.
