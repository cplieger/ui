/**
 * anchor.ts — native popovers placed by CSS anchor positioning.
 * `installAnchors()` names each opener and its popover as a pair the moment
 * the opener is pressed, so `.cp-popover` sits by the button that opened it
 * and flips to stay in view; a popover shared by several buttons, such as one
 * menu for every row, follows the one pressed. `showPopoverAt()` opens a
 * popover at a point instead, as a context menu does.
 * @module
 */

import { shared } from "../../core/lifetime/lifetime.js";

export interface AnchorOptions {
  /** Ends this call's hold on the listener. Default: none, held for the
   *  page's life. */
  readonly signal?: AbortSignal;
}

const AT = "data-cp-at";
/** The `position-anchor` of a popover opened at a point; nothing has it. */
const AT_POINT = "--cp-at-point";
let seq = 0;

/** The popover `opener` opens: by `popovertarget`, or by `commandfor` with a
 *  popover command. */
function target(opener: Element): HTMLElement | null {
  const id =
    opener.getAttribute("popovertarget") ??
    ((opener.getAttribute("command") ?? "").endsWith("popover")
      ? opener.getAttribute("commandfor")
      : null);
  if (id === null) {
    return null;
  }
  const el =
    opener.getRootNode() instanceof ShadowRoot
      ? (opener.getRootNode() as ShadowRoot).getElementById(id)
      : document.getElementById(id);
  return el instanceof HTMLElement && el.hasAttribute("popover") ? el : null;
}

const names = new WeakMap<HTMLElement, string>();
const anchors = new WeakMap<HTMLElement, HTMLElement>();

/** The names in an `anchor-name` value: its dashed idents, so `none` and a
 *  CSS-wide keyword are none. */
function parse(value: string): string[] {
  return value
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n.startsWith("--"));
}

/** `value` less `names`, verbatim when it holds none of them. */
function without(value: string, names: readonly string[]): string {
  const list = parse(value);
  return list.some((n) => names.includes(n))
    ? list.filter((n) => !names.includes(n)).join(", ")
    : value;
}

/** Lists the names added here that the element had not, so a copy of it,
 *  which keeps the attribute with the inline declaration, tells them from
 *  its own. */
const ADDED = "data-cp-anchor-added";

/** What an element given names here declared before the first, verbatim
 *  with its priority, the names asked for since, those of them it did not
 *  have, and the declaration last written, so an edit by the element's own
 *  code since is told apart. */
interface Held {
  prior: string;
  priority: string;
  own: string[];
  added: string[];
  wrote: string;
}
const held = new WeakMap<HTMLElement, Held>();

/** Takes an edit made since `at.wrote` as the element's own declaration,
 *  less the names added here. */
function adopt(el: HTMLElement, at: Held): void {
  const now = el.style.getPropertyValue("anchor-name");
  const priority = el.style.getPropertyPriority("anchor-name");
  if (now === at.wrote && priority === at.priority) {
    return;
  }
  at.prior = without(now, at.added);
  at.priority = priority;
}

/** Declares the element's prior declaration, then, at its priority, the
 *  names it computes to with it, `inherit` or a `var()` resolved, and the
 *  names asked for that it lacks. Detached, it computes nothing, so its
 *  prior's names stand in. */
function declare(el: HTMLElement, at: Held): void {
  el.style.removeProperty("anchor-name");
  if (at.prior !== "") {
    el.style.setProperty("anchor-name", at.prior, at.priority);
  }
  const computed = at.own.length === 0 ? "" : getComputedStyle(el).getPropertyValue("anchor-name");
  const base = parse(computed === "" ? at.prior : computed);
  at.added = at.own.filter((n) => !base.includes(n));
  if (at.own.length === 0) {
    held.delete(el);
  }
  if (at.added.length === 0) {
    el.removeAttribute(ADDED);
  } else {
    el.style.setProperty("anchor-name", [...base, ...at.added].join(", "), at.priority);
    el.setAttribute(ADDED, at.added.join(", "));
  }
  at.wrote = el.style.getPropertyValue("anchor-name");
}

/** Adds `name` to `el`'s `anchor-name` list, beside the names it has, those
 *  its stylesheets give it among them, read as each name is added or
 *  removed. */
export function addAnchorName(el: HTMLElement, name: string): void {
  let at = held.get(el);
  if (at === undefined) {
    at = {
      prior: without(el.style.getPropertyValue("anchor-name"), parse(el.getAttribute(ADDED) ?? "")),
      priority: el.style.getPropertyPriority("anchor-name"),
      own: [],
      added: [],
      wrote: "",
    };
    held.set(el, at);
  } else {
    adopt(el, at);
  }
  if (!at.own.includes(name)) {
    at.own.push(name);
  }
  declare(el, at);
}

/** Takes out `name` where `addAnchorName` added it, leaving the others; a
 *  name the element had of its own stays. Once the last name added here is
 *  out, `el` has its own declaration back, or the one its code wrote since.
 *  A copy of an element given names here loses the copied ones the same
 *  way. */
export function removeAnchorName(el: HTMLElement, name: string): void {
  const at = held.get(el);
  if (at !== undefined) {
    adopt(el, at);
    at.own = at.own.filter((n) => n !== name);
    declare(el, at);
    return;
  }
  const copied = parse(el.getAttribute(ADDED) ?? "");
  if (!copied.includes(name)) {
    return;
  }
  const rest = without(el.style.getPropertyValue("anchor-name"), [name]);
  const priority = el.style.getPropertyPriority("anchor-name");
  el.style.removeProperty("anchor-name");
  if (rest !== "") {
    el.style.setProperty("anchor-name", rest, priority);
  }
  if (copied.length > 1) {
    el.setAttribute(ADDED, copied.filter((n) => n !== name).join(", "));
  } else {
    el.removeAttribute(ADDED);
  }
}

function nameOf(opener: HTMLElement): string {
  let name = names.get(opener);
  if (name === undefined) {
    name = `--cp-anchor-${String(++seq)}`;
    names.set(opener, name);
  }
  addAnchorName(opener, name);
  return name;
}

/** Ties `popover` to `opener`, so it sits by the opener when it opens. */
export function anchorTo(popover: HTMLElement, opener: HTMLElement): void {
  popover.removeAttribute(AT);
  for (const p of [
    "inset",
    "margin",
    "left",
    "top",
    "max-height",
    "overflow-y",
    "transform-origin",
  ]) {
    popover.style.removeProperty(p);
  }
  popover.style.setProperty("position-anchor", nameOf(opener));
  anchors.set(popover, opener);
}

/** The element `popover` sits by: its opener pressed last, or what
 *  `anchorTo` named. Null before either, and once it opened at a point. */
export function anchorOf(popover: HTMLElement): HTMLElement | null {
  return anchors.get(popover) ?? null;
}

/** How far a popover opened at a point keeps from the edges of the view. */
const EDGE = 8;
/** How far above the point a popover flipped over it ends, so the finger
 *  that pressed covers none of it. */
const GAP = 16;

/** The part of the window in view, in viewport pixels: what an on-screen
 *  keyboard and a pinch zoom leave of it. */
function view(): { left: number; top: number; width: number; height: number } {
  const vv = visualViewport;
  return vv === null
    ? { left: 0, top: 0, width: innerWidth, height: innerHeight }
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
 * menu: under the point and toward its own inline end, so right of it, or
 * left in a right-to-left context. Where a side would pass the edge of the
 * view, which an on-screen keyboard and a pinch zoom shrink, it opens across
 * the point, above it 16px clear; then it moves in to keep 8px from every
 * edge, and one taller than the view shrinks to fit and scrolls. Showing it
 * moves focus by the popover's own rules; `enhanceMenu`'s menu takes it.
 */
export function showPopoverAt(popover: HTMLElement, x: number, y: number): void {
  popover.setAttribute(AT, "");
  anchors.delete(popover);
  // Safari 26.4 drops `none` here and keeps the old opener's name, so the
  // popover is pointed at a name no element declares.
  popover.style.setProperty("position-anchor", AT_POINT);
  // The popover's own inset and margin would centre it.
  popover.style.inset = "auto";
  popover.style.margin = "0";
  // Measured at the window's corner, so the room right of the point does not
  // narrow it.
  popover.style.left = "0px";
  popover.style.top = "0px";
  popover.style.removeProperty("max-height");
  popover.style.removeProperty("overflow-y");
  if (!popover.matches(":popover-open")) {
    popover.showPopover();
  }
  const v = view();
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

function listen(signal: AbortSignal): void {
  // A click runs before the button's default action opens the popover, so
  // the pair is named in the press's own task.
  document.addEventListener(
    "click",
    (e) => {
      const from = e.composedPath()[0];
      const opener =
        from instanceof Element ? from.closest<HTMLElement>("[popovertarget], [commandfor]") : null;
      const pop = opener === null ? null : target(opener);
      if (opener !== null && pop !== null && !pop.contains(opener)) {
        anchorTo(pop, opener);
      }
    },
    { capture: true, signal },
  );
}

const page = shared((signal) => {
  listen(signal);
});

/**
 * Starts naming opener and popover pairs, once for the page however many
 * parts of it call this. The listener stays until every caller's signal has
 * aborted; a caller with no signal holds it for the page's life.
 */
export function installAnchors(options: AnchorOptions = {}): void {
  page.install(options);
}
