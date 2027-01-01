/**
 * answered.ts — what came of a call that saves, as a form takes it: stored,
 * refused at its fields, or to be laid over what stands there now.
 * @module
 */

import type { EnvelopeField, ErrorEnvelope } from "@cplieger/httpwire";
import type { ClientResult } from "@cplieger/reactive/fetch";

import { number } from "../../core/format/format.js";
import type { FieldRefusal, FormShown, SaveAnswer, Tested } from "./form.js";
import { wordsOf, type AllWords, type FormWords } from "./words.js";

interface RefusedOptions {
  /** The members of the request that the form's fields stand in, such as
   *  `value`. They are taken off the paths the server names. */
  readonly at?: string | readonly string[];
  /** A sentence for a code, in place of the server's, or for the code at one
   *  field: `pattern`, `host.pattern`. */
  readonly texts?: Readonly<Record<string, string>>;
  /** The form's own words, where it has others. */
  readonly words?: FormWords;
}

export interface AnsweredOptions<T> extends RefusedOptions {
  /** What the form shows of what is stored. */
  readonly stored: (data: T) => FormShown;
  /** Reads what is stored now: where somebody else was faster, where nobody
   *  knows whether the save was done, and where its answer holds nothing. */
  readonly read: () => Promise<ClientResult<T, string>>;
  /** For a code, the step whose test has to be done again, such as the one
   *  that gave the ticket of the save. */
  readonly steps?: Readonly<Record<string, string>>;
}

export interface TestedOptions<T, A> extends RefusedOptions {
  /** What the form gets of the answer. Default: all of it. */
  readonly answer?: (data: T) => A;
}

/** Codes of a save that was made from what is no longer stored. */
const FASTER: ReadonlySet<string> = new Set(["stale_version", "precondition_failed"]);

export async function answered<T>(
  call: Promise<ClientResult<T | undefined, string>>,
  options: AnsweredOptions<T>,
): Promise<SaveAnswer> {
  const { stored, read, steps = {} } = options;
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
        : {
            newer: shown,
            ...(result.mayHaveRun && { unsure: true as const }),
            // The values can be stored by then, and what follows from them not be done.
            ...(envelope?.code === "internal_error" && { half: true as const }),
          };
    }
    return refused(!result.ok && !result.mayHaveRun ? words.unseen : words.unknown);
  }
  if (envelope === undefined) {
    return refused(words.unanswered);
  }
  const step = steps[envelope.code];
  return {
    refused: refusalsIn(envelope, options, words).map((one) => ({
      ...one,
      ...(step !== undefined && { step }),
    })),
  };
}

/** What came of a call that tries something out, as a form's test takes it. */
export async function tested<T, A = T>(
  call: Promise<ClientResult<T, string>>,
  options: TestedOptions<T, A> = {},
): Promise<Tested<A>> {
  const { answer } = options;
  const words = wordsOf(options.words);
  const result = await call;
  if (result.ok) {
    return { answer: answer === undefined ? (result.data as unknown as A) : answer(result.data) };
  }
  const envelope = "envelope" in result ? result.envelope : undefined;
  return {
    refused:
      envelope === undefined ? [{ text: words.untested }] : refusalsIn(envelope, options, words),
  };
}

/** What the server says is wrong, each at its field where it names some. */
const refusalsIn = (
  envelope: ErrorEnvelope,
  { at = [], texts = {} }: RefusedOptions,
  words: AllWords,
): readonly FieldRefusal[] => {
  const { fields = [], code } = envelope;
  return fields.length === 0
    ? [{ text: texts[code] ?? sentence(envelope) }]
    : fields.map((field) => {
        const named = nameOf(field.path, [at].flat());
        const text = textFor(texts, named.field ?? field.path, field.code);
        return { ...named, text: text ?? fieldText(field, words) };
      });
};

/** The app's sentence for `code` at `field`: that of `host.pattern` before that of
 *  `pattern`. */
export const textFor = (
  texts: Readonly<Record<string, string>>,
  field: string,
  code: string,
): string | undefined => texts[`${field}.${code}`] ?? texts[code];

/** What happened, and what one can do about it. */
export const sentence = ({ message, remediation }: ErrorEnvelope): string =>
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
