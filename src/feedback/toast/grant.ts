/**
 * grant.ts — the tab's "a toast wanted the notification grant" mark, set by
 * the toast and read by `./notifications-next-click`.
 * @module
 * @internal
 */

// sessionStorage keeps the mark through a reload of this tab and never shows
// it to another tab, where the toast did not show.
const WANTED = "cp-notifications-wanted";

// Stands in for the page's life when the store throws.
let held = false;

/** Marks the tab as wanting the grant. */
export function wantGrant(): void {
  try {
    globalThis.sessionStorage.setItem(WANTED, "1");
  } catch {
    held = true;
  }
}

/** Whether the tab wants the grant, read at each call. */
export function grantWanted(): boolean {
  try {
    return held || globalThis.sessionStorage.getItem(WANTED) !== null;
  } catch {
    return held;
  }
}

/** Clears the mark, once the deferred ask is spent or moot. */
export function claimGrant(): void {
  held = false;
  try {
    globalThis.sessionStorage.removeItem(WANTED);
  } catch {
    // Nothing was stored.
  }
}
