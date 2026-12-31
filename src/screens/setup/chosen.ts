/**
 * chosen.ts — the backup whose settings are to come back once there is an
 * account. The tab keeps it, also over a reload.
 * @module
 * @internal
 */

import { kept } from "../backups/kept.js";

/** A backup whose settings come back once there is an account. */
export interface Chosen {
  readonly run: string;
  readonly agreed: readonly string[];
  /** Such as "27 December, 02:00". */
  readonly title: string;
  /** The name of the attempt that has begun. */
  readonly attempt?: string;
}

const store = /* @__PURE__ */ kept(() => sessionStorage, "cp-setup-settings");

export const chosen = {
  get: (): Chosen | undefined => {
    try {
      const one = JSON.parse(store.get() ?? "null") as Chosen | null;
      return typeof one?.run === "string" ? one : undefined;
    } catch {
      return undefined;
    }
  },
  set: (one: Chosen | undefined): void => {
    store.set(one && JSON.stringify(one));
  },
};

/** Whether this tab was bringing back the settings of a backup when it was
 *  loaded again. `firstStart` without `account` goes on with it. */
export const isBringing = (): boolean => chosen.get() !== undefined;

/** Forgets it, such as when somebody has signed in who may be another person. */
export const forgetBringing = (): void => {
  chosen.set(undefined);
};
