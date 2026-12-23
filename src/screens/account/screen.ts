/**
 * screen.ts — what every account screen shares: the options a host passes,
 * the parts it mounts, the notice slot, the hold a rate limit puts on a
 * form, and the confirm cycle that shows its done state only on success.
 * @module
 */

import type { Confirm } from "../../buttons/confirm/confirm.js";
import { gate } from "../../content/link/link.js";
import { whenAborted } from "../../core/lifetime/lifetime.js";
import { announce } from "../../feedback/announce/announce.js";
import { ask } from "../../overlays/ask/ask.js";
import { glyph, type Tone } from "../../foundations/icons/glyph.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { clock, codeOf } from "./answer.js";
import type { Refusal, Result, StateResponse } from "./client.js";
import { notice } from "../../feedback/notice/notice.js";
import { redrawKeepingFocus, type Heading } from "./focus.js";
import type { Runner } from "./run.js";
import type { AccountWords } from "./words.js";

/** A route group the host mounts. A part left out is absent from every
 *  screen, never a disabled control. */
export type AccountPart =
  | "password"
  | "passkeys"
  | "single-sign-on"
  | "pending-link"
  | "second-factor"
  | "temporary-password"
  | "profile"
  | "sessions"
  | "session-rename"
  | "keys"
  | "key-rotate"
  | "security-log"
  | "invites"
  | "admin-keys";

export interface ScreenOptions {
  /** Any word on the screen, the words for each answer's code included. */
  readonly words?: Partial<AccountWords>;
  /** Every write goes through it, under a name in `accountActions`.
   *  Default: the call runs as it is. */
  readonly run?: Runner;
  /** The routes the host mounts. Default: every part. */
  readonly parts?: readonly AccountPart[];
  /** Ends the screen: its listeners and timers, and every read it has not
   *  sent yet. A request already sent runs on; its answer is dropped. */
  readonly signal?: AbortSignal;
  /** Opens an address. Default `location.assign`. */
  readonly navigate?: (url: string) => void;
  /** The query the screen reads. Default `location.search`. */
  readonly search?: string;
}

export function partsOf(parts: readonly AccountPart[] | undefined): (p: AccountPart) => boolean {
  return parts === undefined ? () => true : (p) => parts.includes(p);
}

/** Why a screen ended its session: it expired, or the person signed this
 *  device out. */
export type SignedOutReason = "session-ended" | "signed-out";

export interface SignedOutOptions {
  /** Runs when the session is gone, or the person signed this one out.
   *  Default: navigate to `signInPath` with `arrived` saying why. */
  readonly onSignedOut?: (why: { readonly reason: SignedOutReason }) => void;
  /** Default "/sign-in". */
  readonly signInPath?: string;
}

/** Ends a screen for a reason, as `o.onSignedOut` says. */
export function leaver(
  o: SignedOutOptions,
  navigate: (url: string) => void,
): (reason: SignedOutReason) => void {
  return (reason) => {
    if (o.onSignedOut === undefined) {
      navigate(`${o.signInPath ?? "/sign-in"}?arrived=${reason}`);
    } else {
      o.onSignedOut({ reason });
    }
  };
}

/** Ends the screen through `leave` when `r` says the session is gone;
 *  true when it did. */
export function endsSession(r: Refusal, leave: (reason: SignedOutReason) => void): boolean {
  const code = codeOf(r);
  if (code !== "auth_session_expired" && code !== "auth_required") {
    return false;
  }
  leave("session-ended");
  return true;
}

/**
 * Where sign-in goes next: `raw` as a path on `origin`, else "/". Only a
 * value starting with one "/", not followed by "/" or a backslash, that
 * parses on this origin counts, and its normalised path must not start
 * with "//", which a later navigation reads as another host ("/.//host"
 * normalises to it). Never throws.
 */
export function nextPath(raw: string | null, origin: string = location.origin): string {
  if (raw?.startsWith("/") !== true || raw[1] === "/" || raw[1] === "\\") {
    return "/";
  }
  const url = URL.parse(raw, origin);
  if (url?.origin !== origin) {
    return "/";
  }
  const path = url.pathname + url.search + url.hash;
  return path.startsWith("//") ? "/" : path;
}

/** Overlapping reads of one thing, each answer applied only while its read
 *  is the newest started. */
export interface Latest {
  /** Starts a read: the answer is current while no read started after it
   *  and the screen has not ended. */
  start(): () => boolean;
  /** Runs `work` and hands its answer to `apply` only while it is current,
   *  so an older answer never paints over a newer one, nor an older
   *  success over a newer failure; true when it applied. A screen that has
   *  ended starts no work, and a run in flight answers false at its end
   *  without waiting for the work. */
  run<T>(work: () => Promise<T>, apply: (answer: T) => void): Promise<boolean>;
}

export function latest(signal?: AbortSignal): Latest {
  let started = 0;
  const start = (): (() => boolean) => {
    started += 1;
    const mine = started;
    return () => mine === started && signal?.aborted !== true;
  };
  return {
    start,
    async run(work, apply) {
      const current = start();
      const answer = await untilEnded(work, signal);
      if (answer === ENDED || !current()) {
        return false;
      }
      apply(answer);
      return true;
    },
  };
}

export const ENDED: unique symbol = Symbol("ended");

/** `work()`'s answer, or `ENDED` once `signal` has aborted: no work starts
 *  after the end, a wait stops at it, and a later answer or rejection is
 *  dropped. */
export function untilEnded<T>(
  work: () => Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T | typeof ENDED> {
  if (signal?.aborted === true) {
    return Promise.resolve(ENDED);
  }
  const running = work();
  if (signal === undefined) {
    return running;
  }
  // A signal of its own, so a host listener on `signal` that stops the event
  // cannot keep the end from this wait. While its abort listener stays, it
  // lives as long as `signal` has not aborted
  // (https://dom.spec.whatwg.org/#abortsignal-garbage-collection).
  const own = AbortSignal.any([signal]);
  return new Promise((resolve) => {
    const cell: Cell = { settle: undefined };
    const end = (): void => {
      cell.settle = undefined;
      resolve(ENDED);
    };
    // `signal.aborted`, not the event: an abort run from a task runs
    // microtasks between `signal`'s listeners and `own`'s event.
    cell.settle = (): void => {
      own.removeEventListener("abort", end);
      resolve(signal.aborted ? ENDED : running);
    };
    whenAborted(own, end);
    relay(running, cell);
  });
}

interface Cell {
  settle: (() => void) | undefined;
}

/** Calls `cell.settle` once `running` settles. Its own function, so the
 *  reactions hold `cell` alone: a closure made inside `untilEnded` would
 *  hold that scope, and `signal` with it, while the work stays pending. */
function relay(running: Promise<unknown>, cell: Cell): void {
  const fire = (): void => {
    cell.settle?.();
  };
  running.then(fire, fire);
}

/** What a read the screen did not send because it had ended answers. */
export const NOT_SENT: Refusal = { ok: false, status: 0, error: "not sent: the screen ended" };

/** Removes the single sign-on outcome and the arrival from the address
 *  bar. */
export function cleanAddress(): void {
  const url = new URL(location.href);
  url.searchParams.delete("oidc");
  url.searchParams.delete("auth_error");
  url.searchParams.delete("arrived");
  url.searchParams.delete("continue");
  if (url.href !== location.href) {
    history.replaceState(history.state, "", url);
  }
}

/** Resolves after `ms`, or as soon as `signal` aborts, at once if it
 *  already has. */
export async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await untilEnded(
    () =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    signal,
  );
  clearTimeout(timer);
}

/** The notice slot: at most one notice, said to a screen reader as it
 *  shows, a danger one assertively. A focused action a new notice or a
 *  clear takes away gives focus to the new notice's action with the same
 *  `data-cp-action`, else to `heading`. */
export interface Slot {
  readonly root: HTMLElement;
  show(tone: Tone, text: string | Node, action?: HTMLElement): HTMLElement;
  clear(): void;
  /** Clears `box` when it is still the notice shown. */
  drop(box: Element | undefined): void;
  /** The notice shown, if any. */
  shown(): Element | undefined;
}

export function slot(root: HTMLElement, heading: Heading = () => undefined): Slot {
  const clear = (): void => {
    redrawKeepingFocus(root, heading, () => {
      root.replaceChildren();
    });
  };
  return {
    root,
    show(tone, text, action) {
      const box = notice(tone, text, action === undefined ? {} : { action });
      redrawKeepingFocus(root, heading, () => {
        root.replaceChildren(box);
      });
      announce(box.textContent, tone === "danger" ? "assertive" : "polite");
      return box;
    },
    clear,
    drop(box) {
      if (box?.parentElement === root) {
        clear();
      }
    },
    shown: () => root.firstElementChild ?? undefined,
  };
}

/** A Retry button that runs `again` once. */
export function retryButton(text: string, again: () => unknown): HTMLButtonElement {
  const retry = h("button", { class: "cp-button" }, text);
  retry.type = "button";
  retry.dataset["cpAction"] = "retry";
  retry.addEventListener("click", () => void again(), { once: true });
  return retry;
}

export interface Hold {
  /** Whether the countdown is still running. */
  readonly active: () => boolean;
}

/**
 * Holds `buttons` with `aria-disabled`, so focus stays on them, and counts
 * `seconds` down in a warning notice in `into`. Only its start and its end
 * are said; at the end the notice goes and `again` is said.
 */
export function holdFor(
  seconds: number,
  into: Slot,
  buttons: readonly HTMLElement[],
  words: { readonly text: (time: string) => string; readonly again: string },
  signal?: AbortSignal,
): Hold {
  let left = seconds;
  const box = into.show("warning", words.text(clock(left)));
  const body = box.querySelector<HTMLElement>("[data-part='body']") ?? box;
  for (const b of buttons) {
    setAttr(b, "aria-disabled", "true");
  }
  let running = true;
  const end = (say: boolean): void => {
    running = false;
    clearInterval(timer);
    for (const b of buttons) {
      b.removeAttribute("aria-disabled");
    }
    if (box.isConnected) {
      box.remove();
    }
    if (say) {
      announce(words.again);
    }
  };
  const timer = setInterval(() => {
    left -= 1;
    if (left <= 0 || !box.isConnected) {
      end(left <= 0);
    } else {
      body.textContent = words.text(clock(left));
    }
  }, 1000);
  signal?.addEventListener(
    "abort",
    () => {
      end(false);
    },
    { once: true },
  );
  return { active: () => running };
}

class Refused extends Error {}
const REFUSED = new Refused("refused");

/** Runs `work` on `confirm`'s cycle, whose done state shows only when
 *  `done` holds for what `work` answered. `now` runs on such an answer at
 *  once, before the busy state's shown hold ends. Answers what `work`
 *  answered, or undefined when the button was already busy and `work`
 *  never ran. */
export async function cycle<T>(
  confirm: Confirm,
  work: () => Promise<T>,
  done: (answer: T) => boolean,
  now?: (answer: T) => void,
): Promise<{ readonly answer: T } | undefined> {
  let got: { readonly answer: T } | undefined;
  try {
    await confirm.run(async () => {
      const answer = await work();
      got = { answer };
      if (!done(answer)) {
        throw REFUSED;
      }
      now?.(answer);
    });
  } catch (err) {
    if (err !== REFUSED) {
      throw err;
    }
  }
  return got;
}

/** A read that answers a refusal instead of rejecting. */
export async function read<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work();
  } catch {
    return { ok: false, status: 0, error: "no answer" };
  }
}

/** Single sign-on is on. */
export const ssoOffered = (s: StateResponse): boolean => s.oidc_provider !== undefined;

const MODES: readonly unknown[] = ["alongside", "for_linked", "only"];
const REGISTRATIONS: readonly unknown[] = ["off", "open", "approval"];
const absentOr = (v: unknown, type: "string" | "boolean"): boolean =>
  v === undefined || typeof v === type;
const counts = (v: unknown, keys: readonly string[]): boolean =>
  typeof v === "object" &&
  v !== null &&
  keys.every((k) => Number.isFinite((v as Record<string, unknown>)[k]));

/** Whether `s` holds, with their types, every field a screen derives a
 *  draw or a transport decision from: a host's structural adapter may
 *  hand anything, and a state that does not hold them is never read. */
export function policyHolds(s: unknown): s is StateResponse {
  if (typeof s !== "object" || s === null) {
    return false;
  }
  const r = s as Record<string, unknown>;
  return (
    typeof r["setup_required"] === "boolean" &&
    typeof r["password_login"] === "boolean" &&
    typeof r["passkeys"] === "boolean" &&
    typeof r["secure"] === "boolean" &&
    absentOr(r["totp"], "boolean") &&
    absentOr(r["oidc_provider"], "string") &&
    absentOr(r["https_origin"], "string") &&
    (r["sso"] === undefined || MODES.includes(r["sso"])) &&
    (r["registration"] === undefined || REGISTRATIONS.includes(r["registration"])) &&
    (r["password_length"] === undefined || counts(r["password_length"], ["min", "max"]))
  );
}

/** A state a host passed or a server answered, read once: absent, not
 *  holding every field (`null` included), or whole. */
export type Policy =
  | { readonly kind: "omitted" }
  | { readonly kind: "invalid" }
  | { readonly kind: "valid"; readonly state: StateResponse };

export function ingest(raw: unknown): Policy {
  if (raw === undefined) {
    return { kind: "omitted" };
  }
  return policyHolds(raw) ? { kind: "valid", state: raw } : { kind: "invalid" };
}

/** A `state()` answer that does not hold every field, as the refused read
 *  each screen already draws: the generic server words and Retry. */
const UNREADABLE: Refusal = { ok: false, status: 502, error: "invalid state" };

/** `state` as a read's answer: whole, or `UNREADABLE`. */
export const stateOf = (state: unknown): Result<StateResponse> =>
  policyHolds(state) ? { ok: true, data: state } : UNREADABLE;

/** `client.state()`, with an answer that does not hold every field
 *  refused like a server error. */
export async function readState(client: {
  state(): Promise<Result<StateResponse>>;
}): Promise<Result<StateResponse>> {
  const got = await read(() => client.state());
  return got.ok ? stateOf(got.data) : got;
}

/**
 * `raw` as an `https:` origin, or undefined for anything `gate` refuses or
 * anything more than an origin (another scheme, a path, a query or a
 * fragment), so a server's answer becomes a link only to an HTTPS address.
 */
export function httpsOriginOf(raw: string | undefined): string | undefined {
  const u = raw === undefined ? undefined : gate(raw)?.url;
  const bare = u?.protocol === "https:" && u.pathname === "/" && u.search === "" && u.hash === "";
  return bare ? u.origin : undefined;
}

/** "12 hours" or "30 minutes", rounded to the larger unit that is whole. */
export function duration(seconds: number, w: AccountWords): string {
  return seconds >= 3600 && seconds % 3600 === 0
    ? w["plain.hours"](seconds / 3600)
    : w["plain.minutes"](Math.max(1, Math.round(seconds / 60)));
}

/** A link to the app's HTTPS address, or undefined without one. */
function httpsLink(
  t: { readonly httpsOrigin?: string | undefined },
  app: string,
  w: AccountWords,
): HTMLAnchorElement | undefined {
  if (t.httpsOrigin === undefined) {
    return undefined;
  }
  const a = h("a", {}, w["plain.open"](app));
  a.href = t.httpsOrigin + location.pathname + location.search;
  return a;
}

/** A screen's one end over plain HTTP: `signal` aborts when the host's does
 *  or when `end()` runs, ending the screen as the host's signal would, so
 *  only the HTTPS refusal the screen then draws stays. */
export function httpsEnd(host: AbortSignal | undefined): {
  readonly signal: AbortSignal;
  readonly end: () => void;
} {
  const over = new AbortController();
  return {
    signal: host === undefined ? over.signal : AbortSignal.any([host, over.signal]),
    end: () => {
      over.abort();
    },
  };
}

/** "This app needs HTTPS", with the way there when the app named one:
 *  what a screen draws in place of its forms on a plain request, which
 *  every credential route refuses. `reopen` says to open the link the
 *  person was sent again, since its token is never carried over. */
export function needsHttps(
  t: { readonly httpsOrigin?: string | undefined; readonly reopen?: boolean },
  app: string,
  w: AccountWords,
): HTMLElement {
  const box = h("div", { class: "cp-empty" });
  box.append(glyph("lock"), h("p", {}, w["plain.needed"]));
  if (t.reopen === true) {
    box.append(h("p", {}, w["plain.reopen"]));
  }
  const link = httpsLink(t, app, w);
  if (link !== undefined) {
    link.className = "cp-button";
    link.dataset["variant"] = "primary";
    box.append(link);
  }
  return box;
}

/** Whether `button` is held, by a rate limit's countdown. A held button
 *  keeps focus and ignores a press. */
export function isHeld(button: HTMLElement): boolean {
  return button.getAttribute("aria-disabled") === "true";
}

/** Asks one question through `ask()`: true when the person answers. A
 *  danger question takes focus on its declining button. */
export function question(
  message: string,
  o: {
    readonly title: string;
    readonly answer: string;
    readonly cancel: string;
    readonly danger?: boolean;
    readonly link?: { readonly text: string; readonly href: string };
  },
): Promise<boolean> {
  return ask(message, {
    title: o.title,
    confirmLabel: o.answer,
    cancelLabel: o.cancel,
    ...(o.danger === true ? { tone: "danger" as const } : {}),
    ...(o.link === undefined ? {} : { link: o.link }),
  });
}
