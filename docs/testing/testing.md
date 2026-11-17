# testing

`@cplieger/ui/testing`

Checks for an app's own tests that its screens are drawn with the design language only: the stylesheet's classes, the inline properties, elements, glyphs and drawings the library writes, the app's own mark, and no stylesheet of the app's own beyond its seeds, tones and glyphs, with no embedded frame and no read of another window. Each check returns a list of findings, empty when the screen, source or sheet passes, so a test asserts it equals `[]`.

```ts
import { checkCSS, checkDOM, checkSource } from "@cplieger/ui/testing";
```

A finding is `{ rule, where, detail }`. `rule` is `class`, `style`, `element`, `css`, `icon` or `window`. `where` is a node's selector, a `path:line` or a rule's selector, and `detail` says what was found.

## checkDOM, on a rendered screen

`checkDOM(root, { styles })` walks `root` and every open shadow root under it, then the sheets of its document and of those shadow roots. It reports:

- `class`: a class the stylesheet does not draw. A `language-<tag>` class on a `<code>` element, the mark the [HTML spec](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-code-element) gives a code element's language and the one the [markdown](../content/markdown.md) renderer writes, passes; on any other element it is reported.
- `style`: an inline property outside `STYLE_PROPERTIES`. A listed shorthand covers the longhands the running engine expands it to, so the library's `inset` passes its `top` and `left`.
- `element`: a custom element, or an `is=` name, outside `ELEMENTS`, and an `iframe`, `frame`, `object`, `embed` or `fencedframe`, whose document the check does not walk into.
- `icon`: a `data-cp-icon` outside `ICONS`; an inline `--cp-icon-image` on an element with no `data-cp-icon`, or whose image is not that glyph's file; and an `<svg>` or an image showing an SVG file that the library did not draw and that is not inside the app's `.cp-mark`. An image is an `<img>` by its `src` or any `srcset` candidate, a `<picture>`'s `<source>` by its `type="image/svg+xml"` or a `srcset` candidate, and an `<input type="image">` by its `src`. An app's drawing is reported once, and its shapes not again; inside the library's drawing an `<image>` or `<use>` pulling in an SVG file is reported. Of an inline `--cp-icon-image` the check reads only the file name of its one `url()`, so the image passes as `<glyph>.svg` or as `<glyph>-<hash>.svg`, the hash a bundler's 8 or more letters, digits, `-` or `_`, whatever folder serves it. A longer glyph's file, such as `zap-off.svg` on `zap`, a data URL or any other value is reported. Inside any `<svg>`, a `<style>` is still `css`, and a `foreignObject`'s HTML is checked like the rest of the page.
- `css`: a `<style>` element under `root` or one of its open shadow roots (pass the document to include the head), a linked sheet whose URL is not in `styles`, a sheet one of those entries imports from outside them, and an adopted sheet the library did not construct. A strict `style-src` blocks no sheet built through the CSSOM, as [MDN's `style-src` page](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src) notes, so the check reads the sheets themselves.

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

In a Vite dev server, and so in a Vitest browser test, a stylesheet a module imports is a `<style>` in the head rather than a linked sheet, so a check of the document reports it. Passing the screen as `root` leaves those out. `styles` and the head are for the built page, which links the bundle's style entries at their stamped URLs: check the whole document there, served the way production serves it.

## checkSource, over every source

`checkSource(path, text)` reads one TypeScript source as tokens, with no parser package and no type checker, so it finds a class in a branch no screen test renders. It follows each value through the file's own names: a `const`, `let` or `var` and each later `=`, `||=`, `??=` or `&&=` to it, a destructured name, renamed or nested, and the items of an array a `for…of` walks, each in its block, so a parameter or an inner name that shadows an outer one is its own name. An expression holds what each branch of `?:`, `||` and `??` holds, the last operand of `&&`, and what is inside parentheses, `as`, `satisfies`, `!` and `await`. A value held by a name imported from another file, passed as a parameter, returned by a function or built by any other operator, such as `"cp-" + kind` or `` `cp-${kind}` ``, is unknown here and left to `checkDOM`, which sees what the screen renders.

Beside strings, the values it follows are the window, which it also knows as `self`, `globalThis`, `document.defaultView` and chains such as `window.window`; the document; `navigator` and `crypto`; and an element's `style`, `attributeStyleMap`, `classList` and `dataset`. So `const s = el.style; s.left = "0px"`, `const { classList } = el`, `const n = navigator as Navigator & { … }`, `let w; w = window` and `const o = window.open; o(url)` are each read as the direct spelling. `x["name"]` is read as `x.name`, and a key in brackets as the string it holds. A class, glyph or property name is read as each string it can be, escapes decoded.

A `path` ending in `.html` is read as the app's page instead, in the states of the [HTML tokenizer](https://html.spec.whatwg.org/multipage/parsing.html#tokenization). Its markup gives `class=`, `style=`, `data-cp-icon=` and `<style>`, attribute names in any case, and values with numeric character references and `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` and `&nbsp;` decoded. A comment runs from `<!--` to its end only in markup, and a `<!--` inside an attribute value or a `<script>`, `<style>`, `<textarea>`, `<title>` or other raw-text element's text is that text. A `<script>` with no `src` whose `type` is empty, `module` or a [JavaScript MIME type](https://mimesniff.spec.whatwg.org/#javascript-mime-type) is read as a source, a `text/html`, `text/template` or `text/x-template` one as markup, and any other, such as `application/json` or `importmap`, not at all. A classic script reads `<!--`, and `-->` at a line's start, as a line comment, as [ECMAScript's HTML-like comments](https://tc39.es/ecma262/#sec-html-like-comments) do; a module script does not. Each `on*` attribute's value is read as a source too, all on the page's line numbers.

It reads the app's shipped sources and its page, the code that draws its screens. Leave its tests and test helpers out, as the example's filter does with `.test.ts` files and a `test-helpers` folder: a helper that reads `window.top` to drive a test is reported like a screen's code. It reports:

- `class`: a class outside the stylesheet written to `class=` in markup, `className` (by `=`, `+=`, `||=`, `??=`, `&&=` or `Object.assign(el, { className })`), `classList.add`, `toggle` or `replace`, `classList.value`, `setAttribute("class", …)` or `setAttributeNS(ns, "class", …)` with the name in any case, or a `class` or `className` key of an `el(` call's attributes. In a template, the names around an interpolation are read and the interpolation is not, unless it is a whole name. A `language-<tag>` class passes on a `code` element, or where the source does not name the element.
- `style`: a `style=` or a `<style>` element in markup, a `style` key of an `el(` call's attributes, a `cssText` write or a `style =` assignment, which sets `cssText`, `setAttribute("style", …)` or `setAttributeNS(ns, "style", …)`, `new CSSStyleSheet`, a call of `insertRule`, the older `addRule` or `replaceSync`, or `replace` on a constructed sheet, `document.createElement("style")` or `createElementNS(ns, "style")`, and any other inline write (`style.setProperty`, `style.<name> =`, `Object.assign(x.style, …)`, `attributeStyleMap.set`) unless it sets a custom property in `STYLE_PROPERTIES`, such as the `--cp-track-at` a [track](../design-components.md) reads. `--cp-icon-image` is the exception: a glyph's image comes from its `data-cp-icon`, so an app's write of it is reported. A copy of a declaration the library wrote, `for (const name of a.style) b.style.setProperty(name, a.style.getPropertyValue(name))`, writes nothing new and passes.
- `element`: a `customElements.define` call.
- `icon`: a glyph outside `ICONS`: `data-cp-icon=` in markup, `setAttribute("data-cp-icon", …)` or its `setAttributeNS` form, a `data-cp-icon` key of an `el(` call, a `dataset.cpIcon` write, or the first argument of `icon(` or `.icon(`. An inline `<svg>` is left to `checkDOM`, which sees where it is drawn.
- `window`: a read of another window: `parent`, `top`, `opener` or `frameElement` on the window, however it is spelled, a bare `frameElement`, and a call of `open` on the window or the document, `.call`, `.apply` and a called `.bind` included. A test such as `if (window.open)` calls nothing and passes. A bare `top`, `parent` or `open` is not read, since only the program's types tell those from a local name.

`where` is `path:line`. A Node test runs it over the app's sources and its page:

```ts
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { checkSource } from "@cplieger/ui/testing";

it("writes no class or style of its own", async () => {
  const root = "static-src/src";
  const files = (await readdir(root, { recursive: true })).filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.includes("test-helpers"),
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
- `ICONS`: every glyph the package ships in `icons/svg/`.

They are constants generated with each release from its stylesheet and sources, so the checks read no file and match the version installed.
