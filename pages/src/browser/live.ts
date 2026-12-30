/**
 * live.ts — what keeps a list on the page right.
 * @module
 */

import type { Answer } from "./calls.ts";

export interface Reading {
  readonly signal: AbortSignal;
}

/** What keeps a list right: it reads, draws what came, and reads again when
 *  something has changed. `@cplieger/httpwire/lists` is one, `still` another. */
export interface Live {
  show(options: {
    readonly read: (reading: Reading) => Promise<Answer>;
    readonly draw: (data: unknown) => void;
    readonly clear: () => void;
    readonly onState: (state: {
      readonly is: "current" | "behind" | "refused";
      readonly since: number;
    }) => void;
  }): {
    /** Reads now, and ends when that is drawn or has failed. */
    now(): Promise<unknown>;
    stop(): void;
  };
}

/** For an app that says no news: it reads at the start and when it is asked. */
export const still: Live = {
  show({ read, draw, onState }) {
    let life = new AbortController();
    let since = Date.now();
    const now = async (): Promise<void> => {
      life.abort();
      life = new AbortController();
      const { signal } = life;
      const begun = Date.now();
      const answer = await read({ signal });
      if (signal.aborted) {
        return;
      }
      if (answer.ok) {
        since = begun;
        draw(answer.data);
      } else {
        onState({ is: "behind", since });
      }
    };
    now().catch((error: unknown) => {
      reportError(error);
    });
    return {
      now,
      stop: () => {
        life.abort();
      },
    };
  },
};
