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
import { topModal, watchModals } from "../../core/top-modal/top-modal.js";
import { sentences } from "./region.js";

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

/** The pair of regions directly inside `host`, made, or made whole, if it
 *  is missing or has lost a region. */
function pairIn(host: Element): HTMLElement {
  let pair = [...host.children].find(
    (c): c is HTMLElement => c instanceof HTMLElement && c.hasAttribute(PAIR),
  );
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
    : pairIn(host).querySelector<HTMLElement>(`:scope > [data-cp-politeness="${politeness}"]`);
}

/** The words waiting in one politeness's pause, the latest per source in
 *  the order their sources last spoke, and the region emptied for them. */
interface Queue {
  readonly parts: Map<unknown, string>;
  region: HTMLElement | null;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const queues: Record<Politeness, Queue> = {
  polite: { parts: new Map(), region: null, timer: undefined },
  assertive: { parts: new Map(), region: null, timer: undefined },
};

/** True from a dialog's `beforetoggle` until the next task: its open or
 *  close has not finished, so no region is chosen yet. A microtask can run
 *  inside a call the browser makes itself (a command button, a dialog
 *  form), before the modal state changes. */
let settling = false;

const waiting: (() => void)[] = [];

/** Resolves everything `announced()` handed out once no words wait. */
function quiet(): void {
  if (queues.polite.parts.size === 0 && queues.assertive.parts.size === 0) {
    for (const resolve of waiting.splice(0)) {
      resolve();
    }
  }
}

/**
 * Resolves once no words wait in either pause: each written to its region,
 * or dropped because no region could take it.
 * @internal
 */
export function announced(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    quiet();
  });
}

/** Empties where the words will be read and starts the pause again. */
function wait(politeness: Politeness): void {
  const q = queues[politeness];
  clearTimeout(q.timer);
  q.timer = undefined;
  const to = destination(politeness);
  if (to === null) {
    q.parts.clear();
    q.region = null;
    quiet();
    return;
  }
  to.textContent = "";
  q.region = to;
  q.timer = setTimeout(() => {
    deliver(politeness);
  }, GAP_MS);
}

/** Writes the waiting words where they are read now. A region that is not
 *  the one emptied for them (a modal opened, closed or was removed, or the
 *  region was) is emptied first and written after its own pause, since a
 *  reader can miss a region filled in the change that makes it. */
function deliver(politeness: Politeness): void {
  const q = queues[politeness];
  q.timer = undefined;
  if (settling) {
    return;
  }
  if (destination(politeness) !== q.region) {
    wait(politeness);
    return;
  }
  const words = [...q.parts.values()].filter((w, i, all) => all.lastIndexOf(w) === i);
  if (q.region !== null && words.length > 0) {
    q.region.textContent = words.reduce(sentences);
  }
  q.parts.clear();
  q.region = null;
  quiet();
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
  if (!settling && destination(politeness) === null) {
    return;
  }
  const q = queues[politeness];
  const from = options.from === undefined ? Symbol() : options.from;
  for (const p of POLITENESS) {
    queues[p].parts.delete(from);
  }
  q.parts.set(from, message);
  if (settling) {
    clearTimeout(q.timer);
    q.timer = undefined;
  } else {
    wait(politeness);
  }
}

const page = shared((signal) => {
  watchModals();
  pairIn(document.body);
  for (const d of document.querySelectorAll("dialog")) {
    pairIn(d);
  }
  // A dialog's pair exists before it opens: its beforetoggle fires first,
  // inside the call.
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
      settling = true;
      setTimeout(() => {
        settling = false;
        for (const politeness of POLITENESS) {
          const q = queues[politeness];
          if (q.parts.size > 0 && (q.timer === undefined || destination(politeness) !== q.region)) {
            wait(politeness);
          }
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
      settling = false;
      for (const q of Object.values(queues)) {
        clearTimeout(q.timer);
        q.timer = undefined;
        q.parts.clear();
        q.region = null;
      }
      quiet();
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
