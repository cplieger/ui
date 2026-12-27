# Contributing to ui

The [shared rules](https://github.com/cplieger/.github/blob/main/CONTRIBUTING.md) for commits, releases, synced files and checks apply here. [Developing ui](docs/developing.md) gives the rules and checks below in full.

## Scope

Signals, DOM rendering, requests and server actions are in [`@cplieger/reactive`](https://github.com/cplieger/reactive), so a reactive layer or a request client added to `@cplieger/ui` is out of scope. The package that will draw an app's pages from its descriptions belongs in this repository too, as a package of its own, with the code that reads the API and follows its changes. `@cplieger/ui` never imports it.

## Rules

- A new subpath, option or variant follows the order in [Apps describe, the library draws](docs/principles.md#apps-describe-the-library-draws). An option or a variant says why the piece falls short without it. A new piece says why no existing one can be extended. Both list what each app that could use them needs. A chart mark needs no waiting app, since the marks are a catalogue apps choose from, but it follows the same order.
- A component is added only when all of this lands together. The menu module is the example to copy.
  - its markup and its CSS
  - its script, taking a signal, only where the platform lacks the behaviour
  - its page under `docs/`
  - a gallery card that runs the shipped code
  - its tests, with its row in the lifecycle table
  - the exports, README list and `PURE` entry the subpath rule below names
- A new or changed element takes its colours, shadows and spacing from the stylesheet's shared values, never from its own.
- An option is a documented part of its piece, drawn on its card and tested, and every app can use it. A new option that excludes another becomes a named value of it. A need the piece does not cover is never left to markup of an app's own. A central overlay stack or focus manager is not added.
- A subpath added, renamed or removed changes `exports` in `package.json` and `jsr.json`, its `docs/` page, the README list and `PURE`, as [Subpaths](docs/developing.md#subpaths) says.
- A change keeps to the [principles](docs/principles.md) and meets the [accessibility bar](docs/accessibility.md). Nothing runs at load, and [a lasting module](docs/developing.md#lasting-modules) keeps six rules.
- `css/system.css`, `bin/cp-shell-colours.js`, the chart data contract and the icons are generated or copied, never edited. [Generated files](docs/developing.md#generated-files) names each source and command.
- [Source rules](docs/developing.md#source-rules) says where an element lives, and how a module imports, names classes and builds nodes.

## Checks

- [The package test](docs/developing.md#the-package-test) runs before every dev tag.
- [Browser tests](docs/developing.md#browser-tests) run in three engines in CI.
- [A silent test file](docs/developing.md#a-silent-test-file) ends the CI run failed. Start from the lines printed for it. A raised timeout or a retry hides the hang.
- [The gallery](docs/developing.md#the-gallery) says when a card is Built or a Mockup.
