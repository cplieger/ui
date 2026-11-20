# testing

`@cplieger/ui/testing`

Checks for an app's own tests that its screens are drawn with the design language only: the stylesheet's classes, the inline properties, elements, glyphs and drawings the library writes, the app's own mark, and no stylesheet of the app's own beyond its seeds, tones and glyphs, with no embedded frame and no read of another window. Each check returns a list of findings, empty when the screen, source or sheet passes, so a test asserts it equals `[]`.

```ts
import { checkCSS, checkDOM, checkSource } from "@cplieger/ui/testing";
```

A finding is `{ rule, where, detail }`. `rule` is `class`, `style`, `element`, `css`, `icon`, `window` or `syntax`. `where` is a node's selector, a `path:line`, a `path` or a rule's selector, and `detail` says what was found.

## checkDOM, on a rendered screen

`checkDOM(root, { styles })` walks `root` and every open shadow root under it, then the sheets of its document and of those shadow roots. It reports:

- `class`: a class the stylesheet does not draw. A `language-<tag>` class on a `<code>` element, the mark the [HTML spec](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-code-element) gives a code element's language and the one the [markdown](../content/markdown.md) renderer writes, passes; on any other element it is reported.
- `style`: an inline property outside `STYLE_PROPERTIES`. A listed shorthand covers the longhands the running engine expands it to, so the library's `inset` passes its `top` and `left`.
- `element`: a custom element, or an `is=` name, outside `ELEMENTS`, and an `iframe`, `frame`, `object`, `embed` or `fencedframe`, whose document the check does not walk into.
- `icon`: a `data-cp-icon` outside `ICONS`; an inline `--cp-icon-image` on an element with no `data-cp-icon`, or whose image is not that glyph's file; and an `<svg>` or an image showing an SVG file that the library did not draw and that is not inside the app's `.cp-mark`. An image is an `<img>` by its `src` or any `srcset` candidate, a `<picture>`'s `<source>` by its `type="image/svg+xml"` or a `srcset` candidate, and an `<input type="image">` by its `src`. A `srcset` is read as the [HTML srcset parser](https://html.spec.whatwg.org/multipage/images.html#parse-a-srcset-attribute) reads it: a candidate's URL runs to the next HTML whitespace (tab, LF, FF, CR or space), so `/a.png<NBSP>/a.svg` is one URL, and a candidate whose descriptors the parser drops, such as `1X`, `0w`, `-1x` or `1x 2x`, shows nothing and is not read. No engine parses a `<source>`'s `type` as a MIME type: each trims its ends and the text before a `;` by its own set of spaces, Chromium's adding VT and Unicode spaces such as U+3000, and Firefox also trims around the `/`. So the check reports a source whose `type` any of the three reads as `image/svg+xml`, in any case and with any parameters, whichever engine runs it. A data URL shows an SVG file when the [fetch standard's data URL processor](https://fetch.spec.whatwg.org/#data-url-processor) reads its type as `image/svg+xml`, with or without `;base64`; the type is not percent-decoded, so `data:image%2Fsvg+xml,…` is no SVG, and the URL's tabs and newlines are dropped first, as the [URL parser](https://url.spec.whatwg.org/#concept-basic-url-parser) drops them. An app's drawing is reported once, and its shapes not again; inside the library's drawing an `<image>` or `<use>` pulling in an SVG file is reported. Of an inline `--cp-icon-image` the check reads only the file name of its one `url()`, so the image passes as `<glyph>.svg` or as `<glyph>-<hash>.svg`, the hash a bundler's 8 or more letters, digits, `-` or `_`, whatever folder serves it. A longer glyph's file, such as `zap-off.svg` on `zap`, a data URL or any other value is reported. Inside any `<svg>`, a `<style>` is still `css`, and a `foreignObject`'s HTML is checked like the rest of the page.
- `css`: a `<style>` element under `root` or one of its open shadow roots (pass the document to include the head), a linked sheet whose URL is not in `styles`, a sheet one of those entries imports from outside them, named by its URL resolved against the importing sheet's, or as written when it does not parse, and an adopted sheet the library did not construct. A strict `style-src` blocks no sheet built through the CSSOM, as [MDN's `style-src` page](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src) notes, so the check reads the sheets themselves.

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

`checkSource(path, text, { stylesheet })` reads one TypeScript source as tokens, with no parser package and no type checker, so it finds a class in a branch no screen test renders. It first blanks the source's types with Node's [`stripTypeScriptTypes`](https://nodejs.org/api/module.html#modulestriptypescripttypescode-options) in its `strip` mode, which keeps every line, so a TypeScript source needs Node 22.13 or later on the 22 line, or 23.2 or later. In a runtime whose `node:module` has no `stripTypeScriptTypes`, a browser or Bun among them, a source throws a `TypeError`, while an `.html` page reads anywhere. Node's warning that the stripper is experimental is not printed for that call; every other warning is. A source the stripper refuses is one `syntax` finding, on the source's line where Node places the refusal (see `where` below), with Node's reason in its detail and nothing else read. It refuses syntax that needs code emitted, such as an `enum`, a `namespace`, a constructor's parameter property or an angle-bracket assertion `<T>x`, which TypeScript's [`erasableSyntaxOnly`](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly) option also refuses, and a source that is no program to it, among them a few `tsc` parses, such as an overload whose head breaks before its `<` or `is`, and a few sources that run, such as an arrow function followed by a regex statement on the next line. The JavaScript left is read as [ECMAScript's](https://tc39.es/ecma262/#sec-ecmascript-language-lexical-grammar) tokens: a string ends only at its quote or at a raw LF or CR, so an LS or PS inside it is its text, and a backslash before a line end, CRLF read as one, continues it; a `/` divides or opens a regex as the grammar places it, so `x = {} / 2` divides. A regex ends at its closing `/` or at a line end, which a backslash never escapes ([ECMAScript](https://tc39.es/ecma262/#prod-RegularExpressionBackslashSequence)), so the line after an unclosed regex is read as code. These tokens are compared with the TypeScript scanner's over generated programs, every literal of the library's tests and every `.ts` file of its own source as written, which its formatter holds to the repository's width, and as the formatter writes it at 40 columns, each stripped first. No input is skipped: a test literal the stripper refuses is compared as written when V8 compiles it, and every other refused literal, such as a finding's expected text, and every refused generated program, about 8 in 100, must be one `syntax` finding. A generated corpus of function return types, each in four heads and laid out by prettier at both widths, must report the class writes after the head; so must the same return types broken by hand at every gap between two tokens: of those inputs, `tsc` parses 1680, of which 1652 report both writes and 28, each broken before a `<` or `is`, are one `syntax` finding. It follows each value through the file's own names: a `const`, `let` or `var` and each later `=`, `||=`, `??=` or `&&=` to it, a parameter's default, and the items of an array a `for…of` walks. A `let` or `const` belongs to its block, so a parameter or an inner name that shadows an outer one is its own name. A `var` belongs to its function, or to the file, so it is read after its block or loop and from code above its declaration, and two declarations of it are one name.

Beside strings, the values it follows are the window, which it also knows as `self`, `globalThis`, `document.defaultView` and chains such as `window.window`; the document; `navigator` and `crypto`; and an element's `style`, `attributeStyleMap`, `classList` and `dataset`. So `const s = el.style; s.left = "0px"`, `const { classList } = el`, `const n = navigator as Navigator & { … }`, `let w; w = window` and `const o = window.open; o(url)` are each read as the direct spelling. `x["name"]` is read as `x.name`, and a key in brackets as each string it can hold. A class, glyph or property name is read as each string it can be, escapes decoded, and a name in code with its `\u` escapes decoded, as the language reads [identifier names](https://tc39.es/ecma262/#sec-identifier-names), so `n.cl\u0061ssName` is `n.className`.

A method is a value too: `setAttribute`, `classList.add`, `style.setProperty`, `Object.assign`, `Reflect.set`, `el`, `icon` and the rest are read however they are reached, held in a name (`const set = n.setAttribute`), through a namespace import (`dom.el`) or an alias, and called directly, through `.call` or `.apply`, as a bound function with its bound arguments first, or through `Reflect.apply`. A spread of an array the file builds passes its items as arguments. `Reflect.set(o, key, v)` is read as `o[key] = v` and `Reflect.get(o, key)` as `o[key]`. A `classList` write, `n.classList = "…"` or `Object.assign(n.classList, { value })`, sets the class list's `value`, as the [DOM's `[PutForwards=value]`](https://dom.spec.whatwg.org/#dom-element-classlist) makes it. `Object.defineProperty`, `Reflect.defineProperty` and `Object.defineProperties` run no setter, so a `className` or `style` defined on an element writes no class or style; only a dataset's own setter runs for a defined property ([WebIDL](https://webidl.spec.whatwg.org/#legacy-platform-object-defineownproperty)), so a `cpIcon` defined on a dataset with a `value` is read.

Arrays and objects hold these values too, an array by position and an object by name. An object's member is read by its name, dotted or in brackets, by a number, or by a constant or a union of strings; a key it cannot know reads every member, so `TABLE[state].css` holds each record's `css`. An array's element is read by its index, and every element when the index is unknown or the array holds a spread of unknown length. Every destructuring form, in a declaration, a parameter or an assignment such as `[a, b] = pair` or `({ k: a } = o)`, reads its names out of the value it takes: object and array patterns, nested, renamed, past a hole, and an object's or array's rest. A default (`{ className = "app-x" } = {}`, `function f(w = window)`) is a second value the name can hold.

An expression holds what each branch of `?:`, `||` and `??` holds, the last operand of `&&`, and what is inside parentheses, `as`, `satisfies`, `!` and `await`. A value held by a name imported from another file, passed as a parameter with no default, returned by a function or method or built by any other operator, such as `"cp-" + kind` or `` `cp-${kind}` ``, is unknown here and left to `checkDOM`, which sees what the screen renders. An unknown value is never a finding, and neither is a member the object does not have, such as `constructor`.

A `path` ending in `.html` is read as the app's page instead, in the states of the [HTML tokenizer](https://html.spec.whatwg.org/multipage/parsing.html#tokenization). Its markup gives `class=`, `style=`, `data-cp-icon=` and `<style>`, attribute names in any case, and values with numeric character references and `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` and `&nbsp;` decoded. Its whitespace is HTML's, tab, LF, FF, CR and space ([ASCII whitespace](https://infra.spec.whatwg.org/#ascii-whitespace)), in a page and in a source's markup alike: it splits a `class` into classes and ends a tag name, an attribute name and an unquoted value, and any other space, such as an NBSP or U+3000, belongs to the name or value it sits in, so `class=cp-stack<NBSP>app-a` is one class and is reported. A page is read as the tokenizer reads it: a tag and attribute name is lowercased in ASCII only, an attribute's name may start with `=` and hold `"`, `'` and `<`, a backslash escapes no quote, a repeated attribute is dropped as the first one wins, an end tag's attributes set nothing, a tag the end of the page cuts off is no tag, and the text after `<plaintext>` holds no markup. A comment runs from `<!--` to its end only in markup, and a `<!--` inside an attribute value or a `<script>`, `<style>`, `<textarea>`, `<title>` or other raw-text element's text is that text. A `<script>` with no `src` whose `type` is empty, `module` or a [JavaScript MIME type](https://mimesniff.spec.whatwg.org/#javascript-mime-type) is read as a source, a `text/html`, `text/template` or `text/x-template` one as markup, and any other, such as `application/json` or `importmap`, not at all; the `type` is read with its HTML whitespace trimmed and in any ASCII case, so `<NBSP>module` is no script. A classic script reads `<!--`, and `-->` at a line's start, as a line comment, as [ECMAScript's HTML-like comments](https://tc39.es/ecma262/#sec-html-like-comments) do; a module script does not. A script ends at its first `</script>` outside the [double-escaped state](https://html.spec.whatwg.org/multipage/parsing.html#script-data-double-escaped-state), which a `<script` after `<!--` enters: in `<script><!--<script></script>…</script>`, the first `</script>` leaves that state and the text after it is still the script. Every finding in a script is placed on the page's own line numbers.

Each `on*` attribute's value is read as a classic script, once, in a page and in the markup of a source's strings and templates alike, with its character references decoded. In a template, a `${…}` hole in a handler is unknown and the text around it is read.

It reads the app's shipped sources and its page, the code that draws its screens. Leave its tests and test helpers out, as the example's filter does with `.test.ts` files and a `test-helpers` folder: a helper that reads `window.top` to drive a test is reported like a screen's code. It reports:

- `class`: a class outside the stylesheet written to `class=` in markup, `className` (by `=`, `+=`, `||=`, `??=`, `&&=` or `Object.assign(el, { className })`), `classList.add`, `toggle` or `replace`, `classList.value`, `setAttribute("class", …)` or `setAttributeNS(ns, "class", …)` with the name in any case, or a `class` or `className` key of an `el(` call's attributes. An `el(` key other than `className` is an attribute name, so it is read in any case, as `setAttribute` lowercases it. In a template, the names around an interpolation are read and the interpolation is not, unless it is a whole name. A `language-<tag>` class passes on a `code` element, or where the source does not name the element.
- `style`: a `style=` or a `<style>` element in markup, a `style` key of an `el(` call's attributes or of an `Object.assign` onto an element, a `cssText` write or a `style =` assignment, which sets `cssText`, `setAttribute("style", …)` or `setAttributeNS(ns, "style", …)`, `new CSSStyleSheet`, a call of `insertRule`, the older `addRule` or `replaceSync`, or `replace` on a constructed sheet, `document.createElement("style")` or `createElementNS(ns, "style")`, and any other inline write (`style.setProperty`, `style.<name> =`, `Object.assign(x.style, …)`, `attributeStyleMap.set`) unless it sets a custom property in `STYLE_PROPERTIES`, such as the `--cp-track-at` a [track](../design-components.md) reads. A copy of a declaration the library wrote, `for (const name of a.style) b.style.setProperty(name, a.style.getPropertyValue(name))`, with or without `a.style.getPropertyPriority(name)` as its priority, writes nothing new and passes.
- `element`: a `customElements.define` call.
- `icon`: a glyph outside `ICONS`: `data-cp-icon=` in markup, `setAttribute("data-cp-icon", …)` or its `setAttributeNS` form, a `data-cp-icon` key of an `el(` call, a `dataset.cpIcon` write or a `cpIcon` key of an `Object.assign` onto a dataset, or the first argument of `icon(` or `.icon(`. Any write of `--cp-icon-image` is an `icon` finding too, as in `checkDOM`: a glyph's image comes from its `data-cp-icon`. An inline `<svg>` is left to `checkDOM`, which sees where it is drawn.
- `css`: an import of a stylesheet other than `@cplieger/ui/css/system` and the app's style entry. The imports read are `import "…"`, an `import` or `export … from "…"` clause, an `import(…)` and an `import.meta.glob(…)`. An `import(…)` takes a string, a template, a `+` chain of strings and other operands, a `.concat` call on a string, as `.concat(…)` or `.concat?.(…)`, or a name or member holding one, through each branch of `?:`, `||` and `??`, parentheses, `await` and assignments, as values are followed above: `import(dark ? "./d.css" : "./l.css")` imports both. Each `${…}` of a template, and each operand of a `+` chain or argument of a `.concat` call that is not a string or template, is read as any text, even when it holds a constant, since bundlers glob such an import, [Rollup's dynamic-import-vars](https://github.com/rollup/plugins/tree/master/packages/dynamic-import-vars#how-it-works) each form and [esbuild](https://esbuild.github.io/api/#glob) a template or a `+` chain; so `./themes/${n}.css` and `./a.css?v=${n}` name a stylesheet, and the finding quotes the specifier with each such part written `${…}`. A specifier whose extension sits in a hole, such as `./a.${ext}` or `./locales/${lang}`, is read as a script: no reading of the text can tell which files the hole names, and esbuild bundles each file it can reach there. An [`import.meta.glob`](https://vite.dev/guide/features.html#glob-import) of a string, a name holding one or an array reads each include pattern, a pattern starting `!` only excluding; a pattern names stylesheets when one of its brace alternatives can match a sheet's file: it ends in a stylesheet's extension, as below, or the extension of its last segment, the text after that segment's last `.` or the whole segment when it has no `.`, holds a `*`, `?`, `[`, `(` or `\`, the [glob features](https://github.com/micromatch/picomatch#globbing-features) that can spell an extension. So `./*.{css,ts}`, `./s/*`, `./s/**`, `./s/*.c*` and `./s/*.?ss` each name stylesheets, and `./s/*.ts`, `./s/**/*.json` and `./s/*.{ts,js}` pass. Its finding, `imports the sheets matching <pattern>`, is on the line of its `import`. The compiler erases `import type`, `export type`, a clause whose every name carries the inline `type` modifier (`import { type X } from "…"`, `export { type X } from "…"`), an empty clause (`import {} from "…"`) and a type such as `typeof import("…")`, so these pass; a clause mixing a type and a value, such as `{ type X, y }`, is read. An import whose binding the file never reads is still read, though the compiler drops it. A specifier is a stylesheet when its file, with any `?` query or `#` fragment cut, ends in one of the extensions [Vite bundles as CSS](https://github.com/vitejs/vite/blob/main/packages/vite/src/node/constants.ts) (`CSS_LANGS_RE`: `.css`, `.less`, `.sass`, `.scss`, `.styl`, `.stylus`, `.pcss`, `.postcss`, `.sss`), or is under ui's `css/`. The system import passes as `@cplieger/ui/css/system` or `@cplieger/ui/css/system.css`, or as a path to that file inside `node_modules`, with no query. `stylesheet` names the entry as a path from the same root as `path`, and a `./`, `../` or `/` import that resolves to it with no query or fragment passes; a specifier that is no URL, such as `//a b.css`, resolves to nothing and is read by its text. With no `stylesheet` set, only the system import passes, so an app whose modules import its entry names it. A page's module script is read like a source; a `<link>` is no import, and `checkDOM`'s `styles` checks it.
- `window`: a read of another window: `parent`, `top`, `opener` or `frameElement` on the window, however it is spelled, a bare `frameElement`, a call of `open` on the window, `.call`, `.apply` and a called `.bind` included, and `document.open` with three arguments or a spread of unknown length. `document.open()` and `document.open(type, replace)` open the document for writing, and only the three-argument form opens a window ([HTML](https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-open-window)), so those pass. A test such as `if (window.open)` calls nothing and passes. A bare `top`, `parent` or `open` is not read, since only the program's types tell those from a local name. A class field, method or accessor, or an object method, named `frameElement` is a property name and passes, as a `frameElement:` key does.
- `syntax`: a TypeScript source Node's type stripper refuses, as above, its `where` its line as below, or the `path` alone when Node names none.

`where` is `path:line`. A source's lines end at CRLF, CR, LF, LS and PS, as [ECMAScript](https://tc39.es/ecma262/#sec-line-terminators) counts them, and a page's at CRLF, CR and LF, as [HTML](https://html.spec.whatwg.org/multipage/parsing.html#preprocessing-the-input-stream) does. A `syntax` finding is placed on the same lines: Node names the refusal's line counting CRLF, CR and LF only, and each LS or PS on that line before the refusal moves it one line down. An LS or PS the stripper reads inside a regex leaves the finding on Node's line, since ECMAScript ends the regex there unclosed. Placing a refusal strips the source again once or twice for each LS or PS on its line. A Node test runs it over the app's sources and its page, naming the style entry they import:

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
    [...sources, "index.html"].map(async (f) =>
      checkSource(f, await readFile(join(root, f), "utf8"), { stylesheet: "src/app.css" }),
    ),
  );
  expect(found.flat()).toEqual([]);
});
```

## checkCSS, on the app's stylesheet

`checkCSS(css, { glyphs, system })` reads the app's stylesheet and passes only:

- `@import` of `@cplieger/ui/css/system`.
- A `:root` rule setting the seeds in `SEED_PROPERTIES` to bare numbers ([colour](../design-colour.md#seeds)).
- A `[data-tone="<name>"]` rule for a tone of the app's own, any name but `accent`, `neutral`, `danger`, `warning` and `success`, setting only `--cp-tone-h` and `--cp-tone-c` to bare numbers ([tones](../design-colour.md#tones)).
- A `[data-cp-icon="<glyph>"]` rule for a glyph in `glyphs`, setting only `--cp-icon-image` to a `url()` of the glyph's file ([icons](../foundations/icons.md#with-no-script)).

Every other rule, at-rule or `!important` is a `css` finding, with the rule's selector or at-rule name as `where`. A leading `@charset` names the sheet's encoding and is no rule, so it passes. The sheet and `system` lose a leading byte order mark, U+FEFF, as [decoding](https://encoding.spec.whatwg.org/#decode) a sheet drops it, and are then preprocessed as [CSS Syntax 3 section 3.3](https://www.w3.org/TR/css-syntax-3/#input-preprocessing) reads a sheet: CRLF, CR and FF become LF, and NUL and a lone surrogate become U+FFFD. A `where` quotes that text, with each run of [CSS whitespace](https://www.w3.org/TR/css-syntax-3/#whitespace), tab, LF and space, read as one space; any other space, such as an NBSP, is quoted as written, and a selector it starts is no `:root`. The sheet is then read in the states of the [CSS tokenizer](https://www.w3.org/TR/css-syntax-3/#tokenization): a `/*` inside a string or an unquoted `url()` opens no comment, an escaped quote does not end its string while a newline does, an escape reads as the code point it names, so `\55RL(` opens a `url()` as `url(` does, `<!--` and `-->` are each one token, so a `url(` right after one is still a `url()`, and a `}` outside any block starts the next rule's selector, so no text hides the rules after it.

Check the style entry the build ships, with `system` set to `css/system.css` built alone by the same bundler with the entry's targets. The entry holds what every sheet the app's modules import brings, so a second sheet's rules are found there. A bundler with engine targets rewrites the system stylesheet, adding prefixed twins of some declarations or reordering rules, so the entry never holds the installed file's text; one bundler at one set of targets writes the same text both times. The entry must start with exactly the rules of `system`, each selector or at-rule and its body compared as text, with comments read as a space and a leading `@charset` skipped. The first rule that differs, or the end of an entry holding only part of them, is one finding, `rule <n> is not the system stylesheet's`, and the rest is not read. After them come the rules above, and a glyph's `url()` passes by its file name, as `checkDOM` reads an inline `--cp-icon-image`: `<glyph>.svg` or `<glyph>-<hash>.svg`, whatever folder serves it. An unquoted `url()` holding a backslash before a newline is a [bad url](https://www.w3.org/TR/css-syntax-3/#consume-url-token) that CSS drops, so it draws no glyph and is a finding.

With webbundle, the entry is the Style entry that `bundle.json` lists by name in the build's `Out`, and webbundle's `cmd/style` prints a file under `Src` built as a Style entry is, at the webbundle version the app's `go.mod` pins. This test runs from `Src`, and `OUT` is the build's `Out` from there:

```ts
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { checkCSS } from "@cplieger/ui/testing";

const OUT = "../static";

interface Bundle {
  readonly entries: readonly { readonly name: string; readonly kind: string; readonly path: string }[];
}

it("ships the system stylesheet, its seeds, tones and glyphs only", async () => {
  const bundle = JSON.parse(await readFile(join(OUT, "bundle.json"), "utf8")) as Bundle;
  const entry = bundle.entries.find((e) => e.kind === "style" && e.name === "app");
  expect(entry).toBeDefined();
  const css = await readFile(join(OUT, entry?.path ?? ""), "utf8");
  const { stdout: system } = await promisify(execFile)("go", [
    "run",
    "github.com/cplieger/go/webbundle/cmd/style",
    "-src",
    ".",
    "node_modules/@cplieger/ui/css/system.css",
  ]);
  expect(checkCSS(css, { glyphs: ["telescope"], system })).toEqual([]);
});
```

With another bundler, build `@cplieger/ui/css/system` alone through the config and targets that build the entry, and pass its output as `system`.

With no `system`, `css` is the app's stylesheet source, as its bundler reads it: a glyph's `url()` must name the package's own `icons/svg/<glyph>.svg`, which the bundler resolves.

## The lists

- `SYSTEM_CLASSES`: every class a selector of `css/system.css` names.
- `STYLE_PROPERTIES`: every property the library's modules write inline except `all`, which covers every property, and the custom properties the stylesheet reads and never declares, for an app to set: `--cp-track-at`, `--cp-sticky-top`, `--cp-list-h` and `--cp-qr-size`. A property the stylesheet declares in any rule, such as `--cp-truncate-w`, is the library's own.
- `SEED_PROPERTIES`: the twelve seeds, `-h` and `-c` of accent, neutral, brand, danger, warning and success.
- `ELEMENTS`: the custom elements the library defines, none today.
- `ICONS`: every glyph the package ships in `icons/svg/`.

They are constants generated with each release from its stylesheet and sources, so the checks read no file and match the version installed.
