/**
 * dialog.ts — what a native `<dialog class="cp-dialog">` lacks in some
 * engines: a press outside closing a `closedby="any"` dialog, a shake in
 * place of closing for `data-keep-typed` or `holdDialog`, said to a screen
 * reader, and the question `./form`'s unsaved-changes guard asks before a
 * close drops a change.
 * @module
 */

import { shared } from "../../core/lifetime/lifetime.js";
import { dialogOpening, endOpening } from "../../core/top-modal/top-modal.js";
import { announce } from "../../feedback/announce/announce.js";
import { changesIn } from "../../forms/form/changed.js";
import { askThenDrop, askersOf } from "./asker.js";

export interface DialogOptions {
  /** Ends this call's hold on the listeners. Default: none, held for the
   *  page's life. */
  readonly signal?: AbortSignal;
}

const KEEP = "data-keep-typed";
const REFUSED = "data-cp-refused";
/** On a dialog whose own script decides whether a close request closes it,
 *  such as a detail sheet whose route decides. */
const OWN_CLOSE = "data-cp-own-close";
/** Turns the stylesheet's transitions off while a dialog drawn in place
 *  closes: they are its exit from the top layer, which it never entered. */
const SHUT = "data-cp-shut";
/** On a dialog @cplieger/reactive/router binds: while it runs with a
 *  confirmLeave, marking <html data-router-links>, its cancel listener takes
 *  the cancel `finish` sends and asks before closing. */
const ROUTED = "data-router-dialog";
const routed = (dialog: HTMLDialogElement): boolean =>
  dialog.hasAttribute(ROUTED) && document.documentElement.hasAttribute("data-router-links");
const KEPT = "Your changes are still here. Save them, or cancel to drop them.";

const nativeClosedBy = (): boolean => "closedBy" in HTMLDialogElement.prototype;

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
  if (!dialog.open) {
    return;
  }
  if ((CANCELS.has(how) || dialog.hasAttribute(OWN_CLOSE)) && !cancelled(dialog)) {
    return;
  }
  closeDialog(dialog, value);
}

/** Whether a hold, typed changes or a guard took the close: a hold refuses
 *  it unless the person chose it, typed changes refuse a press outside a
 *  `data-keep-typed` dialog, and a guard asks first, except for a submit or
 *  on a routed dialog, then lets `finish` close it on a yes. */
function stopped(dialog: HTMLDialogElement, how: Source, value: string | undefined): boolean {
  if (isHeld(dialog) && how !== "close" && how !== "submit") {
    refuseHeld(dialog);
    return true;
  }
  if (how === "outside" && dialog.hasAttribute(KEEP) && holdsChanges(dialog)) {
    refuse(dialog, KEPT);
    return true;
  }
  const askers = how === "submit" || routed(dialog) ? [] : askersOf(dialog);
  if (!askers.some((a) => a.waiting())) {
    return false;
  }
  // Every yes discards its form before the close, so close listeners see
  // the form discarded, and a reset a listener cancels keeps it open.
  const opening = dialogOpening(dialog);
  void askThenDrop(askers).then((go) => {
    if (go && opening.live()) {
      finish(dialog, how, value);
    }
  });
  return true;
}

/**
 * Every close the library runs, in one order: a closed dialog is left
 * alone, then `stopped`, then `finish` with `value` as the result, or
 * keeping `returnValue` with none. False only for an `engine` close nothing
 * stopped, which the engine itself closes.
 */
function runClose(dialog: HTMLDialogElement, how: Source, value?: string): boolean {
  if (!dialog.open) {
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

/**
 * Closes `dialog` at once with `value` as its `returnValue`, ending its
 * opening; a closed dialog is left alone. dialog.css plays the exit where
 * the engine animates `overlay`; elsewhere the dialog closes with none. A
 * dialog drawn in place, opened without showModal(), has no exit.
 */
export function closeDialog(dialog: HTMLDialogElement, value?: string): void {
  endOpening(dialog);
  if (dialog.open && !dialog.matches(":modal")) {
    dialog.setAttribute(SHUT, "");
    dialog.close(value);
    // The closed style is computed while the transitions are off, so none
    // starts once they are back.
    dialog.getBoundingClientRect();
    dialog.removeAttribute(SHUT);
    return;
  }
  dialog.close(value);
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
      if (
        d.hasAttribute(KEEP) ||
        (d.getAttribute("closedby")?.toLowerCase() === "any" && !nativeClosedBy())
      ) {
        runClose(d, "outside");
      }
    },
    on,
  );
  // Any close of a dialog drawn in place, a form's submit or dialog.close()
  // included, runs with the transitions off; they come back once it closed.
  document.addEventListener(
    "beforetoggle",
    (e) => {
      const d = dialogOf(e);
      if (d === null) {
        return;
      }
      if (e.newState === "closed" && !d.matches(":modal")) {
        d.setAttribute(SHUT, "");
      } else {
        d.removeAttribute(SHUT);
      }
    },
    on,
  );
  document.addEventListener(
    "toggle",
    (e) => {
      dialogOf(e)?.removeAttribute(SHUT);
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
  // Escape on a held or guarded dialog, or a routed one holding changes, is
  // stopped before the engine turns it into a close request, in the bubble
  // phase, so a field inside that took the key, such as a combobox closing
  // its list, keeps it; a cancel cannot stop a second Escape with no
  // activation between
  // (https://html.spec.whatwg.org/multipage/interaction.html#close-requests),
  // so a routed one's router gets `finish`'s cancel instead.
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
      if (
        routed(d) &&
        holdsChanges(d) &&
        d.matches(":modal") &&
        d.getAttribute("closedby")?.toLowerCase() !== "none"
      ) {
        e.preventDefault();
        finish(d, "escape", undefined);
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
      // A page's listener that refused the cancel first keeps the dialog open.
      if (d === null || sent.has(e) || e.defaultPrevented) {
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
  // ones included, which is when form submission reads the method and the
  // result: one that prevents it keeps the dialog open, as the engine does,
  // and one that changes the method or the submitter's value is obeyed. A
  // submitter's own value the engines all give, so that close is left to
  // the engine, which also hears a listener added while the submit runs.
  document.addEventListener(
    "submit",
    (e) => {
      const form = e.target;
      if (e.defaultPrevented || !(form instanceof HTMLFormElement)) {
        return;
      }
      afterPage(e, window, () => {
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
          if (!d.hasAttribute(OWN_CLOSE)) {
            return;
          }
          value = submitter.value;
        }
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
