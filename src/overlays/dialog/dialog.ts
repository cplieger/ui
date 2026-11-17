/**
 * dialog.ts — what a native `<dialog class="cp-dialog">` lacks in some
 * engines: a press outside closing a `closedby="any"` dialog, a shake in
 * place of closing for `data-keep-typed` or `holdDialog`, said to a screen
 * reader, the question `./form`'s unsaved-changes guard asks before a close
 * drops a change, and the exit animation out of the top layer.
 * @module
 */

import { reducedMotion, shared } from "../../core/lifetime/lifetime.js";
import { announce } from "../../feedback/announce/announce.js";
import { changesIn } from "../../forms/form/changed.js";
import { type Asker, askThenDrop, askersOf } from "./asker.js";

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
 * While `held()` is true, Escape and a press outside shake `dialog` and keep
 * it open, as for a secret shown once that has not been copied. A close the
 * person chooses, a `command="close"` button or a form's submit, still
 * closes it. Needs `installDialogs()`.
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

const asking = new WeakSet<HTMLDialogElement>();

/** Asks each guard's question, one at a time, and once every one said yes
 *  discards their changes, then closes `dialog`, so its close listeners see
 *  the form discarded. A reset a listener cancels keeps it open. */
function askThenClose(dialog: HTMLDialogElement, askers: readonly Asker[], value?: string): void {
  if (asking.has(dialog)) {
    return;
  }
  asking.add(dialog);
  void askThenDrop(askers).then((go) => {
    asking.delete(dialog);
    if (go) {
      requestClose(dialog, value);
    }
  });
}

/** The close requests the library sends, past the holds and guards, since
 *  they have answered. */
const sent = new WeakSet<Event>();

/** Sends `dialog` a cancelable `cancel`, as the engine does for Escape;
 *  false when a listener prevented it. */
function cancelled(dialog: HTMLDialogElement): boolean {
  const request = new Event("cancel", { cancelable: true });
  sent.add(request);
  return dialog.dispatchEvent(request);
}

/** Closes `dialog` for a close path the library runs, with `value` as its
 *  result, or keeping `returnValue` with none. A dialog marked
 *  `data-cp-own-close` gets a cancelable `cancel` first, as the engine sends
 *  for Escape, and closes only if no listener prevented it. */
function requestClose(dialog: HTMLDialogElement, value?: string): void {
  // A guard's question can outlast the dialog; the engine sends no cancel to
  // a closed one.
  if (!dialog.open || dialog.hasAttribute(LEAVING)) {
    return;
  }
  if (dialog.hasAttribute(OWN_CLOSE) && !cancelled(dialog)) {
    return;
  }
  closeDialog(dialog, value);
}

/** The guards' questions for `dialog` while a close would drop a change;
 *  empty when none would. */
const waitingAskers = (dialog: HTMLDialogElement): readonly Asker[] =>
  askersOf(dialog).filter((a) => a.waiting());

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

function listen(signal: AbortSignal): void {
  const on = { capture: true, signal };
  measureScrollbar();
  addEventListener("resize", measureScrollbar, { signal });
  signal.addEventListener(
    "abort",
    () => {
      document.documentElement.style.removeProperty("--cp-scrollbar-w");
    },
    { once: true },
  );
  // The dialog a person asked to close, by an Escape or a press outside it,
  // for the cancel the engine sends next: any other cancel, such as a page's
  // requestClose(value), carries the page's value, which the engine keeps.
  let escaped: HTMLDialogElement | null = null;
  let startedOutside: HTMLDialogElement | null = null;

  document.addEventListener(
    "pointerdown",
    (e) => {
      const d = dialogOf(e);
      startedOutside = d !== null && outside(d, e) ? d : null;
    },
    on,
  );
  document.addEventListener(
    "click",
    (e) => {
      const d = dialogOf(e);
      const from = startedOutside;
      startedOutside = null;
      // The press must start and end outside, so a drag out of a field
      // closes nothing.
      if (d === null || d !== from || !outside(d, e)) {
        return;
      }
      if (isHeld(d)) {
        refuseHeld(d);
        return;
      }
      if (d.hasAttribute(KEEP)) {
        if (holdsChanges(d)) {
          refuse(d, KEPT);
        } else {
          requestClose(d);
        }
        return;
      }
      if (d.getAttribute("closedby") === "any" && !nativeClosedBy()) {
        const a = waitingAskers(d);
        if (a.length === 0) {
          requestClose(d);
        } else {
          askThenClose(d, a);
        }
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
  // the key, such as a combobox closing its list, keeps it. The cancel below
  // covers light dismiss and other close requests.
  document.addEventListener(
    "keydown",
    (e) => {
      const t = e.target;
      const d = e.key === "Escape" && t instanceof Element ? t.closest("dialog") : null;
      if (!(d instanceof HTMLDialogElement) || !d.open || e.defaultPrevented) {
        return;
      }
      const a = waitingAskers(d);
      if (isHeld(d)) {
        e.preventDefault();
        refuseHeld(d);
      } else if (a.length > 0) {
        e.preventDefault();
        askThenClose(d, a);
      } else {
        // Every engine sends Escape's cancel within the key's task.
        escaped = d;
        setTimeout(() => {
          if (escaped === d) {
            escaped = null;
          }
        });
      }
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
      const asked = escaped === d || startedOutside === d;
      if (asked) {
        escaped = null;
        // The press is answered here, so its click asks nothing again.
        startedOutside = null;
      }
      const a = waitingAskers(d);
      if (isHeld(d)) {
        e.preventDefault();
        refuseHeld(d);
      } else if (a.length > 0) {
        e.preventDefault();
        askThenClose(d, a);
      } else if (asked && e.cancelable) {
        // A person's close is the library's: for the exit where the engine
        // drops the dialog at once, and for the kept returnValue where
        // Chromium's Escape writes "" (the standard closes with null:
        // https://html.spec.whatwg.org/multipage/interactive-elements.html#close-the-dialog).
        // The page's listeners get the cancel again, which they can refuse.
        e.preventDefault();
        e.stopImmediatePropagation();
        if (cancelled(d)) {
          closeDialog(d);
        }
      }
    },
    on,
  );
  // A close command on a guarded dialog asks first. A close command or a
  // dialog form's submit goes through requestClose where the dialog owns
  // its close, or where the engine cannot animate the exit in CSS, since it
  // would end the dialog at once there.
  document.addEventListener(
    "command",
    (e) => {
      const d = dialogOf(e);
      const { command, source } = e as Event & { command?: string; source?: Element | null };
      if (d === null || command !== "close") {
        return;
      }
      // A button's optional value: https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#concept-fe-optional-value
      const value =
        source instanceof HTMLButtonElement && source.hasAttribute("value")
          ? source.value
          : undefined;
      const a = waitingAskers(d);
      if (a.length > 0) {
        e.preventDefault();
        askThenClose(d, a, value);
      } else if (d.hasAttribute(OWN_CLOSE) || !cssExit()) {
        e.preventDefault();
        requestClose(d, value);
      }
    },
    on,
  );
  document.addEventListener(
    "submit",
    (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) {
        return;
      }
      const by = e.submitter;
      const submitter =
        by instanceof HTMLButtonElement || by instanceof HTMLInputElement ? by : null;
      // As form submission reads them: https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#concept-form-submit
      const method =
        submitter?.hasAttribute("formmethod") === true ? submitter.formMethod : form.method;
      if (
        method !== "dialog" ||
        (submitter instanceof HTMLInputElement && submitter.type === "image")
      ) {
        return;
      }
      const d = form.closest("dialog");
      if (
        d instanceof HTMLDialogElement &&
        d.classList.contains("cp-dialog") &&
        (d.hasAttribute(OWN_CLOSE) || !cssExit())
      ) {
        e.preventDefault();
        requestClose(d, submitter?.hasAttribute("value") === true ? submitter.value : undefined);
      }
    },
    on,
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
