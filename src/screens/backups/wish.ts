/**
 * wish.ts — a restore that this page has asked for, from the press until the
 * server says how it went: over a lost answer, an app that starts again, a
 * reload of the page and the wish of somebody else.
 * @module
 * @internal
 */

import type { Calls, Outcome, Refusal, Target } from "./calls.js";
import type { Change, State } from "./wire.js";

/** What this page has asked for. It is kept over a reload. */
export interface Wish {
  readonly wish: string;
  readonly target: Target;
  readonly agreed: readonly string[];
  /** What comes back, as a person was asked, such as "27 December, 02:00". */
  readonly title: string;
  /** The server is known to have it. */
  readonly isKnown?: true;
}

/** How a wish of this page ended. */
export type Ending =
  | { readonly how: "done"; readonly wish: Wish }
  | { readonly how: "refused"; readonly wish: Wish; readonly why: string; readonly file?: string }
  /** The server took it as little as the call that a person has seen fail. */
  | { readonly how: "not_taken"; readonly wish: Wish; readonly refusal: Refusal }
  /** A later one took its place in what the server says. */
  | { readonly how: "unclear"; readonly wish: Wish };

const KEY = "cp-backups-wish";

export interface Wishes {
  /** The one that is on its way. */
  now(): Wish | undefined;
  /** Asks for `target`. A refusal is given back, and then nothing is on its
   *  way. */
  ask(target: Target, agreed: readonly string[], title: string): Promise<Refusal | undefined>;
  /** Begins a reading of the state, which `hear` is given with what came. One
   *  that began before the server had answered to a wish knows nothing of it. */
  begin(): number;
  hear(state: State, reading: number): void;
}

/** `ended` is told of each wish that is over. */
export function wishes(
  calls: Pick<Calls, "bring">,
  store: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  ended: (ending: Ending) => void,
): Wishes {
  let mine = kept(store);
  let sending = false;
  /** Counts the readings and the answers in their order. */
  let turn = 0;
  let answered = 0;

  const keep = (wish: Wish | undefined): void => {
    mine = wish;
    if (wish === undefined) {
      store.removeItem(KEY);
    } else {
      store.setItem(KEY, JSON.stringify(wish));
    }
  };
  const send = async (wish: Wish): Promise<Outcome<string>> => {
    sending = true;
    const came = await calls.bring(wish.target, wish.agreed, wish.wish);
    sending = false;
    answered = turn += 1;
    if (mine?.wish === wish.wish) {
      if (came.kind === "done") {
        keep({ ...wish, isKnown: true });
      } else if (came.kind === "refused") {
        keep(undefined);
      }
    }
    return came;
  };
  const over = (ending: Ending): void => {
    keep(undefined);
    ended(ending);
  };
  const judge = (wish: Wish, change: Change | undefined): void => {
    if (change?.wish === wish.wish) {
      if (change.ended === undefined) {
        keep({ ...wish, isKnown: true });
      } else if (change.refused === undefined) {
        over({ how: "done", wish });
      } else {
        const { refused: why, file } = change;
        over({ how: "refused", wish, why, ...(file !== undefined && { file }) });
      }
    } else if (wish.isKnown === true) {
      over({ how: "unclear", wish });
    } else if (change === undefined || change.ended !== undefined) {
      // It never arrived, or its answer was lost: the server runs it once.
      void send(wish).then((came) => {
        if (came.kind === "refused") {
          ended({ how: "not_taken", wish, refusal: came.refusal });
        }
      });
    }
  };

  return {
    now: () => mine,
    ask: async (target, agreed, title) => {
      const wish: Wish = { wish: crypto.randomUUID(), target, agreed, title };
      keep(wish);
      const came = await send(wish);
      return came.kind === "refused" ? came.refusal : undefined;
    },
    begin: () => (turn += 1),
    hear: ({ change }, reading) => {
      if (mine !== undefined && !sending && reading > answered) {
        judge(mine, change);
      }
    },
  };
}

function kept(store: Pick<Storage, "getItem">): Wish | undefined {
  try {
    const wish = JSON.parse(store.getItem(KEY) ?? "null") as Wish | null;
    return typeof wish?.wish === "string" ? wish : undefined;
  } catch {
    return undefined;
  }
}
