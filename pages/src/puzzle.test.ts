import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { solvePuzzle } from "./puzzle.js";

// puzzle/testdata/examples.json of cplieger/access, the same ones: the app
// checks the same answers. The scenes compare the two files.
const EXAMPLES = JSON.parse(
  readFileSync(new URL("testdata/puzzle.json", import.meta.url), "utf8"),
) as readonly { readonly Task: string; readonly Answer: string }[];

describe("the puzzle of the sign-in", () => {
  const { signal } = new AbortController();
  it.each(EXAMPLES)("solves $Task as access does", async ({ Task, Answer }) => {
    expect(await solvePuzzle(Task, signal)).toBe(Answer);
  });
  it("gives nothing for what is no task, and stops when nobody waits", async () => {
    expect(await solvePuzzle("no task", signal)).toBeUndefined();
    expect(await solvePuzzle("AQAAA-gAAAgA", signal)).toBeUndefined();
    expect(await solvePuzzle(EXAMPLES[1]?.Task ?? "", AbortSignal.abort())).toBeUndefined();
  });
});
