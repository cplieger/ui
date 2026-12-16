import { afterEach, describe, expect, it, vi } from "vitest";

import { retryAfter } from "./answer.js";
import { refuse } from "./test-helpers/fake.js";

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const waited = (value: string): Refusal =>
  refuse(429, "auth_rate_limited", undefined, { "Retry-After": value });

type Refusal = ReturnType<typeof refuse>;

describe("retryAfter", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["delay-seconds", "42", 42],
    ["two minutes of delay-seconds", "120", 120],
    ["zero seconds", "0", 0],
    ["an IMF-fixdate, rounded up to the second", "Wed, 16 Dec 2026 12:00:41 GMT", 41],
    ["an RFC 850 date", "Wednesday, 16-Dec-26 12:01:00 GMT", 60],
    ["an asctime date", "Wed Dec 16 12:28:00 2026", 1680],
    ["a past date", "Wed, 16 Dec 2026 11:00:00 GMT", 0],
  ])("reads %s as the server's stated wait, uncapped", (_name, value, seconds) => {
    expect(retryAfter(waited(value), NOW)).toBe(seconds);
  });

  it("rounds a part second up, so the countdown never ends early", () => {
    expect(retryAfter(waited("Wed, 16 Dec 2026 12:00:01 GMT"), NOW - 250)).toBe(2);
  });

  it("counts a date from the page's clock when given none", () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    expect(retryAfter(waited("Wed, 16 Dec 2026 12:01:30 GMT"))).toBe(90);
  });

  it.each([
    ["an ISO date", "2026-12-16T12:05:00Z"],
    ["a date with no time", "2026-12-16"],
    ["a date in a local zone", "Wed, 16 Dec 2026 13:05:00 +0100"],
    ["a negative number", "-5"],
    ["words", "soon"],
  ])("gives no wait for %s, which RFC 9110 does not define", (_name, value) => {
    expect(retryAfter(waited(value), NOW)).toBeUndefined();
  });

  it("gives no wait without the header", () => {
    expect(retryAfter(refuse(429, "auth_rate_limited"), NOW)).toBeUndefined();
  });
});
