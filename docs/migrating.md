# Upgrading

What changed between 1.3.0-dev.93 and today in the parts that apps take one by one: `markdown`, `highlight`, `checkbox`, `skeleton`, `link`, `toast`, `announce`, `splitter`, `eslint` and the stylesheet. Newest first. Everything else in this package is drawn by the pages, which an app never writes itself.

## Lists, panels and plain buttons stand out from the page

- **Before and now.** A panel, a boxed list, a figure tile, an accordion, a detail pane and a scroll region were one line with no fill on a page of nearly the same colour, and a plain button was a grey fill 1.2:1 off it. Now the page is a step darker in the light theme and a step deeper in the dark, those surfaces are `--cp-surface-raised` inside a `--cp-border` line, and a plain button has a `--cp-border-strong` edge around the fainter `--cp-fill-edged`. A checkbox and a radio are 18px where a mouse is used, and stay 26px under a finger, with the same area to press.
- **Why.** What a person cannot tell apart they cannot find. The least contrast of each surface against what lies behind it, and 3:1 for the edge of a control, are now measured for every colour an app may choose.
- **Search for.** App CSS and tests that read a panel's, a list's or a figure's background as transparent, `--cp-surface` inside one as the page's, a plain button's border as transparent, or a checkbox as 22px.
- **Write instead.** Nothing, unless the app paints such a surface itself: then `--cp-surface: var(--cp-surface-raised)` beside `background: var(--cp-surface-raised)` and a line in `--cp-border`.
- **Left alone.** A list with `data-surface="plain"` or `"card"`, or laid out as a grid, still has no box.
- **Apps affected.** Every app, by its look alone.
- **Check.** On any page, a list and a form stand out from the page in both themes.

## Every button runs reactive's one busy, done and rest cycle

### Thirteen more subpaths need `@cplieger/reactive`

- **Before and now.** Only `@cplieger/ui/keyed-list` imported `@cplieger/reactive`. Now a confirm and a turn button run their work through `withAsyncFeedback` from `@cplieger/reactive/dom`, and Copy and the header's status time their moments from its `ASYNC_TIMING`, so every subpath that draws one of them imports it too: `@cplieger/ui/account`, `batch-report`, `confirm`, `copy`, `file`, `header-status`, `load-more`, `loading-region`, `markdown`, `outcome`, `proposal`, `thread` and `turn`. `@cplieger/reactive` 3.0.0-dev.11 or later stays an optional peer, so an app that imports any of these lists it in its own `dependencies`. None of them reaches `@cplieger/httpwire` through it.
- **Why.** Every app's buttons share one busy, done and rest cycle with one set of timings, kept in reactive beside the rest of its DOM helpers.
- **Search for.** Any of those fourteen subpaths, keyed-list included, in TypeScript and JavaScript, in an app whose `package.json` lists no `@cplieger/reactive` or one older than 3.0.0-dev.11.
- **Write instead.** `npm install @cplieger/reactive@^3.0.0-dev.11`, beside ui.
- **Left alone.** The app's build fails to resolve `@cplieger/reactive/dom`, naming the package, or, on an older reactive, its `withAsyncFeedback` or `ASYNC_TIMING` export.
- **Apps affected.** marotte, which imports `@cplieger/ui/markdown` and pins `@cplieger/reactive` 3.0.0-dev.7: it moves to 3.0.0-dev.11, whose own release note lists the `withAsyncFeedback` changes marotte's `async-button.ts` makes.
- **Check.** The app builds, `npm ls @cplieger/reactive` lists one copy at 3.0.0-dev.11 or later, and a code block's Copy says Copied.

## `@cplieger/ui/splitter` sizes two panes, in place of an app's own handle

- **Before and now.** ui had no handle between two panes, so an app that let the person size a sidebar or a docked panel wrote its own separator, its drag and its keys. Now `enhanceSplitter(handle, options)` from the new [`@cplieger/ui/splitter`](layout/splitter.md) makes the handle a focusable `role="separator"` with the primary pane's size and range, and `.cp-splitter` draws it. A drag starts after 8px of travel, so a tap commits nothing, and the handle carries `data-cp-dragging` from then until the release or the cancel. A held arrow key commits once, on its release or on blur. The arrows, Home and End move it, Enter closes and restores a pane when `collapse` is set, and a drag past a pane's minimum by `grace` closes it. The app keeps sizing the panes in `onMove` and storing the size in `onCommit`.
- **Why.** Two apps drew the same widget twice and disagreed on what a person notices: whether a tap stores a size, whether a held key writes one record per repeat, whether a lost pointer capture ends the drag, and which keys move it. Neither had Enter, which the [Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/) pattern lists.
- **Search for.** An app's own separator code in TypeScript, JavaScript and tests: `role="separator"` or `setAttribute("role", "separator")` with `aria-valuenow`, a `pointerdown` that resizes a pane, and the module around it, such as `attachSplitter` or `createSplitHandle`, with its tests.
- **Write instead.** Delete the module and its tests, put `aria-label` and `aria-controls` naming the primary pane on the handle, and call `enhanceSplitter` with the same limits, sizing and store:
  - `axis` and `direction` become `orientation` and `primary`: an x-axis handle that grows its pane rightwards is `orientation: "vertical", primary: "before"`, and a y-axis handle on the top edge of a panel docked at the bottom, which grows it upwards, is `orientation: "horizontal", primary: "after"`.
  - `measure` is `size`, `apply` is `onMove`, which clamps no more since the size arrives clamped, except past a `collapse` grace, where it can reach 0 or pass the maximum, and `commit` is `onCommit`. A guard in the commit that kept a tap from storing a size is gone; keep only what the app itself decides, such as a size the window's clamp forced.
  - Grow and shrink keys and a Home and End switch are gone: the orientation's arrows, Home and End always move it, the way the arrow points. `step` is a number read at each press, and its default is the root font size.
  - A once-per-frame or every-move switch is gone: `onMove` runs at most once per animation frame. A host that throttles heavier work of its own, such as a terminal's resize, keeps that throttle in `onMove`.
  - `onDragStart` and `onDragEnd` that set a class to hold a transition still or block selection become a rule on `[data-cp-dragging]`, such as `.app:has(> .cp-splitter[data-cp-dragging]) .panel { transition: none; }`.
  - A call that rewrote the aria values, such as `syncAria(size)`, is `refresh()`, which reads `size()` itself.
  - A grace past a pane's minimum that closed it on release is `collapse: { grace, onCollapse }`, where `onCollapse(pane)` closes the pane and returns `true`, or returns `false` to refuse. A pane it dims while a release would close it reads `[data-cp-collapsing="primary"]` or `"secondary"` on the handle.
  - A handle the app draws itself leaves `.cp-splitter` off and keeps `touch-action: none` on the handle, or a touch drag pans the page and cancels; one drawn by ui takes it, in place of the app's own cursor, hit area and line.
- **Left alone.** An app's own handle keeps working as it did and keeps its own rules.
- **Apps affected.** marotte: the Shell panel's top edge and the sidebar's edge each move to `enhanceSplitter`. web-terminal-ui: its split handle keeps creating its element and painting its faces, and calls `enhanceSplitter` with `primary: "before"`, its limits from its minimum pane width, `collapse` with its grace and its close, and `valueText` saying the share in percent, once it depends on `@cplieger/ui`.
- **Check.** On the layouts page's Splitter card, a tap on the line moves nothing, a drag sizes the side, and Enter closes it and brings it back.

## Every link a person did not write passes one gate, `@cplieger/ui/link`

### A markdown link with user info, an embedded control or a backslash renders as text

- **Before and now.** The markdown renderer deleted every C0 control in a destination, a tab or a newline included, read a backslash as a slash, so `\\host` and `https:\\host` linked to `https://host/`, and kept a user name or password, so `https://github.com@evil.example/` linked to evil.example. Now every `href` and `src` goes through `gate` from the new [`@cplieger/ui/link`](content/link.md), with `mailto: true`. Once its surrounding whitespace and C0 controls are trimmed, a destination holding a C0 or C1 control, a bidi control or a backslash anywhere, or an `@` before the host, an empty user info such as `https://@evil.example/` or `//:@evil.example/` included, is refused: a link's words render as plain text with no `href`, and an image gets no `src`.
- **Why.** The URL parser deletes a tab or newline and reads a backslash as a slash, so the host the browser opens can differ from the one a reader sees, and a user name before the host reads as that host. The same gate judges a link in markdown and one in code that renders none.
- **Search for.** Tests and fixtures that expect an `href` for a destination with `\\`, `https:\\`, a tab, a newline, a bidi control or an `@` before the host, and an app's own check on a URL before it becomes an `href`, such as a scheme regex, in TypeScript, JavaScript and tests.
- **Write instead.** A link written with `https://` and forward slashes. For a URL that does not come through markdown, `gate(url)` from `@cplieger/ui/link`, writing its answer's `url.href` into the attribute.
- **Left alone.** Such a link reads as its words in body text, and a test pinned to its old `href` fails.
- **Apps affected.** marotte, whose chat answers and document views render through the markdown renderer: such a link in an answer now reads as text. Its tests pin none of these shapes.
- **Check.** Render `[docs](https://github.com@evil.example/)` and `[docs](\\evil.example)`: both read as plain text with no link.

## Every size is written by `bytes`

### `fileSize` is gone: a file field and the markdown cut line write sizes with `bytes`

- **Before and now.** `fileSize(n)` from `@cplieger/ui/file` wrote a size as "12 KB" or "4.2 MB", counting 1,024 bytes a kilobyte, in the browser's language, and the markdown renderer's cut line wrote its limit as "1 MB" by its own formatter. Now both write through [`bytes`](core/format.md) from `@cplieger/ui/format` in binary units and the page's language: a file row reads "12.0 KiB", the refusal "Files over 4.0 MiB cannot be added.", and the cut line "The text stops here, after its first 1.0 MiB." `bytes` itself now writes whole bytes in the locale's full word, "999 bytes" where it wrote "999 byte".
- **Why.** One writer names a size one way across the kit: the file field wrote "KB" where the markdown line wrote "kB" for the same 1,024 bytes, and neither followed the page's `lang`.
- **Search for.** `fileSize` in TypeScript, JavaScript and tests; tests or snapshots that read a file row's size, a file field's refusal or a `[data-cp-truncated]` line's text; a test of `bytes` under 1,000 bytes.
- **Write instead.** `bytes(n, "binary")` from `@cplieger/ui/format` for a size shown beside a file field, so it reads as the field's rows do.
- **Left alone.** An import of `fileSize` fails to resolve. A test pinned to "KB", "MB" or "999 byte" fails.
- **Apps affected.** None known: no local clone outside ui imports `fileSize` or `@cplieger/ui/format`, or reads the cut line's text.
- **Check.** Choose a file in a file field: its size reads "KiB" or "MiB" with one decimal.

## A kept block, an outcome's undo and the markdown table

### The markdown renderer writes `table.cp-table`, so a `.cp-prose table` rule no longer matches

- **Before and now.** A markdown table was a plain `table` styled by `.cp-prose`'s own table rules. Now it is a `table.cp-table` in its `.cp-table-scroll`, drawn as the data table is, with `data-col="num"` on a column of numbers alone (a figure grouped in threes with one decimal mark, never a version or an address); `data-align`, `data-cp-wrap` and `data-cp-line` are `.cp-table` rules, and `.cp-table` sets the UI leading. A table in `.cp-table-scroll` is as wide as its columns, with 4px block padding in its cells. `.cp-prose` blocks are at least 1em apart.
- **Why.** One table look everywhere, and a paragraph gap that meets the 2.5 times spacing Understanding 1.4.8 describes.
- **Search for.** `.cp-prose table`, `.cp-prose th` and `.cp-prose td` in the app's CSS, and tests that read a rendered table's class.
- **Write instead.** Style it as a `.cp-table`, or drop the rule.
- **Left alone.** The app's `.cp-prose table` rule no longer matches.
- **Apps affected.** None known: no local clone outside ui styles `.cp-prose table`.
- **Check.** Render a markdown table: its header is small and muted, its number columns end-aligned, as a data table's are.
