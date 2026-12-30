import { describe, expect, it } from "vitest";

import { namesIn } from "./sentence.ts";

describe("namesIn", () => {
  it.each([
    ["Nothing waits on you.", {}],
    ["{n} of {all} served", { n: false, all: false }],
    ["{n, plural, one {# job ends} other {# jobs end}} first", { n: true }],
    [
      "{n, plural, =0 {all {passing} green} other {# of {all} fail}}",
      { n: true, passing: false, all: false },
    ],
    ["{n}: {n, plural, =0 {nobody} other {many}}, {n}", { n: true }],
    ["{a}{b}", { a: false, b: false }],
  ])("finds what has to be filled in %s, and what is counted", (sentence, names) => {
    expect(Object.fromEntries(namesIn(sentence) as ReadonlyMap<string, boolean>)).toEqual(names);
  });

  it.each([
    ["#{n", "a bracket is left open"],
    ["{n, plural, other {# jobs}", "a bracket is left open"],
    ["{n, plural, other {# jobs", "a bracket is left open"],
    ["done}", "a bracket is closed that was never opened"],
    ["{n, plural, one {# job}}", 'a plural needs "other"'],
    ["{who, select, other {x}}", "only {name} and {n, plural, …} can be filled in"],
    ["{ }", "only {name} and {n, plural, …} can be filled in"],
  ])("refuses %s", (sentence, why) => {
    expect(namesIn(sentence)).toBe(why);
  });
});
