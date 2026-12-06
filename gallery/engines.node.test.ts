import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

// Vitest runs a file's tests in series in one worker and separate files in
// parallel. With every engine in one file, the three engines' gallery checks
// ran end to end and outlasted CI's 30-minute job (run 47693897108).
it("runs each engine's gallery checks in a test file of its own", () => {
  const files = readdirSync(import.meta.dirname)
    .filter((file) => file.endsWith(".node.test.ts") && file !== "engines.node.test.ts")
    .sort();
  const sources = Object.fromEntries(
    files.map((file) => [file, readFileSync(join(import.meta.dirname, file), "utf8")]),
  );
  const runs = (engine: string): string =>
    `import { galleryChecks } from "./test-helpers/checks.js";\n\ngalleryChecks("${engine}");\n`;
  expect(sources).toEqual({
    "gallery.chromium.node.test.ts": runs("chromium"),
    "gallery.firefox.node.test.ts": runs("firefox"),
    "gallery.webkit.node.test.ts": runs("webkit"),
  });
});
