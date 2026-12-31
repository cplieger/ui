/**
 * kept.ts — what a program keeps in the browser for the person who is signed in.
 * @module
 */

/** How the key of all of it begins. */
export const KEPT = "cp-person:";
/** Whose it is, as the server names the account. */
const WHOSE = "cp-person";

/** Deletes what was kept for anybody but `account`: all of it where nobody is
 *  signed in. */
export function keepOnlyFor(account: string | undefined): void {
  try {
    if (account !== undefined && localStorage.getItem(WHOSE) === account) {
      return;
    }
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(KEPT)) {
        localStorage.removeItem(key);
      }
    }
    if (account === undefined) {
      localStorage.removeItem(WHOSE);
    } else {
      localStorage.setItem(WHOSE, account);
    }
  } catch {
    // The browser keeps nothing for this address, so there is nothing to delete.
  }
}
