import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  elements,
  generate,
  icons,
  seedDefaults,
  seedProperties,
  styleProperties,
  systemClasses,
} from "./test-helpers/lists.js";

const ROOT = resolve(import.meta.dirname, "../..");
const GEN = join(ROOT, "src", "testing", "lists.gen.js");
const SYNC = process.env["npm_lifecycle_event"] === "testing:sync";

describe("lists.gen.js", () => {
  it("matches what the stylesheet, the seeds, the sources and the icons generate", async () => {
    const generated = await generate(ROOT);
    if (SYNC) {
      await writeFile(GEN, generated);
    }
    expect(await readFile(GEN, "utf8"), "run npm run testing:sync").toBe(generated);
  }, 30_000);
});

describe("systemClasses", () => {
  it("names every class a selector draws, and none a comment, string or declaration holds", () => {
    const css = [
      "/* .cp-gone { } */",
      ".cp-stack, .cp-a:hover > .cp-b::before { background: url(x.cp-png.svg); }",
      '[data-x=".cp-quoted"] .cp-c { margin: 0.5rem; }',
      "@media (width > 40.5rem) { :where(.cp) .cp-d { } }",
    ].join("\n");
    expect(systemClasses(css)).toEqual(["cp", "cp-a", "cp-b", "cp-c", "cp-d", "cp-stack"]);
  });

  it("reads a comment only outside a string, and an escaped quote inside one", () => {
    const css = [
      '.cp-stack { content: "/*"; }',
      ".cp-a { }",
      "/* don't */ .cp-b { }",
      '[data-x="a\\"b"] .cp-c { content: "\\"/*"; }',
      ".cp-d { } /* end */",
    ].join("\n");
    expect(systemClasses(css)).toEqual(["cp-a", "cp-b", "cp-c", "cp-d", "cp-stack"]);
  });

  it("refuses a sheet with no cp-stack, so a moved stylesheet cannot empty the list", () => {
    expect(() => systemClasses(".cp-a { }")).toThrow(/cp-stack/);
  });
});

describe("styleProperties", () => {
  const all = (text: string, css = "") => styleProperties([{ path: "src/a.ts", text }], css);
  const one = (text: string, css = "") => all(text, css).map(([name]) => name);

  it("names each property a setProperty, removeProperty, assignment or Object.assign writes", () => {
    const text = [
      'a.style.setProperty("--cp-pill-x", v);',
      'b.style.removeProperty("inline-size");',
      "c.style.marginInlineEnd = `${n}px`;",
      '(d as HTMLElement).style.flexGrow = "1";',
      'Object.assign(e.style, { whiteSpace: "nowrap", position: "absolute" });',
      "Object.assign(f.style, {",
      "  insetInlineStart: `${x}px`,",
      "  blockSize: `${y}px`,",
      "});",
      'g.style!["--cp-pill-y"] = "0";',
    ].join("\n");
    expect(one(text)).toEqual([
      "--cp-pill-x",
      "--cp-pill-y",
      "block-size",
      "flex-grow",
      "inline-size",
      "inset-inline-start",
      "margin-inline-end",
      "position",
      "white-space",
    ]);
  });

  it("resolves a same-module const and a loop over string literals", () => {
    const text = [
      'const INSET = "--cp-keyboard-inset";',
      "f.style.setProperty(INSET, v);",
      'for (const p of ["inset", "margin"]) {',
      "  g.style.removeProperty(p);",
      "}",
    ].join("\n");
    expect(one(text)).toEqual(["--cp-keyboard-inset", "inset", "margin"]);
  });

  it("resolves each const in its own scope", () => {
    const text = [
      "function a(el: HTMLElement) {",
      '  const p = "inset";',
      '  el.style.setProperty(p, "0");',
      "}",
      "function b(el: HTMLElement) {",
      '  const p = "margin";',
      "  el.style.removeProperty(p);",
      "}",
    ].join("\n");
    expect(one(text)).toEqual(["inset", "margin"]);
  });

  it("skips a copy of another element's own declarations", () => {
    const text = [
      "for (const name of from.style) {",
      "  to.style.setProperty(name, from.style.getPropertyValue(name));",
      "}",
      "a.style.cssText = b.style.cssText;",
    ].join("\n");
    expect(one(text)).toEqual([]);
  });

  it("leaves out all, which covers every property", () => {
    expect(one('p.style.all = "initial";\np.style.setProperty("all", "unset");')).toEqual([]);
  });

  it("refuses a name it cannot resolve, naming the file and line", () => {
    expect(() => one('h.style.setProperty("color", v);\nh.style.setProperty(pick(), v);')).toThrow(
      "src/a.ts:2",
    );
    expect(() => one('let p = "inset";\nh.style.setProperty(p, v);')).toThrow("src/a.ts:2");
  });

  it("ignores a read, a comparison, a comment and a style option", () => {
    const text = [
      "const a = s.style.overflowAnchor;",
      'if (r.style.display === "none") {}',
      '// x.style.color = "red";',
      '/* y.style.setProperty("top", "0"); */',
      'new Intl.NumberFormat(l, { style: "percent" });',
    ].join("\n");
    expect(one(text)).toEqual([]);
  });

  it("marks what the sheet reads and nothing declares or writes as the app's to set", () => {
    const css = [
      ".a { inline-size: var(--cp-w); --cp-d: 1; color: var(--cp-d); }",
      ".b { top: var(--cp-top, var(--cp-fallback)); }",
      "@property --cp-p { syntax: '*'; inherits: true; }",
      ".c { left: var(--cp-p); }",
      '.d { content: "/*"; top: var(--cp-x); } /* end */',
    ].join("\n");
    expect(all('n.style.setProperty("--cp-x", "1px");', css)).toEqual([
      ["--cp-fallback", "app"],
      ["--cp-top", "app"],
      ["--cp-w", "app"],
      ["--cp-x", "ui"],
    ]);
  });
});

describe("seedProperties", () => {
  it("takes each hue and chroma :root declares, and not the tone pair or another rule's", () => {
    const seeds = [
      ":root { --cp-x-h: 1; --cp-x-c: 0.1; --cp-tone-h: 2; --cp-tone-c: 3; --cp-gap: 4px; }",
      ".a { --cp-y-h: 1; }",
    ].join("\n");
    expect(seedProperties(seeds)).toEqual(["--cp-x-h", "--cp-x-c"]);
  });
});

describe("seedDefaults", () => {
  it("takes each number :root sets, and no var() or other rule's value", () => {
    const seeds = [
      ":root { --cp-x-h: 260; --cp-x-c: 0.008; --cp-y-h: var(--cp-x-h); --cp-tone-c: 0.1; }",
      ".a { --cp-z-h: 1; }",
    ].join("\n");
    expect(seedDefaults(seeds)).toEqual(
      new Map([
        ["--cp-x-h", 260],
        ["--cp-x-c", 0.008],
      ]),
    );
  });
});

describe("icons", () => {
  it("names each SVG file's glyph, sorted, and nothing else in the folder", () => {
    expect(icons(["zap.svg", "LICENSE", "arrow-up.svg", "notes.txt"])).toEqual(["arrow-up", "zap"]);
  });
});

describe("elements", () => {
  it("names each element a source defines, and none a comment holds", () => {
    expect(
      elements([
        {
          path: "src/a.ts",
          text: 'customElements.define("cp-b", B);\ncustomElements.define("cp-a", A);',
        },
        { path: "src/b.ts", text: '// customElements.define("cp-c", C);' },
      ]),
    ).toEqual(["cp-a", "cp-b"]);
  });
});
