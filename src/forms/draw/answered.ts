/**
 * answered.ts — what came of a call that saves, as a form takes it: stored,
 * refused at its fields, or to be laid over what stands there now.
 * @module
 */

import type { EnvelopeField, ErrorEnvelope } from "@cplieger/httpwire";
import type { ClientResult } from "@cplieger/reactive/fetch";

import { number } from "../../core/format/format.js";
import type { FieldRefusal, FormShown, SaveAnswer } from "./form.js";
import { wordsOf, type AllWords, type FormWords } from "./words.js";

export interface AnsweredOptions<T> {
  /** What the form shows of what is stored. */
  readonly stored: (data: T) => FormShown;
  /** Reads what is stored now: where somebody else was faster, where nobody
   *  knows whether the save was done, and where its answer holds nothing. */
  readonly read: () => Promise<ClientResult<T, string>>;
  /** The members of the request that the form's fields stand in, such as
   *  `value`. They are taken off the paths the server names. */
  readonly at?: string | readonly string[];
  /** A sentence for a code, in place of the server's. */
  readonly texts?: Readonly<Record<string, string>>;
  /** The form's own words, where it has others. */
  readonly words?: FormWords;
}

/** Codes of a save that was made from what is no longer stored. */
const FASTER: ReadonlySet<string> = new Set(["stale_version", "precondition_failed"]);

export async function answered<T>(
  call: Promise<ClientResult<T | undefined, string>>,
  options: AnsweredOptions<T>,
): Promise<SaveAnswer> {
  const { stored, read, texts = {} } = options;
  const words = wordsOf(options.words);
  const refused = (text: string): SaveAnswer => ({ refused: [{ text }] });

  const result = await call;
  if (result.ok && result.data !== undefined) {
    return { saved: stored(result.data) };
  }
  if (!result.ok && result.failure === "cancelled" && !result.mayHaveRun) {
    return { refused: [] };
  }
  const envelope = result.ok || !("envelope" in result) ? undefined : result.envelope;
  if (result.ok || result.mayHaveRun || FASTER.has(envelope?.code ?? "")) {
    const now = await read();
    if (now.ok) {
      const shown = stored(now.data);
      return result.ok
        ? { saved: shown }
        : { newer: shown, ...(result.mayHaveRun && { unsure: true as const }) };
    }
    return refused(!result.ok && !result.mayHaveRun ? words.unseen : words.unknown);
  }
  if (envelope === undefined) {
    return refused(words.unanswered);
  }
  const { fields = [], code } = envelope;
  return fields.length === 0
    ? refused(texts[code] ?? sentence(envelope))
    : {
        refused: fields.map((field): FieldRefusal => ({
          ...nameOf(field.path, [options.at ?? []].flat()),
          text: texts[field.code] ?? fieldText(field, words),
        })),
      };
}

/** What happened, and what one can do about it. */
const sentence = ({ message, remediation }: ErrorEnvelope): string =>
  message === remediation ? message : `${message} ${remediation}`.trim();

/** What stands in a member of the request, by its path in there: `port` for
 *  `value.port`, and for `value[port]`, as it is where the members of `value`
 *  are only known while the app runs. */
export const inside = (path: string, members: readonly string[]): string | undefined => {
  for (const member of members) {
    const rest = path.startsWith(member)
      ? /^(?:\.|\[([^\]]+)\])(.*)$/su.exec(path.slice(member.length))
      : null;
    if (rest !== null) {
      return `${rest[1] ?? ""}${rest[2] ?? ""}`;
    }
  }
  return undefined;
};

/** The form's name of a field, or none for what is no field of it. */
const nameOf = (path: string, members: readonly string[]): { readonly field?: string } => {
  const field = members.length === 0 ? path : inside(path, members);
  return field === undefined ? {} : { field };
};

/** The form says it as it says its own, where the server only names a rule. */
export const fieldText = ({ code, message, range }: EnvelopeField, words: AllWords): string => {
  if (code === "required") {
    return words.missing;
  }
  const { min, max, of } = range ?? {};
  if (of === "value" && min !== undefined && max !== undefined) {
    return words.between(number(min), number(max));
  }
  if (of === "value" && max !== undefined) {
    return words.atMost(number(max));
  }
  if (of === "value" && min !== undefined) {
    return words.atLeast(number(min));
  }
  if (max !== undefined && (of === "characters" || of === "items")) {
    return of === "items" ? words.tooMany(max) : words.tooLong(max);
  }
  return message;
};
