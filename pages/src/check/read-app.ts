/**
 * read-app.ts — reads the files of an app from the disk.
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** What the checker reads, as the content of the files. */
export interface AppFiles {
  /** `app.json`. */
  readonly app: unknown;
  /** Each page by the name of its file. */
  readonly pages: Readonly<Record<string, unknown>>;
  /** `words/en.json`. */
  readonly words: unknown;
  /** The API document. */
  readonly api: unknown;
  /** The generated client, as text. */
  readonly client: string;
}

function json(file: string): unknown {
  const text = readFileSync(file, "utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    throw new Error(`${file}: is no JSON: ${err instanceof Error ? err.message : ""}`, {
      cause: err,
    });
  }
}

/** Reads the app in `folder`, with its API document and its generated client.
 *  Throws where a file is missing or is no JSON. An app of a home alone has
 *  neither a folder of pages nor one of words. */
export function readApp(folder: string, openapi: string, client: string): AppFiles {
  const pages = existsSync(join(folder, "pages"))
    ? readdirSync(join(folder, "pages"))
        .filter((file) => file.endsWith(".json"))
        .sort()
    : [];
  return {
    app: json(join(folder, "app.json")),
    pages: Object.fromEntries(
      pages.map((file) => [basename(file, ".json"), json(join(folder, "pages", file))]),
    ),
    words:
      pages.length === 0 && !existsSync(join(folder, "words"))
        ? {}
        : json(join(folder, "words", "en.json")),
    api: json(openapi),
    client: readFileSync(client, "utf8"),
  };
}
