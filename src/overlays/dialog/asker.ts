/**
 * asker.ts — the questions asked before something drops a person's changes: `./form`'s guard
 * sets one on the dialog holding its form, which `./dialog`'s listeners ask before Escape, a
 * close command or a close request ends it; the guard asks its own before a link leaves.
 * @internal
 * @module
 */

export interface Asker {
  /** Whether going on would drop something now. */
  readonly waiting: () => boolean;
  /** Asks; resolves whether the yes still holds when read, which it stops
   *  doing once what it was asked for, such as its dialog's opening, has
   *  ended. Once `signal` ends it resolves false, and the question is taken
   *  down when no other caller still waits on it. A no, or a question taken
   *  down, is false. */
  readonly ask: (signal?: AbortSignal) => Promise<() => boolean>;
  /** Drops what waits, once every question has had its yes. */
  readonly dropped: () => void;
}

const askers = new WeakMap<HTMLDialogElement, Set<Asker>>();

/** Sets `asker` on `dialog` beside any it has, until `signal` aborts. */
export function addAsker(dialog: HTMLDialogElement, asker: Asker, signal?: AbortSignal): void {
  let set = askers.get(dialog);
  if (set === undefined) {
    set = new Set();
    askers.set(dialog, set);
  }
  set.add(asker);
  signal?.addEventListener(
    "abort",
    () => {
      set.delete(asker);
    },
    { once: true },
  );
}

/** The askers set on `dialog`, in the order they were set. */
export function askersOf(dialog: HTMLDialogElement): readonly Asker[] {
  return [...(askers.get(dialog) ?? [])];
}

/**
 * Asks each of `askers` that waits, in turn, stopping at the first no, and
 * drops what each asked still holds only once every yes still holds and
 * `signal` has not ended; a change no question asked about is never dropped.
 * `before` runs between the last yes and the drops, and its false keeps all.
 * Resolves whether nothing waits now: false at a no, a yes that no longer
 * holds, an ended `signal`, one not asked that has changes, or a drop's
 * reset a listener cancelled.
 */
export async function askThenDrop(
  askers: readonly Asker[],
  signal?: AbortSignal,
  before?: () => Promise<boolean>,
): Promise<boolean> {
  const asked: [Asker, () => boolean][] = [];
  for (const asker of askers) {
    if (asker.waiting()) {
      const holds = await asker.ask(signal);
      if (!holds()) {
        return false;
      }
      asked.push([asker, holds]);
    }
  }
  const holds = (): boolean => signal?.aborted !== true && asked.every(([, held]) => held());
  if (!holds() || (before !== undefined && !((await before()) && holds()))) {
    return false;
  }
  for (const [asker] of asked) {
    if (asker.waiting()) {
      asker.dropped();
    }
  }
  return askers.every((a) => !a.waiting());
}
