/**
 * kept.ts — what a program keeps in the browser for the person who is signed in.
 * @module
 */

const KEPT = "cp-person:";

/** How the key of all of it begins for `account`, as the server names one. */
export const keptUnder = (account = ""): string => `${KEPT}${account}:`;

/** Deletes what was kept for anybody but `account`: all of it where nobody is
 *  signed in. */
export function keepOnlyFor(account: string | undefined): void {
  try {
    for (const key of Object.keys(localStorage)) {
      const isTheirs = account !== undefined && key.startsWith(keptUnder(account));
      if (key.startsWith(KEPT) && !isTheirs) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // The browser keeps nothing for this address, so there is nothing to delete.
  }
}
