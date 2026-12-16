/**
 * grant.ts — the tab's "a toast wanted the notification grant" mark, set by
 * the toast and read by `./notifications-next-click`.
 * @module
 * @internal
 */

// sessionStorage keeps the mark through a reload of this tab; a tab opened
// from this one with an opener starts with a copy of it.
const WANTED = "cp-notifications-wanted";

// The page's own answer while the store fails it: wanted, or claimed so a
// key left behind cannot read as wanted.
let held: boolean | undefined;

/** Marks the tab as wanting the grant. */
export function wantGrant(): void {
  held = undefined;
  try {
    globalThis.sessionStorage.setItem(WANTED, "1");
  } catch {
    held = true;
  }
}

/** Whether the tab wants the grant, read at each call. */
export function grantWanted(): boolean {
  if (held === false) {
    claimGrant();
  }
  if (held !== undefined) {
    return held;
  }
  try {
    return globalThis.sessionStorage.getItem(WANTED) !== null;
  } catch {
    return false;
  }
}

/** Clears the mark, once the deferred ask is spent or moot. Until the store
 *  lets it go, the page reads the mark as claimed and tries again. */
export function claimGrant(): void {
  try {
    globalThis.sessionStorage.removeItem(WANTED);
    held = undefined;
  } catch {
    held = false;
  }
}
