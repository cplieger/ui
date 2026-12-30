/**
 * calls.ts — what a call answers, and the sentence for one that failed.
 * @module
 */

import type { ClientResult } from "@cplieger/reactive/fetch";
import { textOf, type Thing } from "@cplieger/ui/list";

import type { App } from "./shown.ts";
import { say } from "./words.ts";

export type Answer = ClientResult<unknown, string>;
export type Failure = Extract<Answer, { readonly ok: false }>;

export const WORDS = {
  unreachable: "The server cannot be reached. Try again.",
  unread: "The server gave an answer that this page cannot read. Reload the page.",
};

/** What `detail` says beside the code, as far as a sentence can hold it. */
const fillOf = (detail: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, Thing>> =>
  Object.fromEntries(
    Object.entries(detail).filter(([, one]) => ["string", "number"].includes(typeof one)),
  ) as Readonly<Record<string, Thing>>;

/** The sentence for an answer that failed, or `undefined` where a person has
 *  stopped it themselves. */
export function whyOf(failure: Failure, { words }: Pick<App, "words">): string | undefined {
  switch (failure.failure) {
    case "cancelled":
      return undefined;
    case "network":
    case "timeout":
      return WORDS.unreachable;
    case "http":
    case "refused": {
      const sentence = words[`errors.${failure.code}`];
      return sentence === undefined
        ? WORDS.unread
        : textOf(say(sentence, fillOf(failure.envelope.detail)));
    }
    default:
      return WORDS.unread;
  }
}
