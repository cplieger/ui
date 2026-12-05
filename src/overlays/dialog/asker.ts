/**
 * asker.ts — the questions asked before something drops a person's changes:
 * `./form`'s unsaved-changes guard sets one on the dialog that holds its
 * form, which `./dialog`'s listeners ask before Escape, a close command or a
 * close request ends it, and the guard asks its own before a link leaves.
 * @internal
 * @module
 */

export interface Asker {
  /** Whether going on would drop something now. */
  readonly waiting: () => boolean;
  /** Asks; resolves whether the yes still holds when read, which it stops
   *  doing once what it was asked for, such as its dialog's opening, has
   *  ended. A no, or a question taken down, is false. */
  readonly ask: () => Promise<() => boolean>;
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
 * Asks each of `askers` that waits when its turn comes, in turn, and only
 * once every one said yes and every yes still holds drops what each one
 * asked still holds, so a no on a later question, or a yes outlived by what
 * it was for, leaves every change in place, and a change no question asked
 * about is never dropped. Resolves whether nothing waits now: false at a no,
 * at a yes that no longer holds, when one not asked has changes, or when a
 * listener cancelled a drop's reset.
 */
export async function askThenDrop(askers: readonly Asker[]): Promise<boolean> {
  const asked: [Asker, () => boolean][] = [];
  for (const asker of askers) {
    if (asker.waiting()) {
      asked.push([asker, await asker.ask()]);
    }
  }
  if (!asked.every(([, holds]) => holds())) {
    return false;
  }
  for (const [asker] of asked) {
    if (asker.waiting()) {
      asker.dropped();
    }
  }
  return askers.every((a) => !a.waiting());
}
