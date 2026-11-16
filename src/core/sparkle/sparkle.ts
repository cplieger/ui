/**
 * sparkle.ts — `sparkle()` throws a few small stars from an element's
 * centre that spin and fade: a rare moment of delight, such as a finished
 * setup or a hidden surprise. Each star moves on the compositor and leaves
 * the page when it fades. Under reduced motion nothing plays.
 * @module
 */

import { reducedMotion } from "../lifetime/lifetime.js";

export interface SparkleOptions {
  /** How many stars. Default 8. */
  readonly count?: number;
  /** How far a star flies, in pixels, before its random extra. Default 22,
   *  or 44 under a finger. */
  readonly reach?: number;
  /** Scales every star's size. Default 1. */
  readonly scale?: number;
  /** How long a star flies, in milliseconds, before its random extra.
   *  Default 700. */
  readonly duration?: number;
}

const COLOURS = [2, 3, 1, 4].map((n) => `var(--cp-harmony-${String(n)})`);

/** Moves `star`, appended at viewport point (`x`, `y`), so its centre sits
 *  there: a host with its own `scale` or `translate`, as a `.cp-dialog`
 *  carries, is a fixed star's containing block. Returns its `left` and
 *  `top`. */
function settle(star: HTMLElement, x: number, y: number): readonly [number, number] {
  const at = star.getBoundingClientRect();
  const sx = at.width / star.offsetWidth || 1;
  const sy = at.height / star.offsetHeight || 1;
  return [x + (x - at.left - at.width / 2) / sx, y + (y - at.top - at.height / 2) / sy];
}

/** Throws stars from `target`'s centre. */
export function sparkle(target: Element, options: SparkleOptions = {}): void {
  if (reducedMotion()) {
    return;
  }
  const r = target.getBoundingClientRect();
  // The top layer covers the body, so a star from a modal dialog or an open
  // popover is thrown inside it.
  const host = target.closest("dialog:modal, :popover-open") ?? document.body;
  let cx = r.left + r.width / 2;
  let cy = r.top + r.height / 2;
  // A fingertip covers about 1cm round the touch and the hand sits below it,
  // so under a finger the stars start past it and fly up and to the sides,
  // over 240 degrees from lower left round to lower right.
  const touch = document.documentElement.dataset["pointer"] === "coarse";
  const from = touch ? (5 * Math.PI) / 6 : 0;
  const arc = touch ? (4 * Math.PI) / 3 : 2 * Math.PI;
  const count = options.count ?? 8;
  const reach = options.reach ?? (touch ? 44 : 22);
  const scale = options.scale ?? 1;
  for (let i = 0; i < count; i++) {
    const star = document.createElement("span");
    star.className = "cp-sparkle";
    star.setAttribute("aria-hidden", "true");
    star.style.left = `${String(cx)}px`;
    star.style.top = `${String(cy)}px`;
    star.style.setProperty("--cp-sparkle", COLOURS[i % COLOURS.length] ?? "");
    host.append(star);
    if (i === 0 && host !== document.body) {
      [cx, cy] = settle(star, cx, cy);
      star.style.left = `${String(cx)}px`;
      star.style.top = `${String(cy)}px`;
    }
    const angle = from + ((i + 0.5 + (Math.random() - 0.5) * 0.6) / count) * arc;
    const dist = reach + Math.random() * reach;
    const size = ((touch ? 0.9 : 0.6) + Math.random() * 0.7) * scale;
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;
    star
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
          duration: (options.duration ?? 700) + Math.random() * 200,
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
  }
}
