import { afterEach, describe, expect, it, vi } from "vitest";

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
  it("marks the button busy only once the work runs past the busy delay, turning at once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { button, icon } = refresh();
    const work = Promise.withResolvers<number>();
    const run = turnWhile(button, work.promise);
    expect(icon.getAnimations()).toHaveLength(1);
    vi.advanceTimersByTime(149);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(button.getAttribute("aria-busy")).toBe("true");
    work.resolve(1);
    await expect(run).resolves.toBe(1);
    expect(button.hasAttribute("aria-busy")).toBe(false);
  });

  it("never marks the button busy for a fast answer, and still plays the press's turn", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { button, icon } = refresh();
    const run = turnWhile(button, Promise.resolve(1));
    expect(button.hasAttribute("aria-busy")).toBe(false);
    await expect(run).resolves.toBe(1);
    vi.advanceTimersByTime(1000);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(icon.getAnimations()[0]?.effect?.getTiming().iterations).toBe(1);
  });

  it("turns while the work runs, marked busy, then finishes the turn in progress", async () => {
    const { button, icon } = refresh();
    const work = Promise.withResolvers<number>();
    const finish = work.resolve;
    const run = turnWhile(button, work.promise);
    const [a] = icon.getAnimations();
    await expect.poll(() => button.getAttribute("aria-busy")).toBe("true");
    (a as Animation).currentTime = 1000;
    finish(42);
    await expect(run).resolves.toBe(42);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    // 1000ms into 900ms turns: the second turn finishes, and the icon rests upright.
    expect(a?.effect?.getTiming().iterations).toBe(2);
  });

  it("finishes the turn and clears busy when the work fails", async () => {
    const { button, icon } = refresh();
    const boom = new Error("no answer");
    await expect(turnWhile(button, Promise.reject(boom))).rejects.toBe(boom);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(icon.getAnimations()[0]?.effect?.getTiming().iterations).toBe(1);
  });

  it("leaves the busy mark and the turn to a later call on the same button", async () => {
    const { button, icon } = refresh();
    const first = Promise.withResolvers<number>();
    const second = Promise.withResolvers<number>();
    const one = turnWhile(button, first.promise);
    const two = turnWhile(button, second.promise);
    first.reject(new Error("replaced"));
    await expect(one).rejects.toThrow("replaced");
    await expect.poll(() => button.getAttribute("aria-busy")).toBe("true");
    const [a] = icon.getAnimations();
    (a as Animation).currentTime = 1000;
    second.resolve(2);
    await expect(two).resolves.toBe(2);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(a?.effect?.getTiming().iterations).toBe(2);
  });

  it("stops turning upright within 5 seconds while the work still runs, still busy", async () => {
    const { button, icon } = refresh();
    void turnWhile(button, Promise.withResolvers<never>().promise);
    const [a] = icon.getAnimations() as [Animation];
    const timing = a.effect?.getComputedTiming();
    expect(Number(timing?.endTime)).toBeLessThanOrEqual(5000);
    expect(Number.isInteger(timing?.iterations)).toBe(true);
    a.currentTime = 6000;
    expect(icon.getAnimations().filter((x) => x.playState === "running")).toEqual([]);
    expect(getComputedStyle(icon).rotate).toBe("none");
    await expect.poll(() => button.getAttribute("aria-busy")).toBe("true");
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
    await expect.poll(() => button.getAttribute("aria-busy")).toBe("true");
    work.resolve(1);
    await expect(done).resolves.toBe(1);
    expect(button.hasAttribute("aria-busy")).toBe(false);
  });

  it.each([[false], [true]])(
    "keeps one turn or pulse for one busy stretch when later work replaces the work, reduced motion %s",
    async (reduce) => {
      vi.stubGlobal(
        "matchMedia",
        (q: string) => ({ matches: reduce && q.includes("reduce") }) as MediaQueryList,
      );
      const { button, icon } = refresh();
      const first = Promise.withResolvers<number>();
      void turnWhile(button, first.promise);
      const [a] = icon.getAnimations() as [Animation];
      a.currentTime = 1000;
      const second = Promise.withResolvers<number>();
      const two = turnWhile(button, second.promise);
      expect(icon.getAnimations()).toEqual([a]);
      expect(icon.getAnimations()[0]).toBe(a);
      a.currentTime = 4800;
      void turnWhile(button, Promise.withResolvers<never>().promise);
      expect(icon.getAnimations().filter((x) => x.playState === "running")).toEqual([]);
      first.resolve(1);
      second.resolve(2);
      await two;
      await expect.poll(() => button.getAttribute("aria-busy")).toBe("true");
    },
  );
});
