/**
 * turn.ts — a button whose icon acts out its word, such as Refresh. `turn()`
 * plays one turn of the icon, speeding up and slowing down; `turnWhile()`
 * repeats it while work runs, for five turns at most, and lets the turn in
 * progress finish, so the icon always comes to rest upright. Under reduced
 * motion the icon pulses instead of turning, twice at most while work runs.
 * @module
 */

import { icon, play, spin } from "./spin.js";

export interface TurnOptions {
  /** The share of a full turn, 1 by default. A part turn lands on a
   *  spring: a settings cog with six teeth takes 1/6 and rests looking as
   *  it started. */
  readonly by?: number;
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
 * most, through `withAsyncFeedback` with no success state, and finishes
 * the turn in progress as the button rests. A call on a button already
 * pending or busy leaves its turn and busy mark to the run that holds
 * them. Settles as `work` does, after any busy hold of its own run.
 */
export async function turnWhile<T>(button: HTMLButtonElement, work: Promise<T>): Promise<T> {
  await spin(button, () => work);
  return work;
}
