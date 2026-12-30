/**
 * press.ts — `installPress()` puts `data-cp-pressed` on the control a mouse,
 * a finger, a pen or a key is pressing, so a press shows on touch too, which
 * `:active` cannot (iOS Safari sets it only under a touchstart listener), and
 * keeps a press on an `aria-disabled="true"` control from acting. It also gives
 * a mouse beside a finger, as on an iPad with a keyboard, the mouse's sizes.
 * @module
 */

import { shared } from "../lifetime/lifetime.js";
import { isElement, isKeyboardEvent, isNode } from "../realm/realm.js";
import { isImeKey } from "../ime/ime.js";
import { followMouse } from "./mouse.js";
import { SLOP } from "./slop.js";

export interface PressOptions {
  /** Ends this call's hold on the listeners. Default: none, held for the
   *  page's life. */
  readonly signal?: AbortSignal;
}

const ATTR = "data-cp-pressed";

/** What Space activates; Enter activates the same and links. */
const SPACE = [
  'button:not(:disabled, [aria-disabled="true"])',
  '[role="button"]:not([aria-disabled="true"])',
  'summary:not([aria-disabled="true"])',
].join(", ");
const ENTER = `${SPACE}, a[href]:not([aria-disabled="true"])`;
const TOGGLE = 'input:is([type="checkbox"], [type="radio"]):not(:disabled)';
/** A checkbox or radio presses through the label that wraps it, and a
 *  listbox option, which only a pointer presses, through itself. */
const POINTER = `${ENTER}, label:has(${TOGGLE}), [role="option"]:not([aria-disabled="true"])`;

/** What a click, Enter or Space acts on. */
const CONTROL = [
  "button",
  'input:is([type="button"], [type="submit"], [type="reset"], [type="image"], [type="checkbox"], [type="radio"])',
  "summary",
  "a[href]",
  ...[
    "button",
    "link",
    "checkbox",
    "radio",
    "switch",
    "tab",
    "option",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
  ].map((r) => `[role="${r}"]`),
].join(", ");

/** Android shows a touch press after this long (ViewConfiguration.TAP_TIMEOUT),
 *  so a scroll that starts on a control cancels before anything shows. */
const TOUCH_DELAY = 100;
/** Blink holds `:active` this long after a tap (kMinimumActiveInterval in
 *  event_handler.cc), so a quick tap still shows its whole press. */
const MIN_HOLD = 150;

const KEY = "key";

type Timer = ReturnType<typeof setTimeout>;

/** The press in progress. */
interface Held {
  readonly el: Element;
  /** The pointer's id, or KEY for Space and Enter. */
  readonly id: number | typeof KEY;
  readonly x: number;
  readonly y: number;
  /** The touch delay, running until the press shows. */
  timer: Timer | undefined;
  shown: boolean;
  /** A mouse dragged it off its element, which hides it until it comes back. */
  away: boolean;
}

/** An element whose press shows. Its timer runs MIN_HOLD from when it showed. */
interface Showing {
  timer: Timer | undefined;
  down: boolean;
}

function origin(e: Event): Element | null {
  const t = e.composedPath()[0];
  return isElement(t) ? t : null;
}

/** The element a key press activates, or null for a key that presses nothing. */
function keyTarget(e: KeyboardEvent): Element | null {
  if (e.repeat || isImeKey(e) || e.altKey || e.ctrlKey || e.metaKey) {
    return null;
  }
  const t = origin(e);
  if (t === null) {
    return null;
  }
  if (e.key === " ") {
    return t.matches(TOGGLE) ? t.closest("label") : t.matches(SPACE) ? t : null;
  }
  return e.key === "Enter" && t.matches(ENTER) ? t : null;
}

/** The nearest control `e` acts on has `aria-disabled="true"`. */
function cannotAct(e: Event): boolean {
  return origin(e)?.closest(CONTROL)?.getAttribute("aria-disabled") === "true";
}

/** Starts the document's listeners; the returned function removes them, every
 *  timer and every attribute they set. */
function listen(): () => void {
  const showing = new Map<Element, Showing>();
  let held: Held | null = null;

  const hide = (el: Element): void => {
    const entry = showing.get(el);
    if (entry !== undefined) {
      clearTimeout(entry.timer);
      showing.delete(el);
      el.removeAttribute(ATTR);
    }
  };
  const show = (el: Element): void => {
    clearTimeout(showing.get(el)?.timer);
    const entry: Showing = { timer: undefined, down: true };
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      if (!entry.down) {
        hide(el);
      }
    }, MIN_HOLD);
    showing.set(el, entry);
    el.setAttribute(ATTR, "");
  };

  const cancel = (): void => {
    const h = held;
    held = null;
    if (h !== null) {
      clearTimeout(h.timer);
      if (h.shown && !h.away) {
        hide(h.el);
      }
    }
  };
  const begin = (el: Element, id: Held["id"], x: number, y: number, delay: number): void => {
    cancel();
    const h: Held = { el, id, x, y, timer: undefined, shown: false, away: false };
    held = h;
    const reveal = (): void => {
      h.timer = undefined;
      h.shown = true;
      show(el);
    };
    if (delay > 0) {
      h.timer = setTimeout(reveal, delay);
    } else {
      reveal();
    }
  };
  /** The press ended as a press: it shows, if a quick tap never showed it,
   *  and hides once it has shown for MIN_HOLD. */
  const finish = (): void => {
    const h = held;
    held = null;
    if (h === null) {
      return;
    }
    clearTimeout(h.timer);
    if (!h.shown) {
      show(h.el);
    }
    const entry = showing.get(h.el);
    if (entry !== undefined) {
      entry.down = false;
      if (entry.timer === undefined) {
        hide(h.el);
      }
    }
  };
  const heldBy = (e: PointerEvent): Held | null => (held?.id === e.pointerId ? held : null);

  const listening = new AbortController();
  const opts = { capture: true, passive: true, signal: listening.signal };
  const on = <K extends keyof DocumentEventMap>(
    type: K,
    fn: (e: DocumentEventMap[K]) => void,
  ): void => {
    document.addEventListener(type, fn, opts);
  };
  on("pointerdown", (e) => {
    const el = e.isPrimary && e.button === 0 ? origin(e)?.closest(POINTER) : null;
    if (el !== null && el !== undefined) {
      begin(el, e.pointerId, e.clientX, e.clientY, e.pointerType === "mouse" ? 0 : TOUCH_DELAY);
    }
  });
  on("pointermove", (e) => {
    const h = heldBy(e);
    if (
      h !== null &&
      e.pointerType !== "mouse" &&
      Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLOP
    ) {
      cancel();
    }
  });
  on("pointerup", (e) => {
    if (heldBy(e) !== null) {
      finish();
    }
  });
  on("pointercancel", (e) => {
    if (heldBy(e) !== null) {
      cancel();
    }
  });
  on("pointerout", (e) => {
    const h = heldBy(e);
    const to = e.relatedTarget;
    if (
      h?.shown === true &&
      !h.away &&
      e.pointerType === "mouse" &&
      !(isNode(to) && h.el.contains(to))
    ) {
      h.away = true;
      hide(h.el);
    }
  });
  on("pointerover", (e) => {
    const h = heldBy(e);
    if (h?.away === true && e.composedPath().includes(h.el)) {
      h.away = false;
      show(h.el);
    }
  });
  on("keydown", (e) => {
    const el = keyTarget(e);
    if (el !== null) {
      begin(el, KEY, 0, 0, 0);
      if (e.key === "Enter") {
        finish();
      }
    }
  });
  on("keyup", (e) => {
    if (e.key === " " && held?.id === KEY) {
      finish();
    }
  });
  on("focusout", () => {
    if (held?.id === KEY) {
      cancel();
    }
  });
  // Not passive, since it prevents the control's own action. Only a capture
  // listener on the window or the document still hears it.
  const refuse = (e: Event): void => {
    if (cannotAct(e) && (!isKeyboardEvent(e) || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  for (const type of ["click", "auxclick", "keydown", "keyup"]) {
    document.addEventListener(type, refuse, { capture: true, signal: listening.signal });
  }
  // A window that loses focus mid-press may never see its pointerup. Not
  // in capture, where every element's blur passes through the window.
  window.addEventListener("blur", cancel, { passive: true, signal: listening.signal });

  const forgetMouse = followMouse();

  return () => {
    forgetMouse();
    listening.abort();
    clearTimeout(held?.timer);
    held = null;
    for (const el of [...showing.keys()]) {
      hide(el);
    }
  };
}

const page = shared((signal) => {
  signal.addEventListener("abort", listen(), { once: true });
});

/** Set `data-cp-pressed` on whatever is being pressed, by any input, and keep
 *  a click, Enter or Space on a control with `aria-disabled="true"` from its
 *  action and from every listener under the document's capture phase. Calls
 *  share one set of listeners, which stays until every call's signal has
 *  aborted and then clears every press it set. */
export function installPress(opts?: PressOptions): void {
  page.install(opts);
}
