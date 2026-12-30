# App conventions

This page names the conventions every app built on `@cplieger/ui` shares, so a person finds the same screen at the same address in each app. The [layouts guide](guide/layouts.md#settings) and the [screens guide](guide/screens.md) cover how those screens look and behave.

An app whose paths or category ids differ from this page moves to them at its own next breaking release.

## Screen paths

The shared screens sit at these addresses:

| Screen | Address |
| --- | --- |
| Settings, one category per address | `/settings/<category>` |
| The person's account | `/account` |
| First run | `/setup` |
| What the app does and has done | `/activity` |
| One job | `/activity/:id` |
| The app's numbers over time | `/statistics` |

Each fixed segment of an address is kebab-case, such as `/settings/media-servers`. Where an app's router names its routes, a route's name is its first segment. So the activity screen is one route named `activity`, such as `/activity/:id?`, whose optional id opens one job in place of the list. Opening `/settings` opens the first category the app has, as [Settings](guide/layouts.md#the-page) describes. Each category link points at the category's address, never at a fragment such as `#connections`.

## Settings categories

The shared categories come in this order, and an app leaves out any it has no settings for. A category's id names it in the app's settings API, and is the words of its name in lowercase joined by `_`. Its segment in `/settings/<category>` is the id with each `_` written as `-`, the rule [httpwire](https://github.com/cplieger/go/blob/httpwire/v1.0.0-dev.25/httpwire/docs/app-api-layer.md#11-declare-every-route-as-one-row-of-its-contracts-table) gives a custom method's verb. So Media servers is `media_servers` in the API and `/settings/media-servers` on screen.

| Category | Id |
| --- | --- |
| General | `general` |
| Connections | `connections` |
| The app's own categories, such as Languages | the app's own, such as `languages` |
| Notifications | `notifications` |
| People | `people` |
| Security | `security` |
| Data | `data` |
| About | `about` |

Every app uses this order. A category keeps its id, and so its address, when its label changes.

- General begins with the app's time zone. What a person sees, such as the theme, stands here too.
- Notifications and Data are categories of the settings, never screens of the menu.
- People manages the app's accounts and what each may do.
- Security holds the app's access policy, such as whether the app requires sign-in.
- Data holds the app's backups and the files with its settings.

A person's own display name, passkeys and sessions are on `/account`, never in Settings. People and Security each link there.

## Theme storage

The theme choice is stored under one key that ui names, `cp-theme`, in `localStorage`, so each browser keeps one choice for each origin, and apps served from one origin share it. No app chooses the key or stores the theme anywhere else. [theme](core/theme.md) reads and writes it. An app that stored the theme under a key of its own copies that choice to `cp-theme` once, as [Upgrading](migrating.md#copying-a-choice-stored-under-the-old-key) shows.

## Shell colours

An app whose pages webbundle builds keeps its seeds in one file, such as `web/src/seeds.css`, and runs `cp-shell-colours` from its own `system:sync` script, so a seed change rewrites the colours the browser's bar takes ([The shell colours outside CSS](design-colour.md#the-shell-colours-outside-css)):

```json
"scripts": { "system:sync": "cp-shell-colours web/src/seeds.css web/theme-color.gen.json" }
```

The app commits `web/theme-color.gen.json` and decodes it into webbundle's `ThemeColor` in its bundle program. Its CI runs `cp-shell-colours --check web/src/seeds.css web/theme-color.gen.json` beside its other staleness checks, so a seed changed without the sync fails the build.

## Words

An app changes the words of ui's controls only through the inputs ui documents for them. No app rewrites, in its own markup or script, the words ui writes into a control.

| Words | Where an app sets them |
| --- | --- |
| Most elements' words | Their `words` option, the element's word table, such as [jobs](feedback/jobs.md#api), [load-more](data/load-more.md), [settings](layout/settings.md) and [secret](forms/secret.md) |
| The account screens' words | `words`, merged with ui's through `wordsOf`, as [account](screens/account.md#words) describes |
| The buttons of [ask](overlays/ask.md) | `confirmLabel` and `cancelLabel` |
| The busy and done words of [confirm](buttons/confirm.md) | `busy` and `done` |
| The busy words of [connection-test](forms/connection-test.md) | `busyMessage` |
| What [copy](forms/copy.md) says | `copied` and `selected` |
| The resting label of load-more | The button's markup, then a loaded page's `label` |
| A job's Cancel button | The row's markup |

A few words are fixed. A [dialog](overlays/dialog.md) marked `data-keep-typed` says why it stays open, and a secret [shown once](forms/secret.md#shown-once) says it waits to be copied. The [toast](feedback/toast.md) region is named "Notifications", and each toast has a Dismiss button. In [markdown](content/markdown.md), a table's scroll region is named "Table", a task box is named "Task item", and a cut-off text ends with a line saying where it stops.

## Jobs

An app has one screen for its jobs at `/activity`, with one job at `/activity/:id`. The screen draws its rows with the jobs element, [`@cplieger/ui/jobs`](feedback/jobs.md), from the job rows the app's server sends. Each row carries its job's id and links to `/activity/<id>`.
