import { describe, expect, it } from "vitest";
import { solvePuzzle } from "./puzzle.js";

// Out of cplieger/access, puzzle/testdata/examples.json: the same are checked in Go.
const EXAMPLES = [
  [
    "AQAAA-gAAAgAAAAAAAAAAAEAAAAAaytNgKVNyhglMLsdbRMs3tYjey5WPN9HnyiFO6oujGKF7Mm0",
    "AQAAA-gAAAgAAAAAAAAAAAEAAAAAaytNgKVNyhglMLsdbRMs3tYjey4AAAAA",
  ],
  [
    "AQAATiAAAAAUAAAAAAAAAAUAAAAAaytNhP7pIy-K8iEfnuSRxbEL7LXk6h7cGSfh79Kl2jh_UZPi",
    "AQAATiAAAAAUAAAAAAAAAAUAAAAAaytNhP7pIy-K8iEfnuSRxbEL7LUAAAAT",
  ],
  [
    "AQAAA-gAAAgAAAAAAAAAAAgAAAAAaytNh0rWvaNAG-nIy8zJNfbNH2GCmQoFpJH43m-Xzk6jtxty",
    "AQAAA-gAAAgAAAAAAAAAAAgAAAAAaytNh0rWvaNAG-nIy8zJNfbNH2EAAAET",
  ],
] as const;

describe("the puzzle of the sign-in", () => {
  const { signal } = new AbortController();
  it.each(EXAMPLES)("solves %s as access does", async (task, answer) => {
    expect(await solvePuzzle(task, signal)).toBe(answer);
  });
  it("gives nothing for what is no task, and stops when nobody waits", async () => {
    expect(await solvePuzzle("no task", signal)).toBeUndefined();
    expect(await solvePuzzle("AQAAA-gAAAgA", signal)).toBeUndefined();
    expect(await solvePuzzle(EXAMPLES[2][0], AbortSignal.abort())).toBeUndefined();
  });
});
