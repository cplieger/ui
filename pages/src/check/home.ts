/**
 * home.ts — the program that stands at `/` in an app whose first page is no
 * described one.
 * @module
 */

import { type Client, functionOf } from "./client.ts";
import type { AppFile } from "./format.ts";
import type { Say } from "./shape.ts";

export interface Home {
  readonly module: string;
  readonly ahead: readonly string[];
  readonly theme?: "light" | "dark";
  /** The functions of the generated client that it gets, with the names of what
   *  each is called with. */
  readonly calls: ReadonlyMap<string, readonly string[]>;
  readonly with: Readonly<Record<string, unknown>>;
}

const OURS = /^@cplieger(?:\/[a-z\d][\w.-]*)+$/u;
const FONT = /^[\w.-]+\.woff2$/u;

/** `functions` are those of the generated client. */
export function homeOf(
  file: AppFile["home"],
  functions: Client["functions"],
  say: Say,
): Home | undefined {
  if (file === undefined) {
    return undefined;
  }
  const isShort = typeof file === "string";
  const {
    module,
    ahead = [],
    theme,
    calls = [],
    with: options = {},
  } = isShort ? { module: file } : file;
  if (!OURS.test(module)) {
    say(isShort ? "/home" : "/home/module", `"${module}" is no module of a package @cplieger/*`);
  }
  for (const [i, name] of ahead.entries()) {
    if (!FONT.test(name)) {
      say(
        `/home/ahead/${String(i)}`,
        `"${name}" is no font: only .woff2 files are asked for ahead, each by its name alone`,
      );
    }
  }
  if (Object.hasOwn(options, "name")) {
    say("/home/with/name", "the name of the app is given to the home by itself");
  }
  const own = calls.map((area, i) => {
    const start = functionOf(area);
    const those = [...functions].filter(
      ([name]) => name.startsWith(start) && /^[A-Z]/u.test(name.slice(start.length)),
    );
    if (those.length === 0) {
      say(`/home/calls/${String(i)}`, `the API has no call of the area "${area}"`);
    }
    return those;
  });
  return {
    module,
    ahead,
    ...(theme !== undefined && { theme }),
    calls: new Map(own.flat()),
    with: options,
  };
}
