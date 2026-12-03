/**
 * announce.ts — says a message to a screen reader without showing it.
 * `showModal()` makes everything outside the topmost modal dialog inert,
 * live regions included, so `announce()` writes to a polite and an
 * assertive region inside that dialog, and to the page's own pair when no
 * modal is open. Any modal dialog works, whoever opened it.
 * `installAnnouncer()` makes the page's pair and gives each modal its pair
 * as it opens, since a screen reader can miss a region made in the same
 * change that fills it.
 * @module
 */

import { shared } from "../../core/lifetime/lifetime.js";
import { cancelRegion, sentences, writeRegion } from "./region.js";

export type Politeness = "polite" | "assertive";

export interface AnnouncerOptions {
  /** Removes the page's regions and the listener. */
  readonly signal?: AbortSignal;
}

export interface AnnounceOptions {
  /** What says the message, such as the element whose state it reads. A
   *  message from the same source within the pause replaces the waiting
   *  one, so a held key reads only its last stop; one from another source
   *  joins it. Without it, each message is its own source. */
  readonly from?: unknown;
}

/** Marks a host's pair of regions for this script to find. A hook is an
 *  attribute, never a class: the stylesheet draws the pair as any visually
 *  hidden box. */
const PAIR = "data-cp-live-regions";

/** The pair of regions directly inside `host`, made if it has none. */
function pairIn(host: Element): HTMLElement {
  const own = [...host.children].find(
    (c): c is HTMLElement => c instanceof HTMLElement && c.hasAttribute(PAIR),
  );
  if (own !== undefined) {
    return own;
  }
  const pair = document.createElement("div");
  pair.className = "cp-visually-hidden";
  pair.setAttribute(PAIR, "");
  for (const politeness of ["polite", "assertive"] as const) {
    const region = document.createElement("div");
    region.setAttribute("aria-live", politeness);
    region.setAttribute("aria-atomic", "true");
    region.dataset["cpPoliteness"] = politeness;
    pair.append(region);
  }
  host.append(pair);
  return pair;
}

/** `host`'s region of `politeness`. */
function regionIn(host: Element, politeness: Politeness): HTMLElement | null {
  return pairIn(host).querySelector<HTMLElement>(`[data-cp-politeness="${politeness}"]`);
}

/** The topmost open modal dialog, the last in the top layer. */
function topModal(): HTMLDialogElement | null {
  const open = [...document.querySelectorAll("dialog")].filter((d) => d.matches(":modal"));
  return open.at(-1) ?? null;
}

/** The region each politeness last wrote to. */
const lastRegion = new Map<Politeness, HTMLElement>();

interface Part {
  from: unknown;
  words: string;
}

/** The messages waiting in each region's pause, oldest first, with their
 *  sources. Stale once the region's pause has ended. */
const waiting = new WeakMap<HTMLElement, Part[]>();

/** Words a dialog's beforetoggle took out of their pause, until the next
 *  task, when the dialog's open or close has finished. A microtask can run
 *  inside a call the browser makes itself (a command button, a dialog
 *  form), and toggle and close come after a pause already due in Firefox
 *  and WebKit. */
const held = new Map<Politeness, Part[]>();

/**
 * Says `message` from the topmost modal dialog's regions, else the page's.
 * A message said again is read again. Within 100ms at the same politeness,
 * a message from another source is read after the first, in one update,
 * and one from the same source replaces it. With no announcer installed
 * and no dialog open, it does nothing.
 */
export function announce(
  message: string,
  politeness: Politeness = "polite",
  options: AnnounceOptions = {},
): void {
  const host = topModal() ?? (page.active ? document.body : null);
  if (host === null) {
    return;
  }
  const region = regionIn(host, politeness);
  if (region === null) {
    return;
  }
  const from = options.from ?? Symbol();
  // A modal that opened in the pause made the last region inert, so its
  // waiting words move here.
  const parts = held.get(politeness) ?? [];
  held.delete(politeness);
  for (const r of new Set([lastRegion.get(politeness) ?? region, region])) {
    if (cancelRegion(r) !== undefined) {
      parts.push(...(waiting.get(r) ?? []));
    }
    waiting.delete(r);
  }
  const kept = parts.filter((p) => p.from !== from && p.words !== message);
  kept.push({ from, words: message });
  lastRegion.set(politeness, region);
  waiting.set(region, kept);
  writeRegion(region, kept.map((p) => p.words).reduce(sentences));
}

/** Takes the words waiting in `region` out of its pause into `held`. */
function hold(politeness: Politeness, region: HTMLElement | null | undefined): void {
  if (region === null || region === undefined) {
    return;
  }
  if (cancelRegion(region) !== undefined) {
    held.set(politeness, [...(held.get(politeness) ?? []), ...(waiting.get(region) ?? [])]);
  }
  waiting.delete(region);
}

/** Writes the held words into the topmost modal's regions, else the page's,
 *  since a region a modal made inert, or a closed dialog's, is never read. */
function release(): void {
  const host = topModal() ?? document.body;
  for (const [politeness, moved] of held) {
    held.delete(politeness);
    const to = regionIn(host, politeness);
    if (to === null) {
      continue;
    }
    const parts = [...(cancelRegion(to) !== undefined ? (waiting.get(to) ?? []) : []), ...moved];
    lastRegion.set(politeness, to);
    waiting.set(to, parts);
    writeRegion(to, parts.map((p) => p.words).reduce(sentences));
  }
}

const page = shared((signal) => {
  pairIn(document.body);
  for (const d of document.querySelectorAll("dialog")) {
    pairIn(d);
  }
  // A dialog's pair exists before it opens: its beforetoggle fires first,
  // inside the call. It cannot tell show() from showModal(), so the waiting
  // words are held until the next task, when the dialog's open or close has
  // finished.
  document.addEventListener(
    "beforetoggle",
    (e) => {
      const t = e.target;
      if (!(t instanceof HTMLDialogElement)) {
        return;
      }
      if (e.newState === "open") {
        pairIn(t);
      }
      for (const politeness of ["polite", "assertive"] as const) {
        hold(
          politeness,
          e.newState === "open" ? lastRegion.get(politeness) : regionIn(t, politeness),
        );
      }
      setTimeout(() => {
        if (!signal.aborted) {
          release();
        }
      }, 0);
    },
    { capture: true, signal },
  );
  // A dialog's close empties its regions, so a message never waits there to
  // be read again when it next opens.
  document.addEventListener(
    "close",
    (e) => {
      const t = e.target;
      if (t instanceof HTMLDialogElement) {
        for (const r of pairIn(t).children) {
          r.textContent = "";
        }
      }
    },
    { capture: true, signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      held.clear();
      for (const pair of document.querySelectorAll(`[${PAIR}]`)) {
        for (const r of pair.children) {
          cancelRegion(r);
        }
        pair.remove();
      }
    },
    { once: true },
  );
});

/**
 * Makes the page's regions and gives every modal dialog its own pair before
 * it opens, once for the page however many parts of it call this. The
 * regions stay until every caller's signal has aborted.
 */
export function installAnnouncer(options: AnnouncerOptions = {}): void {
  page.install(options);
}
