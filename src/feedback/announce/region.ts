/**
 * region.ts — how a message goes into a live region so a screen reader
 * reads it: `./announce`'s regions and a module's own, such as a panel's.
 * @module
 * @internal
 */

import { isHTML } from "../../core/realm/realm.js";

/** The pause between emptying a region and writing to it, so the same
 *  message twice is read twice. */
const GAP_MS = 100;

const pending = new Map<HTMLElement, { words: string; timer: ReturnType<typeof setTimeout> }>();

/** Two sentences read with a pause between them. */
export function sentences(a: string, b: string): string {
  return /[.!?…:]$/u.test(a) ? `${a} ${b}` : `${a}. ${b}`;
}

/** Empties `region`, then writes `message` into it after the pause; a
 *  second message within the pause replaces the first. */
export function writeRegion(region: HTMLElement, message: string): void {
  region.textContent = "";
  clearTimeout(pending.get(region)?.timer);
  pending.set(region, {
    words: message,
    timer: setTimeout(() => {
      pending.delete(region);
      region.textContent = message;
    }, GAP_MS),
  });
}

/** Drops the message still waiting for `region`, if any, and returns it. */
export function cancelRegion(region: Element): string | undefined {
  if (!isHTML(region)) {
    return undefined;
  }
  const before = pending.get(region);
  clearTimeout(before?.timer);
  pending.delete(region);
  return before?.words;
}
