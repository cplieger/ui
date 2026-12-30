import { describe, expect, test } from "vitest";

import { say } from "./words.ts";

const JOBS = "{n, plural, =0 {No jobs} one {# job of {who}} other {# jobs of {who}}}, {when}";

describe("say", () => {
  test("puts what is shown at its name, and one text where all of it is text", () => {
    expect(say("Merge {title} now?", { title: "Fix the door" })).toBe("Merge Fix the door now?");
    expect(say("Nothing here")).toBe("Nothing here");
  });

  test("keeps a thing that is more than text whole", () => {
    expect(say("Read {when}, by {who}", { when: { at: 5 }, who: "Ada" })).toEqual([
      "Read ",
      { at: 5 },
      ", by ",
      "Ada",
    ]);
  });

  test.each([
    [0, "No jobs, today"],
    [1, "1 job of Ada, today"],
    [2, "2 jobs of Ada, today"],
    [1200, "1,200 jobs of Ada, today"],
  ])("takes the form for %d", (n, sentence) => {
    expect(say(JOBS, { who: "Ada", when: "today" }, { n })).toBe(sentence);
  });

  test("leaves # alone outside a form", () => {
    expect(say("Request #{n}", { n: "7" }, { n: 7 })).toBe("Request #7");
  });

  test("never reads what it fills in as a sentence", () => {
    expect(say("{a}, {b}", { a: "{b} #", b: "x" })).toBe("{b} #, x");
  });

  test("reads a form over several lines, with more after it", () => {
    const sentence = "{ n , plural ,\n  one { # job }\n  other { # jobs }\n} of {who}.";
    expect(say(sentence, { who: "Ada" }, { n: 2 })).toBe(" 2 jobs  of Ada.");
  });

  test("shows nothing at a name nobody fills", () => {
    expect(say("By {nobody}.")).toEqual(["By ", undefined, "."]);
  });
});
