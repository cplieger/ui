import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { turn, turnWhile } from "./turn.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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

describe("turn", () => {
  it("plays one full turn of the icon", () => {
    const { button, icon } = refresh();
    turn(button);
    const [a] = icon.getAnimations();
    const keys = (a?.effect as KeyframeEffect).getKeyframes();
    expect([keys[0]?.["rotate"], keys.at(-1)?.["rotate"]]).toEqual(["0turn", "1turn"]);
    expect(a?.effect?.getTiming().iterations).toBe(1);
  });

  it("plays a part turn on a spring, as a cog's notch", () => {
    const { button, icon } = refresh();
    turn(button, { by: 1 / 6 });
    const [a] = icon.getAnimations();
    const keys = (a?.effect as KeyframeEffect).getKeyframes();
    expect(parseFloat(String(keys.at(-1)?.["rotate"]))).toBeCloseTo(1 / 6);
    expect(a?.effect?.getTiming().duration).toBe(600);
    expect(String(a?.effect?.getTiming().easing)).toMatch(/^linear\(/);
  });

  it("lets a turn already playing finish instead of starting another", () => {
    const { button, icon } = refresh();
    turn(button);
    turn(button);
    expect(icon.getAnimations()).toHaveLength(1);
  });

  it("does nothing on a button without an icon", () => {
    const button = document.createElement("button");
    expect(() => turn(button)).not.toThrow();
  });
});

describe("turnWhile", () => {
  const { busyDelay, busyMin } = ASYNC_TIMING;
  const status = (b: Element) => b.getAttribute("data-async-status");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("turns at once, pending, busy only past the busy delay, enabled and focused, and holds busy once shown", async () => {
    const { button, icon } = refresh();
    button.focus();
    const work = Promise.withResolvers<number>();
    const run = turnWhile(button, work.promise);
    expect(icon.getAnimations()).toHaveLength(1);
    expect(status(button)).toBe("pending");
    vi.advanceTimersByTime(busyDelay - 1);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    vi.advanceTimersByTime(1);
    expect([status(button), button.getAttribute("aria-busy")]).toEqual(["busy", "true"]);
    expect([button.disabled, button.hasAttribute("aria-disabled")]).toEqual([false, false]);
    expect(document.activeElement).toBe(button);
    work.resolve(1);
    await vi.advanceTimersByTimeAsync(busyMin - 1);
    expect([status(button), button.getAttribute("aria-busy")]).toEqual(["busy", "true"]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(run).resolves.toBe(1);
    expect([status(button), button.hasAttribute("aria-busy")]).toEqual([null, false]);
  });

  it("never marks a fast answer busy, shows no success state, and still plays the press's turn", async () => {
    const { button, icon } = refresh();
    const changes: (string | null)[][] = [];
    const record = (records: MutationRecord[]) => {
      changes.push(...records.map((r) => [r.attributeName, r.oldValue]));
    };
    const seen = new MutationObserver(record);
    seen.observe(button, {
      attributeFilter: ["aria-busy", "data-async-status"],
      attributeOldValue: true,
    });
    const run = turnWhile(button, Promise.resolve(1));
    await expect(run).resolves.toBe(1);
    vi.advanceTimersByTime(1000);
    record(seen.takeRecords());
    // Each change with the value it replaced: pending from rest, then rest.
    expect(changes).toEqual([
      ["data-async-status", null],
      ["data-async-status", "pending"],
    ]);
    expect([status(button), button.hasAttribute("aria-busy")]).toEqual([null, false]);
    expect(icon.getAnimations()[0]?.effect?.getTiming().iterations).toBe(1);
  });

  it("turns while the work runs, marked busy, then finishes the turn in progress", async () => {
    const { button, icon } = refresh();
    const work = Promise.withResolvers<number>();
    const run = turnWhile(button, work.promise);
    const [a] = icon.getAnimations();
    vi.advanceTimersByTime(busyDelay);
    expect(button.getAttribute("aria-busy")).toBe("true");
    (a as Animation).pause();
    (a as Animation).currentTime = 1000;
    work.resolve(42);
    await vi.advanceTimersByTimeAsync(busyMin);
    await expect(run).resolves.toBe(42);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    // 1000ms into 900ms turns: the second turn finishes, and the icon rests upright.
    expect(a?.effect?.getTiming().iterations).toBe(2);
  });

  it("goes back to rest at once when the work fails, rejecting with its reason, and finishes the turn", async () => {
    const { button, icon } = refresh();
    const boom = new Error("no answer");
    const work = Promise.withResolvers<never>();
    const run = turnWhile(button, work.promise);
    vi.advanceTimersByTime(busyDelay);
    expect(status(button)).toBe("busy");
    work.reject(boom);
    await expect(run).rejects.toBe(boom);
    expect([status(button), button.hasAttribute("aria-busy")]).toEqual([null, false]);
    expect(icon.getAnimations()[0]?.effect?.getTiming().iterations).toBe(1);
  });

  it("leaves the turn and the busy mark to the run that holds them, settling a later call as its own work does", async () => {
    const { button, icon } = refresh();
    const first = Promise.withResolvers<number>();
    const second = Promise.withResolvers<number>();
    const one = turnWhile(button, first.promise);
    const [a] = icon.getAnimations();
    const two = turnWhile(button, second.promise);
    expect(icon.getAnimations()).toHaveLength(1);
    expect(icon.getAnimations()[0]).toBe(a);
    vi.advanceTimersByTime(busyDelay);
    second.resolve(2);
    await expect(two).resolves.toBe(2);
    expect([status(button), button.getAttribute("aria-busy")]).toEqual(["busy", "true"]);
    const boom = new Error("refused");
    const three = turnWhile(button, Promise.reject(boom));
    await expect(three).rejects.toBe(boom);
    expect(status(button)).toBe("busy");
    first.resolve(1);
    await vi.advanceTimersByTimeAsync(busyMin);
    await expect(one).resolves.toBe(1);
    expect([status(button), button.hasAttribute("aria-busy")]).toEqual([null, false]);
  });

  it("stops turning upright within 5 seconds while the work still runs, still busy", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const { button, icon } = refresh();
    const work = Promise.withResolvers<undefined>();
    kept.push(turnWhile(button, work.promise));
    const [a] = icon.getAnimations() as [Animation];
    const timing = a.effect?.getComputedTiming();
    expect(Number(timing?.endTime)).toBeLessThanOrEqual(5000);
    expect(Number.isInteger(timing?.iterations)).toBe(true);
    a.currentTime = 6000;
    expect(icon.getAnimations().filter((x) => x.playState === "running")).toEqual([]);
    expect(getComputedStyle(icon).rotate).toBe("none");
    vi.advanceTimersByTime(busyDelay);
    expect(button.getAttribute("aria-busy")).toBe("true");
    work.resolve(undefined);
    await vi.runAllTimersAsync();
    await Promise.all(kept);
  });

  it("pulses instead of turning under reduced motion, twice, at rest after, busy until the work settles", async () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const { button, icon } = refresh();
    const work = Promise.withResolvers<number>();
    const done = turnWhile(button, work.promise);
    const [a] = icon.getAnimations() as [Animation];
    const keys = (a.effect as KeyframeEffect).getKeyframes();
    expect(keys.map((k) => k["opacity"])).toEqual(["1", "0.45", "1"]);
    const timing = a.effect?.getComputedTiming();
    expect([timing?.iterations, timing?.duration]).toEqual([2, 2000]);
    a.currentTime = 6000;
    expect(icon.getAnimations().filter((x) => x.playState === "running")).toEqual([]);
    expect(getComputedStyle(icon).opacity).toBe("1");
    vi.advanceTimersByTime(busyDelay);
    expect(button.getAttribute("aria-busy")).toBe("true");
    work.resolve(1);
    await vi.advanceTimersByTimeAsync(busyMin);
    await expect(done).resolves.toBe(1);
    expect(button.hasAttribute("aria-busy")).toBe(false);
  });

  it.each([[false], [true]])(
    "keeps one turn or pulse for one busy stretch while later calls come, reduced motion %s",
    async (reduce) => {
      const kept: PromiseLike<unknown>[] = [];
      vi.stubGlobal(
        "matchMedia",
        (q: string) => ({ matches: reduce && q.includes("reduce") }) as MediaQueryList,
      );
      const { button, icon } = refresh();
      const first = Promise.withResolvers<number>();
      kept.push(turnWhile(button, first.promise));
      const [a] = icon.getAnimations() as [Animation];
      a.currentTime = 1000;
      const second = Promise.withResolvers<number>();
      kept.push(turnWhile(button, second.promise));
      expect(icon.getAnimations()).toHaveLength(1);
      expect(icon.getAnimations()[0]).toBe(a);
      a.currentTime = 4800;
      const third = Promise.withResolvers<number>();
      kept.push(turnWhile(button, third.promise));
      expect(icon.getAnimations().filter((x) => x.playState === "running")).toEqual([]);
      vi.advanceTimersByTime(busyDelay);
      first.resolve(1);
      await vi.advanceTimersByTimeAsync(busyMin);
      expect([status(button), button.hasAttribute("aria-busy")]).toEqual([null, false]);
      second.resolve(2);
      third.resolve(3);
      await vi.runAllTimersAsync();
      await Promise.all(kept);
    },
  );
});
