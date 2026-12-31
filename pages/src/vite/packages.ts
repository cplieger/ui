/**
 * packages.ts — which package a bundled file is of, and that it is one of
 * ours.
 * @module
 */

import { isAbsolute, join } from "node:path";

import { normalizePath, type Rolldown } from "vite";

const MODULES = "/node_modules/";
const OURS = /^@(?:cplieger|escarcelle)\//u;

export interface Package {
  readonly name: string;
  readonly root: string;
}

/** The package `file` is of, or `undefined` for a file of the app. */
export function packageOf(file: string): Package | undefined {
  const end = file.lastIndexOf(MODULES);
  if (end === -1) {
    return undefined;
  }
  const start = end + MODULES.length;
  const parts = file.slice(start).split("/");
  const name = parts.slice(0, parts[0]?.startsWith("@") === true ? 2 : 1).join("/");
  return { name, root: file.slice(0, start) + name };
}

/** The file of a module, or `undefined` for one that is on no disk. */
export function fileOf(id: string): string | undefined {
  const [path = ""] = id.split("?");
  return isAbsolute(path) ? path : undefined;
}

/** The files something of which is in the bundle. A built stylesheet names
 *  none of its own, and they are among the modules. */
export function shippedIn(bundle: Rolldown.OutputBundle, root: string): readonly string[] {
  return Object.values(bundle).flatMap((one) =>
    one.type === "asset"
      ? one.originalFileNames
          .filter(() => !one.fileName.endsWith(".css"))
          .map((name) => normalizePath(join(root, name)))
      : Object.entries(one.modules)
          // A stylesheet leaves nothing in the script that imports it.
          .filter(([id, { renderedLength }]) => renderedLength > 0 || id.endsWith(".css"))
          .flatMap(([id]) => fileOf(id) ?? []),
  );
}

/** Throws where the bundle needs a file that is neither the app's nor of a
 *  package of ours. */
export function ownOnly(
  ids: readonly string[],
  bundle: Rolldown.OutputBundle,
  wantedBy: (id: string) => string | undefined,
  root: string,
): void {
  for (const id of ids) {
    const file = fileOf(id);
    if (file === undefined) {
      continue;
    }
    const name = packageOf(file)?.name;
    const by = wantedBy(id) ?? "a stylesheet";
    if (name === undefined && !file.startsWith(`${root}/`)) {
      throw new Error(`${by} imports ${file}, which is outside of the app`);
    }
    if (name !== undefined && !OURS.test(name)) {
      throw new Error(
        `${by} imports the package "${name}", and only those of @cplieger/* and @escarcelle/* may be used`,
      );
    }
  }
  for (const one of Object.values(bundle)) {
    const away =
      one.type === "chunk"
        ? [...one.imports, ...one.dynamicImports].find((name) => !(name in bundle))
        : undefined;
    if (away !== undefined) {
      throw new Error(`${one.fileName} imports "${away}", which is not in the bundle`);
    }
  }
}
