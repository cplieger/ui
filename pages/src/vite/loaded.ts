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
  /** The stylesheets of all of them, in the order they count. */
  readonly styles: readonly string[];
}

const at = (path: string): string => `/${path}`;

/** What the page of the entry `id` loads. Throws where it was not built. */
export function loadedBy(id: string, bundle: Rolldown.OutputBundle): Loaded {
  const entry = Object.values(bundle).find(
    (one) => one.type === "chunk" && one.isEntry && one.facadeModuleId === id,
  );
  if (entry?.type !== "chunk") {
    throw new Error(`the entry ${id} was not built`);
  }
  const imports = new Set<string>();
  const styles = new Set<string>();
  const walk = (chunk: Rolldown.OutputChunk): void => {
    for (const name of chunk.imports) {
      const one = bundle[name];
      if (one?.type === "chunk" && one !== entry && !imports.has(name)) {
        imports.add(name);
        walk(one);
      }
    }
    for (const path of chunk.viteMetadata?.importedCss ?? []) {
      styles.add(path);
    }
  };
  walk(entry);
  return { entry: at(entry.fileName), imports: [...imports].map(at), styles: [...styles].map(at) };
}

/** The address of the one file that was called `name` in its package. Throws
 *  where there is none or more than one. */
export function fontOf(name: string, bundle: Rolldown.OutputBundle): string {
  const found = Object.values(bundle).filter(
    (one) =>
      one.type === "asset" && one.originalFileNames.some((original) => basename(original) === name),
  );
  const [font] = found;
  if (font === undefined || found.length > 1) {
    const count = found.length === 0 ? "no file" : `${String(found.length)} files`;
    throw new Error(`app.json /home/ahead: the build has ${count} with the name ${name}`);
  }
  return at(font.fileName);
}
