# eslint

`@cplieger/ui/eslint`

An [ESLint](https://eslint.org) plugin that reports where an app's source draws outside the design language: a class the stylesheet lacks, a glyph ui does not ship, an inline style, a stylesheet or custom element of the app's own, and a reach into another window. It reads ESLint's syntax tree, so a comment, a string that is no attribute, a destructuring pattern and a type member write nothing and pass. It finds a write in a branch no screen test renders; [checkDOM](../testing/testing.md#checkdom-on-a-rendered-screen) checks the rendered page.

ESLint 9 or later is an optional peer dependency, needed only by this subpath. The module is JavaScript, as Node loads no TypeScript from `node_modules`. Add the preset to `eslint.config.js`, over the app's shipped sources:

```js
import ui from "@cplieger/ui/eslint";

export default [
  // ...the app's own config
  { ...ui.configs.recommended, files: ["src/**/*.ts"], ignores: ["**/*.test.ts", "**/test-helpers/**"] },
];
```

`configs.recommended` turns every rule on as an error. Each rule is `@cplieger/ui/<name>`:

| Rule | Reports |
| --- | --- |
| `known-class` | a class outside the stylesheet written to `className`, a `className` or `class` key such as `el()`'s attributes take, `classList.add`, `remove`, `toggle` or `replace`, `setAttribute("class", …)` and `setAttributeNS(ns, "class", …)`, and a `class=` attribute in an HTML string |
| `known-icon` | a glyph outside ui's icons written to `dataset.cpIcon`, a `data-cp-icon` key, `setAttribute("data-cp-icon", …)`, and a `data-cp-icon=` attribute in an HTML string |
| `no-inline-style` | a write to `.style` or one of its members, `cssText` included, through a destructuring assignment too; `style.setProperty` and `style.removeProperty`; `Object.assign(x.style, …)`; an `attributeStyleMap` write; `setAttribute("style", …)`; a `style` key; and a `style=` attribute in an HTML string |
| `no-own-sheet` | `insertRule`, `new CSSStyleSheet` (off `window` too), a write to `adoptedStyleSheets`, `createElement("style")` and a `<style>` in an HTML string |
| `no-custom-element` | a `customElements.define` call |
| `no-other-window` | the globals `parent`, `top`, `opener`, `frameElement` and `open`, the same names read off or destructured from `window`, `self`, `globalThis` or a `defaultView`, and `document.open` with three arguments, which opens a window |

An attribute's name matches in any case, as HTML lower-cases it. A class or glyph must be one whole string or template literal, or a conditional whose arms are. A template's `${…}` that stands as a whole class, such as `${on ? "cp-mono" : ""}`, is read the same way; one that touches other text, such as `cp-${kind}`, is reported. Any other computed value, such as `"cp-" + kind` or a name, is reported, as the rule cannot read it. Render such a screen and leave its classes to `checkDOM`.

`style.setProperty` and `style.removeProperty` of a custom property ui documents for an app to set pass, such as the `--cp-track-at` a [track](../design-components.md) reads, but never `--cp-icon-image`, a glyph's image coming from its `data-cp-icon`. Reading `.style` passes, and so does a `style` option of `Intl`'s formats and of [relative-time](../data/relative-time.md) set to one of their words.

A local name that shadows a window global, such as a parameter named `top`, passes. The lists come from the stylesheet, sources and icons of each release, as [the testing lists](../testing/testing.md#the-lists) do.
