import { describe, expect, it } from "vitest";

import { dateWords } from "../../core/format/intl.js";

import { asOfWords, describeRead, readLine } from "./describe.js";
import { instantMs } from "./read.js";

describe("readLine", () => {
  it.each([
    ["complete", "Read whole at 14:05"],
    ["partial", "Partial read, last whole read at 14:05"],
    ["blind", "Read failed, last whole read at 14:05"],
    ["unread", "Not read yet, last whole read at 14:05"],
    ["unsupported", "Cannot be read, last whole read at 14:05"],
    ["excluded", "Left out of the read, last whole read at 14:05"],
  ] as const)("words %s with its last whole read's time", (state, words) => {
    expect(readLine(state, "14:05")).toBe(words);
  });

  it("words a read before the first whole one by its state alone", () => {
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

  it("cuts a fraction past the millisecond", () => {
    expect(instantMs("2026-11-18T14:05:00.123456789Z")).toBe(Date.UTC(2026, 10, 18, 14, 5, 0, 123));
  });

  it("reads a year under 100 as that year, not 1900 and on", () => {
    expect(new Date(instantMs("0042-01-02T03:04:05Z")).getUTCFullYear()).toBe(42);
    expect(new Date(instantMs("0000-01-01T00:00:00Z")).getUTCFullYear()).toBe(0);
  });
});

describe("describeRead", () => {
  const asOf = "2001-02-03T04:05:06Z";

  it("writes the time as the page writes a near date", () => {
    const at = dateWords(Date.parse(asOf), "near", "en");
    expect(asOfWords(asOf, "en")).toBe(at);
    expect(
      describeRead({ state: "partial", as_of: asOf, reason: "rate_limited" }, { locale: "en" }),
    ).toBe(`Partial read, last whole read at ${at}`);
  });

  it("writes no time before the first whole read", () => {
    expect(asOfWords(null, "en")).toBe("");
    expect(describeRead({ state: "blind", as_of: null })).toBe("Read failed");
  });
});
