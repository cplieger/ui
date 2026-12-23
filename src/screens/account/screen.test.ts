import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ENDED, holdFor, latest, sleep, slot, untilEnded } from "./screen.js";
import { nextTask } from "./test-helpers/task.js";

/** The abort listeners added to `signal` from now on that are still on it:
 *  its add and remove calls replayed in order, by callback and capture. A
 *  signal that has not aborted drops none by itself. */
function kept(signal: AbortSignal): () => unknown[] {
  const add = vi.spyOn(signal, "addEventListener");
  const remove = vi.spyOn(signal, "removeEventListener");
  const capture = (o: boolean | EventListenerOptions | undefined): boolean =>
    typeof o === "boolean" ? o : o?.capture === true;
  return () => {
    const calls = [
      ...add.mock.calls.map((c, i) => ({ at: add.mock.invocationCallOrder[i] ?? 0, on: true, c })),
      ...remove.mock.calls.map((c, i) => ({
        at: remove.mock.invocationCallOrder[i] ?? 0,
        on: false,
        c,
      })),
    ].sort((a, b) => a.at - b.at);
    const live: { readonly fn: unknown; readonly capture: boolean }[] = [];
    for (const {
      on,
      c: [type, fn, o],
    } of calls) {
      const at = live.findIndex((l) => l.fn === fn && l.capture === capture(o));
      if (type !== "abort") {
        continue;
      }
      if (on && at < 0) {
        live.push({ fn, capture: capture(o) });
      } else if (!on && at >= 0) {
        live.splice(at, 1);
      }
    }
    return live.map((l) => l.fn);
  };
}

describe("sleep", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves at once for a signal that has already aborted", async () => {
    const waits: PromiseLike<unknown>[] = [];
    let woke = false;
    waits.push(
      sleep(1000, AbortSignal.abort()).then(() => {
        woke = true;
      }),
    );
    await Promise.resolve();
    expect(woke).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await Promise.all(waits);
  });

  it("resolves within a microtask when the signal aborts while it waits", async () => {
    const waits: PromiseLike<unknown>[] = [];
    const life = new AbortController();
    let woke = false;
    waits.push(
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
    await Promise.all(waits);
  });

  it("resolves after its time with no signal", async () => {
    const waits: PromiseLike<unknown>[] = [];
    let woke = false;
    waits.push(
      sleep(1000).then(() => {
        woke = true;
      }),
    );
    await vi.advanceTimersByTimeAsync(999);
    expect(woke).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(woke).toBe(true);
    await Promise.all(waits);
  });

  it("takes its listener off a signal that lives on once its time has run", async () => {
    const life = new AbortController();
    const left = kept(life.signal);
    const slept = sleep(1000, life.signal);
    expect(left()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    await slept;
    expect(left()).toEqual([]);
  });
});

describe("holdFor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("takes its listener off a signal that lives on once its time has run", async () => {
    const life = new AbortController();
    const left = kept(life.signal);
    const into = slot(document.createElement("div"));
    document.body.append(into.root);
    const button = document.createElement("button");
    const hold = holdFor(2, into, [button], { text: (t) => t, again: "Try again." }, life.signal);
    expect(left()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(hold.active()).toBe(false);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(left()).toEqual([]);
  });
});

describe("untilEnded", () => {
  it("starts no work once its signal has aborted, and answers ENDED", async () => {
    const work = vi.fn(() => Promise.resolve(1));
    expect(await untilEnded(work, AbortSignal.abort())).toBe(ENDED);
    expect(work).not.toHaveBeenCalled();
  });

  it("hands on its work's answer, and takes its listener off a signal that lives on", async () => {
    const life = new AbortController();
    const left = kept(life.signal);
    const answer = {};
    await expect(untilEnded(() => Promise.resolve(answer), life.signal)).resolves.toBe(answer);
    expect(left()).toEqual([]);
  });

  it.each([
    ["rejects", (e: Error) => Promise.reject(e)],
    [
      "throws",
      (e: Error): Promise<never> => {
        throw e;
      },
    ],
  ])(
    "hands on the error its work %s with, and takes its listener off a signal that lives on",
    async (_, fail) => {
      const life = new AbortController();
      const left = kept(life.signal);
      const error = new Error("refused");
      await expect(untilEnded(() => fail(error), life.signal)).rejects.toBe(error);
      expect(left()).toEqual([]);
    },
  );

  it("answers ENDED when its work ends the screen as it starts and never answers", async () => {
    const life = new AbortController();
    const ended = untilEnded(() => {
      life.abort();
      return new Promise<number>(() => undefined);
    }, life.signal);
    await expect(ended).resolves.toBe(ENDED);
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

  it("applies the answer of a current read", async () => {
    const reads = latest(new AbortController().signal);
    const apply = vi.fn();
    expect(await reads.run(() => Promise.resolve(1), apply)).toBe(true);
    expect(apply).toHaveBeenCalledExactlyOnceWith(1);
  });
});
