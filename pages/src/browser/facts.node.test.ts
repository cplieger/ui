import { describe, expect, it } from "vitest";

import { factOf, sentenceOf, wordOf } from "./facts.ts";

describe("the sentence of a problem", () => {
  it("shows each fact as what its name says it is", () => {
    expect(factOf("free_bytes", 2_000_000)).toMatch(/^2(?:\.0)?.MB$/u);
    expect(factOf("free_ratio", 0.125)).toMatch(/^1[23]%$/u);
    expect(factOf("waited_ms", 90_000)).toMatch(/1.*30/u);
    expect(factOf("tries_count", 1234)).toBe("1,234");
    expect(factOf("last_ok_at", "2026-12-30T20:00:00Z")).not.toContain("T20");
    expect(factOf("last_ok_at", "never")).toBe("never");
    expect(factOf("name", "Sonarr")).toBe("Sonarr");
  });

  const TRIES = "{name} has failed {n, plural, one {# time} other {# times}}.";

  it("has a dash where the server has left a fact out", () => {
    expect(sentenceOf(TRIES, { name: "Sonarr", n: 1 })).toBe("Sonarr has failed 1 time.");
    expect(sentenceOf(TRIES, { name: null })).toBe("— has failed — times.");
    expect(sentenceOf(TRIES, undefined)).toBe("— has failed — times.");
    expect(sentenceOf("{constructor} is away.", {})).toBe("— is away.");
  });

  it("chooses its form by numbers alone", () => {
    expect(sentenceOf(TRIES, { name: "1", n: "1" })).toBe("1 has failed — times.");
  });

  it("is the one for its reason, where there is one", () => {
    const words = { "conditions.refused": "It refuses.", "conditions.refused.old": "It is old." };
    const of = (facts: unknown): string | undefined => wordOf(words, "conditions.refused", facts);
    expect(of({ reason: "old" })).toBe("It is old.");
    expect(of({ reason: "new" })).toBe("It refuses.");
    expect(of({ name: "old" })).toBe("It refuses.");
    expect(of(undefined)).toBe("It refuses.");
    expect(wordOf(words, "conditions.gone", { reason: "old" })).toBeUndefined();
  });
});
