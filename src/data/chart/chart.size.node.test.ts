import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";
import { expect, it } from "vitest";

// No standard sizes a chart module, so the budget makes growth a decision:
// the measured base plus 10 %, raised by each change that passes it in the
// same pull request, with its reason in the commit.
const BUDGET = 82_577;

// The bundling's time is no part of what this measures, and on a busy runner
// beside three browsers it has run past vitest's 5 s default.
const BUNDLE_MS = 60_000;

it(
  "@cplieger/ui/chart bundles, minified and gzipped, within its budget",
  async () => {
    const out = await build({
      entryPoints: [resolve(import.meta.dirname, "chart.ts")],
      bundle: true,
      minify: true,
      write: false,
      format: "esm",
      platform: "browser",
      logLevel: "silent",
    });
    const code = out.outputFiles.map((f) => f.text).join("");
    expect(gzipSync(code).length).toBeLessThanOrEqual(BUDGET);
  },
  BUNDLE_MS,
);
