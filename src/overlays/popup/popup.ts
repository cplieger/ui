/**
 * popup.ts — what a popover needs past what the platform does: focus in it
 * goes back as it closes to the element that opened it, or, opened with
 * none, to what had focus as it opened. The platform gives a manual
 * popover's focus to nothing, and an auto one's to what had focus before,
 * which after a press in Safari is not the button (https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus);
 * and one `showPopoverAt` opened at a point is placed by its anchor again
 * the next time something opens it. `installAnchors()` holds every popover
 * in the document's own tree this way.
 * @module
 */

import { shared, until } from "../../core/lifetime/lifetime.js";
import { isHTML } from "../../core/realm/realm.js";
import { setAttr } from "../../core/tree/tree.js";

/** Marks a popover the script placed at a point. */
const AT = "data-cp-at";

/** What the script writes on a popover it places at a point. */
const PLACED = [
  "position-anchor",
  "inset",
  "margin",
  "left",
  "top",
  "max-height",
  "overflow-y",
  "transform-origin",
];

/** What each open popover gives focus back to as it closes. */
const sources = new WeakMap<HTMLElement, (Element & HTMLOrSVGElement) | null>();
/** What the page's own inline style gave each property the script writes
 *  on a placed popover, put back as its anchor places it again. */
const placed = new WeakMap<HTMLElement, Map<string, readonly [string, string]>>();
/** Popovers `showPopoverAt` is opening, which keep the place it writes. */
const pointing = new WeakSet<HTMLElement>();
/** How many holds each popover has of its own, which the page's skips. */
const holds = new WeakMap<HTMLElement, number>();
/** Popovers held for the page's life, which a second such hold skips. */
const forLife = new WeakSet<HTMLElement>();

/** Takes `popover` off the place the script wrote. */
function release(popover: HTMLElement): void {
  const own = placed.get(popover);
  if (own === undefined) {
    return;
  }
  placed.delete(popover);
  popover.removeAttribute(AT);
  restore(popover, own);
}

/** Puts back the page's own inline style for each property the script writes. */
function restore(popover: HTMLElement, own: ReadonlyMap<string, readonly [string, string]>): void {
  for (const p of PLACED) {
    popover.style.removeProperty(p);
    const was = own.get(p);
    if (was !== undefined) {
      popover.style.setProperty(p, was[0], was[1]);
    }
  }
}

/** Marks `popover` as placed at a point, keeping what the page's inline
 *  style gave the properties the script then writes, or puts that style
 *  back on one placed already. */
export function place(popover: HTMLElement): void {
  const was = placed.get(popover);
  if (was !== undefined) {
    restore(popover, was);
  } else {
    const s = popover.style;
    const own = new Map<string, readonly [string, string]>();
    for (const p of PLACED) {
      if (s.getPropertyValue(p) !== "") {
        own.set(p, [s.getPropertyValue(p), s.getPropertyPriority(p)]);
      }
    }
    placed.set(popover, own);
  }
  setAttr(popover, AT, "");
}

/** Opens `popover` where the script placed it, keeping that place. */
export function showPlaced(popover: HTMLElement): void {
  pointing.add(popover);
  try {
    popover.showPopover();
  } finally {
    pointing.delete(popover);
  }
}

/** The focused element of `popover`'s document, inside every shadow root
 *  that holds it, where the document reads the shadow host. */
function focused(popover: HTMLElement): (Element & HTMLOrSVGElement) | null {
  let at = popover.ownerDocument.activeElement;
  while (at?.shadowRoot?.activeElement != null) {
    at = at.shadowRoot.activeElement;
  }
  // Whatever holds focus is an HTMLOrSVGElement, so it has focus().
  return at as (Element & HTMLOrSVGElement) | null;
}

function toggled(popover: HTMLElement, e: ToggleEvent): void {
  if (e.newState === "open") {
    sources.set(popover, isHTML(e.source) ? e.source : focused(popover));
    if (!pointing.has(popover)) {
      release(popover);
    }
    return;
  }
  const source = sources.get(popover) ?? null;
  // Focus moved out first stays where it landed, as the platform leaves it.
  if (source?.isConnected === true && popover.matches(":focus-within")) {
    source.focus({ preventScroll: true });
  }
}

/** Holds `popover` as the page's hold does, wherever it is, a shadow root
 *  included, until `signal` aborts. */
export function holdPopup(popover: HTMLElement, signal?: AbortSignal): void {
  if (signal?.aborted === true || (signal === undefined && forLife.has(popover))) {
    return;
  }
  if (signal === undefined) {
    forLife.add(popover);
  }
  holds.set(popover, (holds.get(popover) ?? 0) + 1);
  popover.addEventListener(
    "beforetoggle",
    (e) => {
      toggled(popover, e);
    },
    until(signal),
  );
  signal?.addEventListener(
    "abort",
    () => {
      holds.set(popover, (holds.get(popover) ?? 1) - 1);
    },
    { once: true },
  );
}

const page = shared((signal) => {
  // beforetoggle does not bubble, so the page hears it on the way down.
  document.addEventListener(
    "beforetoggle",
    (e) => {
      const t = e.target;
      if (isHTML(t) && (holds.get(t) ?? 0) === 0) {
        toggled(t, e);
      }
    },
    { capture: true, signal },
  );
});

/** Holds every popover in the document's own tree, since beforetoggle does
 *  not cross a shadow root, once however many parts call it, until every
 *  caller's signal has aborted. */
export function holdPopups(options: { readonly signal?: AbortSignal } = {}): void {
  page.install(options);
}
