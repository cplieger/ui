import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { PENDING } from "./test-helpers/pending.js";
import { checkSource, type Finding } from "./testing.js";

const PATH = "src/screens/library.ts";
const SYSTEM_PAGES = resolve(import.meta.dirname, "../../docs/system");
const found = (text: string) => checkSource(PATH, text).map((f) => [f.rule, f.where, f.detail]);
const rules = (text: string) => checkSource(PATH, text).map((f) => `${f.rule} ${f.where}`);

describe("checkSource, classes", () => {
  const forms: [string, string][] = [
    ["a class= in a template", 'const t = `<div class="cp-stack app-card">${x}</div>`;'],
    ["a class= in a string", "const t = '<p class=\"app-card\">';"],
    ["an unquoted class= in a template", "const t = `<p class=app-card>${x}</p>`;"],
    ["a className assignment", 'n.className = "cp-stack app-card";'],
    ["a className append", 'n.className += " app-card";'],
    ["classList.add", 'n.classList.add("cp-stack", "app-card");'],
    ["classList.toggle", 'n.classList.toggle("app-card", on);'],
    ["classList.replace", 'n.classList.replace("cp-stack", "app-card");'],
    ["setAttribute class", 'n.setAttribute("class", "app-card");'],
    ["setAttribute with an upper-case name", 'n.setAttribute("CLASS", "app-card");'],
    ["a class: key in el()", 'el("div", { class: "app-card", "data-x": "1" });'],
    ["a className: key in el()", 'el("div", { className: "app-card" }, "Hi");'],
  ];
  it.each(forms)("reports a class outside the stylesheet in %s", (_, text) => {
    const out = checkSource(PATH, text);
    expect(out.map((f) => [f.rule, f.where])).toEqual([["class", `${PATH}:1`]]);
    expect(out[0]?.detail).toContain("app-card");
  });

  it("reads a template's class value across an interpolation", () => {
    expect(found('const t = `<div class="cp-stack ${kind} app-card">${x}</div>`;')).toEqual([
      ["class", `${PATH}:1`, 'class "app-card" is not in the stylesheet'],
    ]);
  });

  it("passes a class value an interpolation computes", () => {
    const text = [
      'const t = `<div class="${kind}">`;',
      "const u = `<p class=${cls}>`;",
      'const v = `<p class="cp-${kind}-x">`;',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("names the line each class is on", () => {
    expect(rules('n.className = "cp-stack";\n\nm.className = "app-a app-b";')).toEqual([
      `class ${PATH}:3`,
      `class ${PATH}:3`,
    ]);
  });

  it("passes the stylesheet's classes, a computed class and a look-alike name", () => {
    const text = [
      'n.className = "cp cp-stack";',
      "n.className = `cp-${kind}`;",
      'n.classList.add(`cp-chip`, "cp-stack");',
      'o.classNames = "app-card";',
      'myclassName = "app-card";',
      'const classList = ["app-card"];',
      'if (n.className === "app-card") {}',
      'n.classList.toggle("cp-mono", kind === "path");',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("finds a class after a string holding a character outside the basic plane", () => {
    expect(rules('const e = "\u{1F600} 😀";\nn.className = "app-card";')).toEqual([
      `class ${PATH}:2`,
    ]);
  });

  it("reads no comment", () => {
    expect(found('// n.className = "app-card";\n/* el("p", { style: x }) */ const a = 1;')).toEqual(
      [],
    );
  });

  it("passes the language-<tag> class that marks code's language, and reports another prefix", () => {
    const text = [
      'const a = `<code class="language-go">`;',
      'n.className = "language-c++ language-objective-c";',
      'const b = `<code class="lang-go">`;',
      'n.className = "language-";',
    ].join("\n");
    expect(rules(text)).toEqual([`class ${PATH}:3`, `class ${PATH}:4`]);
  });
});

describe("checkSource, styles", () => {
  const forms: [string, string][] = [
    ["a style= in a template", 'const t = `<div style="color: red">${x}</div>`;'],
    ["an unquoted style= in a template", "const t = `<div style=${css}>${x}</div>`;"],
    ["a style: key in el()", 'el("div", { style: x, class: "cp-stack" });'],
    ["a cssText assignment", 'n.style.cssText = "color: red";'],
    ["setAttribute style", 'n.setAttribute("style", "color: red");'],
    ["setAttribute with a capitalised style", 'n.setAttribute("Style", "color: red");'],
    ["a style assignment", "n.style = s;"],
    ["a style append", 'n.style += "color: red";'],
    ["a cssText index", 'n.style["cssText"] = "color: red";'],
    ["a constructed sheet", "const s = new CSSStyleSheet();"],
    ["a constructed sheet through globalThis", "const s = new globalThis.CSSStyleSheet();"],
    ["insertRule", 'sheet.insertRule(".a { color: red }");'],
    ["a style element", 'document.createElement("style");'],
    ["a style element in markup", "const t = `<style>p { color: red }</style>`;"],
    ["a standard property write", 'n.style.color = "red";'],
    ["a standard setProperty", 'n.style.setProperty("color", "red");'],
    ["an optional setProperty", 'n.style?.setProperty("color", "red");'],
    ["attributeStyleMap.set", 'n.attributeStyleMap.set("color", "red");'],
    ["attributeStyleMap.append", 'n.attributeStyleMap.append("background-image", v);'],
    ["a custom property outside the list", 'n.style.setProperty("--app-x", "1");'],
    ["Object.assign onto a style", 'Object.assign(n.style, { color: "red" });'],
  ];
  it.each(forms)("reports %s", (_, text) => {
    expect(rules(text)).toEqual([`style ${PATH}:1`]);
  });

  it("passes a custom property ui's docs give an app to set", () => {
    const text = [
      'track.style.setProperty("--cp-track-at", "40%");',
      'track.style?.setProperty("--cp-track-at", "40%");',
      'track.attributeStyleMap.set("--cp-track-at", "40%");',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("passes a style option, a read and a look-alike name", () => {
    const text = [
      'new Intl.NumberFormat(l, { style: "unit", unit: "byte" });',
      'new Intl.RelativeTimeFormat(l, { style: "narrow" });',
      "const a = s.style.overflowAnchor;",
      'if (r.style === "unit") {}',
      'n.dataset.style = "x";',
      "n.styleSheet = x;",
      'const v = n.style.getPropertyValue("color");',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });
});

describe("checkSource on a page", () => {
  it("reports a class outside the stylesheet in the app's HTML shell", () => {
    const page = [
      "<!doctype html>",
      '<html class="cp" lang="en">',
      '<body><main class="cp-stack app-layout">Don\'t wait</main></body>',
      "</html>",
    ].join("\n");
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "class index.html:3",
    ]);
  });

  it("reports a style in the page, and reads no HTML comment", () => {
    const page = [
      '<!-- <p class="app-old" style="color: red"> -->',
      "<style>p { color: red }</style>",
      "<p style=color:red class=app-card>",
    ].join("\n");
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "style index.html:2",
      "style index.html:3",
      "class index.html:3",
    ]);
  });

  it("scans an inline script as a source, on the page's lines", () => {
    const page = [
      "<!doctype html>",
      '<script type="module">',
      "  el.style.cssText = s;",
      '  el.className = "app-card";',
      "  const t = '<p class=\"app-row\">';",
      "</script>",
      '<script src="./app.js"></script>',
    ].join("\n");
    expect(checkSource("index.html", page).map((f) => [f.rule, f.where, f.detail])).toEqual([
      ["style", "index.html:3", "a cssText write"],
      ["class", "index.html:4", 'class "app-card" is not in the stylesheet'],
      ["class", "index.html:5", 'class "app-row" is not in the stylesheet'],
    ]);
  });
});

describe("checkSource, icons", () => {
  const forms: [string, string][] = [
    [
      "a data-cp-icon= in a template",
      'const t = `<span class="cp-icon" data-cp-icon="app-star">`;',
    ],
    ["an unquoted data-cp-icon= in a string", "const t = '<span data-cp-icon=app-star>';"],
    ["setAttribute data-cp-icon", 'n.setAttribute("data-cp-icon", "app-star");'],
    ["a data-cp-icon key in el()", 'el("span", { "data-cp-icon": "app-star" });'],
    ["a dataset write", 'n.dataset.cpIcon = "app-star";'],
    ["an icon() call", 'row.append(icon("app-star"));'],
    ["an icons.icon() call", 'row.append(icons.icon("app-star", "lg"));'],
  ];
  it.each(forms)("reports a glyph outside the package's in %s", (_, text) => {
    expect(found(text)).toEqual([
      ["icon", `${PATH}:1`, 'glyph "app-star" is not one of ui\'s icons'],
    ]);
  });

  it("passes a shipped glyph, a computed one and a look-alike call", () => {
    const text = [
      'const t = `<span class="cp-icon" data-cp-icon="zap">`;',
      'const u = `<span data-cp-icon="${name}">`;',
      'n.setAttribute("data-cp-icon", name);',
      'row.append(icon("refresh-cw"), icons.icon(name));',
      'favicon("app-star");',
      'n.dataset.cpIconSize = "lg";',
    ].join("\n");
    expect(found(text)).toEqual([]);
  });

  it("reports a glyph outside the package's in the app's page", () => {
    const page = '<span class="cp-icon" data-cp-icon="app-star" aria-hidden="true"></span>';
    expect(checkSource("index.html", page).map((f) => `${f.rule} ${f.where}`)).toEqual([
      "icon index.html:1",
    ]);
  });
});

describe("checkSource, other windows", () => {
  const forms: [string, string][] = [
    ["window.parent", "window.parent.postMessage(m, origin);"],
    ["self.top", "if (self.top !== self) {}"],
    ["globalThis.opener", "const o = globalThis.opener;"],
    ["window.frameElement", "const f = window.frameElement;"],
    ["an optional window?.opener", "window?.opener?.focus();"],
    ["a bare frameElement", "const f = frameElement;"],
    ["window.open", 'window.open("/help", "_blank");'],
    ["document.open", "document.open();"],
  ];
  it.each(forms)("reports %s", (_, text) => {
    expect(rules(text)).toEqual([`window ${PATH}:1`]);
  });

  it("passes a bare top, parent or open, a member of another object and a look-alike name", () => {
    const text = [
      "const top = rect.top;",
      "walk(parent);",
      "open(dialog);",
      "dialog.open = true;",
      "node.parentElement?.remove();",
      "const w = window.innerWidth + window.topBar;",
      "myframeElement.focus();",
      "const s = 'window.open(x)';",
      "// window.parent",
    ].join("\n");
    expect(found(text)).toEqual([]);
  });
});

// Each row: what it spells, the file, its text, and the `rule path:line` findings.
type Row = [string, string, string, string[]];
const spelled = (file: string, text: string) =>
  checkSource(file, text).map((f) => `${f.rule} ${f.where}`);
const HTML = "index.html";

describe("checkSource, class spellings", () => {
  const rows: Row[] = [
    ["an upper-case CLASS= on a page", HTML, '<p CLASS="app-card">', ["class index.html:1"]],
    [
      "a mixed-case Class= in a template",
      PATH,
      "const t = `<p Class=app-card>`;",
      [`class ${PATH}:1`],
    ],
    ["a className index", PATH, 'n["className"] = "app-card";', [`class ${PATH}:1`]],
    ["a classList index", PATH, 'n["classList"].add("app-card");', [`class ${PATH}:1`]],
    ["a classList method index", PATH, 'n.classList["add"]("app-card");', [`class ${PATH}:1`]],
    [
      "a ?: branch of className",
      PATH,
      'n.className = on ? "cp-stack" : "app-card";',
      [`class ${PATH}:1`],
    ],
    ["a ?? branch of className", PATH, 'n.className = name ?? "app-card";', [`class ${PATH}:1`]],
    ["a || branch of className", PATH, 'n.className = name || "app-card";', [`class ${PATH}:1`]],
    [
      "a ?: branch in classList.add",
      PATH,
      'n.classList.add(on ? "app-card" : "cp-stack");',
      [`class ${PATH}:1`],
    ],
    [
      "a ?: branch in setAttribute",
      PATH,
      'n.setAttribute("class", on ? "app-card" : "");',
      [`class ${PATH}:1`],
    ],
    [
      "a ?: branch in an el() key",
      PATH,
      'el("p", { class: on ? "cp-stack" : "app-card" });',
      [`class ${PATH}:1`],
    ],
    [
      "a ?: branch in a template's class",
      PATH,
      'const t = `<p class="${on ? "app-card" : "cp-stack"}">`;',
      [`class ${PATH}:1`],
    ],
    [
      "setAttributeNS class",
      PATH,
      'n.setAttributeNS(null, "class", "app-card");',
      [`class ${PATH}:1`],
    ],
    [
      "a className after a postfix ++ and a division",
      PATH,
      'a++ / 2; n.className = "app-x";',
      [`class ${PATH}:1`],
    ],
    [
      "a className after a postfix -- and a division",
      PATH,
      'a-- / 2; n.className = "app-x";',
      [`class ${PATH}:1`],
    ],
    [
      "markup in a text/html script",
      HTML,
      '<script type="text/html"><p class="app-card"></p></script>',
      ["class index.html:1"],
    ],
    [
      "a classic script",
      HTML,
      '<script type="text/javascript">n.className = "app-card";</script>',
      ["class index.html:1"],
    ],
    [
      "an on* attribute's script",
      HTML,
      "<button onclick=\"this.className='app-x'\">",
      ["class index.html:1"],
    ],
    [
      "a code language class on a div in a page",
      HTML,
      '<div class="language-go">',
      ["class index.html:1"],
    ],
    [
      "a code language class on a div in a template",
      PATH,
      'const t = `<div class="language-go">`;',
      [`class ${PATH}:1`],
    ],
    ["a concatenated class, left unread", PATH, 'n.className = "cp-" + kind;', []],
    ["two system branches", PATH, 'n.className = on ? "cp-stack" : "cp-cluster";', []],
    ["a code language class on code", HTML, '<pre><code class="language-go">x</code></pre>', []],
    ["class= inside another attribute's value", HTML, '<p title="class=app-x">', []],
    [
      "class= inside a template's attribute value",
      PATH,
      "const t = `<p title='a class=app-x'>`;",
      [],
    ],
    ["a src script's body", HTML, '<script src="./a.js">n.className = "app-card";</script>', []],
    [
      "a JSON script",
      HTML,
      '<script type="application/json">{"a": "<p class=\\"app-card\\">"}</script>',
      [],
    ],
    [
      "an import map",
      HTML,
      '<script type="importmap">{"imports": {"<p class=app-x>": "./a.js"}}</script>',
      [],
    ],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, style spellings", () => {
  const rows: Row[] = [
    ["an upper-case STYLE= on a page", HTML, '<p STYLE="color: red">', ["style index.html:1"]],
    [
      "a mixed-case Style= in a template",
      PATH,
      'const t = `<p Style="color: red">`;',
      [`style ${PATH}:1`],
    ],
    ["a style index assignment", PATH, 'el["style"] = s;', [`style ${PATH}:1`]],
    [
      "a cssText index through a style index",
      PATH,
      'n["style"]["cssText"] = s;',
      [`style ${PATH}:1`],
    ],
    [
      "a setProperty through a style index",
      PATH,
      'n["style"].setProperty("color", "red");',
      [`style ${PATH}:1`],
    ],
    ["a setProperty index", PATH, 'n.style["setProperty"]("color", "red");', [`style ${PATH}:1`]],
    ["a standard property index", PATH, 'n["style"]["color"] = "red";', [`style ${PATH}:1`]],
    [
      "setAttributeNS style",
      PATH,
      'n.setAttributeNS(null, "style", "color: red");',
      [`style ${PATH}:1`],
    ],
    [
      "a ?: branch of setAttribute's name",
      PATH,
      'n.setAttribute(on ? "style" : "title", v);',
      [`style ${PATH}:1`],
    ],
    ["addRule", PATH, 'sheet.addRule(".a", "color: red");', [`style ${PATH}:1`]],
    ["an addRule index", PATH, 'sheet["addRule"](".a", "color: red");', [`style ${PATH}:1`]],
    ["an insertRule index", PATH, 'sheet["insertRule"](".a { color: red }");', [`style ${PATH}:1`]],
    [
      "a ?: branch outside the list",
      PATH,
      'n.style.setProperty(on ? "--cp-track-at" : "color", v);',
      [`style ${PATH}:1`],
    ],
    [
      "an on* attribute's script",
      HTML,
      "<button onclick=\"this.style.cssText='color: red'\">",
      ["style index.html:1"],
    ],
    [
      "a style element in a text/html script",
      HTML,
      '<script type="text/html"><style>p {}</style></script>',
      ["style index.html:1"],
    ],
    [
      "two listed branches",
      PATH,
      'n.style.setProperty(on ? "--cp-track-at" : "--cp-sticky-top", v);',
      [],
    ],
    ["a ?? branch that is listed", PATH, 'n.style.setProperty(name ?? "--cp-list-h", v);', []],
    ["style= inside another attribute's value", HTML, '<p title="style=color:red">', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, icon spellings", () => {
  const rows: Row[] = [
    [
      "an upper-case DATA-CP-ICON= on a page",
      HTML,
      '<span DATA-CP-ICON="app-star">',
      ["icon index.html:1"],
    ],
    [
      "a mixed-case Data-Cp-Icon= in a template",
      PATH,
      'const t = `<span Data-Cp-Icon="app-star">`;',
      [`icon ${PATH}:1`],
    ],
    ["a dataset index", PATH, 'n["dataset"].cpIcon = "app-star";', [`icon ${PATH}:1`]],
    [
      "a ?: branch in icon()",
      PATH,
      'row.append(icon(on ? "zap" : "app-star"));',
      [`icon ${PATH}:1`],
    ],
    [
      "a ?? branch in setAttribute",
      PATH,
      'n.setAttribute("data-cp-icon", name ?? "app-star");',
      [`icon ${PATH}:1`],
    ],
    [
      "a || branch of a dataset write",
      PATH,
      'n.dataset.cpIcon = name || "app-star";',
      [`icon ${PATH}:1`],
    ],
    [
      "a ?: branch in a template's data-cp-icon",
      PATH,
      'const t = `<span data-cp-icon="${on ? "zap" : "app-star"}">`;',
      [`icon ${PATH}:1`],
    ],
    [
      "setAttributeNS data-cp-icon",
      PATH,
      'n.setAttributeNS(null, "data-cp-icon", "app-star");',
      [`icon ${PATH}:1`],
    ],
    ["two shipped branches", PATH, 'row.append(icon(on ? "zap" : "refresh-cw"));', []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, other-window spellings", () => {
  const rows: Row[] = [
    ["a window index", PATH, 'window["parent"].postMessage(m, o);', [`window ${PATH}:1`]],
    ["a globalThis index", PATH, 'globalThis["top"].focus();', [`window ${PATH}:1`]],
    ["a document open index", PATH, 'document["open"]();', [`window ${PATH}:1`]],
    ["a window open index", PATH, 'window["open"]("/help");', [`window ${PATH}:1`]],
    ["window.window", PATH, "window.window.parent.focus();", [`window ${PATH}:1`]],
    ["self.globalThis", PATH, "self.globalThis.top.focus();", [`window ${PATH}:1`]],
    ["document.defaultView", PATH, "document.defaultView.opener.focus();", [`window ${PATH}:1`]],
    ["window.document.open", PATH, "window.document.open();", [`window ${PATH}:1`]],
    ["a destructured parent", PATH, "const { parent } = window;", [`window ${PATH}:1`]],
    [
      "a renamed destructured opener",
      PATH,
      "const { opener: o } = globalThis;",
      [`window ${PATH}:1`],
    ],
    ["an alias of window", PATH, "const w = window;\nw.parent.focus();", [`window ${PATH}:2`]],
    [
      "an alias of document.defaultView",
      PATH,
      "const v = document.defaultView;\nv.top.focus();",
      [`window ${PATH}:2`],
    ],
    [
      "an on* attribute's script",
      HTML,
      '<button onclick="window.parent.x()">',
      ["window index.html:1"],
    ],
    ["a destructured width", PATH, "const { innerWidth } = window;", []],
    ["an alias's own member", PATH, "const w = window;\nconst h = w.innerHeight;", []],
    ["a dialog's open index", PATH, 'dialog["open"] = true;', []],
    ["another object's window", PATH, "frame.window.parent.focus();", []],
  ];
  it.each(rows)("%s", (_, file, text, want) => {
    expect(spelled(file, text)).toEqual(want);
  });
});

describe("checkSource, elements", () => {
  it("reports an element the app defines", () => {
    expect(rules('customElements.define("app-card", Card);')).toEqual([`element ${PATH}:1`]);
  });
});

describe("checkSource on a screen", () => {
  it("passes a screen drawn with the library's classes and its own seed properties", () => {
    const screen = [
      'import { el } from "@cplieger/reactive/dom";',
      "",
      "export function library(items: readonly string[]): HTMLElement {",
      '  const list = el("ul", { class: "cp-list" });',
      "  for (const item of items) {",
      '    list.append(el("li", {}, el("span", { class: "cp-cell-stack" }, item)));',
      "  }",
      '  const track = el("div", { class: "cp-stack", "data-gap": "sm" }, list);',
      '  track.style.setProperty("--cp-track-at", "40%");',
      '  track.classList.toggle("cp-stack", true);',
      "  return track;",
      "}",
    ].join("\n");
    expect(found(screen)).toEqual([]);
  });

  const pages = readdirSync(SYSTEM_PAGES).filter((f) => f.endsWith(".html"));

  it("finds ui's reference pages", () => {
    expect(pages).toContain("library.html");
  });

  const classOf = (f: Finding) =>
    f.rule === "class" ? /^class "(.*)" is/.exec(f.detail)?.[1] : undefined;

  it.each(pages)("passes ui's reference page %s, but for the classes pending there", (page) => {
    const pending = Object.hasOwn(PENDING, page) ? (PENDING[page] ?? {}) : {};
    const out = checkSource(`docs/system/${page}`, readFileSync(join(SYSTEM_PAGES, page), "utf8"));
    const listed = (f: Finding) => {
      const name = classOf(f);
      return name !== undefined && Object.hasOwn(pending, name);
    };
    expect(out.filter((f) => !listed(f))).toEqual([]);
    const still = new Set(out.filter(listed).map(classOf));
    expect(
      Object.keys(pending).filter((c) => !still.has(c)),
      "drop it from PENDING",
    ).toEqual([]);
  });

  it("lists pending classes only for pages that exist", () => {
    expect(Object.keys(PENDING).filter((p) => !pages.includes(p))).toEqual([]);
  });
});
