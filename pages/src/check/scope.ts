/**
 * scope.ts — what every part of the checker works with: the app, the page it
 * is on, and what can be named at one place of it.
 * @module
 */

import type { CallPlan, Look, OwnName } from "../plan.ts";
import type { Api, ApiCall, Schema } from "./api.ts";
import { type Client, functionOf } from "./client.ts";
import type { ActFile, PageFile, PieceFile } from "./format.ts";
import type { Say } from "./shape.ts";
import type { Words } from "./words.ts";

export interface App {
  readonly api: Api;
  readonly client: Client;
  readonly words: Words;
  /** A page whose file cannot be read stands here with nothing. */
  readonly pages: ReadonlyMap<string, PageFile | undefined>;
  /** The pages that ui draws by itself in it. */
  readonly own: readonly OwnName[];
  readonly looks: Readonly<Record<string, Readonly<Record<string, Look>>>>;
  /** Each call the pages name, and every code one of them can answer. */
  readonly calls: Map<string, CallPlan>;
  readonly codes: Set<string>;
}
export interface Scope {
  readonly app: App;
  readonly page: PageFile;
  /** What each `data` of the page answers. */
  readonly answers: ReadonlyMap<string, Schema | undefined>;
  /** The names of the `data` that may never be read. */
  readonly unsure: ReadonlySet<string>;
  readonly say: Say;
}

/** What a value can come from at one place. */
export interface Here {
  readonly row?: Schema | undefined;
  readonly read?: Schema | undefined;
  readonly answer?: Schema | undefined;
  readonly offer?: Schema | undefined;
  /** The fields of the row that are there for certain. */
  readonly there?: ReadonlySet<string>;
  /** The calls a row can offer. */
  readonly offered?: readonly string[];
  /** The acts that stand together: of a row, a head or a whole piece. The
   *  page's own have none. */
  readonly acts?: readonly ActFile[];
  /** Set where an act is for several rows at once. There is no `row` then. */
  readonly several?: {
    /** What each of them holds. */
    readonly row: Schema | undefined;
    /** The list they are chosen in, and what else can be done with them. */
    readonly list?: PieceFile;
  };
  /** The names of the fields that are edited in the rows. */
  readonly edited?: readonly string[];
}

/** The scope of what stands on no page, such as the menu. A value can only be a
 *  fixed one there. */
export const nowhere = (app: App, say: Say): Scope => ({
  app,
  page: { page: "", at: "/", title: "", pieces: {}, zones: "" },
  answers: new Map(),
  unsure: new Set(),
  say,
});

const NOT_IN_A_BROWSER = new Set(["host", "none", "key"]);

/** `value` without the keys that hold nothing. */
export const trim = <T extends object>(value: {
  readonly [K in keyof T]: object extends Pick<T, K> ? T[K] | undefined : T[K];
}): T => Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as T;

/** The codes `call` can answer. */
export const codesOf = (app: App, call: string): readonly string[] =>
  app.client.codes.get(functionOf(call)) ?? [];

/** The call `name` for a page, or none, and then it has said why. */
export function useCall(app: App, name: string, at: string, say: Say): ApiCall | undefined {
  const call = app.api.calls.get(name);
  if (call === undefined) {
    say(at, `the API has no call "${name}"`);
    return undefined;
  }
  if (NOT_IN_A_BROWSER.has(call.access?.class ?? "")) {
    say(at, `nobody with a browser may call "${name}"`);
  }
  if (app.calls.has(name)) {
    return call;
  }
  const run = functionOf(name);
  if (!app.client.codes.has(run)) {
    say(at, `the client has no function "${run}" for "${name}"; write it anew`);
  }
  for (const code of codesOf(app, name).filter((one) => !app.codes.has(one))) {
    app.codes.add(code);
    if (!app.words.has(`errors.${code}`)) {
      say(at, `"${name}" can answer "${code}", and there is no sentence for it`);
    } else {
      app.words.need(`errors.${code}`, at, say);
    }
  }
  const { reads, live, body, access } = call;
  app.calls.set(
    name,
    trim<CallPlan>({
      run,
      reads,
      live: live ? true : undefined,
      body: body ? true : undefined,
      access,
    }),
  );
  return call;
}

/** The same for a call that has to read. */
export function useRead(app: App, name: string, at: string, say: Say): ApiCall | undefined {
  const call = useCall(app, name, at, say);
  if (call?.reads === false) {
    say(at, `"${name}" changes something, so nothing can be read with it`);
  }
  return call;
}

/** Every text that stands under `key` in `value`, at any depth. A pointer is
 *  none: `{ "path": "/item/repo" }` gives a value to something called path. */
export function namesUnder(value: unknown, key: string): ReadonlySet<string> {
  const names = new Set<string>();
  JSON.stringify(value, (name, one: unknown) => {
    if (name === key && typeof one === "string" && !one.startsWith("/")) {
      names.add(one);
    }
    return one;
  });
  return names;
}
