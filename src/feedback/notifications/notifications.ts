/**
 * notifications.ts — `askNotifications(press)` asks the browser's permission
 * to show this page's toasts as browser notifications, from the person's press.
 * @module
 */

import { type Answer, active, asking, read, request } from "./permission.js";

/** Whether `press` is the person's click, still being dispatched, with their
 *  activation live: a stored event has `eventPhase` NONE, a dispatched one is
 *  untrusted, and an earlier listener may have spent the activation. */
function pressed(press: Event): boolean {
  return press.isTrusted && press.type === "click" && press.eventPhase !== Event.NONE && active();
}

/** Asks for the notification permission from `press`, the click that turns
 *  this device's browser notifications on, and never after a refusal. It
 *  prompts before it returns, so call it first in that click's handler; any
 *  other event, or a call after the click, answers the permission as it
 *  stands. */
export function askNotifications(
  press: Event,
  options: { signal?: AbortSignal } = {},
): Promise<Answer> {
  const N = asking();
  if (typeof N === "string") {
    return Promise.resolve(N);
  }
  const now = read(N.permission);
  if (now !== "default" || options.signal?.aborted === true || !pressed(press)) {
    return Promise.resolve(now);
  }
  return request(N, press);
}
