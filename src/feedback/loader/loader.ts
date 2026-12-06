/**
 * loader.ts — `enhanceLoader()` turns a `.cp-loader`'s twirl into moves
 * picked at random: a quarter turn either way, a half turn, a full
 * spin as a circle, a hop that rounds in the air and squashes as it lands,
 * or a round swell, now and then changing colour round the hue wheel. Every
 * move keeps the twirl's square-to-circle turn and runs on the compositor.
 * @module
 */

import { reducedMotion } from "../../core/lifetime/lifetime.js";

export interface LoaderOptions {
  /** Stops the moves and gives the loader back to the stylesheet's twirl. */
  readonly signal?: AbortSignal;
}

interface Move {
  /** Keyframes of `rotate`, `translate` and `scale` on the shape. */
  readonly frames: Keyframe[];
  readonly ms: number;
  readonly easing: string;
  /** Offsets where the shape is a full circle and where it is square again. */
  readonly round: readonly [circle: number, held: number, square: number];
}

const RANDOM = "data-cp-random";
const SPRING = "cubic-bezier(0.6, 0, 0.3, 1.2)";
// The colours in the order the stylesheet gives the shapes theirs.
const COLOURS = [2, 3, 1, 4].map((n) => `var(--cp-harmony-${String(n)})`);
const PACE = 1.15;
const SPREAD: readonly [number, number] = [0.9, 1.15];
// Motion stops within 5 seconds of starting (WCAG 2.2.2,
// https://www.w3.org/TR/WCAG22/#pause-stop-hide).
const LIMIT = 5000;

const between = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

const turn = (from: number): Move => ({
  frames: [{ rotate: `${String(from)}deg` }, { rotate: "0deg" }],
  ms: Math.abs(from) >= 180 ? 760 : 540,
  easing: SPRING,
  round: [0.5, 0.5, 1],
});

// A hop rises `share` of the shape's size; the squash to 80% height lifts
// its base by a tenth of the shape, so that frame moves it down as much to
// keep it on the ground. Each segment carries its own curve.
const hop = (from: number, share: number, size: number): Move => ({
  frames: [
    {
      rotate: `${String(from)}deg`,
      translate: "0 0",
      scale: "1",
      easing: "cubic-bezier(0.2, 0.6, 0.4, 1)",
    },
    {
      rotate: `${String(from / 2)}deg`,
      translate: `0 -${String(share * size)}px`,
      scale: "0.94 1.06",
      offset: 0.42,
      easing: "cubic-bezier(0.6, 0, 0.8, 0.4)",
    },
    {
      rotate: "0deg",
      translate: `0 ${String(size / 10)}px`,
      scale: "1.2 0.8",
      offset: 0.74,
      easing: "cubic-bezier(0.3, 0, 0.3, 1.4)",
    },
    { rotate: "0deg", translate: "0 0", scale: "1" },
  ],
  ms: 640 + share * 300,
  easing: "linear",
  round: [0.42, 0.42, 0.74],
});

const moves = (size: number, [lo, hi]: readonly [number, number]): Move[] => [
  turn(-90),
  turn(90),
  turn(-180),
  {
    frames: [{ rotate: "-360deg" }, { rotate: "0deg" }],
    ms: 1000,
    easing: "cubic-bezier(0.55, 0, 0.3, 1.1)",
    round: [0.2, 0.8, 1],
  },
  hop(0, between(lo, hi), size),
  hop(0, between(lo, hi), size),
  hop(-90, between(lo + 0.1, hi + 0.1), size),
  {
    frames: [
      { scale: "1" },
      { scale: "1.28", offset: 0.4 },
      { scale: "0.94", offset: 0.75 },
      { scale: "1" },
    ],
    ms: 620,
    easing: "ease-in-out",
    round: [0.4, 0.4, 1],
  },
];

/**
 * Plays random moves on each shape of `loader`, a `.cp-loader` or a
 * `.cp-loader[data-variant="trio"]`, marking it `data-cp-random`. A shape
 * rests between moves and waits, with no timer, while the loader is hidden.
 * Under reduced motion it leaves the loader to the stylesheet's pulse. The
 * moves end at rest within 5 seconds of the loader starting to move, its
 * stylesheet's turns counted, and then let go of the signal. A loader off
 * the page when a move is due stops and gets the stylesheet's twirl back.
 */
export function enhanceLoader(loader: HTMLElement, options: LoaderOptions = {}): void {
  if (options.signal?.aborted === true || loader.hasAttribute(RANDOM) || reducedMotion()) {
    return;
  }
  const trio = loader.dataset["variant"] === "trio";
  // The trio hops up to about three quarters of its size; the single
  // loader, which sits beside words, hops lower and rests a third as long,
  // so it moves about as often as the trio does.
  const reach: readonly [number, number] = trio ? [0.45, 0.72] : [0.3, 0.5];
  const rest: readonly [number, number] = trio ? [220, 1000] : [70, 330];
  const timers = new Set<number>();
  const running = new Set<Animation>();
  const shapes = [...loader.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
  // The stylesheet's turns already playing start the clock. A rendered
  // loader with none, pending ones included, has played them out, so its
  // 5 seconds are spent and it rests in the colour they left it in.
  const sheet = loader.getAnimations({ subtree: true });
  const begun = sheet.flatMap((a) => (typeof a.startTime === "number" ? [a.startTime] : []));
  const spent = sheet.length === 0 && loader.offsetHeight > 0;
  let since = begun.length > 0 ? Math.min(...begun) : spent ? performance.now() - LIMIT : undefined;
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  const paint = (shape: HTMLElement, from: string, to: string): void => {
    shape.style.setProperty("--cp-loader-from", from);
    shape.style.setProperty("--cp-loader-to", to);
  };

  let stopped = false;
  let live = shapes.length;
  // A hidden loader's shapes wait for one notice that it shows.
  const waiting = new Set<() => void>();
  const shown = new ResizeObserver(() => {
    if (loader.offsetHeight > 0) {
      shown.disconnect();
      const due = [...waiting];
      waiting.clear();
      for (const step of due) {
        step();
      }
    }
  });
  const release = (): void => {
    shown.disconnect();
    options.signal?.removeEventListener("abort", stop);
  };
  /** One shape's moves are over; the last lets go of everything. */
  const expire = (): void => {
    live -= 1;
    if (live === 0) {
      release();
    }
  };

  function stop(): void {
    stopped = true;
    release();
    waiting.clear();
    for (const id of timers) {
      clearTimeout(id);
    }
    timers.clear();
    for (const a of running) {
      a.cancel();
    }
    running.clear();
    for (const shape of shapes) {
      shape.style.removeProperty("--cp-loader-from");
      shape.style.removeProperty("--cp-loader-to");
    }
    loader.removeAttribute(RANDOM);
    // The stylesheet's turns go on from the same point, so motion still
    // stops within 5 seconds of starting.
    if (since !== undefined) {
      const at = performance.now() - since;
      for (const a of loader.getAnimations({ subtree: true })) {
        a.currentTime = at;
      }
    }
  }

  loader.setAttribute(RANDOM, "");
  shapes.forEach((shape, n) => {
    let colour = (trio || spent ? COLOURS[n] : pick(COLOURS)) ?? COLOURS[0] ?? "";
    paint(shape, colour, colour);
    const step = (): void => {
      if (!loader.isConnected) {
        stop();
        return;
      }
      const left = since === undefined ? LIMIT : since + LIMIT - performance.now();
      const size = shape.offsetHeight;
      const fits = moves(size, reach).filter((m) => m.ms * PACE * SPREAD[1] <= left);
      // Reduced motion asked for since: the stylesheet pulses the loader.
      if (fits.length === 0 || reducedMotion()) {
        expire();
        return;
      }
      if (loader.offsetHeight === 0) {
        waiting.add(step);
        shown.observe(loader);
        return;
      }
      since ??= performance.now();
      const move = pick(fits);
      const others = COLOURS.filter((c) => c !== colour);
      const next = Math.random() < 0.4 ? pick(others) : colour;
      paint(shape, colour, next);
      const [circle, held, square] = move.round;
      const timing: KeyframeAnimationOptions = {
        duration: move.ms * PACE * between(...SPREAD),
        easing: move.easing,
        fill: "forwards",
      };
      const plays = [
        shape.animate(move.frames, timing),
        shape.animate([{ opacity: 1 }, { opacity: 0, offset: circle }, { opacity: 0 }], {
          ...timing,
          pseudoElement: "::before",
        }),
        shape.animate(
          [
            { opacity: 0 },
            { opacity: 0, offset: held },
            { opacity: 1, offset: square },
            { opacity: 1 },
          ],
          {
            ...timing,
            pseudoElement: "::after",
          },
        ),
      ];
      for (const a of plays) {
        running.add(a);
      }
      void Promise.all(plays.map((a) => a.finished)).then(
        () => {
          if (stopped) {
            return;
          }
          colour = next;
          paint(shape, colour, colour);
          for (const a of plays) {
            running.delete(a);
            a.cancel();
          }
          later(step, between(...rest));
        },
        () => undefined,
      );
    };
    later(step, between(0, 700));
  });

  options.signal?.addEventListener("abort", stop, { once: true });
}
