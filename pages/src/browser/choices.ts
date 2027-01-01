/**
 * choices.ts — what a person can choose from, where another call knows it.
 * @module
 */

import type { Asked } from "../plan.ts";
import type { Send } from "./send.ts";
import { argsOf, at, isMissing, plain, type Here } from "./values.ts";

export interface Choice {
  readonly value: string;
  readonly text: string;
  readonly help?: string;
}
export type ReadChoices = (
  read: NonNullable<Asked["read"]>,
  here: Here,
  signal: AbortSignal,
) => Promise<readonly Choice[]>;

/** Reads every page of the call that has the choices. */
export const choicesBy =
  (send: Send): ReadChoices =>
  async ({ call, args, value, text }, here, signal) => {
    const all: Choice[] = [];
    let cursor: unknown;
    do {
      const own = { ...argsOf(args, here), ...(cursor !== undefined && { cursor }) };
      const answer = await send(call, own, { signal });
      if (!answer.ok) {
        throw new Error(`pages: "${call}" gave no choices`);
      }
      const items = at(answer.data, "/items");
      for (const item of Array.isArray(items) ? (items as readonly unknown[]) : []) {
        const [is, words] = [at(item, value), at(item, text)];
        if (!isMissing(is)) {
          all.push({ value: plain(is), text: plain(isMissing(words) ? is : words) });
        }
      }
      cursor = at(answer.data, "/next_cursor");
    } while (!isMissing(cursor));
    return all;
  };
