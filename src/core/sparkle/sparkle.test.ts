import { afterEach, describe, expect, it, vi } from "vitest";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { sparkle } from "./sparkle.js";

useSystemSheet();

afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
  delete document.documentElement.dataset["pointer"];
});

function target(): HTMLElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = "All set";
  document.body.append(b);
  return b;
}

const stars = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".cp-sparkle")];

describe("sparkle", () => {
  it("throws hidden stars from the target's centre, in the harmony colours", () => {
    const b = target();
    sparkle(b, { count: 5 });
    const r = b.getBoundingClientRect();
    expect(stars()).toHaveLength(5);
    for (const s of stars()) {
      expect(s.getAttribute("aria-hidden")).toBe("true");
      expect(s.parentElement).toBe(document.body);
      expect(parseFloat(s.style.left)).toBeCloseTo(r.left + r.width / 2);
      expect(parseFloat(s.style.top)).toBeCloseTo(r.top + r.height / 2);
      expect(getComputedStyle(s).position).toBe("fixed");
      expect(getComputedStyle(s).pointerEvents).toBe("none");
    }
    expect(stars().map((s) => s.style.getPropertyValue("--cp-sparkle"))).toEqual([
      "var(--cp-harmony-2)",
      "var(--cp-harmony-3)",
      "var(--cp-harmony-1)",
      "var(--cp-harmony-4)",
      "var(--cp-harmony-2)",
    ]);
  });

  it("throws stars from a button in a modal dialog inside the dialog, at the button's centre", async () => {
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.append(target());
    document.body.append(d);
    d.showModal();
    await Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished));
    const b = d.querySelector("button") as HTMLButtonElement;
    const r = b.getBoundingClientRect();
    sparkle(b, { count: 3 });
    expect(stars()).toHaveLength(3);
    for (const s of stars()) {
      expect(s.parentElement).toBe(d);
      for (const a of s.getAnimations()) {
        a.pause();
        a.currentTime = 0;
      }
      const at = s.getBoundingClientRect();
      expect(at.left + at.width / 2).toBeCloseTo(r.left + r.width / 2, 0);
      expect(at.top + at.height / 2).toBeCloseTo(r.top + r.height / 2, 0);
    }
  });

  it("moves each star only by transform and opacity, and removes it when it fades", async () => {
    sparkle(target(), { count: 3, duration: 40 });
    const runs = stars().flatMap((s) => s.getAnimations());
    expect(runs).toHaveLength(3);
    for (const a of runs) {
      const keys = (a.effect as KeyframeEffect).getKeyframes();
      const props = new Set(keys.flatMap((k) => Object.keys(k)));
      for (const p of ["offset", "computedOffset", "easing", "composite"]) {
        props.delete(p);
      }
      expect([...props].sort()).toEqual(["opacity", "transform"]);
    }
    await Promise.all(runs.map((a) => a.finished));
    await expect.poll(() => stars().length).toBe(0);
  });

  it("flies up and to the sides under a finger, past the fingertip", () => {
    document.documentElement.dataset["pointer"] = "coarse";
    sparkle(target(), { count: 12 });
    for (const s of stars()) {
      const end = (s.getAnimations()[0]?.effect as KeyframeEffect).getKeyframes()[1];
      const [x, y] = String(end?.["transform"])
        .match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\)/)
        ?.slice(1)
        .map(Number) ?? [NaN, NaN];
      expect(Math.hypot(x ?? 0, y ?? 0)).toBeGreaterThanOrEqual(44);
      // From lower left round the top to lower right: never straight down.
      expect(Math.atan2(y ?? 0, x ?? 0)).not.toBeCloseTo(Math.PI / 2, 1);
    }
  });

  it("plays nothing under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    sparkle(target());
    expect(stars()).toEqual([]);
  });
});
