# Developing ui

This page gives the rules and checks for a change to `@cplieger/ui` in full, for anyone who works on the library itself. [CONTRIBUTING.md](../CONTRIBUTING.md) holds the short form, with the scope and what a new piece or option has to show.

## Subpaths

A subpath added, renamed or removed changes all of these:

- `exports` in both `package.json` and `jsr.json`
- its `docs/` page
- the README module list
- `PURE` in `src/side-effects.node.test.ts`

`./css/system`, `./fonts/*`, `./templates/*`, the icon file subpaths and the `cp-shell-colours` command stay npm only.

## Source rules

- An element lives in `src/<category>/<element>/` with its CSS, its tests and, only where the platform lacks the behaviour, its script. A new category also goes into `CATEGORIES` in `vitest.config.ts`, or its browser tests never run.
- Relative imports end in `.js`. Consumers type-check this source under `nodenext`, which rejects an extensionless import that the local `bundler` setting accepts.
- A module writes and looks up only classes `css/system.css` draws, since an app may allow no other class. An element a script finds by a hook carries a `data-cp-*` attribute. `src/system/system-css.node.test.ts` fails a `cp-` class named in a module that the stylesheet lacks.
- Build nodes with DOM calls and `textContent`, never with `innerHTML` or another HTML string. Caller text then stays text, and a page that enforces Trusted Types does not throw.
- A modal `<dialog>` makes the rest of the page inert, later popovers included. What must stay usable while one is open therefore lives inside it, as the toast stack does.
- A workaround for a browser gap names the engine, the version, the bug and the test that shows it can go. It names them in its comment and in [Engine workarounds](design.md#engine-workarounds).

## Lasting modules

Nothing runs at load. `src/side-effects.node.test.ts` fails a subpath whose effect-only import leaves code. A page-wide install uses `shared()` from `src/core/lifetime/lifetime.ts`.

A lasting module is any `enhance…`, `install…` or `mount…`. It keeps the six rules of [Nothing runs on import](principles.md#nothing-runs-on-import) and has its row in the lifecycle table. The row is a `<module>.lifecycle.test.ts` beside the module that calls `lifecycle()` from `src/core/lifetime/test-helpers/table.ts`.

An enhancement whose second call replaces the first keeps its live instance in `instances()` from `src/core/lifetime/lifetime.ts`. An app callback run from shared or timed code goes through `src/core/safely/safely.ts`.

## Generated files

Change the source and run the command, then commit what it writes. Never edit the files themselves.

| Files | Source | Command |
| --- | --- | --- |
| `css/system.css` | `src/system/header.css` and the files in `src/system/manifest.txt` | `npm run system:sync` |
| the colour block in `src/foundations/colour/ladders.css` | `src/foundations/colour/contrast.ts` | `npm run system:sync` |
| `bin/cp-shell-colours.js` | `src/foundations/colour/shell-colours.cli.ts` | `npm run system:sync` |
| `src/data/frame/contract/` and `src/data/frame/limits.ts` | chartdata at the tag `chartdata.json` pins | `npm run frames:sync` |
| `icons/svg/` and `icons/LICENSE-lucide` | the `lucide-static` release `package-lock.json` pins | `npm run icons:sync` |
| `src/testing/lists.gen.js` | the stylesheet, the seeds, the sources and the icons | `npm run testing:sync` |

### The stylesheet and the shell colours command

`css/system.css` is built, never edited. `npm run system:sync` writes the colour block in `src/foundations/colour/ladders.css`. It then concatenates `src/system/header.css` and the files `src/system/manifest.txt` lists, in the cascade's order. A test fails while the stylesheet is stale or a file is missing from the list.

The same run builds `bin/cp-shell-colours.js` from `src/foundations/colour/shell-colours.cli.ts`, since Node strips no types under `node_modules`. `shell-colours.bin.node.test.ts` fails while the committed file differs from its build. An esbuild bump that changes the built file stays red until `npm run system:sync` is run on its branch and what it writes is committed.

### The chart data contract

`src/data/frame/contract/` is chartdata's contract at the tag its `chartdata.json` pins, and `limits.ts` beside it is generated from it. Never edit either. To move tags:

1. Set `version` in the pin.
2. Run `npm run frames:sync`, which needs the network.
3. Commit what it writes.

`frame.node.test.ts` fails while either drifts.

### The icons

`icons/svg/` and `icons/LICENSE-lucide` follow the `lucide-static` release `package-lock.json` pins. After a bump, run `npm run icons:sync`, which needs the network, and commit what it writes.

The command runs `scripts/sync-icons.mjs`, plain Node with no `node_modules`, so Renovate's bot can run it on a bump. The script works in this order:

1. It fetches that one tarball from the npm registry, and refuses it unless its sha512 is the lockfile's `integrity`.
2. It writes the names in `iconNames`, restyled by `src/foundations/icons/test-helpers/lucide.ts`. `icons.node.test.ts` checks the shipped files against the same restyling.

The script writes nothing in any of these cases:

- A drawing holds anything beyond its shapes' geometry.
- An own drawing or a named Lucide one is missing.
- A file it would write is a link.

It leaves `docs/images/system-screens.json` alone, since only `npm run system:screens` can redraw the screenshots, in a browser. A bump that changes a shipped drawing therefore stays red until `npm run system:screens` is run on its branch and what it writes is committed.

## The package test

`src/package.node.test.ts` packs ui as npm does and installs the tarball into an app with an app's strict compiler options, so it runs before every dev tag. It fails in any of these cases:

- A shipped module imports a file `files` leaves out.
- A subpath does not type-check or bundle there.
- A live `/menu` import reaches `/chart` or `/account`. The test prints the import chain.
- A live `/menu` import is larger than its budget.
- The stylesheet points at a missing font or glyph.
- A deep import such as `@cplieger/ui/src/content/markdown/markdown.ts` resolves.
- The installed `cp-shell-colours` command does not run.

## The examples in the docs

`src/system/doc-examples.node.test.ts` reads every fenced block in `docs/` and the READMEs.

- A ts or js block must parse, name only `cp-` classes `css/system.css` draws, and import only an export and the names it exports.
- An html block, a page template and a reference screen must pass html-validate under `.htmlvalidate.json`. An html block is checked as a fragment of a page.

## Browser tests

CI runs the browser tests in Chromium, Firefox and WebKit, as `cplieger.browsers` in `package.json` names. Locally they run in Chromium unless `CPLIEGER_BROWSERS=chromium,firefox,webkit` names more. A test that emulates a media feature needs Chromium's DevTools protocol and skips the other two.

## A silent test file

In CI, `src/testing/test-helpers/silence-probe.ts` acts when a test file reports nothing for three minutes. It writes a `PROBE-SILENT` line for that file and a `PROBE-INFLIGHT` line for every file still running, each with its project and its last event, and ends the run failed. Start from those lines. A raised timeout or a retry hides the hang.

## Mutation tests

Stryker mutation-tests every module each Saturday in cplieger/ci's weekly run, which publishes the README badge's score. The run fails below the `break` threshold in `stryker.config.json`.

It runs `vitest.stryker.config.ts`, which holds every browser project in Chromium, less the `*.performance.test.ts` time bounds, and the node tests that import a ui module. Each test has a longer time limit and no retry, and runs in forked workers, since a worker thread ignores the `TZ` a node test sets.

The run's sandbox holds instrumented source and links `node_modules` from outside its root. So a node test that bundles, packs or reads a source file as text imports no ui module, and the run leaves it out.

## The gallery

`npm run gallery` builds the cards in `gallery/` into `gallery/dist/`.

A card marked Built shows its element's look and behaviour through the library's public classes and modules alone, so a `src/` change shows on each card that uses that element. Its sample data, the made-up server behind a callback and its frame are the gallery's.

Mark a card Mockup, with `data-mockup` where the classifier cannot see it, in any of these cases:

- Any of its look comes from `gallery/gallery.css`, which otherwise draws only the gallery's own page around the cards.
- A component on it is simulated.
- An action it shows does nothing.
