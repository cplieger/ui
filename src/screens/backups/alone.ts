/**
 * alone.ts — follows the settings of a backup that come back alone, until the
 * app says how it went.
 * @module
 * @internal
 */

import type { Calls } from "./calls.js";

const SOON_MS = 2000;
/** After this long without an answer nobody waits any more, in ms. */
const LONG_MS = 120_000;

/** How it went: they are back; they are saved, and the app goes by all of them
 *  after its next start; nobody knows; or nothing has changed. */
export type AloneEnding =
  { readonly how: "back" | "late" | "unsure" } | { readonly how: "not"; readonly failed: string };

/** Waits for the end of `attempt`, or of one whose name was lost with the answer. */
export async function aloneEnds(
  ask: Pick<Calls, "attempt" | "state">,
  attempt: string | undefined,
  signal: AbortSignal,
): Promise<AloneEnding> {
  let heardAt = Date.now();
  while (!signal.aborted && Date.now() - heardAt < LONG_MS) {
    if (attempt === undefined) {
      // It may go on all the same, and nothing is typed over it meanwhile.
      const came = await ask.state();
      if (came.kind === "done") {
        heardAt = Date.now();
        if (came.value.running === undefined) {
          break;
        }
      }
    } else {
      const came = await ask.attempt(attempt);
      if (came.kind === "refused") {
        break;
      }
      if (came.kind === "done") {
        heardAt = Date.now();
        const { ended, failed, isSaved } = came.value;
        if (ended !== undefined) {
          return failed === undefined
            ? { how: "back" }
            : isSaved
              ? { how: "late" }
              : failed === "unknown"
                ? { how: "unsure" }
                : { how: "not", failed };
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, SOON_MS));
  }
  return { how: "unsure" };
}
