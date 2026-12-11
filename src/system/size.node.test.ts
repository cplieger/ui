import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";
import { expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

// Budgets make growth a decision, as chart's own test does for ./chart: each
// is the size measured when it was set plus 10 %, minified and gzipped the
// way an app's bundler ships it. A change that passes one raises it in the
// same pull request, with its reason.
const BUDGETS = [
  // Measured at 85,411 bytes: every account screen with the form, dialog,
  // menu, table, tooltip, QR and relative-time modules it imports.
  { subpath: "account", entry: "src/screens/account/account.ts", budget: 93_952 },
  // Measured at 41,238 bytes. Every app loads the stylesheet whole, a cost
  // the library accepts over splitting it; the fonts and glyphs it points
  // at are files of their own, outside the budget.
  { subpath: "css/system", entry: "css/system.css", budget: 45_361 },
];

// The bundling's time is no part of what this measures, and on a busy runner
// beside three browsers it can pass vitest's 5 s default.
const BUNDLE_MS = 60_000;

it.each(BUDGETS)(
  "@cplieger/ui/$subpath bundles, minified and gzipped, within $budget bytes",
  async ({ entry, budget }) => {
    const out = await build({
      entryPoints: [resolve(ROOT, entry)],
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      platform: "browser",
      external: ["*.svg", "*.woff2"],
      logLevel: "silent",
    });
    const code = out.outputFiles.map((f) => f.text).join("");
    expect(gzipSync(code).length).toBeLessThanOrEqual(budget);
  },
  BUNDLE_MS,
);
