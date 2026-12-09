import { describe, expect, it } from "vitest";

import { asOfWords, describeRead, readLine } from "./describe.js";
import { instantMs } from "./read.js";

describe("readLine", () => {
  it.each([
    ["complete", "Read complete at 14:05"],
    ["partial", "Partial read, last complete read at 14:05"],
    ["blind", "Read failed, last complete read at 14:05"],
    ["unread", "Not read this time, last complete read at 14:05"],
    ["unsupported", "Not supported by this source, last complete read at 14:05"],
    ["excluded", "Left out of the read, last complete read at 14:05"],
  ] as const)("words %s with its last complete read's time", (state, words) => {
    expect(readLine(state, "14:05")).toBe(words);
  });

  it("words a read before the first complete one by its state alone", () => {
    expect(readLine("partial", "")).toBe("Partial read");
    expect(readLine("unread", "")).toBe("Not read yet");
  });
});

describe("instantMs", () => {
  it.each([
    "2026-11-18T14:05:00Z",
    "2026-11-18T14:05:00.123Z",
    "2026-11-18T14:05:00+02:00",
    "2026-11-18T14:05:00-05:30",
    "2024-02-29T23:59:59.999+23:59",
  ])("reads %s as Date.parse does", (s) => {
    expect(instantMs(s)).toBe(Date.parse(s));
  });

  it("cuts a fraction past the millisecond, never rounding into the next second", () => {
    expect(instantMs("2026-11-18T14:05:00.123456789Z")).toBe(Date.UTC(2026, 10, 18, 14, 5, 0, 123));
    expect(instantMs("2026-11-18T14:05:00.999999999Z")).toBe(Date.UTC(2026, 10, 18, 14, 5, 0, 999));
    expect(instantMs("9999-12-31T23:59:59.9999999999Z")).toBe(
      Date.UTC(9999, 11, 31, 23, 59, 59, 999),
    );
    expect(instantMs("2026-11-18T14:05:00.5Z")).toBe(Date.UTC(2026, 10, 18, 14, 5, 0, 500));
  });

  it("reads a year under 100 as that year, not 1900 and on", () => {
    expect(new Date(instantMs("0042-01-02T03:04:05Z")).getUTCFullYear()).toBe(42);
    expect(new Date(instantMs("0000-01-01T00:00:00Z")).getUTCFullYear()).toBe(0);
  });
});

describe("describeRead", () => {
  const asOf = "2001-02-03T14:05:06Z";

  it("writes the date and time in the time zone it is given", () => {
    expect(asOfWords(asOf, "en-GB", "UTC")).toBe("3\u00A0Feb\u00A02001,\u00A014:05");
    expect(asOfWords(asOf, "en-GB", "Europe/Paris")).toBe("3\u00A0Feb\u00A02001,\u00A015:05");
    expect(
      describeRead(
        { state: "partial", as_of: asOf, reason: "rate_limited" },
        { locale: "en-GB", timeZone: "Asia/Tokyo" },
      ),
    ).toBe("Partial read, last complete read at 3\u00A0Feb\u00A02001,\u00A023:05");
  });

  it("writes the date even when the read was today, so the line stays true past midnight", () => {
    const now = new Date().toISOString().replace(/\.\d+Z$/u, "Z");
    expect(asOfWords(now, "en-GB", "UTC")).toMatch(
      /^\d{1,2}\u00A0[A-Z][a-z]{2,3},\u00A0\d\d:\d\d$/u,
    );
  });

  it("writes no time before the first complete read", () => {
    expect(asOfWords(null, "en")).toBe("");
    expect(describeRead({ state: "blind", as_of: null })).toBe("Read failed");
  });
});
