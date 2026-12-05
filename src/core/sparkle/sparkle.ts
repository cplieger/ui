/**
 * sparkle.ts — `sparkle()` throws a few small stars from an element's
 * centre that spin and fade: a rare moment of delight, such as a finished
 * setup or a hidden surprise. Each star moves on the compositor and leaves
 * the page when it fades. Under reduced motion nothing plays.
 * @module
 */

import { reducedMotion } from "../lifetime/lifetime.js";

export interface SparkleOptions {
  /** How many stars, a whole number from 0 to 64. Default 8. */
  readonly count?: number;
  /** How far a star flies, in pixels, before its random extra. Default 22,
   *  or 44 under a finger. */
  readonly reach?: number;
  /** Scales every star's size. Default 1. */
  readonly scale?: number;
  /** How long a star flies, in milliseconds, before its random extra: finite
   *  and not negative. Default 700. */
  readonly duration?: number;
}

const COLOURS = [2, 3, 1, 4].map((n) => `var(--cp-harmony-${String(n)})`);
const MOST = 64;

/** Throws stars from `target`'s centre. Throws a `RangeError` for a `count`
 *  or `duration` out of range, before it adds anything. */
export function sparkle(target: Element, options: SparkleOptions = {}): void {
  const count = options.count ?? 8;
  const duration = options.duration ?? 700;
  if (!Number.isInteger(count) || count < 0 || count > MOST) {
    throw new RangeError(`sparkle: count ${String(count)} is not a whole number from 0 to 64`);
  }
  if (!Number.isFinite(duration) || duration < 0) {
    throw new RangeError(`sparkle: duration ${String(duration)} is not finite and at least 0`);
  }
  if (reducedMotion()) {
    return;
  }
  const r = target.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  // The top layer covers the body, and a dialog's overflow would clip a star
  // thrown inside it, so a star from a modal dialog or an open popover goes
  // in a holder shown as the newest top-layer element, above it.
  let holder: HTMLElement | undefined;
  if (target.closest("dialog:modal, :popover-open") !== null) {
    holder = document.createElement("div");
    holder.className = "cp-sparkles";
    holder.popover = "manual";
    holder.setAttribute("aria-hidden", "true");
    document.body.append(holder);
    holder.showPopover();
  }
  const host = holder ?? document.body;
  const flights: Promise<unknown>[] = [];
  // A fingertip covers about 1cm round the touch and the hand sits below it,
  // so under a finger the stars start past it and fly up and to the sides,
  // over 240 degrees from lower left round to lower right.
  // With no tier set, the primary pointer answers.
  const tier = document.documentElement.dataset["pointer"];
  const touch = tier === undefined ? matchMedia("(pointer: coarse)").matches : tier === "coarse";
  const from = touch ? (5 * Math.PI) / 6 : 0;
  const arc = touch ? (4 * Math.PI) / 3 : 2 * Math.PI;
  const reach = options.reach ?? (touch ? 44 : 22);
  const scale = options.scale ?? 1;
  const made: HTMLElement[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const star = document.createElement("span");
      star.className = "cp-sparkle";
      star.setAttribute("aria-hidden", "true");
      star.style.left = `${String(cx)}px`;
      star.style.top = `${String(cy)}px`;
      star.style.setProperty("--cp-sparkle", COLOURS[i % COLOURS.length] ?? "");
      host.append(star);
      made.push(star);
      const angle = from + ((i + 0.5 + (Math.random() - 0.5) * 0.6) / count) * arc;
      const dist = reach + Math.random() * reach;
      const size = ((touch ? 0.9 : 0.6) + Math.random() * 0.7) * scale;
      const x = Math.cos(angle) * dist;
      const y = Math.sin(angle) * dist;
      const flight = star
        .animate(
          [
            { transform: "translate(0, 0) scale(0) rotate(0deg)", opacity: 1 },
            {
              transform: `translate(${String(x)}px, ${String(y)}px) scale(${String(size)}) rotate(180deg)`,
              opacity: 1,
              offset: 0.6,
            },
            {
              transform: `translate(${String(x * 1.2)}px, ${String(y * 1.2 + 6)}px) scale(0) rotate(260deg)`,
              opacity: 0,
            },
          ],
          {
            duration: duration + Math.random() * 200,
            easing: "cubic-bezier(0.2, 0, 0, 1)",
          },
        )
        .finished.then(
          () => {
            star.remove();
          },
          () => {
            star.remove();
          },
        );
      flights.push(flight);
    }
  } catch (error) {
    for (const star of made) {
      star.remove();
    }
    holder?.remove();
    throw error;
  }
  if (holder !== undefined) {
    const done = holder;
    void Promise.all(flights).then(() => {
      done.remove();
    });
  }
}
