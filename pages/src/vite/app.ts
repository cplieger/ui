/**
 * app.ts — reads an app, holds it against the checker, and gives all that its
 * build is made of.
 * @module
 */

import type { Address } from "../check/addresses.ts";
import { check, lineOf } from "../check/check.ts";
import { readApp } from "../check/read-app.ts";
import type { Plan } from "../plan.ts";
import { brandOf, type Brand } from "./brand.ts";

/** Where an app's files are, all absolute and with `/`. */
export interface Places {
  readonly root: string;
  readonly web: string;
  readonly api: string;
  readonly client: string;
}

/** What `app.json` says for the build alone. */
export interface AppFile {
  readonly name: string;
  readonly logo?: string;
  readonly colours?: string;
}

export interface App {
  readonly plan: Plan;
  readonly brand: Brand;
  readonly addresses: readonly Address[];
  /** The stylesheet with the app's seeds. */
  readonly seeds?: string;
}

/** Reads the app and tells `note` what stops nothing. Throws with every fault,
 *  a line each. */
export async function appOf(places: Places, note: (line: string) => void): Promise<App> {
  const files = readApp(places.web, places.api, places.client);
  const { faults, plan, addresses } = check(files);
  if (plan === undefined || addresses === undefined) {
    throw new Error(faults.map(lineOf).join("\n"));
  }
  // Those that ui brings ready made come in a later step.
  const missing = plan.menu.find(({ page }) => !plan.pages.some((one) => one.page === page));
  if (missing !== undefined) {
    throw new Error(`app.json /menu: "${missing.page}" is a page of ui and cannot be drawn yet`);
  }
  for (const fault of faults) {
    note(lineOf(fault));
  }
  const file = files.app as AppFile;
  return {
    plan,
    addresses,
    ...(await brandOf(file, places, note)),
  };
}
