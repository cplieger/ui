/**
 * resume.ts — what a single sign-on step-up's return opens again: the
 * `data-cp-action` of the control whose write asked for it, held in
 * `@cplieger/access`'s continuation, never in the address.
 * @module
 */

import type { Continuation, Result } from "./client.js";
import { plainButton } from "./dom.js";
import { cleanAddress, ENDED, read, untilEnded, type Slot } from "./screen.js";
import type { AccountWords } from "./words.js";
import { isTag } from "../../core/realm/realm.js";

/** The screens that open a held action again. */
type ResumeScreen = "security" | "users";

/** The screens a step-up returns to: Access settings holds no action. */
type ReturnScreen = ResumeScreen | "settings";

/** What a screen's step-up holds for its return: `user` is the id of
 *  the account that began it. */
interface Resume {
  readonly screen: ResumeScreen;
  readonly action: string;
  readonly user: number;
}

/** A held action and the account it belongs to. */
type Held = Omit<Resume, "screen">;

/**
 * What `screen`'s step-up holds for the return of `action`, begun by
 * `user`: none while no account is drawn, so the return offers nothing.
 */
export function holding(
  screen: ResumeScreen,
  action: string,
  user: number | undefined,
): Resume | undefined {
  return user === undefined ? undefined : { screen, action, user };
}

/** A fresh read of the signed-in account. */
type Viewer = () => Promise<Result<{ readonly user: { readonly id: number } }>>;

/** How long a return may wait for its screen to mount. */
const WAIT_MS = 10_000;

// access refuses a step-up start whose redirect passes its
// MaxOIDCRedirectBytes, 512, and the path carries "?continue=" and a
// 22-character nonce on top.
const MAX_PATH_BYTES = 512 - "?continue=".length - 22;

/**
 * Where a single sign-on step-up returns: `redirect`, else this page's
 * path. Throws a `RangeError` for a path off this origin, one with a
 * query or fragment, the parts that could carry an action or a value, one
 * with a control byte, which the URL parser strips, an encoded separator
 * or dot, or a dot segment, which normalise to another path, or one past
 * 480 bytes, which access refuses with its nonce.
 */
export function returnPath(redirect: string | undefined): string {
  const path = redirect ?? location.pathname;
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    /[?#\\\p{Cc}]|%(?:2f|5c|2e)|\/\.{1,2}(?:\/|$)/iu.test(path) ||
    new TextEncoder().encode(path).length > MAX_PATH_BYTES
  ) {
    throw new RangeError(
      `redirect must be a canonical path on this origin of at most ${String(MAX_PATH_BYTES)} bytes, with no query, fragment, control byte, encoded separator or dot segment`,
    );
  }
  return path;
}

// The last return decoded: access spends the continuation on its first
// read, and screens sharing a page each read the return, after another has
// cleaned the address or with the same `search`. `resume` goes once its
// screen takes it.
let last: { readonly from: string; readonly at: number; resume: Resume | undefined } | undefined;

/**
 * What a step-up's return in `search` holds for `screen`: its action, or
 * "elsewhere" while it holds another screen's, which that screen says.
 * Every screen a step-up returns to calls it, so whichever mounts first
 * takes the return and a screen mounting later still finds its action.
 */
export function resumed(
  c: Continuation,
  search: string,
  screen: ReturnScreen,
): Held | "elsewhere" | undefined {
  const q = new URLSearchParams(search);
  if (last?.from !== search && !q.has("auth_error") && q.getAll("oidc").join() === "stepped_up") {
    const v: unknown = c.take(search);
    cleanAddress();
    const r = typeof v === "object" && v !== null ? (v as Partial<Resume>) : {};
    last = {
      from: search,
      at: Date.now(),
      resume:
        (r.screen === "security" || r.screen === "users") &&
        typeof r.action === "string" &&
        typeof r.user === "number" &&
        Number.isSafeInteger(r.user)
          ? { screen: r.screen, action: r.action, user: r.user }
          : undefined,
    };
  }
  const held = last?.resume;
  if (last === undefined || held === undefined || Date.now() - last.at > WAIT_MS) {
    return undefined;
  }
  if (held.screen !== screen) {
    return "elsewhere";
  }
  last.resume = undefined;
  return { action: held.action, user: held.user };
}

/** Test seam: forgets the last return decoded. */
// deadset:ignore DS1102 -- test seam: the account tests start each case with no return decoded
export function _resetForTest(): void {
  last = undefined;
}

const TYPED =
  "input:not([type]), input[type=text], input[type=password], input[type=email], input[type=search], input[type=url], textarea";

/** Empties the text fields of the form or dialog holding `focused`, or
 *  `focused` alone, saying so to their listeners. */
function blank(focused: Element | null): void {
  const box = focused?.closest("form, dialog") ?? focused;
  const fields = box === null ? [] : [box, ...box.querySelectorAll(TYPED)];
  for (const f of fields) {
    if ((isTag(f, "input") || isTag(f, "textarea")) && f.matches(TYPED) && f.value !== "") {
      f.value = "";
      f.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
}

/** A control's accessible name, without the ellipsis of one that asks. */
const nameOf = (c: HTMLElement): string =>
  (
    c.getAttribute("aria-label") ??
    (isTag(c, "input") ? c.labels?.[0]?.textContent : undefined) ??
    c.textContent
  )
    .trim()
    .replace(/…$/u, "");

/**
 * Offers Continue on `held.action` in `notices` once its control in
 * `region` is drawn, until `life.signal` ends the screen, if `viewer`
 * began it. The press reads `me` again, then clicks a `data-cp-asks`
 * control, emptying the fields it opened, or focuses any other. Another
 * account, a failed read or a control gone says "Identity confirmed."
 * alone. Nothing opens or writes by itself.
 */
export function reopen(
  region: HTMLElement,
  held: Held,
  viewer: number,
  notices: Slot,
  w: AccountWords,
  life: { readonly signal?: AbortSignal },
  me: Viewer,
): void {
  const { action } = held;
  const alone = (): void => {
    notices.show("success", w["stepUp.returned"]);
  };
  if (viewer !== held.user) {
    alone();
    return;
  }
  const query = (): HTMLElement | null =>
    region.querySelector<HTMLElement>(`[data-cp-action="${CSS.escape(action)}"]`);
  const open = (control: HTMLElement): void => {
    if (control.hasAttribute("data-cp-asks")) {
      control.click();
      blank(document.activeElement);
      return;
    }
    const menu = control.closest<HTMLElement>("[role='menu']");
    (menu === null
      ? control
      : region.querySelector<HTMLElement>(`[popovertarget="${menu.id}"]`)
    )?.focus();
  };
  const find = (): boolean => {
    const control = query();
    if (control === null) {
      return false;
    }
    const go = plainButton(w["stepUp.reopen"](nameOf(control)));
    const box = notices.show("success", w["stepUp.returned"], go);
    go.addEventListener(
      "click",
      () => {
        notices.drop(box);
        void untilEnded(() => read(me), life.signal).then((got) => {
          if (got === ENDED || life.signal?.aborted === true) {
            return;
          }
          const now = got.ok && got.data.user.id === held.user ? query() : null;
          if (now === null) {
            alone();
          } else {
            open(now);
          }
        });
      },
      { once: true, ...life },
    );
    return true;
  };
  if (find()) {
    return;
  }
  const watch = new MutationObserver(() => {
    if (find()) {
      stop();
    }
  });
  const stop = (): void => {
    watch.disconnect();
  };
  life.signal?.addEventListener("abort", stop, { once: true });
  watch.observe(region, { childList: true, subtree: true });
}
