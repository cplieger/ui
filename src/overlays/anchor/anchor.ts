/**
 * anchor.ts — native popovers placed by CSS anchor positioning on their
 * implicit anchor: the button whose `popovertarget` or `commandfor` opened
 * one, or the `source` a script passes to `showPopover`. `installAnchors()`
 * gives focus back to that opener in Safari; `showPopoverAt()` opens one at
 * a point instead, as a context menu does.
 * @module
 */

import { holdPopup, holdPopups, place, release, showPlaced } from "../popup/popup.js";
import { windowOf } from "../../core/realm/realm.js";

export interface AnchorOptions {
  /** Ends this call's hold on the page's popovers. Default: none, held for
   *  the page's life. */
  readonly signal?: AbortSignal;
}

/** The `position-anchor` of a popover opened at a point; nothing has it. */
const AT_POINT = "--cp-at-point";

/** How far a popover opened at a point keeps from the edges of the view. */
const EDGE = 8;
/** How far above the point a popover flipped over it ends, so the finger
 *  that pressed covers none of it. */
const GAP = 16;

/** The part of the window in view, in viewport pixels: what an on-screen
 *  keyboard and a pinch zoom leave of it. */
function view(popover: HTMLElement): { left: number; top: number; width: number; height: number } {
  const win = windowOf(popover);
  const vv = win.visualViewport;
  return vv === null
    ? { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight }
    : { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height };
}

/** Where a popover `size` long starts on one axis of a view from `lo` to
 *  `hi`, and whether it lies after the point `at`: on the side `after` asks
 *  for, or `gap` across the point where that side would pass the view's
 *  edge, then moved in to clear both edges by `EDGE`. Longer than the view,
 *  it keeps the edge on the side it asked for in view. */
function axis(
  at: number,
  size: number,
  after: boolean,
  gap: number,
  [lo, hi]: readonly [number, number],
): { start: number; after: boolean } {
  const fits = after ? at + size <= hi - EDGE : at - gap - size >= lo + EDGE;
  const goes = after === fits;
  const start = goes ? at : at - gap - size;
  const [first, last] = [lo + EDGE, hi - EDGE - size];
  return {
    start: after ? Math.max(first, Math.min(start, last)) : Math.min(last, Math.max(start, first)),
    after: goes,
  };
}

/**
 * Opens `popover` at the point (`x`, `y`) in viewport pixels, as a context
 * menu: under it and right of it, left in a right-to-left context, or across
 * it, above 16px clear, where that side passes the edge of the view; then 8px
 * in from every edge, shrunk to scroll when taller than the view, and keeping
 * the start of its lines in view when wider. Showing it moves focus by the
 * popover's own rules; `enhanceMenu`'s menu takes it.
 */
export function showPopoverAt(popover: HTMLElement, x: number, y: number): void {
  holdPopup(popover);
  release(popover);
  place(popover);
  // Safari 26.4 drops `none` here, so the popover is pointed at a name no
  // element declares, in place of its implicit anchor.
  popover.style.setProperty("position-anchor", AT_POINT);
  // The popover's own inset and margin would centre it.
  popover.style.inset = "auto";
  popover.style.margin = "0";
  // Measured at the window's corner, so the room right of the point does not
  // narrow it.
  popover.style.left = "0px";
  popover.style.top = "0px";
  if (!popover.matches(":popover-open")) {
    showPlaced(popover);
  }
  const v = view(popover);
  const room = v.height - 2 * EDGE;
  if (popover.offsetHeight > room) {
    const style = getComputedStyle(popover);
    const frame =
      style.boxSizing === "border-box" ? 0 : popover.offsetHeight - parseFloat(style.height);
    popover.style.maxHeight = `${String(room - frame)}px`;
    popover.style.overflowY = "auto";
  }
  // offsetWidth and offsetHeight, since the box an opening scale draws is
  // smaller than the one it lands at.
  const rtl = getComputedStyle(popover).direction === "rtl";
  const across = axis(x, popover.offsetWidth, !rtl, 0, [v.left, v.left + v.width]);
  const down = axis(y, popover.offsetHeight, true, GAP, [v.top, v.top + v.height]);
  popover.style.left = `${String(across.start)}px`;
  popover.style.top = `${String(down.start)}px`;
  popover.style.transformOrigin = `${across.after ? "left" : "right"} ${down.after ? "top" : "bottom"}`;
}

/**
 * Gives focus in a popover in the document's own tree back to the element
 * that opened it as it closes, where Safari, which focuses no button on a
 * press, would leave it on the page; one inside a shadow root is not held.
 * Once for the page however many parts call it, until every caller's signal
 * has aborted; a caller with no signal holds it for the page's life. The
 * library's own popovers do this without it.
 */
export function installAnchors(options: AnchorOptions = {}): void {
  holdPopups(options);
}
