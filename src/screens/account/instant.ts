/**
 * instant.ts — the account screens' helpers over `@cplieger/httpwire`'s
 * `parseInstant`, which reads the wire's instants.
 * @module
 */

import { parseInstant } from "@cplieger/httpwire";

const MINUTE = 60_000;

/** `parseInstant(text)`, or `undefined` for text it refuses and for a
 *  non-string, such as an untyped adapter's missing or null field. */
export function readInstant(text: unknown): number | undefined {
  if (typeof text !== "string") {
    return undefined;
  }
  try {
    return parseInstant(text);
  } catch (e) {
    if (e instanceof SyntaxError) {
      return undefined;
    }
    throw e;
  }
}

// 0001-01-01T00:00:00Z in Unix ms.
const YEAR_ONE = -62_135_596_800_000;
// HTML's valid time-zone offset string stops at 23:59.
const MAX_OFFSET_MINUTES = 23 * 60 + 59;
const OFFSET = /([+-])([0-9]{2}):([0-9]{2})$/;
const two = (n: number): string => String(n).padStart(2, "0");

/** The wire instant `text` as an HTML global date and time string: the
 *  UTC form; when its UTC year is outside 1 to 9999, `text` with its own
 *  offset and three fraction digits if that year is 1 or later, else the
 *  smallest offset that reaches year 1; `undefined` when HTML has no
 *  spelling for it. Throws as `parseInstant` does. */
export function htmlInstant(text: string): string | undefined {
  const ms = parseInstant(text);
  const at = new Date(ms);
  const year = at.getUTCFullYear();
  if (year >= 1 && year <= 9999) {
    return at.toISOString();
  }
  const [, sign, hours = "", minutes = ""] = OFFSET.exec(text) ?? [];
  if (sign !== undefined) {
    const offset = (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * MINUTE;
    const wall = new Date(ms + offset);
    if (wall.getUTCFullYear() >= 1) {
      return `${wall.toISOString().slice(0, -1)}${sign}${hours}:${minutes}`;
    }
  }
  const reach = Math.ceil((YEAR_ONE - ms) / MINUTE);
  if (reach > MAX_OFFSET_MINUTES) {
    return undefined;
  }
  const local = new Date(ms + reach * MINUTE).toISOString().slice(0, -1);
  return `${local}+${two(Math.floor(reach / 60))}:${two(reach % 60)}`;
}

/** The `Date` of a wire instant; throws as `parseInstant` does. */
export const instantDate = (text: string): Date => new Date(parseInstant(text));
