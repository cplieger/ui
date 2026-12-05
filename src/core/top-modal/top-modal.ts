/**
 * top-modal.ts — the topmost open modal dialog, which everything else on the
 * page is inert under, live regions and popovers included, and each
 * dialog's current opening.
 * @module
 * @internal
 */

/** One opening of a dialog, from its `showModal()` or `show()` until it
 *  closes or leaves the page. */
export interface Opening {
  /** Aborts at the opening's close; a removal aborts it when `live()` next
   *  reads it. */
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

const showing = (d: HTMLDialogElement): boolean => d.open && d.isConnected;

/**
 * `dialog`'s current opening, the same one for every caller until it ends;
 * an ended one for a dialog closed or out of the page. Whatever an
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
      // The close event is queued, so a close and reopen in one task ends
      // the old opening at the reopen, and that close event finds the
      // dialog open and ends nothing.
      dialog.addEventListener(
        "beforetoggle",
        (e) => {
          if (e.newState === "open" && openings.get(dialog) === mine) {
            endOpening(dialog);
          }
        },
        { signal: mine.signal },
      );
      dialog.addEventListener(
        "close",
        () => {
          if (openings.get(dialog) === mine && !showing(dialog)) {
            endOpening(dialog);
          }
        },
        { signal: mine.signal },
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
