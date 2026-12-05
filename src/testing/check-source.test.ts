import { describe, expect, it } from "vitest";

import { APP_STYLE, SEEDS_AND_LOGO } from "./test-helpers/fixtures.js";
import { checkSource } from "./testing.js";

const details = (src: string, path = "src/screen.ts"): string[] =>
  checkSource(path, src).map((f) => f.detail);

describe("checkSource on an app's code", () => {
  it("passes the language's classes, glyphs and the app properties ui documents", () => {
    const src = [
      'el("div", { className: "cp-app" });',
      'if (node.className === "cp-chip") {}',
      'node.classList.add("cp-feed", "cp-list-row");',
      'node.classList.toggle("cp-mono", kind === "path");',
      'node.classList.replace("cp-chip", "cp-badge");',
      'node.setAttribute("class", "cp");',
      "node.className = `cp-stack`;",
      'enhanceRelativeTime(time, { style: "narrow", signal });',
      'new Intl.NumberFormat(locale, { style: "unit", unit: "minute" });',
      'new Intl.NumberFormat(locale, { style: "percent" });',
      'list.style.setProperty("--cp-track-at", "40%");',
      'const h = node.style.getPropertyValue("--cp-list-h");',
      'span.dataset["cpIcon"] = "bell";',
      'span.dataset.cpIcon = "circle-x";',
      'node.setAttribute("data-cp-icon", "triangle-alert");',
      '// node.className = "frame"; a comment is no write',
      '/* node.style.color = "red"; */',
      'const re = /className = "x"/;',
      'const url = "https://example.org/?class=wide";',
      "class Screen {}",
      'node.classList?.toggle("cp-mono", on);',
      'list.style?.setProperty("--cp-track-at", "40%");',
      'node.className = "cp-app"\nconst next = 1;',
      "const { style } = node;",
      "for (const { style } of rows) {}",
      "for (const { style, id } in rows) use(style);",
      "const [{ style }] = arr;",
      "const [a, { style }] = arr;",
      "for (const [k, { style }] of entries) {}",
      'import { style } from "./x";',
      "export { style };",
      "function f({ style }, b) {}",
      "const g = ({ style }: Props) => style;",
      "function h({ style }): void {}",
      "const m = { draw({ style }): Node { return use(style); } };",
      'el("div", { title: "{ style }" });',
      'const label = "style: none";',
      "interface Props { style: string }",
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
    ].join("\n");
    expect(details(src)).toEqual([]);
  });

  it.each([
    ['el("div", { className: "frame" });', 'class "frame" is not in the stylesheet'],
    ["node.className = `cp-chip ${tone} wide`;", 'class "wide" is not in the stylesheet'],
    ["node.className = `cp-chip ${tone}`;", "a class the check cannot read: ${tone}"],
    ['node.className += " wide";', 'class "wide" is not in the stylesheet'],
    ['const c = "wide";\nnode.className = c;', "a class the check cannot read: className = c"],
    [
      'el("div", { className: wide ? "cp-a" : "b" });',
      'a class the check cannot read: className: wide ? "cp-a" : "b" })',
    ],
    [
      'node.className = "cp-a" + extra;',
      'a class the check cannot read: className = "cp-a" + extra',
    ],
    ["node.classList.add(name);", "a class the check cannot read: classList.add(name)"],
    [
      'node.classList.add("cp-a", name);',
      'a class the check cannot read: classList.add("cp-a", name)',
    ],
    [
      "node.classList.toggle(name, on);",
      "a class the check cannot read: classList.toggle(name, on)",
    ],
    ['node.classList.toggle("open", on);', 'class "open" is not in the stylesheet'],
    ['node.classList.replace("cp-chip", "chip");', 'class "chip" is not in the stylesheet'],
    ['node.setAttribute("class", "cp-app shell");', 'class "shell" is not in the stylesheet'],
    [
      'node.setAttribute("class", name);',
      'a class the check cannot read: setAttribute("class", name)',
    ],
    ['host.innerHTML = `<div class="layout">`;', 'class "layout" is not in the stylesheet'],
    ['node.style.color = "red";', 'an inline style write: .style.color = "red"'],
    [
      'node.style.setProperty("--gap", "4px");',
      'an inline style write: .style.setProperty("--gap", "4px")',
    ],
    [
      'bar.style.setProperty("--cp-progress", "40%");',
      'an inline style write: .style.setProperty("--cp-progress", "40%")',
    ],
    [
      'node.style.setProperty("--cp-icon-image", "url(x.svg)");',
      'an inline style write: .style.setProperty("--cp-icon-image", "url(x.svg)")',
    ],
    [
      'node.style.setProperty("left", "0px");',
      'an inline style write: .style.setProperty("left", "0px")',
    ],
    ['el("div", { style: "color: red" });', 'an inline style write: style: "color: red" })'],
    ['el("div", { style: "narrow-ish" });', 'an inline style write: style: "narrow-ish" })'],
    ['node.setAttribute("style", "x");', 'an inline style write: setAttribute("style"'],
    ['node.style.cssText = "";', "an inline style write: cssText"],
    ['node.attributeStyleMap.set("left", "0px");', "an inline style write: attributeStyleMap"],
    ["sheet.insertRule(`.x { gap: 0 }`);", "a rule inserted into a sheet"],
    ["const sheet = new CSSStyleSheet();", "a sheet the app constructs"],
    ["document.adoptedStyleSheets = [sheet];", "a sheet the app adopts"],
    ['document.createElement("style");', "a <style> element"],
    ['customElements.define("app-card", Card);', "defines a custom element"],
    ['span.dataset["cpIcon"] = "sparkle-cat";', 'glyph "sparkle-cat" is not one of ui\'s icons'],
    ["span.dataset.cpIcon = name;", "a glyph the check cannot read: dataset.cpIcon = name"],
    ['node.setAttribute("data-cp-icon", "my-logo");', 'glyph "my-logo" is not one of ui\'s icons'],
    ['el("div", { class: "layout" });', 'class "layout" is not in the stylesheet'],
    ['el("div", { "class": "layout" });', 'class "layout" is not in the stylesheet'],
    ['el("span", { "data-cp-icon": "made-up" });', 'glyph "made-up" is not one of ui\'s icons'],
    ['el("p", { "style": "color: red" });', 'an inline style write: "style": "color: red" })'],
    ['const style = "color: red";\nel("p", { style });', "an inline style write: style })"],
    ["f(a, { style });", "an inline style write: style })"],
    ["const attrs = { style };", "an inline style write: style }"],
    ['const n = open ? el("div", { style }) : null;', "an inline style write: style }) : null"],
    [
      'const n = open ? el("div", { style }) : el("p", { className: "cp" });',
      'an inline style write: style }) : el("p", { className: "cp" })',
    ],
    ['const n = open\n  ? el("div", { style })\n  : null;', "an inline style write: style })"],
    [
      "const n = a + (open ? f({ style }) : g({ id }));",
      "an inline style write: style }) : g({ id }))",
    ],
    ['el("div", { title: "1)", style });', "an inline style write: style })"],
    ["export default { style };", "an inline style write: style }"],
    [
      'const n = open ? f() : { style: "color: red" };',
      'an inline style write: style: "color: red" }',
    ],
    ['f(open ? a : { style: "color: red" });', 'an inline style write: style: "color: red" })'],
    [
      'const o = { part: { style: "color: red" } };',
      'an inline style write: style: "color: red" } }',
    ],
    ['node.classList?.add("layout");', 'class "layout" is not in the stylesheet'],
    [
      'node.style?.setProperty("--gap", "4px");',
      'an inline style write: .style?.setProperty("--gap", "4px")',
    ],
    [
      'node.className = "cp-app"\n  + " layout";',
      'a class the check cannot read: className = "cp-app"',
    ],
    [
      'node.className = "cp-app"\n  ? a : b;',
      'a class the check cannot read: className = "cp-app"',
    ],
  ])("refuses %s", (src, want) => {
    expect(details(src)).toContain(want);
  });

  // seadex-scout's other-window cases in their plain forms; an alias, a
  // destructured rename and a bare `top`, `parent` or `open` wait for a
  // tokenizer, which tells a global from a local of that name.
  it.each([
    ["void window.parent;", "parent"],
    ["void self.top;", "top"],
    ["void globalThis.parent;", "parent"],
    ["void document.defaultView?.opener;", "opener"],
    ["void frameElement;", "frameElement"],
    ['void window["parent"];', "parent"],
    ["const { top } = window;", "top"],
    ["const { opener: o } = window;", "opener"],
    ["window.parent.document.body.append(el);", "parent"],
    ['void window.open("");', "open"],
    ['void self.open("");', "open"],
    ["const { open: o } = window;", "open"],
    ['void document.open("", "x", "");', "open"],
    ['document.open(url, "_blank", features());', "open"],
  ])("refuses %s, a reach into another window", (src, name) => {
    expect(checkSource("src/a.ts", src)).toEqual([
      { rule: "window", where: "src/a.ts:1", detail: `reaches another window: ${name}` },
    ]);
  });

  it("passes the own window and every other parent, top and open", () => {
    const src = [
      "const tree = { parent: 1, top: 2 }; void tree.parent; void tree.top;",
      "const { top } = { top: 1 };",
      "void rect.top;",
      "void n.parentNode; void n.parentElement;",
      "const lowest = (top: number) => top;",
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
    ].join("\n");
    expect(details(src)).toEqual([]);
  });

  it("names the line of each finding", () => {
    expect(checkSource("src/a.ts", 'const a = 1;\n\nnode.className = "frame";')).toEqual([
      { rule: "class", where: "src/a.ts:3", detail: 'class "frame" is not in the stylesheet' },
    ]);
  });

  it("reads a regex as no comment and a comment in a template's code as one", () => {
    expect(details('const r = /\\/\\//;\nnode.className = "frame";')).toEqual([
      'class "frame" is not in the stylesheet',
    ]);
    expect(details('const t = `${a /* node.className = "x" */}`;')).toEqual([]);
  });
});

describe("checkSource on an app's page", () => {
  it("passes the seeds-and-logo page and the system root class", () => {
    expect(checkSource("index.html", SEEDS_AND_LOGO.html)).toEqual([]);
    expect(details('<html class="cp" lang="en">', "index.html")).toEqual([]);
  });

  it("fails the app-style page", () => {
    expect(checkSource("index.html", APP_STYLE.html)).toEqual([
      {
        rule: "class",
        where: "index.html:7",
        detail: 'class "app-board" is not in the stylesheet',
      },
    ]);
  });

  it.each([
    ['<div class="app-shell"></div>', 'class "app-shell" is not in the stylesheet'],
    ["<div\nclass=app-shell></div>", "a class attribute that is not quoted"],
    ['<p style="margin: 0">x</p>', "an inline style write: style="],
    ["<style>.x { gap: 0 }</style>", "a <style> element"],
    [
      '<span class="cp-icon" data-cp-icon="my-logo"></span>',
      'glyph "my-logo" is not one of ui\'s icons',
    ],
    ["<span data-cp-icon=bell></span>", "a data-cp-icon attribute that is not quoted"],
  ])("refuses %s", (html, want) => {
    expect(details(html, "index.html")).toContain(want);
  });

  it("places an unquoted class attribute on its line", () => {
    expect(checkSource("index.html", "<div\nclass=app-shell></div>")).toEqual([
      { rule: "class", where: "index.html:2", detail: "a class attribute that is not quoted" },
    ]);
  });

  it("reads no write inside an HTML comment", () => {
    expect(details('<!-- <div class="layout" style="x"> -->', "index.html")).toEqual([]);
  });
});
