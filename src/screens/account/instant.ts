/**
 * instant.ts — reads the wire's instants, with `@cplieger/httpwire`'s
 * `parseInstant` contract; instant.test.ts runs the two on one corpus.
 * This copy goes when `@cplieger/access` exports `parseInstant`, and the
 * screens then call `access.parseInstant`.
 * @module
 */

// RFC 3339 section 5.6 date-time as Go's time.Time JSON writes it. Not
// Date.parse, which ECMA-262 (21.4.1.32) specifies only for exactly three
// fraction digits.
const DATE_TIME =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]{1,9}))?(?:Z|([+-])([0-9]{2}):([0-9]{2}))$/;

const MINUTE = 60_000;
const DAY = 86_400_000;
const NAMED_LENGTH = 64;

const isLeap = (y: number): boolean => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);

const daysInMonth = (y: number, m: number): number =>
  m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;

// Days from 1970-01-01 in the proleptic Gregorian calendar
// (http://howardhinnant.github.io/date_algorithms.html#days_from_civil).
// Not Date.UTC, which reads a year from 0 to 99 as 1900 plus that year.
function daysFromCivil(year: number, m: number, d: number): number {
  const y = m <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1;
  return era * 146_097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719_468;
}

function refuse(text: string): SyntaxError {
  const named =
    text.length > NAMED_LENGTH
      ? `${JSON.stringify(text.slice(0, NAMED_LENGTH))}…`
      : JSON.stringify(text);
  return new SyntaxError(`parseInstant: not an RFC 3339 date-time: ${named}`);
}

/** Reads a wire instant as Unix milliseconds, digits past the third
 *  truncated toward the earlier millisecond. Any other text throws a
 *  `SyntaxError` naming it. */
export function parseInstant(text: string): number {
  const m = DATE_TIME.exec(text);
  if (m === null) {
    throw refuse(text);
  }
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [, , , , , , , fraction = "", sign, offsetHour = "00", offsetMinute = "00"] = m;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    Number(offsetHour) > 23 ||
    Number(offsetMinute) > 59
  ) {
    throw refuse(text);
  }
  const offset =
    (sign === "-" ? -1 : 1) * (Number(offsetHour) * 60 + Number(offsetMinute)) * MINUTE;
  const millis = Number(fraction.padEnd(3, "0").slice(0, 3));
  return (
    daysFromCivil(year, month, day) * DAY +
    ((hour * 60 + minute) * 60 + second) * 1000 +
    millis -
    offset
  );
}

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

const YEAR_ONE = daysFromCivil(1, 1, 1) * DAY;
// HTML's valid time-zone offset string stops at 23:59.
const MAX_OFFSET_MINUTES = 23 * 60 + 59;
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
  const [, y = "", mo, d, h, mi, s, fraction = "", sign, oh, om] = DATE_TIME.exec(text) ?? [];
  if (sign !== undefined && Number(y) >= 1) {
    return `${y}-${mo ?? ""}-${d ?? ""}T${h ?? ""}:${mi ?? ""}:${s ?? ""}.${fraction.padEnd(3, "0").slice(0, 3)}${sign}${oh ?? ""}:${om ?? ""}`;
  }
  const minutes = Math.ceil((YEAR_ONE - ms) / MINUTE);
  if (minutes > MAX_OFFSET_MINUTES) {
    return undefined;
  }
  const local = new Date(ms + minutes * MINUTE).toISOString().slice(0, -1);
  return `${local}+${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** The `Date` of a wire instant; throws as `parseInstant` does. */
export const instantDate = (text: string): Date => new Date(parseInstant(text));

/** The earlier of two wire instants, as its text; the one that reads
 *  when the other is no wire instant, else `a`. */
export function earliest(a: string, b: string): string {
  const at = readInstant(a);
  const bt = readInstant(b);
  return bt !== undefined && (at === undefined || bt < at) ? b : a;
}
