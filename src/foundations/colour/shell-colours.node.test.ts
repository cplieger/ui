import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { headerFailures, ladderFailures } from "./contrast.js";
import {
  DEFAULT_SEEDS,
  envelopeFailures,
  parseSeeds,
  SeedError,
  type Seeds,
  shellColours,
} from "./shell-colours.js";

// ui's default seeds' colours, the values webbundle's ThemeColor takes for an
// app that sets none of its own.
const GOLDEN = {
  light: { shell: "#3672bb", page: "#f5f7fa" },
  dark: { shell: "#113866", page: "#111316" },
};

function refusal(css: string): SeedError {
  try {
    parseSeeds(css, "web/src/seeds.css");
  } catch (e) {
    if (e instanceof SeedError) {
      return e;
    }
    throw e;
  }
  throw new Error("parseSeeds accepted the file");
}

describe("shellColours", () => {
  it("gives ui's default seeds the golden hex", () => {
    expect(shellColours(DEFAULT_SEEDS)).toEqual(GOLDEN);
  });

  it("writes each colour as lower-case #rrggbb", () => {
    const red: Seeds = { ...DEFAULT_SEEDS, brandH: 29, brandC: 0.15 };
    const out = shellColours(red);
    for (const theme of [out.light, out.dark]) {
      expect(theme.shell).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.page).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(out.light.shell).not.toBe(GOLDEN.light.shell);
    expect(out.light.page).toBe(GOLDEN.light.page);
  });
});

describe("parseSeeds", () => {
  it("reads seeds.css as ui's defaults", async () => {
    const css = await readFile(join(import.meta.dirname, "seeds.css"), "utf8");
    expect(parseSeeds(css, "seeds.css")).toEqual(DEFAULT_SEEDS);
    expect(DEFAULT_SEEDS).toEqual({ brandH: 255, brandC: 0.13, neutralH: 260, neutralC: 0.008 });
  });

  it("reads the seeds of a top-level :root rule", () => {
    const css =
      ":root {\n  --cp-brand-h: 29;\n  --cp-brand-c: 0.15;\n  --cp-neutral-h: 90;\n  --cp-neutral-c: 0.003\n}\n";
    expect(parseSeeds(css, "a.css")).toEqual({
      brandH: 29,
      brandC: 0.15,
      neutralH: 90,
      neutralC: 0.003,
    });
  });

  it("gives an empty file the defaults", () => {
    expect(parseSeeds("", "a.css")).toEqual(DEFAULT_SEEDS);
  });

  it("resolves the brand to the accent, declared or not", () => {
    expect(parseSeeds(":root { --cp-accent-h: 140; --cp-accent-c: 0.1 }", "a.css")).toEqual({
      ...DEFAULT_SEEDS,
      brandH: 140,
      brandC: 0.1,
    });
    expect(
      parseSeeds(
        ":root { --cp-accent-h: 140; --cp-brand-h: var(--cp-accent-h); --cp-brand-c: 0.09 }",
        "a.css",
      ),
    ).toEqual({ ...DEFAULT_SEEDS, brandH: 140, brandC: 0.09 });
  });

  it("ignores comments, even ones holding braces or a seed", () => {
    const css =
      "/* :root { --cp-brand-h: 1 } } { */\n:root {\n  /* --cp-brand-h: 2; */\n  --cp-brand-h: 29; /* } */\n}\n";
    expect(parseSeeds(css, "a.css")).toEqual({ ...DEFAULT_SEEDS, brandH: 29 });
  });

  it("ignores a brace or semicolon in a string or parentheses", () => {
    const css =
      ':root { --x: "}"; --y: \';{\'; --z: url(data:a;b); --cp-brand-h: 29 }\n.a::after { content: "{" }';
    expect(parseSeeds(css, "a.css")).toEqual({ ...DEFAULT_SEEDS, brandH: 29 });
  });

  it("ignores what is no seed, under any selector", () => {
    const css =
      ':root { --cp-danger-h: 10; --cp-tone-h: var(--cp-accent-h) }\n[data-tone="neutral"] { --cp-tone-h: var(--cp-neutral-h); --cp-tone-c: calc(var(--cp-neutral-c) * 2) }\n@media (width < 40rem) { .a { color: red } }\n';
    expect(parseSeeds(css, "a.css")).toEqual(DEFAULT_SEEDS);
  });

  // Each refusal names the file and the line the declaration starts on.
  it.each([
    ["a seed under .cp", ":root {}\n.cp {\n  --cp-brand-h: 29;\n}", 3, ".cp"],
    [
      "a seed under :root and another selector",
      ":root, .cp {\n  --cp-brand-h: 29;\n}",
      2,
      ":root, .cp",
    ],
    [
      "inside @media",
      "@media (prefers-color-scheme: dark) {\n  :root {\n    --cp-brand-h: 29;\n  }\n}",
      3,
      "@media",
    ],
    ["inside @layer", "@layer app {\n  :root { --cp-neutral-c: 0.01 }\n}", 2, "@layer"],
    [
      "inside @supports",
      "@supports (color: oklch(0 0 0)) {\n:root {\n--cp-accent-c: 0.1\n}\n}",
      3,
      "@supports",
    ],
    [
      "inside @container",
      "@container (width > 1px) {\n  :root { --cp-accent-h: 9 }\n}",
      2,
      "@container",
    ],
    ["nested in :root", ":root {\n  .a {\n    --cp-brand-h: 29;\n  }\n}", 3, ".a"],
    ["outside any rule", "\n--cp-brand-h: 29;", 2, "outside"],
    ["a calc() value", ":root {\n  --cp-brand-c: calc(0.1 * 2);\n}", 2, "calc(0.1 * 2)"],
    ["a unit", ":root {\n  --cp-accent-h: 255deg;\n}", 2, "255deg"],
    ["an empty value", ":root {\n  --cp-accent-h: ;\n}", 2, "--cp-accent-h"],
    ["!important", ":root {\n  --cp-accent-h: 255 !important;\n}", 2, "!important"],
    ["a negative chroma", ":root {\n  --cp-neutral-c: -0.01;\n}", 2, "-0.01"],
    [
      "a duplicate",
      ":root {\n  --cp-brand-h: 29;\n}\n:root {\n  --cp-brand-h: 30;\n}",
      5,
      "line 2",
    ],
    [
      "brand as var(--cp-neutral-h)",
      ":root {\n  --cp-brand-h: var(--cp-neutral-h);\n}",
      2,
      "var(--cp-neutral-h)",
    ],
    [
      "brand hue as the accent's chroma",
      ":root {\n  --cp-brand-h: var(--cp-accent-c);\n}",
      2,
      "var(--cp-accent-c)",
    ],
    ["the accent as a var()", ":root {\n  --cp-accent-h: var(--x);\n}", 2, "var(--x)"],
    ["an unclosed block", ":root {\n  --cp-brand-h: 29;\n", 1, "unclosed"],
    ["a stray }", ":root { }\n}\n", 2, "}"],
  ])("refuses %s", (_, css, line, words) => {
    const e = refusal(css);
    expect(e.file).toBe("web/src/seeds.css");
    expect(e.line).toBe(line);
    expect(e.message).toContain(`web/src/seeds.css:${String(line)}: `);
    expect(e.message).toContain(words);
  });

  it("counts lines through comments and strings that span them", () => {
    const e = refusal('/* one\n two */\n.a { content: "x\\\ny" }\n.cp {\n  --cp-brand-h: 29;\n}');
    expect(e.line).toBe(6);
  });
});

describe("envelopeFailures", () => {
  it("passes ui's defaults", () => {
    expect(envelopeFailures(DEFAULT_SEEDS)).toEqual([]);
  });

  it("refuses a brand chroma of 0.4 in headerFailures' words", () => {
    const words = headerFailures(255, 0.4);
    expect(words.length).toBeGreaterThan(0);
    expect(envelopeFailures({ ...DEFAULT_SEEDS, brandC: 0.4 })).toEqual(words);
  });

  it("refuses a neutral chroma outside the ladder's envelope in ladderFailures' words", () => {
    const words = ladderFailures("neutral", 260, 0.3);
    expect(words.length).toBeGreaterThan(0);
    expect(envelopeFailures({ ...DEFAULT_SEEDS, neutralC: 0.3 })).toEqual(words);
  });
});
