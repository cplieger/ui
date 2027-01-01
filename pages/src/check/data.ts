/**
 * data.ts — what the settings have under "Data": the backups of the app, over
 * the calls of storewire's `backupapi`, a file of settings that is brought in, and
 * who has changed which settings.
 * @module
 */

import type { DataPlan } from "../plan.ts";
import { isSection } from "./go.ts";
import { type App, trim, useCall, useRead } from "./scope.ts";
import { sectionOf } from "./settings.ts";
import type { Say } from "./shape.ts";

/** The fields of the section of every app, in the order a person asks for them. */
const KEPT = ["hour", "nightly", "by_hand", "by_key"];

/** What the page of the backups calls once something can come back. */
const RESTORES = ["replaced", "folders", "back", "withdraw", "move", "runs.delete"];

/** The calls that bring in a file of settings, and say before what it changes. */
const BROUGHT = ["settings.import", "settings.import.check"];

/** `pathOf` gives the path of a call. */
export function dataOf(
  app: App,
  pathOf: (call: string) => string | undefined,
  say: Say,
): DataPlan | undefined {
  const path = pathOf("backups.state")?.replace(/\/state$/u, "");
  const hasChanges = app.api.calls.has("settings.changes");
  const isBrought = BROUGHT.every((call) => app.api.calls.has(call));
  if (path === undefined && !hasChanges && !isBrought) {
    return undefined;
  }
  if (isBrought) {
    for (const call of BROUGHT) {
      useCall(app, call, "/settings", say);
    }
  }
  if (hasChanges) {
    useRead(app, "settings.changes", "/settings", say);
  }
  const { calls } = app.api;
  /** What is done with `name`, where the API has it and all it needs. */
  const can = (name: string, needs: readonly string[]): { readonly right?: string } | undefined => {
    const call = calls.get(`backups.${name}`);
    if (call === undefined) {
      return undefined;
    }
    for (const other of needs.filter((one) => !calls.has(`backups.${one}`))) {
      say("/settings/backups", `"backups.${name}" cannot be used without "backups.${other}"`);
    }
    const right = call.access?.right;
    return right === undefined ? {} : { right };
  };
  if (path !== undefined) {
    // The names of what a backup counts and lacks are the app's own, and the
    // API does not say them.
    for (const name of app.words.under("backups", true)) {
      app.words.need(`backups.${name}`, "/settings/backups", say);
    }
  }
  return trim<DataPlan>({
    backups:
      path === undefined
        ? undefined
        : {
            path,
            can: trim<NonNullable<DataPlan["backups"]>["can"]>({
              see: can("state", ["runs"]),
              make: can("make", ["attempts.get"]),
              restore: can("restore", RESTORES),
              settings: can("settings", ["attempts.get"]),
            }),
            ...(isSection("backups", app) && {
              kept: sectionOf("backups", { fields: KEPT }, app, say),
            }),
          },
    file: isBrought ? true : undefined,
    changes: hasChanges ? true : undefined,
  });
}
