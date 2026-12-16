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
    // A device that cannot keep the mark may be asked again: the browser
    // still never prompts after a refusal.
  }
}

interface Waiter {
  finish(answer: Answer): void;
  // The request this wait joined, so an abort can leave it.
  joined?: Promise<Answer>;
}

// The waits for a click: the document listener is there exactly while one is.
const waiters = new Set<Waiter>();
// The waits that joined each open request, settled by one reaction to it.
const joins = new Map<Promise<Answer>, Set<Waiter>>();

function wait(w: Waiter): void {
  waiters.add(w);
  if (waiters.size === 1) {
    document.addEventListener("click", onClick, { capture: true, passive: true });
  }
}

function leave(w: Waiter): void {
  if (waiters.delete(w) && waiters.size === 0) {
    document.removeEventListener("click", onClick, true);
  }
  if (w.joined !== undefined) {
    joins.get(w.joined)?.delete(w);
  }
}

/** Settles `w` with `answer`, at once or when the request answers. A
 *  request that decides the permission clears the tab's mark. */
function settle(w: Waiter, answer: Answer | Promise<Answer>): void {
  leave(w);
  if (typeof answer === "string") {
    w.finish(answer);
    return;
  }
  let set = joins.get(answer);
  if (set === undefined) {
    const joined = new Set<Waiter>();
    set = joined;
    joins.set(answer, joined);
    void answer.then((a) => {
      joins.delete(answer);
      if (a !== "default") {
        claimGrant();
      }
      for (const j of joined) {
        j.finish(a);
      }
    });
  }
  w.joined = answer;
  set.add(w);
}

function settleAll(answer: Answer | Promise<Answer>): void {
  for (const w of [...waiters]) {
    settle(w, answer);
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
  if (held !== "default") {
    claimGrant();
    settleAll(held);
    return;
  }
  const open = pending();
  if (spent()) {
    if (open === undefined) {
      claimGrant();
    }
    settleAll(open ?? held);
    return;
  }
  if (!grantWanted()) {
    return;
  }
  settleAll(
    request(N, event, () => {
      spend();
      claimGrant();
    }),
  );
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
  // A signal of its own, so another listener on the app's signal that stops
  // propagation cannot keep this wait from ending.
  const given = options.signal;
  const ends = given === undefined ? undefined : AbortSignal.any([given]);
  const now = read(N.permission);
  if (ends?.aborted === true) {
    return Promise.resolve(now);
  }
  const open = pending();
  if (now !== "default" || (open === undefined && spent())) {
    claimGrant();
    return Promise.resolve(now);
  }
  return new Promise((resolve) => {
    let done = false;
    const waiter: Waiter = {
      finish: (answer) => {
        if (!done) {
          done = true;
          ends?.removeEventListener("abort", onAbort);
          resolve(answer);
        }
      },
    };
    const onAbort = (): void => {
      leave(waiter);
      waiter.finish(read(N.permission));
    };
    ends?.addEventListener("abort", onAbort, { once: true });
    if (open === undefined) {
      wait(waiter);
    } else {
      settle(waiter, open);
    }
  });
}
