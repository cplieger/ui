import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";

import { code, scan } from "../source.js";
import type { Source } from "./lists.js";

/** Each `path:line` where a source writes a style the strict content policy
 *  is not the control for: a `cssText` assignment, `setAttribute("style")`
 *  or `style=` in a template. */
export function styleWrites(sources: readonly Source[]): string[] {
  return sources.flatMap(({ path, text }) => [
    ...new Set(
      scan(text)
        .filter(
          (h) =>
            h.form === "css-text" || h.form === "attribute-style" || h.form === "template-style",
        )
        .map((h) => `${path}:${String(h.line)}`),
    ),
  ]);
}

const SECURE =
  /\brandomUUID\b|\bcrypto\s*(?:\??\.\s*subtle\b|(?:\?\.)?\[\s*(["'`])subtle\1)|\bnavigator\s*(?:\??\.\s*(?:locks|clipboard)\b|(?:\?\.)?\[\s*(["'`])(?:locks|clipboard)\2)/g;

/** Each `path:line` that calls `randomUUID`, or `crypto.subtle`,
 *  `navigator.locks` or `navigator.clipboard` in a file `allow` does not
 *  name. `allow` maps a file to the test that runs its non-secure arm. */
export function secureContextUses(
  sources: readonly Source[],
  allow: ReadonlyMap<string, string>,
): string[] {
  return sources.flatMap(({ path, text }) => {
    const src = code(text);
    return [...src.matchAll(SECURE)]
      .filter((m) => m[0] === "randomUUID" || !allow.has(path))
      .map((m) => `${path}:${String(src.slice(0, m.index).split("\n").length)}`);
  });
}

/** Every non-test TypeScript source under `root`'s `src/`, as the package
 *  ships it. */
export async function sources(root: string): Promise<Source[]> {
  const files = await readdir(join(root, "src"), { recursive: true });
  const paths = files
    .map((f) => ["src", ...f.split(sep)].join("/"))
    .filter(
      (p) =>
        p.endsWith(".ts") &&
        !p.endsWith(".test.ts") &&
        !p.endsWith("-setup.ts") &&
        !p.endsWith(".d.ts") &&
        !p.includes("/test-helpers/"),
    )
    .sort();
  return Promise.all(
    paths.map(async (path) => ({
      path,
      text: await readFile(join(root, path), "utf8"),
    })),
  );
}
