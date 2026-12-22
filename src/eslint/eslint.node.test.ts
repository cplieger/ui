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
  languageOptions: {
    parser: tseslint.parser,
    ecmaVersion: "latest",
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const rule = (name: string) => {
  const found = ui.rules[name];
  if (found === undefined) {
    throw new Error(`no rule ${name}`);
  }
  return found;
};

const unknown = (name: string) => ({ messageId: "unknown", data: { name } });
const one = (messageId: string) => [{ messageId }];

// The element factory an app imports.
const EL = 'import { el } from "@cplieger/reactive/dom";\n';
// The permission ask an app imports, and the deferred one only the exempt
// apps may.
const ASK = 'import { askNotifications } from "@cplieger/ui/notifications";\n';
const NEXT = 'import { askOnNextClick } from "@cplieger/ui/notifications-next-click";\n';

// Patterns, type members, comments and data, which a source holds without drawing.
const SHAPES = [
  "const { style } = node;",
  "for (const { style } of rows) {}",
  "const [{ style }] = arr;",
  'import { style } from "./x";',
  "function f({ style }, b) {}",
  "const g = ({ style }: Props) => style;",
  "interface Props { style: string; className: string }",
  "type P = { readonly style: Style; class: string };",
  "class Screen2 { style: Style; part: { style: Style } }",
  "const u = make() as { style: Style };",
  "const { className, dataset } = node;",
  '// node.className = "frame"; node.style.color = "red";',
  '/* node.classList.add("x"); customElements.define("x", X); */',
  'const url = "https://example.org/?class=wide&style=x";',
  'const o = { class: "economy", style: "bold", "data-cp-icon": "x" };',
  'f({ className: "foreign", style: "color: red" });',
  'enhanceRelativeTime(time, { style: compact ? "short" : "long" });',
  'const s = \'<div class="foreign" style="x" data-cp-icon="y"><style></style><app-card>\';',
  'type K = "<div class=\\"foreign\\">";',
  'function el(t: string, p: object) {} el("div", { class: "foreign", style: "x" });',
  'const Card = () => <Panel className="foreign" style={x} data-cp-icon="y" />;',
];

tester.run("known-class", rule("known-class"), {
  valid: [
    ...SHAPES,
    `${EL}el("div", { className: "cp-app" });`,
    `${EL}el("div", { class: on ? "cp-stack" : undefined });`,
    `${EL}const c = "cp-stack"; el("div", { class: c });`,
    `${EL}el("div", { class: cls });`,
    `${EL}el("div", { ...props });`,
    `${EL}el("div", props);`,
    `${EL}el("code", { class: "language-go" });`,
    'const v = <code className="language-go" />;',
    'const v = <div className={on ? "cp-app" : undefined} />;',
    "const v = <div className={cls} {...props} />;",
    'if (node.className === "cp-chip") {}',
    'node.classList.add("cp-prose", "cp-list-row");',
    'node.classList.toggle("cp-mono", kind === "path");',
    'node.classList.replace("cp-chip", "cp-badge");',
    'node.classList?.toggle("cp-mono", on);',
    "node.classList.add(name);",
    'node.setAttribute("class", "cp");',
    'node.setAttribute("title", "wide");',
    'node["setAttribute"]("style", "color: red");',
    "node.className = `cp-stack`;",
    "node.className = name;",
    "node.className = `cp-chip-${tone}`;",
    'node.className = `cp-chip ${on ? "cp-mono" : ""}`;',
    'node.className = "cp-app" + extra;',
    'host.innerHTML = `<div class="cp ${a ? "cp-mono" : "cp-app"}">`;',
    "host.innerHTML = '<pre><code class=\"language-go\">x</code></pre>';",
    "host.innerHTML = '<p title=\"example class=foreign\">x</p>';",
    'host.innerHTML = \'<!-- <p class="foreign"> --><p class="cp">\';',
    'host.innerHTML = `<ul>${items.map((i) => `<li class="bad">${i}</li>`).join("")}</ul>`;',
    "host.innerHTML = `<div class=${cls}>`;",
    "render(html`<div class=${cls} .className=${v}>`, host);",
    'host.innerHTML = "<div class=\\"cp-stack\\"><p class=\'cp-mono\'>x</p></div>";',
  ],
  invalid: [
    { code: `${EL}el("div", { className: "frame" });`, errors: [unknown("frame")] },
    { code: `${EL}el("div", { class: "layout" });`, errors: [unknown("layout")] },
    { code: `${EL}el("div", { "class": "layout" });`, errors: [unknown("layout")] },
    { code: `${EL}el("div", { CLASS: "layout" });`, errors: [unknown("layout")] },
    { code: `${EL}el("div", { ["className"]: "layout" });`, errors: [unknown("layout")] },
    {
      code: `${EL}el("div", { class: on ? "cp-stack" : "sx-card" });`,
      errors: [unknown("sx-card")],
    },
    { code: `${EL}const c = "sx-card"; el("div", { class: c });`, errors: [unknown("sx-card")] },
    {
      code: `${EL}const c = on ? "cp-stack" : "sx-card"; el("div", { class: c });`,
      errors: [unknown("sx-card")],
    },
    {
      code: 'import { el as h } from "@cplieger/reactive/dom";\nh("div", { class: "sx-card" });',
      errors: [unknown("sx-card")],
    },
    {
      code: 'import * as dom from "@cplieger/reactive/dom";\ndom.el("div", { class: "sx-card" });',
      errors: [unknown("sx-card")],
    },
    {
      code: `${EL}const make = el; make("div", { class: "sx-card" });`,
      errors: [unknown("sx-card")],
    },
    { code: `${EL}el("pre", { class: "language-go" });`, errors: [unknown("language-go")] },
    { code: 'const v = <div className="foreign" />;', errors: [unknown("foreign")] },
    { code: 'const v = <div class="foreign" />;', errors: [unknown("foreign")] },
    {
      code: 'const v = <div className={on ? "cp-app" : "foreign"} />;',
      errors: [unknown("foreign")],
    },
    { code: 'const v = <pre className="language-go" />;', errors: [unknown("language-go")] },
    { code: 'node.className = "frame";', errors: [unknown("frame")] },
    { code: 'node.className += " wide";', errors: [unknown("wide")] },
    { code: 'node["className"] = "wide";', errors: [unknown("wide")] },
    { code: "node.className = `cp-chip ${tone} wide`;", errors: [unknown("wide")] },
    {
      code: 'node.className = `cp-chip ${on ? "cp-mono" : "wide"}`;',
      errors: [unknown("wide")],
    },
    { code: 'const c = "wide";\nnode.className = c;', errors: [unknown("wide")] },
    { code: 'node.className = on && "wide";', errors: [unknown("wide")] },
    { code: 'node.classList.toggle("open", on);', errors: [unknown("open")] },
    { code: 'node.classList.replace("cp-chip", "chip");', errors: [unknown("chip")] },
    { code: 'node.classList?.add("layout");', errors: [unknown("layout")] },
    { code: 'node.setAttribute("class", "cp-app shell");', errors: [unknown("shell")] },
    { code: 'node.setAttribute("CLASS", "shell");', errors: [unknown("shell")] },
    { code: 'node.setAttributeNS(null, "class", "shell");', errors: [unknown("shell")] },
    { code: 'host.innerHTML = `<div class="layout">`;', errors: [unknown("layout")] },
    { code: "host.innerHTML = '<div CLASS=\"layout\">';", errors: [unknown("layout")] },
    { code: 'host.innerHTML = "<div class=layout>";', errors: [unknown("layout")] },
    { code: 'host.innerHTML = \'<p title="x" class="layout">\';', errors: [unknown("layout")] },
    { code: "host.outerHTML = '<p class=\"layout\">';", errors: [unknown("layout")] },
    {
      code: 'host.insertAdjacentHTML("beforeend", \'<p class="layout">\');',
      errors: [unknown("layout")],
    },
    { code: 'render(html`<p class="layout">`, host);', errors: [unknown("layout")] },
    { code: "host.innerHTML = '<code class=\"lang\">';", errors: [unknown("lang")] },
    {
      code: 'host.innerHTML = `<div class="cp ${a ? "cp-mono" : "wide"}">`;',
      errors: [unknown("wide")],
    },
    {
      code: 'host.innerHTML = `<div class=${on ? "cp-app" : "wide"}>`;',
      errors: [unknown("wide")],
    },
    {
      code: "const m = '<b class=\"bad\">';\nhost.innerHTML = m;",
      errors: [unknown("bad")],
    },
    { code: 'node.className = "\\uE0000\\uE001";', errors: [unknown("\uE0000\uE001")] },
  ],
});

tester.run("known-icon", rule("known-icon"), {
  valid: [
    ...SHAPES,
    'span.dataset["cpIcon"] = "bell";',
    'span.dataset.cpIcon = on ? "bell" : "circle-x";',
    "span.dataset.cpIcon = name;",
    'node.setAttribute("data-cp-icon", "triangle-alert");',
    `${EL}el("span", { "data-cp-icon": "bell" });`,
    `${EL}el("span", { "data-cp-icon": glyph });`,
    'const v = <span data-cp-icon="bell" />;',
    'host.innerHTML = \'<span class="cp-icon" data-cp-icon="bell"></span>\';',
    'host.innerHTML = `<span data-cp-icon="${name}"></span>`;',
    "const { cpIcon } = span.dataset;",
  ],
  invalid: [
    { code: 'span.dataset["cpIcon"] = "sparkle-cat";', errors: [unknown("sparkle-cat")] },
    { code: 'span.dataset.cpIcon = on ? "bell" : "my-logo";', errors: [unknown("my-logo")] },
    { code: 'node.setAttribute("DATA-CP-ICON", "my-logo");', errors: [unknown("my-logo")] },
    { code: 'node.setAttributeNS(null, "data-cp-icon", "my-logo");', errors: [unknown("my-logo")] },
    { code: `${EL}el("span", { "data-cp-icon": "made-up" });`, errors: [unknown("made-up")] },
    { code: 'const v = <span data-cp-icon="made-up" />;', errors: [unknown("made-up")] },
    {
      code: 'host.innerHTML = "<span data-cp-icon=my-logo></span>";',
      errors: [unknown("my-logo")],
    },
  ],
});

tester.run("no-inline-style", rule("no-inline-style"), {
  valid: [
    ...SHAPES,
    "export { style };",
    "f(a, { style });",
    "const attrs = { style };",
    "export default { style };",
    'qr.style.setProperty("--cp-qr-size", "8rem");',
    'qr.style?.setProperty("--cp-qr-size", "8rem");',
    'qr.style.removeProperty("--cp-qr-size");',
    'const h = node.style.getPropertyValue("--cp-list-h");',
    "const w = node.style.width;",
    'if (opts.style === "narrow") {}',
    "use(node.style);",
    "({ color } = node.style);",
    'node.removeAttribute("style");',
    `${EL}el("div", { title: "style" });`,
    'host.innerHTML = \'<p title="style=x" class="cp">x</p>\';',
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
    { code: "for (node.style.left of xs) {}", errors: one("inline") },
    { code: 'node.style.cssText = "";', errors: one("inline") },
    { code: 'node.style.setProperty("--gap", "4px");', errors: one("inline") },
    { code: 'node.style.setProperty("--cp-icon-image", "url(x.svg)");', errors: one("inline") },
    { code: 'node.style.removeProperty("left");', errors: one("inline") },
    { code: 'Object.assign(node.style, { color: "red" });', errors: one("inline") },
    { code: 'node.attributeStyleMap.set("left", "0px");', errors: one("inline") },
    { code: 'node.setAttribute("STYLE", "x");', errors: one("inline") },
    { code: 'node.setAttributeNS(null, "style", "x");', errors: one("inline") },
    { code: 'node["setAttribute"]("style", "color: red");', errors: one("inline") },
    { code: `${EL}el("div", { style: "color: red" });`, errors: one("inline") },
    { code: `${EL}el("div", { style: "narrow" });`, errors: one("inline") },
    { code: `${EL}el("p", { STYLE: s });`, errors: one("inline") },
    { code: `${EL}const style = "color: red";\nel("p", { style });`, errors: one("inline") },
    { code: 'const v = <div style={{ color: "red" }} />;', errors: one("inline") },
    { code: "host.innerHTML = '<p style=\"margin: 0\">x</p>';", errors: one("inline") },
    { code: "host.innerHTML = '<p STYLE=\"margin: 0\">x</p>';", errors: one("inline") },
    { code: "render(html`<p style=${s}>`, host);", errors: one("inline") },
    {
      code: 'host.insertAdjacentHTML("afterbegin", \'<p style="x">\');',
      errors: one("inline"),
    },
  ],
});

tester.run("no-own-sheet", rule("no-own-sheet"), {
  valid: [
    "const n = document.adoptedStyleSheets.length;",
    'document.createElement("div");',
    "document.createElement(tag);",
    'const s = "<style>";',
    's.replace("a", "b");',
    'node.classList.replace("cp-chip", "cp-badge");',
    'location.replace("/");',
    "window.location.replace(u);",
    "router.replace(p);",
    "use(new CSSStyleDeclaration());",
    'import "@cplieger/ui/css/system.css";',
    'import type { Row } from "./rows";',
    'import rows from "./rows.json";',
    'const v = <div className="cp" />;',
    { code: 'import "./app.css";', options: [{ styles: ["./app.css"] }] },
    "await import(`./themes/${name}.json`);",
    "await import(`@cplieger/ui/css/${name}.css`);",
    { code: "await import(`./app.css`);", options: [{ styles: ["./app.css"] }] },
    {
      code: "await import(`./themes/${name}.css`);",
      options: [{ styles: ["./themes/${name}.css"] }],
    },
    'await import("./themes/" + name + ".js");',
    'await import(dark ? "./dark.js" : "./light.js");',
    'await import("./x.js?file=theme.css");',
    'await import("./x.js#a.css");',
    "await import(`./previews/${name}.js?file=theme.css`);",
    "await import(`./previews/${name}.js#a.css`);",
    "await import(`./theme.css${variant}.ts`);",
    "await import(`./theme.c${part}ss`);",
    { code: 'import "./\\u0061pp.css";', options: [{ styles: ["./app.css"] }] },
    { code: "await import(`./\\u0061pp.css`);", options: [{ styles: ["./app.css"] }] },
    {
      code: 'await import("./themes/" + name + ".css");',
      options: [{ styles: ["./themes/${name}.css"] }],
    },
  ],
  invalid: [
    { code: 'import "./panel.css";', options: [{ styles: ["./app.css"] }], errors: one("import") },
    { code: "sheet.insertRule(`.x { gap: 0 }`);", errors: one("rule") },
    { code: "sheet.replaceSync(css);", errors: one("rule") },
    { code: "const s = new CSSStyleSheet(); s.replace(css);", errors: one("construct") },
    { code: "const sheet = new CSSStyleSheet();", errors: one("construct") },
    { code: "const sheet = new window.CSSStyleSheet();", errors: one("construct") },
    { code: "document.adoptedStyleSheets = [sheet];", errors: one("adopt") },
    { code: "document.adoptedStyleSheets[0] = sheet;", errors: one("adopt") },
    { code: "document.adoptedStyleSheets.push(sheet);", errors: one("adopt") },
    { code: 'document.createElement("STYLE");', errors: one("element") },
    { code: 'document.createElementNS(ns, "style");', errors: one("element") },
    { code: `${EL}el("style", null, css);`, errors: one("element") },
    {
      code: 'import { el as h } from "@cplieger/reactive/dom";\nh("style");',
      errors: one("element"),
    },
    { code: `${EL}el(on ? "style" : "div");`, errors: one("element") },
    { code: "const v = <style>{css}</style>;", errors: one("element") },
    { code: 'host.innerHTML = "<style>.x { gap: 0 }</style>";', errors: one("element") },
    { code: 'host.innerHTML = "<STYLE>p{}</STYLE>";', errors: one("element") },
    { code: 'import "./panel.css";', errors: one("import") },
    { code: 'import url from "./panel.css?url";', errors: one("import") },
    { code: 'await import("./panel.css");', errors: one("import") },
    { code: "await import(`./panel.css`);", errors: one("import") },
    {
      code: "await import(`./themes/${name}.css`);",
      errors: [{ messageId: "import", data: { source: "./themes/${…}.css" } }],
    },
    {
      code: "await import(`${base}/${name}.SCSS?inline`);",
      errors: [{ messageId: "import", data: { source: "${…}/${…}.SCSS?inline" } }],
    },
    {
      code: "await import(`./themes/${name}.css#dark`);",
      errors: [{ messageId: "import", data: { source: "./themes/${…}.css#dark" } }],
    },
    {
      code: "await import(`./themes/${name}.css?v=${ver}`);",
      errors: [{ messageId: "import", data: { source: "./themes/${…}.css?v=${…}" } }],
    },
    {
      code: "await import(`./themes/${name}.css#${frag}`);",
      errors: [{ messageId: "import", data: { source: "./themes/${…}.css#${…}" } }],
    },
    { code: 'await import("./x.css#h");', errors: one("import") },
    { code: "await import(`./theme${x}\\x2ecss`);", errors: one("import") },
    {
      code: 'await import("./themes/" + name + ".css");',
      errors: [{ messageId: "import", data: { source: "./themes/${…}.css" } }],
    },
    {
      code: 'await import("./t/" + name + ".css?v=" + v);',
      errors: [{ messageId: "import", data: { source: "./t/${…}.css?v=${…}" } }],
    },
    {
      code: 'await import(base + "/x.css");',
      errors: [{ messageId: "import", data: { source: "${…}/x.css" } }],
    },
    {
      code: 'await import(dark ? "./dark.css" : "./light.css");',
      errors: [
        { messageId: "import", data: { source: "./dark.css" } },
        { messageId: "import", data: { source: "./light.css" } },
      ],
    },
    {
      code: 'await import(dark ? "./dark.js" : `./${name}.css`);',
      errors: [{ messageId: "import", data: { source: "./${…}.css" } }],
    },
    { code: 'export { default } from "./panel.css";', errors: one("import") },
  ],
});

tester.run("no-custom-element", rule("no-custom-element"), {
  valid: [
    'const c = customElements.get("cp-x");',
    'registry.define("x");',
    'document.createElement("div");',
    "document.createElement(tag);",
    "const v = <MyThing />;",
    "const v = <svg:rect />;",
    'host.innerHTML = "<p>a-b</p>";',
    'const a = b; const b = a; a.define("x-y", X);',
  ],
  invalid: [
    { code: 'customElements.define("app-card", Card);', errors: one("define") },
    { code: 'window.customElements.define("app-card", Card);', errors: one("define") },
    { code: 'document.createElement("app-card");', errors: one("tag") },
    { code: `${EL}el("app-card");`, errors: one("tag") },
    { code: "const v = <app-card />;", errors: one("tag") },
    { code: 'host.innerHTML = "<app-card></app-card>";', errors: one("tag") },
  ],
});

tester.run("ask-on-press", rule("ask-on-press"), {
  valid: [
    `${ASK}button.addEventListener("click", (event) => void askNotifications(event));`,
    'import * as n from "@cplieger/ui/notifications";\nn.askNotifications(event);',
    'import type { Answer } from "@cplieger/ui/notifications-next-click";',
    'export type { Answer } from "@cplieger/ui/notifications-next-click";',
    'import { askOnNextClick } from "./notifications-next-click";',
    'const require = (m) => m;\nrequire("@cplieger/ui/notifications-next-click");',
    "import(path);",
    'const require = (m: string) => m;\n{\n  type require = string;\n  require("@cplieger/ui/notifications-next-click");\n}',
    'import type next = require("@cplieger/ui/notifications-next-click");',
  ],
  invalid: [
    { code: `${NEXT}askOnNextClick();`, errors: one("deferred") },
    {
      code: 'import * as next from "@cplieger/ui/notifications-next-click";',
      errors: one("deferred"),
    },
    { code: 'import "@cplieger/ui/notifications-next-click";', errors: one("deferred") },
    {
      code: 'export { askOnNextClick } from "@cplieger/ui/notifications-next-click";',
      errors: one("deferred"),
    },
    { code: 'export * from "@cplieger/ui/notifications-next-click";', errors: one("deferred") },
    {
      code: 'void import("@cplieger/ui/notifications-next-click");',
      errors: one("deferred"),
    },
    {
      code: "void import(`@cplieger/ui/notifications-next-click`);",
      errors: one("deferred"),
    },
    {
      code: 'const { askOnNextClick } = require("@cplieger/ui/notifications-next-click");',
      errors: one("deferred"),
    },
    {
      code: 'import next = require("@cplieger/ui/notifications-next-click");\nnext.askOnNextClick();',
      errors: one("deferred"),
    },
    {
      code: 'import { type Answer, askOnNextClick } from "@cplieger/ui/notifications-next-click";',
      errors: one("deferred"),
    },
    {
      code: 'void import("@cplieger/ui/notifications-next-click" as string);',
      errors: one("deferred"),
    },
    {
      code: 'void import("@cplieger/ui/notifications-next-click?v=1");',
      errors: one("deferred"),
    },
    {
      code: 'type require = string;\nrequire("@cplieger/ui/notifications-next-click");',
      errors: one("deferred"),
    },
    // Kept as `import {} from` under verbatimModuleSyntax, so the module still loads.
    {
      code: 'import { type askOnNextClick } from "@cplieger/ui/notifications-next-click";',
      errors: one("deferred"),
    },
    {
      code: 'export { type askOnNextClick } from "@cplieger/ui/notifications-next-click";',
      errors: one("deferred"),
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

  // The config docs/eslint/eslint.md shows.
  const documented = [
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
  const lint = (src: string, file: string) =>
    new Linter().verify(src, documented, file).map((m) => m.ruleId ?? m.message);

  it.each(["src/screen.ts", "src/screen.tsx", "src/screen.js", "src/screen.jsx"])(
    "reports each rule in %s through the documented config",
    (file) => {
      const typed = file.endsWith(".ts") || file.endsWith(".tsx") ? "const n: number = 1;\n" : "";
      const jsx = file.endsWith("x") ? 'const v = <div className="frame" />;\n' : "";
      const src = [
        typed + jsx,
        'node.className = "frame";',
        'span.dataset.cpIcon = "my-logo";',
        'node.style.color = "red";',
        "new CSSStyleSheet();",
        'customElements.define("app-card", Card);',
        'import { askOnNextClick } from "@cplieger/ui/notifications-next-click";',
      ].join("\n");
      expect(lint(src, file)).toEqual([
        ...(jsx === "" ? [] : ["@cplieger/ui/known-class"]),
        "@cplieger/ui/known-class",
        "@cplieger/ui/known-icon",
        "@cplieger/ui/no-inline-style",
        "@cplieger/ui/no-own-sheet",
        "@cplieger/ui/no-custom-element",
        "@cplieger/ui/ask-on-press",
      ]);
    },
  );

  it("reads a used TypeScript import-equals binding without failing any rule", () => {
    const src = [
      'import next = require("@cplieger/ui/notifications-next-click");',
      "next.askOnNextClick();",
    ].join("\n");
    expect(lint(src, "src/screen.ts")).toEqual(["@cplieger/ui/ask-on-press"]);
  });
});
