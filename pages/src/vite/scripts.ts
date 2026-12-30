/**
 * scripts.ts — the scripts that stand alone, beside the app's own: each is
 * built by itself into one file with all it needs.
 * @module
 */

import { build, type ResolvedConfig } from "vite";

import { hashed, type Made } from "./made.ts";
import { fileOf } from "./packages.ts";

export interface Script extends Made {
  readonly name: string;
  /** Whether the shell loads it before the first paint. */
  readonly inHead: boolean;
  /** The files it is made of. */
  readonly files: readonly string[];
}

/** The worker of the live lists, for an app that has them. */
export const WORKER = "lists";

/** They are built before the entry is written, so it can hold an address. */
const SOURCES = [
  {
    name: "prepaint",
    inHead: true,
    code: `import { applyTheme } from "@cplieger/ui/theme"; applyTheme();`,
  },
  // All tabs share it, and through it one line to the server.
  { name: WORKER, inHead: false, code: `import "@cplieger/httpwire/lists/worker";` },
];

export async function classicScripts(config: ResolvedConfig): Promise<readonly Script[]> {
  return Promise.all(SOURCES.map((source) => scriptOf(source, config)));
}

async function scriptOf(
  { name, inHead, code }: (typeof SOURCES)[number],
  { root, resolve, build: { target } }: ResolvedConfig,
): Promise<Script> {
  const id = `virtual:cplieger-pages-${name}`;
  const built = await build({
    configFile: false,
    root,
    logLevel: "silent",
    publicDir: false,
    resolve: { alias: resolve.alias, preserveSymlinks: resolve.preserveSymlinks },
    plugins: [
      {
        name: "cplieger-pages-script",
        resolveId: (wanted) => (wanted === id ? id : undefined),
        load: (wanted) => (wanted === id ? code : undefined),
      },
    ],
    build: {
      write: false,
      target,
      modulePreload: { polyfill: false },
      rolldownOptions: { input: { [name]: id }, output: { format: "iife" } },
    },
  });
  const [chunk] = "output" in built ? built.output : [];
  if (chunk === undefined) {
    throw new Error(`the script "${name}" was not built`);
  }
  const files = Object.keys(chunk.modules).flatMap((module) => fileOf(module) ?? []);
  return { name, inHead, files, ...hashed(name, ".js", chunk.code) };
}
