import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { frame } from "../test-helpers/frame.js";
import { sparkle } from "./sparkle.js";

useSystemSheet();

afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

/** Makes `(pointer: coarse)` answer as a primary pointer of `tier` would. */
function primaryPointer(tier: "fine" | "coarse"): void {
  const real = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (q: string) =>
    q === "(pointer: coarse)"
      ? ({ matches: tier === "coarse", media: q } as MediaQueryList)
      : real(q),
  );
}

function target(): HTMLElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = "All set";
  document.body.append(b);
  return b;
}

/** What the page paints under `el`'s box, read back by CSS pixel as RGB. */
async function paint(el: Element): Promise<(x: number, y: number) => number[]> {
  const shot = await page.screenshot({ element: el, base64: true, save: false });
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.drawImage(img, 0, 0);
  const box = el.getBoundingClientRect();
  const scale = img.width / box.width;
  const px = ctx.getImageData(0, 0, img.width, img.height).data;
  return (x, y) => {
    const i =
      (Math.floor((y - box.top) * scale) * img.width + Math.floor((x - box.left) * scale)) * 4;
    return [px[i] ?? -1, px[i + 1] ?? -1, px[i + 2] ?? -1];
  };
}

const stars = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".cp-sparkle")];

/** How far each star on the page flies. */
const reach = (): number[] =>
  stars().map((s) => {
    const end = (s.getAnimations()[0]?.effect as KeyframeEffect).getKeyframes()[1];
    const [x, y] = String(end?.["transform"])
      .match(/translate\(([-\d.e]+)px, ([-\d.e]+)px\)/)
      ?.slice(1)
      .map(Number) ?? [NaN, NaN];
    return Math.hypot(x ?? 0, y ?? 0);
  });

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

  it("throws stars from a button in a modal dialog in a holder above it, at the button's centre, unclipped", async () => {
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.append(target());
    document.body.append(d);
    d.showModal();
    await Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished));
    const b = d.querySelector("button") as HTMLButtonElement;
    const r = b.getBoundingClientRect();
    // A star's size is random, and a small one can leave the pixel read at
    // its centre an anti-aliased edge: these stars take one large size.
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    sparkle(b, { count: 3 });
    vi.restoreAllMocks();
    const holder = document.querySelector<HTMLElement>(".cp-sparkles");
    expect(holder?.matches(":popover-open")).toBe(true);
    expect(holder?.getAttribute("aria-hidden")).toBe("true");
    expect(stars()).toHaveLength(3);
    for (const s of stars()) {
      expect(s.parentElement).toBe(holder);
      for (const a of s.getAnimations()) {
        a.pause();
        a.currentTime = 0;
      }
      const at = s.getBoundingClientRect();
      expect(at.left + at.width / 2).toBeCloseTo(r.left + r.width / 2, 0);
      expect(at.top + at.height / 2).toBeCloseTo(r.top + r.height / 2, 0);
    }
    const [over, past] = stars();
    if (over === undefined || past === undefined || holder === null) {
      throw new Error("no stars");
    }
    // Mid-flight, one star moved onto the button and one past the dialog's
    // bottom edge.
    const centre = (s: HTMLElement): readonly [number, number] => {
      for (const a of s.getAnimations()) {
        a.currentTime = 200;
      }
      const at = s.getBoundingClientRect();
      return [at.left + at.width / 2, at.top + at.height / 2];
    };
    const x = r.left + r.width / 2;
    const place = (s: HTMLElement, y: number): readonly [number, number] => {
      const [nowX, nowY] = centre(s);
      s.style.left = `${String(parseFloat(s.style.left) + x - nowX)}px`;
      s.style.top = `${String(parseFloat(s.style.top) + y - nowY)}px`;
      s.style.setProperty("--cp-sparkle", "rgb(255, 0, 0)");
      return centre(s);
    };
    const points = [
      place(over, r.top + r.height / 2),
      place(past, d.getBoundingClientRect().bottom + 12),
    ];
    const at = await paint(holder);
    const red = ([cr = 0, cg = 0, cb = 0]: readonly number[]): boolean =>
      cr > 200 && cg < 60 && cb < 60;
    for (const p of points) {
      expect(red(at(...p)), `red at ${p.join(", ")}`).toBe(true);
    }
  });

  it("removes the holder once its stars fade", async () => {
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.append(target());
    document.body.append(d);
    d.showModal();
    sparkle(d.querySelector("button") as HTMLButtonElement, { count: 2, duration: 40 });
    expect(document.querySelector(".cp-sparkles")).not.toBeNull();
    await Promise.all(
      stars()
        .flatMap((s) => s.getAnimations())
        .map((a) => a.finished),
    );
    await expect.poll(() => document.querySelector(".cp-sparkles")).toBeNull();
  });

  it("throws stars from a button in an open popover in a holder above it, gone after the burst", async () => {
    const pop = document.createElement("div");
    pop.popover = "auto";
    const b = target();
    pop.append(b);
    document.body.append(pop);
    pop.showPopover();
    sparkle(b, { count: 2, duration: 40 });
    const holder = document.querySelector<HTMLElement>(".cp-sparkles");
    expect(holder?.matches(":popover-open")).toBe(true);
    expect(stars()).toHaveLength(2);
    expect(stars().every((s) => s.parentElement === holder)).toBe(true);
    await Promise.all(
      stars()
        .flatMap((s) => s.getAnimations())
        .map((a) => a.finished),
    );
    await expect.poll(() => document.querySelector(".cp-sparkles")).toBeNull();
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
    primaryPointer("coarse");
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

  it("flies as under a finger where the primary pointer is coarse, and as under a mouse where it is fine", () => {
    primaryPointer("coarse");
    sparkle(target(), { count: 12 });
    expect(Math.min(...reach())).toBeGreaterThanOrEqual(44);
    document.body.replaceChildren();
    primaryPointer("fine");
    sparkle(target(), { count: 12 });
    expect(Math.max(...reach())).toBeLessThan(44);
  });

  it.each([
    ["coarse", "fine"],
    ["fine", "coarse"],
  ] as const)(
    "flies for the %s tier the root states over a %s primary pointer",
    (stated, primary) => {
      primaryPointer(primary);
      document.documentElement.dataset["pointer"] = stated;
      try {
        sparkle(target(), { count: 12 });
        const far = reach();
        expect(far).toHaveLength(12);
        expect(stated === "coarse" ? Math.min(...far) >= 44 : Math.max(...far) < 44).toBe(true);
      } finally {
        delete document.documentElement.dataset["pointer"];
      }
    },
  );

  it.each([
    [{ count: -1 }],
    [{ count: 2.5 }],
    [{ count: 1000 }],
    [{ duration: -201 }],
    [{ duration: Number.NaN }],
    [{ duration: Infinity }],
  ])("throws for %j before it adds anything", (options) => {
    const d = document.createElement("dialog");
    const b = document.createElement("button");
    d.append(b);
    document.body.append(d);
    d.showModal();
    expect(() => {
      sparkle(b, options);
    }).toThrow(RangeError);
    expect([stars(), document.querySelector(".cp-sparkles")]).toEqual([[], null]);
  });

  it("takes its stars and holder back off the page when a flight cannot start", () => {
    const d = document.createElement("dialog");
    const b = document.createElement("button");
    d.append(b);
    document.body.append(d);
    d.showModal();
    vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(() => {
      throw new Error("no animation");
    });
    expect(() => {
      sparkle(b, { count: 3 });
    }).toThrow("no animation");
    vi.restoreAllMocks();
    expect([stars(), document.querySelector(".cp-sparkles")]).toEqual([[], null]);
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

describe("sparkle in a second document", () => {
  it("throws its stars in the target's own page", () => {
    const { doc } = frame();
    const b = doc.createElement("button");
    b.textContent = "All set";
    doc.body.append(b);
    sparkle(b, { count: 3 });
    expect(doc.querySelectorAll(".cp-sparkle")).toHaveLength(3);
    expect(stars()).toHaveLength(0);
  });
});
