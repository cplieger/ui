# testing

`@cplieger/ui/testing`

Checks for an app's own tests that its screens are drawn with the design language only, and browser helpers for a screen that a live feed keeps current across tabs.

An app keeps only its colour seeds, its own tones and glyphs, and its logo; every element, class and rule a screen needs is ui's. Each check answers a list of findings, empty when the page, source or sheet passes, so a test asserts it equals `[]`:

```ts
import { checkCSS, checkDOM, checkSeeds, checkSource } from "@cplieger/ui/testing";
```

A finding is `{ rule, where, detail }`. `rule` is `class`, `style`, `element`, `css`, `icon`, `seed` or `window`. `where` is a node's selector, a source's `path:line`, a sheet's URL or a rule's selector, and `detail` says what was found.

## checkDOM, on a rendered screen

`checkDOM(root, { styles })` walks `root` and every open shadow root under it, then the sheets of its document and of those shadow roots. It reports:

- `class`: a class outside `SYSTEM_CLASSES`. A `language-<tag>` class on a `<code>` element, the mark the [HTML spec](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-code-element) gives a code element's language and the one [markdown](../content/markdown.md) writes, passes.
- `style`: an inline property outside `STYLE_PROPERTIES`. A listed shorthand covers the longhands the running engine expands it to.
- `element`: a custom element or an `is=` name outside `ELEMENTS`, and an `iframe`, `frame`, `object`, `embed` or `fencedframe`, whose document the check does not walk into.
- `icon`: a `data-cp-icon` outside `ICONS`; an inline `--cp-icon-image` on an element with no `data-cp-icon`, or whose `url()` is not that glyph's file; and an `<svg>` outside ui's drawings (`.cp-qr`, `.cp-sparkline`, `.cp-state-history`, `.cp-chart`) and the app's `.cp-mark`. A glyph's file passes as `<glyph>.svg` or `<glyph>-<hash>.svg`, the hash a bundler's 8 or more letters, digits, `-` or `_`, whatever folder serves it; `zap-off.svg` is no file of `zap`. An `<svg>` is one drawing, so its shapes are not reported again.
- `css`: a `<style>` element, a linked sheet whose URL is not in `styles`, and every adopted sheet, since ui adopts none.

`styles` lists the bundle's style entry URLs, resolved against the document. A node's `where` is `tag:nth-child(n)` steps from its tree's root, continued into an open shadow root after ` >>> `. A closed shadow root is out of the check's reach.

In a Vite dev server, and so in a Vitest browser test, a stylesheet a module imports is a `<style>` in the head. Pass the screen's own element as `root` there, and take the sheets the test page links as `styles`:

```ts
it("draws the library screen with the design language only", () => {
  const styles = [...document.styleSheets].flatMap((s) => (s.href === null ? [] : [s.href]));
  const screen = renderLibrary(document.body);
  expect(checkDOM(screen, { styles })).toEqual([]);
});
```

## checkSource, over every source

`checkSource(path, text)` reads one source as text, with its comments and regex bodies blanked, so it finds a class in a branch no screen test renders. A `path` ending in `.html` is read as a page, with its HTML comments blanked. It reports the plain write forms:

- `class`: a class outside the stylesheet in a `class=` attribute, a `className` write or key, a `class` key such as `el()`'s attributes take, `classList.add`, `remove`, `toggle` or `replace`, and `setAttribute("class", …)`.
- `icon`: a glyph outside `ICONS` in a `data-cp-icon=` attribute or key, `setAttribute("data-cp-icon", …)` and a `dataset.cpIcon` write.
- `style`: every `.style` write, `style=` attribute, `style` key, quoted or shorthand, `setAttribute("style", …)`, `cssText` and `attributeStyleMap`. `style.setProperty` and `style.removeProperty` of a custom property in `STYLE_PROPERTIES` pass, such as the `--cp-track-at` a [track](../design-components.md) reads, but never `--cp-icon-image`, a glyph's image coming from its `data-cp-icon`. `style.getPropertyValue` passes, and so does a `style` option of `Intl`'s formats and of [relative-time](../data/relative-time.md) set to one of their words. A `style` member of a type and a shorthand `style` in a destructuring pattern or a parameter list write nothing and pass.
- `css`: `insertRule`, `new CSSStyleSheet`, `adoptedStyleSheets`, a `<style>` element and `createElement("style")`.
- `element`: a `customElements.define` call.
- `window`: a reach into another window, `parent`, `top`, `opener`, `frameElement` or `open` read off `window`, `self`, `globalThis` or a `defaultView`, a bare `frameElement`, and `document.open` with three arguments, which opens a window. A local name such as `top` or an alias of `window` waits for a check that reads names.

A value must be one whole string or template literal: a computed one, such as `"cp-" + kind`, a name or a template's `${…}`, is a finding, as the check cannot read it. Render such a screen and leave its classes to `checkDOM`.

Run it in a Node test over the app's shipped sources and its page, leaving its tests and test helpers out:

```ts
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { checkSource } from "@cplieger/ui/testing";

it("writes no class or style of its own", async () => {
  const root = "static-src";
  const sources = (await readdir(join(root, "src"), { recursive: true }))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.includes("test-helpers"))
    .map((f) => join("src", f));
  const found = await Promise.all(
    [...sources, "index.html"].map(async (f) => checkSource(f, await readFile(join(root, f), "utf8"))),
  );
  expect(found.flat()).toEqual([]);
});
```

## checkCSS, on the app's stylesheet

`checkCSS(css, { glyphs })` reads the app's stylesheet source, as its bundler reads it, and passes only:

- `@import` of `@cplieger/ui/css/system`, by the package name or a path through `node_modules`, and a leading `@charset`.
- A `:root` rule setting seeds in `SEED_PROPERTIES` to bare numbers ([colour](../design-colour.md#seeds)).
- A `[data-tone="<name>"]` rule for a tone of the app's own, any name but `accent`, `neutral`, `danger`, `warning` and `success`, setting only `--cp-tone-h` and `--cp-tone-c` to bare numbers ([tones](../design-colour.md#tones)).
- A `[data-cp-icon="<glyph>"]` rule for a glyph in `glyphs`, setting only `--cp-icon-image` to a `url()` of the package's `icons/svg/<glyph>.svg` ([icons](../foundations/icons.md#with-no-script)).

Every other rule, at-rule or `!important` is a `css` finding, with the rule's selector or at-rule name as `where`. A brace, semicolon or comment opener inside a string or a comment is no structure.

## checkSeeds, on the app's colours

`checkSeeds(css)` reads the same stylesheet's `:root` seeds and `[data-tone]` rules and reports, as `seed` findings, every colour they draw outside sRGB or under its contrast floor, in the light and dark themes and in both contrast modes: each family's twelve steps, the header the brand draws (the accent's, unless the app sets a brand), and each tone of the app's own. A seed the app leaves out takes ui's default. A seed that is no bare number is `checkCSS`'s finding, and the default stands for it here.

```ts
const css = await readFile("static-src/src/app.css", "utf8");
expect(checkCSS(css, { glyphs: ["telescope"] })).toEqual([]);
expect(checkSeeds(css)).toEqual([]);
```

## The lists

- `SYSTEM_CLASSES`: every class a selector of `css/system.css` names.
- `STYLE_PROPERTIES`: every property ui's modules write inline, and the custom properties the stylesheet reads and never declares, for an app to set.
- `SEED_PROPERTIES`: the seeds an app may set on `:root`.
- `ELEMENTS`: the custom elements ui defines, none today.
- `ICONS`: every glyph `icons/svg/` holds.

They are constants generated from the stylesheet and sources of each release, so the checks read no file and match the version installed.

## Tabs of a live screen

These helpers run in a browser test, in Chromium, Firefox and WebKit, and drive a screen that a live feed keeps current, opened in several tabs at once. They suit a page built on [feed](../data/feed.md), whose stream runs in one SharedWorker per browser:

```ts
import { expectRowsEqualFreshRead, heldRead, missFrame, openTabs, settle } from "@cplieger/ui/testing";

const tabs = await openTabs(2, "/items.html");
await settle(tabs);
await missFrame(tabs, () => commitOnTheServer());
await expectRowsEqualFreshRead(tabs[0], "items", async (fetch) => {
  const answer = await fetch("/api/items");
  return answer.ok ? ((await answer.json()) as { rows: { key: string; value: string }[] }) : { refused: answer.status };
});
await tabs.close();
```

- `openTabs(count, url, { sharedWorker })` opens `count` tabs of `url` as same-origin iframes of the test page: each is its own window on the test page's cookie jar, as two browser tabs are. Each tab has its `index`, `window`, `document` and `frame`, and records its traffic: `requests()` lists each request's method, path, query, request and response headers, status and body in order, with `inFlight` true until its whole answer has arrived; `frames()` lists each frame the stream delivered to the tab, with `event`, `id` and `data`, and each stream connection's open and close. One SharedWorker stream is one connection on every tab. `sharedWorker: false` opens the tabs with SharedWorker absent, the feed's per-tab fallback. The handle's `close()` removes the tabs and waits for their workers to end; the next `openTabs` closes the previous tabs too. It fails, closing the tabs, when a tab's page answers an error status or never arrives.
- `settle(tabs, { quietMs, timeoutMs })` waits until no request is in flight and nothing has arrived for `quietMs`, 200 by default. After `timeoutMs`, 10000 by default, it fails naming each tab's in-flight requests and its last three frames.
- `heldRead(tab, { method, path }, during)` holds the answer to the tab's next matching request after the server has answered it, runs `during`, then delivers the answer. Frames keep flowing while it is held. The answer is delivered even when `during` throws. It fails when no request matches within 5 s.
- `missFrame(tabs, during)` stops delivering frames, runs `during`, then drops the stream at the network layer, so each page sees a network error and reconnects through its own code, with the last cursor it received. It resolves once each tab's new connection has delivered `listening` and the tabs settle. It fails when no frame was missed, or when no reconnect comes within 10 s.
- `expectRowsEqualFreshRead(tab, collection, read)` calls `read` with a `fetch` that carries the tabs' cookies and `cache: "no-store"` and goes around the recording. `read` answers `{ rows: [{ key, value }] }` or `{ refused: status }`. The helper compares the rows with the `[data-key]` elements the tab shows inside `[data-collection="<collection>"]`, each value the row's `textContent`, and fails listing the duplicate keys, the missing keys, the extra keys and every value that differs. A refused read expects no rows.

A service worker registered on the whole origin records and holds the traffic, since the feed's stream runs in a SharedWorker that no patch of a page's `fetch` reaches. The test page itself stays outside it. The test server must allow that scope with a `Service-Worker-Allowed: /` header, and Vite must serve the worker from ui's own folder, which pre-bundling ui would move:

```ts
// vitest.config.ts
export default defineConfig({
  server: { headers: { "Service-Worker-Allowed": "/" } },
  optimizeDeps: { exclude: ["@cplieger/ui"] },
  test: { browser: { enabled: true /* … */ } },
});
```
