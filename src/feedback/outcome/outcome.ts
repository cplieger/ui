/**
 * outcome.ts — `enhanceOutcome()` runs a row's action, such as Download,
 * and settles its cell into the result: a link to what it made, or the
 * failure above Retry. While the app's own record says the act was sent and
 * nothing shows it yet, the cell holds a waiting line instead.
 * @module
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { date } from "../../core/format/format.js";
import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { glyph, toneGlyph } from "../../foundations/icons/glyph.js";
import { announce, type Politeness } from "../announce/announce.js";

/** What the action made: a link to it and its words, such as
 *  "Downloaded · Pinned". */
export interface OutcomeResult {
  readonly href: string;
  readonly words: string;
}

/** An act the app sent whose answer it has not seen, from its own record of
 *  the act, so every tab and a reload draw the same line. */
export interface OutcomeWait {
  /** What was pressed, such as "Re-run". */
  readonly act: string;
  /** Who pressed it, such as "you". */
  readonly by: string;
  readonly since: Date;
  /** What the app is waiting to see, such as "GitHub to show it". */
  readonly waitingFor: string;
  readonly nextCheck?: Date;
  /** The app's bound has passed with nothing seen: the line turns neutral
   *  and the act is offered again, since the first press may still take
   *  effect. */
  readonly overdue?: boolean;
}

/** A press refused with `action_unresolved`: the act's first press has
 *  not been seen to land, so this one was not sent. */
export interface OutcomeUnresolved {
  /** What `run` rejected with, or what the app passed to `fail`. */
  readonly reason: unknown;
  /** When the first press was sent: the refusal's `detail.since`. */
  readonly since?: Date;
  /** When the block ends and a press is sent again: now plus the
   *  refusal's `retryAfterMs`. */
  readonly boundEnds?: Date;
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
  /** The waiting line. Default "Re-run sent at 2:02 PM by you. Waiting for
   *  GitHub to show it · next check 2:04 PM". */
  readonly waiting?: (facts: OutcomeWait) => string;
  /** The line past the bound. Default "Re-run sent at 2:02 PM by you. Not
   *  shown yet, and it may still take effect." */
  readonly overdue?: (facts: OutcomeWait) => string;
  /** The line for a refused press. Default "Not sent again: the first
   *  press, at 2:02 PM, is still on its way · can be sent again after
   *  2:32 PM", or "Not sent again: Re-run from 2:02 PM is still on its way.
   *  Waiting for GitHub to show it" once a `wait` gave the facts. */
  readonly notSent?: (refused: OutcomeUnresolved) => string;
  /** The act offered again past the bound, such as "Re-run again". Default
   *  the button itself. */
  readonly again?: string;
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

/** The cell, moved by the app from its own record of the act. Each call
 *  drops the answer of a press under way. After `signal` ends, nothing. */
export interface Outcome {
  /** Shows the waiting line, or the line past the bound. Throws Intl's
   *  RangeError for an invalid date its default words write, and then
   *  changes nothing. */
  wait(facts: OutcomeWait): void;
  /** Puts the act back at rest, its button on show, and says nothing. */
  rest(): void;
  succeed(result: OutcomeResult): void;
  /** Shows the failure, or the refused press's line for an
   *  `action_unresolved` reason. */
  fail(reason: unknown): void;
}

const sentenceOf = (reason: unknown): string =>
  reason instanceof Error && reason.message !== "" ? reason.message : "The action failed.";

const near = (at: Date): string => date(at, "near");
const nextOf = (at: Date | undefined): string =>
  at === undefined ? "" : ` · next check ${near(at)}`;

const waitingWords = (f: OutcomeWait): string =>
  `${f.act} sent at ${near(f.since)} by ${f.by}. Waiting for ${f.waitingFor}${nextOf(f.nextCheck)}`;
const overdueWords = (f: OutcomeWait): string =>
  `${f.act} sent at ${near(f.since)} by ${f.by}. Not shown yet, and it may still take effect.`;
const notSentWords = (
  { since, boundEnds }: OutcomeUnresolved,
  known: OutcomeWait | undefined,
): string => {
  const sendable = boundEnds === undefined ? "" : ` · can be sent again after ${near(boundEnds)}`;
  if (known === undefined) {
    return `Not sent again: the first press${since === undefined ? "" : `, at ${near(since)},`} is still on its way${sendable}`;
  }
  const first = since ?? dateAt(known.since.getTime());
  return `Not sent again: ${known.act}${first === undefined ? "" : ` from ${near(first)}`} is still on its way. Waiting for ${known.waitingFor}${sendable}`;
};

// RFC 3339 as the server writes it, cut to the milliseconds a Date holds:
// Date.parse of more fraction digits is implementation-defined.
const INSTANT = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:(\.\d{1,3})\d*)?(Z|[+-]\d\d:\d\d)$/;

const dateAt = (ms: number): Date | undefined => {
  const at = new Date(ms);
  return Number.isNaN(at.getTime()) ? undefined : at;
};

/** `reason` read as httpwire's `action_unresolved` refusal, whatever
 *  carries its `code`, `detail.since` and `retryAfterMs`. */
function unresolvedOf(reason: unknown): OutcomeUnresolved | undefined {
  if (typeof reason !== "object" || reason === null || !("code" in reason)) {
    return undefined;
  }
  if (reason.code !== "action_unresolved") {
    return undefined;
  }
  const detail = "detail" in reason ? reason.detail : undefined;
  const raw = typeof detail === "object" && detail !== null && "since" in detail && detail.since;
  const since =
    typeof raw === "string" && INSTANT.test(raw)
      ? dateAt(Date.parse(raw.replace(INSTANT, "$1$2$3")))
      : undefined;
  const ms = "retryAfterMs" in reason ? reason.retryAfterMs : undefined;
  const boundEnds = typeof ms === "number" && ms >= 0 ? dateAt(Date.now() + ms) : undefined;
  return { reason, ...(since && { since }), ...(boundEnds && { boundEnds }) };
}

let lines = 0;

/**
 * Wires `button`, a row's action holding a `.cp-roll` and its `spinner-arc`
 * busy span, in the `.cp-outcome` that is its cell's content. A press runs
 * `run` through the button's busy cycle, then shows the link, the failure
 * above Retry, a final failure alone, or an `action_unresolved` refusal's
 * not-sent line. Answers the handle the app moves the cell with. Throws a
 * TypeError without the `.cp-roll`, or outside a `.cp-outcome`.
 */
export function enhanceOutcome(button: HTMLButtonElement, options: OutcomeOptions): Outcome {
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

  // Every control is made and laid out now, hidden, and a control that
  // leaves stays hidden in place: the cell then holds the width of every
  // button state from the start, so no column beside it moves (css/system
  // draws it).
  const control = (text: string, icon: Node | null): HTMLButtonElement => {
    const made = document.createElement("button");
    made.className = "cp-button";
    made.dataset["size"] = "sm";
    made.type = "button";
    made.inert = true;
    const roll = document.createElement("span");
    roll.className = "cp-roll";
    roll.textContent = text;
    made.append(...(icon === null ? [] : [icon]), glyph("spinner-arc", "busy"), roll);
    outcome.append(made);
    return made;
  };
  const again =
    words.again === undefined
      ? button
      : control(
          words.again,
          button.querySelector(":scope > .cp-icon:not([data-part])")?.cloneNode(true) ?? null,
        );
  const retry = control(words.retry ?? "Retry", glyph("refresh-cw"));
  const controls = again === button ? [button, retry] : [button, again, retry];

  const state = document.createElement("span");
  state.className = "cp-state";
  state.id = `cp-outcome-state-${String(++lines)}`;
  let link: HTMLAnchorElement | undefined;
  // Bumped by each call on the handle: a press answers only while it is
  // the one it started under.
  let moved = 0;
  // Set by each way in before it writes: a press's answer, or the app.
  let pressed = false;
  // The line on show, so each kind is said once though two share a tone.
  let held: "waiting" | "overdue" | "notSent" | undefined;
  // The last facts `wait` gave, which name the act in the not-sent line.
  let known: OutcomeWait | undefined;

  // Focus follows only when it was in the cell, or had dropped to the page
  // under a press; a reader who moved on keeps their place, and a line the
  // app draws on load takes no focus. Answers whether focus landed: a hidden
  // row refuses it. What leaves the cell is removed after it, since removing
  // a focused node drops focus to the page.
  const settle = (to: HTMLElement): boolean => {
    const follow =
      outcome.contains(document.activeElement) ||
      (pressed && document.activeElement === document.body);
    for (const c of controls) {
      c.inert = c !== to;
      c.removeAttribute("aria-describedby");
    }
    if (follow) {
      to.focus();
    }
    return document.activeElement === to;
  };

  const succeed = (result: OutcomeResult): void => {
    const left = link;
    link = document.createElement("a");
    link.href = result.href;
    link.append(glyph(toneGlyph("success")), result.words);
    outcome.append(link);
    settle(link);
    left?.remove();
    state.remove();
    announce(
      safely(
        () => words.said?.(result) ?? result.words,
        () => result.words,
      ),
    );
  };

  // The line above `offer`, or alone in the button's place. With no control
  // left on show it holds focus in the cell, and moving focus to it says
  // it, so `said` is not announced as well; new words on a line that
  // already had focus are not said by focus.
  const show = (
    tone: string,
    text: string,
    offer: HTMLButtonElement | undefined,
    said: string | undefined,
    politeness: Politeness = "polite",
  ): void => {
    held = undefined;
    state.dataset["cpState"] = tone;
    state.textContent = text;
    // Re-seating a focused line would blur it.
    if (state.parentElement !== outcome) {
      outcome.prepend(state);
    }
    if (offer === undefined) {
      state.tabIndex = -1;
    } else {
      state.removeAttribute("tabindex");
    }
    const there = document.activeElement === state;
    const focused = settle(offer ?? state);
    link?.remove();
    link = undefined;
    offer?.setAttribute("aria-describedby", state.id);
    if (said !== undefined && !(focused && offer === undefined && !there)) {
      announce(said, politeness);
    }
  };

  // A line is said once, when its kind appears; later words of the same
  // kind, such as the next check moving, are written silently.
  const hold = (
    kind: "waiting" | "overdue" | "notSent",
    text: string,
    offer?: HTMLButtonElement,
  ): void => {
    const shown = held === kind && state.parentElement === outcome;
    show(kind === "overdue" ? "idle" : "busy", text, offer, shown ? undefined : text);
    held = kind;
  };

  const fail = (reason: unknown): void => {
    const refused = unresolvedOf(reason);
    if (refused !== undefined) {
      hold(
        "notSent",
        safely(
          () => words.notSent?.(refused) ?? notSentWords(refused, known),
          () => notSentWords(refused, known),
        ),
      );
      return;
    }
    const sentence = safely(
      () => words.failed?.(reason) ?? sentenceOf(reason),
      () => sentenceOf(reason),
    );
    const final = !safely(
      () => options.retryable?.(reason) ?? true,
      () => true,
    );
    show(
      "failed",
      sentence,
      final ? undefined : retry,
      safely(
        () => words.failedSaid?.(reason) ?? sentence,
        () => sentence,
      ),
      "assertive",
    );
  };

  for (const c of controls) {
    // Fixed whatever the cell: the hold must not depend on where the button
    // was when it was enhanced.
    const cycle = enhanceConfirm(c, {
      busy: words.busy,
      done: false,
      width: "fixed",
      signal: life.signal,
    });
    let result: OutcomeResult | undefined;
    c.addEventListener(
      "click",
      () => {
        if (c.inert || link !== undefined) {
          return;
        }
        const at = moved;
        const current = (): boolean => at === moved && !life.signal.aborted;
        cycle
          .run(async () => {
            result = await options.run(life.signal);
          })
          .then(
            (ran) => {
              if (ran && result !== undefined && current()) {
                pressed = true;
                succeed(result);
              }
            },
            (reason: unknown) => {
              if (current()) {
                pressed = true;
                fail(reason);
              }
            },
          );
      },
      until(life.signal),
    );
  }

  const move = (to: () => void): void => {
    if (!life.signal.aborted) {
      moved++;
      pressed = false;
      to();
    }
  };
  return {
    wait: (facts) => {
      if (life.signal.aborted) {
        return;
      }
      const overdue = facts.overdue === true;
      const fallback = (): string => (overdue ? overdueWords(facts) : waitingWords(facts));
      const own = overdue ? words.overdue : words.waiting;
      const text = own === undefined ? fallback() : safely(() => own(facts), fallback);
      move(() => {
        known = facts;
        hold(overdue ? "overdue" : "waiting", text, overdue ? again : undefined);
      });
    },
    rest: () => {
      move(() => {
        known = undefined;
        settle(button);
        link?.remove();
        link = undefined;
        state.remove();
      });
    },
    succeed: (result) => {
      move(() => {
        succeed(result);
      });
    },
    fail: (reason) => {
      move(() => {
        fail(reason);
      });
    },
  };
}
