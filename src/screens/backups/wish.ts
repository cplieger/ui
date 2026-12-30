/**
 * wish.ts — a restore that this page has asked for, from the press until the
 * server says how it went: over a lost answer, an app that starts again, a
 * reload of the page and the wish of somebody else. It is sent once: what
 * erases everything never goes out again by itself.
 * @module
 * @internal
 */

import type { Calls, Refusal, Target } from "./calls.js";
import type { Kept } from "./kept.js";
import type { State } from "./wire.js";

/** What this page has asked for. It is kept over a reload. */
export interface Wish {
  readonly wish: string;
  readonly target: Target;
  readonly agreed: readonly string[];
  /** What comes back, as a person was asked, such as "27 December, 02:00". */
  readonly title: string;
  /** The time of the change that the server told of before this one. */
  readonly before?: string;
  /** The server is known to have it. */
  readonly isKnown?: true;
}

/** How a wish of this page ended. */
export type Ending =
  | { readonly how: "done"; readonly wish: Wish }
  | { readonly how: "refused"; readonly wish: Wish; readonly why: string; readonly file?: string }
  /** It never reached the server. */
  | { readonly how: "not_heard"; readonly wish: Wish }
  /** Another one took its place in what the server says. */
  | { readonly how: "unclear"; readonly wish: Wish };

/** After a lost answer the server may need this long to write the wish down,
 *  in ms: it looks into a folder that can be slow. */
const HEARD_MS = 30_000;

export interface Wishes {
  /** The one that is on its way. */
  now(): Wish | undefined;
  /** Asks for `target`. `before` is the time of the last change known. A
   *  refusal is given back, and then nothing is on its way. */
  ask(
    target: Target,
    agreed: readonly string[],
    title: string,
    before: string | undefined,
  ): Promise<Refusal | undefined>;
  /** Begins a reading of the state, which `hear` is given with what came. One
   *  that began before the server had answered to a wish knows nothing of it. */
  begin(): Reading;
  hear(state: State, reading: Reading): void;
}
interface Reading {
  readonly turn: number;
  /** When it began, however late it came. */
  readonly at: number;
}

/** `store` keeps the wish over a reload, and `ended` is told of each that is over. */
export function wishes(
  calls: Pick<Calls, "bring">,
  store: Kept,
  ended: (ending: Ending) => void,
): Wishes {
  let mine = read(store.get());
  let sending = false;
  /** Tells the press that the server has the wish, whether its answer came or not. */
  let arrived = (): void => undefined;
  /** When the answer came or was lost. After a reload nobody knows. */
  let answeredAt = Date.now();
  /** Counts the readings and the answers in their order. */
  let turn = 0;
  let answered = 0;

  const keep = (wish: Wish | undefined): void => {
    mine = wish;
    store.set(wish && JSON.stringify(wish));
  };
  const over = (ending: Ending): void => {
    keep(undefined);
    ended(ending);
  };

  return {
    now: () => mine,
    ask: async (target, agreed, title, before) => {
      const wish: Wish = {
        wish: crypto.randomUUID(),
        target,
        agreed,
        title,
        ...(before !== undefined && { before }),
      };
      keep(wish);
      sending = true;
      const heard = new Promise<undefined>((resolve) => {
        arrived = () => {
          resolve(undefined);
        };
      });
      const sent = calls.bring(target, agreed, wish.wish).then((came) => {
        if (mine?.wish !== wish.wish) {
          return undefined;
        }
        sending = false;
        answered = turn += 1;
        answeredAt = Date.now();
        if (came.kind === "refused") {
          keep(undefined);
          return came.refusal;
        }
        if (came.kind === "done") {
          keep({ ...wish, isKnown: true });
        }
        return undefined;
      });
      return Promise.race([sent, heard]);
    },
    begin: () => ({ turn: (turn += 1), at: Date.now() }),
    hear: ({ change }, reading) => {
      const wish = mine;
      if (wish === undefined) {
        return;
      }
      if (change?.wish === wish.wish) {
        arrived();
        if (change.ended === undefined) {
          keep({ ...wish, isKnown: true });
        } else if (change.refused === undefined) {
          over({ how: "done", wish });
        } else {
          const { refused: why, file } = change;
          over({ how: "refused", wish, why, ...(file !== undefined && { file }) });
        }
      } else if (sending || reading.turn <= answered) {
        return;
      } else if (wish.isKnown === true || change?.asked !== wish.before) {
        over({ how: "unclear", wish });
      } else if (reading.at - answeredAt >= HEARD_MS) {
        over({ how: "not_heard", wish });
      }
    },
  };
}

function read(text = "null"): Wish | undefined {
  try {
    const wish = JSON.parse(text) as Wish | null;
    return typeof wish?.wish === "string" ? wish : undefined;
  } catch {
    return undefined;
  }
}
