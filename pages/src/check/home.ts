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

const OURS = /^@(?:cplieger|escarcelle)(?:\/[a-z\d][\w.-]*)+$/u;
const FONT = /^[\w.-]+\.woff2$/u;

/** `names` are those of all calls of the API, and `functions` what the generated
 *  client has for them. */
export function homeOf(
  file: AppFile["home"],
  names: readonly string[],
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
    say(
      isShort ? "/home" : "/home/module",
      `"${module}" is no module of a package @cplieger/* or @escarcelle/*`,
    );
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
    const those = names.filter((name) => name.split(".")[0] === area);
    if (those.length === 0) {
      say(`/home/calls/${String(i)}`, `the API has no call of the area "${area}"`);
    }
    // A WebSocket has its address in place of a function.
    return those.map((call) => {
      const named = [functionOf(call), `${functionOf(call)}Address`].flatMap((name) => {
        const args = functions.get(name);
        return args === undefined ? [] : [[name, args] as const];
      });
      if (named.length === 0) {
        say(`/home/calls/${String(i)}`, `the generated client has no function for "${call}"`);
      }
      return named;
    });
  });
  return {
    module,
    ahead,
    ...(theme !== undefined && { theme }),
    calls: new Map(own.flat(2)),
    with: options,
  };
}
