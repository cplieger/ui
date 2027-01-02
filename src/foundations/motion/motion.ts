/**
 * motion.ts — motion.css's tokens for motion played in script, which cannot
 * read a custom property: `DUR` in ms, `EASE` as curves, and `timing()`,
 * which applies motion.css's reduced-motion swaps. motion.node.test.ts holds
 * them equal to motion.css.
 * @module
 */

import { reducedMotion } from "../../core/lifetime/lifetime.js";

/** `--cp-dur-<name>`, in ms. */
export const DUR = {
  micro: 140,
  press: 60,
  short: 160,
  medium: 220,
  long: 300,
  close: 200,
  exit: 120,
  draw: 360,
  place: 420,
  slow: 560,
  glow: 1600,
  grace: 300,
  spring: 420,
} as const;

/** `--cp-ease-<name>`. */
export const EASE = {
  out: "cubic-bezier(0.25, 0.8, 0.25, 1)",
  in: "cubic-bezier(0.4, 0, 1, 1)",
  spring:
    "linear(0, 0.052, 0.18, 0.347, 0.526, 0.694, 0.839, 0.954, 1.038, 1.091, 1.119, 1.126, 1.119, 1.103, 1.081, 1.059, 1.038, 1.019, 1.005, 0.995, 0.988, 0.985, 0.984, 0.985, 0.987, 0.99, 0.993, 0.995, 0.998, 0.999, 1.001, 1.002, 1)",
  bounce:
    "linear(0, 0.048, 0.174, 0.349, 0.546, 0.742, 0.919, 1.065, 1.173, 1.241, 1.272, 1.271, 1.245, 1.202, 1.15, 1.095, 1.043, 0.999, 0.964, 0.941, 0.928, 0.924, 0.929, 0.939, 0.952, 0.967, 0.982, 0.995, 1.006, 1.014, 1.019, 1.021, 1.02, 1.018, 1.015, 1.011, 1.007, 1.003, 1, 0.997, 1)",
} as const;

type Dur = keyof typeof DUR;
type Ease = keyof typeof EASE;

/** The tokens motion.css's reduced-motion block points at another. */
const REDUCED: {
  readonly dur: Partial<Record<Dur, Dur>>;
  readonly ease: Partial<Record<Ease, Ease>>;
} = {
  dur: {
    medium: "short",
    long: "short",
    close: "short",
    draw: "short",
    place: "short",
    slow: "short",
    spring: "short",
  },
  ease: { spring: "out", bounce: "out" },
};

/** The duration and easing of the `dur` and `ease` tokens, as motion.css
 *  resolves them now. Under reduced motion the caller still drops its
 *  movement and keeps its fade. */
export function timing(dur: Dur, ease: Ease): { duration: number; easing: string } {
  const reduce = reducedMotion();
  return {
    duration: DUR[(reduce ? REDUCED.dur[dur] : undefined) ?? dur],
    easing: EASE[(reduce ? REDUCED.ease[ease] : undefined) ?? ease],
  };
}
