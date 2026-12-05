import { Linter, RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import ui from "./eslint.js";

// The suite requires an expect() per test, and RuleTester asserts with node:assert.
const run = (fn: () => void) => () => {
  expect(fn).not.toThrow();
};
RuleTester.describe = describe;
RuleTester.it = (name: string, fn: () => void) => {
  it(name, run(fn));
};
RuleTester.itOnly = (name: string, fn: () => void) => {
  it.only(name, run(fn));
};

const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, ecmaVersion: "latest", sourceType: "module" },
});

const rule = (name: string) => {
  const found = ui.rules[name];
  if (found === undefined) {
    throw new Error(`no rule ${name}`);
  }
  return found;
};

const unknown = (name: string) => ({ messageId: "unknown", data: { name } });
const computed = (code: string) => ({ messageId: "computed", data: { code } });
const one = (messageId: string) => [{ messageId }];

// Patterns, type members and comments, which a source holds without writing.
const SHAPES = [
  "const { style } = node;",
  "for (const { style } of rows) {}",
  "for (const { style, id } in rows) use(style);",
  "const [{ style }] = arr;",
  "const [a, { style }] = arr;",
  "for (const [k, { style }] of entries) {}",
  'import { style } from "./x";',
  "function f({ style }, b) {}",
  "const g = ({ style }: Props) => style;",
  "function h({ style }): void {}",
  "const m = { draw({ style }): Node { return use(style); } };",
  "interface Props { style: string; className: string }",
  "interface Card extends Base { readonly style: Style }",
  "type P = { readonly style: Style };",
  "type Q = Base & { style: Style };",
  "type R = { part: { style: Style } };",
  "function k({ style }: { style: string }) {}",
  "function n(o?: { style: Style }) {}",
  "function r(): { style: Style } { return make(); }",
  "const s: { style: Style } = make();",
  "const { a }: { style: Style } = make();",
  "class Screen2 { style: Style; part: { style: Style } }",
  "const t = make<{ style: Style }>();",
  "const u = make() as { style: Style };",
  "const { className, dataset } = node;",
  '// node.className = "frame"; node.style.color = "red";',
  '/* node.classList.add("x"); customElements.define("x", X); */',
  'const re = /className = "x"; node.style.color = "red"/;',
  'const url = "https://example.org/?class=wide&style=x";',
  'const label = "style: none";',
  'el("div", { title: "{ style }" });',
  "class Screen {}",
];

tester.run("known-class", rule("known-class"), {
  valid: [
    ...SHAPES,
    'el("div", { className: "cp-app" });',
    'if (node.className === "cp-chip") {}',
    'node.classList.add("cp-feed", "cp-list-row");',
    'node.classList.toggle("cp-mono", kind === "path");',
    'node.classList.replace("cp-chip", "cp-badge");',
    'node.classList.remove("cp-mono");',
    'node.classList?.toggle("cp-mono", on);',
    'node.setAttribute("class", "cp");',
    "node.className = `cp-stack`;",
    'node.className = `cp-chip ${on ? "cp-mono" : ""}`;',
    'host.innerHTML = `<div class="cp ${a ? "cp-mono" : "cp-app"}">`;',
    'host.innerHTML = `<ul>${items.map((i) => `<li class="cp-list-row">${i}</li>`).join("")}</ul>`;',
    'el("div", { className: wide ? "cp-app" : "cp-stack" });',
    'el("div", { class: "cp-app" });',
    "host.innerHTML = `<div class=\"cp-stack\"><p class='cp-mono'>x</p></div>`;",
    'host.innerHTML = \'<html class="cp" lang="en">\';',
    'node.setAttribute("title", "wide");',
  ],
  invalid: [
    { code: 'el("div", { className: "frame" });', errors: [unknown("frame")] },
    {
      code: "node.className = `cp-chip ${tone} wide`;",
      errors: [unknown("wide"), computed("tone")],
    },
    { code: "node.className = `cp-chip-${tone}`;", errors: [computed("tone")] },
    { code: "node.className = `cp-${a}${b}`;", errors: [computed("a"), computed("b")] },
    { code: "node.className = `cp ${fn(x, y)}`;", errors: [computed("fn(x, y)")] },
    {
      code: 'node.className = `cp-chip ${on ? "cp-mono" : "wide"}`;',
      errors: [unknown("wide")],
    },
    {
      code: 'node.className = `cp-chip ${on ? `cp-${kind}` : ""}`;',
      errors: [computed("kind")],
    },
    { code: 'node.className += " wide";', errors: [unknown("wide")] },
    { code: 'const c = "wide";\nnode.className = c;', errors: [computed("c")] },
    { code: 'node["className"] = "wide";', errors: [unknown("wide")] },
    { code: 'el("div", { className: wide ? "cp-app" : "b" });', errors: [unknown("b")] },
    { code: 'node.className = "cp-app" + extra;', errors: [computed('"cp-app" + extra')] },
    {
      code: 'node.className = "cp-app"\n  + " layout";',
      errors: [computed('"cp-app" + " layout"')],
    },
    { code: 'node.className = "cp-app"\n  ? a : b;', errors: [computed("a"), computed("b")] },
    { code: "node.classList.add(name);", errors: [computed("name")] },
    { code: 'node.classList.add("cp-app", name);', errors: [computed("name")] },
    { code: "node.classList.toggle(name, on);", errors: [computed("name")] },
    { code: 'node.classList.toggle("open", on);', errors: [unknown("open")] },
    { code: 'node.classList.replace("cp-chip", "chip");', errors: [unknown("chip")] },
    { code: 'node.classList.remove("open");', errors: [unknown("open")] },
    { code: 'node.classList?.add("layout");', errors: [unknown("layout")] },
    { code: 'node.setAttribute("class", "cp-app shell");', errors: [unknown("shell")] },
    { code: 'node.setAttribute("class", name);', errors: [computed("name")] },
    { code: 'node.setAttribute("CLASS", "shell");', errors: [unknown("shell")] },
    { code: 'node.setAttribute(`class`, "shell");', errors: [unknown("shell")] },
    { code: 'node.setAttributeNS(null, "class", "shell");', errors: [unknown("shell")] },
    { code: 'el("div", { class: "layout" });', errors: [unknown("layout")] },
    { code: 'el("div", { "class": "layout" });', errors: [unknown("layout")] },
    { code: 'el("div", { ["className"]: "layout" });', errors: [unknown("layout")] },
    { code: 'host.innerHTML = `<div class="layout">`;', errors: [unknown("layout")] },
    { code: "host.innerHTML = '<div CLASS=\"layout\">';", errors: [unknown("layout")] },
    { code: 'host.innerHTML = "<div class=layout>";', errors: [unknown("layout")] },
    { code: 'host.innerHTML = `<div class="cp-${kind}">`;', errors: [computed("kind")] },
    // U+E000 starts the Private Use Area icon fonts map glyphs into.
    { code: 'node.className = "\\uE0000\\uE001";', errors: [unknown("\uFFFD0\uE001")] },
    {
      code: "node.className = `\\uE0003\\uE001 ${x}`;",
      errors: [unknown("\uFFFD3\uE001"), computed("x")],
    },
    {
      code: "host.innerHTML = '<div class=\"\\uE0000\\uE001\">';",
      errors: [unknown("\uFFFD0\uE001")],
    },
    {
      code: 'host.innerHTML = `<div class="cp ${a ? "cp-mono" : "wide"}">`;',
      errors: [unknown("wide")],
    },
    {
      code: 'host.innerHTML = `<ul>${items.map((i) => `<li class="bad">${i}</li>`).join("")}</ul>`;',
      errors: [unknown("bad")],
    },
    {
      code: 'const r = /\\/\\//;\nnode.className = "frame";',
      errors: [{ ...unknown("frame"), line: 2 }],
    },
  ],
});

tester.run("known-icon", rule("known-icon"), {
  valid: [
    ...SHAPES,
    'span.dataset["cpIcon"] = "bell";',
    'span.dataset.cpIcon = "circle-x";',
    'node.setAttribute("data-cp-icon", "triangle-alert");',
    'el("span", { "data-cp-icon": "bell" });',
    'host.innerHTML = \'<span class="cp-icon" data-cp-icon="bell"></span>\';',
    "const { cpIcon } = span.dataset;",
    'span.dataset.cpIcon = on ? "bell" : "circle-x";',
  ],
  invalid: [
    { code: 'span.dataset["cpIcon"] = "sparkle-cat";', errors: [unknown("sparkle-cat")] },
    { code: "span.dataset.cpIcon = name;", errors: [computed("name")] },
    { code: 'span.dataset.cpIcon = on ? "bell" : "my-logo";', errors: [unknown("my-logo")] },
    { code: 'node.setAttribute("data-cp-icon", "my-logo");', errors: [unknown("my-logo")] },
    { code: 'node.setAttribute("DATA-CP-ICON", "my-logo");', errors: [unknown("my-logo")] },
    { code: 'node.setAttributeNS(null, "data-cp-icon", "my-logo");', errors: [unknown("my-logo")] },
    { code: 'el("span", { "data-cp-icon": "made-up" });', errors: [unknown("made-up")] },
    {
      code: 'host.innerHTML = \'<span class="cp-icon" data-cp-icon="my-logo"></span>\';',
      errors: [unknown("my-logo")],
    },
    {
      code: 'host.innerHTML = "<span data-cp-icon=my-logo></span>";',
      errors: [unknown("my-logo")],
    },
    {
      code: 'host.innerHTML = `<span data-cp-icon="${name}"></span>`;',
      errors: [computed("name")],
    },
    {
      code: 'node.setAttribute("data-cp-icon", "\\uE0000\\uE001");',
      errors: [unknown("\uFFFD0\uE001")],
    },
  ],
});

tester.run("no-inline-style", rule("no-inline-style"), {
  valid: [
    ...SHAPES,
    "export { style };",
    'enhanceRelativeTime(time, { style: "narrow", signal });',
    'new Intl.NumberFormat(locale, { style: "unit", unit: "minute" });',
    'new Intl.NumberFormat(locale, { style: "percent" });',
    'list.style.setProperty("--cp-track-at", "40%");',
    'list.style?.setProperty("--cp-track-at", "40%");',
    'list.style.removeProperty("--cp-track-at");',
    'const h = node.style.getPropertyValue("--cp-list-h");',
    "const w = node.style.width;",
    'if (opts.style === "narrow") {}',
    "use(node.style);",
    "({ color } = node.style);",
    "for (const { color } of node.style) {}",
    "const m = { style() { return 1; } };",
    'node.removeAttribute("style");',
    "host.innerHTML = '<p class=\"cp\">x</p>';",
  ],
  invalid: [
    {
      code: 'node.style.color = "red";',
      errors: [{ message: 'an inline style write: node.style.color = "red"' }],
    },
    { code: 'node.style = "color: red";', errors: one("inline") },
    { code: 'node.style["color"] = "red";', errors: one("inline") },
    { code: "node.style.zIndex++;", errors: one("inline") },
    { code: "({ color: node.style.color } = theme);", errors: one("inline") },
    { code: '[node.style.left] = ["0px"];', errors: one("inline") },
    { code: "[a, ...node.style.x] = xs;", errors: one("inline") },
    { code: "for (node.style.left of xs) {}", errors: one("inline") },
    { code: "for ({ color: node.style.color } of themes) {}", errors: one("inline") },
    { code: '({ c: node.style.color = "red" } = theme);', errors: one("inline") },
    {
      code: 'host.innerHTML = `<ul>${items.map((i) => `<li style="x">${i}</li>`).join("")}</ul>`;',
      errors: one("inline"),
    },
    { code: 'node.style.cssText = "";', errors: one("inline") },
    { code: "to.style.cssText = from.style.cssText;", errors: one("inline") },
    { code: 'node.style.setProperty("--gap", "4px");', errors: one("inline") },
    { code: 'node.style?.setProperty("--gap", "4px");', errors: one("inline") },
    { code: 'bar.style.setProperty("--cp-progress", "40%");', errors: one("inline") },
    { code: 'node.style.setProperty("--cp-icon-image", "url(x.svg)");', errors: one("inline") },
    { code: 'node.style.setProperty("left", "0px");', errors: one("inline") },
    { code: 'node.style.setProperty(name, "0px");', errors: one("inline") },
    { code: 'node.style.removeProperty("left");', errors: one("inline") },
    { code: 'Object.assign(node.style, { color: "red" });', errors: one("inline") },
    { code: 'node.attributeStyleMap.set("left", "0px");', errors: one("inline") },
    { code: 'node.setAttribute("style", "x");', errors: one("inline") },
    { code: 'node.setAttribute("STYLE", "x");', errors: one("inline") },
    { code: 'node.setAttribute(`style`, "x");', errors: one("inline") },
    { code: 'node.setAttributeNS(null, "style", "x");', errors: one("inline") },
    { code: 'el("div", { style: "color: red" });', errors: one("inline") },
    { code: 'el("div", { style: "narrow-ish" });', errors: one("inline") },
    { code: 'el("p", { "style": "color: red" });', errors: one("inline") },
    { code: 'const style = "color: red";\nel("p", { style });', errors: one("inline") },
    { code: "f(a, { style });", errors: one("inline") },
    { code: "const attrs = { style };", errors: one("inline") },
    { code: "export default { style };", errors: one("inline") },
    { code: 'const n = open ? el("div", { style }) : null;', errors: one("inline") },
    {
      code: 'const n = open ? el("div", { style }) : el("p", { className: "cp" });',
      errors: one("inline"),
    },
    { code: 'const n = open\n  ? el("div", { style })\n  : null;', errors: one("inline") },
    { code: "const n = a + (open ? f({ style }) : g({ id }));", errors: one("inline") },
    { code: 'el("div", { title: "1)", style });', errors: one("inline") },
    { code: 'const n = open ? f() : { style: "color: red" };', errors: one("inline") },
    { code: 'f(open ? a : { style: "color: red" });', errors: one("inline") },
    { code: 'const o = { part: { style: "color: red" } };', errors: one("inline") },
    { code: "host.innerHTML = '<p style=\"margin: 0\">x</p>';", errors: one("inline") },
    { code: "host.innerHTML = '<p STYLE=\"margin: 0\">x</p>';", errors: one("inline") },
  ],
});

tester.run("no-own-sheet", rule("no-own-sheet"), {
  valid: [
    "const n = document.adoptedStyleSheets.length;",
    'document.createElement("div");',
    'const s = "<p>style</p>";',
    "use(new CSSStyleDeclaration());",
  ],
  invalid: [
    { code: "sheet.insertRule(`.x { gap: 0 }`);", errors: one("rule") },
    { code: "const sheet = new CSSStyleSheet();", errors: one("construct") },
    { code: "const sheet = new window.CSSStyleSheet();", errors: one("construct") },
    {
      code: "host.innerHTML = `<div>${parts.map((p) => `<style>${p}</style>`)}</div>`;",
      errors: one("element"),
    },
    { code: "document.adoptedStyleSheets = [sheet];", errors: one("adopt") },
    { code: "document.adoptedStyleSheets.push(sheet);", errors: one("adopt") },
    {
      code: "shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, s];",
      errors: one("adopt"),
    },
    { code: 'document.createElement("style");', errors: one("element") },
    { code: 'document.createElement("STYLE");', errors: one("element") },
    { code: 'document.createElementNS(ns, "style");', errors: one("element") },
    { code: 'host.innerHTML = "<style>.x { gap: 0 }</style>";', errors: one("element") },
    { code: 'host.innerHTML = "<STYLE>p{}</STYLE>";', errors: one("element") },
  ],
});

tester.run("no-custom-element", rule("no-custom-element"), {
  valid: ['const c = customElements.get("cp-x");', 'registry.define("x");'],
  invalid: [
    { code: 'customElements.define("app-card", Card);', errors: one("define") },
    { code: 'window.customElements.define("app-card", Card);', errors: one("define") },
  ],
});

const reach = (name: string) => ({ messageId: "reach", data: { name } });

tester.run("no-other-window", rule("no-other-window"), {
  valid: [
    "const tree = { parent: 1, top: 2 }; void tree.parent; void tree.top;",
    "const { top } = { top: 1 };",
    "void rect.top;",
    "void n.parentNode; void n.parentElement;",
    "const lowest = (top: number) => top;",
    "function deepest(parent: Node) { return parent; }",
    "window.addEventListener('load', () => undefined); void document.body;",
    "void document.open();",
    'void document.open("text/html", "replace");',
    'void document.open(type(a, b), "replace");',
    "const o = document.open.bind(document);",
    'x.open("GET", "/api/");',
    'void indexedDB.open("db");',
    'void caches.open("v3");',
    "void d.open;",
    "function open(): number { return 1; } void open();",
    "let top = 0; top += 1;",
  ],
  invalid: [
    { code: "void window.parent;", errors: [reach("parent")] },
    { code: "void self.top;", errors: [reach("top")] },
    { code: "void globalThis.parent;", errors: [reach("parent")] },
    { code: "void document.defaultView?.opener;", errors: [reach("opener")] },
    { code: "void frameElement;", errors: [reach("frameElement")] },
    { code: 'void window["parent"];', errors: [reach("parent")] },
    { code: "const { top } = window;", errors: [reach("top")] },
    { code: "const { opener: o } = window;", errors: [reach("opener")] },
    { code: "window.parent.document.body.append(el);", errors: [reach("parent")] },
    { code: 'void window.open("");', errors: [reach("open")] },
    { code: 'void self.open("");', errors: [reach("open")] },
    { code: "const { open: o } = window;", errors: [reach("open")] },
    { code: 'void document.open("", "x", "");', errors: [reach("open")] },
    { code: 'document.open(url, "_blank", features());', errors: [reach("open")] },
    { code: "document.open(...args);", errors: [reach("open")] },
    { code: "void top.location;", errors: [reach("top")] },
    { code: "parent.postMessage(m, origin);", errors: [reach("parent")] },
    { code: 'open("/help");', errors: [reach("open")] },
    { code: "void opener;", errors: [reach("opener")] },
    {
      code: "void window.parent; void parent;",
      languageOptions: { globals: { window: "readonly", parent: "readonly" } },
      errors: [reach("parent"), reach("parent")],
    },
  ],
});

describe("configs.recommended", () => {
  it("turns every rule on as an error, under the plugin's name", () => {
    const rules = ui.configs.recommended.rules ?? {};
    expect(Object.keys(rules).toSorted()).toEqual(
      Object.keys(ui.rules)
        .map((r) => `@cplieger/ui/${r}`)
        .toSorted(),
    );
    expect(new Set(Object.values(rules))).toEqual(new Set(["error"]));
  });

  it("reports an app's source through a flat config", () => {
    const src = [
      'node.className = "frame";',
      'span.dataset.cpIcon = "my-logo";',
      'node.style.color = "red";',
      "new CSSStyleSheet();",
      'customElements.define("app-card", Card);',
      "void window.parent;",
    ].join("\n");
    const found = new Linter().verify(
      src,
      [
        {
          ...ui.configs.recommended,
          files: ["**/*.ts"],
          languageOptions: { parser: tseslint.parser },
        },
      ],
      "src/screen.ts",
    );
    expect(found.map((m) => m.ruleId)).toEqual([
      "@cplieger/ui/known-class",
      "@cplieger/ui/known-icon",
      "@cplieger/ui/no-inline-style",
      "@cplieger/ui/no-own-sheet",
      "@cplieger/ui/no-custom-element",
      "@cplieger/ui/no-other-window",
    ]);
  });
});
