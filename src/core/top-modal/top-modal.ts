/**
 * top-modal.ts — the topmost open modal dialog, which everything else on the
 * page is inert under, live regions and popovers included.
 * @module
 * @internal
 */

/** Each dialog's last opening, in order. A dialog's `beforetoggle` fires
 *  inside `showModal()`, before it joins the top layer, so the last one
 *  opened is the one on top; DOM order says nothing about the top layer. */
const opened = new WeakMap<HTMLDialogElement, number>();
let count = 0;
let watching = false;

/** Starts watching dialogs open, once for the page, so a later
 *  `topModal()` ranks them. */
export function watchModals(): void {
  if (watching) {
    return;
  }
  watching = true;
  document.addEventListener(
    "beforetoggle",
    (e) => {
      if (e.target instanceof HTMLDialogElement && e.newState === "open") {
        count += 1;
        opened.set(e.target, count);
      }
    },
    { capture: true },
  );
}

/** Which opening of the page's dialogs `dialog`'s last one was, counted
 *  since `watchModals()`; undefined when it has not opened since. Each
 *  opening has its own, so an answer bound to one can tell a reopening. */
export const openingOf = (dialog: HTMLDialogElement): number | undefined => opened.get(dialog);

/**
 * The open modal dialog opened last, or null. Starts watching openings on
 * its first call; modals already open then rank below later ones, in DOM
 * order among themselves.
 */
export function topModal(): HTMLDialogElement | null {
  watchModals();
  const open = [...document.querySelectorAll("dialog")].filter((d) => d.matches(":modal"));
  open.sort((a, b) => (opened.get(a) ?? 0) - (opened.get(b) ?? 0));
  return open.at(-1) ?? null;
}
