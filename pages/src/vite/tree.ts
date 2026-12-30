/**
 * tree.ts — the folder `httpserver.SPA` serves: what may stand in it, how it
 * is emptied, and its list `bundle.json`.
 * @module
 */

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

import type { Rolldown } from "vite";

import type { Address } from "../check/addresses.ts";
import { sumOf } from "./made.ts";
import type { Script } from "./scripts.ts";

const LIST = "bundle.json";
/** An app keeps it there so that Git has the folder. */
const KEPT = ".gitignore";
/** All that a build puts there. */
const BUILT = [LIST, "index.html", "home.html", "assets", "licenses"];

/** The endings of `httpserver.ContentTypes` that a bundle can have. */
const SERVED = new Set(
  ".html .js .css .webmanifest .svg .png .jpg .jpeg .gif .webp .avif .woff2 .woff .txt".split(" "),
);

/** Throws for a file the server would refuse, by its place or its type. */
export function holdTypes(paths: readonly string[]): void {
  const other = paths.find(
    (path) =>
      !SERVED.has(extname(path)) || !/^(?:(?:index|home)\.html$|(?:assets|licenses)\/)/u.test(path),
  );
  if (other !== undefined) {
    throw new Error(`the server does not serve a file such as ${other}`);
  }
}

/** Empties `folder`, but for its `.gitignore`. Throws when it holds what no
 *  build has put there. */
export function clear(folder: string): void {
  const names = existsSync(folder) ? readdirSync(folder) : [];
  const other = names.find((name) => name !== KEPT && !BUILT.includes(name));
  if (other !== undefined) {
    throw new Error(`${folder} is emptied by each build, and it holds ${other}`);
  }
  for (const name of BUILT) {
    rmSync(join(folder, name), { recursive: true, force: true });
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
