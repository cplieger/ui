import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { codeWords, using } from "./code.js";
import { noAnswer, ok, refuse } from "./test-helpers/fake.js";
import { defaultAccountWords } from "./words.js";

const reused = refuse(401, "auth_code_invalid", "code_reused");
const said = (code: string): string => codeWords(reused, code, defaultAccountWords);
const OURS = "That code was already used. Wait for the next one.";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
});

describe("a code used twice", () => {
  it("is this page's own while it lives, 90 seconds, and nobody's after", async () => {
    await using("204801", () => Promise.resolve(ok(undefined)));
    expect(said("204801")).toBe(OURS);
    vi.advanceTimersByTime(89_999);
    expect(said("204801")).toBe(OURS);
    vi.advanceTimersByTime(1);
    expect(said("204801")).toContain("someone else may have");
  });

  it("lives on from its last use", async () => {
    await using("204802", () => Promise.resolve(ok(undefined)));
    vi.advanceTimersByTime(60_000);
    await using("204802", () => Promise.resolve(ok(undefined)));
    vi.advanceTimersByTime(60_000);
    expect(said("204802")).toBe(OURS);
  });

  it.each([
    ["no answer came", noAnswer],
    ["a server in front of the app answered", refuse(502)],
    ["the code itself was refused", reused],
  ])("warns when %s for the first use", async (_, answer) => {
    await using("204803", () => Promise.resolve(answer));
    expect(said("204803")).toContain("someone else may have");
  });
});
