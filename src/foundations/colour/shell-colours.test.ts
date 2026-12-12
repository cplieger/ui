import { afterEach, describe, expect, it } from "vitest";

import { build, q, rgb, useSystemSheet } from "../../system/test-helpers/css.js";
import { DEFAULT_SEEDS, envelopeFailures, type Seeds, shellColours } from "./shell-colours.js";

useSystemSheet();

const root = document.documentElement;
const SEED_PROPERTIES = {
  brandH: "--cp-brand-h",
  brandC: "--cp-brand-c",
  neutralH: "--cp-neutral-h",
  neutralC: "--cp-neutral-c",
} as const;

afterEach(() => {
  for (const name of Object.values(SEED_PROPERTIES)) {
    root.style.removeProperty(name);
  }
});

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

// The hex is what webbundle writes into the browser's chrome beside the
// header, so it must be the colour each engine draws for the same seeds.
describe.each([
  ["ui's defaults", DEFAULT_SEEDS],
  ["a red brand", { ...DEFAULT_SEEDS, brandH: 29, brandC: 0.15 }],
  ["a near-grey neutral", { ...DEFAULT_SEEDS, neutralH: 90, neutralC: 0.003 }],
] satisfies [string, Seeds][])("%s", (_, seeds) => {
  it.each(["light", "dark"] as const)("draws the %s theme's colours as the hex", (theme) => {
    expect(envelopeFailures(seeds)).toEqual([]);
    for (const [key, name] of Object.entries(SEED_PROPERTIES)) {
      root.style.setProperty(name, String(seeds[key as keyof Seeds]));
    }
    const host = build(
      '<div class="shell" style="background: var(--cp-shell-bg)"></div><div class="page" style="background: var(--cp-surface-page)"></div>',
      theme,
    );
    const want = shellColours(seeds)[theme];
    for (const [selector, hex] of [
      [".shell", want.shell],
      [".page", want.page],
    ] as const) {
      const drawn = rgb(getComputedStyle(q(host, selector)).backgroundColor);
      const off = drawn.map((v, i) => Math.abs(v - (channels(hex)[i] ?? 0)));
      expect(
        Math.max(...off),
        `${selector} drew rgb(${drawn.join(", ")}), the hex is ${hex}`,
      ).toBeLessThanOrEqual(1);
    }
  });
});
