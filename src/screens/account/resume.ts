/**
 * resume.ts — what a single sign-on step-up's return opens again: the
 * `data-cp-action` of the control whose write asked for it, held in
 * `@cplieger/access`'s continuation, never in the address.
 * @module
 */

import type { Continuation } from "./client.js";
import { cleanAddress } from "./screen.js";

/** The screens that open a held action again. */
export type ResumeScreen = "security" | "users";

/** What a screen's step-up holds for its return. */
export interface Resume {
  readonly screen: ResumeScreen;
  readonly action: string;
}

/** How long a return may wait for its screen and its control to draw. */
const WAIT_MS = 10_000;

/**
 * Where a single sign-on step-up returns: `redirect`, else this page's
 * path. Throws a `RangeError` for a path off this origin, one with a
 * query or fragment, the parts that could carry an action or a value, or
 * one with a control byte, which the URL parser strips.
 */
export function returnPath(redirect: string | undefined): string {
  const path = redirect ?? location.pathname;
  if (!path.startsWith("/") || path.startsWith("//") || /[?#\\\p{Cc}]/u.test(path)) {
    throw new RangeError(
      `redirect must be a path on this origin with no query, fragment or control byte`,
    );
  }
  return path;
}

// Taken once per return: screens sharing a page each read it, and one may
// mount after another has cleaned the address.
let held: (Resume & { readonly at: number }) | undefined;

/** The action a step-up's return in `search` holds for `screen`. */
export function resumed(c: Continuation, search: string, screen: ResumeScreen): string | undefined {
  if (new URLSearchParams(search).getAll("oidc").join() === "stepped_up") {
    const v: unknown = c.take(search);
    cleanAddress();
    const r = typeof v === "object" && v !== null ? (v as Partial<Resume>) : {};
    held =
      (r.screen === "security" || r.screen === "users") && typeof r.action === "string"
        ? { screen: r.screen, action: r.action, at: Date.now() }
        : undefined;
  }
  if (held?.screen !== screen || Date.now() - held.at > WAIT_MS) {
    return undefined;
  }
  const { action } = held;
  held = undefined;
  return action;
}

const TYPED =
  "input:not([type]), input[type=text], input[type=password], input[type=email], input[type=search], input[type=url], textarea";

/** Empties the text fields of the form or dialog holding `focused`, or
 *  `focused` alone, saying so to their listeners. */
function blank(focused: Element | null): void {
  const box = focused?.closest("form, dialog") ?? focused;
  const fields = box === null ? [] : [box, ...box.querySelectorAll(TYPED)];
  for (const f of fields) {
    if (
      (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) &&
      f.matches(TYPED) &&
      f.value !== ""
    ) {
      f.value = "";
      f.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
}

/**
 * Opens again the control `action` names in `region` once it is drawn:
 * one marked `data-cp-asks` is pressed, and the text fields of what it
 * opened are emptied; any other only takes focus, so no write runs by itself.
 */
export function reopen(
  region: HTMLElement,
  action: string,
  life: { readonly signal?: AbortSignal },
): void {
  const find = (): boolean => {
    const control = region.querySelector<HTMLElement>(`[data-cp-action="${CSS.escape(action)}"]`);
    if (control === null) {
      return false;
    }
    if (control.hasAttribute("data-cp-asks")) {
      control.click();
      blank(document.activeElement);
      return true;
    }
    const menu = control.closest<HTMLElement>("[role='menu']");
    (menu === null
      ? control
      : region.querySelector<HTMLElement>(`[popovertarget="${menu.id}"]`)
    )?.focus();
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
  const timer = setTimeout(() => {
    stop();
  }, WAIT_MS);
  const stop = (): void => {
    watch.disconnect();
    clearTimeout(timer);
  };
  life.signal?.addEventListener("abort", stop, { once: true });
  watch.observe(region, { childList: true, subtree: true });
}
