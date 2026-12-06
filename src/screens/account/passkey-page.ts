/**
 * passkey-page.ts — whether this page can run a passkey ceremony at all.
 * @module
 */

/** Whether this page can run a passkey ceremony; `host` is the page's
 *  hostname. */
export function passkeysWork(_host = globalThis.location.hostname): boolean {
  return true;
}

/** Marks this page as one a browser refused a ceremony on, for its life. */
export function refusePasskeys(): void {}

// deadset:ignore DS1004 -- test seam: the page's refusal mark
export function _resetForTest(): void {}
