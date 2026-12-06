import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createIcons } from "../foundations/icons/icons.js";
import { qrCode } from "../media/qr/qr.js";
import { APP_STYLE, SEEDS_AND_LOGO } from "./test-helpers/fixtures.js";
import { checkDOM, type Finding } from "./testing.js";

let harness: string[] = [];
const urls: string[] = [];
const icons = createIcons({ base: "/icons/" });

beforeAll(() => {
  harness = [...document.styleSheets].flatMap((s) => (s.href === null ? [] : [s.href]));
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

function host(html = ""): HTMLElement {
  const box = document.createElement("div");
  box.dataset["fixture"] = "";
  // Static test markup, never caller text.
  box.setHTMLUnsafe(html);
  document.body.append(box);
  return box;
}

async function link(href: string): Promise<void> {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  l.dataset["fixture"] = "";
  const loaded = new Promise((resolve, reject) => {
    l.addEventListener("load", resolve, { once: true });
    l.addEventListener("error", reject, { once: true });
  });
  document.head.append(l);
  await loaded;
}

function sheetURL(css: string): string {
  const u = URL.createObjectURL(new Blob([css], { type: "text/css" }));
  urls.push(u);
  return u;
}

const check = (root: ParentNode, styles: readonly string[] = []): readonly Finding[] =>
  checkDOM(root, { styles: [...harness, ...styles], icons: { base: "/icons/" } });
const said = (fs: readonly Finding[]) => fs.map((f) => `${f.rule}: ${f.detail}`);

describe("checkDOM on an app's rendered page", () => {
  it("passes the page that draws nothing of its own, its logo an <svg> in .cp-mark", () => {
    expect(check(host(SEEDS_AND_LOGO.html))).toEqual([]);
  });

  it("fails the page that renders the app's own layout class", () => {
    const box = host(APP_STYLE.html);
    const out = check(box);
    expect(said(out)).toEqual(['class: class "app-board" is not in the stylesheet']);
    expect(document.querySelector(out[0]?.where ?? "")).toBe(box.querySelector(".app-board"));
  });

  it("fails the app's stylesheet rendered as a <style>", () => {
    const box = host(SEEDS_AND_LOGO.html);
    const style = document.createElement("style");
    style.textContent = APP_STYLE.css;
    box.append(style);
    expect(said(check(box))).toEqual(["css: a <style> element"]);
  });
});

describe("checkDOM, classes", () => {
  it("reports a class however it was written, naming each node", () => {
    const box = host('<p class="cp-chip sx-card"></p>');
    const attr = document.createAttribute("class");
    attr.value = "sx-card";
    const a = document.createElement("div");
    a.setAttributeNode(attr);
    const b = document.createElement("span");
    b.className = "cp-stack";
    box.append(a, b);
    b.classList.add("shell");
    const out = check(box);
    expect(said(out)).toEqual([
      'class: class "sx-card" is not in the stylesheet',
      'class: class "sx-card" is not in the stylesheet',
      'class: class "shell" is not in the stylesheet',
    ]);
    const [first, second, third] = out.map((f) => document.querySelector(f.where));
    expect(first).toBe(box.firstElementChild);
    expect(second).toBe(a);
    expect(third).toBe(b);
  });

  it("passes the language-<tag> class on <code>, and only there", () => {
    const box = host('<pre><code class="language-go"></code></pre><pre class="language-go"></pre>');
    expect(said(check(box))).toEqual(['class: class "language-go" is not in the stylesheet']);
  });

  it("reads open shadow roots, naming the node through the host", () => {
    const box = host();
    const shadow = box.attachShadow({ mode: "open" });
    shadow.setHTMLUnsafe('<p class="sx-card" style="color: red"></p><style>p{}</style>');
    const out = check(box);
    expect(said(out)).toEqual([
      'class: class "sx-card" is not in the stylesheet',
      "style: inline color",
      "css: a <style> element",
    ]);
    expect(out[0]?.where).toMatch(/ >>> p:nth-child\(1\)$/);
  });

  it("reads the root itself", () => {
    const box = host();
    box.className = "app-root";
    expect(said(check(box))).toEqual(['class: class "app-root" is not in the stylesheet']);
    expect(said(check(document.body))).toEqual([
      'class: class "app-root" is not in the stylesheet',
    ]);
  });
});

describe("checkDOM, inline styles", () => {
  it("passes the properties ui writes, longhands of a shorthand too", () => {
    const box = host('<ol class="cp-steps"><li></li></ol>');
    const li = box.querySelector("li");
    li?.style.setProperty("--cp-track-at", "60%");
    li?.style.setProperty("inset", "0");
    li?.style.setProperty("transition", "opacity 1s");
    box.append(icons.icon("circle-x"));
    expect(check(box)).toEqual([]);
  });

  it("reports a property ui does not write, a custom one too, listing each", () => {
    const box = host('<div class="cp-progress"></div><span class="cp-chip"></span>');
    const [bar, chip] = box.children as unknown as [HTMLElement, HTMLElement];
    bar.style.setProperty("--cp-progress", "40%");
    chip.style.color = "red";
    chip.style.setProperty("--gap", "4px");
    expect(said(check(box))).toEqual(["style: inline --cp-progress", "style: inline color, --gap"]);
  });

  it("reports a declaration beside ui's own", () => {
    const span = icons.icon("circle-x");
    span.style.setProperty("background-color", "red");
    const box = host();
    box.append(span);
    expect(said(check(box))).toEqual(["style: inline background-color"]);
  });
});

describe("checkDOM, glyphs", () => {
  it("passes ui's glyph at the URL the app's createIcons resolves", () => {
    const hashed = { url: (n: string) => `/assets/${n}-Bq3x_9Az.svg` };
    const box = host();
    box.append(createIcons(hashed).icon("bell"));
    expect(checkDOM(box, { styles: harness, icons: hashed })).toEqual([]);
  });

  it("reports a glyph's file the app's createIcons does not resolve", () => {
    const box = host();
    box.append(icons.icon("bell"));
    const hashed = { url: (n: string) => `/assets/${String(n.length)}.svg` };
    expect(said(checkDOM(box, { styles: harness, icons: hashed }))).toEqual([
      'icon: --cp-icon-image is not glyph "bell"\'s file',
    ]);
  });

  it("reports a glyph's file when no icons option says where glyphs are served", () => {
    const box = host();
    box.append(icons.icon("bell"));
    expect(said(checkDOM(box, { styles: harness }))).toEqual([
      "icon: --cp-icon-image with no icons option to check it against",
    ]);
  });

  it.each([
    ["app-logo", 'url("/icons/app-logo.svg")', 'icon: glyph "app-logo" is not one of ui\'s icons'],
    [
      "circle-x",
      'url("/icons/other.svg")',
      'icon: --cp-icon-image is not glyph "circle-x"\'s file',
    ],
    ["zap", 'url("/icons/zap-off.svg")', 'icon: --cp-icon-image is not glyph "zap"\'s file'],
    ["zap", 'url("/icons/%E0%A4%A.svg")', 'icon: --cp-icon-image is not glyph "zap"\'s file'],
    [null, 'url("/icons/zap.svg")', "icon: --cp-icon-image with no data-cp-icon"],
  ])("reports glyph %s drawn from %s", (glyph, image, want) => {
    const span = document.createElement("span");
    span.className = "cp-icon";
    if (glyph !== null) {
      span.setAttribute("data-cp-icon", glyph);
    }
    span.setAttribute("style", `--cp-icon-image: ${image}`);
    const box = host();
    box.append(span);
    expect(said(check(box))).toEqual([want]);
  });
});

describe("checkDOM, elements and drawings", () => {
  it("reports a custom element, an is= name and an embedded document", () => {
    const box = host('<sx-card></sx-card><button is="sx-button" class="cp-button"></button>');
    box.append(document.createElement("iframe"));
    expect(said(check(box))).toEqual([
      "element: <sx-card> is not a ui element",
      "element: <sx-button> is not a ui element",
      "element: <iframe> embeds a document",
    ]);
  });

  it("reports a <canvas>, a drawing ui never makes", () => {
    const box = host('<div class="cp-chart"><canvas></canvas></div>');
    expect(said(check(box))).toEqual(["element: a <canvas> draws what ui does not"]);
  });

  it("passes ui's drawings and reports an <svg> of the app's own once", () => {
    const box = host(
      '<span class="cp-sparkline"><span><svg><path class="line"></path></svg></span></span>' +
        '<button class="cp-button"><svg><path class="x"></path></svg></button>',
    );
    box.append(qrCode("https://example.com"));
    expect(said(check(box))).toEqual(["icon: an <svg> outside ui's drawings and the app's mark"]);
  });
});

describe("checkDOM, sheets", () => {
  it("passes the bundle's style entry and reports a linked sheet outside it", async () => {
    const entry = sheetURL(".cp {}");
    const other = sheetURL(".sx {}");
    await link(entry);
    await link(other);
    const out = check(document.body, [entry]);
    expect(out).toEqual([
      { rule: "css", where: other, detail: "a linked sheet outside the bundle" },
    ]);
  });

  it("reports a sheet the document or an open shadow root adopts", () => {
    document.adoptedStyleSheets = [new CSSStyleSheet()];
    const box = host();
    box.attachShadow({ mode: "open" }).adoptedStyleSheets = [new CSSStyleSheet()];
    const out = check(box);
    expect(out.map((f) => f.where)).toEqual([
      "adoptedStyleSheets[0]",
      expect.stringMatching(/ >>> adoptedStyleSheets\[0\]$/),
    ]);
    expect(said(out)).toEqual([
      "css: a sheet the app constructed",
      "css: a sheet the app constructed",
    ]);
  });
});

describe("checkDOM, sheets outside the root", () => {
  function headStyle(id: string): void {
    const style = document.createElement("style");
    style.dataset["viteDevId"] = id;
    style.dataset["fixture"] = "";
    style.textContent = ".cp {}";
    document.head.append(style);
  }

  it("reports a sheet linked before the screen renders, outside the entries", async () => {
    const entry = sheetURL(".cp {}");
    await link(sheetURL(".app-extra {}"));
    await link(entry);
    const screen = host(SEEDS_AND_LOGO.html);
    expect(said(check(screen, [entry]))).toEqual(["css: a linked sheet outside the bundle"]);
  });

  it("passes the <style> Vite injects for an entry and reports one it injects for another file", () => {
    headStyle("/home/app/src/app.css");
    headStyle("/home/app/src/extra.css");
    const out = check(host(SEEDS_AND_LOGO.html), ["/src/app.css"]);
    expect(said(out)).toEqual(["css: a <style> element"]);
    expect(document.querySelector(out[0]?.where ?? "")?.getAttribute("data-vite-dev-id")).toBe(
      "/home/app/src/extra.css",
    );
  });

  it("passes the <style> Vite injects for an entry whose name a URL encodes", () => {
    headStyle("/home/app/src/thème.css");
    headStyle("/home/app/src/main app.css");
    headStyle("/home/app/src/100%.css");
    const styles = ["/src/thème.css", "/src/main app.css", "/src/100%.css"];
    expect(said(check(host(SEEDS_AND_LOGO.html), styles))).toEqual([]);
  });

  it("passes the <style> Vite injects for ui's stylesheet with no entry and reports an app file", () => {
    headStyle("/home/app/node_modules/@cplieger/ui/css/system.css");
    headStyle(
      "/home/app/node_modules/.pnpm/@cplieger+ui@1.0.0/node_modules/@cplieger/ui/css/system.css",
    );
    headStyle("C:/app/node_modules/@cplieger/ui/css/system.css");
    headStyle("//server/share/app/node_modules/@cplieger/ui/css/system.css");
    headStyle("/home/app #2/node_modules/@cplieger/ui/css/system.css");
    headStyle("/home/app/src/other.css");
    const out = check(host(SEEDS_AND_LOGO.html));
    expect(said(out)).toEqual(["css: a <style> element"]);
    expect(document.querySelector(out[0]?.where ?? "")?.getAttribute("data-vite-dev-id")).toBe(
      "/home/app/src/other.css",
    );
  });

  it("passes a link to ui's stylesheet on the page's origin and reports one on another", () => {
    const doc = new DOMParser().parseFromString(
      '<link rel="stylesheet" href="/node_modules/@cplieger/ui/css/system.css">' +
        '<link rel="stylesheet" href="https://cdn.example/node_modules/@cplieger/ui/css/system.css">' +
        '<link rel="stylesheet" href="/node_modules/@cplieger/ui/css/other.css">',
      "text/html",
    );
    expect(checkDOM(doc, { styles: [] }).map((f) => f.where)).toEqual([
      "https://cdn.example/node_modules/@cplieger/ui/css/system.css",
      new URL("/node_modules/@cplieger/ui/css/other.css", doc.baseURI).href,
    ]);
  });
});

describe("checkDOM, authored markup", () => {
  const page = (html: string) => new DOMParser().parseFromString(html, "text/html");

  it("passes only what an app may set inline in its page, before any script runs", () => {
    const doc = page(
      '<ol class="cp-steps"><li style="--cp-track-at: 60%"></li></ol>' +
        '<div class="cp-stack" style="position: fixed"></div>',
    );
    expect(said(checkDOM(doc, { authored: true }))).toEqual(["style: inline position"]);
    expect(checkDOM(doc)).toEqual([]);
  });

  it("reports a sheet the page links outside the entries", () => {
    const doc = page(
      '<link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/x.css">',
    );
    expect(checkDOM(doc, { authored: true, styles: ["/app.css"] })).toEqual([
      {
        rule: "css",
        where: new URL("/x.css", doc.baseURI).href,
        detail: "a linked sheet outside the bundle",
      },
    ]);
  });
});

describe("checkDOM, roots of another realm", () => {
  function tab(): Document {
    const frame = document.createElement("iframe");
    frame.dataset["fixture"] = "";
    document.body.append(frame);
    const doc = frame.contentDocument;
    if (doc === null) {
      throw new Error("no frame document");
    }
    doc.body.setHTMLUnsafe('<p class="sx-card"></p><style>p{}</style>');
    return doc;
  }

  it("reads a tab's document and its sheets, never the runner's", () => {
    expect(said(checkDOM(tab()))).toEqual([
      'class: class "sx-card" is not in the stylesheet',
      "css: a <style> element",
    ]);
  });

  it("reads a tab's element root itself", () => {
    const body = tab().body;
    body.className = "app-root";
    expect(said(checkDOM(body))).toEqual([
      'class: class "app-root" is not in the stylesheet',
      'class: class "sx-card" is not in the stylesheet',
      "css: a <style> element",
    ]);
  });

  it("reads a shadow root given as the root, with its adopted sheets", () => {
    const shadow = host().attachShadow({ mode: "open" });
    shadow.setHTMLUnsafe('<p class="sx-card"></p>');
    shadow.adoptedStyleSheets = [new CSSStyleSheet()];
    const out = check(shadow);
    expect(said(out)).toEqual([
      'class: class "sx-card" is not in the stylesheet',
      "css: a sheet the app constructed",
    ]);
    expect(out[1]?.where).toMatch(/ >>> adoptedStyleSheets\[0\]$/);
  });
});
