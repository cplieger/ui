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
 *  since `watchModals()`; undefined when it has not opened since. Each
 *  opening has its own, so an answer bound to one can tell a reopening. */
export function openingOf(dialog: HTMLDialogElement): number | undefined {
  drain();
  return opened.get(dialog);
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
