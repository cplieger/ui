# eslint

`@cplieger/ui/eslint`

An [ESLint](https://eslint.org) plugin that reports where an app's source draws outside the design language, or asks for the notification permission away from the press that should make it: a class the stylesheet lacks, a glyph ui does not ship, an inline style, a stylesheet or custom element of the app's own, and a permission ask deferred past the press that should make it. For drawing, it reads the places a screen is built: JSX intrinsic elements, `document.createElement`, the element factory `el` imported from `@cplieger/reactive/dom` (under any local name), `className`, `classList`, `setAttribute` and `style` writes, the stylesheet APIs, and the markup given to `innerHTML`, `outerHTML`, `insertAdjacentHTML` or a tagged `html` template. Any other object or string, such as a formatter's `{ style: "short" }`, a `{ class: "economy" }` record or a `title` text, passes. It finds a write in a branch no screen test renders; [checkDOM](../testing/testing.md#checkdom-on-a-rendered-screen) checks the rendered page.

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
| `known-class` | a class outside the stylesheet in a `class` or `className` attribute or prop, a `className` write, `classList.add`, `remove`, `toggle` or `replace`, and `setAttribute("class", …)`; a `language-<tag>` class passes on a `<code>` element, as `checkDOM` passes it |
| `known-icon` | a glyph outside ui's icons in a `data-cp-icon` attribute or prop, or written to `dataset.cpIcon` |
| `no-inline-style` | a `style` attribute or prop; a write to `.style` or one of its members, through a destructuring assignment too; `style.setProperty` and `style.removeProperty`; `Object.assign(x.style, …)`; an `attributeStyleMap` write |
| `no-own-sheet` | a `<style>` element at any site; `new CSSStyleSheet`; `insertRule` and `replaceSync`; a write to `adoptedStyleSheets`, by index or `push` too; a stylesheet imported, re-exported or `import()`ed, by a string, a template, a `+` chain of them or either arm of a conditional, its query and hash aside, other than `@cplieger/ui/css/…` and the entries named in the rule's `styles` option |
| `no-custom-element` | a `customElements.define` call, through a `const` alias too, and a hyphenated HTML tag outside ui's elements at any site |
| `ask-on-press` | a call to [`askNotifications`](../feedback/notifications.md) from `@cplieger/ui/notifications`, imported under any local name, through a namespace or bound to a `const`, unless its options are absent or an object literal that leaves `when` out or sets it to the literal `"now"`; so `{ when: "next-click" }`, any other `when` value (a name, a `const` included, a parameter or a call), a spread and an options variable are reported. A call through the app's own re-export, a namespace bound to another name or destructured, a member named by a variable, a dynamic `import()`, `.call`, `.apply` or the function passed as a value is not recognised |

An attribute's name matches in any case, as HTML lower-cases it. A rule checks the values it can read without running the code: a string or template literal, a conditional's or logical operator's arms, `undefined` and `null`, and a name bound to a `const` of the same module that holds one of these. A template's `${…}` standing as a whole class is read the same way; a token that mixes text and `${…}`, such as `cp-${kind}`, or any other value, such as a spread, a parameter or a call, is left alone. Render such a screen and leave it to `checkDOM`, which reads every class and style the page ends with.

`style.setProperty` and `style.removeProperty` of a custom property ui documents for an app to set pass, such as the `--cp-qr-size` a [QR code](../media/qr.md) reads, but never `--cp-icon-image`, a glyph's image coming from its `data-cp-icon`. Reading `.style` passes.

An app that imports its own stylesheet from a module, to hold its seeds and logo, names it: `"@cplieger/ui/no-own-sheet": ["error", { styles: ["./app.css"] }]`, the specifier as the import names it, escapes decoded and each computed part written `${…}` around its source, as in `"./themes/${name}.css"`.

The lists come from the stylesheet, sources and icons of each release, as [the testing lists](../testing/testing.md#the-lists) do.
