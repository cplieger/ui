/**
 * loaded.ts — the files of a build that a page has to load at its start.
 * @module
 */

import { basename } from "node:path";

import type { Rolldown } from "vite";

export interface Loaded {
  readonly entry: string;
  /** The scripts it imports, down to the last. */
  readonly imports: readonly string[];
  readonly style: string;
  /** The files that these name, such as fonts, by their paths in the tree. */
  readonly files: ReadonlySet<string>;
}

const at = (path: string): string => `/${path}`;

/** What the page of the entry `id` loads, which is called `what`. Throws where
 *  that is not one stylesheet: Vite keeps no order between two. */
export function loadedBy(id: string, what: string, bundle: Rolldown.OutputBundle): Loaded {
  const entry = Object.values(bundle).find(
    (one) => one.type === "chunk" && one.isEntry && one.facadeModuleId === id,
  );
  if (entry?.type !== "chunk") {
    throw new Error(`the entry ${id} was not built`);
  }
  const chunks = new Map([[entry.fileName, entry]]);
  for (const chunk of chunks.values()) {
    for (const name of chunk.imports) {
      const one = bundle[name];
      if (one?.type === "chunk") {
        chunks.set(name, one);
      }
    }
  }
  const made = [...chunks.values()].flatMap(({ viteMetadata }) => viteMetadata ?? []);
  const styles = new Set(made.flatMap(({ importedCss }) => [...importedCss]));
  const [style] = styles;
  if (style === undefined || styles.size > 1) {
    throw new Error(`${what} needs one stylesheet of its own, and has ${String(styles.size)}`);
  }
  const [, ...imports] = chunks.keys();
  return {
    entry: at(entry.fileName),
    imports: imports.map(at),
    style: at(style),
    files: new Set(made.flatMap(({ importedAssets }) => [...importedAssets])),
  };
}

/** The address of the one file among those of a home that was called `name` in
 *  its package. Throws where there is none or more than one. */
export function fontOf(name: string, { files }: Loaded, bundle: Rolldown.OutputBundle): string {
  const found = Object.values(bundle).filter(
    (one) =>
      one.type === "asset" &&
      files.has(one.fileName) &&
      one.originalFileNames.some((original) => basename(original) === name),
  );
  const [font] = found;
  if (font === undefined || found.length > 1) {
    const count = found.length === 0 ? "no file" : `${String(found.length)} files`;
    throw new Error(`app.json /home/ahead: the home has ${count} with the name ${name}`);
  }
  return at(font.fileName);
}
