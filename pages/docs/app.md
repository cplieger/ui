# The app file

This page covers `web/app.json`, which holds what is true for all pages of an app. It has the name, the menu, the icon and colours, and how the values of the API's lists look. It is for whoever starts an app or adds a page to its menu.

```json
{
  "format": 1,
  "name": "Films",
  "logo": "logo.svg",
  "colours": "seeds.css",
  "menu": [
    { "page": "films", "icon": "film", "count": { "call": "films.sums", "field": "/missing" } },
    { "page": "folders", "icon": "folder", "words": "folders.short" },
    { "page": "queue", "icon": "inbox" },
    { "page": "keys", "icon": "key" }
  ],
  "looks": {
    "FilmState": {
      "missing": { "tone": "danger" },
      "present": { "tone": "neutral" },
      "best": { "tone": "success", "icon": "badge-check" }
    },
    "FilmKind": {
      "film": { "icon": "film" },
      "series": { "icon": "tv" }
    }
  },
  "errors": {
    "films_moved": { "again": true }
  }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `format` | the number of the format the pages are written in, which is `1` | required |
| `name` | the app's name, 1 to 45 characters with no space at either end | required |
| `menu` | the entries of the menu, in their order | required |
| `home` | [a program of its own at `/`](#a-home-that-is-a-program), in place of a page | none |
| `logo` | an SVG file in the web folder, shown as the icon of the browser tab and of the installed app | none |
| `colours` | a CSS file in the web folder with the app's colour seeds | the colours of `@cplieger/ui` |
| `looks` | the tone and the icon of each value of a fixed list of the API | none |
| `conditions` | [where a problem of the app is put right](#what-is-wrong-in-the-app), and which of them nobody may miss | none |
| `settings` | [your app's own settings](settings.md): their order, their headings, and what their types do not say | all of them, as the API has them |
| `first_start` | [what a new app asks for](settings.md#the-first-start) after the first account | the account alone |
| `errors` | what else an error code of the API means | none |

The name stands before the menu, behind the title of each page in the browser tab, and under the icon of the installed app.

## The menu

| Field | What it is | Default |
| --- | --- | --- |
| `page` | the name of a page | required |
| `icon` | one of ui's icons | required |
| `words` | the key of another label, below `pages` in the [words file](words.md) | `<page>.title` |
| `count` | a number beside the label | none |

- A page in the menu needs an address that opens without further parts. `/films` fits, and `/films/:id` does not.
- When neither a page nor a [home](#a-home-that-is-a-program) has the address `/`, the first page of the menu opens there.
- An icon is named like its file in [`icons/svg`](https://github.com/cplieger/ui/tree/HEAD/icons/svg), without the ending. For a name that does not exist, the checker lists all that do.
- Every person sees the whole menu. No entry can be hidden from some of them.
- The menu holds only pages of your own, and the one of [what waits for a person](#what-waits-for-a-person). What every app has stands [at the right end of the header](#the-right-end-of-the-header) by itself.

`count` takes the `call` to read and the `field` of its answer that holds the number. With `with`, it gives the call [values](values.md#where-a-value-comes-from), and only fixed ones, since the menu is on no page. The number is shown while it is above 0. It is read at the start, after each act, and when the server [says that it has changed](api.md#changes-that-show-by-themselves).

## The right end of the header

Every app has the same there, in this order, and nothing in `app.json` names it:

| What | Which app has it |
| --- | --- |
| a sign that says how the app is, such as "All good", "2 problems" or "Offline", with a panel of what is wrong | every app |
| a sun or a moon, which changes between light and dark | every app |
| a cog, which opens the settings at `/settings` | every app |
| the letters of the person who is signed in, with a menu: "Account and security" at `/account`, and "Sign out" | an app where people sign in |

The settings have a section for each address below `/settings`:

| Section | What it holds | Which app has it |
| --- | --- | --- |
| General | light, dark or as the system, kept in this browser. Below it is your app's own section `general` | every app |
| [your app's own](settings.md) | a form for each section of your API | an app with settings |
| People | the accounts, their permissions, the invites and everybody's API keys | an app with several people, for whoever manages people |
| Security | [by which address people open the app, what they need to sign in and how long they stay](settings.md#the-sign-in). Below it how they sign in with a login service, and the security log | the settings: an app whose API has them. What stands below them: the same as People |
| [Data](settings.md#data) | the backups, and who has changed which settings | an app whose API has them |
| About | the app's name and version, and the licences of what it is built with | every app |

- The checker reads from the API document what the app has. An app where people sign in has the calls of [access](https://github.com/cplieger/access) there. The version is the one that httpwire's `document.version` answers.
- A page of your own leads to one of them with `go`, such as `{ "page": "settings", "with": { "section": { "is": "people" } } }` or `{ "page": "account" }`. Its `item` names a field in the section.
- The addresses `/settings`, `/account` and all below them belong to these pages, and so do the names `settings` and `account`.
- Each of them is loaded when somebody opens it, so the first page of your app carries nothing of it.
- A password manager sends a person to `/account/password`, `/account/passkeys` or `/account/passkeys/new`. The account opens there with the focus on the right button.
- Somebody who is given or loses the right to manage people has the two sections, or has them no more, as soon as they open the settings or the menu with their name.
- The notifications are not there yet.

## What is wrong in the app

Your server says it in the call `status.get`: a source that does not answer, a disk that is nearly full. Its answer has a list `conditions`, in the form of [`health.Condition`](https://github.com/cplieger/go/blob/dev/health/docs/conditions.md):

```json
{
  "conditions": [
    { "code": "source_down", "id": "7", "level": "problem", "since": "2026-12-30T20:00:00Z", "facts": { "name": "Sonarr" } },
    { "code": "disk_low", "id": "", "level": "warning", "since": "2026-12-29T20:00:00Z", "facts": { "free_bytes": 2147483648 } }
  ]
}
```

The sentence of each stands in the [words file](words.md#problems-and-warnings), and `app.json` says the rest about a code:

```json
"conditions": {
  "source_down": { "go": { "page": "source", "with": { "id": "/id" } } },
  "disk_low": { "go": { "page": "settings", "with": { "section": { "is": "about" } } }, "urgent": true }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `go` | the way to where it is put right, with values from the condition itself | none |
| `urgent` | with `true` it stands above every page as well, and names the sign | `false` |

- Problems come before warnings, and the oldest first in each.
- The package has the sentences for conditions that shared libraries raise: `backup_late`, `backup_failed`, `backup_folder_gone`, `backup_old_stay`, `key_file_missing`, `key_file_foreign` and `data_reach_wide`. `key_file_unusable`, `store_unreadable` and `tls_files_failing` have [one for each reason](words.md#problems-and-warnings).
- The sign says "Looking…" until the server has answered this call for the first time, and "All good" only when the answer has no condition in it. When the server refuses the call, the sign says "Connected", and its panel offers "Retry". An app without this call always has "Connected".
- When no answer comes, the sign says "Reconnecting…", and "Offline" after ten seconds. What it said before stays in the panel with its time. This call alone decides it: when another one gets no answer, this one is sent to find out. An app without it asks for its version instead.
- An answer that comes from a proxy whose app is away counts as none.
- While the server is away it is asked every 30 seconds, as long as somebody can see the page. Once it is back, the page reads again what it shows.
- The call is read at the start, after each act, and when the server [says that it has changed](api.md#changes-that-show-by-themselves). Without that it is read every minute while somebody can see the page. None of these readings keeps a sign-in alive.
- When the API document has the codes as a fixed list, the checker names each that has no sentence, and each sentence that no code needs. Without it, a condition that has none shows its code.

## What waits for a person

An app whose server has the calls of [storewire's `needsapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/needs.md) has a page for it at `/needs`: a refused key, a review that somebody asks for. The checker knows it by the call `needs.list`.

- The panel of the sign says how many things wait and leads to the page. For an entry in the menu with that number, put `{ "page": "needs", "icon": "inbox" }` there. The number is read as often as the conditions, and keeps no sign-in alive either.
- The sentence of each code is `needs.<code>` in the words file, with the facts of the entry in braces. A condition of the app that waits too has its sentence under `conditions.<code>` already.
- The way to where it is put right stands in `app.json` under `conditions`, by the same code. Its values come from the entry. `urgent` is for conditions alone.
- Whoever has the right that `needs.mute` asks for can mute an entry until something new happens, for a day or for a week.
- A page of your own that reads `needs.list` takes the place of this one, if its address needs no value. The sign leads there, and its entry in the menu has the number, unless it has a `count` of its own.

## A home that is a program

An app whose first page is no list and no form, such as a terminal over the whole window, names a module for it. The described pages stand at their own addresses beside it.

```json
"home": {
  "module": "@cplieger/web-terminal-ui/page",
  "ahead": ["MonaspaceNeonNF-Regular.woff2"],
  "theme": "dark",
  "with": { "agents": true }
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `module` | a module of a `@cplieger/*` or `@escarcelle/*` package that the app installs | required |
| `ahead` | the names of fonts from its stylesheet that the browser fetches before it has read that stylesheet | none |
| `theme` | `light` or `dark`, for a program that is drawn in one of them only | the device's |
| `calls` | the areas of the API that the program calls, such as `terminals`: the first word of a call's name | none |
| `with` | the options of the program | none |

`"home": "@cplieger/web-terminal-ui/page"` is short for a home with a module alone.

The module exports `start(root, options, server)` and imports its stylesheet. `root` is an empty element in the page's body, and `options` are those under `with`, with the app's `name` beside them. `server` is there in an app with accounts, in one with live lists, and where the home names `calls`:

- `server.client` has the functions of the generated client for those areas, and nothing else of it is loaded.
- `server.lists` are the app's [live lists](api.md#changes-that-show-by-themselves), in an app that has them.
- `server.account` is there in an app with accounts. Call its `ended()` when the server says that the sign-in has ended, such as by the close code of a WebSocket. It resolves once the same person is there again. While its `isAway()` is true nobody may see the program, so it says nothing then and keeps nothing. What it keeps in `localStorage` for the person has a key that begins with `keptUnder`, and is deleted when the sign-in ends, wherever in the app that is. Its `sections` are what a person sets about their sign-in, for [`@cplieger/ui/settings`](https://github.com/cplieger/ui/blob/dev/docs/layout/settings.md) in the program.

In an app with accounts the stylesheet of the home has `@cplieger/ui/css/system` in it, since the sign-in is drawn with it. Somebody who is not signed in gets it at `/` before the program starts. A new app, or one that lacks something it cannot do without, asks for that [in its first start](settings.md#the-first-start) and then leads back to the program. An app without accounts does the same with what it lacks. When a sign-in may have ended, the program is covered at once, also for the keyboard. Its open dialog, its messages and its title are away too. The same person finds all of it as it was. For another person the page loads anew, and nothing that was typed goes out in their name.

- The home has a shell of its own, `home.html`, with its own script and stylesheet. So it gets neither the stylesheet nor the theme of the described pages, and they load nothing of it.
- It imports one stylesheet. That one takes what it needs of ui with `@import`, since a stylesheet that the pages import too would become a second file.
- Going from one to the other loads the page anew. The app's name before the menu leads to the home.
- The checker refuses a page with the address `/` beside a home. The build stops when the module is not installed, has no `start` or no stylesheet, and when the build has no font with a name under `ahead`, or two.

## The start of a page

A page never stays empty without a word, a home as well:

- When the stylesheet is there and the app is not after 300 ms, a bar and the word "Loading…" appear, and after 10 seconds a link to try again. They go as soon as the app is there, which is when it has put a text, a picture or a control into its element.
- When the script or the stylesheet does not come, or the script stops with an error before the page is there, a dialog says which and has a link to try again. It goes by itself when the app comes after all.
- With JavaScript switched off, a sentence says that the app needs it.

There is nothing to set for it. The words and the links stand in the page itself, so they need neither the script nor the stylesheet that is missing.

## Looks

A look belongs to a value of a fixed list, such as `missing` in the list `FilmState`. A list has its name from the API document, so its schema has to stand under `components.schemas` ([more on that](api.md#names-in-the-document)).

| Field | What it is | Default |
| --- | --- | --- |
| `tone` | `neutral`, `accent`, `success`, `warning` or `danger` | none |
| `icon` | one of ui's icons | none |

A value with a look is shown as its word in that tone, with the icon. A value without one is shown as its word alone. Where a page shows a field as an `icon`, every value of its list needs one.

The checker also takes looks for words of your own, under `looks.words` and by their whole key. This version checks them and does not draw them.

## Error codes

Each error code that a call of your pages can answer needs a sentence in the [words file](words.md#error-codes). `errors` in `app.json` says more about a code:

| Field | What it is | Default |
| --- | --- | --- |
| `again` | with `true`, somebody else was faster: the page is read again, and the message is a warning | `false` |
| `go` | the page that helps with it. It has to exist, and this version does not show it | none |

`stale_version` and `precondition_failed` always count as `again`. The checker refuses a code that no call of your pages answers.

## Colours

The file under `colours` holds seeds on `:root` and nothing else. ui works out every colour from them, in light and dark, and so does the build for the browser's own bars.

```css
:root {
  --cp-accent-h: 29;
  --cp-accent-c: 0.13;
}
```

The seeds are `--cp-accent-h`, `--cp-neutral-h` and `--cp-brand-h` for the hue in degrees, and the same three with `-c` for the chroma. [Colour](https://github.com/cplieger/ui/blob/HEAD/docs/design-colour.md#seeds) says what each paints, its default and its limits. Any other rule in the file, an `@import` or a seed out of its limits stops the build.

## Icons

A logo is enough for the browser tab and the manifest. For the sizes that phones and app launchers ask for, put PNG files into `web/icons/`. Each is optional, and each has the size that its name says:

| File | Where it is used |
| --- | --- |
| `any-32.png` | the browser tab |
| `any-180.png` | the home screen of an iPhone or iPad |
| `any-192.png`, `any-512.png` | the installed app |
| `maskable-192.png`, `maskable-512.png` | the installed app, where the system cuts icons into a shape |
| `monochrome-192.png`, `monochrome-512.png` | the installed app, where the system draws icons in one colour |

A PNG file in that folder with another name or another size stops the build. As soon as one of the six for the installed app is there, the manifest names these and leaves the logo out. With neither a logo nor an icon, the build says so in a note and goes on.

The build writes the web manifest from the name, the colours and the icons. The installed app opens in a window of its own.
