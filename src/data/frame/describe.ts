/**
 * describe.ts — a read's words, as a page writes them beside its figure.
 * @module
 */
import { parseInstant } from "@cplieger/httpwire";

import { datedWords } from "../../core/format/intl.js";
import type { Read, ReadState } from "./contract/types.gen.js";

// Each state as its line opens, "{state}, last complete read at {time}";
// unread with a last complete read is "this time", not "yet".
const STATES: Readonly<Record<ReadState, string>> = {
  complete: "Read complete",
  partial: "Partial read",
  blind: "Read failed",
  unread: "Not read yet",
  unsupported: "Not supported by this source",
  excluded: "Left out of the read",
};

/** A read's English line: its state, then the last complete read's time,
 *  `asOf`, already written, or "" before the first complete read. */
export function readLine(state: ReadState, asOf: string): string {
  if (asOf === "") {
    return STATES[state];
  }
  if (state === "complete") {
    return `${STATES.complete} at ${asOf}`;
  }
  const opening = state === "unread" ? "Not read this time" : STATES[state];
  return `${opening}, last complete read at ${asOf}`;
}

/** The time a read's line writes for `asOf`, in `locale` and `timeZone`:
 *  its date and time, the year outside this year; "" for null. */
export const asOfWords = (
  asOf: string | null,
  locale: string | undefined,
  timeZone?: string,
): string => (asOf === null ? "" : datedWords(parseInstant(asOf), locale, timeZone));

/** The English line for `read`, a `Read` or `Count` readRead, readCount or
 *  readFrame passed, such as "Partial read, last complete read at 18 Nov,
 *  14:05"; the time is in `timeZone`, the page's by default, and the reason
 *  is a code, whose words are the app's to add. */
export function describeRead(
  read: Read,
  options: { readonly locale?: string; readonly timeZone?: string } = {},
): string {
  return readLine(read.state, asOfWords(read.as_of, options.locale, options.timeZone));
}
