import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";
import { expect, it } from "vitest";

// No standard sizes a chart module, so the budget makes growth a decision:
// measured at 68,573 bytes with the rect, line, area, dot, bar, point,
// slope, scatter (bubbles included), cell (grid, bins and calendar), box,
// pie, tree, rule and text marks and small multiples, plus 10 %, then 3,771
// for @cplieger/ui/tooltip, which shows a segment's tip, then 2,863 for the
// label placer and the plot's shapes it reads, then 44 for the rest timer
// the tips share with a hover panel, then 2 that rebasing that change onto
// dev at #516 added, then 27 for the height cap, scroll and growth corner
// a popover opened at a point drops when it goes back to its anchor. A
// change that passes it raises the budget in the same pull request, with its
// reason.
const BUDGET = 82_137;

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
