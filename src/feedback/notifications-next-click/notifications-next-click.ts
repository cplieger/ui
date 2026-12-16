/**
 * notifications-next-click.ts — `askOnNextClick()`, the deferred permission
 * ask of the two apps exempt from asking only on a press.
 * @module
 */

import {
  type Answer,
  active,
  asking,
  read,
  request,
  requesting,
} from "../notifications/permission.js";
import { claimGrant, grantWanted } from "../toast/grant.js";

const SPENT = "cp-notifications-asked";

/** An unreadable store reads as not spent, so a later click may ask again. */
function spent(): boolean {
  try {
    return globalThis.localStorage.getItem(SPENT) !== null;
  } catch {
    return false;
  }
}

function spend(): void {
  try {
    globalThis.localStorage.setItem(SPENT, "1");
  } catch {
    // The device stays unspent, as spent() reads it.
  }
}

const waiters = new Set<(answer: Answer | Promise<Answer>) => void>();

function settleAll(answer: Answer | Promise<Answer>): void {
  const now = [...waiters];
  waiters.clear();
  document.removeEventListener("click", onClick, true);
  for (const settle of now) {
    settle(answer);
  }
}

// One listener for every waiter, so one click makes at most one request
// whatever runs between two listeners.
function onClick(event: Event): void {
  if (!event.isTrusted || !active() || !grantWanted()) {
    return;
  }
  const N = asking();
  if (typeof N === "string") {
    settleAll(N);
    return;
  }
  const held = read(N.permission);
  if (held !== "default" || (spent() && !requesting())) {
    claimGrant();
    settleAll(held);
    return;
  }
  if (!requesting()) {
    spend();
  }
  claimGrant();
  settleAll(request(N));
}

/** Asks for the notification permission once per device, on the first
 *  trusted, activated click after a browser-surface toast showed nowhere in
 *  this tab for want of the grant, and never after a refusal. The signal's
 *  abort ends this wait with the permission as it stands. */
export function askOnNextClick(options: { signal?: AbortSignal } = {}): Promise<Answer> {
  const N = asking();
  if (typeof N === "string") {
    return Promise.resolve(N);
  }
  const now = read(N.permission);
  const signal = options.signal;
  if (signal?.aborted === true) {
    return Promise.resolve(now);
  }
  if (now !== "default" || (spent() && !requesting())) {
    claimGrant();
    return Promise.resolve(now);
  }
  if (requesting()) {
    return request(N);
  }
  return new Promise((resolve) => {
    const settle = (answer: Answer | Promise<Answer>): void => {
      waiters.delete(settle);
      signal?.removeEventListener("abort", onAbort);
      if (waiters.size === 0) {
        document.removeEventListener("click", onClick, true);
      }
      resolve(answer);
    };
    const onAbort = (): void => {
      settle(read(N.permission));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    waiters.add(settle);
    document.addEventListener("click", onClick, { capture: true, passive: true });
  });
}
