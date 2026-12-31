/**
 * calls.ts — what a call answers, and the sentence for one that failed.
 * @module
 */

import type { ClientResult } from "@cplieger/reactive/fetch";
import { tested, type FieldRefusal } from "@cplieger/ui/form";
import { textOf, type Thing } from "@cplieger/ui/list";

import type { App } from "./shown.ts";
import { say } from "./words.ts";

export type Answer = ClientResult<unknown, string>;
export type Failure = Extract<Answer, { readonly ok: false }>;

export const WORDS = {
  unreachable: "The server cannot be reached. Try again.",
  unread: "The server gave an answer that this page cannot read. Reload the page.",
};

/** Whether the app itself has answered, and not only something on the way to it,
 *  such as a proxy whose app is away. */
export const hasReached = (answer: Answer): boolean => {
  if (answer.ok) {
    return true;
  }
  switch (answer.failure) {
    case "network":
    case "timeout":
    case "cancelled":
    case "invalid":
      return false;
    case "unexpected":
      return answer.headers.has("Wire-Version");
    default:
      return true;
  }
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

/** Why nothing was done: at the fields the server names, where `isOurs` says
 *  that they are shown, and in one sentence for all else. */
export async function refusalsOf(
  failure: Failure,
  { words }: Pick<App, "words">,
  isOurs: (path: string) => boolean,
): Promise<readonly FieldRefusal[]> {
  const fields = "envelope" in failure ? (failure.envelope.fields ?? []) : [];
  const own: FieldRefusal[] = [];
  if (fields.some(({ path }) => isOurs(path))) {
    const texts = Object.fromEntries(
      fields.flatMap(({ code }) => {
        const text = words[`errors.${code}`];
        return text === undefined ? [] : [[code, text]];
      }),
    );
    const answer = await tested(Promise.resolve(failure), { texts });
    if ("refused" in answer) {
      own.push(...answer.refused.filter(({ field = "" }) => isOurs(field)));
    }
  }
  const text =
    own.length > 0 && own.length === fields.length ? undefined : whyOf(failure, { words });
  return text === undefined ? own : [...own, { text }];
}
