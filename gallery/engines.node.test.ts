import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { expect, it } from "vitest";
import { BaseSequencer, type TestSpecification, type Vitest } from "vitest/node";

import config from "../vitest.config.js";

const ROOT = join(import.meta.dirname, "..");

interface Runs {
  readonly browsers: string[];
  readonly vitestShards?: number;
  readonly shards?: number;
}
// The key and its count of shards have one name here and one in the CI the repo
// moves to, which renames them.
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
  readonly ci?: Runs;
  readonly cplieger?: Runs;
};
const { browsers, shards: ofOrg = 1, vitestShards = ofOrg } = pkg.ci ?? pkg.cplieger!;

/** The one check that asks what only Chromium's DevTools say. */
const CHROMIUM_ONLY =
  "restyles under a tenth of the page, not all of it, once a node is added to a chart";

/** What `vitest list` resolves with CI's environment and every configured
 *  engine: one entry per project and file with --filesOnly, else per test. */
async function ciList(
  ...args: string[]
): Promise<{ name?: string; file: string; projectName: string }[]> {
  const dir = mkdtempSync(join(tmpdir(), "engines-"));
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST")),
    );
    await promisify(execFile)(
      process.execPath,
      [
        join(ROOT, "node_modules/vitest/vitest.mjs"),
        "list",
        ...args,
        `--json=${join(dir, "list.json")}`,
      ],
      { cwd: ROOT, env: { ...env, CI: "1", CPLIEGER_BROWSERS: browsers.join(",") } },
    );
    return JSON.parse(readFileSync(join(dir, "list.json"), "utf8")) as {
      name?: string;
      file: string;
      projectName: string;
    }[];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// See galleryTests' JSDoc in test-helpers/suite.ts. The suite names come
// from collecting the files (--no-static-parse), because each wrapper
// registers its checks through an imported function.
it("runs each engine's gallery once, in three files on three CI shards, in parallel", async () => {
  // Each asks vitest anew, which takes seconds, so they ask side by side.
  const [every, ...lists] = await Promise.all([
    ciList("--no-static-parse", "--project", "node", "gallery/gallery."),
    ...Array.from({ length: vitestShards }, (_, i) =>
      ciList("--filesOnly", `--shard=${String(i + 1)}/${String(vitestShards)}`),
    ),
  ]);
  const shards = lists.map((list) => new Set(list.map(({ file }) => file)));
  const names = new Map<string, string[]>();
  for (const { name, file } of every) {
    const engine = /^the gallery in (\w+) > /.exec(name ?? "")?.[1];
    if (engine !== undefined) {
      const key = JSON.stringify([engine, file]);
      names.set(key, [...(names.get(key) ?? []), name ?? ""]);
    }
  }
  const found: Record<string, { file: string; shards: number[]; repeated: number }[]> = {};
  for (const [key, tests] of [...names].toSorted(([a], [b]) => (a < b ? -1 : 1))) {
    const [engine, file] = JSON.parse(key) as [string, string];
    (found[engine] ??= []).push({
      file: file.slice(ROOT.length + 1),
      shards: shards.flatMap((files, i) => (files.has(file) ? [i + 1] : [])),
      repeated: tests.length - new Set(tests).size,
    });
  }
  expect(found).toEqual(
    Object.fromEntries(
      browsers.toSorted().map((engine, i) => [
        engine,
        [1, 2, 3].map((third) => ({
          file: `gallery/gallery.${engine}.${String(third)}.node.test.ts`,
          shards: [((3 * i + third - 1) % vitestShards) + 1],
          repeated: 0,
        })),
      ]),
    ),
  );
  // Each check stands in one third of its engine, and every engine has them all.
  const checks = [...names].map(
    ([key, tests]) =>
      [
        (JSON.parse(key) as [string, string])[0],
        tests.map((name) => name.replace(/^the gallery in \w+ > /, "")),
      ] as const,
  );
  const of = (engine: string) =>
    checks
      .filter(([one]) => one === engine)
      .flatMap(([, tests]) => tests)
      .toSorted();
  for (const engine of browsers) {
    expect(new Set(of(engine)).size).toBe(of(engine).length);
    expect(of("chromium").filter((name) => !of(engine).includes(name))).toEqual(
      engine === "chromium" ? [] : [CHROMIUM_ONLY],
    );
  }

  const test = config.test ?? {};
  const node = (test.projects ?? []).find(
    (project) => typeof project === "object" && "test" in project && project.test?.name === "node",
  ) as { test: { fileParallelism?: boolean; maxWorkers?: number | string } } | undefined;
  expect(node).toBeDefined();
  expect(test.fileParallelism).not.toBe(false);
  expect(test.maxWorkers).not.toBe(1);
  expect(node?.test.fileParallelism).not.toBe(false);
  expect(node?.test.maxWorkers).not.toBe(1);
}, 60_000);

// The gallery's files are the longest of all, so too many of them on one CI
// shard can run that shard past its job timeout.
it("deals the gallery's files out to the CI shards evenly, whatever the other files", async () => {
  const Sequencer = config.test?.sequence?.sequencer ?? BaseSequencer;
  const shard = (files: TestSpecification[], index: number, count: number) =>
    new Sequencer({ config: { root: ROOT, shard: { index, count } } } as unknown as Vitest).shard(
      files,
    );
  const spec = (file: string, projectName: string) =>
    ({ moduleId: file, project: { name: projectName } }) as unknown as TestSpecification;
  const real = (await ciList("--filesOnly")).map(({ file, projectName }) =>
    spec(file, projectName),
  );
  const galleries = real.filter((file) =>
    /\/gallery\/gallery\.\w+\.\d\.node\.test\.ts$/.test(file.moduleId),
  );
  expect(galleries.map((file) => file.moduleId).toSorted()).toEqual(
    browsers
      .flatMap((engine) =>
        [1, 2, 3].map((third) =>
          join(ROOT, `gallery/gallery.${engine}.${String(third)}.node.test.ts`),
        ),
      )
      .toSorted(),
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
  const names = galleries.map((gallery) => gallery.moduleId.slice(ROOT.length)).toSorted();
  expect(results).toEqual(
    inventories.map((files) => ({
      files: files.length,
      missing: 0,
      repeated: 0,
      galleries: Object.fromEntries(names.map((name, i) => [name, [(i % vitestShards) + 1]])),
    })),
  );
}, 30_000);
