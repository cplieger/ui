import { afterEach, describe, expect, it, vi } from "vitest";

import { enhanceWordmark } from "./wordmark.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function wordmark(): { link: HTMLAnchorElement; mark: HTMLElement } {
  const link = document.createElement("a");
  link.className = "cp-wordmark";
  link.href = "#home";
  const mark = document.createElement("span");
  mark.className = "cp-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = "R";
  link.append(mark, "Release tracker");
  document.body.append(link);
  return { link, mark };
}

const flips = (mark: HTMLElement): Animation[] => mark.getAnimations();
const stars = (): number => document.querySelectorAll(".cp-sparkle").length;

function press(link: HTMLElement, times: number): void {
  for (let i = 0; i < times; i++) {
    link.click();
  }
}

describe("enhanceWordmark", () => {
  it("flips the mark once round its upright axis and throws stars on the fifth quick press", () => {
    const { link, mark } = wordmark();
    enhanceWordmark(link);
    press(link, 4);
    expect(flips(mark)).toEqual([]);
    expect(stars()).toBe(0);
    press(link, 1);
    const [flip] = flips(mark);
    const keys = (flip?.effect as KeyframeEffect).getKeyframes();
    expect([keys[0]?.["rotate"], keys.at(-1)?.["rotate"]]).toEqual(["y 0deg", "y 1turn"]);
    expect(stars()).toBe(14);
  });

  it("counts only presses within 1.5 seconds of each other, and starts over after a flip", () => {
    const { link, mark } = wordmark();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    enhanceWordmark(link);
    press(link, 4);
    now = 1600;
    press(link, 1);
    expect(flips(mark)).toEqual([]);
    press(link, 4);
    expect(flips(mark)).toHaveLength(1);
    for (const a of flips(mark)) {
      a.finish();
    }
    press(link, 4);
    expect(flips(mark)).toEqual([]);
  });

  it("plays nothing under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const { link, mark } = wordmark();
    enhanceWordmark(link);
    press(link, 5);
    expect(flips(mark)).toEqual([]);
    expect(stars()).toBe(0);
  });

  it("stops listening when the signal aborts", () => {
    const { link, mark } = wordmark();
    const stop = new AbortController();
    enhanceWordmark(link, { signal: stop.signal });
    stop.abort();
    press(link, 5);
    expect(flips(mark)).toEqual([]);
  });
});
