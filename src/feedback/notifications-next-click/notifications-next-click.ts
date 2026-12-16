/**
 * notifications-next-click.ts — `askOnNextClick()`, the deferred permission
 * ask of the two apps exempt from asking only on a press.
 * @module
 */

import {
  type Answer,
  active,
  asking,
  pending,
  read,
  request,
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
    // spent() reads the device as unspent.
  }
}

/** Clears the mark once a request this wait joined decides the permission. */
function follow(answer: Promise<Answer>): Promise<Answer> {
  void answer.then((a) => {
    if (a !== "default") {
      claimGrant();
    }
  });
  return answer;
}

interface Waiter {
  settle(answer: Answer | Promise<Answer>): void;
}

// The waits for a click: the document listener is there exactly while one is.
const waiters = new Set<Waiter>();

function join(w: Waiter): void {
  waiters.add(w);
  if (waiters.size === 1) {
    document.addEventListener("click", onClick, { capture: true, passive: true });
  }
}

function leave(w: Waiter): void {
  if (waiters.delete(w) && waiters.size === 0) {
    document.removeEventListener("click", onClick, true);
  }
}

function settleAll(answer: Answer | Promise<Answer>): void {
  for (const w of [...waiters]) {
    w.settle(answer);
  }
}

function onClick(event: Event): void {
  if (!event.isTrusted || !active()) {
    return;
  }
  const N = asking();
  if (typeof N === "string") {
    settleAll(N);
    return;
  }
  const held = read(N.permission);
  const open = pending();
  if (held !== "default" || (open === undefined && spent())) {
    claimGrant();
    settleAll(held);
    return;
  }
  if (!grantWanted()) {
    return;
  }
  if (open !== undefined) {
    settleAll(follow(open));
    return;
  }
  spend();
  claimGrant();
  settleAll(request(N, event));
}

/** Asks for the notification permission once per device, on the first
 *  trusted, activated click after a browser-surface toast showed nowhere in
 *  this tab for want of the grant, and never after a refusal. A permission
 *  the browser settles meanwhile is answered at the next such click. The
 *  signal's abort ends this wait with the permission as it stands. */
export function askOnNextClick(options: { signal?: AbortSignal } = {}): Promise<Answer> {
  const N = asking();
  if (typeof N === "string") {
    return Promise.resolve(N);
  }
  const now = read(N.permission);
  if (options.signal?.aborted === true) {
    return Promise.resolve(now);
  }
  const open = pending();
  if (now !== "default" || (open === undefined && spent())) {
    claimGrant();
    return Promise.resolve(now);
  }
  return new Promise((resolve) => {
    // A signal of its own, so another listener on the app's signal that
    // stops propagation cannot keep this wait from ending.
    const ends = options.signal === undefined ? undefined : AbortSignal.any([options.signal]);
    let done = false;
    const finish = (answer: Answer): void => {
      if (!done) {
        done = true;
        ends?.removeEventListener("abort", onAbort);
        resolve(answer);
      }
    };
    const waiter: Waiter = {
      settle: (answer) => {
        leave(waiter);
        void Promise.resolve(answer).then(finish);
      },
    };
    const onAbort = (): void => {
      leave(waiter);
      finish(read(N.permission));
    };
    ends?.addEventListener("abort", onAbort, { once: true });
    if (open === undefined) {
      join(waiter);
    } else {
      waiter.settle(follow(open));
    }
  });
}
