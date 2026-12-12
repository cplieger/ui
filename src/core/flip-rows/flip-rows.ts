/**
 * flip-rows.ts — `flipRows()` moves the rows that stay in a list or table
 * body from where they showed to their new place when a change adds,
 * removes or reorders rows, on one curve and length for every caller, and
 * marks the rows it adds; `leave()` fades a row out before it goes.
 * @module
 * @internal
 */

import { reducedMotion } from "../lifetime/lifetime.js";
import { seenOf } from "../scroller/scroller.js";

/** The glide each row runs now, so a later call starts from where the row
 *  is drawn. */
const glides = new WeakMap<Element, Animation>();
/** The containers a `flipRows` runs on now: an inner call on the same rows
 *  leaves the glide to the outer one, which measured first. */
const flipping = new WeakSet<Element>();
/** Each leaving row's latest `leave`, so the fade a revived row cancelled
 *  never removes it once it leaves again. */
const leaves = new WeakMap<Element, object>();

const still = (row: Element): boolean =>
  !row.hasAttribute("data-cp-leaving") && !row.hasAttribute("data-cp-lifted");

/** Marks each child of `container` not in `was` that stands for a row, so
 *  not a spacer, a foot or a row let go of, `data-cp-added` until its fade
 *  ends. */
function arrived(container: Element, was: ReadonlySet<Element>): void {
  for (const row of container.children) {
    if (
      was.has(row) ||
      row.hasAttribute("data-cp-leaving") ||
      row.getAttribute("aria-hidden") === "true" ||
      row.classList.contains("cp-list-foot")
    ) {
      continue;
    }
    row.setAttribute("data-cp-added", "");
    // A row the stylesheet draws no fade for, such as one in a hidden
    // panel, is at rest at once.
    if (!row.getAnimations().some((a) => a instanceof CSSAnimation)) {
      row.removeAttribute("data-cp-added");
      continue;
    }
    const done = (e: Event): void => {
      if (e.target === row) {
        row.removeAttribute("data-cp-added");
        row.removeEventListener("animationend", done);
        row.removeEventListener("animationcancel", done);
      }
    };
    row.addEventListener("animationend", done);
    row.addEventListener("animationcancel", done);
  }
}

/** A CSS time in ms, or `fallback` when the property is unset. */
function msOf(value: string, fallback: number): number {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return value.trim().endsWith("ms") ? n : n * 1000;
}

/** Ends every row's running glide in `container` at its end state, for a
 *  caller about to measure rows itself. */
export function endGlides(container: Element): void {
  for (const row of container.children) {
    glides.get(row)?.finish();
  }
}

/**
 * Runs `apply`, then glides each row of `container` that was in view before
 * it and is still there from its old on-screen place to its new one. Rows
 * `apply` added take `data-cp-added`, which the stylesheet fades in, until
 * their animation ends; leaving rows and a lifted one are left alone.
 * Nothing glides under reduced motion, and nothing glides or is marked
 * while the container is `aria-busy="true"` or a grid, whose tiles re-flow.
 */
export function flipRows<T>(container: Element, apply: () => T): T {
  if (
    flipping.has(container) ||
    container.closest('[aria-busy="true"]') !== null ||
    (container instanceof HTMLElement && container.dataset["layout"] === "grid")
  ) {
    return apply();
  }
  const was = new Set(container.children);
  if (reducedMotion()) {
    const result = apply();
    arrived(container, was);
    return result;
  }
  const band = seenOf(container);
  const first = new Map<Element, number>();
  for (const row of container.children) {
    if (!still(row)) {
      continue;
    }
    const box = row.getBoundingClientRect();
    if (box.bottom > band.top && box.top < band.bottom) {
      // Read with a running glide applied, where the row is drawn.
      first.set(row, box.top);
    }
  }
  for (const row of first.keys()) {
    glides.get(row)?.cancel();
  }
  flipping.add(container);
  let result: T;
  try {
    result = apply();
  } finally {
    flipping.delete(container);
  }
  arrived(container, was);
  const style = getComputedStyle(container);
  const duration = msOf(style.getPropertyValue("--cp-dur-medium"), 240);
  const easing = style.getPropertyValue("--cp-ease-move").trim() || "cubic-bezier(0.4, 0, 0.2, 1)";
  for (const [row, top] of first) {
    if (row.parentElement !== container || !still(row)) {
      continue;
    }
    const dy = top - row.getBoundingClientRect().top;
    if (Math.abs(dy) < 0.5) {
      continue;
    }
    // Translate only, added to an arriving row's own settle: an opacity
    // here would replace the CSS fades, since a script animation composites
    // above every CSS one (https://drafts.csswg.org/web-animations-1/#animation-composite-order).
    const glide = row.animate([{ translate: `0 ${String(dy)}px` }, { translate: "0 0" }], {
      duration,
      easing,
      composite: "add",
    });
    glides.set(row, glide);
    const drop = (): void => {
      if (glides.get(row) === glide) {
        glides.delete(row);
      }
    };
    glide.finished.then(drop, drop);
  }
  return result;
}

/**
 * Fades `el`, a row of a list or table body, out and then removes it, the
 * rows after it gliding up into its gap. It is inert while it fades and
 * marked `data-cp-leaving`, so a reader of the DOM counts live rows with
 * `:not([data-cp-leaving])`. Only the row's own finite CSS animations are
 * waited on, never a glide or a spin inside it; with none it goes at once.
 * A row already out of the document when the fade settles is left alone,
 * and so is one whose `data-cp-leaving` was taken off meanwhile, which
 * keeps it.
 */
export function leave(el: Element): void {
  if (el.hasAttribute("data-cp-leaving")) {
    return;
  }
  el.removeAttribute("data-cp-added");
  el.setAttribute("data-cp-leaving", "");
  if (el instanceof HTMLElement) {
    el.inert = true;
  }
  const mine = {};
  leaves.set(el, mine);
  const fades = el
    .getAnimations()
    .filter(
      (a) => a instanceof CSSAnimation && Number.isFinite(a.effect?.getComputedTiming().endTime),
    );
  const go = (): void => {
    const parent = el.parentElement;
    if (parent !== null && leaves.get(el) === mine && el.hasAttribute("data-cp-leaving")) {
      flipRows(parent, () => {
        el.remove();
      });
    }
  };
  if (fades.length === 0) {
    go();
    return;
  }
  void Promise.allSettled(fades.map(async (a) => a.finished)).then(go);
}
