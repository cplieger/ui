/**
 * outcome.ts — `enhanceOutcome()` runs a row's action, such as Download,
 * and settles its cell into the result: its words, linked to what it made
 * and followed by Undo where the app can take it back, or the failure
 * above Retry. While the app's own record says the act was sent and
 * nothing shows it yet, the cell holds a waiting line instead.
 * @module
 */

import { parseInstant } from "@cplieger/httpwire";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { date } from "../../core/format/format.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { safeHref } from "../../core/href/href.js";
import { instances, until, whenAborted } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
import { setAttr } from "../../core/tree/tree.js";
import { glyph, toneGlyph } from "../../foundations/icons/glyph.js";
import { announce, type Politeness } from "../announce/announce.js";

/** What the action did, in words such as "Downloaded · Pinned". */
export interface OutcomeResult {
  readonly words: string;
  /** Links the words to what the action made. Without it they are plain
   *  text in the success tone. */
  readonly href?: string;
  /** Takes the action back, such as unmuting. The cell offers a quiet Undo
   *  after the words, run through its busy cycle; once it resolves, the
   *  action's button is back. Its signal aborts with the module's. A
   *  rejection's sentence shows above Undo, offered again. */
  readonly undo?: (signal: AbortSignal) => Promise<void>;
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
  /** When the app's bound ends: the cell runs `check` once then, while the
   *  line is still on show. */
  readonly boundEnds?: Date;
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
   *  Waiting for GitHub to show it · next check 2:04 PM" once a `wait` gave
   *  the facts. */
  readonly notSent?: (refused: OutcomeUnresolved) => string;
  /** The act offered again past the bound, such as "Re-run again". Default
   *  the button itself. */
  readonly again?: string;
  /** The line while the cell checks whether a press that may have run was
   *  sent. Default "Checking whether it was sent". */
  readonly checking?: string;
  /** That line once `check` failed. Default "Couldn't check whether it was
   *  sent". */
  readonly unchecked?: string;
  /** The words of the control that runs `check` again. Default "Check
   *  status". */
  readonly check?: string;
  /** Undo's words, such as "Unmute". Default "Undo". */
  readonly undo?: string;
  /** Undo's words while it runs. Default "Undoing…". */
  readonly undoing?: string;
  /** The sentence for an undo that failed, shown above Undo and said
   *  assertively. Default what `undo` rejected with, when it is an Error
   *  with a message, else "Couldn't undo. The action still holds." */
  readonly undoFailed?: (reason: unknown) => string;
}

export interface OutcomeOptions {
  /** Runs the action. Its signal aborts with the module's. */
  readonly run: (signal: AbortSignal) => Promise<OutcomeResult>;
  readonly words: OutcomeWords;
  /** Whether Retry may follow what `run` rejected with. A failure it answers
   *  false for is final: its sentence stays with no Retry. Default true. */
  readonly retryable?: (reason: unknown) => boolean;
  /** Whether what `run` rejected with means the act may have been sent,
   *  such as no answer or `outcome_unknown`: the cell then shows the
   *  checking line and runs `check`, never the failure. Default false. */
  readonly mayHaveRun?: (reason: unknown) => boolean;
  /** The app's one read of its record of the act, which it draws on the
   *  handle, `rest` for no record. The cell runs it after a press that may
   *  have run or was refused, at a bound's end and on `Outcome.check`; its
   *  signal aborts when the cell next moves. A rejection offers the control
   *  that runs it again. */
  readonly check?: (signal: AbortSignal) => Promise<void>;
  /** Runs each time a control is back at rest after a run, such as a batch
   *  bar's `sync`, which relabels its action. */
  readonly onRest?: () => void;
  /** Ends the wiring and any action under way, which then writes nothing,
   *  and takes back the controls and the line the cell made. */
  readonly signal?: AbortSignal;
}

/** The cell, moved by the app from its own record of the act. Each move ends
 *  a press under way, whose answer is then dropped, except a refusal for
 *  the act on its way on show. After `signal` ends, nothing. */
export interface Outcome {
  /** Shows the waiting line, or the line past the bound. A not-sent line
   *  on show stays, with these facts, for the same act. Throws Intl's
   *  RangeError for an invalid date its default words write, and then
   *  changes nothing. */
  wait(facts: OutcomeWait): void;
  /** Puts the act back at rest, its button on show, and says nothing. */
  rest(): void;
  succeed(result: OutcomeResult): void;
  /** Shows the failure, or the refused press's line for an
   *  `action_unresolved` reason. */
  fail(reason: unknown): void;
  /** Runs `check` while an act on its way is on show, such as when the
   *  change feed reconnects; otherwise does nothing. */
  check(): void;
}

const sentenceOf = (reason: unknown, fallback = "The action failed."): string =>
  reason instanceof Error && reason.message !== "" ? reason.message : fallback;

const UNDO_FAILED = "Couldn't undo. The action still holds.";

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
  const next = (known.nextCheck?.getTime() ?? 0) > Date.now() ? known.nextCheck : undefined;
  return `Not sent again: ${known.act}${first === undefined ? "" : ` from ${near(first)}`} is still on its way. Waiting for ${known.waitingFor}${nextOf(next)}${sendable}`;
};

/** Two waits for the same act, such as a next check moving, share it. */
const identity = (f: OutcomeWait): string => `${f.act}\n${f.by}\n${String(f.since.getTime())}`;

const dateAt = (ms: number): Date | undefined => {
  const at = new Date(ms);
  return Number.isNaN(at.getTime()) ? undefined : at;
};

const sinceOf = (text: string): Date | undefined => {
  try {
    return new Date(parseInstant(text));
  } catch {
    return undefined;
  }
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
  const since = typeof raw === "string" ? sinceOf(raw) : undefined;
  const ms = "retryAfterMs" in reason ? reason.retryAfterMs : undefined;
  const boundEnds = typeof ms === "number" && ms >= 0 ? dateAt(Date.now() + ms) : undefined;
  return { reason, ...(since && { since }), ...(boundEnds && { boundEnds }) };
}

let lines = 0;
const record = instances();

// The longest delay setTimeout holds; a longer one fires at once.
const LONGEST_MS = 2 ** 31 - 1;

type Kind = "checking" | "waiting" | "overdue" | "notSent";

/** A line of an act on its way, as the cell holds it. */
interface Held {
  readonly kind: Kind;
  readonly key: string;
  readonly text: string;
  readonly bound: Date | undefined;
}

/**
 * Wires `button`, a row's action holding a `.cp-roll` and its `spinner-arc`
 * busy span, in the `.cp-outcome` that is its cell's content. A press runs
 * `run` through the button's busy cycle, then shows its result, failure,
 * not-sent line or checking line. Answers the handle the app moves the cell
 * with. Throws a TypeError without the `.cp-roll`, or outside a `.cp-outcome`.
 * A second call on the same button replaces the first.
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
  const signal = record.replace(button, options.signal);
  if (signal === null) {
    const none = (): void => undefined;
    return { wait: none, rest: none, succeed: none, fail: none, check: none };
  }
  const life = new AbortController();
  whenAborted(signal, () => {
    life.abort();
  });
  const inert = button.inert;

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
  const checker =
    options.check === undefined
      ? undefined
      : control(words.check ?? "Check status", glyph("refresh-cw"));
  const runs = again === button ? [button, retry] : [button, again, retry];
  const controls = checker === undefined ? [...runs] : [...runs, checker];

  const state = document.createElement("span");
  state.className = "cp-state";
  state.id = `cp-outcome-state-${String(++lines)}`;
  let link: HTMLAnchorElement | undefined;
  // Made by the first result that can be taken back, and the `undo` of the
  // result on show.
  let undoer: HTMLButtonElement | undefined;
  let undoing: OutcomeResult["undo"];
  // Bumped by each call on the handle: a press answers only while it is
  // the one it started under, and `gone` ends its busy cycle.
  let moved = 0;
  let gone = Promise.withResolvers<undefined>();
  // Set by a press, and read once by the next change of the cell.
  let pressed = false;
  // The line of an act on its way on show, so each act and kind is said
  // once though a later `wait` rewrites it.
  let held: Held | undefined;
  // Whether `check` failed for the line on show, which then offers it again.
  let unanswered = false;
  // The last facts `wait` gave, which name the act in the not-sent line.
  let known: OutcomeWait | undefined;
  let refusal: OutcomeUnresolved | undefined;
  let checking: AbortController | undefined;
  let bound: ReturnType<typeof setTimeout> | undefined;

  const quiet = (): void => {
    checking?.abort();
    checking = undefined;
    clearTimeout(bound);
  };
  whenAborted(life.signal, () => {
    quiet();
    for (const c of controls) {
      if (c !== button) {
        c.remove();
      }
    }
    link?.remove();
    state.remove();
    toggleId(button, "aria-describedby", state.id, false);
    button.toggleAttribute("inert", inert);
  });

  // Focus follows only when it was in the cell, or on the page under a
  // press; a reader who moved on keeps their place, and a line the app
  // draws on load takes no focus. Read before the cell changes, since
  // hiding a focused node, or ending its tabindex, drops focus to the page.
  const owned = (): boolean => {
    const at = button.ownerDocument.activeElement;
    const own = outcome.contains(at) || (pressed && at === button.ownerDocument.body);
    pressed = false;
    return own;
  };

  // Answers whether focus moved onto `to`, which then speaks its words and
  // description. What leaves the cell is removed after this, since removing
  // a focused node drops focus to the page.
  const land = (to: HTMLElement, own: boolean, described: boolean): boolean => {
    const was = button.ownerDocument.activeElement;
    for (const c of controls) {
      toggleId(c, "aria-describedby", state.id, described && c === to, true);
      c.toggleAttribute("inert", c !== to);
    }
    if (own) {
      to.focus();
    }
    return was !== to && button.ownerDocument.activeElement === to;
  };

  const succeed = (result: OutcomeResult): void => {
    held = undefined;
    undoing = result.undo;
    const offer = result.undo === undefined ? undefined : undoControl();
    const said = safely(
      () => words.said?.(result) ?? result.words,
      () => result.words,
    );
    const href = safeHref(result.href);
    if (href === undefined) {
      show("done", result.words, offer, said);
      return;
    }
    const own = owned();
    const left = link;
    link = document.createElement("a");
    link.href = href;
    link.append(glyph(toneGlyph("success")), result.words);
    // First in the cell, so the words read before an Undo made later.
    outcome.prepend(link);
    const spoke = land(link, own, false);
    if (offer !== undefined) {
      offer.inert = false;
    }
    left?.remove();
    state.remove();
    if (!(spoke && said === result.words)) {
      announce(said);
    }
  };

  // The line above `offer`, or alone in the button's place, where it holds
  // focus in the cell. `said` is not announced when focus moving onto the
  // line or `offer` speaks the same words. `keep` leaves the result's link
  // above the line, as a failed undo leaves the act standing.
  const show = (
    tone: string,
    text: string,
    offer: HTMLButtonElement | undefined,
    said: string | undefined,
    politeness: Politeness = "polite",
    keep = false,
  ): void => {
    const own = owned();
    state.dataset["cpState"] = tone;
    state.textContent = text;
    // Re-seating a focused line would blur it.
    if (state.parentElement !== outcome) {
      if (keep && link !== undefined) {
        link.after(state);
      } else {
        outcome.prepend(state);
      }
    }
    if (offer === undefined) {
      setAttr(state, "tabindex", "-1");
    } else {
      state.removeAttribute("tabindex");
    }
    const spoke = land(offer ?? state, own, offer !== undefined);
    if (!keep) {
      link?.remove();
      link = undefined;
    }
    if (said !== undefined && !(spoke && said === text)) {
      announce(said, politeness);
    }
  };

  const toRest = (): void => {
    known = undefined;
    held = undefined;
    land(button, owned(), false);
    link?.remove();
    link = undefined;
    state.remove();
  };

  const undoControl = (): HTMLButtonElement => {
    if (undoer !== undefined) {
      return undoer;
    }
    const made = control(words.undo ?? "Undo", null);
    made.dataset["variant"] = "quiet";
    controls.push(made);
    const cycle = enhanceConfirm(made, {
      busy: words.undoing ?? "Undoing…",
      done: false,
      width: "fixed",
      signal: life.signal,
      ...(options.onRest !== undefined && { onRest: options.onRest }),
    });
    made.addEventListener(
      "click",
      () => {
        const undo = undoing;
        if (made.inert || undo === undefined) {
          return;
        }
        const at = moved;
        const left = gone.promise;
        const current = (): boolean => at === moved && !life.signal.aborted;
        cycle
          .run(async () => {
            pressed = true;
            await Promise.race([undo(life.signal), left]);
          })
          .then(
            (ran) => {
              if (ran && current()) {
                pressed = true;
                undoing = undefined;
                toRest();
              }
            },
            (reason: unknown) => {
              if (!current()) {
                return;
              }
              pressed = true;
              const sentence = safely(
                () => words.undoFailed?.(reason) ?? sentenceOf(reason, UNDO_FAILED),
                () => sentenceOf(reason, UNDO_FAILED),
              );
              show("failed", sentence, made, sentence, "assertive", true);
            },
          );
      },
      until(life.signal),
    );
    undoer = made;
    return made;
  };

  const draw = (line: Held, say: boolean): void => {
    const plain = line.kind === "checking" && unanswered;
    const text = plain ? (words.unchecked ?? "Couldn't check whether it was sent") : line.text;
    const offer = line.kind === "overdue" ? again : unanswered ? checker : undefined;
    show(line.kind === "overdue" || plain ? "idle" : "busy", text, offer, say ? text : undefined);
  };

  const recheck = (): void => {
    const { check } = options;
    if (check === undefined || held === undefined || life.signal.aborted) {
      return;
    }
    checking?.abort();
    const mine = new AbortController();
    checking = mine;
    const at = moved;
    const signal = AbortSignal.any([life.signal, mine.signal]);
    Promise.resolve()
      .then(() => check(signal))
      .then(undefined, () => {
        if (at === moved && !signal.aborted && held !== undefined && held.kind !== "overdue") {
          unanswered = true;
          draw(held, held.kind === "checking");
        }
      });
  };

  // A line is said once, when its act or kind appears; later words for the
  // same act, such as the next check moving, are written silently.
  const hold = (line: Held): void => {
    const shown =
      held?.kind === line.kind && held.key === line.key && state.parentElement === outcome;
    held = line;
    unanswered = false;
    draw(line, !shown);
    clearTimeout(bound);
    const ms = (line.bound?.getTime() ?? Number.NaN) - Date.now();
    if (ms > 0) {
      bound = setTimeout(recheck, Math.min(ms, LONGEST_MS));
    }
  };

  const notSentLine = (refused: OutcomeUnresolved, facts: OutcomeWait | undefined): Held => ({
    kind: "notSent",
    key: "",
    text: safely(
      () => words.notSent?.(refused) ?? notSentWords(refused, facts),
      () => notSentWords(refused, facts),
    ),
    bound: refused.boundEnds ?? facts?.boundEnds,
  });

  const refuse = (refused: OutcomeUnresolved): void => {
    refusal = refused;
    hold(notSentLine(refused, known));
  };

  const fail = (reason: unknown, press: boolean): void => {
    const refused = unresolvedOf(reason);
    if (refused !== undefined) {
      refuse(refused);
      if (press) {
        recheck();
      }
      return;
    }
    if (
      press &&
      safely(
        () => options.mayHaveRun?.(reason) ?? false,
        () => false,
      )
    ) {
      hold({
        kind: "checking",
        key: "",
        text: words.checking ?? "Checking whether it was sent",
        bound: undefined,
      });
      recheck();
      return;
    }
    held = undefined;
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

  // A quick answer puts its link, Undo or Retry where the pressed button was,
  // under the second half of a double click.
  outcome.addEventListener(
    "click",
    (e) => {
      if (e.detail > 1) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    until(life.signal, true),
  );
  for (const c of runs) {
    // Fixed whatever the cell: the hold must not depend on where the button
    // was when it was enhanced.
    const cycle = enhanceConfirm(c, {
      busy: words.busy,
      done: false,
      width: "fixed",
      signal: life.signal,
      ...(options.onRest !== undefined && { onRest: options.onRest }),
    });
    c.addEventListener(
      "click",
      () => {
        if (c.inert || link !== undefined) {
          return;
        }
        const at = moved;
        const left = gone.promise;
        const current = (): boolean => at === moved && !life.signal.aborted;
        let sent: Promise<OutcomeResult> | undefined;
        let result: OutcomeResult | undefined;
        // A refusal that comes after the cell moved still says this press
        // was not sent, while the act it names is on show: `detail.since`
        // and the record's `since` are the same server instant.
        const late = (): void => {
          sent?.then(undefined, (reason: unknown) => {
            const refused = unresolvedOf(reason);
            const ours =
              refused?.since === undefined ||
              known === undefined ||
              refused.since.getTime() === known.since.getTime();
            if (refused !== undefined && ours && held !== undefined && !life.signal.aborted) {
              pressed = true;
              quiet();
              refuse(refused);
              recheck();
            }
          });
        };
        cycle
          .run(async () => {
            pressed = true;
            sent = options.run(life.signal);
            result = await Promise.race([sent, left]);
          })
          .then(
            (ran) => {
              if (ran && !current()) {
                late();
              } else if (ran && result !== undefined) {
                pressed = true;
                quiet();
                succeed(result);
              }
            },
            (reason: unknown) => {
              if (!current()) {
                late();
                return;
              }
              pressed = true;
              quiet();
              fail(reason, true);
            },
          );
      },
      until(life.signal),
    );
  }
  checker?.addEventListener(
    "click",
    () => {
      if (!checker.inert && held !== undefined) {
        pressed = true;
        unanswered = false;
        draw(held, false);
        recheck();
      }
    },
    until(life.signal),
  );

  const move = (to: () => void): void => {
    if (!life.signal.aborted) {
      moved++;
      gone.resolve(undefined);
      gone = Promise.withResolvers();
      undoing = undefined;
      quiet();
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
      const same = known === undefined || identity(known) === identity(facts);
      const line: Held =
        !overdue && held?.kind === "notSent" && refusal !== undefined && same
          ? notSentLine(refusal, facts)
          : {
              kind: overdue ? "overdue" : "waiting",
              key: identity(facts),
              text: own === undefined ? fallback() : safely(() => own(facts), fallback),
              bound: overdue ? undefined : facts.boundEnds,
            };
      move(() => {
        known = facts;
        hold(line);
      });
    },
    rest: () => {
      move(toRest);
    },
    succeed: (result) => {
      move(() => {
        succeed(result);
      });
    },
    fail: (reason) => {
      move(() => {
        fail(reason, false);
      });
    },
    check: recheck,
  };
}
