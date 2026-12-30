/**
 * app.ts — reads an app, holds it against the checker, and gives all that its
 * build is made of.
 * @module
 */

import type { Address } from "../check/addresses.ts";
import { check, lineOf } from "../check/check.ts";
import type { Home } from "../check/home.ts";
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
  readonly home?: Home;
  /** The stylesheet with the app's seeds. */
  readonly seeds?: string;
}

/** Reads the app and tells `note` what stops nothing. Throws with every fault,
 *  a line each. */
export async function appOf(places: Places, note: (line: string) => void): Promise<App> {
  const files = readApp(places.web, places.api, places.client);
  const { faults, plan, addresses, home } = check(files);
  if (plan === undefined || addresses === undefined) {
    throw new Error(faults.map(lineOf).join("\n"));
  }
  for (const fault of faults) {
    note(lineOf(fault));
  }
  const file = files.app as AppFile;
  return {
    plan,
    addresses,
    ...(home !== undefined && { home }),
    ...(await brandOf(file, places, note)),
  };
}
