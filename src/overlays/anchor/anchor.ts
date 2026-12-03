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

/** The names in an `anchor-name` value; `none` is none. */
function parse(value: string): string[] {
  return value
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n !== "" && n !== "none");
}

/** What an element given names here declared before the first, verbatim
 *  with its priority, the names added since, and the declaration last
 *  written, so an edit by the element's own code since is told apart. */
interface Held {
  prior: string;
  priority: string;
  own: string[];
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
  const list = parse(now);
  at.prior = list.some((n) => at.own.includes(n))
    ? list.filter((n) => !at.own.includes(n)).join(", ")
    : now;
  at.priority = priority;
}

/** Declares the element's names: those of its prior declaration, else those
 *  its stylesheets give it, then the added ones, at the prior's priority.
 *  An inline declaration overrides the stylesheets' (a list row's first
 *  line is one of their anchors), so their names are read without it. */
function declare(el: HTMLElement, at: Held): void {
  el.style.removeProperty("anchor-name");
  if (at.own.length === 0) {
    held.delete(el);
    if (at.prior !== "") {
      el.style.setProperty("anchor-name", at.prior, at.priority);
    }
    return;
  }
  const base = parse(
    at.prior === "" ? getComputedStyle(el).getPropertyValue("anchor-name") : at.prior,
  );
  el.style.setProperty(
    "anchor-name",
    [...base.filter((n) => !at.own.includes(n)), ...at.own].join(", "),
    at.priority,
  );
  at.wrote = el.style.getPropertyValue("anchor-name");
}

/** Adds `name` to `el`'s `anchor-name` list, beside the names it has, those
 *  its stylesheets give it among them, read as each name is added or
 *  removed. */
export function addAnchorName(el: HTMLElement, name: string): void {
  let at = held.get(el);
  if (at === undefined) {
    at = {
      prior: el.style.getPropertyValue("anchor-name"),
      priority: el.style.getPropertyPriority("anchor-name"),
      own: [],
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

/** Takes `name` out of `el`'s `anchor-name` list, leaving the others; once
 *  the last name added here is out, `el` has its own declaration back, or
 *  the one its code wrote since. */
export function removeAnchorName(el: HTMLElement, name: string): void {
  const at = held.get(el);
  if (at !== undefined) {
    adopt(el, at);
    at.own = at.own.filter((n) => n !== name);
    // A copied element's own declaration can hold a name added here.
    if (parse(at.prior).includes(name)) {
      at.prior = parse(at.prior)
        .filter((n) => n !== name)
        .join(", ");
    }
    declare(el, at);
    return;
  }
  const list = parse(el.style.getPropertyValue("anchor-name"));
  if (!list.includes(name)) {
    return;
  }
  const priority = el.style.getPropertyPriority("anchor-name");
  el.style.removeProperty("anchor-name");
  if (list.length > 1) {
    el.style.setProperty("anchor-name", list.filter((n) => n !== name).join(", "), priority);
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
  for (const p of ["inset", "margin", "left", "top"]) {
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

/**
 * Opens `popover` with its corner at the point (`x`, `y`) in viewport
 * pixels, moved in so it stays inside the window. Showing it moves focus by
 * the popover's own rules; a menu enhanced by `enhanceMenu` takes it.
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
  popover.style.left = `${String(x)}px`;
  popover.style.top = `${String(y)}px`;
  if (!popover.matches(":popover-open")) {
    popover.showPopover();
  }
  const box = popover.getBoundingClientRect();
  const margin = 8;
  popover.style.left = `${String(Math.max(margin, Math.min(x, innerWidth - box.width - margin)))}px`;
  popover.style.top = `${String(Math.max(margin, Math.min(y, innerHeight - box.height - margin)))}px`;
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
