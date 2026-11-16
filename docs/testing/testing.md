# testing

`@cplieger/ui/testing`

Checks for an app's own tests that its screens are drawn with the design language only: the stylesheet's classes, the inline properties and elements the library writes, and no stylesheet of the app's own beyond its seeds, tones and glyphs. Each check returns a list of findings, empty when the screen, source or sheet passes, so a test asserts it equals `[]`.

```ts
import { checkCSS, checkDOM, checkSource } from "@cplieger/ui/testing";
```

A finding is `{ rule, where, detail }`. `rule` is `class`, `style`, `element` or `css`. `where` is a node's selector, a `path:line` or a rule's selector, and `detail` says what was found.

## checkDOM, on a rendered screen

`checkDOM(root, { styles })` walks `root` and every open shadow root under it, then the sheets of its document and of those shadow roots. It reports:

- `class`: a class the stylesheet does not draw.
- `style`: an inline property outside `STYLE_PROPERTIES`. A listed shorthand covers the longhands the running engine expands it to, so the library's `inset` passes its `top` and `left`.
- `element`: a custom element, or an `is=` name, outside `ELEMENTS`.
- `css`: a `<style>` element wherever it stands, a linked sheet whose URL is not in `styles`, a sheet one of those entries imports from outside them, and an adopted sheet the library did not construct. A strict `style-src` blocks no sheet built through the CSSOM, as [MDN's `style-src` page](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src) notes, so the check reads the sheets themselves.

`styles` lists the bundle's style entry URLs; relative URLs resolve against the document. A node's `where` is a selector from its document, each step `tag:nth-child(n)`, and it continues into an open shadow root after ` >>> `.

It runs in Chromium, Firefox and WebKit, and in a DOM emulation that implements the CSSOM. In a browser test, take the sheets the test page links before the screen renders as `styles`, and pass the screen's own element as `root`, so the runner's own `<style>` in the head is left out:

```ts
let styles: string[] = [];

beforeAll(() => {
  styles = [...document.styleSheets].flatMap((s) => (s.href === null ? [] : [s.href]));
});

it("draws the library screen with the design language only", () => {
  const screen = renderLibrary(document.body);
  expect(checkDOM(screen, { styles })).toEqual([]);
});
```

## checkSource, over every source

`checkSource(path, text)` reads one TypeScript source as text, with no parser, so it finds a class in a branch no screen test renders. A `path` ending in `.html` is read as the app's page instead, for the `class=`, `style=` and `<style>` in its markup. It skips comments and reports:

- `class`: a class outside the stylesheet in a string written to `class=` in markup, `className`, `classList.add`, `toggle` or `replace`, `setAttribute("class", …)`, or a `class` or `className` key of an `el(` call's attributes. A class built at run time, such as `` `cp-${kind}` ``, is left to `checkDOM`.
- `style`: a `style=` or a `<style>` element in markup, a `style` key of an `el(` call's attributes, a `cssText` write, `setAttribute("style", …)`, `new CSSStyleSheet`, `insertRule`, `document.createElement("style")`, and any other inline write (`style.setProperty`, `style.<name> =`, `Object.assign(x.style, …)`) unless it sets a custom property in `STYLE_PROPERTIES`, such as the `--cp-track-at` a [track](../design-components.md) reads.
- `element`: a `customElements.define` call.

`where` is `path:line`. A Node test runs it over the app's sources and its page:

```ts
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { checkSource } from "@cplieger/ui/testing";

it("writes no class or style of its own", async () => {
  const root = "static-src/src";
  const files = (await readdir(root, { recursive: true })).filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".test.ts"),
  );
  const found = await Promise.all(
    files.map(async (f) => checkSource(f, await readFile(join(root, f), "utf8"))),
  );
  found.push(checkSource("index.html", await readFile("static-src/index.html", "utf8")));
  expect(found.flat()).toEqual([]);
});
```

## checkCSS, on the app's stylesheet

`checkCSS(css, { glyphs })` reads the app's own stylesheet source and passes only:

- `@import` of `@cplieger/ui/css/system`.
- A `:root` rule setting the seeds in `SEED_PROPERTIES` to bare numbers ([colour](../design-colour.md#seeds)).
- A `[data-tone="<name>"]` rule for a tone of the app's own, any name but `accent`, `neutral`, `danger`, `warning` and `success`, setting only `--cp-tone-h` and `--cp-tone-c` to bare numbers ([tones](../design-colour.md#tones)).
- A `[data-cp-icon="<glyph>"]` rule for a glyph in `glyphs`, setting only `--cp-icon-image` to a `url()` of the package's own `icons/svg/<glyph>.svg`, which the app's bundler resolves ([icons](../foundations/icons.md#with-no-script)).

Every other rule, at-rule or `!important` is a `css` finding, with the rule's selector or at-rule name as `where`.

```ts
expect(checkCSS(await readFile("static-src/app.css", "utf8"), { glyphs: ["telescope"] })).toEqual([]);
```

## The lists

- `SYSTEM_CLASSES`: every class a selector of `css/system.css` names.
- `STYLE_PROPERTIES`: every property the library's modules write inline except `all`, which covers every property, and the custom properties the stylesheet reads for an app to set: `--cp-track-at`, `--cp-sticky-top`, `--cp-list-h` and `--cp-truncate-w`.
- `SEED_PROPERTIES`: the twelve seeds, `-h` and `-c` of accent, neutral, brand, danger, warning and success.
- `ELEMENTS`: the custom elements the library defines, none today.

They are constants generated with each release from its stylesheet and sources, so the checks read no file and match the version installed.
