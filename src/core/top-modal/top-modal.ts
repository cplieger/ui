/**
 * top-modal.ts — the topmost open modal dialog, which everything else on the
 * page is inert under, live regions and popovers included.
 * @module
 * @internal
 */

/** Each dialog's last opening, in the order their `open` attributes were
 *  set. `showModal()` sets it as the dialog joins the top layer, after its
 *  `beforetoggle`, so a dialog opened from another's `beforetoggle` joins
 *  first and ranks below it; DOM order says nothing about the top layer. */
const opened = new WeakMap<HTMLDialogElement, number>();
let count = 0;
let watcher: MutationObserver | null = null;

function rank(records: readonly MutationRecord[]): void {
  for (const r of records) {
    if (r.target instanceof HTMLDialogElement && r.oldValue === null) {
      count += 1;
      opened.set(r.target, count);
    }
  }
}

/** Takes the openings not yet delivered to the observer, so a lookup in
 *  the same task as an opening sees it. */
function drain(): void {
  if (watcher !== null) {
    rank(watcher.takeRecords());
  }
}

/** Starts watching dialogs open, once for the page, so a later
 *  `topModal()` ranks them. */
export function watchModals(): void {
  if (watcher !== null) {
    return;
  }
  watcher = new MutationObserver(rank);
  watcher.observe(document, { subtree: true, attributeFilter: ["open"], attributeOldValue: true });
}

/** Which opening of the page's dialogs `dialog`'s last one was, counted
 *  since `watchModals()`; undefined when it has not opened since. */
function openingOf(dialog: HTMLDialogElement): number | undefined {
  drain();
  return opened.get(dialog);
}

/** One opening of a dialog, from its `showModal()` or `show()` until it
 *  closes, starts its exit, leaves the page or opens again. */
export interface Opening {
  /** Aborts once the opening has ended, a microtask later at most. */
  readonly signal: AbortSignal;
  /** Whether the opening has not ended, read now. */
  readonly live: () => boolean;
}

/** The mark `../../overlays/dialog`'s `closeDialog` sets while an exit
 *  plays in script: the opening ends as its exit starts. */
const LEAVING = "data-cp-leaving";

interface Held {
  readonly n: number | undefined;
  readonly ends: AbortController;
}

/** The live opening of each dialog one was asked for, watched until it
 *  ends. */
const held = new Map<HTMLDialogElement, Held>();
let ending: MutationObserver | null = null;

const current = (d: HTMLDialogElement, h: Held): boolean =>
  d.open && d.isConnected && !d.hasAttribute(LEAVING) && openingOf(d) === h.n;

function recheck(d: HTMLDialogElement): void {
  const h = held.get(d);
  if (h !== undefined && !current(d, h)) {
    held.delete(d);
    h.ends.abort();
  }
}

function sweep(): void {
  for (const d of [...held.keys()]) {
    recheck(d);
  }
  if (held.size === 0) {
    ending?.disconnect();
    ending = null;
  }
}

/**
 * `dialog`'s current opening, the same one for every caller until it ends;
 * an ended one for a dialog closed, leaving or out of the page. Whatever an
 * opening starts (a question, a consent, a request, a host for a toast)
 * holds it and does nothing for a later one.
 */
export function dialogOpening(dialog: HTMLDialogElement): Opening {
  watchModals();
  recheck(dialog);
  let h = held.get(dialog);
  if (h === undefined) {
    h = { n: openingOf(dialog), ends: new AbortController() };
    if (current(dialog, h)) {
      held.set(dialog, h);
      if (ending === null) {
        ending = new MutationObserver(sweep);
        ending.observe(document, {
          subtree: true,
          childList: true,
          attributeFilter: ["open", LEAVING],
        });
      }
    } else {
      h.ends.abort();
    }
  }
  const mine = h;
  return {
    signal: mine.ends.signal,
    live: () => {
      recheck(dialog);
      return !mine.ends.signal.aborted;
    },
  };
}

/** The open modal holding focus, itself or through its nearest open modal
 *  ancestor: only the top modal is not inert, so focus can be in no other. */
function focusedModal(): HTMLDialogElement | null {
  let at = document.activeElement?.closest("dialog") ?? null;
  while (at !== null && !at.matches(":modal")) {
    at = at.parentElement?.closest("dialog") ?? null;
  }
  return at;
}

/**
 * The open modal dialog opened last, or null. Starts watching openings on
 * its first call; modals already open then rank below later ones, and
 * among themselves the one holding focus is on top, else the last in DOM
 * order.
 */
export function topModal(): HTMLDialogElement | null {
  watchModals();
  drain();
  const open = [...document.querySelectorAll("dialog")].filter((d) => d.matches(":modal"));
  let top: HTMLDialogElement | null = null;
  let best = 0;
  for (const d of open) {
    const n = opened.get(d) ?? 0;
    if (n > best) {
      best = n;
      top = d;
    }
  }
  return top ?? focusedModal() ?? open.at(-1) ?? null;
}
