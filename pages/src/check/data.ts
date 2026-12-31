/**
 * data.ts — what the settings have under "Data": the backups of the app, over
 * the calls of storewire's `backupapi`, and who has changed which settings.
 * @module
 */

import type { DataPlan } from "../plan.ts";
import { isSection } from "./go.ts";
import { type App, trim, useRead } from "./scope.ts";
import { sectionOf } from "./settings.ts";
import type { Say } from "./shape.ts";

/** The fields of the section of every app, in the order a person asks for them. */
const KEPT = ["hour", "nightly", "by_hand", "by_key"];

/** `pathOf` gives the path of a call. */
export function dataOf(
  app: App,
  pathOf: (call: string) => string | undefined,
  say: Say,
): DataPlan | undefined {
  const path = pathOf("backups.state")?.replace(/\/state$/u, "");
  const hasChanges = app.api.calls.has("settings.changes");
  if (path === undefined && !hasChanges) {
    return undefined;
  }
  if (hasChanges) {
    useRead(app, "settings.changes", "/settings", say);
  }
  const rights = Object.fromEntries(
    (["state", "make", "restore", "settings"] as const).flatMap((name) => {
      const call = app.api.calls.get(`backups.${name}`);
      return call === undefined ? [] : [[name, call.access?.right] as const];
    }),
  );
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
            rights,
            ...(isSection("backups", app) && {
              kept: sectionOf("backups", { fields: KEPT }, app, say),
            }),
          },
    changes: hasChanges ? true : undefined,
  });
}
