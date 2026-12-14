/**
 * intl.ts — the `Intl` writers behind `@cplieger/ui/format` and the chart's
 * scales, each in the locale its caller resolved (`undefined` is Intl's own).
 * @internal
 * @module
 */

/** A noun by plural category, as `Intl.PluralRules` picks it. */
export type Unit = { readonly other: string } & Readonly<
  Partial<Record<Intl.LDMLPluralRule, string>>
>;

/** Which parts of a moment `date` writes; see `docs/core/format.md`. */
export type DateStyle = "date" | "time" | "datetime" | "near";

const NBSP = "\u00A0";

// Intl objects are slow to build and a chart writes thousands of values.
const cache = new Map<string, unknown>();

function cached<T>(key: string, make: () => T): T {
  let hit = cache.get(key) as T | undefined;
  if (hit === undefined) {
    hit = make();
    cache.set(key, hit);
  }
  return hit;
}

// JSON writes NaN and the infinities as null, which Intl reads as 0.
const optionKey = (_: string, v: unknown): unknown =>
  typeof v === "number" && !Number.isFinite(v) ? String(v) : v;

export const numbers = (locale: string | undefined, options: Intl.NumberFormatOptions = {}) =>
  cached(
    `n|${locale ?? ""}|${JSON.stringify(options, optionKey)}`,
    () => new Intl.NumberFormat(locale, options),
  );

/** `display` with no signed zero: "always" is "exceptZero", "auto"
 *  "exceptZero" when `signed` and "negative" when not. */
export function unsignedZero(
  display: Intl.NumberFormatOptions["signDisplay"],
  signed: boolean,
): Intl.NumberFormatOptions["signDisplay"] {
  // Only "always" and "auto" sign a zero; any other value, an invalid one
  // included, reaches Intl as given, which throws a RangeError on the invalid.
  const own = display ?? "auto";
  return own === "always"
    ? "exceptZero"
    : own === "auto"
      ? signed
        ? "exceptZero"
        : "negative"
      : own;
}

type DurationUnit = "days" | "hours" | "minutes" | "seconds";

const DURATION_UNITS = [
  ["days", 86_400_000],
  ["hours", 3_600_000],
  ["minutes", 60_000],
  ["seconds", 1_000],
] as const satisfies readonly (readonly [DurationUnit, number])[];

/**
 * The record `ms` is written from: milliseconds under one second; else the
 * largest unit and, while its count is under 10, the next one, each whole and
 * a zero dropped. Rounding carries, so 59_600 is one minute.
 */
export function durationRecord(ms: number): Partial<Record<DurationUnit | "milliseconds", number>> {
  const sign = ms < 0 ? -1 : 1;
  const abs = Math.round(Math.abs(ms));
  const at = DURATION_UNITS.findIndex(([, size]) => abs >= size);
  if (at === -1) {
    return { milliseconds: sign * abs || 0 };
  }
  const [big, bigSize] = DURATION_UNITS[at] ?? DURATION_UNITS[0];
  const next = DURATION_UNITS[at + 1];
  if (abs / bigSize >= 10 || next === undefined) {
    const count = Math.round(abs / bigSize);
    const up = DURATION_UNITS[at - 1];
    // A carry past the next unit up, such as 23.6 hours to a day, starts over there.
    return up !== undefined && count * bigSize >= up[1]
      ? durationRecord(sign * count * bigSize)
      : { [big]: sign * count };
  }
  const [small, smallSize] = next;
  const total = Math.round(abs / smallSize);
  const per = bigSize / smallSize;
  const whole = Math.floor(total / per);
  const rest = total - whole * per;
  return whole >= 10
    ? durationRecord(sign * whole * bigSize)
    : rest === 0
      ? { [big]: sign * whole }
      : { [big]: sign * whole, [small]: sign * rest };
}

export const pluralRules = (locale: string | undefined) =>
  cached(`p|${locale ?? ""}`, () => new Intl.PluralRules(locale));

const NUMBER_PARTS = new Set([
  "integer",
  "group",
  "decimal",
  "fraction",
  "minusSign",
  "plusSign",
  "nan",
  "infinity",
]);

/** `parts` joined, a space between a unit and a number on either side of it
 *  made non-breaking: "1.0 MB" and Swahili's "MB 1.0". */
export function bindUnit(parts: readonly Intl.NumberFormatPart[]): string {
  const gap = (a: Intl.NumberFormatPart | undefined, b: Intl.NumberFormatPart | undefined) =>
    a?.type === "unit" && b !== undefined && NUMBER_PARTS.has(b.type);
  return parts
    .map((p, i) =>
      p.type === "literal" &&
      p.value.trim() === "" &&
      (gap(parts[i - 1], parts[i + 1]) || gap(parts[i + 1], parts[i - 1]))
        ? p.value.replaceAll(" ", NBSP)
        : p.value,
    )
    .join("");
}

/** `record` in Intl.DurationFormat's `style`. */
export function durationWords(
  record: Partial<Record<Intl.DurationFormatUnit, number>>,
  style: "narrow" | "short" | "long",
  locale: string | undefined,
): string {
  // The style's "auto" display writes nothing for a lone zero.
  const zero = record.milliseconds === 0;
  const df = cached(
    `d|${locale ?? ""}|${style}|${String(zero)}`,
    () =>
      new Intl.DurationFormat(locale, {
        style,
        ...(zero ? { millisecondsDisplay: "always" as const } : {}),
      }),
  );
  // A literal tagged with a unit sits inside one number-and-unit element; a
  // list literal, such as ", " or Swahili's " na ", has no unit and may break.
  return df
    .formatToParts(record)
    .map((p) =>
      p.type === "literal" && p.unit !== undefined ? p.value.replaceAll(" ", NBSP) : p.value,
    )
    .join("");
}

/** `ms` as a clock, "0:42" under an hour and "1:02:03" from one, its days
 *  folded into hours and its seconds cut toward 0. */
export function clockWords(ms: number, locale: string | undefined): string {
  const sign = ms < 0 ? -1 : 1;
  const s = Math.trunc(Math.abs(ms) / 1_000);
  const hours = Math.trunc(s / 3_600);
  const minutes = Math.trunc(s / 60) % 60;
  const seconds = s % 60;
  // `style: "digital"` writes "00:42" without hours: ECMA-402 makes minutes
  // 2-digit after a numeric hours style, shown or not
  // (https://tc39.es/ecma402/#sec-getdurationunitoptions).
  const df = cached(`c|${locale ?? ""}|${String(hours > 0)}`, () =>
    hours > 0
      ? new Intl.DurationFormat(locale, { style: "digital" })
      : new Intl.DurationFormat(locale, { minutes: "numeric", seconds: "2-digit" }),
  );
  return df.format(
    hours > 0
      ? { hours: sign * hours, minutes: sign * minutes, seconds: sign * seconds }
      : { minutes: sign * minutes, seconds: sign * seconds },
  );
}

/** `unit`'s noun for `count` in `locale`. */
export function noun(unit: Unit, count: number, locale: string | undefined): string {
  return unit[pluralRules(locale).select(count)] ?? unit.other;
}

/** A written number and its noun, joined by a non-breaking space. */
export const withNoun = (value: string, word: string): string => `${value}${NBSP}${word}`;

/**
 * A share of a whole in `locale`: a percentage of two significant digits,
 * each share rounded alone, so no share above 0 reads "0%"; a share below 1
 * that would read as the whole takes three, cut toward 0, so it never reads
 * "100%".
 */
export const shares = (locale: string | undefined): ((share: number) => string) =>
  cached(`s|${locale ?? ""}`, () => {
    const signDisplay = unsignedZero(undefined, false);
    const two = numbers(locale, { style: "percent", maximumSignificantDigits: 2, signDisplay });
    const three = numbers(locale, {
      style: "percent",
      maximumSignificantDigits: 3,
      roundingMode: "trunc",
      signDisplay,
    });
    const whole = two.format(1);
    return (v: number) => {
      const text = two.format(v);
      return v < 1 && text === whole ? three.format(v) : text;
    };
  });

export const dates = (
  locale: string | undefined,
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions,
) =>
  cached(
    `t|${locale ?? ""}|${timeZone ?? ""}|${JSON.stringify(options)}`,
    () =>
      new Intl.DateTimeFormat(locale, timeZone === undefined ? options : { ...options, timeZone }),
  );

const DATE_STYLES = {
  date: { dateStyle: "medium" },
  time: { timeStyle: "short" },
  datetime: { dateStyle: "medium", timeStyle: "short" },
} as const satisfies Record<Exclude<DateStyle, "near">, Intl.DateTimeFormatOptions>;

// A components bag's hour: "numeric" writes en-GB's morning as "9:30" where
// its short time writes "09:30", so take the digits the short time shows.
const hourDigits = (locale: string | undefined): "numeric" | "2-digit" =>
  cached(`h|${locale ?? ""}`, () =>
    dates(locale, undefined, DATE_STYLES.time)
      .formatToParts(new Date(2000, 0, 1, 9, 5))
      .find((part) => part.type === "hour")?.value.length === 2
      ? "2-digit"
      : "numeric",
  );

const sameDay = (a: Date, b: Date, timeZone: string | undefined): boolean => {
  const day = dates("en-US", timeZone, { year: "numeric", month: "numeric", day: "numeric" });
  return day.format(a) === day.format(b);
};

// The year as the locale's calendar writes it, era or cycle name included:
// a Persian, Japanese or Chinese year turns on another day than 1 January.
const sameYear = (
  a: Date,
  b: Date,
  locale: string | undefined,
  timeZone: string | undefined,
): boolean => {
  const year = dates(locale, timeZone, { year: "numeric" });
  return year.format(a) === year.format(b);
};

function nearParts(
  at: Date,
  locale: string | undefined,
  timeZone: string | undefined,
  today: boolean,
): Intl.DateTimeFormatOptions {
  const now = new Date();
  if (today && sameDay(at, now, timeZone)) {
    return DATE_STYLES.time;
  }
  return {
    day: "numeric",
    month: "short",
    ...(sameYear(at, now, locale, timeZone) ? {} : { year: "numeric" }),
    hour: hourDigits(locale),
    minute: "2-digit",
  };
}

/** `at` in `style`, in `timeZone` or the page's, its plain spaces made
 *  non-breaking; throws Intl's RangeError for an invalid date. */
export function dateWords(
  at: Date | number,
  style: DateStyle,
  locale: string | undefined,
  timeZone?: string,
): string {
  const options =
    style === "near" ? nearParts(new Date(at), locale, timeZone, true) : DATE_STYLES[style];
  return dates(locale, timeZone, options).format(at).replaceAll(" ", NBSP);
}

/** `at` as "near" writes a day not today, its day, short month, the year
 *  outside this year and its time, in `timeZone` or the page's: words that
 *  stay true past midnight. */
export const datedWords = (
  at: number,
  locale: string | undefined,
  timeZone: string | undefined,
): string =>
  dates(locale, timeZone, nearParts(new Date(at), locale, timeZone, false))
    .format(at)
    .replaceAll(" ", NBSP);

// Each unit with its length and the count it starts at: half a smaller unit
// before the smaller's rounded count would reach one of it, so "60 minutes
// ago" and "12 months ago" never show. The smallest starts at one of it.
const starts = <U extends string>(lengths: readonly (readonly [U, number])[]) =>
  lengths.map(([unit, n], i) => {
    const next = lengths[i + 1]?.[1];
    return [unit, n, next === undefined ? n : (Math.round(n / next) - 0.5) * next] as const;
  });

// Minutes and hours count elapsed seconds.
const TIME_UNITS = starts([
  ["hour", 3_600],
  ["minute", 60],
] as const);

// Days and the units above count calendar days in the page's time zone, so
// "1 day ago" means the date before today. A month is 30 of them, a year 365.
const DAY_UNITS = starts([
  ["year", 365],
  ["month", 30],
  ["week", 7],
  ["day", 1],
] as const);

// The age in seconds a day starts at, by the same half-unit rule.
const DAY_FROM = 23.5 * 3_600;

// The day of `ms` in the page's time zone, counted from 1970-01-01. Not
// Date.UTC, which maps a year under 100 to 1900 and up.
function dayNumber(ms: number): number {
  const local = new Date(ms);
  const day = new Date(0);
  day.setUTCFullYear(local.getFullYear(), local.getMonth(), local.getDate());
  return day.getTime() / 86_400_000;
}

type Amount = readonly [Intl.RelativeTimeFormatUnit, number];

function byDays(days: number): Amount {
  const [unit, n] = DAY_UNITS.find(([, , from]) => Math.abs(days) >= from) ?? ["day", 1];
  return [unit, Math.round(days / n)];
}

// The unit and signed count `at` reads as from `now`, or undefined under a
// minute. A time a day or more away on another date counts calendar days;
// else elapsed time, so 00:10 read at 23:50 is 24 hours ago, not a day.
function amount(at: number, now: number): Amount | undefined {
  const s = Math.round((at - now) / 1000);
  const days = dayNumber(at) - dayNumber(now);
  if (Math.abs(s) >= DAY_FROM && days !== 0) {
    return byDays(days);
  }
  const unit = TIME_UNITS.find(([, , from]) => Math.abs(s) >= from);
  return unit === undefined ? undefined : [unit[0], Math.round(s / unit[1])];
}

// The first instant of the date `k` dates after `now`'s: its midnight, or
// the instant after a skipped one. The date moves at noon: on a date whose
// midnight was skipped, setHours(0) gives 00:30 or 01:00, which setDate
// would keep on the later date.
function midnightAfter(now: number, k: number): number {
  const m = new Date(now);
  m.setHours(12, 0, 0, 0);
  m.setDate(m.getDate() + k);
  m.setHours(0, 0, 0, 0);
  return m.getTime();
}

/** The first instant after `now` at which `relativeWords` for `at` may
 *  change, both in ms. */
export function relativeChange(at: number, now: number): number {
  // `s` only falls as time passes, and `days` falls by one each midnight.
  // An instant for `target` is where Math.round first reads it.
  const s = Math.round((at - now) / 1000);
  const days = dayNumber(at) - dayNumber(now);
  const when = (target: number): number => at - (target + 0.5) * 1000 + 1;
  if (Math.abs(s) >= DAY_FROM && days !== 0) {
    const words = byDays(days).join();
    let k = 1;
    while (days - k !== 0 && byDays(days - k).join() === words) {
      k += 1;
    }
    // A time ahead turns to hours under a day, on whichever date that is.
    return Math.min(midnightAfter(now, k), s > 0 ? when(DAY_FROM - 1) : Number.POSITIVE_INFINITY);
  }
  // Under a minute, the next change is at a minute ago. Else the next half
  // unit of the rounded count, or where the unit itself changes.
  let target = -60;
  let bigger = DAY_FROM;
  for (const [, n, from] of TIME_UNITS) {
    if (Math.abs(s) >= from) {
      const half = n * Math.round(s / n) - n / 2 - 1;
      target = s > 0 ? Math.max(half, from - 1) : s > -bigger ? Math.max(half, -bigger) : half;
      break;
    }
    bigger = from;
  }
  // A past time a day old on today's date turns to days at midnight.
  return Math.min(when(target), s <= -DAY_FROM ? midnightAfter(now, 1) : Number.POSITIVE_INFINITY);
}

const relativeFormat = (
  locale: string | undefined,
  style: Intl.RelativeTimeFormatStyle,
  numeric: "auto" | "always",
) =>
  cached(
    `r|${locale ?? ""}|${style}|${numeric}`,
    () => new Intl.RelativeTimeFormat(locale, { style, numeric }),
  );

type RelativeParts = readonly Intl.RelativeTimeFormatPart[];

// The indexes of the parts just before and after the number.
const besideNumber = (parts: RelativeParts): readonly [number, number] => [
  parts.findIndex((p) => p.type !== "literal") - 1,
  parts.findLastIndex((p) => p.type !== "literal") + 1,
];

// The word of `literal` next to the number, its punctuation trimmed, so a
// spelling variant such as "d’aquí a" and "d‘aquí a" reads as one word.
const wordBeside = (literal: string | undefined, last: boolean): string => {
  const words = (literal ?? "").trim().split(/\s+/u);
  return (last ? words.at(-1) : words[0])?.replaceAll(/^\p{P}+|\p{P}+$/gu, "") ?? "";
};

// Which side of the number the unit word sits on, per locale, style and
// direction: over the six units, the side whose word next to the number
// takes more values. An "in" or "ago" word that changes in one or two
// units, such as Indonesian's "dlm" and "dalam", cannot outvote six unit
// words, as it could in a comparison of two units; a tie binds neither.
const unitSide = (locale: string | undefined, style: Intl.RelativeTimeFormatStyle, past: boolean) =>
  cached(`u|${locale ?? ""}|${style}|${String(past)}`, () => {
    const rf = relativeFormat(locale, style, "always");
    const before = new Set<string>();
    const after = new Set<string>();
    for (const [unit] of [...DAY_UNITS, ...TIME_UNITS]) {
      const parts = rf.formatToParts(past ? -4 : 4, unit);
      const [b, a] = besideNumber(parts);
      before.add(wordBeside(parts[b]?.value, true));
      after.add(wordBeside(parts[a]?.value, false));
    }
    return { before: before.size > after.size, after: after.size > before.size };
  });

/** `parts` joined, the space between the number and its unit word made
 *  non-breaking: "4 minutes ago", "il y a 4 minutes", Swahili's "dakika 4
 *  zilizopita". */
function bindRelative(
  parts: RelativeParts,
  side: { readonly before: boolean; readonly after: boolean },
): string {
  const [before, after] = besideNumber(parts);
  return parts
    .map((p, i) =>
      i === before && side.before
        ? p.value.replace(/ $/u, NBSP)
        : i === after && side.after
          ? p.value.replace(/^ /u, NBSP)
          : p.value,
    )
    .join("");
}

/** How long ago or ahead of `now` instant `at` is, both in ms: the largest
 *  unit that fits, rounded, always as a number bound to its unit, or the
 *  locale's "now" under a minute. */
export function relativeWords(
  at: number,
  now: number,
  style: Intl.RelativeTimeFormatStyle,
  locale: string | undefined,
): string {
  const a = amount(at, now);
  if (a === undefined) {
    return relativeFormat(locale, style, "auto").format(0, "second");
  }
  // "always": "yesterday" and "last week" are calendar claims a rounded
  // count does not make.
  const parts = relativeFormat(locale, style, "always").formatToParts(a[1], a[0]);
  return bindRelative(parts, unitSide(locale, style, at < now));
}
