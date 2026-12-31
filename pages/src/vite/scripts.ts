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
  /** The shells that load it before the first paint. */
  readonly inHead: "all" | "pages" | "none";
  /** The files it is made of. */
  readonly files: readonly string[];
}

/** The worker of the live lists, for an app that has them. */
export const WORKER = "lists";

/** They are built before the entry is written, so it can hold an address. */
const SOURCES = [
  // Ahead of all others, so that it hears when one of them does not come.
  {
    name: "first",
    inHead: "all",
    code: `import { watchStart } from "@cplieger/pages/first"; watchStart(document);`,
  },
  {
    name: "prepaint",
    inHead: "pages",
    code: `import { applyTheme } from "@cplieger/ui/theme"; applyTheme();`,
  },
  // All tabs share it, and through it one line to the server.
  { name: WORKER, inHead: "none", code: `import "@cplieger/httpwire/lists/worker";` },
] as const satisfies readonly (Pick<Script, "name" | "inHead"> & { readonly code: string })[];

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
