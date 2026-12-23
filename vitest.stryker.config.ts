// The tests the weekly mutation run (Stryker, stryker.config.json) runs
// against each mutant: every browser project, in Chromium alone, and the node
// tests that import a ui module. Stryker's sandbox holds instrumented copies of
// src/, so the node tests that read a file as text, bundle, pack or build the
// gallery would measure the instrumented copy and fail before any mutant runs.
import { globSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";

import { configDefaults, defineConfig, type TestProjectInlineConfiguration } from "vitest/config";

import base from "./vitest.config.js";

// Static imports only: a sync test loads its generated module with import() and reads it as text.
const RELATIVE_IMPORT = /(?<=^(?:import|export)(?:[^;]*?from)?\s*")\.\.?\/[^"]+(?=";)/gm;

/** Whether `file` imports a module outside every test-helpers directory: the code the test runs. */
function importsAModule(file: string): boolean {
  return [...readFileSync(file, "utf8").matchAll(RELATIVE_IMPORT)].some(
    ([path]) => !join(dirname(file), path).split(sep).includes("test-helpers"),
  );
}

const behaviour = globSync("src/**/*.node.test.ts").filter(importsAModule);

const projects = (base.test?.projects ?? []) as TestProjectInlineConfiguration[];

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    // Stryker times out a mutant that hangs a page itself; the silence probe would end its worker.
    reporters: configDefaults.reporters,
    projects: projects.map((project) => ({
      ...project,
      test: {
        ...project.test,
        ...(project.test?.name === "node" ? { include: behaviour } : {}),
        // A performance test bounds the uninstrumented code's time.
        exclude: [...(project.test?.exclude ?? []), "src/**/*.performance.test.ts"],
        // Instrumented code runs several times slower than the shipped code.
        testTimeout: 60_000,
        hookTimeout: 120_000,
      },
    })),
  },
});
