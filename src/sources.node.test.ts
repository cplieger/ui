import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

// The one declaration-block copier: a per-property copy drops a shorthand
// that reads a custom property, so it assigns cssText whole.
const COPIER = "src/core/inline-style/inline-style.ts";

const WRITE =
  /\.cssText\s*\+?=(?!=)|\.style\s*=(?!=)|\.setAttribute\(\s*["']style["']|\.setAttributeNS\([^,]*,\s*["']style["']/i;

/** Each `path:line` of `sources` that writes a style through cssText or a
 *  style attribute, which a strict `style-src` refuses, outside the copier. */
function styleWrites(sources: readonly { path: string; text: string }[]): string[] {
  return sources.flatMap(({ path, text }) =>
    path === COPIER
      ? []
      : text.split("\n").flatMap((line, i) => {
          const code = line.trimStart();
          return !code.startsWith("//") && !code.startsWith("*") && WRITE.test(line)
            ? [`${path}:${String(i + 1)}`]
            : [];
        }),
  );
}

async function librarySources(): Promise<{ path: string; text: string }[]> {
  const files = await readdir(join(ROOT, "src"), { recursive: true });
  const paths = files
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.includes("test-helpers"))
    .map((f) =>
      relative(ROOT, join(ROOT, "src", f))
        .split(sep)
        .join("/"),
    );
  return Promise.all(
    paths.map(async (path) => ({ path, text: await readFile(join(ROOT, path), "utf8") })),
  );
}

describe("ui's sources", () => {
  it("write no style through cssText or a style attribute, but for the one copier", async () => {
    const sources = await librarySources();
    expect(sources.some((s) => s.path === COPIER)).toBe(true);
    expect(styleWrites(sources), "write each property with style.setProperty").toEqual([]);
  });

  it("refuses cssText in any other file, the copier's own line included", () => {
    const line = "to.style.cssText = from.style.cssText;";
    expect(
      styleWrites([
        { path: COPIER, text: line },
        { path: "src/core/other/other.ts", text: line },
        { path: "src/a.ts", text: 'b.setAttribute("style", v);\n// c.style.cssText = "";' },
        {
          path: "src/b.ts",
          text: 'n.style.setProperty("--cp-x", v);\nif (a.style.cssText == "") {}',
        },
        { path: "src/c.ts", text: 'b.setAttributeNS(null, "style", v);\nb.style = "color: red";' },
      ]),
    ).toEqual(["src/core/other/other.ts:1", "src/a.ts:1", "src/c.ts:1", "src/c.ts:2"]);
  });
});
