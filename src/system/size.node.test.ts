import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";
import { expect, it } from "vitest";

import { ceiling, MEASURED } from "./test-helpers/budgets.js";

const ROOT = resolve(import.meta.dirname, "../..");

// Glyphs and fonts are files of their own, outside a budget. Chart imports
// none, so one it starts to import fails its build here.
const FILES = ["*.svg", "*.woff2"];

const BUNDLES: readonly {
  subpath: keyof typeof MEASURED;
  entry: string;
  external: string[];
}[] = [
  { subpath: "account", entry: "src/screens/account/account.ts", external: FILES },
  { subpath: "chart", entry: "src/data/chart/chart.ts", external: [] },
  { subpath: "css/system", entry: "css/system.css", external: FILES },
];

// The bundling's time is no part of what this measures, and on a busy runner
// beside three browsers it can pass vitest's 5 s default.
const BUNDLE_MS = 60_000;

it.each(BUNDLES)(
  "@cplieger/ui/$subpath bundles, minified and gzipped, within its budget",
  async ({ subpath, entry, external }) => {
    const out = await build({
      entryPoints: [resolve(ROOT, entry)],
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      platform: "browser",
      external,
      logLevel: "silent",
    });
    const bytes = gzipSync(out.outputFiles.map((f) => f.text).join("")).length;
    expect(bytes, `measured at ${String(bytes)} bytes`).toBeLessThanOrEqual(
      ceiling(MEASURED[subpath]),
    );
  },
  BUNDLE_MS,
);
