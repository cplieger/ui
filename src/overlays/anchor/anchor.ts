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

/** Per element given names here: its own `anchor-name` declaration before
 *  the first, and the names added since. */
const added = new WeakMap<HTMLElement, { prior: string; own: string[] }>();

/** Declares the element's names: those of its prior declaration, else those
 *  its stylesheets give it, then the added ones. An inline declaration
 *  overrides the stylesheets' (a list row's first line is one of their
 *  anchors), so their names are read without it and kept. */
function declare(el: HTMLElement, at: { prior: string; own: string[] }): void {
  el.style.removeProperty("anchor-name");
  if (at.own.length === 0) {
    added.delete(el);
    if (at.prior !== "") {
      el.style.setProperty("anchor-name", at.prior);
    }
    return;
  }
  const base = parse(
    at.prior === "" ? getComputedStyle(el).getPropertyValue("anchor-name") : at.prior,
  );
  el.style.setProperty(
    "anchor-name",
    [...base.filter((n) => !at.own.includes(n)), ...at.own].join(", "),
  );
}

/** Adds `name` to `el`'s `anchor-name` list, beside the names it has, those
 *  its stylesheets give it among them, read as each name is added or
 *  removed. */
export function addAnchorName(el: HTMLElement, name: string): void {
  let at = added.get(el);
  if (at === undefined) {
    at = { prior: el.style.getPropertyValue("anchor-name"), own: [] };
    added.set(el, at);
  }
  if (!at.own.includes(name)) {
    at.own.push(name);
  }
  declare(el, at);
}

/** Takes `name` out of `el`'s `anchor-name` list, leaving the others; once
 *  the last name added here is out, `el` has its own declaration back. */
export function removeAnchorName(el: HTMLElement, name: string): void {
  const at = added.get(el);
  if (at !== undefined) {
    at.own = at.own.filter((n) => n !== name);
    at.prior = parse(at.prior)
      .filter((n) => n !== name)
      .join(", ");
    declare(el, at);
    return;
  }
  const list = parse(el.style.getPropertyValue("anchor-name")).filter((n) => n !== name);
  if (list.length === 0) {
    el.style.removeProperty("anchor-name");
  } else {
    el.style.setProperty("anchor-name", list.join(", "));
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
  popover.style.setProperty("position-anchor", "none");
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
