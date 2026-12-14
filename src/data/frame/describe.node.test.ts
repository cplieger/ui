import { describe, expect, it } from "vitest";

import { asOfWords, describeRead, readLine } from "./describe.js";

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
