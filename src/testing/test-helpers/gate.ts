import type { Source } from "./lists.js";

/** Each `path:line` where a source writes a style the strict content policy
 *  is not the control for: a `cssText` assignment, `setAttribute("style")`
 *  or `style=` in a template. */
export function styleWrites(_sources: readonly Source[]): string[] {
  throw new Error("not built");
}

/** Each `path:line` that calls `randomUUID`, or `crypto.subtle`,
 *  `navigator.locks` or `navigator.clipboard` in a file `allow` does not
 *  name. `allow` maps a file to the test that runs its non-secure arm. */
export function secureContextUses(
  _sources: readonly Source[],
  _allow: ReadonlyMap<string, string>,
): string[] {
  throw new Error("not built");
}

/** Every non-test TypeScript source under `root`'s `src/`. */
export function sources(_root: string): Promise<Source[]> {
  throw new Error("not built");
}
