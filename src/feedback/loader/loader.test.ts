import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, server } from "vitest/browser";

import { enhanceLoader } from "./loader.js";
import { frame, systemSheetIn } from "../../core/test-helpers/frame.js";

let sheet: HTMLLinkElement;

beforeEach(async () => {
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve) => sheet.addEventListener("load", resolve, { once: true }));
  document.head.append(sheet);
  await loaded;
  document.documentElement.classList.add("cp");
  // Every pick takes the first choice: no wait, the first move, the first
  // other colour.
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (server.browser === "chromium") {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  }
  sheet.remove();
  document.documentElement.classList.remove("cp");
  document.body.replaceChildren();
});

function loader(markup: string, doc: Document = document): HTMLElement {
  const host = doc.createElement("div");
  // Static test markup, never caller text.
  host.setHTMLUnsafe(markup);
  doc.body.append(host);
  return host.firstElementChild as HTMLElement;
}

const single = '<span class="cp-loader" aria-hidden="true"><span></span></span>';
const trio =
  '<span class="cp-loader" data-variant="trio" role="progressbar" aria-label="Loading"><span></span><span></span><span></span></span>';

const scripted = (el: Element): Animation[] =>
  el.getAnimations({ subtree: true }).filter((a) => !("animationName" in a));

const playing = (el: Element): Animation[] => scripted(el).filter((a) => a.playState === "running");

// When a move was first and last seen playing, read every 50 ms until `end`.
async function seen(el: Element, end: number): Promise<{ first: number; last: number }> {
  let first = Number.NaN;
  let last = Number.NaN;
  while (performance.now() < end) {
    if (playing(el).length > 0) {
      last = performance.now();
      first = Number.isNaN(first) ? last : first;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return { first, last };
}

const properties = (a: Animation): string[] => {
  const keys = (a.effect as KeyframeEffect).getKeyframes();
  return [...new Set(keys.flatMap((k) => Object.keys(k)))].filter(
    (p) => !["offset", "computedOffset", "easing", "composite"].includes(p),
  );
};

describe("enhanceLoader", () => {
  it("stops the stylesheet's loop and moves the shape on the compositor", async () => {
    const el = loader(single);
    expect(el.getAnimations({ subtree: true }).length).toBeGreaterThan(0);
    enhanceLoader(el);
    expect(el.hasAttribute("data-cp-random")).toBe(true);
    expect(el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation)).toEqual(
      [],
    );
    await expect.poll(() => scripted(el).length).toBe(3);
    const allowed = ["rotate", "translate", "scale", "transform", "opacity"];
    for (const a of scripted(el)) {
      expect(allowed).toEqual(expect.arrayContaining(properties(a)));
    }
    const pseudos = scripted(el).map((a) => (a.effect as KeyframeEffect).pseudoElement);
    expect(pseudos).toEqual([null, "::before", "::after"]);
  });

  it("changes colour through the move and rests in the new one", async () => {
    const el = loader(single);
    const shape = el.firstElementChild as HTMLElement;
    enhanceLoader(el);
    await expect.poll(() => scripted(el).length).toBe(3);
    expect([
      shape.style.getPropertyValue("--cp-loader-from"),
      shape.style.getPropertyValue("--cp-loader-to"),
    ]).toEqual(["var(--cp-harmony-2)", "var(--cp-harmony-3)"]);
    for (const a of scripted(el)) {
      a.finish();
    }
    await expect.poll(() => scripted(el).length).toBe(0);
    expect([
      shape.style.getPropertyValue("--cp-loader-from"),
      shape.style.getPropertyValue("--cp-loader-to"),
    ]).toEqual(["var(--cp-harmony-3)", "var(--cp-harmony-3)"]);
    // At rest the square the move left behind shows, in the new colour.
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--cp-harmony-3)";
    document.body.append(probe);
    const before = getComputedStyle(shape, "::before");
    expect([before.opacity, before.backgroundColor]).toEqual([
      "1",
      getComputedStyle(probe).backgroundColor,
    ]);
    expect(getComputedStyle(shape, "::after").opacity).toBe("0");
  });

  it("starts the trio's shapes in harmony 2, 3 and 1 and moves each", async () => {
    const el = loader(trio);
    enhanceLoader(el);
    const shapes = [...el.children] as HTMLElement[];
    expect(shapes.map((s) => s.style.getPropertyValue("--cp-loader-from"))).toEqual([
      "var(--cp-harmony-2)",
      "var(--cp-harmony-3)",
      "var(--cp-harmony-1)",
    ]);
    await expect.poll(() => shapes.map((s) => scripted(s).length)).toEqual([3, 3, 3]);
  });

  it("waits for a hidden loader with no timer, and moves once it shows", async () => {
    const el = loader(single);
    const host = el.parentElement as HTMLElement;
    host.hidden = true;
    const real = window.setTimeout.bind(window);
    const sleep = (ms: number) => new Promise((r) => real(r, ms));
    const timers = vi.spyOn(window, "setTimeout");
    enhanceLoader(el);
    // Past its first move's wait (700 ms at most), then over two 600 ms checks.
    await sleep(800);
    const queued = timers.mock.calls.length;
    await sleep(1300);
    expect([scripted(el), timers.mock.calls.length - queued]).toEqual([[], 0]);
    timers.mockRestore();
    host.hidden = false;
    await expect.poll(() => scripted(el).length, { timeout: 1500 }).toBe(3);
  });

  it("makes no move while the loader is hidden", async () => {
    const el = loader(single);
    const host = el.parentElement as HTMLElement;
    host.hidden = true;
    enhanceLoader(el);
    await new Promise((r) => setTimeout(r, 200));
    expect(scripted(el)).toEqual([]);
    host.hidden = false;
    await expect.poll(() => scripted(el).length, { timeout: 1500 }).toBe(3);
  });

  it.runIf(server.browser === "chromium")(
    "makes no move while reduced motion pulses it",
    async () => {
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      const el = loader(single);
      enhanceLoader(el);
      await new Promise((r) => setTimeout(r, 200));
      expect(scripted(el)).toEqual([]);
      expect(getComputedStyle(el).animationName).toBe("cp-busy-pulse");
    },
  );

  it("leaves a loader to the stylesheet under reduced motion, setting no timer", () => {
    vi.stubGlobal(
      "matchMedia",
      (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
    );
    const timers = vi.spyOn(window, "setTimeout");
    const el = loader(single);
    enhanceLoader(el);
    vi.unstubAllGlobals();
    expect([el.hasAttribute("data-cp-random"), timers.mock.calls.length]).toEqual([false, 0]);
  });

  it("ends its moves once the loader leaves the page", async () => {
    const el = loader(single);
    const host = el.parentElement as HTMLElement;
    enhanceLoader(el);
    await expect.poll(() => scripted(el).length).toBe(3);
    for (const a of scripted(el)) {
      a.finish();
    }
    el.remove();
    // Past the single loader's longest rest (330 ms), so its next move
    // falls due while it is off the page.
    await new Promise((r) => setTimeout(r, 500));
    host.append(el);
    expect(el.hasAttribute("data-cp-random")).toBe(false);
    await new Promise((r) => setTimeout(r, 900));
    expect(scripted(el)).toEqual([]);
    enhanceLoader(el);
    await expect.poll(() => scripted(el).length).toBe(3);
  });

  it.each([
    ["a loader", single],
    ["a trio", trio],
  ])(
    "ends %s's moves at rest within 5 seconds of the first",
    async (_, markup) => {
      const el = loader(markup);
      enhanceLoader(el);
      const { first, last } = await seen(el, performance.now() + 6000);
      expect(last - first).toBeGreaterThan(3500);
      expect(last - first).toBeLessThan(5000);
      expect(el.getAnimations({ subtree: true }).filter((a) => a.playState === "running")).toEqual(
        [],
      );
      for (const shape of el.children) {
        const style = getComputedStyle(shape);
        expect([style.rotate, style.translate, style.scale]).toEqual(["none", "none", "none"]);
      }
    },
    10_000,
  );

  it("counts the stylesheet's turns already playing toward the 5 seconds", async () => {
    const el = loader(single);
    await expect
      .poll(() => el.getAnimations({ subtree: true }).every((a) => typeof a.startTime === "number"))
      .toBe(true);
    const from = performance.now();
    await new Promise((r) => setTimeout(r, 2500));
    enhanceLoader(el);
    const { first, last } = await seen(el, from + 8000);
    expect(first - from).toBeGreaterThanOrEqual(2500);
    expect(last - from).toBeLessThan(5000);
  }, 12_000);

  it.each([
    ["a loader", single, [2]],
    ["a trio", trio, [2, 3, 1]],
  ])(
    "makes no move on %s enhanced once the stylesheet's turns have ended, resting as they left it",
    async (_, markup, harmonies) => {
      // A pick past the first colour, so a shape repainted at rest would show.
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const el = loader(markup);
      await expect
        .poll(() =>
          el.getAnimations({ subtree: true }).some((a) => typeof a.startTime === "number"),
        )
        .toBe(true);
      await new Promise((r) => setTimeout(r, 5500));
      const page = new AbortController();
      enhanceLoader(el, { signal: page.signal });
      const { first } = await seen(el, performance.now() + 5000);
      expect(first).toBeNaN();
      // Spent, it lets go of the signal and stays at rest.
      page.abort();
      expect(el.hasAttribute("data-cp-random")).toBe(true);
      const rest = harmonies.map((n) => {
        const probe = document.createElement("span");
        probe.style.backgroundColor = `var(--cp-harmony-${String(n)})`;
        document.body.append(probe);
        return getComputedStyle(probe).backgroundColor;
      });
      const shapes = [...el.children].map((shape) => {
        const style = getComputedStyle(shape);
        return [
          style.rotate,
          style.translate,
          style.scale,
          getComputedStyle(shape, "::before").backgroundColor,
        ];
      });
      expect(shapes).toEqual(rest.map((colour) => ["none", "none", "none", colour]));
    },
    15_000,
  );

  it("moves a zero-size shape in a shown loader with its siblings rather than waiting for it to show", async () => {
    const el = loader(
      '<span class="cp-loader" data-variant="trio" role="progressbar" aria-label="Loading"><span></span><span></span><span style="block-size: 0"></span></span>',
    );
    const shapes = [...el.children] as HTMLElement[];
    enhanceLoader(el);
    await expect.poll(() => shapes.map((s) => scripted(s).length)).toEqual([3, 3, 3]);
  });

  it("gives the loader back to the stylesheet when the signal aborts", async () => {
    const el = loader(single);
    const shape = el.firstElementChild as HTMLElement;
    const stop = new AbortController();
    enhanceLoader(el, { signal: stop.signal });
    await expect.poll(() => scripted(el).length).toBe(3);
    stop.abort();
    expect(scripted(el)).toEqual([]);
    expect(el.hasAttribute("data-cp-random")).toBe(false);
    expect(shape.style.getPropertyValue("--cp-loader-from")).toBe("");
    expect(getComputedStyle(shape).animationName).toBe("cp-twirl-loop");
    await new Promise((r) => setTimeout(r, 900));
    expect(scripted(el)).toEqual([]);
  });

  it("gives a loader aborted late back to the stylesheet at the same point, so it still rests within 5 seconds", async () => {
    const el = loader(single);
    const stop = new AbortController();
    const from = performance.now();
    enhanceLoader(el, { signal: stop.signal });
    await new Promise((r) => setTimeout(r, 4000));
    stop.abort();
    const ends = el
      .getAnimations({ subtree: true })
      .map((a) => Number(a.effect?.getComputedTiming().endTime) - Number(a.currentTime ?? 0));
    expect(ends.length).toBeGreaterThan(0);
    expect(Math.max(...ends) + (performance.now() - from)).toBeLessThan(5500);
  }, 10_000);

  it("stops for good on an abort right after a move ends", async () => {
    const el = loader(single);
    const shape = el.firstElementChild as HTMLElement;
    const stop = new AbortController();
    enhanceLoader(el, { signal: stop.signal });
    await expect.poll(() => scripted(el).length).toBe(3);
    for (const a of scripted(el)) {
      a.finish();
    }
    stop.abort();
    await new Promise((r) => setTimeout(r, 900));
    expect(scripted(el)).toEqual([]);
    expect(shape.style.getPropertyValue("--cp-loader-from")).toBe("");
  });

  it("does nothing for a signal already aborted, or a second time", async () => {
    const el = loader(single);
    enhanceLoader(el, { signal: AbortSignal.abort() });
    expect(el.hasAttribute("data-cp-random")).toBe(false);
    enhanceLoader(el);
    enhanceLoader(el);
    await expect.poll(() => scripted(el).length).toBe(3);
  });
});

describe("enhanceLoader in a second document", () => {
  it("moves the shape on the compositor", async () => {
    const { doc } = frame();
    await systemSheetIn(doc);
    const el = loader(single, doc);
    enhanceLoader(el);
    await expect.poll(() => scripted(el).length).toBeGreaterThan(0);
  });
});
