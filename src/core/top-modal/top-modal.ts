/**
 * top-modal.ts — the topmost open modal dialog, which everything else on the
 * page is inert under, live regions and popovers included, and each
 * dialog's current opening.
 * @module
 * @internal
 */

/** The mark `../../overlays/dialog`'s `closeDialog` sets while an exit
 *  plays in script: the opening ends as its exit starts. */
const LEAVING = "data-cp-leaving";

/** One opening of a dialog, from its `showModal()` or `show()` until it
 *  closes, starts its exit or leaves the page. */
export interface Opening {
  /** Aborts at the opening's close or exit start; a removal aborts it when
   *  `live()` next reads it. */
  readonly signal: AbortSignal;
  /** Whether the opening has not ended, read now. */
  readonly live: () => boolean;
}

const openings = new WeakMap<HTMLDialogElement, AbortController>();

/** Ends `dialog`'s current opening, if one was asked for. */
export function endOpening(dialog: HTMLDialogElement): void {
  openings.get(dialog)?.abort();
  openings.delete(dialog);
}

const showing = (d: HTMLDialogElement): boolean =>
  d.open && d.isConnected && !d.hasAttribute(LEAVING);

/**
 * `dialog`'s current opening, the same one for every caller until it ends;
 * an ended one for a dialog closed, leaving or out of the page. Whatever an
 * opening starts (a question, a consent, a request) holds it and does
 * nothing for a later one.
 */
export function dialogOpening(dialog: HTMLDialogElement): Opening {
  let ends = openings.get(dialog);
  if (ends !== undefined && !showing(dialog)) {
    endOpening(dialog);
    ends = undefined;
  }
  if (ends === undefined) {
    ends = new AbortController();
    if (showing(dialog)) {
      openings.set(dialog, ends);
      const mine = ends;
      dialog.addEventListener(
        "close",
        () => {
          if (openings.get(dialog) === mine) {
            endOpening(dialog);
          }
        },
        { once: true, signal: mine.signal },
      );
    } else {
      ends.abort();
    }
  }
  const mine = ends;
  return {
    signal: mine.signal,
    live: () => {
      if (!mine.signal.aborted && !showing(dialog)) {
        endOpening(dialog);
      }
      return !mine.signal.aborted;
    },
  };
}

/**
 * The open modal holding focus, itself or through its nearest open modal
 * ancestor, else the last open modal in DOM order, else null. Only the top
 * modal is not inert, so focus can be in no other; the DOM-order fallback
 * is for a top modal focus has left.
 */
export function topModal(): HTMLDialogElement | null {
  let at = document.activeElement?.closest("dialog") ?? null;
  while (at !== null && !at.matches(":modal")) {
    at = at.parentElement?.closest("dialog") ?? null;
  }
  return (
    at ?? [...document.querySelectorAll("dialog")].findLast((d) => d.matches(":modal")) ?? null
  );
}
