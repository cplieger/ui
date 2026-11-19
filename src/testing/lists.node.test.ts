import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { iconNames, ownIconNames } from "../foundations/icons/icons.js";
import { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./testing.js";
import {
  elements,
  generate,
  icons,
  seedProperties,
  styleProperties,
  systemClasses,
} from "./test-helpers/lists.js";
import { secureContextUses, styleWrites } from "./test-helpers/gate.js";

const ROOT = resolve(import.meta.dirname, "../..");
const GEN = join(ROOT, "src", "testing", "lists.gen.ts");

describe("lists.gen.ts", () => {
  it("matches what the stylesheet and the sources generate", async () => {
    const generated = await generate(ROOT);
    if (process.env["TESTING_SYNC"] === "1") {
      await writeFile(GEN, generated);
    }
    expect(await readFile(GEN, "utf8"), "run npm run testing:sync").toBe(generated);
  }, 30_000);

  it("holds the root class, the layout classes and the documented app properties", () => {
    expect(SYSTEM_CLASSES.has("cp")).toBe(true);
    expect(SYSTEM_CLASSES.has("cp-stack")).toBe(true);
    for (const name of [
      "--cp-track-at",
      "--cp-sticky-top",
      "--cp-list-h",
      "--cp-truncate-w",
      "--cp-icon-image",
      "inset",
    ]) {
      expect(STYLE_PROPERTIES.has(name), name).toBe(true);
    }
    expect(ELEMENTS.size).toBe(0);
  });

  it("gives an app the twelve seeds design-colour.md lists", () => {
    expect([...SEED_PROPERTIES].sort()).toEqual(
      ["accent", "neutral", "brand", "danger", "warning", "success"]
        .flatMap((s) => [`--cp-${s}-h`, `--cp-${s}-c`])
        .sort(),
    );
  });

  it("names every glyph the package ships, Lucide's and its own", () => {
    expect([...ICONS].sort()).toEqual([...iconNames, ...ownIconNames].sort());
  });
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

  it("reads a comment only outside a string, and an escape inside one", () => {
    const css = [
      '.cp-stack { content: "/*"; }',
      ".cp-a { }",
      "/* don't */ .cp-b { }",
      '[data-x="a\\"b"] .cp-c { content: "\\"/*"; }',
      ".cp-d { } /* end */",
    ].join("\n");
    expect(systemClasses(css)).toEqual(["cp-a", "cp-b", "cp-c", "cp-d", "cp-stack"]);
  });

  it("reads a string a backslash and CRLF continue as one string", () => {
    expect(systemClasses('.cp-stack { content: "a\\\r\nb"; } .cp-a { }')).toEqual([
      "cp-a",
      "cp-stack",
    ]);
  });

  it("refuses a sheet with no cp-stack", () => {
    expect(() => systemClasses(".cp-a { }")).toThrow(/cp-stack/);
  });
});

describe("styleProperties", () => {
  const one = (text: string, css = "") => styleProperties([{ path: "src/a.ts", text }], css);

  it("names each property a setProperty, removeProperty, assignment or Object.assign writes", () => {
    const text = [
      'a.style.setProperty("--cp-pill-x", v);',
      'b.style.removeProperty("inline-size");',
      "c.style.marginInlineEnd = `${n}px`;",
      '(d as HTMLElement).style.flexGrow = "1";',
      'Object.assign(e.style, { whiteSpace: "nowrap", position: "absolute" });',
    ].join("\n");
    expect(one(text)).toEqual([
      "--cp-pill-x",
      "flex-grow",
      "inline-size",
      "margin-inline-end",
      "position",
      "white-space",
    ]);
  });

  it("resolves a same-file string constant and a loop over string literals", () => {
    const text = [
      'const INSET = "--cp-keyboard-inset";',
      "f.style.setProperty(INSET, v);",
      'for (const p of ["inset", "margin"]) {',
      "  g.style.removeProperty(p);",
      "}",
    ].join("\n");
    expect(one(text)).toEqual(["--cp-keyboard-inset", "inset", "margin"]);
  });

  it("skips a copy of another element's own properties", () => {
    const text = [
      "for (const name of from.style) {",
      "  to.style.setProperty(name, from.style.getPropertyValue(name), from.style.getPropertyPriority(name));",
      "}",
    ].join("\n");
    expect(one(text)).toEqual([]);
  });

  it("leaves out all, which covers every property", () => {
    expect(one('p.style.all = "initial";\np.style.setProperty("all", "unset");')).toEqual([]);
    expect(STYLE_PROPERTIES.has("all")).toBe(false);
  });

  it("refuses a name it cannot resolve, naming the file and line", () => {
    expect(() => one('h.style.setProperty("color", v);\nh.style.setProperty(pick(), v);')).toThrow(
      "src/a.ts:2",
    );
  });

  it("ignores a read, a comparison and a style option", () => {
    const text = [
      "const a = s.style.overflowAnchor;",
      'if (r.style === "unit") {}',
      "const w = style.fontStyle;",
      '// x.style.color = "red";',
      'new Intl.NumberFormat(l, { style: "percent" });',
    ].join("\n");
    expect(one(text)).toEqual([]);
  });

  it("adds each custom property the sheet reads and never declares", () => {
    const css = [
      ".a { inline-size: var(--cp-w); --cp-d: 1; color: var(--cp-d); }",
      ".b { top: var(--cp-top, var(--cp-fallback)); }",
      "@property --cp-p { syntax: '*'; inherits: true; }",
      ".c { left: var(--cp-p); }",
    ].join("\n");
    expect(one("", css)).toEqual(["--cp-fallback", "--cp-top", "--cp-w"]);
  });

  it("reads a property after a string holding a comment's opening", () => {
    expect(one("", '.a { content: "/*"; top: var(--cp-x); } /* end */')).toEqual(["--cp-x"]);
  });

  it("reads a property after a string a backslash and CRLF continue", () => {
    expect(one("", '.a { content: "x\\\r\ny"; top: var(--cp-x); }')).toEqual(["--cp-x"]);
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

  it("reads a brace in a string a backslash and CRLF continue as the string's", () => {
    expect(seedProperties(':root { --cp-x-h: 1; --cp-q: "a\\\r\n}"; --cp-x-c: 2; }')).toEqual([
      "--cp-x-h",
      "--cp-x-c",
    ]);
  });
});

describe("icons", () => {
  it("names each SVG file's glyph, sorted, and nothing else in the folder", () => {
    expect(icons(["zap.svg", "LICENSE", "arrow-up.svg", "notes.txt"])).toEqual(["arrow-up", "zap"]);
  });
});

describe("elements", () => {
  it("names each element a source defines", () => {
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

describe("a source Node's type stripper refuses", () => {
  const sources = [{ path: "src/a.ts", text: "const a = 1;\nenum E {\n  A,\n}" }];
  it.each([
    ["elements", () => elements(sources)],
    ["styleProperties", () => styleProperties(sources, "")],
    ["styleWrites", () => styleWrites(sources)],
    ["secureContextUses", () => secureContextUses(sources, new Map())],
  ])("stops %s, naming its line and the stripper's reason", (_, read) => {
    expect(read).toThrow("src/a.ts:2: TypeScript enum is not supported in strip-only mode");
  });

  it("names the path alone when the refusal names no line", () => {
    const e = Object.assign(new SyntaxError("Unexpected eof"), {
      code: "ERR_INVALID_TYPESCRIPT_SYNTAX",
      stack: "SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Unexpected eof",
    });
    vi.stubGlobal("process", {
      getBuiltinModule: () => ({
        stripTypeScriptTypes: () => {
          throw e;
        },
      }),
      emitWarning: () => undefined,
    });
    let thrown: unknown;
    try {
      styleWrites(sources);
    } catch (x) {
      thrown = x;
    }
    vi.unstubAllGlobals();
    expect(thrown).toEqual(new Error("src/a.ts: Unexpected eof"));
  });
});
