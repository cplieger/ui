import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DOCS = join(ROOT, "docs");
const run = promisify(execFile);

async function docPages(): Promise<string[]> {
  const entries = await readdir(DOCS, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)))
    .sort();
}

describe("the published package", () => {
  let dir = "";
  let packed: string[] = [];

  // The tarball itself, listed by tar: npm's --json shape differs between npm majors.
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "cp-ui-pack-"));
    await run("npm", ["pack", "--ignore-scripts", "--pack-destination", dir], { cwd: ROOT });
    const [tarball] = (await readdir(dir)).filter((f) => f.endsWith(".tgz"));
    const { stdout } = await run("tar", ["-tzf", join(dir, tarball ?? "")], {
      maxBuffer: 16 * 1024 * 1024,
    });
    packed = stdout
      .split("\n")
      .filter(Boolean)
      .map((p) => p.replace(/^package\//, ""));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  // An app's agent reads the docs in node_modules, so they describe the tag the app pins.
  it("ships every doc page and no doc image on npm", async () => {
    expect(packed.filter((p) => p.startsWith("docs/")).sort()).toEqual(await docPages());
  });

  it("ships every doc page on JSR", async () => {
    const jsr = JSON.parse(await readFile(join(ROOT, "jsr.json"), "utf8")) as {
      publish: { include: string[]; exclude: string[] };
    };
    expect(jsr.publish.include).toContain("docs/**/*.md");
    expect(jsr.publish.exclude.filter((p) => p.startsWith("docs"))).toEqual([]);
  });
});
