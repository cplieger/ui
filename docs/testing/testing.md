# testing

`@cplieger/ui/testing`

Checks for an app's own tests that its screens are drawn with the design language only, and browser helpers for a screen that a live feed keeps current across tabs.

An app keeps only its colour seeds, its own tones and glyphs, and its logo. Every element, class and rule a screen needs is ui's. Each check answers a list of findings, empty when the page or sheet passes, so a test asserts it equals `[]`:

```ts
import { checkCSS, checkDOM, checkSeeds } from "@cplieger/ui/testing";
```

A finding is `{ rule, where, detail }`. `rule` is `class`, `style`, `element`, `css`, `icon` or `seed`. `where` is a node's selector, a sheet's URL or a rule's selector, and `detail` says what was found.

## checkDOM, on a rendered screen

`checkDOM(root, { styles, icons, authored })` walks `root`, a document, an element or a shadow root of any window, and every open shadow root under it, then the sheets of `root`'s document and of those shadow roots. It reports:

- `class`: a class outside `SYSTEM_CLASSES`. A `language-<tag>` class on a `<code>` element, the mark the [HTML spec](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-code-element) gives a code element's language and the one [markdown](../content/markdown.md) writes, passes.
- `style`: an inline property outside `STYLE_PROPERTIES`. A listed shorthand covers the longhands the running engine expands it to.
- `element`: a custom element or an `is=` name outside `ELEMENTS`, an `iframe`, `frame`, `object`, `embed` or `fencedframe`, whose document the check does not walk into, and a `<canvas>`, since ui draws none.
- `icon`: a `data-cp-icon` outside `ICONS`, and an `<svg>` outside ui's drawings (`.cp-qr`, `.cp-sparkline`, `.cp-state-history`, `.cp-chart`) and the app's `.cp-mark`. It also reports an inline `--cp-icon-image` on an element with no `data-cp-icon`, or whose `url()` is not the URL the app's `createIcons` resolves for that glyph. An `<svg>` is one drawing, so its shapes are not reported again.
- `css`: a `<style>` element under `root`, a linked sheet or a dev server's injected `<style>` anywhere in the document whose file is neither ui's stylesheet nor in `styles`, and every adopted sheet, since ui adopts none.

`styles` lists the app's style entries as its build names them, such as `["/src/app.css"]`, resolved against the document. Never read them from the sheets already on the page, or an extra sheet becomes an entry. ui's stylesheet needs no entry when it is loaded from `node_modules`: imported from a script, whose `<style>` a dev server names by its path through `node_modules`, or linked on the page's own origin through `node_modules/@cplieger/ui/css/system.css`. A renamed or copied sheet, such as `/static/system.css` or a hashed build name, is an entry like any other, and a link from another origin is reported. `icons` is the option the app passes to [`createIcons`](../foundations/icons.md), `{ base }` or `{ url }`. With no `icons`, every `--cp-icon-image` is reported. A node's `where` is `tag:nth-child(n)` steps from its tree's root, continued into an open shadow root after ` >>> `. A closed shadow root is out of the check's reach.

```ts
it("draws the library screen with the design language only", () => {
  const screen = renderLibrary(document.body);
  expect(checkDOM(screen, { styles: ["/src/app.css"], icons: { base: "/icons/" } })).toEqual([]);
});
```

The served page is checked once more before any script runs, since ui's modules write inline properties an app's own markup may not. `authored: true` passes only the properties marked `"app"`:

```ts
const html = await readFile("static-src/index.html", "utf8");
const page = new DOMParser().parseFromString(html, "text/html");
expect(checkDOM(page, { authored: true, styles: ["/src/app.css"] })).toEqual([]);
```

## The eslint plugin, over every source

The checks above read what runs. An app's sources are read by [`@cplieger/ui/eslint`](../eslint/eslint.md), which reports a class, glyph, inline style, sheet or custom element in a branch no screen test renders. An app adds that page's preset to `eslint.config.js`. The app's page, `index.html`, is read by `checkDOM` with `authored: true`.

## checkCSS, on the app's stylesheet

`checkCSS(css, { glyphs })` reads the app's stylesheet source, as its bundler reads it, and passes only:

- `@import` of `@cplieger/ui/css/system`, by the package name or a path through `node_modules` on the page's own origin, and a leading `@charset`.
- A `:root` rule setting seeds in `SEED_PROPERTIES` to bare numbers ([colour](../design-colour.md#seeds)).
- A `[data-tone="<name>"]` rule for a tone of the app's own, any name but `accent`, `neutral`, `danger`, `warning` and `success`, setting only `--cp-tone-h` and `--cp-tone-c` to bare numbers ([tones](../design-colour.md#tones)).
- A `[data-cp-icon="<glyph>"]` rule for a glyph in `glyphs` that ui ships, setting only `--cp-icon-image` to a `url()` of the package's `icons/svg/<glyph>.svg` ([icons](../foundations/icons.md#with-no-script)).

Every other rule, at-rule or `!important` is a `css` finding, with the rule's selector or at-rule name as `where`. A brace, semicolon or comment opener inside a string or a comment is no structure. An attribute selector is read as the browser reads it, quoted or not and spaced or not.

## checkSeeds, on the app's colours

`checkSeeds(css)` reads the same stylesheet's `:root` seeds and `[data-tone]` rules and reports, as `seed` findings, every colour they draw outside sRGB or under its contrast floor, in the light and dark themes and in both contrast modes: each family's twelve steps, the header the brand draws (the accent's, unless the app sets a brand), and each tone of the app's own, its declarations read in source order whatever its selector's spelling. A seed the app leaves out takes ui's default. A seed that is no bare number is `checkCSS`'s finding, and the default stands for it here.

```ts
const css = await readFile("static-src/src/app.css", "utf8");
expect(checkCSS(css, { glyphs: ["telescope"] })).toEqual([]);
expect(checkSeeds(css)).toEqual([]);
```

## The lists

- `SYSTEM_CLASSES`: every class a selector of `css/system.css` names.
- `STYLE_PROPERTIES`: each property ui's modules write inline, marked `"ui"`, and each custom property the stylesheet reads and nothing in ui declares or writes, marked `"app"`: the ones an app may set.
- `SEED_PROPERTIES`: the seeds an app may set on `:root`.
- `ELEMENTS`: the custom elements ui defines, none today.
- `ICONS`: every glyph `icons/svg/` holds.

They are constants generated from the stylesheet and sources of each release, so the checks read no file and match the version installed.

## Tabs of a live screen

These helpers run in a browser test, in Chromium, Firefox and WebKit, and drive a screen that a live feed keeps current, opened in several tabs at once. They suit a page built on `@cplieger/sse/feed`, whose stream runs in one SharedWorker per browser:

```ts
import { expectRowsEqualFreshRead, heldRead, missFrame, openTabs, settle } from "@cplieger/ui/testing";

const tabs = await openTabs(2, "/items.html", { control: "/test/control/" });
await settle(tabs);
await missFrame(tabs, () => commitOnTheServer());
await expectRowsEqualFreshRead(tabs[0], "items", async (fetch) => {
  const answer = await fetch("/api/items");
  return answer.ok ? ((await answer.json()) as { rows: { key: string; value: string }[] }) : { refused: answer.status };
});
await tabs.close();
```

- `recordFeed(feed)` runs in the tab's page, not the test: the page calls it with the `Feed` that `@cplieger/sse/feed`'s `createFeed` returned, in the same task. It registers with the feed's `onDelivered` and copies each frame the feed delivered, its `type`, its cursor as `id` (spelled as `Last-Event-ID` sends it) and its `data`, for the tab's `frames()`. `onDelivered` is in `@cplieger/sse` 3.0.0-dev.6 and later.
- `openTabs(count, url, { sharedWorker, control })` opens `count` tabs of `url` as top-level pages the test page opens: each is its own window and session storage on the test page's cookie jar, as two browser tabs are. Each tab has its `index`, `window`, `document` and `close()`, which closes that tab alone, and records its traffic: `requests()` lists each request's method, path, query, request and response headers, status and body in order, with `inFlight` true until its whole answer has arrived. The stream request stays in `requests()` with `stream` true, in flight while it is open, and one SharedWorker stream is that one request on every tab. `frames()` lists each frame the tab's feed delivered, as its page's `recordFeed` recorded them, with `type`, `id`, `data` and `at`, the delivery time in Unix milliseconds. A closed tab keeps what it had. `sharedWorker: false` opens the tabs with SharedWorker absent, the feed's per-tab fallback. The handle's `open()` opens one more tab of the same page in the same session and answers it, without adding it to the handle. The handle's `close()` closes the tabs, waits for their workers to end and removes the recording service worker, so a page the origin opens later, another test file's included, runs without it. The next `openTabs` closes the previous tabs too. It fails, closing the tabs, when a tab's page answers an error status or is not answered within 5 s. Once answered, it waits for the page to load.
- `settle(tabs, { quietMs, timeoutMs })` waits until none of the given tabs has a request in flight or has sent, received or been delivered anything for `quietMs`, 200 by default. Another tab's traffic does not keep it waiting. A tab whose page calls `recordFeed` is busy until it has recorded a frame, since a feed opens its stream on its own once its page has loaded. After `timeoutMs`, 10000 by default, it fails naming each tab's in-flight requests and its last three frames.
- `heldRead(tab, { method, path }, during)` holds the answer to the tab's next matching request after the server has answered it, runs `during`, then delivers the answer. Frames keep flowing while it is held. The answer is delivered even when `during` throws. It fails when no request matches within 5 s.
- `missFrame(tabs, during)` has the test server hold its stream writes, runs `during`, then has the server end every stream response, so each feed sees its stream close and reconnects on its own. Within 10 s each open tab's first stream since the drop must carry, as `Last-Event-ID`, the last cursor that tab's own feed delivered, a shared stream counted once for all its tabs, and a `listening` frame must reach each of `tabs`. Then it waits for the tabs to settle. Before holding it waits up to 10 s for the server to log a stream and for each tab whose page calls `recordFeed` to record a frame, since a feed opens its stream on its own after its page loads, so it can run straight after `openTabs`. It drives the server through the `control` base URL `openTabs` was given. It fails before holding when a tab recorded no frame or the server has no open stream (a feed worker that ended with its tabs still open), and after when the server dropped no stream or withheld no event, a replacement carried another cursor, or a tab got no `listening`.
- `expectRowsEqualFreshRead(tab, collection, read)` calls `read` with a `fetch` that carries the tabs' cookies and `cache: "no-store"` whatever init `read` passes, resolves a relative URL against the tab's page, and goes around the recording. `read` answers `{ rows: [{ key, value }] }` or `{ refused: status }`. Once the read is done, the helper compares the rows with the rendered `[data-key]` elements the tab shows inside `[data-collection="<collection>"]`, each value the row's rendered text (`innerText`), a row that is not rendered not counting, and fails listing the duplicate keys, the missing keys, the extra keys and every value that differs. A refused read expects no rows.

### The test server's control

`missFrame` drives three calls the app's test server serves under the `control` base URL, every path relative to it:

- `POST hold` stops writing stream events, data and keepalives alike, to every open stream response, and answers `204` only once writes are paused. Events published while held are counted per connection, not written.
- `POST drop` ends every open stream response as a normal end of its body, not a reset, releases the hold, and answers `200` with `{ "withheld": 2, "dropped": ["c1"] }`: the number of `changed` events it did not write to the dropped responses since `hold`, and the ids of the connections it ended. A reconnect that sends `Last-Event-ID` gets the withheld events after its `sse:hello` and its `listening` frame.
- `GET connections` answers every stream response the server opened, in open order: `{ "connections": [{ "id": "c1", "opened": 1733443200000, "closed": null, "lastEventId": "9f2c4e1a7b3d5f60:3" }] }`. `id` is unique within the log, `opened` and `closed` are server times in Unix milliseconds, `closed` is `null` while the response is open, and `lastEventId` is the `Last-Event-ID` the request sent, or `null`.

### Serving the recorder

A service worker registered on the whole origin records and holds the traffic, since the feed's stream runs in a SharedWorker that no patch of a page's `fetch` reaches. The test page itself stays outside it. The test server must allow that scope with a `Service-Worker-Allowed: /` header, and Vite must serve the worker from ui's own folder, which pre-bundling ui would move:

```ts
// vitest.config.ts
export default defineConfig({
  server: { headers: { "Service-Worker-Allowed": "/" } },
  optimizeDeps: { exclude: ["@cplieger/ui"] },
  test: { browser: { enabled: true /* … */ } },
});
```
