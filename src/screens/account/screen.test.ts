import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";

import { ENDED, latest, sleep, untilEnded } from "./screen.js";
import { nextTask } from "./test-helpers/task.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    gc: () => Promise<void>;
  }
}

async function collected(ref: WeakRef<object>): Promise<boolean> {
  for (let round = 0; round < 5 && ref.deref() !== undefined; round++) {
    await nextTask();
    await commands.gc();
  }
  return ref.deref() === undefined;
}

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
    await nextTask();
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
    await nextTask();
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

describe("untilEnded", () => {
  it("starts no work once its signal has aborted, and answers ENDED", async () => {
    const work = vi.fn(() => Promise.resolve(1));
    expect(await untilEnded(work, AbortSignal.abort())).toBe(ENDED);
    expect(work).not.toHaveBeenCalled();
  });

  it.each([
    ["answer", (e: Error) => Promise.resolve(e), "resolved"],
    ["rejection", (e: Error) => Promise.reject(e), "rejected"],
  ] as const)(
    "hands on its work's %s, then keeps no hold on it while its signal lives",
    async (_, settle, outcome) => {
      const life = new AbortController();
      // The outcome as a word: an assertion on the error would hold it.
      const { got, gone } = await (async () => {
        const held = new Error("held");
        const word = await untilEnded(() => settle(held), life.signal).then(
          (answer) => (answer === held ? "resolved" : "other"),
          (error: unknown) => (error === held ? "rejected" : "other"),
        );
        return { got: word, gone: new WeakRef(held) };
      })();
      const free = await collected(gone);
      life.abort();
      expect([got, free]).toEqual([outcome, true]);
    },
  );

  it("keeps no hold on an ended signal while the work it stopped waiting on stays pending", async () => {
    const work = Promise.withResolvers<number>();
    const gone = await (async () => {
      const life = new AbortController();
      const answer = untilEnded(() => work.promise, life.signal);
      life.abort();
      expect(await answer).toBe(ENDED);
      return new WeakRef(life.signal);
    })();
    const free = await collected(gone);
    work.resolve(1);
    expect(free).toBe(true);
  });

  it("answers ENDED when an abort from a task lets the host reject the work first", async () => {
    const signal = AbortSignal.timeout(0);
    const work = Promise.withResolvers<number>();
    signal.addEventListener("abort", () => {
      work.reject(new Error("aborted"));
    });
    await expect(untilEnded(() => work.promise, signal)).resolves.toBe(ENDED);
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
