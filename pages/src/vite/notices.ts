/**
 * notices.ts — the licences of all that is in the bundle, in one file.
 * @module
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import type { Made } from "./made.ts";
import { packageOf, type Package } from "./packages.ts";

const LICENCE = /^(?:LICEN[SC]E|COPYING)/iu;
const NOTICE = /^(?:LICEN[SC]E|COPYING|NOTICE|THIRD_PARTY_NOTICES)/iu;
/** A file with such an ending is code, also when it is called `license.js`. */
const CODE = /\.(?:[cm]?[jt]sx?|css|json|map|go|svg|png|woff2?)$/iu;
const VERSION = /^\d[\dA-Za-z.+-]*$/u;

/** The notices of the packages of `files`, and those that stand beside the
 *  app's own ones in `web`. A notice in a folder is for the files in it, so
 *  each folder from a file up to its package is looked at. Throws for a
 *  package without one. */
export function writeNotices(files: readonly string[], web: string): Made {
  const sections = new Set<string>();
  const folders = new Map<string, Package | undefined>();
  for (const file of files) {
    const owner = packageOf(file);
    const top = owner?.root ?? web;
    for (let at = dirname(file); `${at}/`.startsWith(`${top}/`); at = dirname(at)) {
      folders.set(at, owner);
    }
  }
  for (const [folder, owner] of folders) {
    const names = noticesIn(folder);
    if (owner?.root === folder && !names.some((name) => LICENCE.test(name))) {
      throw new Error(`the package "${owner.name}" has no licence file, so it cannot be shipped`);
    }
    const of = owner === undefined ? "" : `${owner.name} ${versionOf(owner)}: `;
    for (const name of names) {
      const file = join(folder, name);
      const title = `${of}${relative(owner?.root ?? web, file)}`;
      const text = readFileSync(file, "utf8").trim();
      sections.add(`${title}\n${"=".repeat(title.length)}\n\n${text}\n`);
    }
  }
  return { path: "licenses/THIRD_PARTY_NOTICES.txt", body: [...sections].sort().join("\n\n") };
}

const noticesIn = (folder: string): readonly string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((one) => one.isFile() && NOTICE.test(one.name) && !CODE.test(one.name))
    .map(({ name }) => name);

function versionOf({ name, root }: Package): string {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    readonly version?: unknown;
  };
  if (typeof version !== "string" || !VERSION.test(version)) {
    throw new Error(`the package "${name}" says no version`);
  }
  return version;
}
