import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build, type BuildOptions } from "esbuild";
import { expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

// Budgets make growth a decision. Each row keeps the sizes it was measured at,
// minified and gzipped the way an app's bundler ships it, as dated bases with
// their reasons, and a bundle may grow 10 % past its newest base. A change that
// passes it adds a base: the size the failure prints, the day and the reason.
const MARGIN = 1.1;

interface Base {
  readonly bytes: number;
  readonly day: string;
  readonly reason: string;
}

interface Budget {
  readonly subpath: string;
  readonly entry: BuildOptions;
  readonly bases: readonly [Base, ...Base[]];
}

const file = (path: string): BuildOptions => ({ entryPoints: [resolve(ROOT, path)] });

const SET = "measured when every budget moved into one table";

const BUDGETS: readonly Budget[] = [
  // Every account screen with the form, dialog, menu, table, tooltip, QR and
  // relative-time modules it imports.
  {
    subpath: "account",
    entry: file("src/screens/account/account.ts"),
    bases: [{ bytes: 87_506, day: "2026-12-16", reason: SET }],
  },
  {
    subpath: "chart",
    entry: file("src/data/chart/chart.ts"),
    bases: [{ bytes: 82_601, day: "2026-12-16", reason: SET }],
  },
  // Every app loads the stylesheet whole, a cost the library accepts over
  // splitting it; the fonts and glyphs it points at are files of their own.
  {
    subpath: "css/system",
    entry: file("css/system.css"),
    bases: [{ bytes: 42_556, day: "2026-12-16", reason: SET }],
  },
  // What a live menu adds to an app, which loads it on every page.
  {
    subpath: "menu",
    entry: {
      stdin: {
        contents: `import { enhanceMenu } from "./src/overlays/menu/menu.ts";
const menu = document.querySelector<HTMLElement>("[role=menu]");
if (menu !== null) {
  enhanceMenu(menu, { signal: new AbortController().signal });
}
`,
        resolveDir: ROOT,
        loader: "ts",
      },
    },
    bases: [{ bytes: 3_249, day: "2026-12-16", reason: SET }],
  },
];

// The bundling's time is no part of what this measures, and on a busy runner
// beside three browsers it can pass vitest's 5 s default.
const BUNDLE_MS = 60_000;

const newest = (budget: Budget): Base => budget.bases.at(-1) ?? budget.bases[0];

it.each(BUDGETS)(
  "@cplieger/ui/$subpath bundles, minified and gzipped, within 10 % of its newest base",
  async (budget) => {
    const out = await build({
      ...budget.entry,
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      platform: "browser",
      external: ["*.svg", "*.woff2"],
      logLevel: "silent",
    });
    const bytes = gzipSync(out.outputFiles.map((f) => f.text).join("")).length;
    const base = newest(budget).bytes;
    expect(bytes, `${String(bytes)} bytes against a base of ${String(base)}`).toBeLessThanOrEqual(
      Math.floor(base * MARGIN),
    );
  },
  BUNDLE_MS,
);

it.each(BUDGETS)(
  "@cplieger/ui/$subpath records each base with a later day and its own reason",
  ({ bases }) => {
    const days = bases.map((b) => b.day);
    expect(days.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))).toBe(true);
    expect(days).toEqual([...days].sort());
    expect(bases.every((b) => b.reason.trim() !== "")).toBe(true);
    expect(new Set(bases.map((b) => b.reason)).size).toBe(bases.length);
  },
);
