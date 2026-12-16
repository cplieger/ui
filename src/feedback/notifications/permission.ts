/**
 * permission.ts — the notification permission read and the one request
 * `./notifications` and `./notifications-next-click` share.
 * @module
 * @internal
 */

export type Answer = "granted" | "denied" | "default" | "unsupported" | "insecure";

export interface Asking {
  readonly permission?: unknown;
  readonly requestPermission?: unknown;
}

/** The page's `Notification` when it can ask, else the answer that says why
 *  not. */
export function asking(): Asking | "unsupported" | "insecure" {
  // http://localhost is a secure context, yet only an https: page may ask.
  if (!(globalThis.isSecureContext && globalThis.origin.startsWith("https:"))) {
    return "insecure";
  }
  const value = (globalThis as { readonly Notification?: unknown }).Notification;
  return typeof value === "function" && typeof (value as Asking).requestPermission === "function"
    ? (value as Asking)
    : "unsupported";
}

/** The permission as it stands; an answer the browser does not document
 *  reads as a refusal. */
export function read(permission: unknown): "granted" | "denied" | "default" {
  return permission === "granted" || permission === "default" ? permission : "denied";
}

/** Whether the person's activation lasts; an engine without
 *  `navigator.userActivation` reads as none. */
export function active(): boolean {
  const nav = (globalThis as { readonly navigator?: { readonly userActivation?: unknown } })
    .navigator;
  return (nav?.userActivation as { readonly isActive?: unknown } | undefined)?.isActive === true;
}

let open: Promise<Answer> | undefined;
// Each click's attempt, so another listener of that click joins it even after
// a synchronous throw settled it; weak, so a click is not kept past its use.
const attempts = new WeakMap<Event, Promise<Answer>>();

/** The request still open, which a call that would ask joins. */
export function pending(): Promise<Answer> | undefined {
  return open;
}

/** Calls `requestPermission()` before it returns, at most once per click,
 *  or joins the request already open or the click's own attempt. `starting`
 *  runs only when this call makes the request. A throw or a rejection
 *  answers the permission as it stands. */
export function request(N: Asking, press: Event, starting?: () => void): Promise<Answer> {
  const joined = open ?? attempts.get(press);
  if (joined !== undefined) {
    return joined;
  }
  starting?.();
  let asked: Promise<Answer>;
  try {
    asked = Promise.resolve(Reflect.apply(N.requestPermission as () => unknown, N, [])).then(
      read,
      () => read(N.permission),
    );
  } catch {
    asked = Promise.resolve(read(N.permission));
  }
  open = asked;
  attempts.set(press, asked);
  void asked.finally(() => {
    if (open === asked) {
      open = undefined;
    }
  });
  return asked;
}
