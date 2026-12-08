import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const DIRS = ["gallery/pages", "gallery/wire", "docs/system", "templates"];

/** A line teaching that the app is set up through its environment. */
const FROM_ENV =
  /\bin the environment\b|\.env\b|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b(?=[^<]*\b(?:set|restart)\b)/;

describe("the gallery's and reference screens' examples", () => {
  it("set the product up in the app's settings, never through environment variables", () => {
    const found: string[] = [];
    for (const dir of DIRS) {
      for (const name of readdirSync(join(ROOT, dir))) {
        if (!/\.(?:html|ts)$/.test(name)) {
          continue;
        }
        const lines = readFileSync(join(ROOT, dir, name), "utf8").split("\n");
        lines.forEach((line, i) => {
          if (FROM_ENV.test(line.split(/<[^>]+>/).join(""))) {
            found.push(`${dir}/${name}:${String(i + 1)}`);
          }
        });
      }
    }
    expect(found).toEqual([]);
  });
});
