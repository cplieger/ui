import { describe, expect, it } from "vitest";

import { matches, rankBy } from "./match.js";

describe("rankBy", () => {
  it("ranks a start first, then a later word's start, then a match inside a word", () => {
    const rank = rankBy("bag");
    expect(["Bag of holding", "Old bag", "Re-bag", "Handbag", "Purse"].map(rank)).toEqual([
      0,
      1,
      1,
      2,
      Number.POSITIVE_INFINITY,
    ]);
  });

  it("ignores case, the ends' spaces and the length of a run of spaces", () => {
    expect(rankBy("  OLD   b ")("  old  bag")).toBe(0);
    expect(rankBy("dub w")("Watch  dub   wanted")).toBe(1);
  });

  it("reads a letter outside the BMP before a match as a letter, and a symbol as a break", () => {
    const rank = rankBy("bag");
    expect(rank("𝐀bag")).toBe(2);
    expect(rank("😀bag")).toBe(1);
  });

  it("matches every option with no text, and tells a match from none", () => {
    expect(rankBy(" ")("Anything")).toBe(0);
    expect(matches(rankBy("x")("Anything"))).toBe(false);
    expect(matches(rankBy("y")("Anything"))).toBe(true);
  });
});
