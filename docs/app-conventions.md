# App conventions

This page names the conventions every app built on `@cplieger/ui` shares, so a person finds the same screen at the same address in each app. [Settings](design-settings.md) and [Account and sign-in](design-account.md) cover how those screens look and behave.

## Screen paths

The shared screens sit at these addresses:

| Screen | Address |
| --- | --- |
| Settings, one category per address | `/settings/<category>` |
| The person's account | `/account` |
| First run | `/setup` |
| The jobs list | `/jobs` |
| One job | `/jobs/:id` |

Each fixed segment of an address is kebab-case, such as `/settings/media-servers`. Where an app's router names its routes, a route's name is its first segment, so `/jobs` and `/jobs/:id` are both the `jobs` route. Opening `/settings` opens the first category, as [Settings](design-settings.md#the-page) describes.

## Settings categories

The shared categories come in this order, and an app leaves out any it has no settings for. The id is the category's segment in `/settings/<category>`, and the same word names the category in the app's settings API.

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

This order is ui's proposal, and a later release may change it. Until then, every app uses it as written.

## Theme storage

The theme choice is stored under one key that ui names, `cp-theme`, in `localStorage`, so each browser keeps its own choice for each site, and apps served from one site share it. No app chooses the key or stores the theme anywhere else. [theme](core/theme.md) reads and writes it.

## Words

ui's word tables are the only way to change the words of ui's controls. Each element that writes words takes a `words` option, such as [jobs](feedback/jobs.md#api) and [load-more](data/load-more.md), and the account screens take theirs through `wordsOf`, as [account](screens/account.md#words) describes. No app rewrites, in its own markup or script, the words ui writes into a control.

## Jobs

An app has one jobs screen at `/jobs`, with one job at `/jobs/:id`. The screen draws its rows with the jobs element, [`@cplieger/ui/jobs`](feedback/jobs.md), from the job rows the app's server sends.
