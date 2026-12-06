import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import config from "../vitest.config.js";

// See galleryChecks' JSDoc in test-helpers/checks.ts.
it("runs each engine's gallery checks in a test file of its own, in parallel", () => {
  const { browsers } = (
    JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")) as {
      cplieger: { browsers: string[] };
    }
  ).cplieger;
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
