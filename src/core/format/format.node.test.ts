import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bytes, count, date, duration, number, percent, relative } from "./format.js";
import { relativeChange } from "./intl.js";

describe("format without a page", () => {
  it("writes in the platform's language where there is no document", () => {
    expect("document" in globalThis).toBe(false);
    expect(number(1234.5)).toBe(new Intl.NumberFormat().format(1234.5));
    expect(percent(0.509, "en")).toBe("51%");
    expect(count(3, { one: "run", other: "runs" }, "en")).toBe("3\u00A0runs");
    expect(bytes(999_950, "decimal", "en")).toBe("1.0\u00A0MB");
    expect(duration(42_000, "digital", "en")).toBe("0:42");
    expect(date(new Date(2026, 10, 19), "date", "de")).toBe("19.11.2026");
  });

  it("counts a relative time from the present by default", () => {
    expect(relative(Date.now() - 3 * 3_600_000, { locale: "en", style: "long" })).toBe(
      "3\u00A0hours ago",
    );
  });
});

// Node reads TZ again on each change, so each zone runs every property, at
// the elements project's 1000 runs. Each zone has its clock changes from
// 2020 through 2030: Lord Howe moves by 30 minutes, Kathmandu and Chatham
// sit 45 minutes off the hour, and Santiago skips a midnight each September.
describe.each([
  ["UTC", 0],
  ["America/New_York", 22],
  ["Europe/Paris", 22],
  ["Australia/Lord_Howe", 22],
  ["Asia/Kathmandu", 0],
  ["Pacific/Chatham", 22],
  ["America/Santiago", 22],
])("relative times in %s", (zone, clockChanges) => {
  const was = process.env["TZ"];
  beforeAll(() => {
    process.env["TZ"] = zone;
  });
  afterAll(() => {
    process.env["TZ"] = was;
  });

  const DAY = 86_400_000;
  const NB = "\u00A0";
  const long = (at: number, now: number): string =>
    relative(at, { now, locale: "en", style: "long" });
  // The dates apart in the zone, read through Intl rather than Date's
  // local getters.
  const ymd = (ms: number): number => {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: zone })
      .format(ms)
      .split("-")
      .map(Number);
    return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / DAY;
  };
  const instant = fc.integer({ min: Date.UTC(1971, 0, 1), max: Date.UTC(2100, 0, 1) });
  const apart = fc.oneof(
    fc.integer({ min: -3 * DAY, max: 3 * DAY }),
    fc.integer({ min: -800 * DAY, max: 800 * DAY }),
  );
  const WORDS = /^(?:in )?(\d+)\u00A0(minute|hour|day|week|month|year)s?(?: ago)?$/u;

  it("names a day only for another date, and counts the dates between", async () => {
    await fc.assert(
      fc.property(instant, apart, (now, by) => {
        const at = now + by;
        const w = long(at, now);
        if (w === "now") {
          return Math.abs(by) < 60_500;
        }
        const [, n, unit] = WORDS.exec(w) ?? [];
        expect(unit).toBeDefined();
        expect(w.endsWith(" ago")).toBe(at < now);
        const dates = Math.abs(ymd(at) - ymd(now));
        if (unit === "day") {
          expect(Number(n)).toBe(dates);
        } else if (unit === "minute" || unit === "hour") {
          expect(dates === 0 || Math.abs(by) < 23.5 * 3_600_000).toBe(true);
        } else {
          expect(dates).toBeGreaterThanOrEqual(7);
        }
        return true;
      }),
      { numRuns: 1000 },
    );
  });

  it("says Monday morning was six days ago late on Sunday of the same week", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -2_000, max: 2_000 }),
        fc.integer({ min: 5 * 60, max: 12 * 60 - 1 }),
        fc.integer({ min: 18 * 60, max: 24 * 60 - 1 }),
        (week, monday, sunday) => {
          // 5 January 2026 is a Monday.
          const at = new Date(2026, 0, 5 + 7 * week, 0, monday).getTime();
          const now = new Date(2026, 0, 11 + 7 * week, 0, sunday).getTime();
          expect(long(at, now)).toBe(`6${NB}days ago`);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("keeps minutes and hours across a midnight, a month's end and New Year", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1971, max: 2099 }),
        fc.integer({ min: 0, max: 11 }),
        fc.integer({ min: 0, max: 59 }),
        fc.integer({ min: 0, max: 59 }),
        (year, month, before, after) => {
          // The last day of `month`, and the first of the next.
          const at = new Date(year, month + 1, 0, 23, before).getTime();
          const now = new Date(year, month + 1, 1, 0, after).getTime();
          expect(long(at, now)).toMatch(/^\d+\u00A0(minute|hour)s? ago$/u);
          // Over a day apart even when the clock changed in between.
          const noon = new Date(year, month + 1, 0, 12).getTime();
          expect(long(noon, new Date(year, month + 1, 1, 14).getTime())).toBe(`1${NB}day ago`);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("counts a clock-change day's hours, and the dates around it", () => {
    const changes: Date[] = [];
    for (let day = new Date(2020, 0, 1); day.getFullYear() < 2031;) {
      const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      if (next.getTime() - day.getTime() !== DAY) {
        changes.push(day);
      }
      day = next;
    }
    expect(changes.length).toBe(clockChanges);
    for (const day of changes) {
      const [y, m, d] = [day.getFullYear(), day.getMonth(), day.getDate()];
      const at = new Date(y, m, d, 0, 5).getTime();
      const now = new Date(y, m, d, 23, 55).getTime();
      expect(long(at, now)).toBe(`${String(Math.round((now - at) / 3_600_000))}${NB}hours ago`);
      expect(long(new Date(y, m, d - 1, 12).getTime(), new Date(y, m, d + 1, 12).getTime())).toBe(
        `2${NB}days ago`,
      );
    }
  });

  it("keeps its words until the instant relativeChange gives", async () => {
    await fc.assert(
      fc.property(
        instant,
        apart,
        fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
        (now, by, f) => {
          const at = now + by;
          const next = relativeChange(at, now);
          expect(next).toBeGreaterThan(now);
          const w = long(at, now);
          expect(long(at, now + Math.floor(f * (next - now)))).toBe(w);
          expect(long(at, next - 1)).toBe(w);
        },
      ),
      { numRuns: 1000 },
    );
  });
});

// Each zone skipped `now`'s midnight, so its date starts at `now`; `turn` is
// the next date's midnight, and `at` is later that date, 23 h 29 min 59.5 s
// after `turn` in Lord Howe and 23 h 45 min in the others: both count 23.5 h
// or more in whole seconds, so 24 hours.
describe.each([
  // Lord Howe went from +10:00 to +10:30 at 00:00 on 1 March 1981.
  [
    "Australia/Lord_Howe",
    352_216_800_000,
    352_216_800_000 + 169_199_500,
    Date.UTC(1981, 2, 1, 13, 30),
  ],
  // Kathmandu went from +05:30 to +05:45 at 00:00 on 1 January 1986.
  [
    "Asia/Kathmandu",
    Date.UTC(1985, 11, 31, 18, 30),
    Date.UTC(1986, 0, 2, 18),
    Date.UTC(1986, 0, 1, 18, 15),
  ],
  // Santiago goes from -04:00 to -03:00 at 00:00 on 6 September 2026.
  [
    "America/Santiago",
    Date.UTC(2026, 8, 6, 4),
    Date.UTC(2026, 8, 8, 2, 45),
    Date.UTC(2026, 8, 7, 3),
  ],
])("relative times from a skipped midnight in %s", (zone, now, at, turn) => {
  const was = process.env["TZ"];
  beforeAll(() => {
    process.env["TZ"] = zone;
  });
  afterAll(() => {
    process.env["TZ"] = was;
  });
  const long = (t: number): string => relative(at, { now: t, locale: "en", style: "long" });

  it("counts a day ahead until the next date starts, then hours", () => {
    expect(long(now)).toBe("in 1\u00A0day");
    expect(relativeChange(at, now)).toBe(turn);
    expect(long(turn - 1)).toBe("in 1\u00A0day");
    expect(long(turn)).toBe("in 24\u00A0hours");
  });
});
