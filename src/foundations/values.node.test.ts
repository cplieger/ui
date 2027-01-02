// Each time, curve, colour and shadow has a name, so one line changes it
// everywhere: a name of src/foundations, or one of the piece's own.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import postcss, { type AtRule } from "postcss";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");

/** What each kind of value looks like when it is written out. */
const KINDS: Readonly<Record<string, RegExp>> = {
  time: /(?<![\w.-])(?:\d*\.)?\d*[1-9]\d*m?s\b/u,
  curve: /cubic-bezier\(|linear\(\s*0/u,
  colour:
    /#[\da-f]{3,8}\b|\b(?:oklch|oklab|rgba?|hsla?|lab|lch)\((?!\s*from\b)|(?<![\w-])(?:white|black|gr[ae]y|red|green|blue|yellow|orange)(?![\w-])/iu,
  shadow: /^(?:inset )?(?:-?[\d.]+(?:px|rem)? ){2}[1-9]/u,
};

/** Each declaration of `css` that writes a value out, as `line: property: value`. */
function written(css: string): string[] {
  const out: string[] = [];
  postcss.parse(css).walkDecls((decl) => {
    const value = decl.value.replaceAll(/\s+/gu, " ").replaceAll(/url\([^)]*\)/gu, "");
    // Chromium resolves no var() in a keyframe's own curve, and plays `ease`.
    const inKeyframe =
      decl.prop === "animation-timing-function" &&
      decl.parent?.parent?.type === "atrule" &&
      (decl.parent.parent as AtRule).name === "keyframes";
    if (decl.prop.startsWith("--") || inKeyframe) {
      return;
    }
    for (const [kind, like] of Object.entries(KINDS)) {
      if ((kind !== "shadow" || decl.prop === "box-shadow") && like.test(value)) {
        out.push(`${String(decl.source?.start?.line)}: ${decl.prop}: ${value} (${kind})`);
      }
    }
  });
  return out;
}

describe("the values of the look", () => {
  it("stand under a name in every stylesheet", async () => {
    const files = (await readdir(SRC, { recursive: true })).filter((f) => f.endsWith(".css"));
    expect(files.length).toBeGreaterThan(100);
    const found = await Promise.all(
      files.map(async (f) =>
        written(await readFile(join(SRC, f), "utf8")).map((one) => `src/${f}:${one}`),
      ),
    );
    expect(found.flat()).toEqual([]);
  });

  it("have no name in a keyframe's own curve, where the browser reads none", async () => {
    const files = (await readdir(SRC, { recursive: true })).filter((f) => f.endsWith(".css"));
    for (const f of files) {
      postcss.parse(await readFile(join(SRC, f), "utf8")).walkAtRules("keyframes", (at) => {
        at.walkDecls("animation-timing-function", (decl) => {
          expect(decl.value, `src/${f}: ${at.params}`).not.toContain("var(");
        });
      });
    }
  });

  it("are found when they are written out, and not where a name or nothing stands", () => {
    const of = (decl: string): number => written(`a { ${decl} }`).length;
    for (const decl of [
      "transition: opacity 160ms",
      "animation: a var(--d) 0.4s",
      "transition-timing-function: cubic-bezier(0, 0, 0, 1)",
      "color: #fff",
      "color: white",
      "background: linear-gradient(oklch(50% 0 0deg), red)",
      "box-shadow: 0 1px 2px var(--c)",
    ]) {
      expect(of(decl), decl).toBe(1);
    }
    for (const decl of [
      "--a: 160ms",
      "transition: opacity var(--cp-dur-short), visibility 0s",
      "color: oklch(from var(--a) l c h / 50%)",
      "mask: url('#fff')",
      "box-shadow: 0 0 0 1px var(--c)",
      "animation: cp-2s-long var(--d)",
      "color: var(--cp-white)",
    ]) {
      expect(of(decl), decl).toBe(0);
    }
  });
});
