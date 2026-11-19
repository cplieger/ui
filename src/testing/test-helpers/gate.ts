import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";

import { scan } from "../source.js";
import type { Hit } from "../source.js";
import type { Source } from "./lists.js";

/** What `scan` reads in `text`; throws naming `path` for a source Node's
 *  type stripper refuses, which no list or gate can read. */
export function hits(path: string, text: string): readonly Hit[] {
  const out = scan(text);
  const [first] = out;
  if (first?.form === "syntax") {
    const where = first.line === undefined ? path : `${path}:${String(first.line)}`;
    throw new Error(`${where}: ${first.reason}`);
  }
  return out as readonly Hit[];
}

/** Each `path:line` where a source writes a style the strict content policy
 *  is not the control for: a `cssText` assignment, `setAttribute("style")`
 *  or `style=` in a template. */
export function styleWrites(sources: readonly Source[]): string[] {
  return sources.flatMap(({ path, text }) => [
    ...new Set(
      hits(path, text)
        .filter(
          (h) =>
            h.form === "css-text" || h.form === "attribute-style" || h.form === "template-style",
        )
        .map((h) => `${path}:${String(h.line)}`),
    ),
  ]);
}

/** Each `path:line` that calls `randomUUID`, or reads `crypto.subtle`,
 *  `navigator.locks` or `navigator.clipboard` in any spelling in a file
 *  `allow` does not name. `allow` maps a file to the test that runs its
 *  non-secure arm. */
export function secureContextUses(
  sources: readonly Source[],
  allow: ReadonlyMap<string, string>,
): string[] {
  return sources.flatMap(({ path, text }) =>
    hits(path, text)
      .filter((h) => h.form === "secure" && (h.value === "randomUUID" || !allow.has(path)))
      .map((h) => `${path}:${String(h.line)}`),
  );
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
