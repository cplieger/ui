import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { constructSheet } from "./sheets.js";
import { checkDOM, type Finding } from "./testing.js";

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

  it("reports an inline property outside the list, and passes ui's own and a shorthand's longhands", () => {
    const box = host('<p class="cp-stack"></p><p></p>');
    const [ours, theirs] = box.querySelectorAll("p") as unknown as [HTMLElement, HTMLElement];
    ours.style.setProperty("--cp-track-at", "40%");
    ours.style.inset = "0";
    ours.style.setProperty("--cp-icon-image", 'url("x.svg")');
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
