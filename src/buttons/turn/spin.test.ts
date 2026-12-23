import { withAsyncFeedback } from "@cplieger/reactive/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { turnFor } from "./spin.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function refresh(): { button: HTMLButtonElement; icon: HTMLElement } {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", "Refresh");
  const icon = document.createElement("span");
  icon.className = "cp-icon";
  icon.style.display = "inline-block";
  button.append(icon);
  document.body.append(button);
  return { button, icon };
}

const status = (b: Element) => b.getAttribute("data-async-status");

/** Every `data-async-status` the button takes from now on, null at rest.
 *  Records come in batches, so each value is the next record's old value. */
function statuses(b: HTMLButtonElement): () => (string | null)[] {
  const olds: (string | null)[] = [];
  const record = (records: MutationRecord[]) => {
    olds.push(...records.map((r) => r.oldValue));
  };
  const watch = new MutationObserver(record);
  watch.observe(b, { attributeFilter: ["data-async-status"], attributeOldValue: true });
  return () => {
    record(watch.takeRecords());
    return olds.length === 0 ? [] : [...olds.slice(1), status(b)];
  };
}

describe("turnFor", () => {
  it("waits for the newest work only, even when older work never settles", async () => {
    const { button } = refresh();
    const older = Promise.withResolvers<undefined>();
    const newer = Promise.withResolvers<undefined>();
    turnFor(button, older.promise, undefined);
    await vi.advanceTimersByTimeAsync(150);
    turnFor(button, newer.promise, undefined);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status(button)).toBe("busy");
    newer.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(status(button)).toBeNull();
  });

  it("handles the rejection of work a newer one replaced", async () => {
    const { button } = refresh();
    const older = Promise.withResolvers<undefined>();
    turnFor(button, older.promise, undefined);
    turnFor(button, Promise.resolve(undefined), undefined);
    older.reject(new Error("replaced"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(status(button)).toBeNull();
  });

  it("takes work handed over the moment the last work settled into a cycle of its own", async () => {
    const { button } = refresh();
    const first = Promise.withResolvers<undefined>();
    const second = Promise.withResolvers<undefined>();
    turnFor(button, first.promise, undefined);
    await vi.advanceTimersByTimeAsync(200);
    first.resolve(undefined);
    await first.promise;
    turnFor(button, second.promise, undefined);
    await vi.advanceTimersByTimeAsync(2000);
    expect([status(button), button.getAttribute("aria-busy")]).toEqual(["busy", "true"]);
    second.resolve(undefined);
    await vi.advanceTimersByTimeAsync(400);
    expect(status(button)).toBeNull();
  });

  it("gives work handed over during the busy hold the next cycle, with no new motion", async () => {
    const { button, icon } = refresh();
    const states = statuses(button);
    const first = Promise.withResolvers<undefined>();
    const second = Promise.withResolvers<undefined>();
    turnFor(button, first.promise, undefined);
    const [a] = icon.getAnimations() as [Animation];
    // Held inside its first turn, so the real clock cannot move it on.
    a.pause();
    a.currentTime = 100;
    await vi.advanceTimersByTimeAsync(200);
    first.resolve(undefined);
    await vi.advanceTimersByTimeAsync(100);
    turnFor(button, second.promise, undefined);
    await vi.advanceTimersByTimeAsync(400);
    expect(icon.getAnimations()).toHaveLength(1);
    expect(icon.getAnimations()[0]).toBe(a);
    expect(a.effect?.getTiming().iterations).toBe(1);
    second.resolve(undefined);
    await vi.advanceTimersByTimeAsync(400);
    expect(states()).toEqual(["pending", "busy", null, "pending", "busy", null]);
  });

  it("starts no cycle for work handed over during the hold that settled before the rest", async () => {
    const { button } = refresh();
    const states = statuses(button);
    const first = Promise.withResolvers<undefined>();
    turnFor(button, first.promise, undefined);
    await vi.advanceTimersByTimeAsync(200);
    first.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    turnFor(button, Promise.resolve(undefined), undefined);
    await vi.advanceTimersByTimeAsync(2000);
    expect(states()).toEqual(["pending", "busy", null]);
  });

  it("rests at once when the newest work's lifetime ends, with a successor queued, and turns nothing after", async () => {
    const { button } = refresh();
    const states = statuses(button);
    const life = new AbortController();
    const first = Promise.withResolvers<undefined>();
    turnFor(button, first.promise, life.signal);
    await vi.advanceTimersByTimeAsync(200);
    first.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    turnFor(button, Promise.withResolvers<undefined>().promise, life.signal);
    life.abort();
    expect([status(button), button.hasAttribute("aria-busy")]).toEqual([null, false]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(states()).toEqual(["pending", "busy", null]);
  });

  it("follows the newest work's lifetime, not the one the cycle started under", async () => {
    const { button } = refresh();
    const one = new AbortController();
    const two = new AbortController();
    turnFor(button, Promise.withResolvers<undefined>().promise, one.signal);
    await vi.advanceTimersByTimeAsync(200);
    turnFor(button, Promise.withResolvers<undefined>().promise, two.signal);
    one.abort();
    expect(status(button)).toBe("busy");
    two.abort();
    expect(status(button)).toBeNull();
  });

  it("tries a refused run again after the busy delay when the button shows no state", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const { button } = refresh();
    const theirs = Promise.withResolvers<undefined>();
    kept.push(withAsyncFeedback(button, () => theirs.promise, { successHold: 0 }));
    // A page rewrote the button's attributes while that cycle still runs.
    button.removeAttribute("data-async-status");
    const mine = Promise.withResolvers<undefined>();
    turnFor(button, mine.promise, undefined);
    await vi.advanceTimersByTimeAsync(149);
    expect(status(button)).toBeNull();
    theirs.resolve(undefined);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status(button)).toBe("busy");
    mine.resolve(undefined);
    await vi.advanceTimersByTimeAsync(400);
    expect(status(button)).toBeNull();
    await Promise.all(kept);
  });

  it("waits for another caller's cycle on the button, then turns for work still running", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const { button } = refresh();
    const theirs = Promise.withResolvers<undefined>();
    kept.push(withAsyncFeedback(button, () => theirs.promise, { successHold: 0 }));
    const mine = Promise.withResolvers<undefined>();
    turnFor(button, mine.promise, undefined);
    await vi.advanceTimersByTimeAsync(200);
    const states = statuses(button);
    theirs.resolve(undefined);
    await vi.advanceTimersByTimeAsync(400);
    expect(status(button)).toBe("pending");
    await vi.advanceTimersByTimeAsync(150);
    expect(status(button)).toBe("busy");
    mine.resolve(undefined);
    await vi.advanceTimersByTimeAsync(400);
    expect(states()).toEqual([null, "pending", "busy", null]);
    await Promise.all(kept);
  });
});
