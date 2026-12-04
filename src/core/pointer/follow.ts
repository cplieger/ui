/**
 * follow.ts — `installPointerTier` moves `data-pointer` to each real pointer,
 * the authority over a guess. Kept out of `./pointer.ts`, which imports nothing.
 * @module
 */

import { shared } from "../lifetime/lifetime.js";
import type { PointerTier, PointerTierOptions } from "./pointer.js";

export interface PointerTierFollowOptions extends PointerTierOptions {
  /** Ends this call's hold; the last hold to end removes the listeners and
   *  leaves the attribute, so the page keeps its layout. Default: none, it
   *  holds for the page's life. */
  readonly signal?: AbortSignal;
}

const ATTR = "data-pointer";

function follow(signal: AbortSignal, opts: PointerTierOptions): void {
  const key = opts.storageKey;
  const root = document.documentElement;
  const set = (tier: PointerTier): void => {
    if (root.getAttribute(ATTR) === tier) {
      return;
    }
    root.setAttribute(ATTR, tier);
    if (key !== undefined) {
      try {
        globalThis.localStorage.setItem(key, tier);
      } catch {
        // A refused write only costs the next load its head start.
      }
    }
  };
  // A finger's or pen's coarse layout waits for its press to end: a layout
  // that moves the control under a press makes the engine click another
  // element or, in WebKit, nothing. The click lands before the frame after
  // pointerup in every engine, and WebKit's touch click says "mouse".
  const pressing = new Set<number>();
  let frame = 0;
  const ended = (): void => {
    cancelAnimationFrame(frame);
    if (pressing.size > 0) {
      pressing.clear();
      set("coarse");
    }
  };
  const onDown = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") {
      cancelAnimationFrame(frame);
      pressing.clear();
      set("fine");
    } else if (e.pointerType !== "") {
      pressing.add(e.pointerId);
    }
  };
  const onUp = (e: PointerEvent): void => {
    if (pressing.has(e.pointerId)) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(ended);
    }
  };
  const onCancel = (e: PointerEvent): void => {
    if (pressing.has(e.pointerId)) {
      ended();
    }
  };
  // Only a mouse or trackpad move sets fine, since an iPad trackpad moves long
  // before it clicks; a hovering pen's move must not change the tier.
  const onMove = (e: PointerEvent): void => {
    if (e.pointerType === "mouse") {
      set("fine");
    }
  };
  // Capture, so a page handler that stops the event cannot hide the input.
  const options: AddEventListenerOptions = { capture: true, passive: true, signal };
  globalThis.addEventListener("pointerdown", onDown, options);
  globalThis.addEventListener("pointerup", onUp, options);
  globalThis.addEventListener("pointercancel", onCancel, options);
  globalThis.addEventListener("click", ended, options);
  globalThis.addEventListener("pointermove", onMove, options);
  signal.addEventListener(
    "abort",
    () => {
      cancelAnimationFrame(frame);
    },
    { once: true },
  );
}

const page = shared(follow);

/** Follow each real pointer: a mouse's press, or a mouse or trackpad that
 *  moves without one, sets `data-pointer` to fine, and a finger's or pen's
 *  press sets coarse once it ends (its click, its pointercancel, or the
 *  frame after its pointerup); the tier is kept under `storageKey`. Call it after `applyPointerTier`. Every call shares
 *  one set of listeners, held until every caller's `signal` has aborted;
 *  the first call's `storageKey` holds. */
export function installPointerTier(opts: PointerTierFollowOptions = {}): void {
  page.install(opts);
}
