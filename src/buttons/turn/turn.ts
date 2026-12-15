/**
 * turn.ts — a button whose icon acts out its word, such as Refresh. `turn()`
 * plays one turn of the icon, speeding up and slowing down; `turnWhile()`
 * repeats it while work runs, for five turns at most, and lets the turn in
 * progress finish, so the icon always comes to rest upright. Under reduced
 * motion the icon pulses instead of turning, twice at most while work runs.
 * @module
 */

import { withAsyncFeedback } from "@cplieger/reactive/dom";

import { reducedMotion } from "../../core/lifetime/lifetime.js";
import { EASE } from "../../foundations/motion/motion.js";

export interface TurnOptions {
  /** The share of a full turn, 1 by default. A part turn lands on a
   *  spring: a settings cog with six teeth takes 1/6 and rests looking as
   *  it started. */
  readonly by?: number;
}

/** At most about 1.8 turns a second at its fastest. */
const TURN: KeyframeAnimationOptions = { duration: 900, easing: "cubic-bezier(0.55, 0, 0.3, 1)" };
const PULSE: KeyframeAnimationOptions = { duration: 2000 };
const NOTCH: KeyframeAnimationOptions = { duration: 600, easing: EASE.spring };
// Five turns end in 4.5 s and two pulses in 4 s: motion stops within 5
// seconds (WCAG 2.2.2, https://www.w3.org/TR/WCAG22/#pause-stop-hide).
const TURNS = 5;
const PULSES = 2;

function icon(button: Element): HTMLElement | null {
  return button.querySelector<HTMLElement>(":scope > .cp-icon");
}

function play(target: HTMLElement, iterations: number, by = 1): Animation {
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

/** Plays one turn, or `by` of one, of `button`'s icon. A turn already
 *  playing keeps going. */
export function turn(button: Element, options: TurnOptions = {}): void {
  const target = icon(button);
  if (target === null || target.getAnimations().length > 0) {
    return;
  }
  play(target, 1, options.by);
}

/**
 * Turns `button`'s icon while `work` runs, five turns or two pulses at
 * most, through `@cplieger/reactive/dom`'s `withAsyncFeedback` cycle with
 * no success state: `aria-busy="true"` once the work has run 150ms, held
 * at least 400ms once shown, then the turn in progress finishes as the
 * button rests. A call on a button already pending or busy leaves its
 * turn and busy mark to the run that holds them. Settles as `work` does,
 * after any busy hold of its own run.
 */
export async function turnWhile<T>(button: HTMLButtonElement, work: Promise<T>): Promise<T> {
  let anim: Animation | null = null;
  await withAsyncFeedback(button, () => work, {
    successHold: 0,
    draw: (status) => {
      if (status === "pending") {
        const target = icon(button);
        for (const a of target?.getAnimations() ?? []) {
          a.cancel();
        }
        anim = target === null ? null : play(target, reducedMotion() ? PULSES : TURNS);
      } else if (status === "rest" && anim !== null) {
        const length = Number(anim.effect?.getTiming().duration ?? 1);
        const done = Math.max(1, Math.ceil(Number(anim.currentTime ?? 0) / length));
        anim.effect?.updateTiming({ iterations: done });
      }
    },
  });
  return work;
}
