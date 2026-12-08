import { describe, expect, it } from "vitest";

import { SEEDS_AND_LOGO } from "./test-helpers/fixtures.js";
import { checkSeeds } from "./testing.js";

const wheres = (css: string): string[] => [...new Set(checkSeeds(css).map((f) => f.where))];

describe("checkSeeds on an app's colour seeds", () => {
  it("passes ui's own seeds, which an app that sets none keeps", () => {
    expect(checkSeeds("")).toEqual([]);
    expect(
      checkSeeds(
        ":root { --cp-neutral-h: 260; --cp-neutral-c: 0.008; --cp-accent-h: 255; --cp-accent-c: 0.13; --cp-danger-h: 27; --cp-danger-c: 0.15; --cp-warning-h: 75; --cp-warning-c: 0.12; --cp-success-h: 150; --cp-success-c: 0.12; }",
      ),
    ).toEqual([]);
  });

  it.each([0, 95, 200, 335])(
    "passes an accent at hue %i with the chroma every hue may take",
    (hue) => {
      expect(checkSeeds(`:root { --cp-accent-h: ${String(hue)}; --cp-accent-c: 0.09; }`)).toEqual(
        [],
      );
    },
  );

  it("passes the stylesheet that holds only the seeds and the logo", () => {
    expect(checkSeeds(SEEDS_AND_LOGO.css)).toEqual([]);
  });

  it("finds an accent whose chroma leaves sRGB, as the accent and as the brand that follows it", () => {
    const found = checkSeeds(":root { --cp-accent-h: 195; --cp-accent-c: 0.2; }");
    expect(found.every((f) => f.rule === "seed")).toBe(true);
    expect(found.some((f) => f.detail.includes("outside sRGB"))).toBe(true);
    expect([...new Set(found.map((f) => f.where))].sort()).toEqual([
      "--cp-accent-h, --cp-accent-c",
      "--cp-brand-h, --cp-brand-c",
    ]);
  });

  it("checks a brand of its own on the header only, and the accent apart from it", () => {
    const found = checkSeeds(":root { --cp-brand-h: 140; --cp-brand-c: 0.4; }");
    expect(wheres(":root { --cp-brand-h: 140; --cp-brand-c: 0.4; }")).toEqual([
      "--cp-brand-h, --cp-brand-c",
    ]);
    expect(found.some((f) => f.detail.includes("header"))).toBe(true);
    expect(found.every((f) => f.detail.includes("header"))).toBe(true);
  });

  it.each([
    [":root { --cp-neutral-c: 0.2; }", "--cp-neutral-h, --cp-neutral-c"],
    [":root { --cp-danger-c: 0.4; }", "--cp-danger-h, --cp-danger-c"],
    [":root { --cp-warning-h: 100; --cp-warning-c: 0.4 }", "--cp-warning-h, --cp-warning-c"],
    [":root { --cp-success-c: 0.4; }", "--cp-success-h, --cp-success-c"],
    ['[data-tone="best"] { --cp-tone-h: 162; --cp-tone-c: 0.4; }', '[data-tone="best"]'],
  ])("finds the family %s sets out of the envelope", (css, where) => {
    expect(wheres(css)).toEqual([where]);
  });

  it("reads the seed the cascade keeps, the last one set", () => {
    expect(checkSeeds(":root { --cp-accent-c: 0.4; }\n:root { --cp-accent-c: 0.09; }")).toEqual([]);
    expect(wheres(":root { --cp-accent-c: 0.09; }\n:root { --cp-accent-c: 0.4; }")).toContain(
      "--cp-accent-h, --cp-accent-c",
    );
  });

  it("reads one tone however its selector is spelt, the last value set", () => {
    const css =
      '[data-tone=ops] { --cp-tone-h: 30; --cp-tone-c: 0.4; }\n[data-tone = "ops"] { --cp-tone-c: 0.09; }';
    expect(checkSeeds(css)).toEqual([]);
    expect(wheres(`${css}\n[data-tone='ops'] { --cp-tone-c: 0.4; }`)).toEqual([
      '[data-tone="ops"]',
    ]);
  });

  it("leaves a seed that is no bare number to checkCSS, and ui's defaults stand", () => {
    expect(checkSeeds(":root { --cp-accent-c: var(--x); --cp-accent-h: 200deg; }")).toEqual([]);
  });

  it("reads no seed out of a comment or another selector", () => {
    expect(
      checkSeeds("/* :root { --cp-accent-c: 0.4; } */\n.app :root { --cp-accent-c: 0.4; }"),
    ).toEqual([]);
  });
});
