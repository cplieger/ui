# ui

[![npm](https://img.shields.io/npm/v/@cplieger/ui)](https://www.npmjs.com/package/@cplieger/ui) [![JSR](https://jsr.io/badges/@cplieger/ui)](https://jsr.io/@cplieger/ui) [![Mutation (TS)](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cplieger/ui/badges/mutation-ts.json)](https://github.com/cplieger/ui/issues?q=label%3Astryker-tracker)

The pages of small self-hosted apps, and the design language and parts they are drawn with. An app says in a typed file which call a page shows and what its words are; it writes no page code. Those are the [pages](pages/README.md), `@cplieger/ui/pages`. The package also holds a few parts that an app with a look of its own takes one by one.

![A library screen in the design language: a coloured header with destinations and a status saying a full check is working, a rail of filters with counts, a table of entries with posters, chips and row actions, and a status line](docs/images/system-library-dark.png)

The stylesheet styles the browser's own elements and a set of `.cp-*` classes, in light and dark, from a few colour seeds each app sets. Each script adds only what the browser lacks, such as a menu's keys or a toast's queue. npm installs two small packages with it: [`@cplieger/reactive`](https://github.com/cplieger/reactive) runs a button's busy, done and rest cycle, and `@cplieger/httpwire` reads a server's times.md), whose code blocks have a Copy button on its busy, done and rest cycle. It ships as ESM-only TypeScript source, so it needs a bundler that compiles TypeScript 6 or later. The browsers it needs are on [the browser floor](docs/design.md#browser-floor).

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

Build with its classes and the browser's elements, then add what the page needs once at startup:

```typescript
import { toast } from "@cplieger/ui/toast";

toast({ kind: "success", title: "Source added" });
```

## Subpaths

| Import from | What it holds |
| --- | --- |
| `@cplieger/ui/pages` | whole [pages](pages/README.md) from typed screen files, with the sign-in and every page that is the same in each app; `/pages/screens`, `/pages/overview`, `/pages/sign-in`, `/pages/account`, `/pages/worker` and `/pages/css` beside it |
| `@cplieger/ui/css/system` | the design language's stylesheet, on npm only |
| `@cplieger/ui/fonts/*` | its two fonts, on npm only |
| `@cplieger/ui/icons` | Lucide's lines in the package's own stroke, a few drawings of its own, and the factory that paints them: see [icons](docs/foundations/icons.md) |
| `@cplieger/ui/markdown` | [text from elsewhere](docs/content/markdown.md) with headings, lists, links, tables and code, safe to show, also while it is still coming in |
| `@cplieger/ui/highlight` | [colours for code](docs/content/highlight.md) |
| `@cplieger/ui/link` | the [verdict on an address](docs/content/link.md) that somebody else wrote |
| `@cplieger/ui/toast` | [notes in the corner](docs/feedback/toast.md) |
| `@cplieger/ui/announce` | [words for a screen reader](docs/feedback/announce.md) |
| `@cplieger/ui/skeleton` | the [shape of what is loading](docs/feedback/skeleton.md) |
| `@cplieger/ui/checkbox` | a [checkbox that turns itself back](docs/forms/checkbox.md) when a save fails |
| `@cplieger/ui/splitter` | a [handle between two panes](docs/layout/splitter.md) |
| `@cplieger/ui/eslint` | an ESLint plugin that reports where an app's source writes a class, glyph, inline style, sheet or element of its own: see [eslint](docs/eslint/eslint.md) |
| `@cplieger/ui/testing` | checks for an app's tests that its screens and stylesheet use the design language only, and browser helpers for a live screen in several tabs: see [testing](docs/testing/testing.md) |

## The parts inside

Every other part is there for the pages, and changes whenever they need it, so no app can import it. Inside this repository each has a name, such as `#menu`, that `package.json` lists under `imports`. The [inventory](docs/guide/inventory.md) lists them all, with every class, and the gallery shows them: `npm run gallery`.

The reference of what an app imports, generated from the doc comments, is on [JSR](https://jsr.io/@cplieger/ui/doc). For signals, keyed DOM rendering, requests and server actions, use [`@cplieger/reactive`](https://github.com/cplieger/reactive).

## Documentation

Every page below ships in the package, without its images, under `docs/` on npm and JSR, so the copy in `node_modules/@cplieger/ui/docs/` describes the version an app installed.

- The [principles](docs/principles.md) are the decisions every part follows.
- [Accessibility](docs/accessibility.md) is the bar every part is built and reviewed against: each WCAG 2.2, WCAG 3 draft and ARIA ruling, how ui meets it and how it is tested.
- The [design language](docs/design.md) covers type, layout, touch, shape and motion, and [colour](docs/design-colour.md) the seeds, steps, tones, harmony colours and series colours.
- The [inventory](docs/guide/inventory.md) lists every element and class by group, with each group's pages and guide.
- The guides say which element does which job: [layouts and settings](docs/guide/layouts.md), [lists and tables](docs/guide/lists.md), [charts](docs/guide/charts.md), [text](docs/guide/text.md), [buttons](docs/guide/buttons.md), [forms](docs/guide/forms.md), [navigation](docs/guide/navigation.md), [status](docs/guide/status.md), [motion](docs/guide/motion.md), [surfaces](docs/guide/surfaces.md), [icons](docs/guide/icons.md) and [overlays](docs/guide/overlays.md).
- The [app conventions](docs/app-conventions.md) name the screen paths, settings categories, theme key, words and jobs screen every app shares.
- [Upgrading](docs/migrating.md) lists what changed since 1.3.0-dev.93 in the parts an app takes one by one.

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
