/**
 * tree.ts — the folder `httpserver.SPA` serves: what may stand in it, how it
 * is emptied, and its list `bundle.json`.
 * @module
 */

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";

import type { Rolldown } from "vite";

import type { Address } from "../check/addresses.ts";
import type { Places } from "./app.ts";
import { sumOf } from "./made.ts";
import type { Script } from "./scripts.ts";

const LIST = "bundle.json";
/** An app keeps it there so that Git has the folder. */
const KEPT = ".gitignore";

/** The endings of `httpserver.ContentTypes` that a bundle can have. */
const SERVED = new Set(
  ".html .js .css .webmanifest .svg .png .jpg .jpeg .gif .webp .avif .woff2 .woff .txt".split(" "),
);

/** Throws for a file the server would not know the type of. */
export function holdTypes(paths: readonly string[]): void {
  const other = paths.find((path) => !SERVED.has(extname(path)));
  if (other !== undefined) {
    throw new Error(`the server does not serve a file such as ${other}`);
  }
}

/** Empties `folder`, but for its `.gitignore`. Throws when it holds what no
 *  build has put there. */
export function clear(folder: string, { root, web }: Places): void {
  const isAround = (inner: string): boolean => !relative(folder, inner).startsWith("..");
  if (isAround(root) || isAround(web) || !relative(web, folder).startsWith("..")) {
    throw new Error(`${folder} is emptied by each build, so it cannot hold the app or its pages`);
  }
  if (!existsSync(folder)) {
    return;
  }
  const own = readdirSync(folder, { recursive: true, encoding: "utf8" }).find(
    (path) => basename(path) === ".git" || extname(path) === ".go",
  );
  if (own !== undefined) {
    throw new Error(`${folder} is emptied by each build, and it holds ${own}`);
  }
  for (const name of readdirSync(folder)) {
    if (name !== KEPT) {
      rmSync(join(folder, name), { recursive: true });
    }
  }
}

/** Writes the list of all files in `folder`, last, so that a build that was
 *  cut off has none and the server says so. */
export function writeBundle(
  folder: string,
  bundle: Rolldown.OutputBundle,
  scripts: readonly Script[],
  pages: readonly Address[],
): void {
  const paths = Object.keys(bundle).sort();
  const files = Object.fromEntries(
    paths.map((path) => [path, sumOf(readFileSync(join(folder, path)))]),
  );
  const app = Object.values(bundle).flatMap((one) =>
    one.type === "chunk" && one.isEntry
      ? [
          { name: one.name, kind: "module", path: one.fileName },
          ...[...(one.viteMetadata?.importedCss ?? [])].map((path) => ({
            name: one.name,
            kind: "style",
            path,
          })),
        ]
      : [],
  );
  const list = {
    files,
    entries: [...scripts.map(({ name, path }) => ({ name, kind: "classic", path })), ...app],
    pages,
  };
  writeFileSync(join(folder, LIST), `${JSON.stringify(list, null, 2)}\n`);
}
