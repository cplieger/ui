/**
 * disclosure.ts — native `<details>` that glide open and shut in every
 * engine. CSS can take a height to `auto` only where `interpolate-size`
 * ships, so the height glides in script. `enhanceDisclosure()` glides one
 * `<details>`; sections that share a `name` open one at a time, the others
 * gliding shut as one opens, and `groupDisclosures()` changes that group
 * at run time. `glideShow()` glides any element in or out, such as a bar
 * that pushes the content under it.
 * @module
 */

import { reducedMotion, until } from "../../core/lifetime/lifetime.js";

export interface DisclosureOptions {
  /** Removes the listener and stops the glide. */
  readonly signal?: AbortSignal;
}

const CLOSING = "data-cp-closing";
const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";
const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

const glides = new WeakMap<HTMLElement, Animation>();
const enhanced = new WeakSet<HTMLDetailsElement>();

/** Glides `el`'s height from `from` to `to` pixels, then runs `done`. The
 *  end height holds until `done` commits the open or shut state. */
function glide(el: HTMLElement, from: number, to: number, done?: () => void): void {
  glides.get(el)?.cancel();
  const run = el.animate(
    [
      { blockSize: `${String(from)}px`, overflow: "clip" },
      { blockSize: `${String(to)}px`, overflow: "clip" },
    ],
    { duration: reducedMotion() ? 0 : 240, easing: EASE_OUT, fill: "forwards" },
  );
  glides.set(el, run);
  void run.finished.then(
    () => {
      done?.();
      run.cancel();
      glides.delete(el);
    },
    () => undefined,
  );
}

function summaryOf(d: HTMLDetailsElement): HTMLElement | null {
  return d.querySelector<HTMLElement>(":scope > summary");
}

/** The height `d` takes once shut: its start edge to its summary's end, the
 *  summary's end margin, then its end padding and border. The glide ends
 *  here, so the shut state draws the glide's last frame and nothing jumps
 *  back after it. */
function shutHeight(d: HTMLDetailsElement, summary: HTMLElement): number {
  const style = getComputedStyle(d);
  const end =
    Number.parseFloat(style.paddingBlockEnd) + Number.parseFloat(style.borderBlockEndWidth);
  // A shut section's hidden content box is its own formatting context, so
  // the summary's end margin stops at it, inside the section, in every form.
  const margin = Number.parseFloat(getComputedStyle(summary).marginBlockEnd);
  return summary.getBoundingClientRect().bottom - d.getBoundingClientRect().top + margin + end;
}

/** Glides `d` shut, keeping it open while it shrinks so its content stays
 *  drawn; the open state flips at the end. */
function shut(d: HTMLDetailsElement, summary: HTMLElement): void {
  const from = d.getBoundingClientRect().height;
  const to = shutHeight(d, summary);
  d.setAttribute(CLOSING, "");
  glide(d, from, to, () => {
    d.removeAttribute(CLOSING);
    d.open = false;
  });
}

/**
 * Glides `details` open and shut on a press of its summary. A `name` it
 * shares with other sections makes them one at a time: the browser's own
 * group would force shut the section just opened while a sibling is still
 * gliding, so the group is kept here under `data-cp-group`. The listener
 * sits on `details`, capturing, and answers a press of whichever summary is
 * its first child then, so a summary a re-render replaces keeps the glide
 * and a listener on the summary sees the press already handled. A second
 * call on an enhanced `details` does nothing until its signal aborts.
 */
export function enhanceDisclosure(
  details: HTMLDetailsElement,
  options: DisclosureOptions = {},
): void {
  const { signal } = options;
  if (summaryOf(details) === null || signal?.aborted === true || enhanced.has(details)) {
    return;
  }
  const name = details.getAttribute("name");
  if (name !== null) {
    details.removeAttribute("name");
    details.dataset["cpGroup"] = name;
  }
  enhanced.add(details);
  details.addEventListener(
    "click",
    (e) => {
      // A press in a nested section's summary is that section's.
      const summary = summaryOf(details);
      if (
        summary === null ||
        !(e.target instanceof Element) ||
        e.target.closest("summary") !== summary
      ) {
        return;
      }
      e.preventDefault();
      if (details.open && !details.hasAttribute(CLOSING)) {
        shut(details, summary);
        return;
      }
      const from = details.getBoundingClientRect().height;
      details.removeAttribute(CLOSING);
      const group = details.dataset["cpGroup"];
      if (group !== undefined) {
        const root = details.getRootNode() as Document | ShadowRoot;
        for (const other of root.querySelectorAll<HTMLDetailsElement>("details[data-cp-group]")) {
          const otherSummary = enhanced.has(other) ? summaryOf(other) : null;
          if (
            otherSummary !== null &&
            other !== details &&
            other.dataset["cpGroup"] === group &&
            other.open &&
            !other.hasAttribute(CLOSING)
          ) {
            shut(other, otherSummary);
          }
        }
      }
      details.open = true;
      glide(details, from, details.getBoundingClientRect().height);
    },
    until(signal, true),
  );
  signal?.addEventListener(
    "abort",
    () => {
      glides.get(details)?.finish();
      // finish() commits the shut a microtask later; a still-open section
      // given its name now would make the browser shut the open sibling.
      if (details.hasAttribute(CLOSING)) {
        details.removeAttribute(CLOSING);
        details.open = false;
      }
      enhanced.delete(details);
      const group = details.dataset["cpGroup"];
      if (group !== undefined) {
        details.setAttribute("name", group);
        delete details.dataset["cpGroup"];
      }
    },
    { once: true },
  );
}

/**
 * Puts `sections` in one group named `name`, so they open one at a time, or
 * with `null` lets each open on its own. Grouping keeps the first open
 * section open and glides the others shut. A section `enhanceDisclosure`
 * has not enhanced takes the `name` itself, and the browser shuts the
 * others at once.
 */
export function groupDisclosures(
  sections: Iterable<HTMLDetailsElement>,
  name: string | null,
): void {
  let kept = false;
  for (const d of sections) {
    if (!enhanced.has(d)) {
      if (name === null) {
        d.removeAttribute("name");
      } else {
        d.setAttribute("name", name);
      }
      continue;
    }
    if (name === null) {
      delete d.dataset["cpGroup"];
      continue;
    }
    d.dataset["cpGroup"] = name;
    if (d.open && !d.hasAttribute(CLOSING)) {
      const summary = summaryOf(d);
      if (kept && summary !== null) {
        shut(d, summary);
      }
      kept = true;
    }
  }
}

/** Shows or hides `el` by gliding its height, instead of letting the content
 *  under it jump. Showing an element already shown does nothing. */
export function glideShow(el: HTMLElement, show: boolean): void {
  if (show === !el.hidden && !glides.has(el)) {
    return;
  }
  if (show) {
    el.hidden = false;
    const to = el.getBoundingClientRect().height;
    glides.get(el)?.cancel();
    const run = el.animate(
      [
        { blockSize: "0px", opacity: 0, overflow: "clip" },
        { blockSize: `${String(to)}px`, opacity: 1, overflow: "clip" },
      ],
      { duration: reducedMotion() ? 0 : 240, easing: EASE_OUT },
    );
    glides.set(el, run);
    void run.finished.then(
      () => glides.delete(el),
      () => undefined,
    );
    return;
  }
  const from = el.getBoundingClientRect().height;
  glides.get(el)?.cancel();
  const run = el.animate(
    [
      { blockSize: `${String(from)}px`, opacity: 1, overflow: "clip" },
      { blockSize: "0px", opacity: 0, overflow: "clip" },
    ],
    { duration: reducedMotion() ? 0 : 240, easing: EASE_IN },
  );
  glides.set(el, run);
  void run.finished.then(
    () => {
      el.hidden = true;
      glides.delete(el);
    },
    () => undefined,
  );
}
