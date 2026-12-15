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
import { topModal } from "../../core/top-modal/top-modal.js";
import { sentences } from "./region.js";
import { isHTML, isTag } from "../../core/realm/realm.js";

export type Politeness = "polite" | "assertive";

export interface AnnouncerOptions {
  /** Removes the page's regions and the listener. */
  readonly signal?: AbortSignal;
}

export interface AnnounceOptions {
  /** What says the message, such as the element whose state it reads. A
   *  message from the same source within the pause replaces the waiting
   *  one at either politeness, so a held key reads only its last stop; one
   *  from another source joins it. Without it, each message is its own
   *  source. */
  readonly from?: unknown;
}

/** The pause between emptying a region and writing to it, so the same
 *  message twice is read twice. */
const GAP_MS = 100;

/** Marks a host's pair of regions for this script to find. A hook is an
 *  attribute, never a class: the stylesheet draws the pair as any visually
 *  hidden box. */
const PAIR = "data-cp-live-regions";
const POLITENESS = ["polite", "assertive"] as const;

/** Regions `destination` had to make again, which wait a pause before
 *  their first words. */
const remade = new WeakSet<HTMLElement>();

/** The pair of regions directly inside `host`, made, or made whole, if it
 *  is missing or has lost a region; each region made goes in `made`. */
function pairIn(host: Element, made?: WeakSet<HTMLElement>): HTMLElement {
  let pair = [...host.children].find((c): c is HTMLElement => isHTML(c) && c.hasAttribute(PAIR));
  if (pair === undefined) {
    pair = document.createElement("div");
    pair.className = "cp-visually-hidden";
    pair.setAttribute(PAIR, "");
    host.append(pair);
  }
  for (const politeness of POLITENESS) {
    if (pair.querySelector(`:scope > [data-cp-politeness="${politeness}"]`) === null) {
      const region = document.createElement("div");
      region.setAttribute("aria-live", politeness);
      region.setAttribute("aria-atomic", "true");
      region.dataset["cpPoliteness"] = politeness;
      pair.append(region);
      made?.add(region);
    }
  }
  return pair;
}

/** Where a message of `politeness` is read now: the topmost modal dialog's
 *  region, else the page's while an announcer is installed. */
function destination(politeness: Politeness): HTMLElement | null {
  const host = topModal() ?? (page.active ? document.body : null);
  return host === null
    ? null
    : pairIn(host, remade).querySelector<HTMLElement>(
        `:scope > [data-cp-politeness="${politeness}"]`,
      );
}

/** The words waiting in one politeness's pause, the latest per source in
 *  the order their sources last spoke, the region emptied for them, and
 *  whether the pause was already run again for a region that changed. */
interface Queue {
  readonly parts: Map<unknown, string>;
  region: HTMLElement | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  again: boolean;
}

const queues: Record<Politeness, Queue> = {
  polite: { parts: new Map(), region: null, timer: undefined, again: false },
  assertive: { parts: new Map(), region: null, timer: undefined, again: false },
};

/** Empties `to` for the waiting words and starts the pause again. */
function pause(politeness: Politeness, to: HTMLElement): void {
  const q = queues[politeness];
  clearTimeout(q.timer);
  to.textContent = "";
  remade.delete(to);
  q.region = to;
  q.timer = setTimeout(() => {
    deliver(politeness);
  }, GAP_MS);
}

/** Writes the waiting words where they are read now. A region other than
 *  the one emptied for them that holds words, or was made again just now,
 *  is emptied and written after one more pause, so a repeat is read again
 *  and a reader does not miss a region filled in the change that makes it. */
function deliver(politeness: Politeness): void {
  const q = queues[politeness];
  q.timer = undefined;
  const to = destination(politeness);
  if (to !== null && to !== q.region && (to.textContent !== "" || remade.has(to)) && !q.again) {
    q.again = true;
    pause(politeness, to);
    return;
  }
  const words = [...q.parts.values()].filter((w, i, all) => all.lastIndexOf(w) === i);
  if (to !== null && words.length > 0) {
    to.textContent = words.reduce(sentences);
  }
  q.parts.clear();
  q.region = null;
}

/**
 * Says `message` from the topmost modal dialog's regions, else the page's.
 * A message said again is read again. Within 100ms at the same politeness,
 * a message from another source is read after the first, in one update;
 * the same words replace it, and a message from the same source replaces
 * its waiting words at either politeness. With no announcer installed and
 * no dialog open, it does nothing.
 */
export function announce(
  message: string,
  politeness: Politeness = "polite",
  options: AnnounceOptions = {},
): void {
  const to = destination(politeness);
  if (to === null) {
    return;
  }
  const q = queues[politeness];
  const from = options.from === undefined ? Symbol() : options.from;
  for (const p of POLITENESS) {
    queues[p].parts.delete(from);
  }
  q.parts.set(from, message);
  q.again = false;
  pause(politeness, to);
}

const page = shared((signal) => {
  pairIn(document.body);
  for (const d of document.querySelectorAll("dialog")) {
    pairIn(d);
  }
  // A dialog's pair exists before it opens: its beforetoggle fires first.
  document.addEventListener(
    "beforetoggle",
    (e) => {
      const t = e.target;
      if (isTag(t, "dialog") && e.newState === "open") {
        pairIn(t);
      }
    },
    { capture: true, signal },
  );
  // A dialog's close empties its regions, so a message never waits there to
  // be read again when it next opens.
  document.addEventListener(
    "close",
    (e) => {
      const t = e.target;
      if (isTag(t, "dialog")) {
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
      for (const q of Object.values(queues)) {
        clearTimeout(q.timer);
        q.timer = undefined;
        q.parts.clear();
        q.region = null;
      }
      for (const pair of document.querySelectorAll(`[${PAIR}]`)) {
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
