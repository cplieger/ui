import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { build } from "esbuild";
import { describe, expect, it } from "vitest";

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
    ["another property", '[data-cp-icon="star"] { color: red; }'],
    [
      "a foreign file under ui's path",
      '[data-cp-icon="star"] { --cp-icon-image: url("https://cdn.example/@cplieger/ui/icons/svg/star.svg"); }',
    ],
  ];
  it.each(glyphs)("reports a glyph rule with %s", (_, css) => {
    expect(where(css, ["star"]).map((w) => w.split(" ")[0])).toEqual(["css"]);
  });
});

const ROOT = resolve(import.meta.dirname, "../..");
const SYSTEM = readFileSync(join(ROOT, "css/system.css"), "utf8");

/** The style entry a bundler writes for an app sheet that imports the system
 *  stylesheet, with ui's files copied beside it under hashed names. */
async function bundle(css: string, minify: boolean): Promise<string> {
  const out = await build({
    stdin: { contents: css, resolveDir: ROOT, loader: "css", sourcefile: "app.css" },
    bundle: true,
    minify,
    write: false,
    outdir: join(ROOT, "dist"),
    loader: { ".svg": "file", ".woff2": "file" },
    assetNames: "[name]-[hash]",
    logLevel: "silent",
  });
  return out.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
}

const APP = [
  '@import "./css/system.css";',
  ":root { --cp-accent-h: 200; --cp-accent-c: 0.13; }",
  '[data-tone="best"] { --cp-tone-h: 162; --cp-tone-c: 0.11; }',
  '[data-cp-icon="zap"] { --cp-icon-image: url("./icons/svg/zap.svg"); }',
].join("\n");

const built = (css: string, glyphs: readonly string[] = ["zap"]) =>
  checkCSS(css, { glyphs, system: SYSTEM }).map((f) => `${f.rule} ${f.where}`);

describe("checkCSS over a built sheet", () => {
  it.each([false, true])(
    "passes the system rules, seeds, a tone and a hashed glyph, minified %s",
    async (minify) => {
      expect(built(await bundle(APP, minify))).toEqual([]);
    },
  );

  it.each([false, true])("reports a second file's class rule, minified %s", async (minify) => {
    expect(built(await bundle(`${APP}\n.app-card { gap: 1rem; }`, minify))).toEqual([
      "css .app-card",
    ]);
  });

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
