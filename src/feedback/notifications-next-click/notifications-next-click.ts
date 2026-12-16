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
    // The mark is the device's only memory of the ask, so a later click may ask
    // again while the permission is undecided and a toast wants the grant.
  }
}

interface Wait {
  readonly end: (answer: Answer) => void;
  // The request it joined; a click that finds the permission decided ends it first.
  on?: Promise<Answer>;
}

// Every live wait, queued or joined, until it finishes: the document listener
// is there exactly while one is, so a click can end any of them.
const waits = new Set<Wait>();

function finish(w: Wait, answer: Answer): void {
  if (!waits.delete(w)) {
    return;
  }
  if (waits.size === 0) {
    document.removeEventListener("click", onClick, true);
  }
  w.end(answer);
}

function finishAll(answer: Answer): void {
  for (const w of [...waits]) {
    finish(w, answer);
  }
}

// One reaction per joined request, and its answer once given, so a wait that
// joins it later (the click's settled attempt) gets that answer at once.
const requests = new WeakMap<Promise<Answer>, { answer?: Answer }>();

function join(w: Wait, asked: Promise<Answer>): void {
  w.on = asked;
  const known = requests.get(asked);
  if (known !== undefined) {
    if (known.answer !== undefined) {
      finish(w, known.answer);
    }
    return;
  }
  const record: { answer?: Answer } = {};
  requests.set(asked, record);
  void asked.then((answer) => {
    record.answer = answer;
    // A decided permission makes the mark moot, even with every wait gone.
    if (answer !== "default") {
      claimGrant();
    }
    for (const x of [...waits]) {
      if (x.on === asked) {
        finish(x, answer);
      }
    }
  });
}

function joinAll(asked: Promise<Answer>): void {
  for (const w of [...waits]) {
    join(w, asked);
  }
}

function onClick(event: Event): void {
  if (!event.isTrusted || !active()) {
    return;
  }
  const N = asking();
  if (typeof N === "string") {
    finishAll(N);
    return;
  }
  const now = read(N.permission);
  if (now !== "default") {
    claimGrant();
    finishAll(now);
    return;
  }
  const open = pending();
  if (spent()) {
    claimGrant();
    if (open === undefined) {
      finishAll(now);
    } else {
      joinAll(open);
    }
  } else if (grantWanted()) {
    joinAll(
      request(N, event, () => {
        spend();
        claimGrant();
      }),
    );
  }
}

/** Asks for the notification permission once per device, on the first
 *  trusted, activated click the document receives after a browser-surface
 *  toast showed nowhere in this tab for want of the grant, and never after a
 *  refusal. A wait that joined an open prompt gets its answer, unless a click
 *  while it waits finds the permission decided elsewhere and answers it so.
 *  The signal's abort ends this wait with the permission as it stands. */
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
  const used = spent();
  if (now !== "default" || used) {
    claimGrant();
  }
  if (now !== "default" || (used && open === undefined)) {
    return Promise.resolve(now);
  }
  return new Promise((resolve) => {
    const w: Wait = {
      end: (answer) => {
        ends?.removeEventListener("abort", onAbort);
        resolve(answer);
      },
    };
    const onAbort = (): void => {
      finish(w, read(N.permission));
    };
    ends?.addEventListener("abort", onAbort, { once: true });
    if (waits.size === 0) {
      document.addEventListener("click", onClick, { capture: true, passive: true });
    }
    waits.add(w);
    if (open !== undefined) {
      join(w, open);
    }
  });
}
