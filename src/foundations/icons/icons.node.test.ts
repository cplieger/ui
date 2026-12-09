import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { iconNames, ownIconNames } from "./icons.js";
import { drift, type Release, restyle, STROKE } from "./test-helpers/lucide.js";

const ROOT = resolve(import.meta.dirname, "../../..");
const SHIPPED = join(ROOT, "icons", "svg");
const require = createRequire(import.meta.url);
const PINNED = dirname(require.resolve("lucide-static/package.json"));
const RELEASE = join(PINNED, "icons");

const NAMES = { lucide: iconNames, own: ownIconNames };
const SHAPE = /<(?:path|circle|rect|line|polyline|polygon|ellipse)\b[^>]*?\/>/gs;
const pinned: Release = (path) => readFile(join(PINNED, path)).catch(() => null);

describe("the shipped icon set", () => {
  it("lists each name once, sorted", () => {
    expect([...iconNames]).toEqual([...new Set(iconNames)].sort());
    expect([...ownIconNames]).toEqual([...new Set(ownIconNames)].sort());
  });

  it("draws its own icons on the same grid and stroke, under names no pinned Lucide has", async () => {
    const lucide = new Set((await readdir(RELEASE)).map((f) => f.replace(/\.svg$/, "")));
    for (const name of ownIconNames) {
      expect(lucide.has(name), `${name} shadows a Lucide drawing`).toBe(false);
      expect(iconNames as readonly string[]).not.toContain(name);
      const root =
        /<svg\b[^>]*>/.exec(await readFile(join(SHIPPED, `${name}.svg`), "utf8"))?.[0] ?? "";
      for (const attr of [
        'viewBox="0 0 24 24"',
        'stroke="currentColor"',
        `stroke-width="${STROKE}"`,
        'stroke-linecap="round"',
        'stroke-linejoin="round"',
      ]) {
        expect(root, `${name}.svg`).toContain(attr);
      }
    }
  });

  it("has exactly one file per name, the pinned lucide-static drawing restyled", async () => {
    expect(await drift(SHIPPED, pinned, NAMES)).toEqual([]);
  });

  it("keeps its own drawings through a sync", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ui-icons-"));
    try {
      await cp(join(ROOT, "icons"), dir, { recursive: true });
      expect(await drift(join(dir, "svg"), pinned, NAMES, true)).toEqual([]);
      for (const name of ownIconNames) {
        await expect(readFile(join(dir, "svg", `${name}.svg`))).resolves.toBeInstanceOf(Buffer);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports a changed, a missing and an extra file and a stale licence", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ui-icons-"));
    try {
      await cp(join(ROOT, "icons"), dir, { recursive: true });
      const svg = join(dir, "svg");
      await writeFile(join(dir, "LICENSE-lucide"), "stale");
      await writeFile(join(svg, "x.svg"), "<svg/>");
      await rm(join(svg, "zap.svg"));
      await writeFile(join(svg, "extra.svg"), "<svg/>");
      expect((await drift(svg, pinned, NAMES)).sort()).toEqual([
        "LICENSE-lucide: differs from the pinned lucide-static LICENSE",
        "extra.svg: no name in iconNames or ownIconNames",
        "x.svg: differs from the restyled pinned lucide-static",
        "zap.svg: missing",
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("ships the files, Lucide's license and the notices, which name each own drawing, on npm and JSR", async () => {
    const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as {
      files: string[];
      exports: Record<string, string>;
    };
    expect(pkg.files).toEqual(
      expect.arrayContaining(["icons/", "NOTICE", "THIRD_PARTY_NOTICES.md"]),
    );
    expect(pkg.exports["./icons"]).toBe("./src/foundations/icons/icons.ts");
    expect(pkg.exports["./icons/svg/*"]).toBe("./icons/svg/*");
    const jsr = JSON.parse(await readFile(join(ROOT, "jsr.json"), "utf8")) as {
      exports: Record<string, string>;
      publish: { include: string[] };
    };
    expect(jsr.exports["./icons"]).toBe("./src/foundations/icons/icons.ts");
    expect(jsr.publish.include).toEqual(
      expect.arrayContaining([
        "icons/svg/*.svg",
        "icons/LICENSE-lucide",
        "NOTICE",
        "THIRD_PARTY_NOTICES.md",
      ]),
    );
    expect(await readFile(join(ROOT, "icons", "LICENSE-lucide"), "utf8")).toMatch(/^ISC License/);
    const notice = await readFile(join(ROOT, "NOTICE"), "utf8");
    const thirdParty = await readFile(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
    expect(notice).toContain("icons/LICENSE-lucide");
    for (const name of ownIconNames) {
      expect(notice, "NOTICE").toContain(name);
      expect(thirdParty, "THIRD_PARTY_NOTICES.md").toContain(name);
    }
  });
});

describe("the restyle", () => {
  it("keeps every line of the drawing and the licence, and sets only the stroke", async () => {
    const lucide = await readFile(join(RELEASE, "folder.svg"), "utf8");
    const ours = restyle(lucide);
    const lines = (svg: string) => [...svg.matchAll(SHAPE)].map((m) => m[0].replace(/\s+/g, " "));
    expect(lines(ours)).toEqual(lines(lucide));
    expect(ours).toContain("@license lucide-static");
    expect(ours).toContain('stroke-width="2.25"');
    expect(ours).not.toContain('stroke-width="2"');
  });

  it("names the source package and its licence, and writes the same file for any release", async () => {
    const lucide = await readFile(join(RELEASE, "folder.svg"), "utf8");
    const bumped = lucide.replace(/(?<=@license lucide-static v)\S+/, "99.0.0");
    const unversioned = lucide.replace(/(?<=@license lucide-static) v\S+/, "");
    expect(bumped).not.toBe(lucide);
    expect(unversioned).not.toBe(lucide);
    expect(restyle(bumped)).toBe(restyle(lucide));
    expect(restyle(unversioned)).toBe(restyle(lucide));
    expect(restyle(lucide).split("\n")[0]).toBe("<!-- @license lucide-static - ISC -->");
  });
});
