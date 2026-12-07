import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";
import { BaseSequencer, type TestSpecification, type Vitest } from "vitest/node";

import config from "../vitest.config.js";

const ROOT = join(import.meta.dirname, "..");

const { browsers, vitestShards } = (
  JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    cplieger: { browsers: string[]; vitestShards: number };
  }
).cplieger;

/** The test files vitest resolves in CI, one entry per project and file. */
function ciInventory(): { file: string; projectName: string }[] {
  const dir = mkdtempSync(join(tmpdir(), "engines-"));
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST")),
    );
    execFileSync(
      process.execPath,
      [
        join(ROOT, "node_modules/vitest/vitest.mjs"),
        "list",
        "--filesOnly",
        `--json=${join(dir, "files.json")}`,
      ],
      { cwd: ROOT, env: { ...env, CI: "1", CPLIEGER_BROWSERS: browsers.join(",") }, stdio: "pipe" },
    );
    return JSON.parse(readFileSync(join(dir, "files.json"), "utf8")) as {
      file: string;
      projectName: string;
    }[];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// See galleryChecks' JSDoc in test-helpers/checks.ts.
it("runs each engine's gallery checks in a test file of its own, in parallel", () => {
  const engines = Object.fromEntries(
    readdirSync(import.meta.dirname)
      .filter((file) => file.endsWith(".node.test.ts"))
      .flatMap((file): [string, string[]][] => {
        const called =
          readFileSync(join(import.meta.dirname, file), "utf8").match(
            /(?<=galleryChecks\(")\w+(?="\))/g,
          ) ?? [];
        return called.length > 0 ? [[file, called]] : [];
      }),
  );
  expect(engines).toEqual(
    Object.fromEntries(browsers.map((engine) => [`gallery.${engine}.node.test.ts`, [engine]])),
  );

  const test = config.test ?? {};
  const node = (test.projects ?? []).find(
    (project) => typeof project === "object" && "test" in project && project.test?.name === "node",
  ) as { test: { fileParallelism?: boolean; maxWorkers?: number | string } } | undefined;
  expect(node).toBeDefined();
  expect(test.fileParallelism).not.toBe(false);
  expect(test.maxWorkers).not.toBe(1);
  expect(node?.test.fileParallelism).not.toBe(false);
  expect(node?.test.maxWorkers).not.toBe(1);
});

// A gallery file runs its engine's whole gallery, the longest file of that
// engine, so two on one CI shard can run that shard past its job timeout.
it("gives each engine's gallery file a CI shard of its own, whatever the other files", async () => {
  expect(vitestShards).toBeGreaterThanOrEqual(browsers.length);
  const Sequencer = config.test?.sequence?.sequencer ?? BaseSequencer;
  const shard = (files: TestSpecification[], index: number, count: number) =>
    new Sequencer({ config: { root: ROOT, shard: { index, count } } } as unknown as Vitest).shard(
      files,
    );
  const spec = (file: string, projectName: string) =>
    ({ moduleId: file, project: { name: projectName } }) as unknown as TestSpecification;
  const real = ciInventory().map(({ file, projectName }) => spec(file, projectName));
  const galleries = real.filter((file) =>
    /\/gallery\/gallery\.\w+\.node\.test\.ts$/.test(file.moduleId),
  );
  expect(galleries.map((file) => file.moduleId).toSorted()).toEqual(
    browsers.map((engine) => join(ROOT, `gallery/gallery.${engine}.node.test.ts`)).toSorted(),
  );
  const extra = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      spec(join(ROOT, `src/extra/heavy-${i}.test.ts`), "node"),
    );
  const inventories = [
    // A heavy new element file in every engine, next to today's files.
    [
      ...real,
      ...browsers.map((engine) =>
        spec(join(ROOT, "src/media/video/captions.test.ts"), `elements (${engine})`),
      ),
    ],
    // The gallery files with anything from none to thirty others.
    ...Array.from({ length: 31 }, (_, count) => [...galleries, ...extra(count)]),
  ];

  const results = await Promise.all(
    inventories.map(async (files) => {
      const shards = await Promise.all(
        Array.from({ length: vitestShards }, (_, i) => shard(files, i + 1, vitestShards)),
      );
      const ran = shards.flat();
      return {
        files: files.length,
        missing: files.filter((file) => !ran.includes(file)).length,
        repeated: ran.length - new Set(ran).size,
        galleries: Object.fromEntries(
          galleries.map((gallery) => [
            gallery.moduleId.slice(ROOT.length),
            shards.flatMap((files, i) => (files.includes(gallery) ? [i + 1] : [])),
          ]),
        ),
      };
    }),
  );
  const engines = browsers.toSorted();
  expect(results).toEqual(
    inventories.map((files) => ({
      files: files.length,
      missing: 0,
      repeated: 0,
      galleries: Object.fromEntries(
        engines.map((engine, i) => [`/gallery/gallery.${engine}.node.test.ts`, [i + 1]]),
      ),
    })),
  );

  await expect(shard(real, 1, browsers.length - 1)).rejects.toThrow(
    `cplieger.vitestShards of at least ${String(browsers.length)}`,
  );
}, 30_000);
