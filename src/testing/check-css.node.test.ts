import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { build as esbuild } from "esbuild";
import { build as vite } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkCSS } from "./testing.js";

const where = (css: string, glyphs?: readonly string[]) =>
  checkCSS(css, glyphs === undefined ? {} : { glyphs }).map((f) => `${f.rule} ${f.where}`);

describe("checkCSS", () => {
  it("passes the system import, the seeds as numbers, an app tone and a declared glyph", () => {
    const css = [
      '@import "@cplieger/ui/css/system";',
      "/* .app-card { color: red } */",
      ":root { --cp-accent-h: 200; --cp-accent-c: 0.13; --cp-danger-h: 15; }",
      '[data-tone="best"] { --cp-tone-h: 162; --cp-tone-c: 0.11; }',
      '[data-cp-icon="star"] { --cp-icon-image: url("@cplieger/ui/icons/svg/star.svg"); }',
      "[data-cp-icon='moon'] { --cp-icon-image: url(../node_modules/@cplieger/ui/icons/svg/moon.svg); }",
    ].join("\n");
    expect(where(css, ["star", "moon"])).toEqual([]);
    expect(where('@import url("@cplieger/ui/css/system");')).toEqual([]);
    expect(where("@import url(@cplieger/ui/css/system);")).toEqual([]);
    expect(where("")).toEqual([]);
    expect(where('@charset "utf-8";\n:root { --cp-accent-h: 200; }')).toEqual([]);
    // esbuild's minifier writes a seed's 0.13 as .13.
    expect(where(":root { --cp-accent-c: .13; }")).toEqual([]);
  });

  const refused: [string, string, string][] = [
    ["a property that is no seed", ":root { --cp-gap: 4px; }", ":root"],
    ["a seed that is no bare number", ":root { --cp-accent-h: var(--x); }", ":root"],
    ["!important", ":root { --cp-accent-h: 200 !important; }", ":root"],
    ["a class rule", ".app-card { color: red; }", ".app-card"],
    ["a root rule beside another selector", ":root, .app { --cp-accent-h: 1; }", ":root, .app"],
    ["an at-rule", "@media (width > 40rem) { :root { --cp-accent-h: 1; } }", "@media"],
    ["a nested rule", ":root { --cp-accent-h: 1; & .app-card { color: red; } }", ":root"],
    ["an import of another sheet", '@import "./app.css";', "@import"],
    ["a layer", "@layer app;", "@layer"],
    [
      "an import of a foreign sheet under ui's path",
      '@import "https://cdn.example/@cplieger/ui/css/system.css";',
      "@import",
    ],
    [
      "a url() import of a foreign sheet under ui's path",
      '@import url("//cdn.example/@cplieger/ui/css/system.css");',
      "@import",
    ],
    [
      "an import of a sheet named like ui's outside node_modules",
      '@import "../theme/@cplieger/ui/css/system.css";',
      "@import",
    ],
    [
      "a tone ui draws",
      '[data-tone="danger"] { --cp-tone-h: 1; --cp-tone-c: 0.1; }',
      '[data-tone="danger"]',
    ],
    ["a tone setting another property", '[data-tone="best"] { color: red; }', '[data-tone="best"]'],
    [
      "a tone that is no bare number",
      '[data-tone="best"] { --cp-tone-h: 1deg; }',
      '[data-tone="best"]',
    ],
  ];
  it.each(refused)("reports %s", (_, css, at) => {
    const out = checkCSS(css);
    expect(out.map((f) => `${f.rule} ${f.where}`)).toEqual([`css ${at}`]);
    expect(out[0]?.detail).not.toBe("");
  });

  const glyphs: [string, string][] = [
    [
      "an undeclared glyph",
      '[data-cp-icon="sun"] { --cp-icon-image: url("@cplieger/ui/icons/svg/sun.svg"); }',
    ],
    [
      "another glyph's file",
      '[data-cp-icon="star"] { --cp-icon-image: url("@cplieger/ui/icons/svg/moon.svg"); }',
    ],
    [
      "a file outside ui",
      '[data-cp-icon="star"] { --cp-icon-image: url("https://cdn.example/star.svg"); }',
    ],
    [
      "a file with a query",
      '[data-cp-icon="star"] { --cp-icon-image: url("@cplieger/ui/icons/svg/star.svg?v=2"); }',
    ],
    ["a data URL", '[data-cp-icon="star"] { --cp-icon-image: url("data:image/svg+xml,x"); }'],
    ["another property", '[data-cp-icon="star"] { color: red; }'],
    [
      "a foreign file under ui's path",
      '[data-cp-icon="star"] { --cp-icon-image: url("https://cdn.example/@cplieger/ui/icons/svg/star.svg"); }',
    ],
  ];
  it.each(glyphs)("reports a glyph rule with %s", (_, css) => {
    expect(where(css, ["star"]).map((w) => w.split(" ")[0])).toEqual(["css"]);
  });

  // CSS Syntax 3 preprocesses the input (CRLF, CR and FF read as LF, NUL and a
  // surrogate as U+FFFD), opens a comment only outside a string or a url, an
  // escape never ends either, and a newline ends a string as a bad string:
  // https://www.w3.org/TR/css-syntax-3/#input-preprocessing
  // https://www.w3.org/TR/css-syntax-3/#consume-token
  const read: [string, string, string[]][] = [
    [
      "a comment's opening in a charset",
      '@charset "/*"; .hidden { color: red } /* x */',
      [".hidden"],
    ],
    [
      "a comment's opening in a value",
      '.app { content: "/*"; } .hidden { color: red } /* end */',
      [".app", ".hidden"],
    ],
    ["an escaped quote", '.app { content: "a\\"b"; } .hidden { color: red }', [".app", ".hidden"]],
    [
      "a comment's opening in a url",
      ".app { background: url(./a/*b.png) } .hidden { color: red } /* end */",
      [".app", ".hidden"],
    ],
    ["an escaped brace", ".a\\{ { color: red } .hidden { color: red }", [".a\\{", ".hidden"]],
    [
      "a string a newline ends",
      '.app { content: "x\n} .hidden { color: red }',
      [".app", ".hidden"],
    ],
    ["a quote in a comment", ":root { --cp-accent-h: 200; /* don't */ } .hidden { }", [".hidden"]],
    [
      "a stray closing brace",
      ":root { --cp-accent-h: 200; } } .hidden { color: red } .app { }",
      ["} .hidden", ".app"],
    ],
    ...[
      ["CRLF", "\r\n"],
      ["a lone CR", "\r"],
      ["FF", "\f"],
    ].flatMap(([name, end = ""]): [string, string, string[]][] => [
      [
        `a backslash before ${name} in a string`,
        `.app { content: "a\\${end}b"; } .hidden { color: red }`,
        [".app", ".hidden"],
      ],
      [
        `a backslash before ${name} in a url`,
        `.app { background: url(./a\\${end}.png) } .hidden { color: red }`,
        [".app", ".hidden"],
      ],
      [
        `a backslash before ${name} in a charset`,
        `@charset "utf-8\\${end}"; .hidden { color: red }`,
        [".hidden"],
      ],
    ]),
    [
      "a lone CR that ends a string",
      '.app { content: "x\r} .hidden { color: red }',
      [".app", ".hidden"],
    ],
    [
      "an FF that ends a string",
      '.app { content: "x\f} .hidden { color: red }',
      [".app", ".hidden"],
    ],
    [
      "an NBSP in a selector, which CSS reads as part of a name",
      ".a\u00a0b { color: red } .hidden { color: red }",
      [".a\u00a0b", ".hidden"],
    ],
    [
      "a CRLF in a comment",
      ":root { --cp-accent-h: 200; } /* a\r\nb */ .hidden { color: red }",
      [".hidden"],
    ],
    [
      "a NUL in an identifier",
      ".a\u0000b { color: red } .hidden { color: red }",
      [".a\uFFFDb", ".hidden"],
    ],
    [
      "a lone surrogate in an identifier",
      ".a\uD800b { color: red } .hidden { color: red }",
      [".a\uFFFDb", ".hidden"],
    ],
    // `<!--` is one CDO token, so the `--url(` after it is no name and the
    // url opens: https://www.w3.org/TR/css-syntax-3/#CDO-token-diagram
    [
      "a CDO before a url holding a comment's start",
      "<!--url(/*) {} .hidden{color:red} /* */",
      ["<!--url(/*)", ".hidden"],
    ],
  ];
  it.each(read)("reads the rules around %s", (_, css, want) => {
    expect(checkCSS(css).map((f) => f.where)).toEqual(want);
  });

  // CSS whitespace is tab, LF and space; an NBSP is a name's code point:
  // https://www.w3.org/TR/css-syntax-3/#whitespace
  it("reports a rule whose selector an NBSP starts, which is no :root", () => {
    expect(where("\u00a0:root { --cp-accent-h: 200; }")).toEqual(["css \u00a0:root"]);
  });

  // Decoding drops a leading byte order mark:
  // https://encoding.spec.whatwg.org/#decode
  it("passes an encoding after a byte order mark", () => {
    expect(where('\uFEFF@charset "utf-8";\n:root { --cp-accent-h: 200; }')).toEqual([]);
  });

  it("reads a declaration whose value holds a brace or a semicolon", () => {
    expect(checkCSS(':root { --cp-gap: "{;"; --cp-accent-h: 1; }').map((f) => f.detail)).toEqual([
      "--cp-gap is no seed",
    ]);
  });
});

const ROOT = resolve(import.meta.dirname, "../..");
const SYSTEM_FILE = join(ROOT, "css/system.css");
const SYSTEM = readFileSync(SYSTEM_FILE, "utf8");

// webbundle's support floor, as its Engines() reports it. esnext names no
// engine and lowers nothing.
const FLOOR = ["chrome157", "firefox160", "safari27"];

type Bundler = (file: string, minify: boolean, target: readonly string[]) => Promise<string>;

/** esbuild with the loaders and asset names a style entry is built with. */
const viaEsbuild: Bundler = async (file, minify, target) => {
  const out = await esbuild({
    entryPoints: [file],
    bundle: true,
    minify,
    target: [...target],
    write: false,
    outdir: join(dir, "out"),
    loader: { ".svg": "file", ".woff2": "file" },
    assetNames: "[name]-[hash]",
    logLevel: "silent",
  });
  return out.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
};

/** A Vite build of a style entry, its CSS minified by Vite's own minifier
 *  when `minify` is set. */
const viaVite: Bundler = async (file, minify, target) => {
  const out = await vite({
    configFile: false,
    root: dir,
    logLevel: "silent",
    mode: "production",
    build: {
      write: false,
      minify,
      cssMinify: minify,
      target: [...target],
      cssTarget: [...target],
      assetsInlineLimit: 0,
      rolldownOptions: { input: file },
    },
  });
  const outputs = (Array.isArray(out) ? out : [out]).flatMap((o) =>
    "output" in o ? o.output : [],
  );
  const css = outputs.find((f) => f.fileName.endsWith(".css"));
  return css?.type === "asset" ? String(css.source) : "";
};

let dir = "";
let entry = 0;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "cp-check-css-"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** `css` written as an entry file, so each build reads it from disk. */
function file(css: string): string {
  const path = join(dir, `entry-${String(entry++)}.css`);
  writeFileSync(path, css);
  return path;
}

const APP = [
  `@import ${JSON.stringify(SYSTEM_FILE)};`,
  ":root { --cp-accent-h: 200; --cp-accent-c: 0.13; }",
  '[data-tone="best"] { --cp-tone-h: 162; --cp-tone-c: 0.11; }',
  `[data-cp-icon="zap"] { --cp-icon-image: url(${JSON.stringify(join(ROOT, "icons/svg/zap.svg"))}); }`,
].join("\n");

const built = (css: string, glyphs: readonly string[] = ["zap"]) =>
  checkCSS(css, { glyphs, system: SYSTEM }).map((f) => `${f.rule} ${f.where}`);

const bundlers: [string, boolean, Bundler][] = [
  ["esbuild", false, viaEsbuild],
  ["esbuild", true, viaEsbuild],
  ["Vite", false, viaVite],
  ["Vite", true, viaVite],
];

describe.each(bundlers)("checkCSS over an entry %s builds, minified %s", (_, minify, bundle) => {
  const system = () => bundle(SYSTEM_FILE, minify, FLOOR);
  const check = async (css: string) =>
    checkCSS(await bundle(file(css), minify, FLOOR), {
      glyphs: ["zap"],
      system: await system(),
    }).map((f) => `${f.rule} ${f.where}`);

  it("passes the system rules, seeds, a tone and a hashed glyph", async () => {
    expect(await check(APP)).toEqual([]);
  });

  it("reports a second file's class rule", async () => {
    expect(await check(`${APP}\n.app-card { gap: 1rem; }`)).toEqual(["css .app-card"]);
  });

  it("reports the entry against the installed file, which its targets rewrite", async () => {
    const out = checkCSS(await bundle(file(APP), minify, FLOOR), { system: SYSTEM });
    expect(out.map((f) => f.rule)).toEqual(["css"]);
  });

  it("reports a system rule whose value the entry changed", async () => {
    const sheet = await bundle(file(APP), minify, FLOOR);
    const at = sheet.indexOf("font-weight:");
    const changed = `${sheet.slice(0, at)}font-weight:100 ${sheet.slice(at + "font-weight:".length)}`;
    const out = checkCSS(changed, { glyphs: ["zap"], system: await system() });
    expect(out.map((f) => f.rule)).toEqual(["css"]);
    expect(out[0]?.detail).toContain("system");
  });
});

// An unminified Vite build writes the same CSS at any target, so only the
// other three lower system.css differently for older engines.
describe.each(bundlers.filter(([name, minify]) => name === "esbuild" || minify))(
  "checkCSS over an entry %s builds for older engines, minified %s",
  (_, minify, bundle) => {
    it("reports the entry against the system built for the floor", async () => {
      const out = checkCSS(await bundle(file(APP), minify, ["safari16"]), {
        glyphs: ["zap"],
        system: await bundle(SYSTEM_FILE, minify, FLOOR),
      });
      expect(out.map((f) => f.rule)).toEqual(["css"]);
    });
  },
);

describe("checkCSS over a built sheet", () => {
  it("passes the system stylesheet alone", () => {
    expect(built(SYSTEM)).toEqual([]);
  });

  it("reports a sheet that does not start with the system rules", () => {
    const out = checkCSS(`.app-card { gap: 1rem; }\n${SYSTEM}`, { system: SYSTEM });
    expect(out.map((f) => f.rule)).toEqual(["css"]);
    expect(out[0]?.detail).toContain("system");
  });

  it("passes a built sheet that starts with an encoding", () => {
    expect(built(`@charset "UTF-8";\n${SYSTEM}`)).toEqual([]);
  });

  const crlf = SYSTEM.replaceAll("\n", "\r\n");
  it.each([
    ["a system with CRLF line ends", SYSTEM, crlf],
    ["an entry with CRLF line ends", crlf, SYSTEM],
  ])("passes %s against the same rules with LF", (_, css, system) => {
    expect(checkCSS(css, { system })).toEqual([]);
  });

  it("reports a system rule with a property added", () => {
    const out = checkCSS(SYSTEM.replace("{", "{ color: red;"), { system: SYSTEM });
    expect(out.map((f) => f.rule)).toEqual(["css"]);
  });

  it("reports a sheet that holds only part of the system rules", () => {
    const half = SYSTEM.slice(0, SYSTEM.indexOf("}", SYSTEM.length / 2) + 1);
    expect(checkCSS(half, { system: SYSTEM }).map((f) => f.rule)).toEqual(["css"]);
  });

  const glyphs: [string, string, string[]][] = [
    ["the glyph's own file", 'url("./zap.svg")', []],
    ["a hashed file from a folder", "url(/assets/zap-4YJ2LQZG.svg)", []],
    ["another glyph's hashed file", 'url("./clock-4YJ2LQZG.svg")', ['css [data-cp-icon="zap"]']],
    ["a short hash", 'url("./zap-ab12.svg")', ['css [data-cp-icon="zap"]']],
    ["a data URL", 'url("data:image/svg+xml,<svg/>")', ['css [data-cp-icon="zap"]']],
    // An unquoted url with a backslash before a newline is a bad url, which
    // draws nothing; a string continues over it:
    // https://www.w3.org/TR/css-syntax-3/#consume-url-token
    [
      "a backslash before LF in an unquoted url",
      "url(./zap\\\n.svg)",
      ['css [data-cp-icon="zap"]'],
    ],
    [
      "a backslash before CRLF in an unquoted url",
      "url(./zap\\\r\n.svg)",
      ['css [data-cp-icon="zap"]'],
    ],
    ["a backslash before LF in a quoted url", 'url("./zap\\\n.svg")', []],
  ];
  it.each(glyphs)("on a glyph rule, reads %s", (_, url, want) => {
    expect(built(`${SYSTEM}\n[data-cp-icon="zap"] { --cp-icon-image: ${url}; }`)).toEqual(want);
  });

  it("reports an undeclared glyph's rule after the system rules", () => {
    expect(
      built(`${SYSTEM}\n[data-cp-icon="bell"] { --cp-icon-image: url(./bell-4YJ2LQZG.svg); }`),
    ).toEqual(['css [data-cp-icon="bell"]']);
  });

  it("reports a longer glyph's hashed file", () => {
    expect(
      built(
        `${SYSTEM}\n[data-cp-icon="bell"] { --cp-icon-image: url(./bell-ring-4YJ2LQZG.svg); }`,
        ["bell"],
      ),
    ).toEqual(['css [data-cp-icon="bell"]']);
  });
});

describe("checkCSS over ui's reference pages", () => {
  const dir = resolve(import.meta.dirname, "../../docs/system");
  const sheets = readdirSync(dir).filter((f) => f.endsWith(".css"));

  it("finds the reference pages' own sheets", () => {
    expect(sheets).toContain("specimen.css");
  });

  it.each(sheets)("passes docs/system/%s", (sheet) => {
    expect(where(readFileSync(join(dir, sheet), "utf8"))).toEqual([]);
  });

  it.each(readdirSync(dir).filter((f) => f.endsWith(".html")))(
    "links only the system and the page's own sheets from docs/system/%s",
    (page) => {
      const html = readFileSync(join(dir, page), "utf8");
      const hrefs = [...html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)].map((m) => m[1] ?? "");
      expect(
        hrefs.filter(
          (h) => h.endsWith(".css") && h !== "../../css/system.css" && !sheets.includes(h),
        ),
      ).toEqual([]);
    },
  );

  const templates = resolve(import.meta.dirname, "../../templates");
  it.each(readdirSync(templates).filter((f) => f.endsWith(".html")))(
    "links only the system stylesheet from templates/%s",
    (page) => {
      const html = readFileSync(join(templates, page), "utf8");
      const hrefs = [...html.matchAll(/<link\b[^>]*\bhref="([^"]+)"/g)].map((m) => m[1] ?? "");
      expect(hrefs.filter((h) => h.endsWith(".css"))).toEqual(["../css/system.css"]);
    },
  );
});
