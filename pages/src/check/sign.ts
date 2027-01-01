/**
 * sign.ts — what the sign in the header says: the conditions of the app that
 * its server names, each with its sentence and the way to where it is put right.
 * @module
 */

import type { Plan } from "../plan.ts";
import type { Schema } from "./api.ts";
import type { AppFile } from "./format.ts";
import { goOf, isSection } from "./go.ts";
import { type App, nowhere, trim, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";
import { OF_BACKUPS } from "./shared-words.ts";

/** Their names are the same in every app. */
const CALL = "status.get";
export const WAITS = "needs.list";

export function signOf(
  file: NonNullable<AppFile["conditions"]>,
  app: App,
  say: Say,
): Pick<Plan, "status" | "conditions"> {
  const rowOf = (call: string, list: string): Schema | undefined =>
    app.api.itemsOf(app.api.fieldsOf(app.api.calls.get(call)?.answer).get(list));
  const row = rowOf(CALL, "conditions");
  // A page of the app that shows what waits has words of its own for it.
  const waiting = app.own.includes("needs") ? rowOf(WAITS, "items") : undefined;
  const codesOf = (call: string, one: Schema | undefined): readonly string[] | undefined => {
    const code = one && app.api.fieldsOf(one).get("code");
    const codes = code && app.api.typeOf(code).values?.map(String);
    if (one !== undefined && codes === undefined) {
      say(
        "",
        `the API does not say which codes "${call}" can name, so a sentence that is missing is found by nobody`,
        true,
      );
    }
    return codes;
  };
  const [said, waits] = [codesOf(CALL, row), codesOf(WAITS, waiting)];
  const under = (part: string): readonly string[] => app.words.under(part);
  const need = (part: string, codes: readonly string[]): void => {
    for (const code of codes) {
      for (const key of [`${part}.${code}`, ...app.words.reasonsOf(`${part}.${code}`)]) {
        // Any name can stand in it: the API does not say which facts there are.
        app.words.need(key, `/${part}`, say, app.words.namesOf(key));
      }
    }
  };
  /** A condition can wait as well, and has one sentence for both. */
  const isCondition = (code: string): boolean => (said ?? under("conditions")).includes(code);
  if (row !== undefined) {
    need("conditions", said ?? under("conditions"));
  }
  if (waiting !== undefined) {
    need("conditions", (waits ?? under("conditions")).filter(isCondition));
    need("needs", waits?.filter((code) => !isCondition(code)) ?? under("needs"));
  }

  /** What stands in the row of `code`, or that nothing names it. */
  const rowFor = (code: string, at: string, isUrgent: boolean): Schema | undefined => {
    if (row !== undefined && (said ?? under("conditions")).includes(code)) {
      return row;
    }
    const words = [...under("conditions"), ...under("needs")];
    if (waiting !== undefined && (waits ?? words).includes(code)) {
      if (isUrgent) {
        say(`${at}/urgent`, `only a condition of "${CALL}" can be urgent, and "${code}" is none`);
      }
      return waiting;
    }
    const call = row === undefined ? WAITS : CALL;
    say(
      at,
      row === undefined && waiting === undefined
        ? `the API has no "${CALL}" with "conditions", so nothing says it`
        : (row === undefined ? waits : said) === undefined
          ? `no word "conditions.${code}"`
          : `"${call}" has no condition "${code}"`,
    );
    return waiting;
  };
  const call = row && useRead(app, CALL, "", say);
  return {
    ...(call !== undefined && { status: { call: CALL, args: [] } }),
    conditions: withDefaults(waysOf(file, app, say, rowFor), app, said),
  };
}

/** The field under "Security" where each of these is put right, by the section
 *  that has it. */
const UNDER_SECURITY = [
  {
    name: "reach",
    fields: {
      trusted_proxies_refused: "trusted_proxies",
      trusted_proxies_unverifiable: "trusted_proxies",
      proxy_not_named: "trusted_proxies",
      tls_files_expiring: "certificate_path",
      tls_files_failing: "certificate_path",
    },
  },
  {
    name: "address",
    fields: {
      host_list_empty: "address",
      host_list_refused: "aliases",
      host_setting_refused: "aliases",
    },
  },
  {
    name: "factors",
    fields: { second_factor_off: "second_factor", second_factor_off_outside: "second_factor" },
  },
  {
    name: "provider",
    fields: {
      login_service_unreachable: "issuer",
      login_service_silent: "issuer",
      login_service_not_asked: "check_hourly",
    },
  },
  { name: "mail", fields: { mail_failing: "host" } },
] as const;

/** `ways`, and those to ui's own sections for the conditions of the shared
 *  libraries, unless the app says another. */
function withDefaults(
  ways: Plan["conditions"],
  app: App,
  said: readonly string[] | undefined,
): Plan["conditions"] {
  const { calls } = app.api;
  const to = (section: string, item?: string) =>
    ({
      page: "settings",
      with: {
        section: { from: "is", value: section },
        ...(item !== undefined && { item: { from: "is" as const, value: item } }),
      },
    }) as const;
  const all: Plan["conditions"] = {
    ...(calls.has("backups.state") &&
      Object.fromEntries(OF_BACKUPS.map((code) => [code, { go: to("data") }]))),
    ...(calls.has("settings.confirm") && {
      settings_unconfirmed: { go: to("by_itself"), urgent: true },
    }),
    ...Object.fromEntries(
      UNDER_SECURITY.filter(
        ({ name }) => isSection(name, app, "signin") || (name === "reach" && isSection(name, app)),
      )
        .flatMap(({ fields }) => Object.entries(fields))
        .map(([code, item]) => [code, { go: to("security", item) }]),
    ),
  };
  const known = Object.entries(all).filter(([code]) => said?.includes(code) !== false);
  return {
    ...ways,
    ...Object.fromEntries(known.map(([code, way]) => [code, { ...way, ...ways[code] }])),
  };
}

/** The way from each, with values out of what `rowFor` says stands there. */
function waysOf(
  file: NonNullable<AppFile["conditions"]>,
  app: App,
  say: Say,
  rowFor: (code: string, at: string, isUrgent: boolean) => Schema | undefined,
): Plan["conditions"] {
  const scope = nowhere(app, say);
  const ways = new Map<string, Plan["conditions"][string]>();
  for (const [code, { go, urgent }] of Object.entries(file)) {
    const at = `/conditions/${code}`;
    const row = rowFor(code, at, urgent === true);
    ways.set(
      code,
      trim<Plan["conditions"][string]>({
        go: go && goOf(go, { row }, `${at}/go`, scope),
        urgent: urgent === true ? true : undefined,
      }),
    );
  }
  return Object.fromEntries(ways);
}

/** Where what waits is read, the page that shows it, which is `theirs` where the
 *  app has one, and who may mute it. */
export function needsOf(
  path: string,
  theirs: string | undefined,
  app: App,
  say: Say,
): Plan["needs"] {
  // The browser has to know whether the server says that it has changed.
  const list = useRead(app, WAITS, "", say);
  const fields = app.api.fieldsOf(list?.answer);
  const lacks = ["items", "at", "total"].filter((one) => !fields.has(one));
  if (lacks.length > 0) {
    if (theirs === undefined) {
      const all = lacks.map((one) => `"${one}"`).join(", ");
      say("", `the answer of "${WAITS}" has no ${all}, so ui cannot show what waits`);
    }
    return undefined;
  }
  const mute = app.api.calls.get("needs.mute");
  const right = mute?.access?.right;
  return {
    path,
    page: theirs ?? "needs",
    ...(mute !== undefined && { mute: { ...(right !== undefined && { right }) } }),
  };
}
