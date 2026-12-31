/**
 * sign.ts — what the sign in the header says: the conditions of the app that
 * its server names, each with its sentence and the way to where it is put right.
 * @module
 */

import type { Plan } from "../plan.ts";
import type { Schema } from "./api.ts";
import type { AppFile } from "./format.ts";
import { goOf } from "./go.ts";
import { type App, type Scope, trim, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";

/** Their names are the same in every app. */
const CALL = "status.get";
const WAITS = "needs.list";

export function signOf(
  file: NonNullable<AppFile["conditions"]>,
  app: App,
  say: Say,
): Pick<Plan, "status" | "conditions"> {
  const answer = app.api.calls.get(CALL)?.answer;
  const list = app.api.fieldsOf(answer).get("conditions");
  const row = app.api.itemsOf(list);
  // An entry of what waits can be a condition, or something else.
  const waiting = app.own.includes("needs")
    ? app.api.itemsOf(app.api.fieldsOf(app.api.calls.get(WAITS)?.answer).get("items"))
    : undefined;
  for (const part of waiting === undefined ? [] : ["conditions", "needs"]) {
    needAll(app, part, app.words.under(part), say);
  }
  if (row === undefined) {
    return {
      conditions: waysOf(file, app, say, (code, at) => {
        if (waiting === undefined || !hasWord(app, code)) {
          say(at, `the API has no "${CALL}" with "conditions", so nothing says it`);
        }
        return waiting;
      }),
    };
  }
  const call = useRead(app, CALL, "", say);
  const { values } = app.api.typeOf(app.api.fieldsOf(row).get("code") ?? {});
  const codes = values?.map(String);
  if (codes === undefined) {
    say(
      "",
      `the API does not say which codes the conditions of "${CALL}" have, so a sentence that is missing is found by nobody`,
      true,
    );
  }
  const known = codes ?? app.words.under("conditions");
  needAll(app, "conditions", known, say);
  const conditions = waysOf(file, app, say, (code, at) => {
    if (known.includes(code)) {
      return row;
    }
    if (waiting === undefined || !hasWord(app, code)) {
      say(
        at,
        codes === undefined
          ? `no word "conditions.${code}"`
          : `"${CALL}" has no condition "${code}"`,
      );
    }
    return waiting;
  });
  return {
    ...(call !== undefined && { status: { call: CALL, args: [] } }),
    conditions,
  };
}

const hasWord = (app: App, code: string): boolean =>
  ["conditions", "needs"].some((part) => app.words.under(part).includes(code));

/** Any name can stand in them: the API does not say which facts there are. */
function needAll(app: App, part: string, codes: readonly string[], say: Say): void {
  for (const code of codes) {
    const key = `${part}.${code}`;
    app.words.need(key, `/${part}`, say, app.words.namesOf(key));
  }
}

/** The way from each, with values out of what `rowOf` says stands there. */
function waysOf(
  file: NonNullable<AppFile["conditions"]>,
  app: App,
  say: Say,
  rowOf: (code: string, at: string) => Schema | undefined,
): Plan["conditions"] {
  const nowhere: Scope = {
    app,
    page: { page: "", at: "/", title: "", pieces: {}, zones: "" },
    answers: new Map(),
    unsure: new Set(),
    say,
  };
  const ways = new Map<string, Plan["conditions"][string]>();
  for (const [code, { go, urgent }] of Object.entries(file)) {
    const at = `/conditions/${code}`;
    const row = rowOf(code, at);
    ways.set(
      code,
      trim<Plan["conditions"][string]>({
        go: go && goOf(go, { row }, `${at}/go`, nowhere),
        urgent: urgent === true ? true : undefined,
      }),
    );
  }
  return Object.fromEntries(ways);
}

/** Where what waits is read, and who may mute it. */
export function needsOf(path: string, app: App): NonNullable<Plan["needs"]> {
  const mute = app.api.calls.get("needs.mute");
  const right = mute?.access?.right;
  return { path, ...(mute !== undefined && { mute: { ...(right !== undefined && { right }) } }) };
}
