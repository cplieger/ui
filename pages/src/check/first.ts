/**
 * first.ts — the first start of an app: which sections of its settings are
 * asked for after the first account, and why the app needs them.
 * @module
 */

import type { FirstPlan, SectionPlan } from "../plan.ts";
import type { AppFile } from "./format.ts";
import { type App, trim, useRead } from "./scope.ts";
import type { Say } from "./shape.ts";

const AT = "/first_start";

/** `pathOf` gives the path of a call. */
export function firstOf(
  file: AppFile["first_start"],
  sections: readonly SectionPlan[],
  app: App,
  pathOf: (call: string) => string | undefined,
  say: Say,
): FirstPlan | undefined {
  const path = pathOf("backups.setup.state")?.replace(/\/state$/u, "");
  if (file === undefined) {
    if (path !== undefined) {
      say(AT, "a new app can begin with a backup, so say here which sections it asks for");
    }
    return undefined;
  }
  const { steps, command, mount } = file;
  // It says what the app cannot do without.
  const { answer } = useRead(app, "settings.sections", AT, say) ?? {};
  if (answer !== undefined && !app.api.fieldsOf(answer).has("missing")) {
    say(AT, '"settings.sections" does not say what is "missing", so nobody would be asked for it');
  }
  for (const step of new Set(steps.filter((one, i) => steps.indexOf(one) !== i))) {
    say(AT, `the section "${step}" stands there twice`);
  }
  const names = sections.map(({ name }) => name);
  for (const step of steps.filter((one) => !names.includes(one))) {
    say(AT, `the app has no section "${step}" in its settings, only ${names.join(", ")}`);
  }
  const why = steps.flatMap((step) => {
    const key = `first_start.why.${step}`;
    return app.words.has(key) ? [[step, app.words.need(key, AT, say)] as const] : [];
  });
  if (command !== undefined && pathOf("auth.state") === undefined) {
    say(`${AT}/command`, "the app has no accounts, so nobody is asked for a code");
  }
  if (mount !== undefined && path === undefined) {
    say(`${AT}/mount`, "the API brings no backup back at the first start, so none is mounted");
  }
  return trim<FirstPlan>({
    steps,
    why: Object.fromEntries(why),
    end: app.words.need("first_start.end", AT, say),
    command,
    backups:
      path === undefined
        ? undefined
        : {
            path,
            ...(app.api.calls.has("backups.settings") && { alone: true as const }),
            ...(mount !== undefined && { mount }),
          },
  });
}
