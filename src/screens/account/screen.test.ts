import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { latest, sleep } from "./screen.js";
import { nextTask } from "./test-helpers/task.js";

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

describe("latest", () => {
  it("runs no read once its signal has aborted, and answers false", async () => {
    const life = new AbortController();
    const reads = latest(life.signal);
    life.abort();
    const work = vi.fn(() => Promise.resolve(1));
    const apply = vi.fn();
    expect(await reads.run(work, apply)).toBe(false);
    expect(work).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("answers false as soon as its signal aborts while its work runs, and drops the work's later end", async () => {
    const life = new AbortController();
    const reads = latest(life.signal);
    const late = Promise.withResolvers<number>();
    const work = vi.fn(() => late.promise);
    const apply = vi.fn();
    const ran = reads.run(work, apply);
    expect(work).toHaveBeenCalledOnce();
    life.abort();
    expect(await ran).toBe(false);
    late.reject(new Error("no answer"));
    await nextTask();
    expect(apply).not.toHaveBeenCalled();
  });

  it("answers false at the end even when a host listener stops the abort event", async () => {
    const life = new AbortController();
    life.signal.addEventListener("abort", (e) => {
      e.stopImmediatePropagation();
    });
    const reads = latest(life.signal);
    const ran = reads.run(() => new Promise<number>(() => undefined), vi.fn());
    life.abort();
    expect(await ran).toBe(false);
  });

  it("applies the answer of a current read", async () => {
    const reads = latest(new AbortController().signal);
    const apply = vi.fn();
    expect(await reads.run(() => Promise.resolve(1), apply)).toBe(true);
    expect(apply).toHaveBeenCalledExactlyOnceWith(1);
  });
});
