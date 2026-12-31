/**
 * sign.ts — what the sign in the header says: the conditions of the app that
 * its server names, each with its sentence and the way to where it is put right.
 * @module
 */

import type { Plan } from "../plan.ts";
import type { AppFile } from "./format.ts";
import { goOf } from "./go.ts";
import { type App, type Scope, trim, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";

/** Its name is the same in every app. */
const CALL = "status.get";

export function signOf(
  file: NonNullable<AppFile["conditions"]>,
  app: App,
  say: Say,
): Pick<Plan, "status" | "conditions"> {
  const answer = app.api.calls.get(CALL)?.answer;
  const list = app.api.fieldsOf(answer).get("conditions");
  const row = app.api.itemsOf(list);
  if (row === undefined) {
    for (const code of Object.keys(file)) {
      say(`/conditions/${code}`, `the API has no "${CALL}" with "conditions", so nothing says it`);
    }
    return { conditions: {} };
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
  for (const code of known) {
    app.words.need(
      `conditions.${code}`,
      "/conditions",
      say,
      app.words.namesOf(`conditions.${code}`),
    );
  }
  const nowhere: Scope = {
    app,
    page: { page: "", at: "/", title: "", pieces: {}, zones: "" },
    answers: new Map(),
    unsure: new Set(),
    say,
  };
  const conditions = new Map<string, Plan["conditions"][string]>();
  for (const [code, { go, urgent }] of Object.entries(file)) {
    const at = `/conditions/${code}`;
    if (!known.includes(code)) {
      say(
        at,
        codes === undefined
          ? `no word "conditions.${code}"`
          : `"${CALL}" has no condition "${code}"`,
      );
    }
    conditions.set(
      code,
      trim<Plan["conditions"][string]>({
        go: go && goOf(go, { row }, `${at}/go`, nowhere),
        urgent: urgent === true ? true : undefined,
      }),
    );
  }
  return {
    ...(call !== undefined && { status: { call: CALL, args: [] } }),
    conditions: Object.fromEntries(conditions),
  };
}
