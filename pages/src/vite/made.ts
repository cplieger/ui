/**
 * made.ts — a file the plug-in makes itself, named by what is in it.
 * @module
 */

import { createHash } from "node:crypto";

export interface Made {
  /** In the tree, such as `assets/prepaint-0f3c41d0a6e2b7a9.js`. */
  readonly path: string;
  readonly body: string | Uint8Array;
}

export const sumOf = (body: string | Uint8Array): string =>
  createHash("sha256").update(body).digest("hex");

/** A file the browser may keep for a year, since other content has another
 *  name. */
export const hashed = (name: string, ending: string, body: Made["body"]): Made => ({
  path: `assets/${name}-${sumOf(body).slice(0, 16)}${ending}`,
  body,
});
