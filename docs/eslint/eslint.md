# eslint

`@cplieger/ui/eslint`

An [ESLint](https://eslint.org) plugin that reports where an app's source draws outside the design language. It reports a class the stylesheet lacks, a glyph ui does not ship, an inline style, and a stylesheet or custom element of the app's own.

It also reports the references to the deferred notification ask that its rule lists, since only two apps may use it.

For drawing, it reads the places a screen is built: JSX intrinsic elements, `document.createElement`, the element factory `el` imported from `@cplieger/reactive/dom` (under any local name), `className`, `classList`, `setAttribute` and `style` writes, the stylesheet APIs, and the markup given to `innerHTML`, `outerHTML`, `insertAdjacentHTML` or a tagged `html` template. Any other object or string, such as a formatter's `{ style: "short" }`, a `{ class: "economy" }` record or a `title` text, passes. It finds a write in a branch no screen test renders. [checkDOM](../testing/testing.md#checkdom-on-a-rendered-screen) checks the rendered page.

ESLint 9 or later is an optional peer dependency, needed only by this subpath. The module is JavaScript, as Node loads no TypeScript from `node_modules`. Add the preset to `eslint.config.js`, over the app's shipped sources, with the TypeScript parser and JSX on:

```js
import tseslint from "typescript-eslint";
import ui from "@cplieger/ui/eslint";

export default [
  // ...the app's own config
  {
    ...ui.configs.recommended,
    files: ["src/**/*.{ts,tsx,js,jsx}"],
    ignores: ["**/*.test.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
];
```

`configs.recommended` turns every rule on as an error. Each rule is `@cplieger/ui/<name>`:

| Rule | Reports |
| --- | --- |
| `known-class` | a class outside the stylesheet in a `class` or `className` attribute or prop, a `className` write, `classList.add`, `remove`, `toggle` or `replace`, and `setAttribute("class", …)`. A `language-<tag>` class passes on a `<code>` element, as `checkDOM` passes it |
| `known-icon` | a glyph outside ui's icons in a `data-cp-icon` attribute or prop, or written to `dataset.cpIcon` |
| `no-inline-style` | a `style` attribute or prop, a write to `.style` or one of its members, through a destructuring assignment too, `style.setProperty` and `style.removeProperty`, `Object.assign(x.style, …)`, and an `attributeStyleMap` write |
| `no-own-sheet` | a `<style>` element at any site, `new CSSStyleSheet`, `insertRule` and `replaceSync`, a write to `adoptedStyleSheets`, by index or `push` too, and a stylesheet imported, re-exported or `import()`ed, by a string, a template, a `+` chain of them or either arm of a conditional, its query and hash aside, other than `@cplieger/ui/css/…` and the entries named in the rule's `styles` option |
| `no-custom-element` | a `customElements.define` call, through a `const` alias too, and a hyphenated HTML tag outside ui's elements at any site |
| `ask-on-press` | a reference to [`@cplieger/ui/notifications-next-click`](../feedback/notifications-next-click.md), the deferred ask only the two exempt apps may use: an `import`, a bare side-effect one included, `export … from`, `export * from`, an `import()` of that literal or of a template with no `${…}`, a global `require` of it, and TypeScript's `import … = require(…)`. An `import type` or `export type` passes. An inline `{ type … }` list is reported, since a build may keep its module. A re-export through the app's own module is reported where it imports the subpath. An import map, a bundler alias or a computed specifier is out of its reach |

An attribute's name matches in any case, as HTML lower-cases it. A rule checks the values it can read without running the code: a string or template literal, a conditional's or logical operator's arms, `undefined` and `null`, and a name bound to a `const` of the same module that holds one of these. A template's `${…}` standing as a whole class is read the same way. A token that mixes text and `${…}`, such as `cp-${kind}`, or any other value, such as a spread, a parameter or a call, is left alone. Render such a screen and leave it to `checkDOM`, which reads every class and style the page ends with.

`style.setProperty` and `style.removeProperty` of a custom property ui documents for an app to set pass, such as the `--cp-qr-size` a [QR code](../media/qr.md) reads, but never `--cp-icon-image`, a glyph's image coming from its `data-cp-icon`. Reading `.style` passes.

An app that imports its own stylesheet from a module, to hold its seeds and logo, names it: `"@cplieger/ui/no-own-sheet": ["error", { styles: ["./app.css"] }]`, the specifier as the import names it, escapes decoded and each computed part written `${…}` around its source, as in `"./themes/${name}.css"`.

The lists come from the stylesheet, sources and icons of each release, as [the testing lists](../testing/testing.md#the-lists) do.
