/**
 * dialog.ts — what a native `<dialog class="cp-dialog">` lacks in some
 * engines: a press outside closing a `closedby="any"` dialog, a shake in
 * place of closing for `data-keep-typed` or `holdDialog`, said to a screen
 * reader, the question `./form`'s unsaved-changes guard asks before a close
 * drops a change, and the exit animation out of the top layer.
 * @module
 */

import { reducedMotion, shared } from "../../core/lifetime/lifetime.js";
import { openingOf, watchModals } from "../../core/top-modal/top-modal.js";
import { announce } from "../../feedback/announce/announce.js";
import { changesIn } from "../../forms/form/changed.js";
import { askThenDrop, askersOf } from "./asker.js";

export interface DialogOptions {
  /** Ends this call's hold on the listeners. Default: none, held for the
   *  page's life. */
  readonly signal?: AbortSignal;
}

const KEEP = "data-keep-typed";
const LEAVING = "data-cp-leaving";
const REFUSED = "data-cp-refused";
/** On a dialog whose own script decides whether a close request closes it,
 *  such as a detail sheet whose route decides. */
const OWN_CLOSE = "data-cp-own-close";
const KEPT = "Your changes are still here. Save them, or cancel to drop them.";

const nativeClosedBy = (): boolean => "closedBy" in HTMLDialogElement.prototype;
/** Chromium animates a dialog out of the top layer in CSS; Firefox and
 *  WebKit drop it at once, so the exit runs in script there. */
const cssExit = (): boolean => CSS.supports("overlay", "auto");

function dialogOf(e: Event): HTMLDialogElement | null {
  const t = e.composedPath()[0];
  return t instanceof HTMLDialogElement && t.classList.contains("cp-dialog") ? t : null;
}

interface Hold {
  readonly held: () => boolean;
  readonly say: string | undefined;
}

const holds = new WeakMap<HTMLDialogElement, Hold>();

export interface HoldOptions {
  /** Said to a screen reader each time a close is refused, such as what
   *  to do before the dialog closes. Default: nothing said. */
  readonly say?: string;
  /** Ends the hold. */
  readonly signal?: AbortSignal;
}

/**
 * While `held()` is true, Escape, a press outside and a close request shake
 * `dialog` and keep it open, as for a secret shown once that has not been
 * copied. A close the person chooses, a `command="close"` button or a form's
 * submit, still closes it. Needs `installDialogs()`.
 */
export function holdDialog(
  dialog: HTMLDialogElement,
  held: () => boolean,
  options: HoldOptions = {},
): void {
  const { say, signal } = options;
  if (signal?.aborted === true) {
    return;
  }
  holds.set(dialog, { held, say });
  signal?.addEventListener(
    "abort",
    () => {
      if (holds.get(dialog)?.held === held) {
        holds.delete(dialog);
      }
    },
    { once: true },
  );
}

const isHeld = (dialog: HTMLDialogElement): boolean => holds.get(dialog)?.held() === true;

/** Whether a guard's question waits, or for a dialog with none, whether a
 *  field holds a change of the person's. */
function holdsChanges(dialog: HTMLDialogElement): boolean {
  const all = askersOf(dialog);
  return all.length > 0 ? all.some((a) => a.waiting()) : changesIn(dialog).length > 0;
}

/**
 * How a close was asked for, which decides what may stop it, who hears of
 * it and its result: the person's `escape`, a press `outside` its box and a
 * `request-close` command (`request`) are close requests a hold refuses;
 * `engine` is one nothing explains, such as a page's requestClose(value),
 * which the engine closes with its value; a `close` command and a dialog
 * form's `submit` are closes the person chose, which a hold lets through.
 */
type Source = "escape" | "outside" | "request" | "engine" | "close" | "submit";

/** The closes the platform sends a `cancel` for, which a page's listener may
 *  refuse: https://html.spec.whatwg.org/multipage/interaction.html#close-requests */
const CANCELS: ReadonlySet<Source> = new Set(["escape", "outside", "request", "engine"]);

const asking = new WeakSet<HTMLDialogElement>();

/** The library's own `cancel` events, which its listener lets past. */
const sent = new WeakSet<Event>();

/** Sends `dialog` a cancelable `cancel`; false when a listener prevented it. */
function cancelled(dialog: HTMLDialogElement): boolean {
  const request = new Event("cancel", { cancelable: true });
  sent.add(request);
  return dialog.dispatchEvent(request);
}

/** Closes `dialog` once nothing stopped the close: its `cancel` listeners
 *  hear of it first where the platform sends one, or where the dialog is
 *  marked `data-cp-own-close`, and may refuse it. */
function finish(dialog: HTMLDialogElement, how: Source, value: string | undefined): void {
  // A guard's question can outlast the dialog.
  if (!dialog.open || dialog.hasAttribute(LEAVING)) {
    return;
  }
  if ((CANCELS.has(how) || dialog.hasAttribute(OWN_CLOSE)) && !cancelled(dialog)) {
    return;
  }
  closeDialog(dialog, value);
}

/** Whether a hold, typed changes or a guard took the close: a hold refuses
 *  it unless the person chose it, typed changes refuse a press outside a
 *  `data-keep-typed` dialog, and a guard asks first, except for a submit,
 *  then lets `finish` close it on a yes. */
function stopped(dialog: HTMLDialogElement, how: Source, value: string | undefined): boolean {
  if (isHeld(dialog) && how !== "close" && how !== "submit") {
    refuseHeld(dialog);
    return true;
  }
  if (how === "outside" && dialog.hasAttribute(KEEP) && holdsChanges(dialog)) {
    refuse(dialog, KEPT);
    return true;
  }
  const askers = how === "submit" ? [] : askersOf(dialog).filter((a) => a.waiting());
  if (askers.length === 0) {
    return false;
  }
  if (!asking.has(dialog)) {
    asking.add(dialog);
    // The questions are for this opening: its close takes them down, since
    // under a reopened dialog no one could answer them. A `close` queued by
    // an earlier opening finds `same()` true and leaves them.
    const opening = openingOf(dialog);
    const same = (): boolean => dialog.open && dialog.isConnected && openingOf(dialog) === opening;
    const ending = new AbortController();
    dialog.addEventListener(
      "close",
      () => {
        if (!same()) {
          ending.abort();
        }
      },
      { signal: ending.signal },
    );
    // Every yes discards its form before the close, so close listeners see
    // the form discarded; a reset a listener cancels keeps the dialog open.
    void askThenDrop(askers, same, ending.signal).then((go) => {
      ending.abort();
      asking.delete(dialog);
      if (go && same()) {
        finish(dialog, how, value);
      }
    });
  }
  return true;
}

/**
 * Every close the library runs, in one order: a closed or leaving dialog is
 * left alone, then `stopped`, then `finish` with `value` as the result, or
 * keeping `returnValue` with none. False only for an `engine` close nothing
 * stopped, which the engine itself closes.
 */
function runClose(dialog: HTMLDialogElement, how: Source, value?: string): boolean {
  if (!dialog.open || dialog.hasAttribute(LEAVING)) {
    return true;
  }
  if (stopped(dialog, how, value)) {
    return true;
  }
  if (how === "engine") {
    return false;
  }
  finish(dialog, how, value);
  return true;
}

/** A press on the backdrop: the event's target is the dialog itself, at a
 *  point outside its box. */
function outside(dialog: HTMLDialogElement, e: MouseEvent): boolean {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/** Shakes `dialog` and says why it stays, if `say` is given. */
function refuse(dialog: HTMLDialogElement, say: string | undefined): void {
  dialog.removeAttribute(REFUSED);
  dialog.getBoundingClientRect();
  dialog.setAttribute(REFUSED, "");
  if (say !== undefined) {
    announce(say);
  }
}

const refuseHeld = (dialog: HTMLDialogElement): void => {
  refuse(dialog, holds.get(dialog)?.say);
};

/** The exit dialog.css draws for a closing dialog: a sheet slides back to its
 *  edge, a dialog on a phone (under dialog.css's 40rem) back down, any other
 *  fades as it shrinks; under reduced motion each only fades. */
function exitFrames(dialog: HTMLDialogElement, sheet: boolean): Keyframe[] {
  if (reducedMotion()) {
    return [{ opacity: 1 }, { opacity: 0 }];
  }
  if (sheet) {
    const rtl = getComputedStyle(dialog).direction === "rtl";
    return [{ translate: "0 0" }, { translate: rtl ? "-100% 0" : "100% 0" }];
  }
  if (matchMedia("(width < 40rem)").matches) {
    return [{ translate: "0 0" }, { translate: "0 100%" }];
  }
  return [
    { opacity: 1, scale: 1 },
    { opacity: 0, scale: 0.96 },
  ];
}

/** Each dialog's exit playing in script. A cancelled exit settles a
 *  microtask late, after a fresh one may have set the leaving mark. */
const exits = new WeakMap<HTMLDialogElement, Animation>();

/**
 * Closes `dialog` with `value` as its `returnValue`, playing its exit first
 * where the engine cannot animate it in CSS. A dialog already leaving or
 * closed is left alone.
 */
export function closeDialog(dialog: HTMLDialogElement, value?: string): void {
  if (!dialog.open || dialog.hasAttribute(LEAVING)) {
    return;
  }
  if (cssExit() || !dialog.isConnected) {
    dialog.close(value);
    return;
  }
  dialog.setAttribute(LEAVING, "");
  const sheet = dialog.dataset["variant"] === "sheet";
  const exit = dialog.animate(exitFrames(dialog, sheet), {
    duration: sheet ? 280 : 160,
    easing: "cubic-bezier(0.4, 0, 1, 1)",
    fill: "forwards",
  });
  exits.set(dialog, exit);
  const settle = (): boolean => {
    if (exits.get(dialog) !== exit) {
      return false;
    }
    exits.delete(dialog);
    dialog.removeAttribute(LEAVING);
    return true;
  };
  void exit.finished.then(() => {
    if (settle()) {
      dialog.close(value);
    }
    exit.cancel();
  }, settle);
}

/**
 * Stops the exit `closeDialog` plays in script, keeping `dialog` open with
 * no leaving mark, so a `closeDialog` in the same task plays a fresh exit.
 * The one way for a script that keeps a closing dialog open, such as a
 * reopened sheet, to stop its exit. Does nothing when no exit plays.
 */
export function stopDialogExit(dialog: HTMLDialogElement): void {
  const exit = exits.get(dialog);
  if (exit === undefined) {
    return;
  }
  exits.delete(dialog);
  dialog.removeAttribute(LEAVING);
  exit.cancel();
}

/** The root scrollbar's width, which the stylesheet pads the page by while a
 *  modal dialog stops it scrolling. Measured while no modal is open, since
 *  the lock removes the scrollbar. */
function measureScrollbar(): void {
  if (document.querySelector("dialog:modal") === null) {
    const w = innerWidth - document.documentElement.clientWidth;
    document.documentElement.style.setProperty("--cp-scrollbar-w", `${String(Math.max(0, w))}px`);
  }
}

/** Names the dialog an Escape or a press is about, for the events the
 *  engine sends for it; dropped on the task after them. */
interface Mark {
  readonly dialog: HTMLDialogElement;
}

/**
 * An image button's selected coordinate for a click on it: the point pressed
 * from its picture's top left corner, or 0,0 for a press from the keyboard
 * or on one with no `src`, which is a plain submit button
 * (https://html.spec.whatwg.org/multipage/input.html#concept-input-type-image-coordinate).
 */
function coordinate(input: HTMLInputElement, e: MouseEvent): string {
  if (e.detail === 0 || (input.getAttribute("src") ?? "") === "") {
    return "0,0";
  }
  const r = input.getBoundingClientRect();
  const s = getComputedStyle(input);
  const x = e.clientX - r.left - parseFloat(s.borderLeftWidth) - parseFloat(s.paddingLeft);
  const y = e.clientY - r.top - parseFloat(s.borderTopWidth) - parseFloat(s.paddingTop);
  return `${String(Math.trunc(x) || 0)},${String(Math.trunc(y) || 0)}`;
}

/** Runs `then` after `e` reaches the listeners `at` holds now, where a page
 *  refuses a close, unless one of them prevented it. */
function afterPage(e: Event, at: EventTarget, then: () => void): void {
  const run = (ev: Event): void => {
    if (ev === e) {
      at.removeEventListener(e.type, run);
      if (!e.defaultPrevented) {
        then();
      }
    }
  };
  at.addEventListener(e.type, run);
  setTimeout(() => {
    at.removeEventListener(e.type, run);
  });
}

function listen(signal: AbortSignal): void {
  const on = { capture: true, signal };
  watchModals();
  measureScrollbar();
  addEventListener("resize", measureScrollbar, { signal });
  signal.addEventListener(
    "abort",
    () => {
      document.documentElement.style.removeProperty("--cp-scrollbar-w");
    },
    { once: true },
  );
  // The input a cancel answers: an Escape, whose close request runs in the
  // key's task (https://html.spec.whatwg.org/multipage/interaction.html#close-requests),
  // or a press that started outside a dialog, whose light dismiss Firefox and
  // Safari send before its pointerup and Chromium in its task
  // (https://html.spec.whatwg.org/multipage/interactive-elements.html#light-dismiss-open-dialogs).
  // Any other cancel is the engine's, such as a page's requestClose(value),
  // whose value the event does not carry.
  let escaped: Mark | null = null;
  let pressed: Mark | null = null;
  let picked: { readonly input: HTMLInputElement; readonly at: string } | null = null;
  const later = (drop: () => void): void => {
    setTimeout(drop);
  };

  document.addEventListener(
    "pointerdown",
    (e) => {
      const d = dialogOf(e);
      pressed = d !== null && outside(d, e) ? { dialog: d } : null;
    },
    on,
  );
  // A mouse's click, or none for another button, comes in its pointerup's
  // task, so the mark goes a task later. A touch or pen tap's click may come
  // in a later task (https://w3c.github.io/pointerevents/#the-click-auxclick-and-contextmenu-events),
  // so that mark waits for the click, a pointercancel, a contextmenu (a long
  // press sends no click) or the next pointerdown.
  document.addEventListener(
    "pointerup",
    (e) => {
      const mark = pressed;
      if (mark === null || (e.pointerType !== "mouse" && e.button === 0)) {
        return;
      }
      later(() => {
        if (pressed === mark) {
          pressed = null;
        }
      });
    },
    on,
  );
  const drop = (): void => {
    pressed = null;
  };
  document.addEventListener("pointercancel", drop, on);
  document.addEventListener("contextmenu", drop, on);
  document.addEventListener(
    "click",
    (e) => {
      const t = e.composedPath()[0];
      if (t instanceof HTMLInputElement && t.type === "image") {
        const mark = { input: t, at: coordinate(t, e) };
        picked = mark;
        later(() => {
          if (picked === mark) {
            picked = null;
          }
        });
        return;
      }
      const d = dialogOf(e);
      const from = pressed?.dialog;
      pressed = null;
      // The press must start and end outside, so a drag out of a field
      // closes nothing.
      if (d === null || d !== from || !outside(d, e)) {
        return;
      }
      if (d.hasAttribute(KEEP) || (d.getAttribute("closedby") === "any" && !nativeClosedBy())) {
        runClose(d, "outside");
      }
    },
    on,
  );
  document.addEventListener(
    "animationend",
    (e) => {
      const d = dialogOf(e);
      d?.removeAttribute(REFUSED);
    },
    on,
  );
  // Escape on a held or guarded dialog is stopped before the engine turns it
  // into a close request, in the bubble phase, so a field inside that took
  // the key, such as a combobox closing its list, keeps it; a cancel cannot
  // stop a second Escape with no activation between
  // (https://html.spec.whatwg.org/multipage/interaction.html#close-requests).
  document.addEventListener(
    "keydown",
    (e) => {
      const t = e.target;
      const d = e.key === "Escape" && t instanceof Element ? t.closest("dialog") : null;
      if (!(d instanceof HTMLDialogElement) || !d.open || e.defaultPrevented) {
        return;
      }
      if (stopped(d, "escape", undefined)) {
        e.preventDefault();
        return;
      }
      const mark = { dialog: d };
      escaped = mark;
      later(() => {
        if (escaped === mark) {
          escaped = null;
        }
      });
    },
    { signal },
  );
  document.addEventListener(
    "cancel",
    (e) => {
      const d = dialogOf(e);
      if (d === null || sent.has(e)) {
        return;
      }
      let how: Source = "engine";
      if (escaped?.dialog === d) {
        how = "escape";
        escaped = null;
      } else if (pressed?.dialog === d) {
        how = "outside";
        // Answered here, so its click asks nothing again.
        pressed = null;
      }
      // An uncancelable cancel closes the dialog whatever a listener does.
      if (e.cancelable && runClose(d, how)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    on,
  );
  document.addEventListener(
    "command",
    (e) => {
      const d = dialogOf(e);
      const { command, source } = e as Event & { command?: string; source?: Element | null };
      const how = command === "close" ? "close" : command === "request-close" ? "request" : null;
      if (d === null || how === null) {
        return;
      }
      // A button's optional value: https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#concept-fe-optional-value
      const value =
        source instanceof HTMLButtonElement && source.hasAttribute("value")
          ? source.value
          : undefined;
      // A command does not bubble, so a page refuses it at the dialog.
      afterPage(e, d, () => {
        if (runClose(d, how, value)) {
          e.preventDefault();
        }
      });
    },
    on,
  );
  // Decided at the window, after the page's own submit listeners, delegated
  // ones included, so one that prevents it keeps the dialog open, as the
  // engine does.
  document.addEventListener(
    "submit",
    (e) => {
      const form = e.target;
      if (e.defaultPrevented || !(form instanceof HTMLFormElement)) {
        return;
      }
      const by = e.submitter;
      const submitter =
        by instanceof HTMLButtonElement || by instanceof HTMLInputElement ? by : null;
      // As form submission reads them: https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#concept-form-submit
      const method =
        submitter?.hasAttribute("formmethod") === true ? submitter.formMethod : form.method;
      const d = form.closest("dialog");
      if (method !== "dialog" || !(d instanceof HTMLDialogElement) || !d.matches(".cp-dialog")) {
        return;
      }
      let value: string | undefined;
      if (submitter instanceof HTMLInputElement && submitter.type === "image") {
        value = picked?.input === submitter ? picked.at : "0,0";
      } else if (submitter?.hasAttribute("value") === true) {
        value = submitter.value;
      }
      afterPage(e, window, () => {
        if (runClose(d, "submit", value)) {
          e.preventDefault();
        }
      });
    },
    { signal },
  );
}

const page = shared((signal) => {
  listen(signal);
});

/**
 * Starts the dialog fill-ins, once for the page however many parts of it
 * call this. The listeners stay until every caller's signal has aborted; a
 * caller with no signal holds them for the page's life.
 */
export function installDialogs(options: DialogOptions = {}): void {
  page.install(options);
}
