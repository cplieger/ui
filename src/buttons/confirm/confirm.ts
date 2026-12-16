/**
 * confirm.ts — `enhanceConfirm()` turns a button into one that confirms its
 * own action in place: it turns busy while the work runs, then green with a
 * check and its done words, then back to rest by itself. Save, Grab and a
 * confirmed Delete all run this cycle. One run goes at a time; a press
 * during the done state ends it and starts the next run.
 * @module
 */

import { withAsyncFeedback, type AsyncStatus } from "@cplieger/reactive/dom";

import { copyInlineStyle } from "../../core/inline-style/inline-style.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { roll, rollText } from "../../core/roll/roll.js";

/** How the button's width follows its words. */
export type ConfirmWidth = "glide" | "fixed";

export interface ConfirmOptions {
  /** The words while the work runs, such as "Saving…". */
  readonly busy: string;
  /** The words once it is done, such as "Saved", or false for a button
   *  whose success replaces it, such as Create in a dialog that then shows
   *  what it made: it goes from busy straight back to rest. */
  readonly done: string | false;
  /**
   * `"glide"`: the button glides to each word's width. `"fixed"`: it holds
   * its widest state's width, icon and words, from the moment it is
   * enhanced, each state's content centred in it, so nothing beside it
   * moves. Default: `"fixed"` inside `.cp-split` and a table's actions
   * cell, else `"glide"`.
   */
  readonly width?: ConfirmWidth;
  /** Runs each time the button is back at rest after a run, whether its
   *  done state ran out, its work failed or `signal` ended it. A run started
   *  during the done state goes on without a rest, so this waits for it. */
  readonly onRest?: () => void;
  /** Ends the cycle, puts the button back at rest, and takes back the
   *  width mark and the fixed width's faces. */
  readonly signal?: AbortSignal;
}

export interface Confirm {
  /**
   * Runs `work` through `@cplieger/reactive/dom`'s `withAsyncFeedback`
   * cycle, which writes `data-async-status` and `aria-busy`. Resolves true
   * once `work` succeeded, after any busy hold. Resolves false, without
   * calling `work`, while pending or busy or after `signal` aborts. A run
   * in the done state ends it and starts at once; a rejection passes through.
   */
  run(work: () => Promise<unknown>): Promise<boolean>;
  /** Sets the words the button rests on, such as "Retry" after work that
   *  failed: rolled to at once at rest, else as the cycle ends. */
  setRest(text: string): void;
}

const STATUS = "data-async-status";
const record = instances();

/** One state's icon and words, as css/system lays them in a fixed
 *  button's hidden cell. The words are generated content, so the button's
 *  text is only the words it shows. */
function face(button: HTMLElement, icon: string, text: string): HTMLElement {
  const f = document.createElement("span");
  const shown = button.querySelector<HTMLElement>(`:scope > .cp-icon${icon}`);
  if (shown !== null) {
    const copy = document.createElement("span");
    copy.className = shown.className;
    for (const name of ["cpIcon", "cpIconSize"]) {
      const value = shown.dataset[name];
      if (value !== undefined) {
        copy.dataset[name] = value;
      }
    }
    copyInlineStyle(shown, copy);
    f.append(copy);
  }
  f.dataset["words"] = text;
  return f;
}

/**
 * `button` holds a `.cp-roll` with its words at rest and, after its icon at
 * rest, two `.cp-icon`s marked `data-part="busy"` (the spinner-arc) and
 * `data-part="done"` (the check). Throws a TypeError without the
 * `.cp-roll`. A second call on the same button replaces the first.
 */
export function enhanceConfirm(button: HTMLButtonElement, options: ConfirmOptions): Confirm {
  const words = button.querySelector<HTMLElement>(".cp-roll");
  if (words === null) {
    throw new TypeError("enhanceConfirm: the button has no .cp-roll");
  }
  const { busy, done, onRest } = options;
  const signal = record.replace(button, options.signal);
  if (signal === null) {
    return { run: () => Promise.resolve(false), setRest: () => undefined };
  }
  const width: ConfirmWidth =
    options.width ??
    (button.closest('.cp-split, [data-col="actions"]') !== null ? "fixed" : "glide");
  const mark = button.getAttribute("data-cp-confirm");
  button.setAttribute("data-cp-confirm", width);

  let rest = rollText(words);
  // A press during the done state ends it with a rest draw and starts at
  // once, so that one draw neither rolls back nor counts as a rest; the
  // next run's own rest, even one its work causes at once, draws.
  let restarting = false;

  // The browser lays a fixed button's width out from its faces, so a late
  // web font, zoom or text spacing changes it with nothing measured here.
  const faces = width === "fixed" ? document.createElement("span") : null;
  const lay = (): void => {
    faces?.replaceChildren(
      face(button, ":not([data-part])", rest),
      face(button, '[data-part="busy"]', busy),
      ...(done === false ? [] : [face(button, '[data-part="done"]', done)]),
    );
  };
  if (faces !== null) {
    faces.className = "cp-roll";
    faces.dataset["part"] = "faces";
    faces.setAttribute("aria-hidden", "true");
    button.append(faces);
    lay();
  }

  const draw = (status: AsyncStatus): void => {
    if (status === "busy") {
      roll(words, busy);
    } else if (status === "success" && done !== false) {
      roll(words, done);
    } else if (status === "rest" && restarting) {
      restarting = false;
    } else if (status === "rest") {
      roll(words, rest, { down: true });
      onRest?.();
    }
  };
  const feedback = { draw, signal, ...(done === false ? { successHold: 0 } : {}) };

  // The cycle's own listener ends a run under way; this one takes back
  // what the call wrote on the button.
  signal.addEventListener(
    "abort",
    () => {
      faces?.remove();
      if (mark === null) {
        button.removeAttribute("data-cp-confirm");
      } else {
        button.setAttribute("data-cp-confirm", mark);
      }
    },
    { once: true },
  );

  return {
    run(work) {
      const status = button.getAttribute(STATUS);
      if (status === null) {
        // Read at rest: "Grab 3" follows a selection, and done shows the done words.
        rest = rollText(words);
        lay();
      }
      restarting = status === "success";
      const ran = withAsyncFeedback(button, work, feedback);
      restarting = false;
      return ran;
    },
    setRest(text) {
      rest = text;
      lay();
      if (!button.hasAttribute(STATUS)) {
        roll(words, text);
      }
    },
  };
}
