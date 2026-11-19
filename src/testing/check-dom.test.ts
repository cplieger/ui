import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createIcons } from "../foundations/icons/icons.js";
import { drawSvg } from "./drawings.js";
import { constructSheet } from "./sheets.js";
import { checkDOM, type Finding } from "./testing.js";

const SVG = "http://www.w3.org/2000/svg";

let before: string[] = [];
let harness: Element[] = [];
const urls: string[] = [];

beforeAll(() => {
  before = [...document.styleSheets].flatMap((s) => (s.href === null ? [] : [s.href]));
  harness = [...document.querySelectorAll("style")];
});

afterEach(() => {
  document.adoptedStyleSheets = [];
  for (const n of document.querySelectorAll("[data-fixture]")) {
    n.remove();
  }
  for (const u of urls.splice(0)) {
    URL.revokeObjectURL(u);
  }
});

function host(html: string): HTMLElement {
  const box = document.createElement("div");
  box.dataset["fixture"] = "";
  // Static test markup, never caller text.
  box.setHTMLUnsafe(html);
  document.body.append(box);
  return box;
}

function sheetURL(css: string): string {
  const u = URL.createObjectURL(new Blob([css], { type: "text/css" }));
  urls.push(u);
  return u;
}

async function link(parent: Node, href: string): Promise<HTMLLinkElement> {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  l.dataset["fixture"] = "";
  const loaded = new Promise((resolve, reject) => {
    l.addEventListener("load", resolve, { once: true });
    l.addEventListener("error", reject, { once: true });
  });
  parent.appendChild(l);
  await loaded;
  return l;
}

const check = (root: ParentNode, styles: readonly string[] = []): readonly Finding[] =>
  checkDOM(root, { styles: [...before, ...styles] });
const rules = (fs: readonly Finding[]) => fs.map((f) => f.rule);
const node = (where: string) => document.querySelector(where);

describe("checkDOM, the tree", () => {
  it("reports a class outside the stylesheet, naming its node", () => {
    const box = host('<div class="cp-stack"><span class="cp-chip app-card"></span></div>');
    const out = check(box);
    expect(rules(out)).toEqual(["class"]);
    expect(out[0]?.detail).toContain("app-card");
    expect(node(out[0]?.where ?? "")).toBe(box.querySelector("span"));
  });

  it("passes the language-<tag> class that marks code's language, and reports another prefix", () => {
    const box = host('<pre><code class="language-go"></code></pre><code class="lang-go"></code>');
    const out = check(box);
    expect(rules(out)).toEqual(["class"]);
    expect(out[0]?.detail).toContain("lang-go");
  });

  it("reports the language-<tag> class on an element other than code", () => {
    const box = host('<div class="language-go"></div><pre class="language-go"></pre>');
    const out = check(box);
    expect(rules(out)).toEqual(["class", "class"]);
    expect(out.map((f) => node(f.where))).toEqual([
      box.querySelector("div"),
      box.querySelector("pre"),
    ]);
  });

  it("reports an inline property outside the list, and passes ui's own and a shorthand's longhands", () => {
    const box = host('<p class="cp-stack"></p><p></p>');
    const [ours, theirs] = box.querySelectorAll("p") as unknown as [HTMLElement, HTMLElement];
    ours.style.setProperty("--cp-track-at", "40%");
    ours.style.inset = "0";
    ours.style.setProperty("--cp-sticky-top", "4rem");
    theirs.style.color = "red";
    const out = check(box);
    expect(rules(out)).toEqual(["style"]);
    expect(out[0]?.detail).toContain("color");
    expect(node(out[0]?.where ?? "")).toBe(theirs);
  });

  it("reports a custom element and a customized built-in the library does not define", () => {
    const box = host('<app-card></app-card><button is="app-button" type="button"></button>');
    const out = check(box);
    expect(rules(out)).toEqual(["element", "element"]);
    expect(out.map((f) => node(f.where))).toEqual([
      box.querySelector("app-card"),
      box.querySelector("button"),
    ]);
  });

  it("walks an open shadow root", () => {
    const box = host("<div></div>");
    const shadow = (box.firstElementChild as HTMLElement).attachShadow({ mode: "open" });
    shadow.setHTMLUnsafe('<span class="app-card"></span>');
    const out = check(box);
    expect(rules(out)).toEqual(["class"]);
    const [outer, inner] = (out[0]?.where ?? "").split(" >>> ");
    expect(node(outer ?? "")).toBe(box.firstElementChild);
    expect(inner).toMatch(/span/);
  });

  it("reports a style element once, in the body, the head and a shadow root", () => {
    const box = host("<style>.a { color: red }</style><div></div>");
    const head = document.createElement("style");
    head.dataset["fixture"] = "";
    head.textContent = ".b { color: red }";
    document.head.append(head);
    const shadow = (box.querySelector("div") as HTMLElement).attachShadow({ mode: "open" });
    shadow.setHTMLUnsafe("<style>.c { color: red }</style>");
    const out = check(document).filter(
      (f) => f.where.includes(" >>> ") || !harness.includes(node(f.where) as Element),
    );
    expect(rules(out)).toEqual(["css", "css", "css"]);
    expect(
      out
        .map((f) => f.where)
        .filter((w) => !w.includes(" >>> "))
        .map(node),
    ).toEqual(expect.arrayContaining([head, box.querySelector("style")]));
  });

  it("reports nothing for a screen drawn with the library", () => {
    const box = host(
      '<main class="cp-stack"><ul class="cp-list"><li><span class="cp-cell-stack">A</span></li></ul></main>',
    );
    expect(check(box)).toEqual([]);
  });
});

describe("checkDOM, icons and drawings", () => {
  it("reports a glyph outside the package's icons, and passes a shipped one", () => {
    const box = host(
      '<span class="cp-icon" data-cp-icon="zap" aria-hidden="true"></span><span class="cp-icon" data-cp-icon="app-star" aria-hidden="true"></span>',
    );
    const out = check(box);
    expect(out.map((f) => [f.rule, f.detail])).toEqual([
      ["icon", 'glyph "app-star" is not one of ui\'s icons'],
    ]);
    expect(node(out[0]?.where ?? "")).toBe(box.querySelectorAll("span")[1]);
  });

  it("reports an app's own SVG once, its inner drawing and nested SVG not again", () => {
    const box = host(
      '<div class="cp-stack"><svg viewBox="0 0 2 2"><svg><path class="app-line" d="M0 0"></path></svg><image href="x.svg"></image></svg></div>',
    );
    const out = check(box);
    expect(rules(out)).toEqual(["icon"]);
    expect(node(out[0]?.where ?? "")).toBe(box.querySelector("svg"));
  });

  it("reports an img showing an SVG file, and passes another image", () => {
    const box = host(
      '<img alt="" src="/assets/star.svg"><img alt="" src="/assets/star.svg?v=2"><img alt="" src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E"><img alt="" src="/assets/photo.png">',
    );
    const imgs = [...box.querySelectorAll("img")];
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "icon", "icon"]);
    expect(out.map((f) => node(f.where))).toEqual(imgs.slice(0, 3));
  });

  it("passes an SVG and an SVG image inside the app's mark", () => {
    const box = host(
      '<a class="cp-wordmark" href="/"><span class="cp-mark"><svg viewBox="0 0 1 1"><path class="app-line" style="fill: red" d="M0 0"></path><font-face></font-face><image href="/m.svg"></image></svg></span></a><span class="cp-mark"><img alt="" src="/logo.svg"></span>',
    );
    expect(check(box)).toEqual([]);
  });

  it("reports an image or use inside ui's drawing that pulls in an SVG file", () => {
    const box = host("");
    const drawing = drawSvg({ viewBox: "0 0 1 1" });
    const [image, use] = [
      ["image", "/x.svg"],
      ["use", "/sprite.svg#a"],
      ["image", "/p.png"],
      ["use", "#a"],
    ].map(([tag, href]) => {
      const n = document.createElementNS(SVG, tag ?? "");
      n.setAttribute("href", href ?? "");
      drawing.append(n);
      return n;
    });
    box.append(drawing);
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "icon"]);
    expect(out.map((f) => node(f.where))).toEqual([image, use]);
  });

  it("reports each frame and embedded document, and does not walk into one", () => {
    const box = host(
      '<iframe title="x" srcdoc="<p class=app-in></p>"></iframe><object><span class="app-fallback"></span></object><embed>',
    );
    for (const tag of ["frame", "fencedframe"]) {
      const n = document.createElement(tag);
      n.append(Object.assign(document.createElement("span"), { className: "app-inside" }));
      box.append(n);
    }
    const out = check(box);
    expect(rules(out)).toEqual(["element", "element", "element", "element", "element"]);
    expect(out.map((f) => node(f.where)?.localName)).toEqual([
      "iframe",
      "object",
      "embed",
      "frame",
      "fencedframe",
    ]);
  });

  it("reports a style element inside an svg, in the app's mark and in a drawing of ui's", () => {
    const box = host(
      '<span class="cp-mark"><svg viewBox="0 0 1 1"><style>path { fill: red }</style><path d="M0 0"></path></svg></span>',
    );
    const drawing = drawSvg({ viewBox: "0 0 1 1" });
    const style = document.createElementNS(SVG, "style");
    style.textContent = "path { fill: red }";
    drawing.append(style);
    box.append(drawing);
    const out = check(box);
    expect(rules(out)).toEqual(["css", "css"]);
    expect(out.map((f) => node(f.where))).toEqual([box.querySelector("svg > style"), style]);
  });

  it("reads a foreignObject's content as HTML, in the app's mark and in a drawing of ui's", () => {
    const box = host(
      '<span class="cp-mark"><svg viewBox="0 0 1 1"><foreignObject width="1" height="1"><div class="app-x" style="color: red"><iframe title="x"></iframe></div></foreignObject></svg></span>',
    );
    const drawing = drawSvg({ viewBox: "0 0 1 1" });
    const fo = document.createElementNS(SVG, "foreignObject");
    const span = Object.assign(document.createElement("span"), { className: "app-y" });
    fo.append(span);
    drawing.append(fo);
    box.append(drawing);
    const out = check(box);
    expect(rules(out)).toEqual(["class", "style", "element", "class"]);
    expect(out.map((f) => node(f.where))).toEqual([
      box.querySelector("foreignObject > div"),
      box.querySelector("foreignObject > div"),
      box.querySelector("iframe"),
      span,
    ]);
  });

  it("reports an app's own SVG once, then its style element and foreignObject content", () => {
    const box = host(
      '<svg viewBox="0 0 2 2"><style>path { fill: red }</style><svg><path class="app-line" d="M0 0"></path></svg><foreignObject width="1" height="1"><span class="app-y"></span></foreignObject></svg>',
    );
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "css", "class"]);
    expect(out.map((f) => node(f.where))).toEqual([
      box.querySelector("svg"),
      box.querySelector("style"),
      box.querySelector("span"),
    ]);
  });

  it("reports each image source showing an SVG, and passes raster ones", () => {
    const box = host(
      [
        '<img alt="" srcset="/a.png 1x, /a.svg 2x">',
        '<img alt="" src="/b.png" srcset="data:image/svg+xml,%3Csvg%3E%3C/svg%3E 2x">',
        '<picture><source type="image/svg+xml" srcset="/c"><img alt="" src="/c.png"></picture>',
        '<picture><source srcset="/d.svg 600w, /d.png 300w" sizes="50vw"><img alt="" src="/d.png"></picture>',
        '<input type="Image" alt="Go" src="/go.svg">',
        '<img alt="" srcset="/e.png 1x, /e-2x.png 2x">',
        '<picture><source type="image/webp" srcset="/f.webp"><img alt="" src="/f.png"></picture>',
        '<input type="image" alt="Go" src="/go.png">',
      ].join(""),
    );
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "icon", "icon", "icon", "icon"]);
    expect(out.map((f) => node(f.where))).toEqual([
      box.querySelectorAll("img")[0],
      box.querySelectorAll("img")[1],
      box.querySelectorAll("source")[0],
      box.querySelectorAll("source")[1],
      box.querySelector("input"),
    ]);
  });

  it("reads a srcset's URL up to ASCII whitespace and skips a candidate it cannot parse", () => {
    const box = host(
      [
        '<img alt="" srcset="/g.png\u00a0/g.svg 1x">',
        '<img alt="" srcset="/h.png\v.svg">',
        '<img alt="" srcset="/i.svg\u00a01x">',
        '<img alt="" srcset="/j.svg 1X">',
        '<img alt="" srcset="/k.svg 1x 2x">',
        '<img alt="" srcset="/l.svg 1x\u00a0">',
      ].join(""),
    );
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "icon"]);
    expect(out.map((f) => node(f.where))).toEqual([
      box.querySelectorAll("img")[0],
      box.querySelectorAll("img")[1],
    ]);
  });

  it("passes SVG image sources inside the app's mark", () => {
    const box = host(
      '<span class="cp-mark"><picture><source type="image/svg+xml" srcset="/logo"><img alt="" src="/logo.png" srcset="/logo.svg 2x"></picture></span>',
    );
    expect(check(box)).toEqual([]);
  });
});

describe("checkDOM, the icon image", () => {
  const glyph = (name: string | null, image: string): HTMLElement => {
    const span = document.createElement("span");
    span.className = "cp-icon";
    if (name !== null) {
      span.setAttribute("data-cp-icon", name);
    }
    span.style.setProperty("--cp-icon-image", image);
    return span;
  };
  const indexes = (out: readonly Finding[], all: readonly Element[]) =>
    out.map((f) => all.indexOf(node(f.where) as Element));

  it("reports an inline image whose file is not the element's glyph", () => {
    const box = host("");
    const spans = [
      glyph("zap", 'url("/own/logo.svg")'),
      glyph("zap", 'url("/static/icons/zap-off.svg")'),
      glyph("zap", 'url("data:image/svg+xml,%3Csvg%3E%3C/svg%3E")'),
      glyph("zap", 'url("/static/icons/zap.png")'),
      glyph("zap", 'url("/static/icons/refresh-cw.svg")'),
    ];
    box.append(...spans);
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "icon", "icon", "icon", "icon"]);
    expect(indexes(out, spans)).toEqual([0, 1, 2, 3, 4]);
    expect(out[0]?.detail).toContain("zap");
  });

  it("reports another glyph's file whose name starts with the element's glyph", () => {
    const box = host("");
    const spans = [
      glyph("bell", 'url("/static/icons/bell-ring-filled.svg")'),
      glyph("bell", 'url("/assets/bell-ring-AbCd12_-.svg")'),
      glyph("arrow-up", "url(/assets/arrow-up-down.svg)"),
    ];
    box.append(...spans);
    const out = check(box);
    expect(rules(out)).toEqual(["icon", "icon", "icon"]);
    expect(indexes(out, spans)).toEqual([0, 1, 2]);
  });

  it("decodes a CSS escape in the URL before reading the file name", () => {
    const box = host("");
    box.append(glyph("zap", 'url("/static/icons/\\7a ap.svg")'));
    expect(check(box)).toEqual([]);
  });

  it("reports an inline image on an element with no glyph", () => {
    const box = host("");
    const spans = [glyph(null, 'url("/static/icons/zap.svg")')];
    box.append(...spans);
    const out = check(box);
    expect(rules(out)).toEqual(["icon"]);
    expect(indexes(out, spans)).toEqual([0]);
  });

  it("passes the glyph's own file, content-hashed or not, and a query or fragment after it", () => {
    const box = host("");
    box.append(
      glyph("zap", 'url("/static/icons/zap.svg")'),
      glyph("zap", "url(/assets/zap-AbCd12_-.svg)"),
      glyph("zap", 'url("zap.svg?v=2")'),
      glyph("zap", 'url("https://cdn.example/icons/zap.svg#a")'),
      glyph("refresh-cw", "url('/static/icons/refresh-cw-Zz09_-Aa.svg')"),
    );
    expect(check(box)).toEqual([]);
  });

  it("passes createIcons' spans, from a prefix and from a resolver", () => {
    const box = host("");
    box.append(
      createIcons({ base: "/static/icons/" }).icon("zap"),
      createIcons({ url: (n) => `/assets/${n}-AbCd12_-.svg` }).icon("refresh-cw", "lg"),
    );
    expect(check(box)).toEqual([]);
  });
});

describe("checkDOM, the sheets", () => {
  it("reports a linked sheet outside the bundle's style entries, and passes one inside", async () => {
    const theirs = sheetURL(".a { color: red }");
    const ours = sheetURL(".b { color: blue }");
    await link(document.head, theirs);
    await link(document.head, ours);
    const out = check(document.body, [ours]);
    expect(out.map((f) => [f.rule, f.where])).toEqual([["css", theirs]]);
  });

  it("reports a sheet linked in an open shadow root outside the entries, and passes one inside", async () => {
    const box = host("<div></div><div></div>");
    const [a, b] = box.querySelectorAll("div") as unknown as [HTMLElement, HTMLElement];
    const theirs = sheetURL(".a { color: red }");
    const ours = sheetURL(".b { color: blue }");
    await link(a.attachShadow({ mode: "open" }), theirs);
    await link(b.attachShadow({ mode: "open" }), ours);
    const out = check(box, [ours]);
    expect(out.map((f) => [f.rule, f.where])).toEqual([["css", theirs]]);
  });

  it("reports a sheet an entry imports from outside the entries", async () => {
    const theirs = sheetURL(".a { color: red }");
    const kept = sheetURL(".b { color: blue }");
    const entry = sheetURL(`@import url("${theirs}");\n@import url("${kept}");`);
    await link(document.head, entry);
    await expect.poll(() => [...document.styleSheets].some((s) => s.href === entry)).toBe(true);
    const out = check(document.body, [entry, kept]);
    expect(out.map((f) => [f.rule, f.where])).toEqual([["css", theirs]]);
  });

  it("reports an import whose URL does not parse, as written", async () => {
    const entry = sheetURL('@import url("//a b.css");');
    await link(document.head, entry).catch(() => undefined);
    await expect.poll(() => [...document.styleSheets].some((s) => s.href === entry)).toBe(true);
    const out = check(document.body, [entry]);
    expect(out.map((f) => [f.rule, f.where])).toEqual([["css", "//a b.css"]]);
  });

  it("reports a sheet the app constructed and adopted, in the document and a shadow root", () => {
    const box = host("<div></div>");
    const shadow = (box.firstElementChild as HTMLElement).attachShadow({ mode: "open" });
    const app = new CSSStyleSheet();
    app.replaceSync(".a { color: red }");
    document.adoptedStyleSheets = [app];
    shadow.adoptedStyleSheets = [app];
    const out = check(document.body);
    expect(rules(out)).toEqual(["css", "css"]);
    expect(out[1]?.where.split(" >>> ")[0]).toBeTruthy();
    expect(node(out[1]?.where.split(" >>> ")[0] ?? "")).toBe(box.firstElementChild);
  });

  it("passes a sheet the library constructed", () => {
    const box = host("<div></div>");
    const shadow = (box.firstElementChild as HTMLElement).attachShadow({ mode: "open" });
    const ours = constructSheet(".cp-x { color: red }");
    expect(ours.cssRules.length).toBe(1);
    document.adoptedStyleSheets = [ours];
    shadow.adoptedStyleSheets = [ours];
    expect(check(document.body)).toEqual([]);
  });

  it("reports an app sheet whose rules copy the library's", () => {
    const copy = new CSSStyleSheet();
    copy.replaceSync(".cp-x { color: red }");
    constructSheet(".cp-x { color: red }");
    document.adoptedStyleSheets = [copy];
    expect(rules(check(document.body))).toEqual(["css"]);
  });
});
