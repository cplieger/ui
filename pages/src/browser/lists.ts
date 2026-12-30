/**
 * lists.ts — the live lists of an app: its server says when a list has
 * changed, and the page reads it again.
 * @module
 */

import { liveLists, type LiveLists } from "@cplieger/httpwire/lists";

import type { Live } from "./live.ts";

export interface Where {
  /** The paths of the API's `lists.live` and `lists.now`. */
  readonly live: string;
  readonly now: string;
  /** The address of the script all tabs share. */
  readonly worker: string;
}

/** What keeps the lists right that the server speaks of. `make` is for tests. */
export const listsOf =
  (where: Where, make: typeof liveLists = liveLists) =>
  (changed: () => void, signal: AbortSignal): Live => {
    let lists: LiveLists | undefined;
    const open = (): LiveLists =>
      (lists ??= make({
        ...where,
        onAccount: () => {
          lists = undefined;
          changed();
        },
      }));
    signal.addEventListener("abort", () => {
      lists?.close();
    });
    return {
      show(options) {
        let by = open();
        let shown = by.show(options);
        return {
          now: () => {
            // They end with a sign-in, and the same person can come back.
            if (by !== open()) {
              by = open();
              shown = by.show(options);
            }
            return shown.now();
          },
          stop: () => {
            shown.stop();
          },
        };
      },
    };
  };
