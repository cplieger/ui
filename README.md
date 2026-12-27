# ui

[![npm](https://img.shields.io/npm/v/@cplieger/ui)](https://www.npmjs.com/package/@cplieger/ui) [![JSR](https://jsr.io/badges/@cplieger/ui)](https://jsr.io/@cplieger/ui) [![Mutation (TS)](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cplieger/ui/badges/mutation-ts.json)](https://github.com/cplieger/ui/issues?q=label%3Astryker-tracker)

This README may describe changes that are not released yet. For the newest stable release, follow the [README on the `main` branch](https://github.com/cplieger/ui/blob/main/README.md).

`@cplieger/ui` is a design language and the components built on it, for browser apps that draw their interface with plain HTML and DOM code.

![A library screen in the design language: a coloured header with destinations and a status saying a full check is working, a rail of filters with counts, a table of entries with posters, chips and row actions, and a status line](docs/images/system-library-dark.png)

The stylesheet styles the browser's own elements and a set of `.cp-*` classes, in light and dark, from a few colour seeds each app sets. Each script adds only what the browser lacks, such as a menu's keys or a toast's queue. It has two runtime dependencies, both optional peers that an app installs beside ui only when it imports a subpath that needs them. `@cplieger/httpwire` 1.0.0-dev.23 or later reads the server's RFC 3339 instants for `./account`, `./chart`, `./frame` and `./outcome`. [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later runs the button cycle and keeps a keyed list's focus for [account](docs/screens/account.md), [batch-report](docs/feedback/batch-report.md), [confirm](docs/buttons/confirm.md), [copy](docs/forms/copy.md), [file](docs/forms/file.md), [header-status](docs/navigation/header-status.md), [keyed-list](docs/data/keyed-list.md), [load-more](docs/data/load-more.md), [loading-region](docs/feedback/loading-region.md), [markdown](docs/content/markdown.md), [outcome](docs/feedback/outcome.md), [proposal](docs/feedback/proposal.md), [thread](docs/data/thread.md) and [turn](docs/buttons/turn.md). It ships as ESM-only TypeScript source, so it needs a bundler that compiles TypeScript 6 or later. The browsers it needs are on [the browser floor](docs/design.md#browser-floor).

## Why use it

- Dialogs, popovers and disclosures are the browser's own `<dialog>`, `popover` and `<details>`, so focus, Escape, a press outside a popover and the top layer work with no script.
- Every control is one height and sizes itself for a mouse or a finger from the device's primary pointer, or from the tier the app states, so a row of fields and buttons lines up on a desktop and under a thumb.
- The stylesheet computes every colour step, both themes and the harmony colours from an accent hue and a neutral hue, and a test holds each pair of text and fill to its contrast.
- Each component starts from a call you make and touches nothing as it loads, so a bundler drops what you do not import. One that stays on the page takes an `AbortSignal` for its lifetime.

Consider [Pico CSS](https://picocss.com) for classless styles on content pages, or [Shoelace](https://shoelace.style) for web components.

## Install

```sh
npm i @cplieger/ui
# or
npx jsr add @cplieger/ui
```

## Usage

Import the stylesheet, put `class="cp"` on `<html>` and set the seeds:

```typescript
import "@cplieger/ui/css/system";
```

```css
:root {
  --cp-accent-h: 255;
  --cp-accent-c: 0.137;
}
```

Build with its classes and the browser's elements, then add the scripts the page needs once at startup:

```html
<button class="cp-button" type="button" popovertarget="sort">Sort</button>
<div class="cp-popover cp-menu" popover id="sort" role="menu">
  <button class="cp-list-row" role="menuitemradio" aria-checked="true" type="button">Name</button>
  <button class="cp-list-row" role="menuitemradio" aria-checked="false" type="button">Added</button>
</div>
```

```typescript
import { enhanceMenu } from "@cplieger/ui/menu";
import { installPress } from "@cplieger/ui/press";
import { toast } from "@cplieger/ui/toast";

const page = new AbortController();
installPress({ signal: page.signal });
enhanceMenu(sortMenu, { signal: page.signal, onSelect: (item) => sortBy(item.textContent) });

toast({ kind: "success", title: "Source added" });
```

## Subpaths

| Import from | What it holds |
| --- | --- |
| `@cplieger/ui/css/system` | the design language's stylesheet, on npm only |
| `@cplieger/ui/eslint` | an ESLint plugin that reports where an app's source writes a class, glyph, inline style, sheet or element of its own: see [eslint](docs/eslint/eslint.md) |
| `@cplieger/ui/fonts/*` | its two fonts, on npm only |
| `@cplieger/ui/frame` | the types of the chart data frames a Go service sends with `github.com/cplieger/go/chartdata/v2`, `applyEvent`, which applies its events to a drawn frame, and `readCount`, `readRead` and `describeRead`, which check and word a read beside a figure |
| `@cplieger/ui/icons` | Lucide's lines in the package's own stroke, a few drawings of its own, and the factory that paints them |
| `@cplieger/ui/testing` | checks for an app's tests that its screens and stylesheet use the design language only, and browser helpers for a live screen in several tabs: see [testing](docs/testing/testing.md) |
| `@cplieger/ui/templates/*` | whole screens in plain HTML on the stylesheet, each region named, on npm only: see [Page templates](templates/README.md) |
| `@cplieger/ui/<module>` | one component's script |

## API

Each module is one subpath, grouped here by what it is for:

- Overlays: [dialog](docs/overlays/dialog.md), [ask](docs/overlays/ask.md), [anchor](docs/overlays/anchor.md), [menu](docs/overlays/menu.md), [palette](docs/overlays/palette.md), [panel](docs/overlays/panel.md), [popconfirm](docs/overlays/popconfirm.md), [select-panel](docs/overlays/select-panel.md), [shortcuts](docs/overlays/shortcuts.md) and [tooltip](docs/overlays/tooltip.md).
- Feedback: [toast](docs/feedback/toast.md), [announce](docs/feedback/announce.md), [skeleton](docs/feedback/skeleton.md), [loader](docs/feedback/loader.md), [loading-region](docs/feedback/loading-region.md), [proposal](docs/feedback/proposal.md), [batch-report](docs/feedback/batch-report.md), [jobs](docs/feedback/jobs.md), [outcome](docs/feedback/outcome.md), [chip](docs/feedback/chip.md), [attention](docs/feedback/attention.md), the count outside the page, [notifications](docs/feedback/notifications.md), the ask for the browser's permission, and [notifications-next-click](docs/feedback/notifications-next-click.md), the deferred ask of the two exempt apps.
- Buttons: [confirm](docs/buttons/confirm.md), [overflow](docs/buttons/overflow.md), [toggle](docs/buttons/toggle.md) and [turn](docs/buttons/turn.md).
- Forms: [form](docs/forms/form.md), [checkbox](docs/forms/checkbox.md), [choice](docs/forms/choice.md), [stepper](docs/forms/stepper.md), [secret](docs/forms/secret.md), [copy](docs/forms/copy.md), [tokens](docs/forms/tokens.md), [combobox](docs/forms/combobox.md), [search](docs/forms/search.md), [textarea](docs/forms/textarea.md), [range](docs/forms/range.md), [date-range](docs/forms/date-range.md), [file](docs/forms/file.md), [rules](docs/forms/rules.md), [pairs](docs/forms/pairs.md) and [connection-test](docs/forms/connection-test.md).
- Content: [markdown](docs/content/markdown.md), [highlight](docs/content/highlight.md) and [`link`](docs/content/link.md), the verdict on an untrusted link.
- Words and numbers: [format](docs/core/format.md).
- Navigation and layout: [wordmark](docs/navigation/wordmark.md), [tabs](docs/navigation/tabs.md), [header-status](docs/navigation/header-status.md), [list-detail](docs/layout/list-detail.md), [splitter](docs/layout/splitter.md) and [settings](docs/layout/settings.md), and three the stylesheet draws with no script: the [disclosure](docs/navigation/disclosure.md), a `<details>` that glides open and shut, the [app frame](docs/layout/app-frame.md), a screen's regions and its safe areas, and the [heading row](docs/layout/heading-row.md), a page's head and an item's hero.
- Data: [list-row](docs/data/list-row.md), [table](docs/data/table.md), [active-filters](docs/data/active-filters.md), [state-history](docs/data/state-history.md), [share-bar](docs/data/share-bar.md), [sparkline](docs/data/sparkline.md), [chart](docs/data/chart.md), [frame](docs/data/frame.md), [meter](docs/data/meter.md), [ranked-bars](docs/data/ranked-bars.md), [relative-time](docs/data/relative-time.md), [reorder](docs/data/reorder.md), [held-list](docs/data/held-list.md), [keyed-list](docs/data/keyed-list.md), [load-more](docs/data/load-more.md) and [thread](docs/data/thread.md).
- Media: [qr](docs/media/qr.md) and [video](docs/media/video.md).
- Screens: [account](docs/screens/account.md).
- Behaviour every page shares: [press](docs/core/press.md), [radio-focus](docs/core/radio-focus.md), [roving-focus](docs/core/roving-focus.md), [roll](docs/core/roll.md), [pill](docs/core/pill.md), [sparkle](docs/core/sparkle.md), [theme](docs/core/theme.md) and [view-transition](docs/core/view-transition.md).
- Service worker: [worker](docs/core/worker.md), the click on a toast's browser notification.
- Tests: [testing](docs/testing/testing.md), the checks that an app draws with the design language only and the tabs of a live screen, and [eslint](docs/eslint/eslint.md), the same check over its sources.
- [icons](docs/foundations/icons.md): `createIcons`, `iconNames` and `ownIconNames`, and the glyphs the stylesheet paints [with no script](docs/foundations/icons.md#with-no-script).

The full reference, generated from the doc comments, is on [JSR](https://jsr.io/@cplieger/ui/doc). For signals, keyed DOM rendering, requests and server actions, use [`@cplieger/reactive`](https://github.com/cplieger/reactive). An app on it passes its owner's `signal` to each component here.

## Documentation

Every page below ships in the package, without its images, under `docs/` on npm and JSR, so the copy in `node_modules/@cplieger/ui/docs/` describes the version an app installed.

- The [principles](docs/principles.md) are the decisions every part follows.
- [Accessibility](docs/accessibility.md) is the bar every part is built and reviewed against: each WCAG 2.2, WCAG 3 draft and ARIA ruling, how ui meets it and how it is tested.
- The [design language](docs/design.md) covers type, layout, touch, shape and motion, and [colour](docs/design-colour.md) the seeds, steps, tones, harmony colours and series colours.
- The [inventory](docs/guide/inventory.md) lists every element and class by group, with each group's pages and guide.
- The guides say which element does which job: [layouts and settings](docs/guide/layouts.md), [lists and tables](docs/guide/lists.md), [charts](docs/guide/charts.md), [text](docs/guide/text.md), the [account screens](docs/guide/screens.md), [buttons](docs/guide/buttons.md), [forms](docs/guide/forms.md), [navigation](docs/guide/navigation.md), [status](docs/guide/status.md), [motion](docs/guide/motion.md), [surfaces](docs/guide/surfaces.md), [icons](docs/guide/icons.md) and [overlays](docs/guide/overlays.md).
- The [app conventions](docs/app-conventions.md) name the screen paths, settings categories, theme key, words and jobs screen every app shares.
- The [page templates](templates/README.md) are whole screens to copy: the app page, list and detail, settings, not found, and the gate pages, one of them for a message with no script.
- [Upgrading](docs/migrating.md) lists the changes a newer dev tag asks of an app, and maps each subpath earlier releases carried to its replacement.

## Credits

- The icons are [Lucide](https://lucide.dev)'s, redrawn in the package's stroke.
- The fonts are [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) and [Atkinson Hyperlegible Mono](https://github.com/googlefonts/atkinson-hyperlegible-next-mono).
- The harmony colours follow the method of [pro-color-harmonies](https://github.com/meodai/pro-color-harmonies).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Disclaimer

This project is built with care and follows security best practices, but it is intended for personal / self-hosted use. No guarantees of fitness for production environments. Use at your own risk.

This project was built with AI assistance. The human maintainer defines architecture, supervises implementation, and makes all final decisions.

## License

Apache-2.0. See [LICENSE](LICENSE).

Third-party attributions are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
