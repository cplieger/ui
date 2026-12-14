/**
 * turn.ts — a button whose icon acts out its word, such as Refresh. `turn()`
 * plays one turn of the icon, speeding up and slowing down; `turnWhile()`
 * repeats it while work runs, for five turns at most, and lets the turn in
 * progress finish, so the icon always comes to rest upright. Under reduced
 * motion the icon pulses instead of turning, twice at most while work runs.
 * @module
 */

import { reducedMotion } from "../../core/lifetime/lifetime.js";
import { EASE } from "../../foundations/motion/motion.js";
import { BUSY_DELAY_MS } from "../confirm/cycle.js";
import { setAttr } from "../../core/tree/tree.js";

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

/** Each busy button's latest `turnWhile` call and the one animation its
 *  busy stretch plays. */
const busy = new WeakMap<Element, { readonly token: object; readonly anim: Animation | null }>();

/**
 * Turns `button`'s icon while `work` runs, five turns or two pulses at
 * most, marks the button `aria-busy="true"` once the work has run 150ms
 * until it settles, then finishes the turn in progress. A later call on a busy button keeps its
 * turn or pulse playing and takes over its busy mark, so only the latest
 * call's settling clears them. Resolves or rejects as `work` does.
 */
export async function turnWhile<T>(button: Element, work: Promise<T>): Promise<T> {
  const token = {};
  let anim = busy.get(button)?.anim;
  if (anim === undefined) {
    const target = icon(button);
    for (const a of target?.getAnimations() ?? []) {
      a.cancel();
    }
    anim = target === null ? null : play(target, reducedMotion() ? PULSES : TURNS);
  }
  busy.set(button, { token, anim });
  const mark = setTimeout(() => {
    if (busy.get(button)?.token === token) {
      setAttr(button, "aria-busy", "true");
    }
  }, BUSY_DELAY_MS);
  try {
    return await work;
  } finally {
    clearTimeout(mark);
    if (busy.get(button)?.token === token) {
      busy.delete(button);
      button.removeAttribute("aria-busy");
      if (anim !== null) {
        const length = Number(anim.effect?.getTiming().duration ?? 1);
        const done = Math.max(1, Math.ceil(Number(anim.currentTime ?? 0) / length));
        anim.effect?.updateTiming({ iterations: done });
      }
    }
  }
}
