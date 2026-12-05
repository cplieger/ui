/**
 * outcome.ts — `enhanceOutcome()` runs a row's action, such as Download,
 * and settles its cell into the result: a link to what it made, or the
 * failure above Retry.
 * @module
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { glyph, toneGlyph } from "../../foundations/icons/glyph.js";
import { announce } from "../announce/announce.js";

/** What the action made: a link to it and its words, such as
 *  "Downloaded · Pinned". */
export interface OutcomeResult {
  readonly href: string;
  readonly words: string;
}

export interface OutcomeWords {
  /** The button's words while the action runs, such as "Downloading…". */
  readonly busy: string;
  /** Said politely once the action succeeded. Default the result's words. */
  readonly said?: (result: OutcomeResult) => string;
  /** The failure's sentence. Default what `run` rejected with, when it is
   *  an Error with a message, else "The action failed." */
  readonly failed?: (reason: unknown) => string;
  /** Said assertively once the action failed, such as "Download failed: the
   *  provider timed out." Default the failure's sentence. */
  readonly failedSaid?: (reason: unknown) => string;
  /** Retry's words. Default "Retry". */
  readonly retry?: string;
}

export interface OutcomeOptions {
  /** Runs the action. Its signal aborts with the module's. */
  readonly run: (signal: AbortSignal) => Promise<OutcomeResult>;
  readonly words: OutcomeWords;
  /** Whether Retry may follow what `run` rejected with. A failure it answers
   *  false for is final: its sentence stays with no Retry. Default true. */
  readonly retryable?: (reason: unknown) => boolean;
  /** Ends the wiring and any action under way, which then writes nothing. */
  readonly signal?: AbortSignal;
}

const sentenceOf = (reason: unknown): string =>
  reason instanceof Error && reason.message !== "" ? reason.message : "The action failed.";

let failures = 0;

/**
 * Wires `button`, a row's action holding a `.cp-roll` with its words and
 * its `spinner-arc` busy span, inside the `.cp-outcome` that is its cell's
 * content. A press runs `run` through the button's busy cycle, then shows
 * the result in that `.cp-outcome`: the link, the failure above Retry, or a
 * final failure alone. Throws a TypeError without the `.cp-roll`, or when
 * its parent is not a `.cp-outcome`.
 */
export function enhanceOutcome(button: HTMLButtonElement, options: OutcomeOptions): void {
  if (button.querySelector(".cp-roll") === null) {
    throw new TypeError("enhanceOutcome: the button has no .cp-roll");
  }
  const outcome = button.parentElement;
  if (outcome?.classList.contains("cp-outcome") !== true) {
    throw new TypeError(
      'enhanceOutcome: the button must sit in a <span class="cp-outcome"> that is its cell\'s content',
    );
  }
  const { words } = options;
  const life = new AbortController();
  whenAborted(options.signal, () => {
    life.abort();
  });

  // Retry is made and laid out now, hidden, and a control that leaves stays
  // hidden in place: the cell then holds the width of every button state
  // from the start, so no column beside it moves (css/system draws it).
  const retry = document.createElement("button");
  retry.className = "cp-button";
  retry.dataset["size"] = "sm";
  retry.type = "button";
  retry.inert = true;
  const roll = document.createElement("span");
  roll.className = "cp-roll";
  roll.textContent = words.retry ?? "Retry";
  retry.append(glyph("refresh-cw"), glyph("spinner-arc", "busy"), roll);
  outcome.append(retry);

  const state = document.createElement("span");
  state.className = "cp-state";
  state.dataset["cpState"] = "failed";
  state.id = `cp-outcome-failed-${String(++failures)}`;
  let link: HTMLAnchorElement | undefined;

  // Focus follows only when it was in the cell, or had dropped to the page;
  // a reader who moved on keeps their place. Answers whether focus landed:
  // a hidden row refuses it.
  const settle = (to: HTMLElement): boolean => {
    const follow =
      outcome.contains(document.activeElement) || document.activeElement === document.body;
    for (const control of [button, retry]) {
      control.inert = control !== to;
    }
    if (follow) {
      to.focus();
    }
    return document.activeElement === to;
  };

  const succeed = (result: OutcomeResult): void => {
    link = document.createElement("a");
    link.href = result.href;
    link.append(glyph(toneGlyph("success")), result.words);
    state.remove();
    retry.removeAttribute("aria-describedby");
    outcome.append(link);
    settle(link);
    announce(
      safely(
        () => words.said?.(result) ?? result.words,
        () => result.words,
      ),
    );
  };

  const fail = (reason: unknown): void => {
    const sentence = safely(
      () => words.failed?.(reason) ?? sentenceOf(reason),
      () => sentenceOf(reason),
    );
    state.textContent = sentence;
    outcome.prepend(state);
    const final = !safely(
      () => options.retryable?.(reason) ?? true,
      () => true,
    );
    if (final) {
      // With no control left on show, the sentence holds focus in the cell,
      // and moving focus to it says it, so it is not announced as well.
      state.tabIndex = -1;
      retry.removeAttribute("aria-describedby");
      if (settle(state)) {
        return;
      }
    } else {
      retry.setAttribute("aria-describedby", state.id);
      settle(retry);
    }
    announce(
      safely(
        () => words.failedSaid?.(reason) ?? sentence,
        () => sentence,
      ),
      "assertive",
    );
  };

  for (const control of [button, retry]) {
    // Fixed whatever the cell: the hold must not depend on where the button
    // was when it was enhanced.
    const cycle = enhanceConfirm(control, {
      busy: words.busy,
      done: false,
      width: "fixed",
      signal: life.signal,
    });
    let result: OutcomeResult | undefined;
    control.addEventListener(
      "click",
      () => {
        if (control.inert || link !== undefined) {
          return;
        }
        cycle
          .run(async () => {
            result = await options.run(life.signal);
          })
          .then(
            (ran) => {
              if (ran && result !== undefined && !life.signal.aborted) {
                succeed(result);
              }
            },
            (reason: unknown) => {
              if (!life.signal.aborted) {
                fail(reason);
              }
            },
          );
      },
      until(life.signal),
    );
  }
}
