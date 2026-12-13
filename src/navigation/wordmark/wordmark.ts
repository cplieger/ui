/**
 * wordmark.ts — `enhanceWordmark()` hides a small surprise in the app's
 * name: five quick presses on a `.cp-wordmark` flip its `.cp-mark` round
 * once and throw stars from it. Under reduced motion nothing plays.
 * @module
 */

import { reducedMotion, until } from "../../core/lifetime/lifetime.js";
import { sparkle } from "../../core/sparkle/sparkle.js";
import { EASE } from "../../foundations/motion/motion.js";

export interface WordmarkOptions {
  /** Removes the listener. */
  readonly signal?: AbortSignal;
}

const PRESSES = 5;
/** The five presses fall within this many milliseconds. */
const WITHIN = 1500;

/** Flips `wordmark`'s mark after five presses within 1.5 seconds. */
export function enhanceWordmark(wordmark: HTMLElement, options: WordmarkOptions = {}): void {
  let presses: number[] = [];
  let flip: Animation | undefined;
  wordmark.addEventListener(
    "click",
    () => {
      const now = performance.now();
      presses = [...presses.filter((t) => now - t < WITHIN), now];
      const mark = wordmark.querySelector<HTMLElement>(":scope > .cp-mark");
      if (presses.length < PRESSES || mark === null) {
        return;
      }
      presses = [];
      if (reducedMotion()) {
        return;
      }
      flip?.cancel();
      flip = mark.animate([{ rotate: "y 0deg" }, { rotate: "y 1turn" }], {
        duration: 900,
        easing: EASE.spring,
      });
      sparkle(mark, { count: 14 });
    },
    until(options.signal),
  );
}
