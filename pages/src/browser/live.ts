/**
 * live.ts — what keeps a list on the page right.
 * @module
 */

import type { Answer } from "./calls.ts";

export interface Reading {
  readonly signal: AbortSignal;
  /** Nobody asked for it, so it does not keep a sign-in alive. */
  readonly passive?: true;
}

/** What keeps a list right: it reads, draws what came, and reads again when
 *  something has changed. `@cplieger/httpwire/lists` is one, `still` another. */
export interface Live {
  show(options: {
    /** The name of the call that `read` sends. */
    readonly call: string;
    readonly read: (reading: Reading) => Promise<Answer>;
    readonly draw: (data: unknown) => void;
    readonly clear: () => void;
    readonly onState: (state: {
      readonly is: "current" | "behind" | "refused";
      readonly since: number;
    }) => void;
  }): {
    /** Reads now, and ends when that is drawn, or says that it was not. It
     *  never rejects. */
    now(): Promise<{ readonly ok: boolean }>;
    stop(): void;
  };
}

/** For an app that says no news: it reads at the start and when it is asked. */
export const still: Live = {
  show({ read, draw, onState }) {
    const life = new AbortController();
    const { signal } = life;
    let since = Date.now();
    const once = async (): Promise<{ ok: boolean }> => {
      const begun = Date.now();
      const answer = await read({ signal });
      if (signal.aborted) {
        return { ok: false };
      }
      if (answer.ok) {
        since = begun;
        draw(answer.data);
      } else {
        onState({ is: "behind", since });
      }
      return { ok: answer.ok };
    };
    let last: Promise<unknown> = once().catch((error: unknown) => {
      reportError(error);
    });
    /** The reading that begins when the last one is over, for all who ask. */
    let next: Promise<{ ok: boolean }> | undefined;
    return {
      now: () => {
        next ??= last.then(() => {
          next = undefined;
          const own = once();
          last = own.catch(() => undefined);
          return own;
        });
        return next;
      },
      stop: () => {
        life.abort();
      },
    };
  },
};
