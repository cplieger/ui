# Contributing to ui

The [shared rules](https://github.com/cplieger/.github/blob/main/CONTRIBUTING.md) for commits, releases, synced files and checks apply here.

## Scope

Signals, DOM rendering, requests and server actions are in [`@cplieger/reactive`](https://github.com/cplieger/reactive), so a reactive layer or a request client added here is out of scope.

## Rules

- A subpath added, renamed or removed changes `exports` in both `package.json` and `jsr.json`, its `docs/` page, the README module list, and `PURE` in `src/side-effects.node.test.ts`. `./css/system`, `./fonts/*`, `./templates/*` and the icon file subpaths stay npm only.
- A change keeps to the [principles](docs/principles.md) and meets the [accessibility bar](docs/accessibility.md). Nothing runs at load: `src/side-effects.node.test.ts` fails a subpath whose effect-only import leaves code. A page-wide install uses `shared()` from `src/core/lifetime/lifetime.ts`.
- Relative imports end in `.js`. Consumers type-check this source under `nodenext`, which rejects an extensionless import that the local `bundler` setting accepts.
- A module writes and looks up only classes `css/system.css` draws, since an app may allow no other class. An element a script finds by a hook carries a `data-cp-*` attribute. `src/system/system-css.node.test.ts` fails a `cp-` class named in a module that the stylesheet lacks.
- Build nodes with DOM calls and `textContent`, never with `innerHTML` or another HTML string, so caller text stays text and a page that enforces Trusted Types does not throw.
- A modal `<dialog>` makes the rest of the page inert, later popovers included, so what must stay usable while one is open lives inside it, as the toast stack does.
- An element lives in `src/<category>/<element>/` with its CSS, its tests and, only where the platform lacks the behaviour, its script. A new category also goes into `CATEGORIES` in `vitest.config.ts`, or its browser tests never run.
- `css/system.css` is built, never edited: `npm run system:sync` writes the colour block in `src/foundations/colour/ladders.css`, then concatenates `src/system/header.css` and the files `src/system/manifest.txt` lists, in the cascade's order, and a test fails while it is stale or a file is missing from the list.
- `src/data/frame/contract/` is chartdata's contract at the tag its `chartdata.json` pins, and `limits.ts` beside it is generated from it: never edit either. To move tags, set `version` in the pin, run `npm run frames:sync`, which needs the network, and commit what it writes. `frame.node.test.ts` fails while either drifts.
- `src/data/keyed-list/reconcile-cases.json` is `test/reconcile-cases.json` from cplieger/reactive at the tag its `"//"` header names, and runs against the keyed list as it runs against reactive's `reconcile`: never edit it, change it there. To move tags, set the tag in that header, run `npm run cases:sync`, which needs the network, and commit what it writes. `reconcile-cases.node.test.ts` fails while the copy differs from the blob its header names; only `cases:sync` checks that blob against the tag.
- CI runs the browser tests in Chromium, Firefox and WebKit, as `cplieger.browsers` in `package.json` names. Locally they run in Chromium unless `CPLIEGER_BROWSERS=chromium,firefox,webkit` names more. A test that emulates a media feature needs Chromium's DevTools protocol and skips the other two.
- `npm run gallery` builds the cards in `gallery/` into `gallery/dist/`. A card marked Built shows its element's look and behaviour through the library's public classes and modules alone, so a `src/` change shows on each card that uses that element; its sample data, the made-up server behind a callback and its frame are the gallery's. Mark a card Mockup, with `data-mockup` where the classifier cannot see it, while any of its look comes from `gallery/gallery.css`, which otherwise draws only the gallery's own page around the cards, while a component on it is simulated, or while an action it shows does nothing.
