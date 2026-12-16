/**
 * notifications.ts — `askNotifications()` asks the browser's permission to
 * show this page's toasts as browser notifications.
 * @module
 */

import { whenGrantWanted } from "../toast/grant.js";

type Answer = "granted" | "denied" | "default" | "unsupported" | "insecure";

interface Asking {
  readonly permission?: unknown;
  readonly requestPermission?: unknown;
}

const SPENT = "cp-notifications-asked";

/** The page's `Notification`, when it can ask. */
function api(): Asking | undefined {
  const value = (globalThis as { readonly Notification?: unknown }).Notification;
  return typeof value === "function" && typeof (value as Asking).requestPermission === "function"
    ? (value as Asking)
    : undefined;
}

function read(permission: unknown): "granted" | "denied" | "default" {
  return permission === "granted" || permission === "default" ? permission : "denied";
}

/** The browser's own refusal to prompt, a throw or a rejection, leaves the
 *  permission as it stands. */
function request(N: Asking): Promise<Answer> {
  try {
    return Promise.resolve(Reflect.apply(N.requestPermission as () => unknown, N, [])).then(
      read,
      () => read(N.permission),
    );
  } catch {
    return Promise.resolve(read(N.permission));
  }
}

// The deferred ask while its prompt is open: each wait the same click finds
// settles with it.
let asked: Promise<Answer> | undefined;

/** An unreadable store reads as not spent, so each later wait may ask again. */
function spent(): boolean {
  if (asked !== undefined) {
    return true;
  }
  try {
    return globalThis.localStorage.getItem(SPENT) !== null;
  } catch {
    return false;
  }
}

function spend(N: Asking): Promise<Answer> {
  try {
    globalThis.localStorage.setItem(SPENT, "1");
  } catch {
    // The ask stays unspent on this device, so a later wait asks once more.
  }
  asked = request(N).finally(() => {
    asked = undefined;
  });
  return asked;
}

/** Whether the person's activation has run out; an engine without
 *  `navigator.userActivation` leaves the prompt to its own check. */
function inactive(): boolean {
  const nav = (globalThis as { readonly navigator?: { readonly userActivation?: unknown } })
    .navigator;
  return (nav?.userActivation as { readonly isActive?: unknown } | undefined)?.isActive === false;
}

/** Asks for the notification permission, never after a denial: `"now"` prompts
 *  before it returns, so call it first in the switch's click handler, and asks
 *  nothing outside a press; `"next-click"` prompts once per device, on the
 *  first trusted, activated click after a browser-surface toast showed nowhere
 *  in this page for want of the grant. */
export function askNotifications(
  options: { when?: "now" | "next-click"; signal?: AbortSignal } = {},
): Promise<Answer> {
  // http://localhost is a secure context, yet only an https: page may ask.
  if (!(globalThis.isSecureContext && globalThis.origin.startsWith("https:"))) {
    return Promise.resolve("insecure");
  }
  const N = api();
  if (N === undefined) {
    return Promise.resolve("unsupported");
  }
  const now = read(N.permission);
  const signal = options.signal;
  if (now !== "default" || signal?.aborted === true) {
    return Promise.resolve(now);
  }
  // Only the call's own options choose the mode, never an inherited one.
  if (!Object.hasOwn(options, "when") || options.when !== "next-click") {
    return inactive() ? Promise.resolve(now) : request(N);
  }
  if (spent()) {
    return Promise.resolve(now);
  }
  return new Promise((resolve) => {
    let cancel = (): void => undefined;
    const stop = (): void => {
      cancel();
      document.removeEventListener("click", onClick, true);
      signal?.removeEventListener("abort", onAbort);
    };
    const onClick = (event: Event): void => {
      if (!event.isTrusted || inactive()) {
        return;
      }
      stop();
      // Another tab or a refusal in the site settings may have come first.
      const held = read(N.permission);
      resolve(asked ?? (held !== "default" || spent() ? held : spend(N)));
    };
    const onAbort = (): void => {
      stop();
      resolve(read(N.permission));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    cancel = whenGrantWanted(() => {
      document.addEventListener("click", onClick, { capture: true, passive: true });
    });
  });
}
