import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sleep } from "./screen.js";

describe("sleep", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves at once for a signal that has already aborted", async () => {
    const kept: PromiseLike<unknown>[] = [];
    let woke = false;
    kept.push(
      sleep(1000, AbortSignal.abort()).then(() => {
        woke = true;
      }),
    );
    await Promise.resolve();
    expect(woke).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await Promise.all(kept);
  });

  it("resolves when the signal aborts while it waits", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const life = new AbortController();
    let woke = false;
    kept.push(
      sleep(1000, life.signal).then(() => {
        woke = true;
      }),
    );
    await vi.advanceTimersByTimeAsync(999);
    expect(woke).toBe(false);
    life.abort();
    await Promise.resolve();
    expect(woke).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await Promise.all(kept);
  });

  it("resolves after its time with no signal", async () => {
    const kept: PromiseLike<unknown>[] = [];
    let woke = false;
    kept.push(
      sleep(1000).then(() => {
        woke = true;
      }),
    );
    await vi.advanceTimersByTimeAsync(999);
    expect(woke).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(woke).toBe(true);
    await Promise.all(kept);
  });
});
