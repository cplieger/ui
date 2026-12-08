/**
 * describe.ts — a read's words, as a page writes them beside its figure.
 * @module
 */
import { dateWords } from "../../core/format/intl.js";
import type { Read, ReadState } from "./contract/types.gen.js";
import { instantMs } from "./read.js";

const STATES: Readonly<Record<ReadState, string>> = {
  complete: "Read whole",
  partial: "Partial read",
  blind: "Read failed",
  unread: "Not read yet",
  unsupported: "Cannot be read",
  excluded: "Left out of the read",
};

/** A read's English line: its state, then the last whole read's time,
 *  `asOf`, already written, or "" before the first whole read. */
export function readLine(state: ReadState, asOf: string): string {
  if (asOf === "") {
    return STATES[state];
  }
  return state === "complete"
    ? `${STATES.complete} at ${asOf}`
    : `${STATES[state]}, last whole read at ${asOf}`;
}

/** The time a read's line writes for `asOf`, in `locale`: the time of day
 *  when it is today's, else the date and time; "" for null. */
export const asOfWords = (asOf: string | null, locale: string | undefined): string =>
  asOf === null ? "" : dateWords(instantMs(asOf), "near", locale);

/** The English line for `read`, a `Read` or `Count` readRead, readCount or
 *  readFrame passed, such as "Partial read, last whole read at 14:05"; the
 *  reason is a code, whose words are the app's to add. */
export function describeRead(read: Read, options: { readonly locale?: string } = {}): string {
  return readLine(read.state, asOfWords(read.as_of, options.locale));
}
