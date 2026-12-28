/**
 * amount.ts — reads an amount as people write it ("8 GB", "1.5", "1 h 30 min")
 * into a whole number of the small unit an API holds, and writes it back so
 * that reading it again gives the same number.
 * @module
 */

/** How many of the small unit one of each has, the largest first. The first
 *  spelling is the one that is written. */
type Units = readonly (readonly [size: number, ...spellings: string[]])[];

const KiB = 1024;
const UNITS = {
  bytes: [
    [KiB ** 4, "TiB"],
    [1e12, "TB"],
    [KiB ** 3, "GiB"],
    [1e9, "GB"],
    [KiB ** 2, "MiB"],
    [1e6, "MB"],
    [KiB, "KiB"],
    [1e3, "kB"],
    [1, "B", "byte", "bytes"],
  ],
  ms: [
    [86_400_000, "d", "day", "days"],
    [3_600_000, "h", "hour", "hours"],
    [60_000, "min", "m", "minute", "minutes"],
    [1000, "s", "sec", "second", "seconds"],
    [1, "ms", "millisecond", "milliseconds"],
  ],
  milli: [
    [1000, ""],
    [1, "m"],
  ],
} as const satisfies Record<string, Units>;

/** What an amount is of: the small unit the number counts. `milli` is a
 *  thousandth of a thing that is counted, such as a processor. */
export type AmountOf = keyof typeof UNITS;

const sizeOf = (of: AmountOf, name: string): number | undefined =>
  (UNITS[of] as Units).find(([, ...names]) =>
    names.some((one) => one.toLowerCase() === name.toLowerCase()),
  )?.[0];

/** The number a person wrote, or `NaN`: "1,500" has a thousand in it, "1,5"
 *  and "0,500" a half. */
export const numberIn = (text: string): number => {
  const plain = text.trim().replace("\u2212", "-");
  const thousands = /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/u.test(plain);
  const point = thousands ? plain.replaceAll(",", "") : plain.replace(",", ".");
  return /^-?(?:\d+\.?\d*|\.\d+)$/u.test(point) ? Number(point) : Number.NaN;
};

/**
 * The amount in `text`, in whole small units, or `undefined` for what is
 * none. A number alone counts in `unit`, the one that stands beside the
 * field. Several parts add up, each smaller than the one before.
 */
export function readAmount(text: string, of: AmountOf, unit: string): number | undefined {
  const rest = text.trim();
  if (/^[\d.,]+$/u.test(rest)) {
    return whole(numberIn(rest) * (sizeOf(of, unit) ?? Number.NaN));
  }
  const parts = [...rest.matchAll(/([\d.,]+)\s*([a-z]+)\s*/giu)];
  if (parts.length === 0 || parts.map(([all]) => all).join("") !== rest) {
    return undefined;
  }
  let sum = 0;
  let last = Number.POSITIVE_INFINITY;
  for (const [, count = "", name = ""] of parts) {
    const size = sizeOf(of, name) ?? Number.NaN;
    if (!(size < last)) {
      return undefined;
    }
    last = size;
    sum += numberIn(count) * size;
  }
  return whole(sum);
}

/** `n` as a whole number, where only the arithmetic has made it none. */
const whole = (n: number): number | undefined => {
  const near = Math.round(n);
  return Number.isSafeInteger(near) && Math.abs(n - near) < 1e-3 ? near : undefined;
};

/** `n` small units as text for a field that has `unit` beside it: in that
 *  unit where three places after the point are enough, else with the largest
 *  unit that `n` is a whole number of. */
export function writeAmount(n: number, of: AmountOf, unit: string): string {
  const size = sizeOf(of, unit) ?? 1;
  const short = String(Number((n / size).toFixed(3)));
  if (readAmount(short, of, unit) === n) {
    return short;
  }
  const [by, name = ""] = (UNITS[of] as Units).find(([one]) => n % one === 0) ?? [1, ""];
  return `${String(n / by)} ${name}`.trim();
}
