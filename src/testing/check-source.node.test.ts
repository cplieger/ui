import { describe, expect, it } from "vitest";

import { checkSource } from "./testing.js";

const PATH = "src/screens/library.ts";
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
});
