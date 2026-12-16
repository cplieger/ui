/**
 * spin.ts — the turn's motion and its run through the shared cycle, for
 * `turnWhile` and for ui's own hosts. A host passes its lifetime, so the
 * button rests the moment the host ends. `turnFor` keeps a button turning
 * for the newest work handed to it, across the cycle's busy hold, so one
 * press's feedback never ends while newer work from it still runs.
 * @module
 */

import { ASYNC_TIMING, withAsyncFeedback, type AsyncStatus } from "@cplieger/reactive/dom";

import { reducedMotion } from "../../core/lifetime/lifetime.js";
import { EASE } from "../../foundations/motion/motion.js";

/** At most about 1.8 turns a second at its fastest. */
const TURN: KeyframeAnimationOptions = { duration: 900, easing: "cubic-bezier(0.55, 0, 0.3, 1)" };
const PULSE: KeyframeAnimationOptions = { duration: 2000 };
const NOTCH: KeyframeAnimationOptions = { duration: 600, easing: EASE.spring };
// Five turns end in 4.5 s and two pulses in 4 s: motion stops within 5
// seconds (WCAG 2.2.2, https://www.w3.org/TR/WCAG22/#pause-stop-hide).
const TURNS = 5;
const PULSES = 2;

export function icon(button: Element): HTMLElement | null {
  return button.querySelector<HTMLElement>(":scope > .cp-icon");
}

export function play(target: HTMLElement, iterations: number, by = 1): Animation {
  if (reducedMotion()) {
    return target.animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], {
      ...PULSE,
      iterations,
    });
  }
  return target.animate([{ rotate: "0turn" }, { rotate: `${String(by)}turn` }], {
    ...(by < 1 ? NOTCH : TURN),
    iterations,
  });
}

export interface SpinOptions {
  /** The host's lifetime: aborting puts the button at rest at once. */
  readonly signal?: AbortSignal | undefined;
  /** Called after the turn's own drawing on each state change. */
  readonly draw?: ((status: AsyncStatus) => void) | undefined;
  /** False for a run that carries on from an earlier one, whose turn is
   *  already playing out: it adds no motion. Default true. */
  readonly motion?: boolean;
}

/** Runs `work` through `withAsyncFeedback` with no success state, turning
 *  `button`'s icon from the press and finishing the turn in progress as it
 *  rests. Resolves as the cycle does, without calling `work` when the
 *  cycle refuses the run. */
export function spin(
  button: HTMLButtonElement,
  work: () => Promise<unknown>,
  options: SpinOptions = {},
): Promise<boolean> {
  let anim: Animation | null = null;
  return withAsyncFeedback(button, work, {
    successHold: 0,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    draw: (status) => {
      const target = icon(button);
      if (status === "pending" && target !== null && options.motion !== false) {
        for (const a of target.getAnimations()) {
          a.cancel();
        }
        anim = play(target, reducedMotion() ? PULSES : TURNS);
      } else if (status === "rest" && anim !== null) {
        const length = Number(anim.effect?.getTiming().duration ?? 1);
        const done = Math.max(1, Math.ceil(Number(anim.currentTime ?? 0) / length));
        anim.effect?.updateTiming({ iterations: done });
      }
      options.draw?.(status);
    },
  });
}

/** One button's feedback for the newest work handed to it. */
interface Hold {
  readonly button: HTMLButtonElement;
  /** The newest submission. */
  sub: Sub | undefined;
  /** Settles the running cycle's work; unset once settled, so work handed
   *  over after it gets the next cycle. */
  gate: PromiseWithResolvers<void> | undefined;
  /** Ended by the newest work's signal, which ends the hold. */
  readonly life: AbortController;
  /** Detaches the listener on the newest work's signal. */
  listen: AbortController;
  /** Aborted once the hold is dropped, ending its own listeners. */
  readonly ended: AbortController;
  /** Another caller's cycle holds the button, so none runs here. */
  waiting: boolean;
  /** The hold has played its motion; a later cycle plays none. */
  moved: boolean;
}

/** One handed-over work. Its reaction reaches the hold only through
 *  `hold`, cut when newer work replaces it or the hold drops, so work that
 *  never settles keeps no button alive. */
interface Sub {
  hold: Hold | undefined;
  settled: boolean;
}

const holds = new WeakMap<HTMLButtonElement, Hold>();

/**
 * Turns `button` until the newest work handed to it settles, each work
 * ending with its own `signal`. Work given while a cycle runs takes it
 * over; work given during the busy hold gets the next cycle as the button
 * rests, with no new motion, so a chain turns five times or pulses twice
 * at most. A button another caller's cycle holds is waited for. Every
 * work's rejection is handled here.
 */
export function turnFor(
  button: HTMLButtonElement,
  work: Promise<unknown>,
  signal: AbortSignal | undefined,
): void {
  const held = holds.get(button);
  if (held !== undefined) {
    submit(held, work, signal);
    return;
  }
  if (signal?.aborted === true) {
    work.catch(() => undefined);
    return;
  }
  const hold: Hold = {
    button,
    sub: undefined,
    gate: undefined,
    life: new AbortController(),
    listen: new AbortController(),
    ended: new AbortController(),
    waiting: false,
    moved: false,
  };
  holds.set(button, hold);
  hold.life.signal.addEventListener(
    "abort",
    () => {
      hold.gate?.resolve();
      drop(hold);
    },
    { once: true, signal: hold.ended.signal },
  );
  submit(hold, work, signal);
  start(hold);
}

function submit(hold: Hold, work: Promise<unknown>, signal: AbortSignal | undefined): void {
  if (hold.sub !== undefined) {
    hold.sub.hold = undefined;
  }
  const sub: Sub = { hold, settled: false };
  hold.sub = sub;
  hold.listen.abort();
  hold.listen = new AbortController();
  const settle = (failed: boolean, reason?: unknown): void => {
    const owner = sub.hold;
    if (owner === undefined) {
      return;
    }
    sub.settled = true;
    const gate = owner.gate;
    owner.gate = undefined;
    if (gate === undefined) {
      // In the busy hold the rest drops the hold; a waiting one has none.
      if (owner.waiting) {
        drop(owner);
      }
    } else if (failed) {
      gate.reject(reason);
    } else {
      gate.resolve();
    }
  };
  work.then(
    () => {
      settle(false);
    },
    (reason: unknown) => {
      settle(true, reason);
    },
  );
  if (signal?.aborted === true) {
    hold.life.abort();
    return;
  }
  signal?.addEventListener(
    "abort",
    () => {
      hold.life.abort();
    },
    { once: true, signal: hold.listen.signal },
  );
}

/** Whether the hold still turns for work that runs. */
const live = (hold: Hold): boolean =>
  holds.get(hold.button) === hold && hold.sub?.settled === false && !hold.life.signal.aborted;

function start(hold: Hold): void {
  const gate: PromiseWithResolvers<void> = Promise.withResolvers();
  // A refused cycle never waits on it.
  gate.promise.catch(() => undefined);
  hold.gate = gate;
  hold.waiting = false;
  void spin(hold.button, () => gate.promise, {
    signal: hold.life.signal,
    motion: !hold.moved,
    draw: (status) => {
      if (status === "pending") {
        hold.moved = true;
      }
    },
  }).then(
    (ran) => {
      rested(hold, ran);
    },
    () => {
      rested(hold, true);
    },
  );
}

function rested(hold: Hold, ran: boolean): void {
  if (holds.get(hold.button) !== hold) {
    return;
  }
  if (!live(hold)) {
    drop(hold);
  } else if (ran) {
    start(hold);
  } else {
    wait(hold);
  }
}

/** Another caller's cycle holds the button: starts once it rests, a task
 *  later so work settled meanwhile is seen, while the work still runs. A
 *  refusal on a button that shows no state, as after a page rewrote its
 *  attributes, is tried again after the busy delay, never at once. */
function wait(hold: Hold): void {
  const { button } = hold;
  hold.gate = undefined;
  hold.waiting = true;
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resume = (after: number): void => {
    seen.disconnect();
    clearTimeout(timer);
    timer = setTimeout(() => {
      stop.abort();
      if (live(hold)) {
        start(hold);
      }
    }, after);
  };
  const seen = new MutationObserver(() => {
    if (!button.hasAttribute("data-async-status")) {
      resume(0);
    }
  });
  seen.observe(button, { attributeFilter: ["data-async-status"] });
  hold.ended.signal.addEventListener(
    "abort",
    () => {
      seen.disconnect();
      clearTimeout(timer);
    },
    { once: true, signal: stop.signal },
  );
  if (!button.hasAttribute("data-async-status")) {
    resume(ASYNC_TIMING.busyDelay);
  }
}

function drop(hold: Hold): void {
  if (holds.get(hold.button) === hold) {
    holds.delete(hold.button);
  }
  if (hold.sub !== undefined) {
    hold.sub.hold = undefined;
  }
  hold.listen.abort();
  hold.ended.abort();
}
