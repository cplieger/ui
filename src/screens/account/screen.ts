/**
 * screen.ts — what every account screen shares: the options a host passes,
 * the parts it mounts, the notice slot, the hold a rate limit puts on a
 * form, and the confirm cycle that shows its done state only on success.
 * @module
 */

import type { AuthErr, AuthResult } from "@cplieger/access";

import type { Confirm } from "../../buttons/confirm/confirm.js";
import { announce } from "../../feedback/announce/announce.js";
import { ask } from "../../overlays/ask/ask.js";
import { glyph, type Tone } from "../../foundations/icons/glyph.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { clock } from "./answer.js";
import { notice } from "../../feedback/notice/notice.js";
import { redrawKeepingFocus, type Heading } from "./focus.js";
import type { AccountAction, Runner } from "./run.js";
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
  | "browsers"
  | "activity"
  | "keys"
  | "key-rotate"
  | "key-rights"
  | "key-pause"
  | "security-log"
  | "invites"
  | "admin-keys"
  | "admin-temporary-password";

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

/** How the screen opens an address. */
export const opens = (o: ScreenOptions): ((url: string) => void) =>
  o.navigate ??
  ((url) => {
    location.assign(url);
  });

export function partsOf(parts: readonly AccountPart[] | undefined): (p: AccountPart) => boolean {
  return parts === undefined ? () => true : (p) => parts.includes(p);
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
 *  after the end, the wait settles at the end without waiting for the
 *  work, and the work's later answer or rejection is dropped. A settled
 *  wait leaves nothing on `signal`. */
export function untilEnded<T>(
  work: () => Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T | typeof ENDED> {
  if (signal === undefined) {
    return Promise.try(work);
  }
  if (signal.aborted) {
    return Promise.resolve(ENDED);
  }
  return new Promise((resolve) => {
    const end = (): void => {
      resolve(ENDED);
    };
    // Before `work` runs: a host call inside it can end the screen at once.
    signal.addEventListener("abort", end, { once: true });
    const running = Promise.try(work);
    // `signal.aborted`, not the event: an abort from a task, such as a
    // timeout's, can run the work's reactions before this listener.
    const settle = (): void => {
      signal.removeEventListener("abort", end);
      resolve(signal.aborted ? ENDED : running);
    };
    running.then(settle, settle);
  });
}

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
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve();
      return;
    }
    const wake = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    signal?.addEventListener("abort", wake, { once: true });
  });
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
  const stop = (): void => {
    end(false);
  };
  const end = (say: boolean): void => {
    running = false;
    clearInterval(timer);
    signal?.removeEventListener("abort", stop);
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
  signal?.addEventListener("abort", stop, { once: true });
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

/** Whether `s` aborted, read again after a wait: the type check keeps an
 *  earlier reading of the property. */
export const isOver = (s: AbortSignal): boolean => s.aborted;

/** The first refusal of reads made together, one of which was refused. */
export function failedRead(...answers: readonly { readonly ok: boolean }[]): AuthErr {
  return answers.find((a) => !a.ok) as AuthErr;
}

/** A read that answers a refusal instead of rejecting. */
export async function read<T>(work: () => Promise<AuthResult<T>>): Promise<AuthResult<T>> {
  try {
    return await work();
  } catch {
    return { ok: false, status: 0, error: "no answer" };
  }
}

/** Runs a screen's writes: the answer, or null when the write failed by
 *  itself, or when `until` had aborted by the time `run` called it, which
 *  sends nothing. */
export function writer(
  run: Runner,
  until: AbortSignal,
): <T>(name: AccountAction, work: () => Promise<T>) => Promise<T | null> {
  return async (name, work) => {
    try {
      return await run(name, () =>
        until.aborted ? Promise.reject(new Error("the screen ended")) : work(),
      );
    } catch {
      return null;
    }
  };
}

/** "7 days", "24 hours", "30 minutes" or "90 seconds": the largest unit that
 *  says `seconds` exactly, and days from two on. */
export function duration(seconds: number, w: AccountWords): string {
  const units = [
    [86_400, w["plain.days"], 172_800],
    [3600, w["plain.hours"], 3600],
    [60, w["plain.minutes"], 60],
  ] as const;
  const [size, say] = units.find(([n, , from]) => seconds >= from && seconds % n === 0) ?? [
    1,
    w["plain.seconds"],
  ];
  return say(seconds / size);
}

/** A screen's one end for want of HTTPS: `signal` aborts when the host's does
 *  or when `end()` runs, so only the refusal the screen then draws stays. */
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

/** "This app needs HTTPS", with the way there when `state()` named one: what
 *  a screen draws in place of its forms when access refuses it for want of
 *  HTTPS. An app that wraps its pages in access's `SecurePages` never shows
 *  it. */
export function needsHttps(
  httpsOrigin: string | undefined,
  app: string,
  w: AccountWords,
): HTMLElement {
  const box = h("div", { class: "cp-empty" });
  box.append(glyph("lock"), h("p", {}, w["plain.needed"]));
  if (httpsOrigin !== undefined) {
    const a = h("a", { class: "cp-button" }, w["plain.open"](app));
    a.href = httpsOrigin + location.pathname + location.search;
    a.dataset["variant"] = "primary";
    box.append(a);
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
    readonly details?: readonly { readonly label: string; readonly value: string }[];
  },
): Promise<boolean> {
  return ask(message, {
    title: o.title,
    confirmLabel: o.answer,
    cancelLabel: o.cancel,
    ...(o.danger === true ? { tone: "danger" as const } : {}),
    ...(o.link === undefined ? {} : { link: o.link }),
    ...(o.details === undefined ? {} : { details: o.details }),
  });
}
