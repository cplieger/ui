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
  /** Asks; resolves true when the person lets it go, false once `signal`
   *  aborts, which takes the question down. */
  readonly ask: (signal?: AbortSignal) => Promise<boolean>;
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
 * Asks each of `askers` that still waits, in turn, and only once every one
 * said yes drops what each still holds, so a no on a later question leaves
 * every earlier one's changes in place. Resolves whether nothing waits now:
 * false at a no, when a listener cancelled a drop's reset, when `signal`
 * aborts, or when `still` reads false once the answers are in, which drops
 * nothing.
 */
export async function askThenDrop(
  askers: readonly Asker[],
  still: () => boolean = () => true,
  signal?: AbortSignal,
): Promise<boolean> {
  const yes: Asker[] = [];
  for (const a of askers) {
    if (a.waiting()) {
      if (!(await a.ask(signal))) {
        return false;
      }
      yes.push(a);
    }
  }
  if (!still()) {
    return false;
  }
  for (const a of yes) {
    if (a.waiting()) {
      a.dropped();
    }
  }
  return yes.every((a) => !a.waiting());
}
