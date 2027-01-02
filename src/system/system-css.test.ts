import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cdp, page, server, userEvent } from "vitest/browser";

import { enhanceConfirm } from "../buttons/confirm/confirm.js";
import { enhancePill } from "../core/pill/pill.js";
import { installRadioFocus } from "../core/radio-focus/radio-focus.js";
import { enhanceShareBar } from "../data/share-bar/share-bar.js";
import { enhanceMeter } from "../data/meter/meter.js";
import { enhanceRankedBars } from "../data/ranked-bars/ranked-bars.js";
import { renderSparkline } from "../data/sparkline/sparkline.js";
import { enhanceRange } from "../forms/range/range.js";
import { toast } from "../feedback/toast/toast.js";
import { ask } from "../overlays/ask/ask.js";
import { enhanceCombobox } from "../forms/combobox/combobox.js";
import { enhanceMenu } from "../overlays/menu/menu.js";
import { enhancePalette } from "../overlays/palette/palette.js";
import { enhanceSelectPanel } from "../overlays/select-panel/select-panel.js";
import { popupLists, popupRows } from "./test-helpers/popups.js";

const root = document.documentElement;
let sheet: HTMLLinkElement;
const hosts: HTMLElement[] = [];

// Linked the way an app links it, so the dev server serves it as a stylesheet.
async function link(file: string): Promise<HTMLLinkElement> {
  const el = document.createElement("link");
  el.rel = "stylesheet";
  el.href = new URL(`../../css/${file}`, import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    el.addEventListener("load", resolve, { once: true });
    el.addEventListener("error", reject, { once: true });
  });
  document.head.append(el);
  await loaded;
  return el;
}

beforeEach(async () => {
  sheet = await link("system.css");
});

// Media emulation goes through the Chrome DevTools Protocol, which only
// Chromium speaks; Firefox and WebKit skip the tests that need it.
const emulates = server.browser === "chromium";

afterEach(async () => {
  vi.useRealTimers();
  if (emulates) {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  }
  await page.viewport(1280, 720);
  sheet.remove();
  for (const d of document.querySelectorAll("dialog")) {
    d.remove();
  }
  for (const h of hosts.splice(0)) {
    h.remove();
  }
  root.classList.remove("cp");
  root.removeAttribute("data-theme");
  for (const p of ["--cp-accent-h", "--cp-accent-c", "--cp-success-h"]) {
    root.style.removeProperty(p);
  }
});

function host(
  className: string,
  attrs: Record<string, string> = {},
  tag: keyof HTMLElementTagNameMap = "div",
): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  document.body.append(el);
  hosts.push(el);
  return el;
}

// The rendered sRGB of an opaque CSS colour, read back through a canvas pixel;
// a transparent one (an unresolved token) throws instead of reading as black.
const readings = new Map<string, [number, number, number]>();
function rgb(colour: string): [number, number, number] {
  const known = readings.get(colour);
  if (known !== undefined) {
    return known;
  }
  const ctx = new OffscreenCanvas(1, 1).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
  if (a !== 255) {
    throw new Error(`${colour} is not opaque`);
  }
  readings.set(colour, [r, g, b]);
  return [r, g, b];
}

// WCAG 2.2 relative luminance and contrast ratio.
function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function build(markup: string): HTMLElement {
  const el = host("");
  // Static test markup, never caller text.
  el.setHTMLUnsafe(markup);
  return el;
}

const media = (name: string, value: string) =>
  cdp().send("Emulation.setEmulatedMedia", { features: [{ name, value }] });

// Firefox and WebKit take no media emulation from a browser test, so there
// the linked sheet's own blocks for a feature are switched on in place,
// keeping their place in the cascade.
function switchOn(on: RegExp, off: RegExp): void {
  const flip = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        rule.media.mediaText = rule.media.mediaText
          .replaceAll(on, "(min-width: 0px)")
          .replaceAll(off, "(max-width: -1px)");
      }
      if ("cssRules" in rule) {
        flip(rule.cssRules as CSSRuleList);
      }
    }
  };
  flip((sheet.sheet as CSSStyleSheet).cssRules);
}

async function reduceMotion(): Promise<void> {
  if (emulates) {
    await media("prefers-reduced-motion", "reduce");
    return;
  }
  switchOn(/\(prefers-reduced-motion:\s*reduce\)/g, /\(prefers-reduced-motion:\s*no-preference\)/g);
  // A script's matchMedia agrees with the switched sheet.
  const real = matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (q: string) =>
    q.includes("prefers-reduced-motion")
      ? ({ matches: q.includes("reduce"), media: q } as MediaQueryList)
      : real(q),
  );
}

// Forced colours the same way. Out of a real forced mode, Firefox and WebKit
// show what the sheet's forced-colours blocks set, never the palette itself.
async function forceColours(): Promise<void> {
  if (emulates) {
    await media("forced-colors", "active");
    return;
  }
  switchOn(/\(forced-colors:\s*active\)/g, /\(forced-colors:\s*none\)/g);
}

const theme = (t: "light" | "dark") => {
  root.classList.add("cp");
  root.setAttribute("data-theme", t);
};

// A harmony colour as the browser resolves it: [lightness 0 to 1, chroma, hue].
function harmonyAt(n: number, accentHue: number, accentChroma = 0.137): [number, number, number] {
  root.style.setProperty("--cp-accent-h", String(accentHue));
  root.style.setProperty("--cp-accent-c", String(accentChroma));
  const el = host("");
  el.style.color = `var(--cp-harmony-${String(n)})`;
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(getComputedStyle(el).color);
  if (m === null) {
    throw new Error(`harmony ${String(n)} resolved to ${getComputedStyle(el).color}`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

describe("css/system.css harmony colours", () => {
  it("leads with the accent's solid and turns its hue 150 and 210 degrees for the partners", () => {
    theme("light");
    const lead = harmonyAt(1, 255);
    const el = host("");
    el.style.color = "var(--cp-accent-9)";
    // Step 9 is 54.8% less the green dip's tail at hue 255.
    const l9 = 0.548 - 0.024 * Math.cos((66 * Math.PI) / 180) ** 4;
    expect(lead[0]).toBeCloseTo(l9, 5);
    expect(lead.slice(1)).toEqual([0.137, 255]);
    expect(getComputedStyle(el).color).toBe(`oklch(${String(lead[0])} 0.137 255)`);
    expect(harmonyAt(2, 255)[2]).toBeCloseTo(45, 3);
    expect(harmonyAt(3, 220)[2]).toBeCloseTo(70, 3);
    expect(harmonyAt(4, 255)[2]).toBeCloseTo(255, 3);
  });

  it("wraps a turn past 360 degrees round to the start of the wheel", () => {
    theme("light");
    expect(harmonyAt(3, 300)[2]).toBeCloseTo(150, 3);
  });

  it("moves a partner out of the yellow-greens, to 90 below 117.5 and to 142 from there", () => {
    theme("light");
    // 320 + 150 = 470, which is 110; 340 + 150 = 490, which is 130.
    expect(harmonyAt(2, 320)[2]).toBeCloseTo(90, 3);
    expect(harmonyAt(2, 340)[2]).toBeCloseTo(142, 3);
    // 327.5 + 150 is 117.5, the first hue of the upper half
    expect(harmonyAt(2, 327.5)[2]).toBeCloseTo(142, 3);
    expect(harmonyAt(2, 310)[2]).toBeCloseTo(100, 3);
  });

  // Stylo computes calc() in f32 (its CSSFloat), where no turned hue lands
  // within 1e-5 of an edge.
  it.skipIf(server.browser === "firefox")(
    "moves a partner a hair inside the yellow-greens as one at the band's edges",
    () => {
      theme("light");
      expect(harmonyAt(2, 310.000005)[2]).toBeCloseTo(90, 3);
      expect(harmonyAt(2, 327.499995)[2]).toBeCloseTo(90, 3);
      expect(harmonyAt(2, 344.999995)[2]).toBeCloseTo(142, 3);
    },
  );

  it("lifts a yellow partner above the accent, and keeps the others at its lightness", () => {
    theme("light");
    const [yellowL] = harmonyAt(2, 305);
    const [blueL] = harmonyAt(2, 110);
    // the floor's peak, 50% + 32%, and step 9's 56% for a blue
    expect(yellowL).toBeCloseTo(0.82, 2);
    expect(blueL).toBeCloseTo(0.56, 2);
    for (const hue of [0, 60, 120, 180, 240, 300]) {
      expect(harmonyAt(2, hue)[0]).toBeGreaterThanOrEqual(harmonyAt(1, hue)[0]);
    }
  });

  it("gives a partner a fifth more chroma than the accent, so a muted accent's stay muted, and caps a vivid one's", () => {
    theme("light");
    expect(harmonyAt(2, 255)[1]).toBeCloseTo(0.1644, 3);
    expect(harmonyAt(2, 255, 0.05)[1]).toBeCloseTo(0.06, 3);
    // a cyan partner holds less chroma inside sRGB than a vivid seed asks for
    expect(harmonyAt(3, 350, 0.2)[1]).toBeLessThan(0.107);
  });

  it("inks an orange partner of the default blue in white, as the accent", () => {
    theme("light");
    root.style.setProperty("--cp-accent-h", "255");
    const el = host("");
    el.style.color = "var(--cp-harmony-2-on)";
    expect(rgb(getComputedStyle(el).color)).toEqual([255, 255, 255]);
  });

  for (const t of ["light", "dark"] as const) {
    it(`inks every harmony colour at 4.5:1 or more in ${t}`, () => {
      theme(t);
      for (const hue of [0, 45, 95, 150, 200, 255, 310]) {
        root.style.setProperty("--cp-accent-h", String(hue));
        for (const n of [1, 2, 3, 4]) {
          const el = host("");
          el.style.color = `var(--cp-harmony-${String(n)}-on)`;
          el.style.backgroundColor = `var(--cp-harmony-${String(n)})`;
          const cs = getComputedStyle(el);
          expect(
            contrast(cs.color, cs.backgroundColor),
            `hue ${String(hue)} harmony ${String(n)}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it.skipIf(!emulates)(
      `inks every harmony colour at 7:1 or more with more contrast in ${t}`,
      async () => {
        theme(t);
        await media("prefers-contrast", "more");
        // 206.4945 and 266.4945 turn to a partner at 56.4945, whose floor
        // lands on the split where a light partner's lightness steps.
        const hues = [...Array.from({ length: 24 }, (_, i) => i * 15), 206.4945, 266.4945];
        for (const hue of hues) {
          root.style.setProperty("--cp-accent-h", String(hue));
          for (const n of [1, 2, 3, 4]) {
            const el = host("");
            el.style.color = `var(--cp-harmony-${String(n)}-on)`;
            el.style.backgroundColor = `var(--cp-harmony-${String(n)})`;
            const cs = getComputedStyle(el);
            expect(
              contrast(cs.color, cs.backgroundColor),
              `hue ${String(hue)} harmony ${String(n)}`,
            ).toBeGreaterThanOrEqual(7);
          }
        }
      },
    );
  }
});

describe("done fill", () => {
  // The success seed's hue is the app's to set.
  const inks = (fill: () => HTMLElement): number[] => {
    const out: number[] = [];
    for (let hue = 0; hue < 360; hue += 15) {
      root.style.setProperty("--cp-success-h", String(hue));
      const el = fill();
      el.style.color = "oklch(100% 0 0deg)";
      const cs = getComputedStyle(el);
      out.push(contrast(cs.color, cs.backgroundColor));
    }
    return out;
  };
  const token = (): HTMLElement => {
    const el = host("");
    el.style.backgroundColor = "var(--cp-done-fill)";
    return el;
  };
  // A split paints its done main action's fill on itself.
  const split = (): HTMLElement => {
    const el = host("cp-split");
    const main = document.createElement("button");
    main.className = "cp-button";
    main.setAttribute("data-async-status", "success");
    el.append(main);
    return el;
  };

  for (const t of ["light", "dark"] as const) {
    for (const [what, fill] of [
      ["the done fill", token],
      ["a done split", split],
    ] as const) {
      it(`inks white words on ${what} at 4.5:1 or more in ${t}, at every success hue`, () => {
        theme(t);
        expect(Math.min(...inks(fill))).toBeGreaterThanOrEqual(4.5);
      });

      it.skipIf(!emulates)(
        `inks white words on ${what} at 7:1 or more with more contrast in ${t}, at every success hue`,
        async () => {
          theme(t);
          await media("prefers-contrast", "more");
          expect(Math.min(...inks(fill))).toBeGreaterThanOrEqual(7);
        },
      );
    }
  }
});

// A scale step as the browser resolves it: [lightness 0 to 1, chroma, hue].
function scaleAt(token: string, accentHue: number, accentChroma = 0.137): [number, number, number] {
  root.style.setProperty("--cp-accent-h", String(accentHue));
  root.style.setProperty("--cp-accent-c", String(accentChroma));
  const el = host("");
  el.style.color = `var(--cp-${token})`;
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(getComputedStyle(el).color);
  if (m === null) {
    throw new Error(`${token} resolved to ${getComputedStyle(el).color}`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

describe("css/system.css sequential and diverging scales", () => {
  it("runs the default blue's sequential steps from a light sky blue to a dark deep blue", () => {
    theme("light");
    const [l1, , h1] = scaleAt("sequential-1", 255);
    const [l9, , h9] = scaleAt("sequential-9", 255);
    expect([l1, h1, l9, h9].map((v) => Number(v.toFixed(3)))).toEqual([0.86, 225, 0.29, 265]);
  });

  it("keeps step 1 nearest the surface in the dark theme, a dark deep blue", () => {
    theme("dark");
    const [l1, , h1] = scaleAt("sequential-1", 255);
    const [l9, , h9] = scaleAt("sequential-9", 255);
    expect([l1, h1, l9, h9].map((v) => Number(v.toFixed(3)))).toEqual([0.4, 265, 0.92, 225]);
  });

  it("gives a muted accent's scale the slots' floor chroma, 0.13", () => {
    theme("light");
    // step 5: 57.5% at hue 245, under the taper and inside the gamut cap
    expect(scaleAt("sequential-5", 255, 0.05)[1]).toBeCloseTo(0.13, 4);
  });

  it("faces the accent with the opposite piece's hue on both sides of every edge", () => {
    theme("light");
    const edges: readonly (readonly [number, number])[] = [
      [119, 245],
      [120, 355],
      [169, 306],
      [170, 55],
      [307, 55],
      [308, 167],
      [354, 121],
      [355, 245],
    ];
    for (const [accent, opposite] of edges) {
      expect(scaleAt("diverging-1", accent)[2], `accent ${String(accent)}`).toBeCloseTo(
        opposite,
        3,
      );
    }
  });

  it("puts the accent's arm above a neutral grey middle and the opposite arm below it", () => {
    theme("light");
    expect(scaleAt("diverging-5", 255)).toEqual([0.86, 0.008, 260]);
    const [l6, , h6] = scaleAt("diverging-6", 255);
    const [l1, , h1] = scaleAt("diverging-1", 255);
    expect([l6, h6, l1, h1].map((v) => Number(v.toFixed(3)))).toEqual([0.75, 255, 0.42, 55]);
    theme("dark");
    expect(scaleAt("diverging-5", 255)[0]).toBeCloseTo(0.38, 3);
    expect(scaleAt("diverging-9", 255)[0]).toBeCloseTo(0.81, 3);
  });
});

// A series slot as the browser resolves it: [lightness 0 to 1, chroma, hue].
function seriesAt(n: number, accentHue: number, accentChroma = 0.137): [number, number, number] {
  root.style.setProperty("--cp-accent-h", String(accentHue));
  root.style.setProperty("--cp-accent-c", String(accentChroma));
  const el = host("");
  el.style.color = `var(--cp-series-${String(n)})`;
  const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(getComputedStyle(el).color);
  if (m === null) {
    throw new Error(`series ${String(n)} resolved to ${getComputedStyle(el).color}`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

// The light bright level is the 3:1 ceiling over every neutral seed and chroma
// a slot can take, so on the default surfaces it sits between 3.08:1 and
// 3.19:1; one fixed lightness for every hue would reach 3.62:1 at a yellow.
const BRIGHT_MAX = 3.3;

describe("css/system.css series slots", () => {
  it("keeps the accent's hue for slot 1 and turns the others as the harmony partners do", () => {
    theme("light");
    // 255 turned by 0, 150, 210, 30, 60, 90, 120, 240 and 270, with 105 moved
    // out of the yellow-greens to 90
    const hues = [255, 45, 90, 285, 315, 345, 15, 135, 165];
    hues.forEach((h, i) => {
      expect(seriesAt(i + 1, 255)[2], `slot ${String(i + 1)}`).toBeCloseTo(h, 3);
    });
    expect(seriesAt(1, 110)[2]).toBeCloseTo(110, 3);
  });

  it("keeps a deep slot one step under the bright slot of the same hue, in each theme", () => {
    // slot 1 of a 255 accent and slot 2 of a 105 accent are both at hue 255
    theme("light");
    expect(seriesAt(1, 255)[0] - seriesAt(2, 105)[0]).toBeCloseTo(0.18, 3);
    theme("dark");
    expect([1, 2, 3, 4].map((n) => seriesAt(n, 255)[0])).toEqual([0.8, 0.6, 0.8, 0.6]);
  });

  it("sets each light bright slot as light as 3:1 on the surfaces allows at its hue, whatever the hue", () => {
    theme("light");
    const probes = host("");
    const surfaces = ["page", "raised", "sunken", "overlay"].map((name) => {
      const el = document.createElement("span");
      el.style.backgroundColor = `var(--cp-surface-${name})`;
      probes.append(el);
      return el;
    });
    for (let hue = 0; hue < 360; hue += 15) {
      root.style.setProperty("--cp-accent-h", String(hue));
      for (const n of [1, 3, 5, 7, 9]) {
        const worst = Math.min(
          ...surfaces.map((el) => {
            el.style.color = `var(--cp-series-${String(n)})`;
            const cs = getComputedStyle(el);
            return contrast(cs.color, cs.backgroundColor);
          }),
        );
        expect(worst, `hue ${String(hue)} slot ${String(n)}`).toBeGreaterThanOrEqual(3);
        expect(worst, `hue ${String(hue)} slot ${String(n)}`).toBeLessThan(BRIGHT_MAX);
      }
    }
  });

  it("gives a muted accent's slots chroma 0.13, 1.3 times a vivid one's, under the slot's gamut cap", () => {
    theme("light");
    expect(seriesAt(1, 30, 0.05)[1]).toBeCloseTo(0.13, 4);
    expect(seriesAt(1, 30, 0.12)[1]).toBeCloseTo(0.156, 4);
    // at hue 30 the light bright cap is 0.18 - 0.038 * cos(61deg)^5
    expect(seriesAt(1, 30, 0.2)[1]).toBeCloseTo(
      0.18 - 0.038 * Math.cos((61 * Math.PI) / 180) ** 5,
      3,
    );
  });

  for (const t of ["light", "dark"] as const) {
    it(`holds every slot at 3:1 on the page, raised, sunken and overlay surfaces in ${t}`, () => {
      theme(t);
      // Probes built once, so each hue costs one style pass, not one per probe.
      const probes = host("");
      const pairs = ["page", "raised", "sunken", "overlay"].flatMap((s) =>
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
          const el = document.createElement("span");
          el.style.color = `var(--cp-series-${String(n)})`;
          el.style.backgroundColor = `var(--cp-surface-${s})`;
          probes.append(el);
          return { el, name: `slot ${String(n)} on ${s}` };
        }),
      );
      for (let hue = 0; hue < 360; hue += 15) {
        root.style.setProperty("--cp-accent-h", String(hue));
        for (const { el, name } of pairs) {
          const cs = getComputedStyle(el);
          expect(
            contrast(cs.color, cs.backgroundColor),
            `hue ${String(hue)} ${name}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    });
  }

  it("puts a chip's tint and text and a swatch's fill on the slot data-series names", () => {
    theme("light");
    root.style.setProperty("--cp-accent-h", "255");
    const chip = host("cp-chip", { "data-series": "2" }, "span");
    const swatch = host("cp-swatch", { "data-series": "2" }, "span");
    const plain = host("cp-chip", {}, "span");
    const hueOf = (colour: string) => Number(/oklch\([\d.]+ [\d.]+ ([\d.]+)/.exec(colour)?.[1]);
    expect(hueOf(getComputedStyle(chip).backgroundColor)).toBeCloseTo(45, 3);
    expect(hueOf(getComputedStyle(chip).color)).toBeCloseTo(45, 3);
    expect(hueOf(getComputedStyle(plain).backgroundColor)).toBeCloseTo(255, 3);
    const slot = host("");
    slot.style.color = "var(--cp-series-2)";
    expect(getComputedStyle(swatch).backgroundColor).toBe(getComputedStyle(slot).color);
  });
});

describe("css/system.css share bar", () => {
  function shareBar(rows: string): HTMLElement {
    theme("light");
    const el = build(
      `<div class="cp-share"><table class="cp-table"><tbody>${rows}</tbody></table></div>`,
    );
    el.style.inlineSize = "402px";
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
    });
    enhanceShareBar(el.querySelector(".cp-share") as HTMLElement, { signal: life.signal });
    return el;
  }
  const row = (series: string, label: string, n: number) =>
    `<tr data-series="${series}"><th><a href="#${label}">${label}</a></th><td><data value="${String(n)}">${String(n)}</data></td></tr>`;

  it("sizes each segment by its share with the surface showing through a 2px gap", () => {
    const el = shareBar(row("1", "best", 300) + row("2", "alt", 100));
    const [a, b] = [...el.querySelectorAll(".cp-share-bar > span")].map((s) =>
      s.getBoundingClientRect(),
    );
    expect((b?.left ?? 0) - (a?.right ?? 0)).toBeCloseTo(2, 1);
    // The 400px left after the gap, shared 300 to 100.
    expect(a?.width).toBeCloseTo(300, 0);
    expect(b?.width).toBeCloseTo(100, 0);
    expect(a?.height).toBe(24);
    expect(getComputedStyle(el.querySelector(".cp-share-bar") as Element).backgroundColor).toBe(
      "rgba(0, 0, 0, 0)",
    );
  });

  it("keeps a sliver of a tiny share in sight, fills each segment with its slot, and shows an empty whole as a bare track", () => {
    const el = shareBar(row("1", "best", 10_000) + row("3", "alt", 1));
    const [big, tiny] = [...el.querySelectorAll<HTMLElement>(".cp-share-bar > span")];
    expect(tiny?.getBoundingClientRect().width).toBeGreaterThanOrEqual(4);
    const slot = host("");
    slot.style.color = "var(--cp-series-3)";
    expect(getComputedStyle(tiny as Element).backgroundColor).toBe(getComputedStyle(slot).color);
    expect(getComputedStyle(big as Element).backgroundColor).not.toBe(getComputedStyle(slot).color);
    const empty = shareBar(row("1", "none", 0)).querySelector(".cp-share-bar") as HTMLElement;
    const fill = host("");
    fill.style.color = "var(--cp-fill)";
    expect(getComputedStyle(empty).backgroundColor).toBe(getComputedStyle(fill).color);
  });

  it("spaces and sizes a label's glyph in a legend entry as a chip's own glyph", () => {
    const el = shareBar(
      '<tr data-series="1"><th><a href="#best"><span class="cp-icon" data-cp-icon="check" aria-hidden="true"></span>best</a></th><td><data value="3">3</data></td></tr>',
    );
    const entry = el.querySelector(".cp-legend a.cp-filter-chip") as HTMLElement;
    const words = entry.querySelector("bdi") as HTMLElement;
    const glyph = words.querySelector(".cp-icon") as HTMLElement;
    expect(getComputedStyle(words).columnGap).toBe(getComputedStyle(entry).columnGap);
    expect(getComputedStyle(words).alignItems).toBe("center");
    const sm = host("", { style: "inline-size: var(--cp-icon-sm)" }).getBoundingClientRect().width;
    expect(glyph.getBoundingClientRect().width).toBe(sm);
  });

  it("makes a legend link the link pill and a plain entry a chip, and the legend no list", () => {
    const el = shareBar(
      row("1", "best", 3) +
        '<tr data-series="2"><th>plain</th><td><data value="1">1</data></td></tr>',
    );
    const link = el.querySelector(".cp-legend a.cp-filter-chip") as HTMLElement;
    const plain = el.querySelector(".cp-legend button.cp-chip") as HTMLElement;
    expect(getComputedStyle(link).textDecorationLine).toBe("none");
    const pill = document.createElement("a");
    pill.className = "cp-filter-chip";
    pill.href = "#x";
    el.append(pill);
    expect(getComputedStyle(link, "::after").maskImage).toBe(
      getComputedStyle(pill, "::after").maskImage,
    );
    expect(getComputedStyle(link, "::after").maskImage).not.toBe("none");
    // A plain entry is a button drawn as a chip is, with no button's box.
    const chip = document.createElement("span");
    chip.className = "cp-chip";
    plain.after(chip);
    for (const p of [
      "fontFamily",
      "fontSize",
      "fontWeight",
      "lineHeight",
      "letterSpacing",
      "paddingBlockStart",
      "paddingBlockEnd",
      "borderTopStyle",
      "borderBottomStyle",
    ] as const) {
      expect(getComputedStyle(plain)[p], p).toBe(getComputedStyle(chip)[p]);
    }
    expect(getComputedStyle(el.querySelector(".cp-legend") as Element).listStyleType).toBe("none");
  });

  it("reads a row's header as a cell of its row, its glyph beside its link's words", () => {
    const el = shareBar(row("1", "best", 3) + row("2", "alt", 1));
    const th = [...el.querySelectorAll<HTMLElement>("tbody th")];
    const td = el.querySelector("tbody td") as HTMLElement;
    for (const p of ["color", "fontSize", "fontWeight", "paddingInlineStart"] as const) {
      expect(getComputedStyle(th[0] as Element)[p], p).toBe(getComputedStyle(td)[p]);
    }
    expect(getComputedStyle(th[0] as Element).borderBlockEndWidth).toBe("1px");
    expect(getComputedStyle(th[1] as Element).borderBlockEndWidth).toBe("0px");
    const link = th[0]?.querySelector("a") as HTMLElement;
    const glyph = document.createElement("span");
    glyph.className = "cp-icon";
    link.prepend(glyph);
    expect(getComputedStyle(link).display).toBe("inline-flex");
    expect(getComputedStyle(link).alignItems).toBe("center");
  });

  it("fills a one-action row's header with its row, hovered or selected", async () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><tbody><tr data-cp-row-action><th scope="row"><a href="#best" data-cp-stretch>best</a></th><td>3</td></tr></tbody></table>',
    );
    const [th, td] = [el.querySelector("th"), el.querySelector("td")] as HTMLElement[];
    const fill = host("");
    fill.style.color = "var(--cp-wash-hover)";
    // The row's link covers it, so the mouse goes to the row.
    const tr = el.querySelector("tr") as HTMLElement;
    await userEvent.hover(tr);
    expect(getComputedStyle(td as Element).backgroundColor).toBe(getComputedStyle(fill).color);
    expect(getComputedStyle(th as Element).backgroundColor).toBe(getComputedStyle(fill).color);
    await userEvent.unhover(tr);
    const pick = document.createElement("td");
    pick.dataset["col"] = "select";
    pick.setHTMLUnsafe('<label><input type="checkbox" checked aria-label="Pick"></label>');
    th?.before(pick);
    fill.style.color = "var(--cp-selected)";
    expect(getComputedStyle(th as Element).backgroundColor).toBe(getComputedStyle(fill).color);
  });

  it("hides the bar and the legend in Table view outside a .cp root", () => {
    const el = build(
      '<div class="cp-share"><div hidden><table class="cp-table"><tbody></tbody></table></div>' +
        '<div class="cp-share-bar"></div><ul class="cp-legend cp-cluster"><li>best</li></ul></div>',
    );
    const share = el.querySelector(".cp-share") as Element;
    for (const c of share.children) {
      c.toggleAttribute("hidden");
    }
    expect([...share.children].map((c) => c.checkVisibility())).toEqual([true, false, false]);
  });

  it("shows a segment's tip under a mouse", async () => {
    const el = shareBar(row("1", "best", 3) + row("2", "alt", 1));
    await userEvent.hover(el.querySelector(".cp-share-bar > span") as HTMLElement);
    const tip = () => document.querySelector(".cp-tooltip");
    await expect.poll(() => tip()?.matches(":popover-open"), { timeout: 3000 }).toBe(true);
    expect(tip()?.textContent).toBe("best: 3, 75%");
  });
});

describe("css/system.css sparkline", () => {
  function sparkline(values: readonly number[], attrs = "", dir = "ltr"): HTMLElement {
    theme("light");
    const el = build(`<p dir="${dir}">Live <span class="cp-sparkline" ${attrs}></span></p>`);
    const spark = el.querySelector(".cp-sparkline") as HTMLElement;
    renderSparkline(spark, values);
    return spark;
  }
  const box = (el: Element | null) => (el as Element).getBoundingClientRect();
  const slot = (n: number) => {
    const probe = host("");
    probe.style.color = `var(--cp-series-${String(n)})`;
    return getComputedStyle(probe).color;
  };

  it("puts the dot on the last value, inside the sparkline's own box, and the value after it", () => {
    const el = sparkline([0, 10, 5]);
    const plot = box(el.querySelector('[data-part="plot"]'));
    const dot = box(el.querySelector('[data-part="dot"]'));
    expect(plot.width).toBe(96);
    expect(plot.height).toBe(20);
    expect(dot.width).toBe(6);
    expect(dot.left + dot.width / 2).toBeCloseTo(plot.right, 1);
    expect(dot.top + dot.height / 2).toBeCloseTo(plot.top + 10, 1);
    const outer = box(el);
    expect(dot.right).toBeLessThanOrEqual(outer.right);
    const top = sparkline([10, 0]);
    const high = box(top.querySelector('[data-part="plot"]'));
    expect(high.top - box(top).top).toBeGreaterThanOrEqual(3);
    const value = box(el.querySelector('[data-part="last"]'));
    expect(value.left - plot.right).toBeGreaterThanOrEqual(8);
    expect(
      getComputedStyle(el.querySelector('[data-part="last"]') as Element).fontVariantNumeric,
    ).toBe("tabular-nums");
  });

  it("draws in slot 1 by default and in the slot data-series names, its value in ink", () => {
    const plain = sparkline([1, 2]);
    expect(getComputedStyle(plain).color).toBe(slot(1));
    const fourth = sparkline([1, 2], 'data-series="4"');
    const path = fourth.querySelector("path") as SVGPathElement;
    expect(getComputedStyle(fourth).color).toBe(slot(4));
    expect(getComputedStyle(path).fill).toBe("none");
    expect(getComputedStyle(path).strokeWidth).toBe("1.5px");
    expect(getComputedStyle(path).vectorEffect).toBe("non-scaling-stroke");
    const ink = host("");
    ink.style.color = "var(--cp-ink)";
    expect(getComputedStyle(fourth.querySelector('[data-part="last"]') as Element).color).toBe(
      getComputedStyle(ink).color,
    );
  });

  it("runs left to right, its value after the dot, in a right-to-left page", () => {
    const el = sparkline([0, 10, 5], "", "rtl");
    const plot = box(el.querySelector('[data-part="plot"]'));
    const dot = box(el.querySelector('[data-part="dot"]'));
    expect(dot.left + dot.width / 2).toBeCloseTo(plot.right, 1);
    expect(box(el.querySelector('[data-part="last"]')).left).toBeGreaterThan(plot.right);
  });
});

describe("css/system.css figure", () => {
  const box = (el: Element | null) => (el as Element).getBoundingClientRect();
  const ink = (token: string) => {
    const probe = host("");
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  };
  const glyph = (el: Element | null, pseudo: "::before" | "::after") =>
    decodeURIComponent(getComputedStyle(el as Element, pseudo).maskImage);
  function figure(attrs = "", tag = "div", extra = ""): HTMLElement {
    theme("light");
    const end = tag === "a" ? ' href="#x"' : tag === "button" ? ' type="button"' : "";
    const el = build(
      `<div class="cp-grid" style="inline-size: 20rem"><${tag} class="cp-figure"${end} ${attrs}><span data-part="label">Store used</span> <span data-part="value"><data value="85">85</data>&nbsp;<span data-part="unit">%</span></span>${extra}</${tag}></div>`,
    );
    return el.querySelector(".cp-figure") as HTMLElement;
  }

  it("sets the number large under its muted label, with its unit on the number's baseline", () => {
    const fig = figure();
    const label = fig.querySelector('[data-part="label"]') as Element;
    const value = fig.querySelector('[data-part="value"]') as Element;
    const unit = fig.querySelector('[data-part="unit"]') as Element;
    expect(box(value).top).toBeGreaterThanOrEqual(box(label).bottom);
    expect(getComputedStyle(label).fontSize).toBe("13px");
    expect(getComputedStyle(label).color).toBe(ink("--cp-ink-muted"));
    const cs = getComputedStyle(value);
    expect([cs.fontSize, cs.fontWeight, cs.fontVariantNumeric, cs.color]).toEqual([
      "28px",
      "700",
      "tabular-nums",
      ink("--cp-ink"),
    ]);
    expect(getComputedStyle(unit).fontSize).toBe("16px");
    expect(getComputedStyle(unit).color).toBe(ink("--cp-ink-muted"));
    // One baseline: the unit's text bottom sits above the number's by its smaller descent only.
    const number = box(fig.querySelector("data"));
    expect(Math.abs(box(unit).bottom - number.bottom)).toBeLessThan(6);
    expect(box(unit).left).toBeGreaterThan(number.right);
    expect(getComputedStyle(value, "::before").content).toBe("none");
  });

  it("colours a number in its tone and draws a state tone's glyph before it", () => {
    const expected = { success: "m16 9-5.5 5.5L8 12", warning: "m21.73 18", danger: "m15 9-6 6" };
    for (const [tone, path] of Object.entries(expected)) {
      const value = figure(`data-tone="${tone}"`).querySelector('[data-part="value"]') as Element;
      expect(getComputedStyle(value).color, tone).toBe(ink(`--cp-${tone}-11`));
      expect(glyph(value, "::before"), tone).toContain(path);
      const mark = getComputedStyle(value, "::before");
      expect([mark.width, mark.height], tone).toEqual(["24px", "24px"]);
    }
    const neutral = figure('data-tone="neutral"').querySelector('[data-part="value"]') as Element;
    const tone = build('<span data-tone="neutral" style="color: var(--cp-tone-11)"></span>');
    expect(getComputedStyle(neutral).color).toBe(
      getComputedStyle(tone.firstChild as Element).color,
    );
    expect(getComputedStyle(neutral, "::before").content).toBe("none");
  });

  /** The names Chromium's own accessibility tree gives every link and button
   *  in the test frame, each run of white space read as one space. */
  async function exposedNames(): Promise<string[]> {
    const session = cdp();
    await session.send("Accessibility.enable");
    const { frameTree } = (await session.send("Page.getFrameTree")) as {
      frameTree: { frame: { id: string }; childFrames?: { frame: { id: string } }[] };
    };
    const names: string[] = [];
    for (const { frame } of [frameTree, ...(frameTree.childFrames ?? [])]) {
      const { nodes } = (await session.send("Accessibility.getFullAXTree", {
        frameId: frame.id,
      })) as { nodes: { role?: { value: string }; name?: { value: string } }[] };
      for (const n of nodes) {
        if (n.role?.value === "link" || n.role?.value === "button") {
          names.push((n.name?.value ?? "").replace(/\s+/g, " "));
        }
      }
    }
    return names;
  }

  it.skipIf(!emulates)(
    "names a figure link and button by each part and badge apart, the value as it changes",
    async () => {
      const badges =
        '<span class="cp-cluster" data-gap="tight"><span class="cp-chip">3 new</span><span class="cp-chip">Kept from 03:00</span></span>';
      const link = figure("", "a", badges);
      const button = figure("", "button", badges);
      expect(await exposedNames()).toEqual([
        "Store used 85 % 3 new Kept from 03:00",
        "Store used 85 % 3 new Kept from 03:00",
      ]);
      for (const fig of [link, button]) {
        (fig.querySelector("data") as HTMLElement).textContent = "86";
      }
      expect(await exposedNames()).toEqual([
        "Store used 86 % 3 new Kept from 03:00",
        "Store used 86 % 3 new Kept from 03:00",
      ]);
    },
  );

  it("draws a state tone's glyph and the chevron in CanvasText in forced colours", async () => {
    await forceColours();
    const probe = host("");
    probe.style.color = "CanvasText";
    const text = getComputedStyle(probe).color;
    for (const tone of ["success", "warning", "danger"]) {
      const fig = figure(`data-tone="${tone}"`, "button");
      const value = fig.querySelector('[data-part="value"]') as Element;
      expect(getComputedStyle(value, "::before").backgroundColor, tone).toBe(text);
      expect(getComputedStyle(fig, "::after").backgroundColor, tone).toBe(text);
    }
  });

  it("ends each part and badge of a figure that is a control in a spoken space that takes no room", () => {
    const badges =
      '<span class="cp-cluster" data-gap="tight"><span class="cp-chip">3 new</span><span class="cp-chip">Kept from 03:00</span></span>';
    for (const tag of ["a", "button"]) {
      const fig = figure("", tag, badges);
      const [label, value, cluster] = [...fig.children] as Element[];
      const [chip] = [...(cluster as Element).children] as Element[];
      for (const part of [label, value, chip] as Element[]) {
        const space = getComputedStyle(part, "::after");
        expect([space.content, space.position], tag).toEqual(['"" / " "', "absolute"]);
      }
      expect(getComputedStyle(cluster as Element, "::after").content, tag).toBe("none");
      expect(getComputedStyle(cluster?.lastElementChild as Element, "::after").content, tag).toBe(
        "none",
      );
    }
    const still = figure("", "div", badges).querySelector('[data-part="label"]') as Element;
    expect(getComputedStyle(still, "::after").content).toBe("none");
  });

  it("puts a sparkline beside the number at the figure's end, in the figure's slot", () => {
    const fig = figure('data-series="4"', "div", '<span class="cp-sparkline"></span>');
    const spark = fig.querySelector(".cp-sparkline") as HTMLElement;
    renderSparkline(spark, [1, 3, 2], { last: false });
    const value = box(fig.querySelector('[data-part="value"]'));
    const line = box(spark);
    expect(line.top).toBeLessThan(value.bottom);
    expect(line.bottom).toBeGreaterThan(value.top);
    expect(box(fig).right - line.right).toBeCloseTo(17, 0);
    expect(getComputedStyle(spark).color).toBe(ink("--cp-series-4"));
    expect(getComputedStyle(fig, "::after").content).toBe("none");
  });

  it("puts a kept line under the number in the number's column, alone, beside a sparkline or a chevron", () => {
    const kept = '<small class="cp-kept">Partial read, last whole read at 14:05</small>';
    const beside = figure('data-series="4"', "div", `<span class="cp-sparkline"></span>${kept}`);
    const spark = beside.querySelector(".cp-sparkline") as HTMLElement;
    renderSparkline(spark, [1, 3, 2], { last: false });
    for (const fig of [figure("", "div", kept), beside, figure("", "a", kept)]) {
      const value = box(fig.querySelector('[data-part="value"]'));
      const under = box(fig.querySelector(".cp-kept"));
      expect(under.top, fig.outerHTML).toBeGreaterThanOrEqual(value.bottom);
      expect(under.left, fig.outerHTML).toBeCloseTo(value.left, 0);
    }
    expect(box(beside.querySelector(".cp-kept")).right).toBeLessThanOrEqual(box(spark).left);
  });

  it.each(["light", "dark"] as const)(
    "wraps a kept line's long date inside a 14rem tile beside a sparkline and a chevron, in the %s theme",
    (t) => {
      const kept =
        '<small class="cp-kept">Partial read, last complete read at 28\u00A0September\u00A02025,\u00A014:05</small>';
      const fig = figure('data-series="4"', "a", `<span class="cp-sparkline"></span>${kept}`);
      theme(t);
      (fig.parentElement as HTMLElement).style.inlineSize = "14rem";
      const spark = fig.querySelector(".cp-sparkline") as HTMLElement;
      renderSparkline(spark, [1, 3, 2], { last: false });
      const line = fig.querySelector(".cp-kept") as HTMLElement;
      const text = document.createRange();
      text.selectNodeContents(line);
      const words = text.getBoundingClientRect();
      expect(words.right).toBeLessThanOrEqual(box(spark).left);
      expect(words.left).toBeGreaterThanOrEqual(box(fig).left);
      expect(fig.scrollWidth).toBeLessThanOrEqual(fig.clientWidth);
    },
  );

  it("ends a figure that opens something in a chevron, down for a list, turned while it is open", () => {
    const link = figure("", "a");
    expect(glyph(link, "::after")).toContain("m9 18 6-6-6-6");
    expect(getComputedStyle(link).textDecorationLine).toBe("none");
    const chevron = getComputedStyle(link, "::after");
    expect([chevron.width, chevron.height, chevron.backgroundColor]).toEqual([
      "18px",
      "18px",
      ink("--cp-ink-muted"),
    ]);
    const shut = figure('aria-expanded="false"', "button");
    shut.style.setProperty("transition", "none");
    expect(glyph(shut, "::after")).toContain("m6 9 6 6 6-6");
    expect(getComputedStyle(shut, "::after").rotate).toBe("none");
    const open = figure('aria-expanded="true"', "button");
    expect(getComputedStyle(open, "::after").rotate).toBe("180deg");
    expect(getComputedStyle(open).backgroundColor).toBe(ink("--cp-selected"));
    expect(getComputedStyle(open).borderColor).toBe(ink("--cp-border-strong"));
    expect(getComputedStyle(shut).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it.skipIf(!emulates)("turns an open figure's chevron at once under reduced motion", async () => {
    await media("prefers-reduced-motion", "reduce");
    const open = figure('aria-expanded="true"', "button");
    const chevron = getComputedStyle(open, "::after");
    expect([chevron.transitionDuration, chevron.rotate]).toEqual(["0s", "180deg"]);
  });

  it("keeps a sparkline and the chevron in their own columns, the chevron last", () => {
    const fig = figure("", "a", '<span class="cp-sparkline"></span>');
    renderSparkline(fig.querySelector(".cp-sparkline") as HTMLElement, [1, 2], { last: false });
    const cols = getComputedStyle(fig).gridTemplateColumns.split(" ");
    expect(cols).toHaveLength(3);
    expect(cols[2]).toBe("18px");
  });

  it("points a link figure's chevron the reading way in a right-to-left page", () => {
    const fig = figure('dir="rtl"', "a");
    expect(getComputedStyle(fig, "::after").scale).toBe("-1 1");
  });

  it("presses a figure that is a button and rings it on focus", () => {
    const fig = figure("data-cp-pressed", "button");
    fig.style.transition = "none";
    // Firefox keeps the scale as a float32, 0.9700000286.
    expect(new DOMMatrix(getComputedStyle(fig).transform).a).toBeCloseTo(0.97, 6);
    fig.removeAttribute("data-cp-pressed");
    expect(getComputedStyle(fig).borderColor).toBe(ink("--cp-line"));
    fig.focus({ focusVisible: true });
    expect(getComputedStyle(fig).outlineStyle).toBe("solid");
    expect(getComputedStyle(fig).textAlign).toBe("start");
    // A button fills its grid cell as a tile does.
    expect(box(fig).width).toBe(320);
  });

  it("sizes an icon by its tier: 1em inline, then 14, 18, 24 and 48px", () => {
    const line = host("cp", { style: "font-size: 20px" });
    const sizes = ["inline", "sm", "ui", "lg", "hero"].map((size) => {
      const icon = document.createElement("span");
      icon.className = "cp-icon";
      icon.dataset["cpIcon"] = "check";
      icon.dataset["cpIconSize"] = size;
      line.append(icon);
      return [box(icon).width, box(icon).height];
    });
    expect(sizes).toEqual([
      [20, 20],
      [14, 14],
      [18, 18],
      [24, 24],
      [48, 48],
    ]);
  });

  it("leads a card link's label with its glyph, at the label's own height", () => {
    const plain = figure("", "a").querySelector('[data-part="label"]') as HTMLElement;
    const card = figure("", "a");
    const label = card.querySelector('[data-part="label"]') as HTMLElement;
    label.prepend(
      build('<span class="cp-icon" data-cp-icon="arrow-up"></span>').firstChild as Node,
    );
    const icon = label.querySelector(".cp-icon") as Element;
    expect([box(icon).width, box(icon).height]).toEqual([14, 14]);
    expect(getComputedStyle(icon).backgroundColor).toBe(ink("--cp-ink-muted"));
    const words = document.createRange();
    words.selectNodeContents(label.lastChild as Node);
    expect(words.getBoundingClientRect().left - box(icon).right).toBe(4);
    expect(box(icon).left).toBe(box(card).left + 17);
    // Firefox lays out in 1/60 px, so heights agree to a hundredth.
    expect(box(label).height).toBeCloseTo(box(plain).height, 2);
  });

  it("sets a card link's badges as a row of chips under its number, at the start", () => {
    const chips = '<span class="cp-chip">3 new</span><span class="cp-chip">Kept from 03:00</span>';
    const card = figure("", "a", `<span class="cp-cluster" data-gap="tight">${chips}</span>`);
    const value = card.querySelector('[data-part="value"]') as Element;
    const [first, second] = [...card.querySelectorAll(".cp-chip")] as [Element, Element];
    expect(box(first).top).toBeGreaterThanOrEqual(box(value).bottom);
    expect(box(first).left).toBe(box(value).left);
    expect(box(second).top).toBe(box(first).top);
    expect(box(second).left - box(first).right).toBe(8);
    // The chevron still spans the label and number rows, beside them.
    expect(getComputedStyle(card, "::after").gridRowStart).toBe("1");
    expect(getComputedStyle(card, "::after").gridColumnStart).toBe("2");
  });

  it("keeps a narrow card link's badges on one line, under the chevron's column too", () => {
    const chips =
      '<span class="cp-chip" data-tone="warning">3 new</span><span class="cp-chip" data-tone="neutral">Kept from 03:00</span>';
    const card = figure("", "a", `<span class="cp-cluster" data-gap="tight">${chips}</span>`);
    const [first, second] = [...card.querySelectorAll(".cp-chip")] as [Element, Element];
    const badges = box(second).right - box(first).left;
    const inset = box(first).left - box(card).left;
    // As wide as the badges and the card's insets, as the gallery's three
    // card links are at 1400px, which leaves the label's column too narrow.
    (card.parentElement as HTMLElement).style.inlineSize =
      `${String(Math.ceil(badges + 2 * inset))}px`;
    const label = parseFloat(getComputedStyle(card).gridTemplateColumns);
    expect(label).toBeLessThan(badges);
    expect(box(second).top).toBe(box(first).top);
  });
});

describe("css/system.css list as a grid of tiles", () => {
  const box = (el: Element | null) => (el as Element).getBoundingClientRect();
  const paint = (token: string) => {
    const probe = host("");
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  };
  const card = (cover = "", title = "Frieren") =>
    `<li><a class="cp-list-row" href="#x"><span class="cp-cover"${cover}><span class="cp-icon" data-cp-icon="tv"></span><span class="cp-chip">Best</span></span><span class="cp-cell-stack"><strong>${title}</strong><small>2023, 28 episodes</small></span></a></li>`;
  function grid(...cards: string[]): HTMLElement {
    theme("light");
    return build(
      `<ul class="cp-list" data-layout="grid" style="inline-size: 40rem">${cards.join("")}</ul>`,
    );
  }

  it("lays its tiles out in as many 9.5rem columns as fit, 12px apart, with no box, lines or fill", () => {
    const list = grid(card(), card(), card(), card()).firstElementChild as HTMLElement;
    const tiles = [...list.querySelectorAll(".cp-list-row")].map((a) => a.getBoundingClientRect());
    const [first, second, third, fourth] = tiles as [DOMRect, DOMRect, DOMRect, DOMRect];
    expect([second.top, third.top]).toEqual([first.top, first.top]);
    expect(second.left - first.right).toBeCloseTo(12, 1);
    expect(first.width).toBeCloseTo((640 - 2 * 12) / 3, 1);
    expect(fourth.top).toBeGreaterThan(first.bottom);
    const cs = getComputedStyle(list);
    expect([cs.borderTopStyle, cs.backgroundColor]).toEqual(["none", "rgba(0, 0, 0, 0)"]);
    expect(getComputedStyle(list.children[1] as Element).borderTopStyle).toBe("none");
    const row = getComputedStyle(list.querySelector(".cp-list-row") as Element);
    expect([row.paddingTop, row.paddingLeft, row.backgroundColor]).toEqual([
      "0px",
      "0px",
      "rgba(0, 0, 0, 0)",
    ]);
  });

  it("draws a 2:3 cover over a bold title and its muted facts, the tile one link", () => {
    const a = grid(card()).querySelector(".cp-list-row") as HTMLElement;
    const cover = a.querySelector(".cp-cover") as Element;
    const title = a.querySelector("strong") as Element;
    const meta = a.querySelector("small") as Element;
    expect(box(cover).height).toBeCloseTo((box(cover).width * 3) / 2, 0);
    expect(getComputedStyle(cover).borderRadius).toBe("4px");
    expect(box(title).top - box(cover).bottom).toBeCloseTo(8, 2);
    expect(box(meta).top - box(title).bottom).toBeCloseTo(8, 2);
    const t = getComputedStyle(title);
    expect([t.fontSize, t.fontWeight, t.color]).toEqual(["14px", "700", paint("--cp-ink")]);
    const m = getComputedStyle(meta);
    expect([m.fontSize, m.color]).toEqual(["13px", paint("--cp-ink-muted")]);
    expect(getComputedStyle(a).textDecorationLine).toBe("none");
  });

  it("keeps each title under its cover when a neighbour's title wraps", () => {
    const long = "Frieren: Beyond Journey's End, the second season and its specials";
    const [, short] = [...grid(card("", long), card()).querySelectorAll(".cp-list-row")] as [
      Element,
      Element,
    ];
    const cover = short.querySelector(".cp-cover") as Element;
    expect(box(short.querySelector("strong")).top - box(cover).bottom).toBeCloseTo(8, 2);
  });

  it("fills a stand-in in a harmony colour with its glyph centred, and a chip at the top start", () => {
    for (const n of ["1", "2", "3", "4"]) {
      const cover = grid(card(` data-harmony="${n}"`)).querySelector(".cp-cover") as Element;
      expect(getComputedStyle(cover).backgroundColor, n).toBe(paint(`--cp-harmony-${n}`));
      expect(getComputedStyle(cover).color, n).toBe(paint(`--cp-harmony-${n}-on`));
    }
    const cover = grid(card()).querySelector(".cp-cover") as Element;
    expect(getComputedStyle(cover).backgroundColor).toBe(paint("--cp-harmony-1"));
    const icon = box(cover.querySelector(".cp-icon"));
    expect([icon.width, icon.height]).toEqual([32, 32]);
    const c = box(cover);
    expect(icon.left + 16).toBeCloseTo(c.left + c.width / 2, 0);
    expect(icon.top + 16).toBeCloseTo(c.top + c.height / 2, 0);
    const chip = box(cover.querySelector(".cp-chip"));
    expect([chip.top - c.top, chip.left - c.left]).toEqual([8, 8]);
    const rtl = grid(card(' dir="rtl"')).querySelector(".cp-cover") as Element;
    expect(box(rtl).right - box(rtl.querySelector(".cp-chip")).right).toBe(8);
  });

  it("fills the cover with the work's own image", () => {
    const img =
      '<img alt="" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22100%22 height=%22100%22/%3E">';
    const a = grid(card()).querySelector(".cp-list-row") as HTMLElement;
    const cover = a.querySelector(".cp-cover") as Element;
    cover.prepend(build(img).firstChild as Node);
    const pic = cover.querySelector("img") as Element;
    expect(box(pic).toJSON()).toEqual(box(cover).toJSON());
    expect(getComputedStyle(pic).objectFit).toBe("cover");
  });

  it("rings the whole tile on focus, its title and facts inside the ring", () => {
    const a = grid(card()).querySelector(".cp-list-row") as HTMLElement;
    const cover = a.querySelector(".cp-cover") as HTMLElement;
    cover.style.transition = "none";
    a.focus({ focusVisible: true });
    expect(getComputedStyle(cover).outlineStyle).toBe("none");
    const ring = getComputedStyle(a);
    expect([ring.outlineStyle, ring.outlineWidth, ring.outlineOffset]).toEqual([
      "solid",
      "2px",
      "2px",
    ]);
    expect(ring.outlineColor).toBe(paint("--cp-focus-ring"));
    expect(ring.borderTopLeftRadius).toBe(getComputedStyle(cover).borderTopLeftRadius);
    const [tile, words] = [box(a), box(a.querySelector(".cp-cell-stack") as Element)];
    expect(words.top).toBeGreaterThanOrEqual(box(cover).bottom);
    expect(words.bottom).toBeLessThanOrEqual(tile.bottom);
    expect(words.left).toBeGreaterThanOrEqual(tile.left);
  });

  it.skipIf(!emulates)(
    "keeps a hovered cover's shadow and drops its lift under reduced motion",
    async () => {
      await media("prefers-reduced-motion", "reduce");
      const a = grid(card()).querySelector(".cp-list-row") as HTMLElement;
      const cover = a.querySelector(".cp-cover") as HTMLElement;
      cover.style.transition = "none";
      await userEvent.hover(a);
      expect(getComputedStyle(cover).scale).toBe("none");
      expect(getComputedStyle(cover).boxShadow).not.toBe("none");
    },
  );

  it.skipIf(!emulates)(
    "outlines a stand-in in forced colours, where its fill is gone",
    async () => {
      await media("forced-colors", "active");
      const cover = grid(card()).querySelector(".cp-cover") as Element;
      const cs = getComputedStyle(cover);
      expect([cs.borderStyle, cs.borderWidth]).toEqual(["solid", "1px"]);
      expect(cs.borderColor).toBe(paint("CanvasText"));
    },
  );
});

describe("css/system.css in-flow surfaces", () => {
  const paint = (token: string) => {
    const probe = host("");
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  };
  const PROBE = '<span data-probe style="background: var(--cp-surface)">x</span>';
  const SURFACES = [
    ["a panel", `<div class="cp-panel">${PROBE}</div>`],
    ["a figure", `<div class="cp-figure"><span data-part="label">Seeders</span>${PROBE}</div>`],
    [
      "a figure button",
      `<button class="cp-figure" type="button"><span data-part="label">Seeders</span>${PROBE}</button>`,
    ],
    [
      "an accordion",
      `<div class="cp-accordion"><details open><summary>Phases</summary>${PROBE}</details></div>`,
    ],
    [
      "a detail pane",
      `<div class="cp-list-detail"><ul><li>a</li></ul><section class="cp-detail">${PROBE}</section></div>`,
    ],
    ["a gate's panel", `<main class="cp-gate"><div class="cp-panel">${PROBE}</div></main>`],
    [
      "a table's scroll region",
      `<div class="cp-table-scroll"><table class="cp-table"><tr><td>${PROBE}</td></tr></table></div>`,
    ],
    [
      "a list's scroll region",
      `<div class="cp-list-scroll"><ul class="cp-list" data-surface="plain"><li>${PROBE}</li></ul></div>`,
    ],
    ["a boxed list", `<ul class="cp-list"><li>${PROBE}</li></ul>`],
  ] as const;
  const BOX: Record<string, string> = {
    "a detail pane": ".cp-detail",
    "a gate's panel": ".cp-panel",
    "a table's scroll region": ".cp-table-scroll",
    "a list's scroll region": ".cp-list-scroll",
  };

  it.each(
    (["light", "dark"] as const).flatMap((t) =>
      (["--cp-surface-page", "--cp-surface-raised"] as const).flatMap((under) =>
        SURFACES.map(([name, markup]) => [name, t, under, markup] as const),
      ),
    ),
  )(
    "outlines %s with one line and no fill, on the surface it sits on (%s, %s)",
    (name, t, under, markup) => {
      theme(t);
      const el = build(
        `<div style="--cp-surface: var(${under}); background: var(${under})">${markup}</div>`,
      );
      const box = el.querySelector(BOX[name] ?? "[class]:not([data-probe]) ") as Element;
      const cs = getComputedStyle(box);
      expect([cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor]).toEqual([
        "solid",
        "1px",
        paint("--cp-line"),
      ]);
      expect(cs.borderTopLeftRadius).toBe("6px");
      expect(cs.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      const probe = el.querySelector("[data-probe]") as Element;
      expect(getComputedStyle(probe).backgroundColor).toBe(paint(under));
    },
  );
});

describe("css/system.css list surfaces", () => {
  const paint = (token: string) => {
    const probe = host("");
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  };
  // A span that paints whatever --cp-surface its row hands a chart.
  const SURFACE = '<span data-probe style="background: var(--cp-surface)"></span>';
  const row = (attrs = "") =>
    `<li><div class="cp-list-row"${attrs}><span class="cp-cell-stack"><span>Frieren</span><small>Checked <a href="#l">4 minutes ago</a></small></span>${SURFACE}</div></li>`;
  const probe = (el: Element) =>
    getComputedStyle(el.querySelector("[data-probe]") as Element).backgroundColor;

  it.each(["light", "dark"] as const)(
    "outlines a boxed list with no fill, its rows on the surface it sits on (%s)",
    (t) => {
      theme(t);
      const el = build(
        `<div style="--cp-surface: var(--cp-surface-sunken); background: var(--cp-surface-sunken)"><ul class="cp-list">${row()}</ul></div>`,
      );
      const list = getComputedStyle(el.querySelector(".cp-list") as Element);
      expect(list.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect([list.borderTopStyle, list.borderTopWidth]).toEqual(["solid", "1px"]);
      expect(probe(el)).toBe(paint("--cp-surface-sunken"));
    },
  );

  it.each(["light", "dark"] as const)(
    "draws each card row one fill step up with no line, 8px apart, the reader's own on the accent's wash (%s)",
    (t) => {
      theme(t);
      const el = build(
        `<ul class="cp-list" data-surface="card" style="inline-size: 20rem">${row()}${row(" data-own")}</ul>`,
      );
      const list = getComputedStyle(el.querySelector(".cp-list") as Element);
      expect([list.borderTopWidth, list.backgroundColor]).toEqual(["0px", "rgba(0, 0, 0, 0)"]);
      const [one, own] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
        HTMLElement,
        HTMLElement,
      ];
      const second = el.querySelectorAll("li")[1] as Element;
      expect(getComputedStyle(second).borderTopWidth).toBe("0px");
      expect(own.getBoundingClientRect().top - one.getBoundingClientRect().bottom).toBe(8);
      expect(getComputedStyle(one).backgroundColor).toBe(paint("--cp-surface-raised"));
      expect(getComputedStyle(one).borderTopLeftRadius).toBe("6px");
      expect(probe(one)).toBe(paint("--cp-surface-raised"));
      expect(getComputedStyle(own).backgroundColor).toBe(paint("--cp-accent-wash"));
      expect(probe(own)).toBe(paint("--cp-accent-wash"));
    },
  );

  it.each([
    ["light", 255],
    ["dark", 255],
    ["light", 25],
    ["dark", 25],
    ["light", 145],
    ["dark", 145],
    ["light", 300],
    ["dark", 300],
  ] as const)(
    "inks the reader's own card at 4.5:1 or more: title, line, link, time and accent words (%s, accent hue %i)",
    (t, hue) => {
      theme(t);
      root.style.setProperty("--cp-accent-h", String(hue));
      const el = build(
        `<ol class="cp-list" data-surface="card"><li><div class="cp-list-row" data-own><span class="cp-cell-stack"><span>You</span><small>Checked <a href="#l">the log</a></small></span><span data-part="end"><time>3m ago</time></span><span data-probe style="color: var(--cp-accent-ink)">Edited</span></div></li></ol>`,
      );
      const own = getComputedStyle(el.querySelector(".cp-list-row") as Element).backgroundColor;
      for (const sel of [".cp-cell-stack > span", "small", "small a", "time", "[data-probe]"]) {
        expect(
          contrast(getComputedStyle(el.querySelector(sel) as Element).color, own),
          sel,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each(["light", "dark"] as const)(
    "draws a card on a raised surface, such as an app's own raised region, a step the other way, on the page's fill (%s)",
    (t) => {
      theme(t);
      const el = build(
        `<section style="--cp-surface: var(--cp-surface-raised); background: var(--cp-surface-raised)"><ol class="cp-list" data-surface="card">${row()}${row(" data-own")}</ol></section>`,
      );
      const [one, own] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
        HTMLElement,
        HTMLElement,
      ];
      expect(getComputedStyle(one).backgroundColor).toBe(paint("--cp-surface-page"));
      expect(probe(one)).toBe(paint("--cp-surface-page"));
      expect(getComputedStyle(own).backgroundColor).toBe(paint("--cp-accent-wash"));
    },
  );

  it("keeps a selected card row's fill over the card's", () => {
    theme("light");
    const el = build(`<ul class="cp-list" data-surface="card">${row(' aria-current="page"')}</ul>`);
    expect(getComputedStyle(el.querySelector(".cp-list-row") as Element).backgroundColor).toBe(
      paint("--cp-selected"),
    );
  });

  it("lines each card in forced colours, the reader's own 2px", async () => {
    await forceColours();
    theme("light");
    const el = build(`<ul class="cp-list" data-surface="card">${row()}${row(" data-own")}</ul>`);
    const [one, own] = [...el.querySelectorAll(".cp-list-row")].map((r) => getComputedStyle(r));
    expect([one?.outlineStyle, one?.outlineWidth, one?.outlineOffset]).toEqual([
      "solid",
      "1px",
      "-1px",
    ]);
    expect([own?.outlineStyle, own?.outlineWidth, own?.outlineOffset]).toEqual([
      "solid",
      "2px",
      "-2px",
    ]);
  });
});

describe("css/system.css meter", () => {
  const box = (el: Element | null) => (el as Element).getBoundingClientRect();
  const token = (name: string) => {
    const probe = host("");
    probe.style.color = `var(${name})`;
    return getComputedStyle(probe).color;
  };
  function meter(bars: string, attrs = "", dir = "ltr"): HTMLElement {
    theme("light");
    const el = build(
      `<div dir="${dir}" style="inline-size: 302px"><div class="cp-meter" ${attrs}><div data-part="bar">${bars}</div><small data-part="words">Store</small></div></div>`,
    );
    const m = el.querySelector(".cp-meter") as HTMLElement;
    enhanceMeter(m);
    return m;
  }
  // The element's paint from one screenshot, read back by CSS pixel.
  async function paint(el: Element): Promise<(x: number, y: number) => string> {
    const shot = await page.screenshot({ element: el, base64: true, save: false });
    const png = await (await fetch(`data:image/png;base64,${shot}`)).blob();
    const img = await createImageBitmap(png);
    const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
    if (ctx === null) {
      throw new Error("no 2d context");
    }
    ctx.drawImage(img, 0, 0);
    const scale = img.width / box(el).width;
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    return (x, y) => {
      const at = (Math.floor(y * scale) * img.width + Math.floor(x * scale)) * 4;
      return px.slice(at, at + 3).join(",");
    };
  }

  it("lays its meters out as one 8px bar, a 2px gap between them, each sized by its range", () => {
    const el = meter('<meter max="12" value="12"></meter><meter max="6" value="3"></meter>');
    const [a, b] = [...el.querySelectorAll("meter")].map(box) as [DOMRect, DOMRect];
    expect([a.width, b.width, a.height, b.height]).toEqual([200, 100, 8, 8]);
    expect(b.left - a.right).toBe(2);
    const cs = getComputedStyle(el.querySelector("meter") as Element);
    expect(cs.borderTopLeftRadius).toBe("2px");
    expect(cs.backgroundColor).toBe(token("--cp-fill"));
  });

  it("paints the fill over the bar's whole height up to the value, from the start side", async () => {
    theme("light");
    const el = build(
      ["ltr", "rtl"]
        .map(
          (dir) =>
            `<div dir="${dir}" class="cp-meter" style="inline-size: 300px"><div data-part="bar"><meter max="100" value="50"></meter></div></div>`,
        )
        .join(""),
    );
    const at = await paint(el);
    for (const [i, m] of [...el.querySelectorAll("meter")].entries()) {
      const top = box(m).top - box(el).top;
      const rows = (x: number) =>
        new Set(Array.from({ length: 8 }, (_, y) => at(x, top + y + 0.5)));
      const [near, far] = i === 0 ? [rows(50), rows(250)] : [rows(250), rows(50)];
      expect(near.size, String(i)).toBe(1);
      expect(far.size, String(i)).toBe(1);
      expect([...near][0], String(i)).not.toBe([...far][0]);
    }
  });

  it("fills in the accent, a series slot or tone, and the warning or danger past low or high", () => {
    const store = '<meter max="500" low="400" high="450" optimum="0" value="300"></meter>';
    const fill = (el: HTMLElement) => getComputedStyle(el.querySelector("meter") as Element).color;
    expect(fill(meter(store))).toBe(token("--cp-accent"));
    expect(fill(meter(store, 'data-series="2"'))).toBe(token("--cp-series-2"));
    expect(fill(meter('<meter max="9" value="1" data-series="5"></meter>'))).toBe(
      token("--cp-series-5"),
    );
    expect(fill(meter(store.replace("300", "420"), 'data-series="2"'))).toBe(
      token("--cp-warning-9"),
    );
    expect(fill(meter(store.replace("300", "470")))).toBe(token("--cp-danger-9"));
  });

  it("draws a level past its optimum's glyph before the words, and none at the optimum", () => {
    const store = '<meter max="500" low="400" high="450" optimum="0" value="300"></meter>';
    const glyph = (el: HTMLElement) =>
      decodeURIComponent(
        getComputedStyle(el.querySelector('[data-part="words"]') as Element, "::before").maskImage,
      );
    expect(glyph(meter(store))).toBe("none");
    expect(glyph(meter(store.replace("300", "420")))).toContain("M12 9v4");
    expect(glyph(meter(store.replace("300", "470")))).toContain("m15 9-6 6");
  });

  it("fills every meter and draws each level's glyph in CanvasText in forced colours", async () => {
    await forceColours();
    const probe = host("");
    probe.style.color = "CanvasText";
    const text = getComputedStyle(probe).color;
    const store = '<meter max="500" low="400" high="450" optimum="0" value="300"></meter>';
    for (const [value, attrs] of [
      ["300", ""],
      ["300", 'data-series="2"'],
      ["420", 'data-tone="success"'],
      ["470", ""],
    ] as const) {
      const el = meter(store.replace("300", value), attrs);
      const at = `${value} ${attrs}`;
      expect(getComputedStyle(el.querySelector("meter") as Element).color, at).toBe(text);
      if (value !== "300") {
        const words = el.querySelector('[data-part="words"]') as Element;
        expect(getComputedStyle(words, "::before").backgroundColor, at).toBe(text);
      }
    }
  });

  it("puts each mark's tick over the bar at its point and its words under it", () => {
    const el = meter(
      '<meter max="10" value="1"></meter><meter max="30" low="15" high="27" value="1"></meter>',
    );
    const bar = box(el.querySelector('[data-part="bar"]'));
    const marks = [...el.querySelectorAll('[data-part="marks"] > span')];
    // 300px of shares after the gap: 75px, the gap, then 225px.
    for (const [i, point] of [77 + 112.5, 77 + 202.5].entries()) {
      const at = box(marks[i] as Element);
      const tick = getComputedStyle(marks[i] as Element, "::before");
      const end = at.bottom - parseFloat(tick.bottom);
      expect(at.left + parseFloat(tick.left) + parseFloat(tick.width) / 2 - bar.left).toBeCloseTo(
        point,
        0,
      );
      expect(at.left - bar.left).toBeCloseTo(point, 0);
      expect(at.top).toBeGreaterThanOrEqual(bar.bottom);
      expect(end).toBeCloseTo(at.top, 1);
      expect(end - parseFloat(tick.height)).toBeLessThanOrEqual(bar.top + 0.01);
    }
    const words = document.createRange();
    words.selectNodeContents(marks[0] as Element);
    const text = words.getBoundingClientRect();
    expect(text.left + text.width / 2 - bar.left).toBeCloseTo(189.5, 0);
    expect(getComputedStyle(marks[0] as Element).fontSize).toBe("13px");
  });

  it("rings each tick in the surface it sits on, its ink at 3:1 on that surface, in both themes", () => {
    for (const t of ["light", "dark"] as const) {
      for (const surface of ["--cp-surface-page", "--cp-surface-raised"]) {
        const el = meter('<meter max="100" low="80" high="90" value="95"></meter>');
        theme(t);
        el.style.setProperty("--cp-surface", `var(${surface})`);
        const ring = token(surface);
        for (const mark of el.querySelectorAll('[data-part="marks"] > span')) {
          const tick = getComputedStyle(mark, "::before");
          expect(tick.boxShadow).toBe(`${ring} 0px 0px 0px 1px`);
          expect(contrast(tick.backgroundColor, ring)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("measures marks from the end in a right-to-left page", () => {
    const el = meter('<meter max="100" low="80" value="1"></meter>', "", "rtl");
    const bar = box(el.querySelector('[data-part="bar"]'));
    const mark = box(el.querySelector('[data-part="marks"] > span'));
    expect(bar.right - (mark.left + mark.width / 2)).toBeCloseTo(302 * 0.8, 0);
  });
});

describe("css/system.css ranked bars", () => {
  const box = (el: Element | null) => (el as Element).getBoundingClientRect();
  const slot = (n: number) => {
    const probe = host("");
    probe.style.color = `var(--cp-series-${String(n)})`;
    return getComputedStyle(probe).color;
  };
  function ranked(rows: string, attrs = "", dir = "ltr"): HTMLTableElement {
    theme("light");
    const el = build(
      `<div dir="${dir}" style="inline-size: 400px"><table class="cp-table" ${attrs}><thead><tr><th>Member</th><th data-bar>Sent</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    );
    const table = el.querySelector("table") as HTMLTableElement;
    enhanceRankedBars(table);
    return table;
  }
  const row = (value: number, attrs = "", cell = "") =>
    `<tr ${attrs}><th>a</th><td data-bar ${cell}><data value="${String(value)}">${String(value)}</data></td></tr>`;
  interface Part {
    readonly number: DOMRect;
    readonly bar: DOMRect;
    readonly fill: Element | null;
  }
  const parts = (table: HTMLTableElement): Part[] =>
    [...table.querySelectorAll("tbody tr")].map((r) => ({
      number: box(r.querySelector("data")),
      bar: box(r.querySelector('[data-part="bar"]')),
      fill: r.querySelector('[data-part="bar"] > span'),
    }));

  it("ends a bar column's header where its numbers end, in either direction", () => {
    for (const dir of ["ltr", "rtl"]) {
      const table = ranked(row(1000) + row(25), "", dir);
      const words = document.createRange();
      words.selectNodeContents(table.querySelector("thead th[data-bar]") as Element);
      const head = words.getBoundingClientRect();
      for (const p of parts(table)) {
        if (dir === "ltr") {
          expect(Math.abs(head.right - p.number.right)).toBeLessThanOrEqual(1);
        } else {
          expect(Math.abs(head.left - p.number.left)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("draws a 6rem bar after each number, the bars on one start, each filled to its share", () => {
    const table = ranked(row(1000) + row(250) + row(1));
    const [top, mid, low] = parts(table) as [Part, Part, Part];
    for (const p of [top, mid, low]) {
      expect([p.bar.width, p.bar.left]).toEqual([96, top.bar.left]);
      expect(p.bar.left - p.number.right).toBeCloseTo(8, 0);
      expect(box(p.fill).left).toBe(p.bar.left);
      expect(box(p.fill).height).toBe(8);
    }
    expect(mid.number.right).toBeCloseTo(top.number.right, 1);
    expect([box(top.fill).width, box(mid.fill).width, box(low.fill).width]).toEqual([96, 24, 2]);
    expect(getComputedStyle(top.fill as Element).borderTopLeftRadius).toBe("2px");
    const cell = table.querySelector("td") as Element;
    expect(getComputedStyle(cell).fontVariantNumeric).toBe("tabular-nums");
    expect(getComputedStyle(cell).whiteSpace).toBe("nowrap");
  });

  it("fills in slot 1, or the slot data-series names on the table, the row or the cell", () => {
    const fill = (table: HTMLTableElement) =>
      parts(table).map((p) => getComputedStyle(p.fill as Element).color);
    expect(fill(ranked(row(4)))).toEqual([slot(1)]);
    expect(fill(ranked(row(4), 'data-series="4"'))).toEqual([slot(4)]);
    expect(fill(ranked(row(4, 'data-series="2"') + row(2, "", 'data-series="3"')))).toEqual([
      slot(2),
      slot(3),
    ]);
  });

  it("puts the bar before the number and fills it from the right in a right-to-left page", () => {
    const [p] = parts(ranked(row(10) + row(40), "", "rtl")) as [Part];
    expect(p.number.left - p.bar.right).toBeCloseTo(8, 0);
    expect(box(p.fill).right).toBe(p.bar.right);
    expect(box(p.fill).width).toBe(24);
  });
});

describe("css/system.css", () => {
  it("styles nothing and sets no colour scheme until an element opts in with cp", () => {
    root.setAttribute("data-theme", "dark");
    const button = host("plain");
    expect(getComputedStyle(root).colorScheme).toBe("normal");
    expect(getComputedStyle(button).fontFamily).not.toContain("Atkinson");
  });

  it("lets a .cp subtree take the page's colour scheme, or its own data-theme", () => {
    root.classList.remove("cp");
    root.removeAttribute("data-theme");
    for (const scheme of ["light", "dark"] as const) {
      root.style.colorScheme = scheme;
      const sub = host("cp");
      expect(getComputedStyle(sub).colorScheme).toBe(scheme);
      const lum = luminance(rgb(getComputedStyle(sub).backgroundColor));
      expect(scheme === "light" ? lum > 0.85 : lum < 0.02).toBe(true);
      sub.setAttribute("data-theme", scheme === "light" ? "dark" : "light");
      expect(getComputedStyle(sub).colorScheme).toBe(scheme === "light" ? "dark" : "light");
    }
    root.style.colorScheme = "";
    root.classList.add("cp");
  });

  it("follows data-theme once html carries cp", () => {
    theme("dark");
    expect(getComputedStyle(root).colorScheme).toBe("dark");
    expect(luminance(rgb(getComputedStyle(root).backgroundColor))).toBeLessThan(0.02);
    theme("light");
    expect(getComputedStyle(root).colorScheme).toBe("light");
    expect(luminance(rgb(getComputedStyle(root).backgroundColor))).toBeGreaterThan(0.85);
  });

  for (const t of ["light", "dark"] as const) {
    it(`gives body text 7:1 on the page in ${t}`, () => {
      theme(t);
      const s = getComputedStyle(root);
      expect(contrast(s.color, s.backgroundColor)).toBeGreaterThanOrEqual(7);
    });

    it(`inks a primary button in black or white at 4.5:1 or more in ${t}, for a yellow accent too`, () => {
      theme(t);
      for (const [h, c] of [
        ["255", "0.13"],
        ["95", "0.12"],
      ] as const) {
        root.style.setProperty("--cp-accent-h", h);
        root.style.setProperty("--cp-accent-c", c);
        const b = getComputedStyle(host("cp-button", { "data-variant": "primary" }));
        expect(["rgb(0, 0, 0)", "rgb(255, 255, 255)"]).toContain(b.color);
        expect(contrast(b.color, b.backgroundColor)).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`raises a solid's contrast with its ink on hover in ${t}`, () => {
      theme(t);
      const rest = getComputedStyle(host("probe-rest")).getPropertyValue("--cp-accent-9");
      const hover = getComputedStyle(host("probe-hover")).getPropertyValue("--cp-accent-10");
      const ink = getComputedStyle(host("cp-button", { "data-variant": "primary" })).color;
      const solid = (v: string) => {
        const el = host("probe");
        el.style.backgroundColor = v;
        return getComputedStyle(el).backgroundColor;
      };
      expect(contrast(ink, solid(hover))).toBeGreaterThan(contrast(ink, solid(rest)));
    });
  }

  it("resolves tokens against the colour scheme of the element that uses them", () => {
    theme("light");
    const region = host("cp-panel");
    region.style.colorScheme = "dark";
    const inner = document.createElement("div");
    inner.style.backgroundColor = "var(--cp-surface-raised)";
    region.append(inner);
    expect(luminance(rgb(getComputedStyle(inner).backgroundColor))).toBeLessThan(0.02);
  });

  it("colours a chip by its tone", () => {
    theme("light");
    const accent = getComputedStyle(host("cp-chip")).backgroundColor;
    const danger = getComputedStyle(host("cp-chip", { "data-tone": "danger" })).backgroundColor;
    const [ar, , ab] = rgb(accent);
    const [dr, , db] = rgb(danger);
    expect(ab).toBeGreaterThan(ar);
    expect(dr).toBeGreaterThan(db);
  });

  it("leaves elements and widgets as the browser draws them until cp is set", () => {
    const el = build(
      '<a href="#x">link</a><h1>title</h1><pre>pre</pre><span class="cp-icon"></span>',
    );
    const read = () =>
      ["a", "h1", "pre", ".cp-icon"].map((sel) => {
        const cs = getComputedStyle(el.querySelector(sel) as Element);
        return [
          cs.color,
          cs.fontFamily,
          cs.fontSize,
          cs.marginBlockStart,
          cs.backgroundColor,
          cs.maskImage,
          cs.inlineSize,
        ].join("|");
      });
    const styled = read();
    sheet.disabled = true;
    expect(styled).toEqual(read());
  });

  it("twirls a checked checkbox into an accent circle, holds a dash for some, and keeps its size in a table", () => {
    theme("light");
    const el = build(
      '<i style="background: var(--cp-accent)"></i>' +
        '<input class="cp-checkbox" type="checkbox" checked><input class="cp-checkbox" type="checkbox" id="some">' +
        '<table class="cp-table"><tbody><tr><td data-col="select"><label><input class="cp-checkbox" type="checkbox"></label></td></tr></tbody></table>',
    );
    for (const i of el.querySelectorAll("input")) {
      i.style.transition = "none";
    }
    (el.querySelector("#some") as HTMLInputElement).indeterminate = true;
    const accent = getComputedStyle(el.querySelector("i") as Element).backgroundColor;
    const [on, some, row] = [...el.querySelectorAll("input")] as HTMLInputElement[];
    const cs = getComputedStyle(on as Element);
    expect([cs.backgroundColor, cs.borderRadius, cs.rotate]).toEqual([accent, "50%", "90deg"]);
    expect(getComputedStyle(some as Element).backgroundColor).toBe(accent);
    expect(decodeURIComponent(getComputedStyle(some as Element, "::before").maskImage)).toContain(
      "M7.5 12h9",
    );
    expect((row as Element).getBoundingClientRect().width).toBe(22);
  });

  it("keeps its forced-colour rules for a range's track and thumb in every engine", () => {
    // A selector list naming another engine's pseudo-element drops the whole
    // rule, so each engine must keep at least its own thumb rule.
    const forced = [...sheet.sheet!.cssRules].filter(
      (r): r is CSSMediaRule =>
        r instanceof CSSMediaRule && r.conditionText.includes("forced-colors"),
    );
    const selectors = forced.flatMap((m) =>
      [...m.cssRules].map((r) => (r instanceof CSSStyleRule ? r.selectorText : "")),
    );
    expect(selectors.some((t) => /\.cp-range::-(webkit-slider|moz-range)-thumb$/.test(t))).toBe(
      true,
    );
  });

  it("puts a range's tip over its thumb, in a right-to-left page too", () => {
    theme("light");
    for (const dir of ["ltr", "rtl"]) {
      const el = build(
        `<div class="cp-range-row" dir="${dir}" style="inline-size: 300px; margin-block-start: 3rem"><input class="cp-range" type="range" min="0" max="50" value="0" aria-label="Seeders"><output></output></div>`,
      );
      const range = el.querySelector("input") as HTMLInputElement;
      const life = new AbortController();
      enhanceRange(range, { signal: life.signal });
      const tip = el.querySelector(".cp-range-tip") as HTMLElement;
      tip.style.transition = "none";
      const box = range.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      const start = dir === "rtl" ? box.right - 9 : box.left + 9;
      expect(Math.abs(t.left + t.width / 2 - start), dir).toBeLessThan(3);
      life.abort();
      el.remove();
    }
  });

  const tipLook = (el: Element): string[] => {
    const cs = getComputedStyle(el);
    return [
      cs.padding,
      cs.borderRadius,
      cs.backgroundColor,
      cs.color,
      cs.fontSize,
      cs.borderStyle,
      cs.transitionDuration.split(", ")[0] ?? "",
    ];
  };

  const rangeTip = (): { tip: HTMLElement; life: AbortController } => {
    const el = build(
      '<div class="cp-range-row" style="inline-size: 300px"><input class="cp-range" type="range" aria-label="Seeders"></div>',
    );
    const life = new AbortController();
    enhanceRange(el.querySelector("input") as HTMLInputElement, { signal: life.signal });
    return { tip: el.querySelector(".cp-range-tip") as HTMLElement, life };
  };

  it("draws a range's tip in a tooltip's look, in both themes", () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const { tip, life } = rangeTip();
      expect(tipLook(tip), t).toEqual(tipLook(host("cp-tooltip", { popover: "manual" })));
      life.abort();
    }
  });

  it("outlines a range's tip as a tooltip in forced colours", async () => {
    theme("light");
    await forceColours();
    const { tip, life } = rangeTip();
    const tooltip = getComputedStyle(host("cp-tooltip", { popover: "manual" }));
    expect(tooltip.borderStyle).toBe("solid");
    expect(getComputedStyle(tip).borderStyle).toBe(tooltip.borderStyle);
    expect(getComputedStyle(tip).borderWidth).toBe(tooltip.borderWidth);
    life.abort();
  });

  it("gives a range in a setting row room to drag, and wraps it under the words when narrow", () => {
    theme("light");
    const markup =
      '<div class="cp-setting"><div><label class="cp-label" for="s">Minimum seeders</label></div><div class="cp-range-row"><input class="cp-range" id="s" type="range" min="0" max="50" value="5"><output for="s">5</output></div></div>';
    const wide = build(`<div style="inline-size: 640px">${markup}</div>`);
    const words = wide.querySelector(".cp-setting > div") as HTMLElement;
    const row = (wide.querySelector(".cp-range-row") as HTMLElement).getBoundingClientRect();
    expect(row.width).toBe(224);
    expect(row.left).toBeGreaterThan(words.getBoundingClientRect().right);
    const narrow = build(`<div style="inline-size: 320px">${markup}</div>`);
    const under = (narrow.querySelector(".cp-range-row") as HTMLElement).getBoundingClientRect();
    expect(under.width).toBe(224);
    expect(under.top).toBeGreaterThanOrEqual(
      (narrow.querySelector(".cp-setting > div") as HTMLElement).getBoundingClientRect().bottom,
    );
  });

  it("fills a chosen radio with the accent", () => {
    theme("light");
    const el = build(
      '<i style="background: var(--cp-accent)"></i><input class="cp-radio" type="radio" name="r" checked>',
    );
    const r = el.querySelector("input") as HTMLInputElement;
    r.style.transition = "none";
    expect(getComputedStyle(r).backgroundColor).toBe(
      getComputedStyle(el.querySelector("i") as Element).backgroundColor,
    );
  });

  it("draws a select's chevron from the stylesheet and keeps its text clear of it", () => {
    theme("light");
    const el = build(
      '<div class="cp-select"><select class="cp-input"><option>Every hour</option></select></div>',
    );
    const wrap = el.querySelector(".cp-select") as Element;
    expect(decodeURIComponent(getComputedStyle(wrap, "::after").maskImage)).toContain(
      "m6 9 6 6 6-6",
    );
    expect(getComputedStyle(wrap.querySelector("select") as Element).paddingInlineEnd).toBe("40px");
  });

  it("shows a stored secret's state or its field, never both, and an unreadable one in the danger tone", () => {
    theme("light");
    const el = build(
      '<div class="cp-secret" data-cp-state="set"><div data-part="saved">Saved</div><div data-part="edit">Field</div></div>',
    );
    const secret = el.firstElementChild as HTMLElement;
    const saved = secret.firstElementChild as HTMLElement;
    const shown = () => [...secret.children].map((c) => getComputedStyle(c).display !== "none");
    const ink = getComputedStyle(saved).color;
    for (const state of ["set", "not_set", "unreadable", "clear"]) {
      secret.dataset["cpState"] = state;
      expect([state, ...shown()]).toEqual([state, true, false]);
    }
    expect(getComputedStyle(saved).color).toBe(ink);
    secret.dataset["cpState"] = "unreadable";
    expect(getComputedStyle(saved).color).toBe(
      getComputedStyle(host("", { style: "color: var(--cp-danger-11)" })).color,
    );
    secret.dataset["cpState"] = "edit";
    expect(shown()).toEqual([false, true]);
  });

  it("writes a value set elsewhere in the ink as selectable words, a long one wrapping inside its row", () => {
    theme("light");
    const el = build(
      '<div style="inline-size: 20rem"><div class="cp-setting"><div><span class="cp-label">Data folder</span><span class="cp-help">Changes only at startup.</span></div>' +
        '<div class="cp-set-elsewhere"><code class="cp-mono">averyveryverylongvaluewithnoplacetobreakatallinsidethisrow</code><span class="cp-chip" data-tone="neutral">from config.yaml</span></div></div>' +
        '<div class="cp-set-elsewhere"><strong>Sign-in by password</strong><span>Off</span><span class="cp-chip" data-tone="neutral">set by your administrator</span></div>' +
        '<span style="color: var(--cp-ink)"></span></div>',
    );
    const [line, named] = [...el.querySelectorAll(".cp-set-elsewhere")] as [
      HTMLElement,
      HTMLElement,
    ];
    const value = line.querySelector("code") as HTMLElement;
    const ink = getComputedStyle(el.querySelector("[style^='color']") as Element).color;
    expect(getComputedStyle(value).color).toBe(ink);
    expect(getComputedStyle(value).userSelect).not.toBe("none");
    expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(
      (el.firstElementChild as Element).getBoundingClientRect().right + 0.5,
    );
    const name = getComputedStyle(named.querySelector("strong") as Element);
    expect([name.color, name.fontWeight]).toEqual([ink, "500"]);
  });

  it("sets a button after a choices legend at the end of its line, the boxes under both, the legend still naming the group", () => {
    theme("light");
    const el = build(
      '<fieldset class="cp-choices" style="inline-size: 24rem"><legend class="cp-label" id="ig-l">Embedded subtitles to ignore</legend>' +
        '<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-describedby="ig-l">Reset to default</button>' +
        '<label class="cp-list-row"><input class="cp-checkbox" type="checkbox" checked><span>PGS</span></label>' +
        '<label class="cp-list-row"><input class="cp-checkbox" type="checkbox"><span>ASS</span></label></fieldset>',
    );
    const set = el.querySelector("fieldset") as HTMLFieldSetElement;
    const box = (sel: string) => (set.querySelector(sel) as Element).getBoundingClientRect();
    const [legend, button, first] = [box("legend"), box("button"), box(".cp-list-row")];
    const second = box(".cp-list-row + .cp-list-row");
    const edge = set.getBoundingClientRect();
    expect(legend.left).toBeCloseTo(edge.left, 0);
    expect(button.right).toBeCloseTo(edge.right, 0);
    expect(legend.top + legend.height / 2).toBeCloseTo(button.top + button.height / 2, 0);
    expect([first.top - button.bottom, second.top - first.bottom]).toEqual([8, 0]);
    expect(first.width).toBeCloseTo(edge.width + 16, 0);
    expect(page.getByRole("group", { name: "Embedded subtitles to ignore" }).element()).toBe(set);
  });

  it("draws a form's choices as list rows: a small control tall, the box flush with the legend, tiled, a press anywhere checking, no wash when checked", async () => {
    theme("light");
    const el = build(
      '<fieldset class="cp-choices" style="inline-size: 24rem"><legend class="cp-label">Notify me when</legend>' +
        '<label class="cp-list-row"><input class="cp-checkbox" type="checkbox" checked><span>A check finds a better release</span></label>' +
        '<label class="cp-list-row"><input class="cp-checkbox" type="checkbox"><span>A source stops answering</span></label></fieldset>' +
        '<ul class="cp-list" data-surface="plain" data-divider="none" data-density="control" aria-label="Verdict"><li><label class="cp-list-row"><input class="cp-checkbox" type="checkbox" checked><span>Missing</span></label></li></ul>',
    );
    const set = el.querySelector("fieldset") as HTMLFieldSetElement;
    const [on, off] = [...set.querySelectorAll<HTMLElement>(".cp-list-row")] as [
      HTMLElement,
      HTMLElement,
    ];
    const rect = (e: Element) => e.getBoundingClientRect();
    const box = (r: Element) => rect(r.querySelector("input") as Element);
    const small = (el.appendChild(document.createElement("div")) as HTMLElement).style;
    small.blockSize = "var(--cp-control-h-sm)";
    const tall = (el.lastElementChild as Element).getBoundingClientRect().height;
    expect(rect(on).height).toBeGreaterThanOrEqual(tall);
    expect(getComputedStyle(on).paddingBlockStart).toBe("4px");
    expect(rect(off).top - rect(on).bottom).toBe(0);
    expect(box(on).left).toBeCloseTo(rect(set).left, 0);
    expect(rect(on).width).toBeCloseTo(rect(set).width + 16, 0);
    expect(getComputedStyle(on).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const rail = el.querySelector("ul .cp-list-row") as Element;
    const wash = host("", { style: "background-color: var(--cp-selected)" });
    expect(getComputedStyle(rail).backgroundColor).toBe(getComputedStyle(wash).backgroundColor);
    await userEvent.click(off, { position: { x: rect(off).width - 2, y: 2 } });
    expect((off.querySelector("input") as HTMLInputElement).checked).toBe(true);
  });

  it("wraps a choice's note under its words, never cut, and gives a disabled choice the disabled ink", () => {
    theme("light");
    const el = build(
      '<fieldset class="cp-choices" style="inline-size: 12rem"><legend class="cp-label">Image</legend>' +
        '<label class="cp-list-row"><input class="cp-radio" type="radio" name="img" checked><span class="cp-cell-stack"><span>Debian slim</span><small>The base userland, coreutils and apt, with nothing else added</small></span></label>' +
        '<label class="cp-list-row"><input class="cp-radio" type="radio" name="img" disabled><span class="cp-cell-stack"><span>Alpine</span><small>Not built for this host</small></span></label></fieldset>',
    );
    const [first, off] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
      HTMLElement,
      HTMLElement,
    ];
    const note = first.querySelector("small") as HTMLElement;
    const line = Number.parseFloat(getComputedStyle(note).lineHeight);
    expect(note.getBoundingClientRect().height).toBeGreaterThan(line * 1.5);
    expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth);
    const ink = (token: string) =>
      getComputedStyle(host("", { style: `color: var(${token})` })).color;
    expect(getComputedStyle(note).color).toBe(ink("--cp-ink-muted"));
    expect(first.getBoundingClientRect().right).toBeLessThanOrEqual(
      (el.querySelector("fieldset") as Element).getBoundingClientRect().right + 8.5,
    );
    const disabled = ink("--cp-ink-disabled");
    expect([
      getComputedStyle(off).color,
      getComputedStyle(off.querySelector("small") as Element).color,
      getComputedStyle(off).cursor,
    ]).toEqual([disabled, disabled, "not-allowed"]);
  });

  it("gives a lone checkbox row outside any set or list a form's row, flush with the fields", () => {
    theme("light");
    const el = build(
      '<div class="cp-stack" style="inline-size: 24rem"><label class="cp-list-row"><input class="cp-checkbox" type="checkbox"><span>Can sign in</span></label></div>',
    );
    const row = el.querySelector(".cp-list-row") as Element;
    const small = host("", { style: "block-size: var(--cp-control-h-sm)" });
    const style = getComputedStyle(row);
    expect([style.paddingInlineStart, style.marginInlineStart, style.minBlockSize]).toEqual([
      "8px",
      "-8px",
      getComputedStyle(small).blockSize,
    ]);
  });

  it("splits a longer set into named groups, each legend a list's group heading, 16px under the group before", () => {
    theme("light");
    const group = (name: string, boxes: string[]) =>
      `<fieldset class="cp-choices"><legend>${name}</legend>` +
      boxes
        .map(
          (b) =>
            `<label class="cp-list-row"><input class="cp-checkbox" type="checkbox"><span>${b}</span></label>`,
        )
        .join("") +
      "</fieldset>";
    const el = build(
      '<span class="cp-list-heading" id="gr-heading"></span>' +
        '<fieldset class="cp-choices" style="inline-size: 24rem"><legend class="cp-label" id="gr-l">Embedded subtitles to ignore</legend>' +
        '<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-describedby="gr-l">Reset to default</button>' +
        group("Text", ["SRT", "ASS"]) +
        group("Picture", ["PGS", "VobSub"]) +
        "</fieldset>",
    );
    const set = el.querySelector("fieldset") as HTMLFieldSetElement;
    const [text, picture] = [...set.querySelectorAll(":scope > fieldset")] as [Element, Element];
    const rect = (e: Element) => e.getBoundingClientRect();
    // Where a legend's words start: its box top past its own padding.
    const words = (g: Element) => {
      const legend = g.querySelector("legend") as Element;
      return {
        top: rect(legend).top + Number.parseFloat(getComputedStyle(legend).paddingTop),
        bottom: rect(legend).bottom,
      };
    };
    const [t1, t2] = [...text.querySelectorAll(".cp-list-row")].map(rect) as [DOMRect, DOMRect];
    const [p1] = [...picture.querySelectorAll(".cp-list-row")].map(rect) as [DOMRect];
    expect(words(text).top - rect(set.querySelector("button") as Element).bottom).toBe(8);
    expect([t1.top - words(text).bottom, p1.top - words(picture).bottom]).toEqual([8, 8]);
    expect(t2.top - t1.bottom).toBe(0);
    expect(words(picture).top - t2.bottom).toBe(16);
    const [outer, inner] = [set, text].map((g) =>
      getComputedStyle(g.querySelector("legend") as Element),
    );
    const heading = getComputedStyle(el.querySelector("#gr-heading") as Element);
    expect([inner?.fontSize, inner?.fontWeight, inner?.color]).toEqual([
      heading.fontSize,
      heading.fontWeight,
      heading.color,
    ]);
    expect(outer?.fontSize).not.toBe(heading.fontSize);
    expect(page.getByRole("group", { name: "Picture" }).element()).toBe(picture);
    expect(page.getByRole("group", { name: "Embedded subtitles to ignore" }).element()).toBe(set);
  });

  it("draws the danger glyph for an error written without one, and not twice for one with it", () => {
    theme("light");
    const el = build(
      '<span class="cp-field-error">Bare</span><span class="cp-field-error"><span class="cp-icon"></span>With</span>',
    );
    const [bare, withIcon] = [...el.querySelectorAll(".cp-field-error")];
    expect(decodeURIComponent(getComputedStyle(bare as Element, "::before").maskImage)).toContain(
      "m15 9-6 6",
    );
    expect(getComputedStyle(withIcon as Element, "::before").content).toBe("none");
  });

  it("turns a done Copy green with white words, and keeps the box one control tall", () => {
    theme("light");
    const el = build(
      '<input class="cp-input" id="line"><div class="cp-code"><code>key</code><button class="cp-button cp-copy" type="button" data-async-status="success">Copy</button></div>',
    );
    const copy = el.querySelector(".cp-copy") as HTMLElement;
    copy.style.transition = "none";
    const cs = getComputedStyle(copy);
    expect(rgb(cs.color)).toEqual([255, 255, 255]);
    expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect((el.querySelector(".cp-code") as Element).getBoundingClientRect().height).toBe(
      (el.querySelector("#line") as Element).getBoundingClientRect().height,
    );
  });

  it("draws one field box for a fixed part, chips and a stepper, in every state of its field", () => {
    theme("light");
    const el = build(
      '<div class="cp-affix"><span>https://</span><input class="cp-input" aria-label="Host"></div>' +
        '<div class="cp-tokens"><input aria-label="Tags"></div>' +
        '<div class="cp-stepper"><button class="cp-button" type="button">-</button><input type="number" value="3" aria-label="Checks"><button class="cp-button" type="button">+</button></div>',
    );
    const ink = host("");
    const token = (name: string) => {
      ink.style.color = `var(${name})`;
      return getComputedStyle(ink).color;
    };
    for (const box of el.querySelectorAll<HTMLElement>(".cp-affix, .cp-tokens, .cp-stepper")) {
      const field = box.querySelector("input") as HTMLInputElement;
      const edge = (name: string) => {
        expect(getComputedStyle(box, "::after").borderTopColor, `${box.className} ${name}`).toBe(
          token(name),
        );
      };
      edge("--cp-border-strong");
      field.setAttribute("aria-invalid", "true");
      edge("--cp-danger-8");
      field.focus({ focusVisible: true });
      expect(getComputedStyle(box).outlineColor, box.className).toBe(token("--cp-danger-9"));
      field.removeAttribute("aria-invalid");
      edge("--cp-focus-ring");
      field.blur();
      field.dataset["tone"] = "warning";
      edge("--cp-warning-8");
      delete field.dataset["tone"];
      field.disabled = true;
      edge("--cp-line");
      expect(getComputedStyle(box).backgroundColor, box.className).toBe(token("--cp-fill"));
      expect(getComputedStyle(field).color, box.className).toBe(token("--cp-ink-disabled"));
      const chip = box.querySelector(".cp-token");
      if (chip !== null) {
        // What the field holds stays readable while nobody can change it.
        expect(getComputedStyle(chip).color).toBe(token("--cp-ink-muted"));
      }
    }
  });

  it("sizes a search's clear as a field's end button, Show on a password", () => {
    theme("light");
    const el = build(
      '<div class="cp-search"><input class="cp-input" type="search" placeholder="Search" value="x" aria-label="Search"><button class="cp-button" aria-label="Clear"></button></div>' +
        '<div class="cp-input-wrap"><input class="cp-input" type="password" aria-label="Key"><button class="cp-button" aria-label="Show"></button></div>',
    );
    const [clear, show] = [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
    expect(clear?.width).toBe(show?.width);
    expect(clear?.height).toBe(show?.height);
    expect(clear?.right).toBe(
      (el.querySelector(".cp-search") as Element).getBoundingClientRect().right - 3,
    );
  });

  it("shows a search field's clear button only while it holds text, and draws its glass", () => {
    theme("light");
    const el = build(
      '<div class="cp-search"><input class="cp-input" type="search" placeholder="Search" id="q"><button class="cp-button" aria-label="Clear"></button></div>',
    );
    const search = el.querySelector(".cp-search") as Element;
    const clear = el.querySelector("button") as HTMLElement;
    clear.style.transition = "none";
    expect(getComputedStyle(clear).opacity).toBe("0");
    expect(getComputedStyle(clear).visibility).toBe("hidden");
    (el.querySelector("#q") as HTMLInputElement).value = "Frieren";
    expect(getComputedStyle(clear).opacity).toBe("1");
    expect(decodeURIComponent(getComputedStyle(search, "::before").maskImage)).toContain(
      "m21 21-4.34-4.34",
    );
  });

  it("grows a text area from 2.2 controls tall to ten lines, then scrolls", () => {
    theme("light");
    const el = build('<textarea class="cp-input" rows="1"></textarea>');
    const a = el.querySelector("textarea") as HTMLTextAreaElement;
    const lh = Number.parseFloat(getComputedStyle(a).lineHeight);
    const root = getComputedStyle(document.documentElement);
    const control =
      Number.parseFloat(root.getPropertyValue("--cp-control-h")) * Number.parseFloat(root.fontSize);
    const h = () => a.getBoundingClientRect().height;
    expect(h()).toBeCloseTo(control * 2.2, 0);
    a.value = "line\n".repeat(30);
    a.style.blockSize = "auto";
    expect(h()).toBeLessThanOrEqual(lh * 10 + 32);
  });

  it("draws the header status's glyph by its state, a dot when all is good, and drops the detail on a phone", async () => {
    theme("light");
    const el = build(
      '<header class="cp-header">' +
        ["problem", "offline", "warning", "working", "ok"]
          .map(
            (st) =>
              `<button class="cp-header-status" type="button" data-state="${st}"><span>${st}</span><span data-part="detail">Full check 3/8</span></button>`,
          )
          .join("") +
        "</header>",
    );
    const glyph = (st: string) =>
      decodeURIComponent(
        getComputedStyle(el.querySelector(`[data-state="${st}"]`) as Element, "::before").maskImage,
      );
    expect(glyph("problem")).toContain("m15 9-6 6");
    expect(glyph("warning")).toContain("m21.73 18");
    expect(glyph("ok")).toBe("none");
    const detail = el.querySelector('[data-part="detail"]') as Element;
    expect(getComputedStyle(detail).display).not.toBe("none");
    await page.viewport(390, 800);
    expect(getComputedStyle(detail).display).toBe("none");
  });

  for (const t of ["light", "dark"] as const) {
    it(`sets the header status's words at 4.5:1 on its fill at every hue in ${t}`, () => {
      theme(t);
      const el = build(
        '<header class="cp-header">' +
          ["ok", "working", ""]
            .map(
              (st) =>
                `<button class="cp-header-status" type="button" data-state="${st}"><span>All good</span></button>`,
            )
            .join("") +
          "</header>",
      );
      const buttons = [...el.querySelectorAll<HTMLElement>(".cp-header-status")];
      for (const b of buttons) {
        b.style.animation = "none";
      }
      for (let hue = 0; hue < 360; hue += 15) {
        root.style.setProperty("--cp-accent-h", String(hue));
        for (const b of buttons) {
          const cs = getComputedStyle(b);
          expect(
            contrast(cs.color, cs.backgroundColor),
            `hue ${String(hue)} state "${b.dataset["state"] ?? ""}"`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  for (const t of ["light", "dark"] as const) {
    it(`rings focus at 3:1 on every surface at every hue and chroma in ${t}`, () => {
      theme(t);
      const el = build("<span></span>");
      const paint = (v: string): string => {
        el.style.color = v;
        return getComputedStyle(el).color;
      };
      for (const chroma of ["0.05", "0.137", "0.25"]) {
        root.style.setProperty("--cp-accent-c", chroma);
        for (let hue = 0; hue < 360; hue += 15) {
          root.style.setProperty("--cp-accent-h", String(hue));
          for (const surface of ["page", "raised", "sunken", "overlay"]) {
            expect(
              contrast(paint("var(--cp-focus-ring)"), paint(`var(--cp-surface-${surface})`)),
              `${surface} hue ${String(hue)} chroma ${chroma}`,
            ).toBeGreaterThanOrEqual(3);
          }
        }
      }
    });

    it(`rings focus on the header at 3:1 on its fill at every hue in ${t}, and an overlay's as the page's`, () => {
      theme(t);
      const el = build(
        '<button class="cp-button" type="button" id="page-btn">Page</button>' +
          '<header class="cp-header"><a class="cp-wordmark" href="#a">Releases</a>' +
          '<div class="cp-popover" data-variant="panel" popover id="hdr-panel"><button class="cp-button" type="button" id="hdr-in">Sign out</button></div></header>',
      );
      const header = el.querySelector(".cp-header") as HTMLElement;
      const link = el.querySelector(".cp-wordmark") as HTMLElement;
      const item = el.querySelector("#hdr-in") as HTMLElement;
      const pageButton = el.querySelector("#page-btn") as HTMLElement;
      (el.querySelector("#hdr-panel") as HTMLElement).showPopover();
      for (let hue = 0; hue < 360; hue += 15) {
        root.style.setProperty("--cp-accent-h", String(hue));
        link.focus({ focusVisible: true } as FocusOptions);
        expect(
          contrast(getComputedStyle(link).outlineColor, getComputedStyle(header).backgroundColor),
          `hue ${String(hue)}`,
        ).toBeGreaterThanOrEqual(3);
        pageButton.focus({ focusVisible: true } as FocusOptions);
        const pageRing = getComputedStyle(pageButton).outlineColor;
        item.focus({ focusVisible: true } as FocusOptions);
        expect(getComputedStyle(item).outlineColor, `hue ${String(hue)}`).toBe(pageRing);
      }
    });
  }

  it("draws a destination's badge in the bar's ink, and on its icon's corner in the accent on a phone", async () => {
    theme("light");
    const el = build(
      '<div class="cp-app"><header class="cp-header"><nav class="cp-nav"><a class="cp-nav-item" href="#a"><span class="cp-icon"></span><span class="cp-nav-label">Releases</span><span class="cp-badge">12</span></a></nav><span class="cp-badge" data-variant="quiet">3</span></header></div>',
    );
    const header = getComputedStyle(el.querySelector(".cp-header") as Element);
    const [badge, quiet] = [...el.querySelectorAll(".cp-badge")] as [HTMLElement, HTMLElement];
    expect(getComputedStyle(badge).backgroundColor).toBe(header.color);
    expect(getComputedStyle(badge).color).toBe(header.backgroundColor);
    expect(getComputedStyle(badge).fontSize).toBe("13px");
    expect(getComputedStyle(quiet).backgroundColor).not.toBe(header.color);
    await page.viewport(390, 800);
    const accent = host("");
    accent.style.color = "var(--cp-accent)";
    expect(getComputedStyle(badge).backgroundColor).toBe(getComputedStyle(accent).color);
    expect(getComputedStyle(badge).position).toBe("absolute");
    const item = (el.querySelector(".cp-nav-item") as Element).getBoundingClientRect();
    const box = badge.getBoundingClientRect();
    expect(box.left).toBeGreaterThan(item.left + item.width / 2);
    expect(box.top).toBeLessThan(item.top + 8);
  });

  for (const t of ["light", "dark"] as const) {
    it(`keeps a popover inside the header in its own colours, under the mouse too, in ${t}`, async () => {
      theme(t);
      const el = build(
        '<header class="cp-header"><div class="cp-popover" popover="manual"><button class="cp-button" data-variant="quiet" data-size="sm" type="button">More</button><span class="cp-badge">3</span><span class="cp-chip" data-tone="neutral">Anime</span></div></header>',
      );
      const pop = el.querySelector<HTMLElement>(".cp-popover") as HTMLElement;
      pop.showPopover();
      const header = getComputedStyle(el.querySelector(".cp-header") as Element);
      const surface = getComputedStyle(pop).backgroundColor;
      const probe = host("");
      probe.style.backgroundColor = "var(--cp-shell-hover)";
      const shellHover = getComputedStyle(probe).backgroundColor;
      const [button, badge, chip] = [...pop.children] as [HTMLElement, HTMLElement, HTMLElement];
      expect(getComputedStyle(badge).backgroundColor).not.toBe(header.color);
      expect(getComputedStyle(chip).backgroundColor).not.toBe(header.backgroundColor);
      expect(getComputedStyle(button).color).not.toBe(header.color);
      await userEvent.hover(button);
      expect(getComputedStyle(button).backgroundColor).not.toBe(shellHover);
      expect(contrast(getComputedStyle(button).color, surface)).toBeGreaterThanOrEqual(4.5);
      for (const part of [badge, chip]) {
        const p = getComputedStyle(part);
        expect(contrast(p.color, p.backgroundColor), part.className).toBeGreaterThanOrEqual(4.5);
      }
      pop.hidePopover();
    });
  }

  it("rings the account button's round avatar in the bar's ink, wider while its menu is open", () => {
    theme("light");
    const el = build(
      '<header class="cp-header"><a class="cp-wordmark" href="/"><span class="cp-mark">R</span>Release tracker</a><button class="cp-button cp-account" data-variant="quiet" type="button" aria-label="CP, account" aria-expanded="false"><span class="cp-avatar" data-size="sm">CP</span></button><button class="cp-button" data-variant="quiet" type="button" aria-label="Settings"><span class="cp-icon"></span></button></header>',
    );
    const button = el.querySelector("button") as HTMLElement;
    const avatar = el.querySelector(".cp-avatar") as HTMLElement;
    avatar.style.transition = "none";
    expect(getComputedStyle(button).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // Inside the round button the avatar's corner nests only as a circle:
    // the button's radius less the inset is the avatar's half width.
    expect(getComputedStyle(button).borderTopLeftRadius).toBe("50%");
    for (const corner of ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const) {
      expect(getComputedStyle(avatar)[`border${corner}Radius`], corner).toBe("50%");
    }
    expect(getComputedStyle(avatar).boxShadow).toMatch(/ 0px 0px 0px 2px$/);
    button.setAttribute("aria-expanded", "true");
    expect(getComputedStyle(avatar).boxShadow).toMatch(/ 0px 0px 0px 3px$/);
  });

  it("colours an avatar by its harmony colour, the first by default", () => {
    theme("light");
    const el = build(
      '<span class="cp-avatar">AB</span>' +
        [2, 3, 4]
          .map((n) => `<span class="cp-avatar" data-harmony="${String(n)}">CD</span>`)
          .join(""),
    );
    const avatars = [...el.querySelectorAll(".cp-avatar")];
    expect(avatars).toHaveLength(4);
    const harmony = (n: number) => {
      const probe = host("");
      probe.style.color = `var(--cp-harmony-${String(n)})`;
      return getComputedStyle(probe).color;
    };
    avatars.forEach((avatar, i) => {
      const cs = getComputedStyle(avatar);
      expect(cs.backgroundColor, String(i + 1)).toBe(harmony(i + 1));
      expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    });
  });

  it("lays the status panel's sections edge to edge over the panel's own padding", () => {
    theme("light");
    const el = build(
      '<div class="cp-popover cp-status-panel" data-variant="panel" popover><h2>All good</h2><section><strong>Sources</strong><span>Sonarr answered.</span></section></div>',
    );
    const panel = el.querySelector(".cp-popover") as HTMLElement;
    panel.style.transition = "none";
    panel.showPopover();
    const box = panel.getBoundingClientRect();
    const section = (panel.querySelector("section") as Element).getBoundingClientRect();
    expect(box.width).toBe(320);
    expect(Math.round(section.left - box.left)).toBe(1);
    expect(getComputedStyle(panel.querySelector("section") as Element).paddingInlineStart).toBe(
      "16px",
    );
    panel.hidePopover();
  });

  it("caps the header status's panel and any other panel at one scroll height", async () => {
    theme("light");
    await page.viewport(1280, 400);
    try {
      const el = build(
        '<div class="cp-popover cp-status-panel" data-variant="panel" popover><h2>All good</h2></div>' +
          '<div class="cp-popover" data-variant="panel" popover><h2>Read by 2 of 4</h2></div>',
      );
      const caps = [...el.querySelectorAll<HTMLElement>(".cp-popover")].map((panel) => {
        panel.style.transition = "none";
        panel.showPopover();
        const cs = getComputedStyle(panel);
        const cap = [cs.maxHeight, cs.overflowY, cs.overscrollBehaviorY];
        panel.hidePopover();
        return cap;
      });
      expect(caps[0]).toEqual(["320px", "auto", "contain"]);
      expect(caps[1]).toEqual(caps[0]);
    } finally {
      await page.viewport(1280, 720);
    }
  });

  it("runs a listbox's covered options edge to edge, a title over its facts, the covers touching", () => {
    theme("light");
    const option = (title: string) =>
      `<li class="cp-list-row" role="option"><span class="cp-cover" data-harmony="2"><span class="cp-icon"></span></span><strong>${title}</strong><small>2023 · TV</small></li>`;
    const el = build(
      `<div class="cp-popover cp-listbox" popover><ul role="listbox" aria-label="Entries">${option("Hidden")}${option("Frieren")}${option("Mushishi")}</ul><p class="cp-empty" hidden></p></div>`,
    );
    const popup = el.querySelector(".cp-listbox") as HTMLElement;
    popup.style.transition = "none";
    popup.showPopover();
    const [hidden, first, second] = [...el.querySelectorAll("li")] as [
      HTMLLIElement,
      HTMLLIElement,
      HTMLLIElement,
    ];
    hidden.hidden = true;
    const box = popup.getBoundingClientRect();
    const cover = (first.querySelector(".cp-cover") as Element).getBoundingClientRect();
    expect(Math.round(cover.left - box.left)).toBe(1);
    expect([cover.width, cover.height]).toEqual([32, 48]);
    expect(first.getBoundingClientRect().top - box.top).toBe(1);
    expect(second.getBoundingClientRect().top - first.getBoundingClientRect().bottom).toBe(0);
    const title = (first.querySelector("strong") as Element).getBoundingClientRect();
    const facts = (first.querySelector("small") as Element).getBoundingClientRect();
    expect(facts.top).toBeGreaterThanOrEqual(title.bottom);
    expect(facts.left).toBe(title.left);
    popup.hidePopover();
  });

  it("says a popup's no match in one muted small line at an option's inset and height", () => {
    theme("light");
    const option = '<li class="cp-list-row" role="option"><span>Frieren</span></li>';
    const el = build(
      `<div class="cp-popover cp-listbox" popover="manual"><ul role="listbox" aria-label="Entries">${option}</ul><p class="cp-empty">No entry matches.</p></div>` +
        `<div class="cp-popover cp-select-panel" data-variant="panel" popover="manual"><form><ul role="listbox" aria-label="Labels">${option}</ul><p class="cp-empty">No label matches.</p></form></div>` +
        `<div class="cp-palette"><ul role="listbox" aria-label="Actions">${option}</ul><p class="cp-empty">No action matches.</p></div>`,
    );
    for (const [i, p] of el.querySelectorAll<HTMLElement>("[popover]").entries()) {
      p.style.transition = "none";
      p.style.insetBlockStart = "0";
      p.style.insetInlineStart = `${String(i * 300)}px`;
      p.showPopover();
    }
    const muted = host("");
    muted.style.color = "var(--cp-ink-muted)";
    muted.style.fontSize = "var(--cp-text-sm)";
    for (const line of el.querySelectorAll<HTMLElement>(".cp-empty")) {
      const row = (line.parentElement as Element).querySelector(".cp-list-row") as HTMLElement;
      const words = (n: Element) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        return range.getBoundingClientRect();
      };
      const style = getComputedStyle(line);
      expect(Math.round(words(line).left)).toBe(Math.round(words(row).left));
      expect(line.getBoundingClientRect().height).toBe(row.getBoundingClientRect().height);
      expect(Math.round(words(line).top + words(line).height / 2)).toBe(
        Math.round(line.getBoundingClientRect().top + line.getBoundingClientRect().height / 2),
      );
      expect([style.color, style.fontSize]).toEqual([
        getComputedStyle(muted).color,
        getComputedStyle(muted).fontSize,
      ]);
    }
    for (const p of el.querySelectorAll<HTMLElement>("[popover]")) {
      p.hidePopover();
    }
  });

  it("colours a cover by its harmony colour and fills it with its art", () => {
    theme("light");
    const el = build(
      '<span class="cp-cover"></span><span class="cp-cover" data-harmony="4"><img alt="" width="10" height="10"></span>',
    );
    const [first, fourth] = [...el.querySelectorAll(".cp-cover")] as [HTMLElement, HTMLElement];
    first.style.inlineSize = "4rem";
    fourth.style.inlineSize = "4rem";
    const harmony = (n: number) => {
      const probe = host("");
      probe.style.color = `var(--cp-harmony-${String(n)})`;
      return getComputedStyle(probe).color;
    };
    expect(getComputedStyle(first).backgroundColor).toBe(harmony(1));
    expect(getComputedStyle(fourth).backgroundColor).toBe(harmony(4));
    expect(first.getBoundingClientRect().height).toBe(96);
    const art = (fourth.querySelector("img") as Element).getBoundingClientRect();
    expect([art.width, art.height]).toEqual([64, 96]);
  });

  it("lets a search field grow in an input row beside its button", () => {
    theme("light");
    const el = build(
      '<div class="cp-input-row"><div class="cp-search"><input class="cp-input" placeholder="Title" aria-label="Title"></div><button class="cp-button" type="button">Search</button></div>',
    );
    el.style.inlineSize = "40rem";
    const row = (el.querySelector(".cp-input-row") as Element).getBoundingClientRect();
    const button = (el.querySelector("button") as Element).getBoundingClientRect();
    const search = (el.querySelector(".cp-search") as Element).getBoundingClientRect();
    expect(Math.round(button.right)).toBe(Math.round(row.right));
    expect(Math.round(search.right + 8)).toBe(Math.round(button.left));
  });

  it("moves the header's destinations to a bar at the window's foot on a phone, and leaves room for it", async () => {
    theme("light");
    const el = build(
      '<div class="cp-app"><header class="cp-header"><nav class="cp-nav"><a class="cp-nav-item" href="#a" aria-current="page"><span class="cp-nav-label">Overview</span></a><a class="cp-nav-item" href="#b"><span class="cp-nav-label">Library</span></a></nav></header><main class="cp-main">Main</main></div>',
    );
    const nav = el.querySelector(".cp-nav") as HTMLElement;
    expect(getComputedStyle(nav).position).toBe("relative");
    await page.viewport(390, 800);
    expect(getComputedStyle(nav).position).toBe("fixed");
    expect(Math.round(nav.getBoundingClientRect().bottom)).toBe(800);
    const label = el.querySelector(".cp-nav-label") as Element;
    expect(label.getBoundingClientRect().width).toBeGreaterThan(20);
    expect(
      Number.parseFloat(getComputedStyle(el.querySelector(".cp-app") as Element).paddingBlockEnd),
    ).toBeGreaterThanOrEqual(56);
  });

  it("keeps main's content to a measure on a wide window, centred, unless the screen asks for the window", async () => {
    theme("light");
    await page.viewport(1920, 900);
    const el = build(
      '<div class="cp-app"><main class="cp-main"><div id="a">Text</div></main></div><div class="cp-app"><main class="cp-main" data-width="full"><div id="b">Text</div></main></div>',
    );
    const width = (id: string) =>
      (el.querySelector(`#${id}`) as Element).getBoundingClientRect().width;
    expect(width("a")).toBe(1440);
    expect(width("b")).toBeGreaterThan(1800);
  });

  it("turns a theme toggle's drawing over on a change and keeps the ink it sits on", () => {
    theme("light");
    const el = build(
      '<header class="cp-header"><button class="cp-button cp-toggle" data-variant="quiet" data-kind="theme" type="button" aria-pressed="true" data-cp-toggled="on"><span class="cp-icon"></span><span class="cp-icon" data-part="on"></span></button></header>',
    );
    const b = el.querySelector("button") as HTMLElement;
    expect(getComputedStyle(b.querySelector('[data-part="on"]') as Element).animationName).toBe(
      "cp-toggle-turn",
    );
    expect(getComputedStyle(b).color).toBe(
      getComputedStyle(el.querySelector("header") as Element).color,
    );
  });

  it("shows the skip link only while it has focus", () => {
    theme("light");
    const el = build('<a class="cp-skip" href="#main">Skip to the content</a>');
    const skip = el.querySelector("a") as HTMLAnchorElement;
    skip.style.transition = "none";
    expect(getComputedStyle(skip).opacity).toBe("0");
    skip.focus({ focusVisible: true });
    expect(getComputedStyle(skip).opacity).toBe("1");
  });

  it("draws a key as a cap in the body font, a combination as its keys' caps, and a menu item's key as words", () => {
    theme("light");
    const el = build(
      '<p><kbd>?</kbd> <kbd><kbd>Ctrl</kbd> <kbd>K</kbd></kbd></p><div class="cp-menu"><button class="cp-list-row" role="menuitem" type="button">Search<kbd>S</kbd></button>' +
        '<button class="cp-list-row" role="menuitem" type="button">Jump<kbd><kbd>Ctrl</kbd> <kbd>K</kbd></kbd></button></div>',
    );
    const [key, combo, ctrl] = [...el.querySelectorAll("p kbd")].map((k) => getComputedStyle(k));
    const body = getComputedStyle(el).fontFamily;
    for (const cap of [key, ctrl]) {
      expect(cap?.fontFamily).toBe(body);
      expect(cap?.fontSize).toBe("13px");
      expect(cap?.borderBlockEndWidth).toBe("2px");
      expect(cap?.borderInlineStartStyle).toBe("solid");
    }
    expect(combo?.borderInlineStartStyle).toBe("none");
    expect(combo?.paddingInlineStart).toBe("0px");
    for (const k of el.querySelectorAll(".cp-menu kbd")) {
      expect(getComputedStyle(k).borderInlineStartStyle).toBe("none");
      expect(getComputedStyle(k).paddingInlineStart).toBe("0px");
    }
    expect(el.querySelectorAll(".cp-menu kbd").length).toBe(4);
  });

  it.each([
    ["light", 255],
    ["dark", 255],
    ["light", 0],
    ["light", 120],
    ["light", 180],
    ["dark", 0],
    ["dark", 120],
    ["dark", 180],
  ] as const)(
    "marks a matched word in a wash of the third harmony colour, a row's inks at 4.5:1 on it (%s, accent hue %i)",
    (t, hue) => {
      theme(t);
      root.style.setProperty("--cp-accent-h", String(hue));
      const el = build(
        '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-cell-stack"><span>Frieren <mark>Bey</mark>ond</span><small>Series, <mark>2023</mark></small></span></div></li></ul>',
      );
      const page = host("");
      page.style.color = "var(--cp-surface-page)";
      const surface = getComputedStyle(page).color;
      const [title, line] = [...el.querySelectorAll("mark")].map((m) => getComputedStyle(m));
      const wash = title?.backgroundColor ?? "";
      expect(title?.color).toBe(
        getComputedStyle(el.querySelector(".cp-cell-stack > span") ?? el).color,
      );
      expect(line?.color).toBe(getComputedStyle(el.querySelector("small") ?? el).color);
      expect(line?.backgroundColor).toBe(wash);
      expect(title?.borderTopLeftRadius).toBe("3px");
      expect(title?.paddingInlineStart).toBe("1px");
      expect(rgb(wash)).not.toEqual(rgb(surface));
      expect(contrast(title?.color ?? "", wash)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(line?.color ?? "", wash)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("puts a loader in a token field's glass place at the glass's size, so the words stay put", () => {
    theme("light");
    const el = build(
      '<div class="cp-tokens"><span class="cp-icon" data-cp-icon="search" aria-hidden="true"></span><input aria-label="Glass"></div>' +
        '<div class="cp-tokens"><span class="cp-loader" data-size="ui" aria-hidden="true"><span></span></span><input aria-label="Loader"></div>',
    );
    const [glass, loading] = [...el.querySelectorAll(".cp-tokens")];
    const loader = loading?.querySelector(".cp-loader")?.getBoundingClientRect();
    const shape = loading?.querySelector(".cp-loader > span")?.getBoundingClientRect();
    expect(loader?.width).toBe(18);
    expect(loader?.height).toBe(18);
    expect(shape?.width).toBe(14);
    const left = (box: Element | undefined): number =>
      (box?.querySelector("input")?.getBoundingClientRect().left ?? 0) -
      (box?.getBoundingClientRect().left ?? 0);
    expect(left(loading)).toBeCloseTo(left(glass), 1);
    expect(loading?.getBoundingClientRect().height).toBe(glass?.getBoundingClientRect().height);
  });

  it("sizes a data-size=ui loader to a control's glyph, every layer, alone, as a trio and over a search field's glass", () => {
    theme("light");
    const el = build(
      '<span class="cp-loader" data-size="ui" aria-hidden="true"><span></span></span>' +
        '<span class="cp-loader" data-size="ui" data-variant="trio" role="progressbar" aria-label="Loading"><span></span><span></span><span></span></span>' +
        '<div class="cp-search"><input class="cp-input" type="search" placeholder="Search" aria-label="Glass"></div>' +
        '<div class="cp-search"><span class="cp-loader" data-size="ui" aria-hidden="true"><span></span></span><input class="cp-input" type="search" placeholder="Search" aria-label="Loading"></div>',
    );
    const [alone, trio] = [...el.querySelectorAll<HTMLElement>(":scope > .cp-loader")];
    const size = (n: Element | null | undefined, pseudo?: string): number[] => {
      const s = getComputedStyle(n as Element, pseudo);
      return [parseFloat(s.inlineSize), parseFloat(s.blockSize)];
    };
    expect(size(alone)).toEqual([18, 18]);
    expect(size(alone?.firstElementChild)).toEqual([14, 14]);
    expect(size(alone, "::before")).toEqual([14, 14]);
    expect(size(alone, "::after")).toEqual([14, 14]);
    for (const shape of trio?.children ?? []) {
      expect(size(shape)).toEqual([14, 14]);
    }
    const [plain, loading] = [...el.querySelectorAll(".cp-search")];
    const glass = getComputedStyle(plain as Element, "::before");
    const box = (loading as Element).getBoundingClientRect();
    const loader = (loading?.querySelector(".cp-loader") as Element).getBoundingClientRect();
    expect([loader.width, loader.height]).toEqual([
      parseFloat(glass.inlineSize),
      parseFloat(glass.blockSize),
    ]);
    expect(loader.left - box.left).toBeCloseTo(parseFloat(glass.insetInlineStart), 1);
    expect(loader.top + loader.height / 2).toBeCloseTo(box.top + box.height / 2, 1);
  });

  it("ends a palette's action with its keys as muted words, and fills the active action", () => {
    theme("light");
    const el = build(
      '<div class="cp-palette"><ul role="listbox"><li class="cp-list-row" role="option" data-cp-active><span>Go to the library</span><kbd>G L</kbd></li><li class="cp-list-row" role="option"><span>Open settings</span><kbd>,</kbd></li>' +
        '<li class="cp-list-row" role="option"><span>Search</span><kbd><kbd>Ctrl</kbd> <kbd>F</kbd></kbd></li></ul></div>',
    );
    const [on, off, combo] = [...el.querySelectorAll("li")];
    expect((combo as Element).querySelectorAll("kbd kbd").length).toBe(2);
    for (const k of (combo as Element).querySelectorAll("kbd kbd")) {
      expect(getComputedStyle(k).borderInlineStartStyle).toBe("none");
      expect(getComputedStyle(k).paddingInlineStart).toBe("0px");
    }
    const keys = getComputedStyle((off as Element).querySelector("kbd") as Element);
    expect(keys.borderInlineStartStyle).toBe("none");
    expect(keys.paddingInlineStart).toBe("0px");
    expect(keys.fontSize).toBe("13px");
    const kbdBox = ((off as Element).querySelector("kbd") as Element).getBoundingClientRect();
    expect(Math.round(kbdBox.right)).toBe(
      Math.round((off as Element).getBoundingClientRect().right) - 12,
    );
    expect(getComputedStyle(on as Element).backgroundColor).not.toBe(
      getComputedStyle(off as Element).backgroundColor,
    );
  });

  it("sets shortcut groups side by side, each key across from what it does, and the foot under them all", () => {
    theme("light");
    const el = build(
      '<div class="cp-keys" style="inline-size: 30rem"><section><h3>Anywhere</h3><dl><dt>Search</dt><dd><kbd>/</kbd></dd></dl></section><section><h3>Library</h3><dl><dt>Next row</dt><dd><kbd>J</kbd></dd></dl></section><p>Version 3.0.0</p></div>',
    );
    const [a, b] = [...el.querySelectorAll("section")].map((s) => s.getBoundingClientRect());
    expect((b as DOMRect).top).toBe((a as DOMRect).top);
    expect((b as DOMRect).left).toBeGreaterThan((a as DOMRect).right);
    const dt = (el.querySelector("dt") as Element).getBoundingClientRect();
    const dd = (el.querySelector("dd") as Element).getBoundingClientRect();
    expect(Math.abs(dd.top - dt.top)).toBeLessThan(4);
    expect(dd.left).toBeGreaterThan(dt.left);
    const foot = el.querySelector("p") as Element;
    const box = foot.getBoundingClientRect();
    expect(box.top).toBeGreaterThan((a as DOMRect).bottom);
    expect(Math.round(box.width)).toBe(480);
    expect(
      contrast(getComputedStyle(foot).color, getComputedStyle(root).backgroundColor),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("shares a short row between a fitted grid's items, and stacks them when the box is narrow", () => {
    theme("light");
    const el = build(
      '<div class="cp-grid" data-variant="fit" style="inline-size: 64rem"><div>A</div><div>B</div></div><div class="cp-grid" data-variant="fit" style="inline-size: 20rem"><div>A</div><div>B</div></div>',
    );
    const [wide, narrow] = [...el.querySelectorAll(".cp-grid")];
    const [a, b] = [...(wide as Element).children].map((c) => c.getBoundingClientRect());
    expect(Math.abs((a as DOMRect).width - (b as DOMRect).width)).toBeLessThan(1);
    expect((a as DOMRect).width).toBeGreaterThan(400);
    const [c, d] = [...(narrow as Element).children].map((x) => x.getBoundingClientRect());
    expect((d as DOMRect).top).toBeGreaterThan((c as DOMRect).top);
  });

  it("presses a button by data-cp-pressed as well as :active, and never a disabled one", async () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button" data-cp-pressed="">Go</button><button class="cp-button" type="button" data-cp-pressed="" disabled>No</button><button class="cp-button" type="button" data-cp-pressed="" aria-disabled="true">Full</button>',
    );
    const [on, off, full] = [...el.querySelectorAll("button")];
    for (const b of [on, off, full]) {
      (b as HTMLElement).style.transition = "none";
    }
    const scale = (b: Element | undefined) =>
      new DOMMatrix(getComputedStyle(b as Element).transform).a;
    // Firefox keeps the scale as a float32, 0.9700000286.
    expect(scale(on)).toBeCloseTo(0.97, 6);
    expect([scale(off), scale(full)]).toEqual([1, 1]);
  });

  it.skipIf(!emulates)("does not scale a press under reduced motion", async () => {
    theme("light");
    const el = build('<button class="cp-button" type="button" data-cp-pressed="">Go</button>');
    const button = el.querySelector("button") as HTMLElement;
    button.style.transition = "none";
    await media("prefers-reduced-motion", "reduce");
    expect(new DOMMatrix(getComputedStyle(button).transform).a).toBe(1);
  });

  it("keeps a fast second tap on a control a tap, and leaves text fields alone", () => {
    theme("light");
    const el = build(
      '<a href="#t">a</a><button type="button">b</button><label>c <input type="checkbox"></label><details><summary>d</summary></details><select><option>e</option></select><div role="tab">f</div><div role="button">g</div><input type="text">',
    );
    const controls = el.querySelectorAll("a, button, label, summary, select, [role]");
    expect([...controls].map((c) => getComputedStyle(c).touchAction)).toEqual(
      Array(7).fill("manipulation"),
    );
    expect(getComputedStyle(el.querySelector('input[type="text"]') as Element).touchAction).toBe(
      "auto",
    );
  });

  it("centres a gate page's panel in a column at most 24rem wide, inside a 320px window too", async () => {
    theme("light");
    const markup =
      '<main class="cp-gate"><div class="cp-wordmark"><span class="cp-mark">R</span>Release tracker</div>' +
      '<section class="cp-panel"><h1>Sign in</h1><input class="cp-input"></section><p>Lost access?</p></main>';
    await page.viewport(1280, 720);
    const wide = (build(markup).querySelector(".cp-panel") as HTMLElement).getBoundingClientRect();
    expect([wide.width, wide.left + wide.width / 2]).toEqual([384, 640]);
    await page.viewport(320, 700);
    const el = build(markup);
    const narrow = (el.querySelector(".cp-panel") as HTMLElement).getBoundingClientRect();
    expect(narrow.width).toBeLessThan(320);
    expect(
      [...el.querySelectorAll("*")].filter((n) => n.getBoundingClientRect().right > 320.5),
    ).toEqual([]);
  });

  it("keeps a form's fields at most 32rem wide with its button at the start, and grows an input beside its control", () => {
    theme("light");
    const el = build(
      '<form class="cp-form"><div class="cp-field"><label class="cp-label" for="f">Name</label>' +
        '<div class="cp-input-row"><input class="cp-input" id="f"><button class="cp-button" type="button">Copy</button></div></div>' +
        '<button class="cp-button" type="submit">Save</button></form>',
    );
    const box = (sel: string) => (el.querySelector(sel) as HTMLElement).getBoundingClientRect();
    expect(box(".cp-form").width).toBe(512);
    expect(box('[type="submit"]').width).toBeLessThan(200);
    const row = box(".cp-input-row");
    const [input, copy] = [box(".cp-input"), box('[type="button"]')];
    expect(input.width + 8 + copy.width).toBeCloseTo(row.width, 0);
    expect(input.width).toBeGreaterThan(copy.width);
  });

  it("keeps a row's actions on one line and a chip in a cell stack at its own width", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><tbody><tr><td><div class="cp-cell-stack"><span class="cp-chip">Turned off</span><small>after many failed attempts, which is a long line</small></div></td>' +
        '<td data-col="actions"><div class="cp-toolbar"><button class="cp-button" type="button">Turn it back on</button><button class="cp-button" type="button">Change password…</button></div></td></tr></tbody></table>',
    );
    const [a, b] = [...el.querySelectorAll("button")].map((n) => n.getBoundingClientRect().top);
    expect(a).toBe(b);
    const chip = (el.querySelector(".cp-chip") as HTMLElement).getBoundingClientRect().width;
    const line = (el.querySelector("small") as HTMLElement).getBoundingClientRect().width;
    expect(chip).toBeLessThan(line);
  });

  it("gives a heading row's toolbar its own line by the row's width, not the window's", () => {
    theme("light");
    const el = build(
      '<div style="inline-size: 300px"><div class="cp-heading-row"><h2>Sources</h2><div class="cp-toolbar"><button class="cp-button" type="button">Add</button></div></div></div>' +
        '<div style="inline-size: 900px"><div class="cp-heading-row"><h2>Sources</h2><div class="cp-toolbar"><button class="cp-button" type="button">Add</button></div></div></div>',
    );
    const [narrow, wide] = [...el.querySelectorAll<HTMLElement>(".cp-toolbar")].map(
      (t) => getComputedStyle(t).justifyContent,
    );
    expect([narrow, wide]).toEqual(["start", "end"]);
  });

  it("spaces a rule and a heading row in a stack by the stack's gap alone", () => {
    theme("light");
    const el = build(
      '<div class="cp-heading-row"><h1>Out</h1></div><div class="cp-stack"><hr><div class="cp-heading-row"><h2>In</h2></div></div>',
    );
    const margins = (n: Element | null) => {
      const cs = getComputedStyle(n as Element);
      return [cs.marginBlockStart, cs.marginBlockEnd];
    };
    expect(margins(el.querySelector(".cp-stack > hr"))).toEqual(["0px", "0px"]);
    expect(margins(el.querySelector(".cp-stack > .cp-heading-row"))).toEqual(["0px", "0px"]);
    expect(margins(el.querySelector(".cp-heading-row"))[1]).toBe("20px");
  });

  it("sets a tight list's lines at their own leading, closer than two facts, and tight blocks 4px apart", () => {
    theme("light");
    const el = build(
      '<dl class="cp-facts"><dt>Paths</dt><dd><ul class="cp-stack" data-gap="tight"><li>/workspace/a</li><li>/workspace/b</li></ul></dd>' +
        "<dt>Delegates</dt><dd>@codex/review</dd></dl>" +
        '<ol class="cp-stack" data-gap="tight"><li>One</li><li>Two</li></ol>' +
        '<div class="cp-stack" data-gap="tight"><p>Notice</p><p>Notice</p></div>',
    );
    const top = (n: Element) => n.getBoundingClientRect().top;
    const bottom = (n: Element) => n.getBoundingClientRect().bottom;
    const [one, two] = [...el.querySelectorAll("ul > li")] as [Element, Element];
    const [, next] = [...el.querySelectorAll("dd")] as [HTMLElement, HTMLElement];
    const lines = top(two) - bottom(one);
    expect(lines).toBe(0);
    expect(top(next) - bottom(two)).toBeGreaterThan(lines);
    expect(getComputedStyle(el.querySelector("ol") as Element).rowGap).toBe("0px");
    expect(getComputedStyle(el.querySelector("div.cp-stack") as Element).rowGap).toBe("4px");
  });

  it("sets a heading row's line of facts 4px under its title", () => {
    theme("light");
    const el = build(
      '<div class="cp-heading-row"><div><h1>Frieren</h1><p class="cp-meta">28 episodes</p></div></div>',
    );
    const title = (el.querySelector("h1") as HTMLElement).getBoundingClientRect();
    const line = (el.querySelector("p") as HTMLElement).getBoundingClientRect();
    expect(line.top - title.bottom).toBeCloseTo(4, 0);
  });

  it("draws tabs as links as the tab strip: the current link raised, the others muted, no underline, rings inside the scroll box", () => {
    theme("light");
    const el = build(
      '<div style="inline-size: 200px"><nav class="cp-tabs" aria-label="Item"><a href="#a" aria-current="page">Episodes</a><a href="#b">Subtitles</a><a href="#c">Timing</a></nav></div>' +
        '<div class="cp-tabs" role="tablist" aria-label="Item"><button class="cp-tab" role="tab" type="button" aria-selected="true">Episodes</button><button class="cp-tab" role="tab" type="button" aria-selected="false">History</button></div>',
    );
    const nav = el.querySelector("nav") as HTMLElement;
    const [current, other] = [...nav.querySelectorAll<HTMLElement>("a")] as [
      HTMLElement,
      HTMLElement,
    ];
    const [tab, rest] = [...el.querySelectorAll<HTMLElement>(".cp-tab")] as [
      HTMLElement,
      HTMLElement,
    ];
    for (const n of [current, other, tab, rest]) {
      n.style.transition = "none";
    }
    const strip = el.querySelector('[role="tablist"]') as HTMLElement;
    const look = (n: HTMLElement) => {
      const cs = getComputedStyle(n);
      return [cs.backgroundColor, cs.color, cs.borderRadius, cs.fontWeight, cs.blockSize];
    };
    expect(look(current)).toEqual(look(tab));
    expect(look(other)).toEqual(look(rest));
    expect(getComputedStyle(current).textDecorationLine).toBe("none");
    const track = (n: HTMLElement) => {
      const cs = getComputedStyle(n);
      return [cs.backgroundColor, cs.padding, cs.borderRadius, cs.overflowX];
    };
    expect(track(nav)).toEqual(track(strip));
    expect(getComputedStyle(nav).overflowX).toBe("auto");
    expect(nav.scrollWidth).toBeGreaterThan(nav.clientWidth);
    // Room for a 2px ring at a 2px offset on every side.
    const box = nav.getBoundingClientRect();
    const link = current.getBoundingClientRect();
    expect([link.top - box.top, link.left - box.left, box.bottom - link.bottom]).toEqual([
      expect.closeTo(4, 0),
      expect.closeTo(4, 0),
      expect.closeTo(4, 0),
    ]);
  });

  it("draws a colour choice's swatch at an icon's size in its own hue, kept in forced colours", () => {
    theme("light");
    const el = build(
      '<i style="display: block; inline-size: var(--cp-icon-ui)"></i>' +
        '<div class="cp-segmented" data-variant="icons" role="radiogroup" aria-label="Accent colour">' +
        '<label><input type="radio" name="sw" checked><span class="cp-swatch" data-tone="accent"></span></label>' +
        '<label><input type="radio" name="sw"><span class="cp-swatch" data-tone="accent" style="--cp-tone-h: 300"></span></label></div>',
    );
    const icon = (el.querySelector("i") as HTMLElement).getBoundingClientRect().width;
    const [own, other] = [...el.querySelectorAll<HTMLElement>(".cp-swatch")] as [
      HTMLElement,
      HTMLElement,
    ];
    const box = own.getBoundingClientRect();
    expect([box.width, box.height]).toEqual([icon, icon]);
    // WebKit has no forced colours mode, so no forced-color-adjust.
    expect(getComputedStyle(own).getPropertyValue("forced-color-adjust")).toBe(
      CSS.supports("forced-color-adjust: none") ? "none" : "",
    );
    expect(getComputedStyle(other).backgroundColor).not.toBe(getComputedStyle(own).backgroundColor);
  });

  it("fills a selected tab itself until the pill is there, then paints the pill only", () => {
    theme("light");
    const strip = (pill: boolean) =>
      `<div class="cp-tabs" role="tablist" aria-label="Item">${pill ? '<span class="cp-pill" aria-hidden="true"></span>' : ""}` +
      '<button class="cp-tab" role="tab" type="button" aria-selected="true">Episodes</button>' +
      '<button class="cp-tab" role="tab" type="button" aria-selected="false">History</button></div>';
    const el = build(strip(false) + strip(true));
    const [bare, slid] = [...el.querySelectorAll<HTMLElement>(".cp-tabs")] as [
      HTMLElement,
      HTMLElement,
    ];
    const fill = (list: HTMLElement) =>
      getComputedStyle(list.querySelector('[aria-selected="true"]') as HTMLElement).backgroundColor;
    const pill = slid.querySelector(".cp-pill") as HTMLElement;
    expect(fill(bare)).not.toBe("rgba(0, 0, 0, 0)");
    expect(fill(slid)).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(pill).backgroundColor).toBe(fill(bare));
    expect(getComputedStyle(pill).position).toBe("absolute");
    expect(getComputedStyle(slid).position).toBe("relative");
    expect(getComputedStyle(slid.querySelector(".cp-tab") as HTMLElement).zIndex).toBe("1");
  });

  it("moves the pill at once under reduced motion", async () => {
    await reduceMotion();
    theme("light");
    const strip = build(
      '<div class="cp-tabs" role="tablist" aria-label="Item">' +
        '<button class="cp-tab" role="tab" type="button" aria-selected="true">Episodes</button>' +
        '<button class="cp-tab" role="tab" type="button" aria-selected="false">History of the series</button></div>',
    ).firstElementChild as HTMLElement;
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
    });
    enhancePill(strip, { signal: life.signal });
    const pill = strip.querySelector(".cp-pill") as HTMLElement;
    const [first, second] = [...strip.querySelectorAll<HTMLElement>(".cp-tab")] as [
      HTMLElement,
      HTMLElement,
    ];
    const rect = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      // enhancePill places it from offset* values, whole pixels.
      return [r.left, r.top, r.width, r.height].map(Math.round);
    };
    // The first placement holds the pill still for two frames.
    await expect.poll(() => pill.hasAttribute("data-cp-still")).toBe(false);
    first.setAttribute("aria-selected", "false");
    second.setAttribute("aria-selected", "true");
    // The MutationObserver places the pill on the next microtask.
    await Promise.resolve();
    expect(rect(pill)).toEqual(rect(second));
    expect(pill.getAnimations()).toEqual([]);
  });

  it.skipIf(!emulates)(
    "outlines the current link, the selected tab and the chosen segment in forced colours",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build(
        '<nav class="cp-tabs" aria-label="Item"><a href="#a" aria-current="page">Episodes</a><a href="#b">Subtitles</a></nav>' +
          '<div class="cp-tabs" role="tablist" aria-label="Item"><button class="cp-tab" role="tab" type="button" aria-selected="true">Episodes</button></div>' +
          '<div class="cp-segmented" role="radiogroup" aria-label="Theme"><label><input type="radio" name="fc" checked>System</label></div>',
      );
      const system = build('<span style="color: CanvasText"></span>')
        .firstElementChild as HTMLElement;
      const ink = getComputedStyle(system).color;
      for (const chosen of el.querySelectorAll<HTMLElement>(
        '[aria-current="page"], [aria-selected="true"], label',
      )) {
        const cs = getComputedStyle(chosen);
        expect([cs.borderTopStyle, cs.borderTopColor]).toEqual(["solid", ink]);
      }
      const other = el.querySelector("a:not([aria-current])") as HTMLElement;
      expect(getComputedStyle(other).borderTopStyle).toBe("none");
    },
  );

  // A pseudo-element has no box of its own to measure, so its place is read
  // from the summary's padding and the chevron's used size and margins.
  const chevronOf = (summary: Element) => getComputedStyle(summary, "::before");
  const colourOf = (value: string) =>
    getComputedStyle(host("", { style: `color: ${value}` })).color;
  const wordsOf = (summary: Element) => {
    const words = document.createRange();
    words.selectNodeContents(summary.firstChild as Text);
    return words;
  };

  it("divides an accordion's sections, turns an open one's chevron at the summary's end, and pads its content", () => {
    theme("light");
    const el = build(
      '<div class="cp-accordion" style="inline-size: 24rem">' +
        "<details open><summary>Season 1</summary><div>28 episodes</div></details>" +
        "<details><summary>Season 2</summary><div>12 episodes</div></details>" +
        "<details><summary>Specials</summary><div>2 specials</div></details></div>",
    );
    const box = el.querySelector(".cp-accordion") as HTMLElement;
    const [open, closing, shut] = [...box.querySelectorAll("details")] as [
      HTMLDetailsElement,
      HTMLDetailsElement,
      HTMLDetailsElement,
    ];
    const summary = open.querySelector("summary") as HTMLElement;
    const body = open.querySelector("div") as HTMLElement;
    expect(getComputedStyle(box).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(box).borderTopWidth).toBe("1px");
    expect(getComputedStyle(open).borderTopWidth).toBe("0px");
    expect([closing, shut].map((d) => getComputedStyle(d).borderTopWidth)).toEqual(["1px", "1px"]);
    expect(summary.getBoundingClientRect().height).toBeCloseTo(32, 0);
    expect(getComputedStyle(summary).paddingLeft).toBe("16px");
    expect([getComputedStyle(summary).color, getComputedStyle(summary).listStyleType]).toEqual([
      colourOf("var(--cp-ink)"),
      "none",
    ]);
    const chevron = chevronOf(summary);
    expect(chevron.rotate).toBe("180deg");
    expect(
      [closing, shut].map((d) => chevronOf(d.querySelector("summary") as Element).rotate),
    ).toEqual(["none", "none"]);
    expect([chevron.width, chevron.height, chevron.color]).toEqual([
      "18px",
      "18px",
      colourOf("var(--cp-ink-muted)"),
    ]);
    const s = summary.getBoundingClientRect();
    const words = wordsOf(summary).getBoundingClientRect();
    expect(words.left - s.left).toBeCloseTo(16, 0);
    expect([chevron.position, chevron.right]).toEqual(["absolute", "16px"]);
    expect(Number.parseFloat(chevron.top) + 9).toBeCloseTo(s.height / 2, 0);
    expect(getComputedStyle(summary).paddingRight, "the chevron's room and its gap").toBe("42px");
    expect(getComputedStyle(body).color).toBe(colourOf("var(--cp-ink-muted)"));
    expect(getComputedStyle(body).padding).toBe("0px 16px 16px");
  });

  it("draws an accordion summary's focus ring inside it", async () => {
    theme("light");
    const el = build(
      '<button type="button">Before</button><div class="cp-accordion"><details><summary>Season 1</summary><div>28 episodes</div></details></div>',
    );
    (el.querySelector("button") as HTMLElement).focus();
    await userEvent.tab();
    const summary = el.querySelector("summary") as HTMLElement;
    expect(document.activeElement).toBe(summary);
    expect(getComputedStyle(summary).outlineOffset).toBe("-2px");
  });

  const season = (title: string) =>
    '<div class="cp-accordion" style="inline-size: 16rem"><div class="cp-accordion-section">' +
    `<details><summary>${title}<span class="cp-badge" data-variant="quiet">28<span class="cp-visually-hidden"> episodes</span></span></summary><div>28 episodes</div></details>` +
    '<button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="season-menu" aria-label="Season 1 actions"><span class="cp-icon" data-cp-icon="ellipsis"></span></button></div></div>' +
    '<div class="cp-popover cp-menu" id="season-menu" popover role="menu" aria-label="Season actions"><button class="cp-list-row" role="menuitem" type="button">Refresh</button></div>';

  it("puts a section's menu button beside its summary, before the chevron, level with it, and wraps a long title and its count short of it", () => {
    theme("light");
    const el = build(season("Season 1 with a title too long for one line"));
    const summary = el.querySelector("summary") as HTMLElement;
    const button = el.querySelector(".cp-accordion-section > .cp-button") as HTMLElement;
    const count = summary.querySelector(".cp-badge") as HTMLElement;
    const chevron = chevronOf(summary);
    const s = summary.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const lines = [...wordsOf(summary).getClientRects()];
    expect(b.top - s.top).toBeCloseTo(3, 0);
    expect(s.right - b.right).toBeCloseTo(40, 0);
    expect(b.right).toBeLessThan(s.right - 16 - Number.parseFloat(chevron.width));
    const chevronMiddle =
      s.top + Number.parseFloat(chevron.top) + Number.parseFloat(chevron.height) / 2;
    expect(chevronMiddle).toBeCloseTo(b.top + b.height / 2, 0);
    expect((lines[0] as DOMRect).top - s.top).toBeGreaterThanOrEqual(4);
    expect(lines.length).toBeGreaterThan(1);
    expect(Math.max(...lines.map((r) => r.right))).toBeLessThanOrEqual(b.left);
    expect(count.getBoundingClientRect().right).toBeLessThanOrEqual(b.left);
    expect(summary.contains(button)).toBe(false);
  });

  it("puts a section's chip under its title in a narrow box, breaking neither, short of the menu button", () => {
    theme("light");
    const el = build(season("Season 2"));
    (el.querySelector(".cp-badge") as HTMLElement).insertAdjacentHTML(
      "afterend",
      '<span class="cp-chip" data-tone="warning"><span class="cp-icon" data-cp-icon="triangle-alert"></span>Older revision</span>',
    );
    const summary = el.querySelector("summary") as HTMLElement;
    const chip = summary.querySelector(".cp-chip") as HTMLElement;
    const count = summary.querySelector(".cp-badge") as HTMLElement;
    const button = el.querySelector(".cp-accordion-section > .cp-button") as HTMLElement;
    const title = [...wordsOf(summary).getClientRects()];
    const c = chip.getBoundingClientRect();
    expect(title, "the title breaks").toHaveLength(1);
    expect(count.getBoundingClientRect().top).toBeLessThan((title[0] as DOMRect).bottom);
    expect(c.top).toBeGreaterThanOrEqual((title[0] as DOMRect).bottom);
    expect(c.height, "the chip breaks").toBeCloseTo(22, 0);
    expect(c.left).toBeCloseTo(summary.getBoundingClientRect().left + 16, 0);
    expect(c.right).toBeLessThanOrEqual(button.getBoundingClientRect().left);
  });

  it("opens a section's menu from its button without opening or shutting the section", async () => {
    theme("light");
    const el = build(season("Season 1"));
    const details = el.querySelector("details") as HTMLDetailsElement;
    await userEvent.click(el.querySelector(".cp-accordion-section > .cp-button") as HTMLElement);
    expect((el.querySelector("#season-menu") as HTMLElement).matches(":popover-open")).toBe(true);
    expect(details.open).toBe(false);
  });

  const lone = (attrs = "", dir = "ltr") =>
    `<div dir="${dir}"><details ${attrs}><summary>What changed</summary><p>Replaced the web release.</p></details></div>`;

  it("draws a lone details' summary in the accent, its chevron before the words pointing where they run and turning down while open", () => {
    theme("light");
    const el = build(lone() + lone("open") + lone("", "rtl") + lone("open", "rtl"));
    const summaries = [...el.querySelectorAll("summary")] as [HTMLElement, ...HTMLElement[]];
    expect(summaries.map((s) => chevronOf(s).rotate)).toEqual(["-90deg", "none", "90deg", "none"]);
    const [ltr] = summaries;
    const rtl = summaries[2] as HTMLElement;
    const style = getComputedStyle(ltr);
    expect([style.color, style.display, style.listStyleType, style.cursor]).toEqual([
      colourOf("var(--cp-accent-11)"),
      "flex",
      "none",
      "pointer",
    ]);
    const chevron = chevronOf(ltr);
    expect([chevron.width, chevron.height, chevron.backgroundColor]).toEqual([
      "14px",
      "14px",
      style.color,
    ]);
    expect(
      wordsOf(ltr).getBoundingClientRect().left - ltr.getBoundingClientRect().left,
    ).toBeCloseTo(18, 0);
    expect(ltr.getBoundingClientRect().width).toBeCloseTo(
      18 + wordsOf(ltr).getBoundingClientRect().width,
      0,
    );
    expect(
      rtl.getBoundingClientRect().right - wordsOf(rtl).getBoundingClientRect().right,
    ).toBeCloseTo(18, 0);
    const body = el.querySelectorAll("p")[1] as HTMLElement;
    expect(
      body.getBoundingClientRect().top -
        (summaries[1] as HTMLElement).getBoundingClientRect().bottom,
    ).toBeCloseTo(8, 0);
  });

  it("gives a details inside an accordion section's content the inline form", () => {
    theme("light");
    const el = build(
      '<div class="cp-accordion"><details open><summary>Season 1</summary><div>' +
        "<details><summary>What changed</summary><p>Replaced</p></details></div></details></div>",
    );
    const inner = el.querySelectorAll("summary")[1] as HTMLElement;
    expect([getComputedStyle(inner).color, getComputedStyle(inner).fontWeight]).toEqual([
      colourOf("var(--cp-accent-11)"),
      getComputedStyle(el.querySelector("div > details > div") as Element).fontWeight,
    ]);
    expect([chevronOf(inner).rotate, chevronOf(inner).width]).toEqual(["-90deg", "14px"]);
  });

  it("draws a timeline event's summary inline, an accordion of one's chevron at its end", () => {
    theme("light");
    const el = build(
      '<div class="cp-accordion"><details open><summary>1 reservation, 4 followers</summary><div></div></details></div>' +
        '<ol class="cp-list" data-divider="timeline" data-surface="plain" data-lines="wrap"><li><div class="cp-list-row"><div><p>Grabbed</p><details><summary>What changed</summary><p>Replaced</p></details></div></div></li></ol>',
    );
    const [panel, history] = [...el.querySelectorAll("summary")] as [HTMLElement, HTMLElement];
    expect([getComputedStyle(history).color, chevronOf(history).rotate]).toEqual([
      colourOf("var(--cp-accent-11)"),
      "-90deg",
    ]);
    const chevron = chevronOf(panel);
    expect([chevron.rotate, chevron.position, chevron.maskImage]).toEqual([
      "180deg",
      "absolute",
      chevronOf(history).maskImage,
    ]);
  });

  it.skipIf(!emulates)("paints both forms' chevrons in forced colours", async () => {
    theme("light");
    await media("forced-colors", "active");
    const el = build(
      lone() +
        '<div class="cp-accordion"><details><summary>Season 1</summary><div>28</div></details></div>',
    );
    const canvasText = getComputedStyle(
      host("", { style: "background-color: CanvasText" }),
    ).backgroundColor;
    expect([...el.querySelectorAll("summary")].map((s) => chevronOf(s).backgroundColor)).toEqual([
      canvasText,
      canvasText,
    ]);
  });

  it.skipIf(!emulates)("turns both forms' chevrons at once under reduced motion", async () => {
    theme("light");
    await media("prefers-reduced-motion", "reduce");
    const el = build(
      lone() +
        '<div class="cp-accordion"><details><summary>Season 1</summary><div>28</div></details></div>',
    );
    expect([...el.querySelectorAll("summary")].map((s) => chevronOf(s).transitionProperty)).toEqual(
      ["none", "none"],
    );
  });

  for (const t of ["light", "dark"] as const) {
    it(`draws a switch whose track and thumb clear 3:1 on and off in ${t}`, () => {
      theme(t);
      const el = build(
        '<input class="cp-switch" type="checkbox" role="switch"><input class="cp-switch" type="checkbox" role="switch" checked>',
      );
      const page = getComputedStyle(root).backgroundColor;
      for (const sw of el.querySelectorAll("input")) {
        sw.style.transition = "none";
        const track = getComputedStyle(sw).backgroundColor;
        const thumb = getComputedStyle(sw, "::after").backgroundColor;
        expect(contrast(track, page), `track ${sw.checked ? "on" : "off"}`).toBeGreaterThanOrEqual(
          3,
        );
        expect(contrast(thumb, track), `thumb ${sw.checked ? "on" : "off"}`).toBeGreaterThanOrEqual(
          3,
        );
      }
    });
  }

  it("moves a switch's thumb to the end when on, and towards the left in right-to-left", () => {
    theme("light");
    const el = build(
      '<input class="cp-switch" type="checkbox" role="switch" checked><div dir="rtl"><input class="cp-switch" type="checkbox" role="switch" checked></div>',
    );
    const [ltr, rtl] = [...el.querySelectorAll("input")] as HTMLInputElement[];
    const travel = (sw: HTMLInputElement | undefined) => {
      const box = (sw as HTMLInputElement).getBoundingClientRect();
      // The thumb is a pseudo-element with its own transition.
      for (const a of document.getAnimations()) {
        a.finish();
      }
      const tx = Number.parseFloat(getComputedStyle(sw as Element, "::after").translate);
      return [box.width, box.height, tx];
    };
    expect(travel(ltr)).toEqual([44, 24, 20]);
    expect(travel(rtl)).toEqual([44, 24, -20]);
  });

  it.skipIf(!emulates)("keeps a switch's state in forced colours", async () => {
    theme("light");
    await media("forced-colors", "active");
    const el = build('<input class="cp-switch" type="checkbox" role="switch" checked>');
    const sw = el.querySelector("input") as HTMLInputElement;
    sw.style.transition = "none";
    const cs = getComputedStyle(sw);
    expect(cs.borderStyle).toBe("solid");
    expect(cs.backgroundColor).not.toBe(getComputedStyle(sw, "::after").backgroundColor);
  });

  it("rings a checkbox, a radio, a switch and a range in the system's highlight in forced colours", async () => {
    theme("light");
    await forceColours();
    const el = build(
      '<button type="button">Before</button><input class="cp-checkbox" type="checkbox" aria-label="Notify"><input class="cp-radio" type="radio" aria-label="Prefer"><input class="cp-switch" type="checkbox" role="switch" aria-label="Nightly"><input class="cp-range" type="range" aria-label="Seeders">',
    );
    const probe = host("");
    probe.style.color = "Highlight";
    const highlight = getComputedStyle(probe).color;
    (el.querySelector("button") as HTMLButtonElement).focus();
    const rings: string[] = [];
    for (const c of el.querySelectorAll("input")) {
      await userEvent.keyboard("{Tab}");
      expect(document.activeElement).toBe(c);
      rings.push(`${c.className} ${getComputedStyle(c).outlineColor}`);
    }
    expect(rings).toEqual(
      ["cp-checkbox", "cp-radio", "cp-switch", "cp-range"].map((c) => `${c} ${highlight}`),
    );
  });

  it("keeps a stepper's edge, turning it to the ring's colour while its number has focus", async () => {
    theme("light");
    const el = build(
      '<button type="button">Before</button><div class="cp-stepper" role="group" aria-label="Parallel checks"><button class="cp-button" data-variant="quiet" type="button" aria-label="Fewer">-</button><input type="number" value="3" aria-label="Parallel checks"><button class="cp-button" data-variant="quiet" type="button" aria-label="More">+</button></div>',
    );
    const stepper = el.querySelector(".cp-stepper") as HTMLElement;
    const edge = () => {
      const after = getComputedStyle(stepper, "::after");
      const own = getComputedStyle(stepper);
      return after.content === "none" ? own.borderTopColor : after.borderTopColor;
    };
    const probe = host("");
    probe.style.color = "var(--cp-border-strong)";
    expect(edge()).toBe(getComputedStyle(probe).color);
    (el.querySelector("button") as HTMLButtonElement).focus();
    await userEvent.keyboard("{Tab}{Tab}");
    expect(document.activeElement).toBe(el.querySelector("input"));
    expect(edge()).toBe(getComputedStyle(stepper).outlineColor);
  });

  it("rings a date or a time field while focus is in one of its parts", async () => {
    theme("light");
    const el = build(
      '<button type="button">Before</button><input class="cp-input" type="date" value="2026-11-15" aria-label="Pause until"><input class="cp-input" type="time" value="03:00" aria-label="Nightly check at">',
    );
    const [date, time] = [...el.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
    (el.querySelector("button") as HTMLButtonElement).focus();
    const rings: string[] = [];
    for (const field of [date, time]) {
      for (let i = 0; i < 8 && document.activeElement !== field; i++) {
        await userEvent.keyboard("{Tab}");
      }
      expect(document.activeElement).toBe(field);
      rings.push(`${field.type} ${getComputedStyle(field).outlineStyle}`);
    }
    expect(rings).toEqual(["date solid", "time solid"]);
  });

  it("shows a pointer over a choice row with its own field only where a press acts", () => {
    theme("light");
    const el = build(
      '<fieldset class="cp-choices"><legend>Run checks</legend><div class="cp-list-row"><input class="cp-radio" type="radio" name="c" id="t-every" checked><span data-part="field"><label for="t-every">Every</label><input class="cp-input" type="number" value="30" aria-label="Minutes between checks"><label for="t-every">minutes</label></span></div><label class="cp-list-row"><input class="cp-radio" type="radio" name="c"><span>Only when triggered</span></label></fieldset>',
    );
    const cursor = (e: Element | null) => getComputedStyle(e as Element).cursor;
    const [field, plain] = [...el.querySelectorAll(".cp-list-row")];
    const [every, unit] = [...(field as Element).querySelectorAll("label")];
    expect([cursor(field as Element), cursor(every as Element), cursor(unit as Element)]).toEqual([
      "auto",
      "pointer",
      "pointer",
    ]);
    expect(cursor(plain as Element)).toBe("pointer");
  });

  it("shows not-allowed over a disabled choice row with its own field and over its labels", () => {
    theme("light");
    const el = build(
      '<fieldset class="cp-choices" disabled><legend>Run checks</legend><div class="cp-list-row"><input class="cp-radio" type="radio" name="c" id="t-off" checked><span data-part="field"><label for="t-off">Every</label><input class="cp-input" type="number" value="30" aria-label="Minutes between checks"><label for="t-off">minutes</label></span></div><label class="cp-list-row"><input class="cp-radio" type="radio" name="c"><span>Only when triggered</span></label></fieldset>',
    );
    const cursor = (e: Element | null) => getComputedStyle(e as Element).cursor;
    const [field, plain] = [...el.querySelectorAll(".cp-list-row")];
    const [every, unit] = [...(field as Element).querySelectorAll("label")];
    expect([
      cursor(field as Element),
      cursor(every as Element),
      cursor(unit as Element),
      cursor(plain as Element),
    ]).toEqual(["not-allowed", "not-allowed", "not-allowed", "not-allowed"]);
  });

  it("fills the chosen segment and rings it when its radio has keyboard focus", async () => {
    const life = new AbortController();
    onTestFinished(() => life.abort());
    installRadioFocus({ signal: life.signal });
    theme("light");
    const el = build(
      '<div class="cp-segmented" role="radiogroup" aria-label="Theme"><label><input type="radio" name="t" value="s">System</label><label><input type="radio" name="t" value="l" checked>Light</label></div>',
    );
    const [system, light] = [...el.querySelectorAll("label")] as HTMLLabelElement[];
    for (const l of [system, light]) {
      (l as HTMLElement).style.transition = "none";
    }
    const fill = (l: Element | undefined) => getComputedStyle(l as Element).backgroundColor;
    expect(fill(light)).not.toBe(fill(system));
    const radio = (light as HTMLLabelElement).querySelector("input") as HTMLInputElement;
    const box = radio.getBoundingClientRect();
    const label = (light as HTMLLabelElement).getBoundingClientRect();
    const group = (el.querySelector(".cp-segmented") as HTMLElement).getBoundingClientRect();
    // The radio spans its label and the track's padding above and below it.
    expect([box.left, box.width, box.top, box.height]).toEqual([
      label.left,
      label.width,
      group.top,
      group.height,
    ]);
    radio.focus();
    await userEvent.keyboard("{ArrowLeft}");
    await new Promise((resolve) => setTimeout(resolve));
    expect((system as HTMLLabelElement).querySelector("input")?.checked).toBe(true);
    expect(fill(system)).not.toBe(fill(light));
    expect(getComputedStyle(system as Element).outlineStyle).toBe("solid");
  });

  it("lays settings categories beside the form as a rail's control rows, and in a row above it on a narrow screen", async () => {
    theme("light");
    const markup =
      '<div class="cp-settings"><nav class="cp-settings-nav" aria-label="Settings"><ul class="cp-list" data-surface="plain" data-divider="none" data-density="control">' +
      '<li><a class="cp-list-row" href="#c" aria-current="page"><span class="cp-cell-stack">Connections</span></a></li>' +
      '<li><a class="cp-list-row" href="#l"><span class="cp-cell-stack">Languages</span></a></li>' +
      '<li><a class="cp-list-row" href="#s"><span class="cp-cell-stack">System</span></a></li></ul></nav>' +
      '<div><div class="cp-setting"><div><label class="cp-label" for="n">Notifications</label><span class="cp-help">When a check ends</span></div><input class="cp-switch" id="n" type="checkbox" role="switch"></div></div></div>';
    await page.viewport(1280, 720);
    const wide = build(markup);
    const box = (el: HTMLElement, sel: string) =>
      (el.querySelector(sel) as HTMLElement).getBoundingClientRect();
    expect(box(wide, ".cp-settings-nav").right).toBeLessThan(box(wide, ".cp-setting").left);
    const [first, second] = [...wide.querySelectorAll(".cp-settings-nav .cp-list-row")] as [
      HTMLElement,
      HTMLElement,
    ];
    const rail = build(
      '<nav aria-label="Views"><ul class="cp-list" data-surface="plain" data-divider="none" data-density="control">' +
        '<li><a class="cp-list-row" href="#a" aria-current="page"><span class="cp-cell-stack">All</span></a></li>' +
        '<li><a class="cp-list-row" href="#b"><span class="cp-cell-stack">Missing</span></a></li></ul></nav>',
    );
    const [one, two] = [...rail.querySelectorAll(".cp-list-row")] as [HTMLElement, HTMLElement];
    const look = (a: HTMLElement, b: HTMLElement) => [
      a.getBoundingClientRect().height,
      getComputedStyle(a).paddingInlineStart,
      b.getBoundingClientRect().top - a.getBoundingClientRect().bottom,
    ];
    expect(look(first, second)).toEqual(look(one, two));
    expect(look(first, second)).toEqual([26, "8px", 1]);
    const row = box(wide, ".cp-setting");
    expect(box(wide, ".cp-switch").right).toBeCloseTo(row.right, 0);
    await page.viewport(600, 800);
    const narrow = build(markup);
    const links = [...narrow.querySelectorAll(".cp-settings-nav .cp-list-row")].map(
      (a) => a.getBoundingClientRect().top,
    );
    expect(new Set(links).size).toBe(1);
    expect(box(narrow, ".cp-settings-nav").bottom).toBeLessThanOrEqual(
      box(narrow, ".cp-setting").top,
    );
    narrow.style.inlineSize = "12rem";
    const strip = narrow.querySelector(".cp-settings-nav > .cp-list") as HTMLElement;
    strip.scrollLeft = 40;
    expect(strip.scrollLeft).toBeGreaterThan(0);
    const nav = narrow.querySelector(".cp-settings-nav") as HTMLElement;
    expect(nav.scrollWidth).toBe(nav.clientWidth);
  });

  it("keeps the save bar and the toasts clear of the bottom bar on a phone", async () => {
    theme("light");
    await page.viewport(390, 700);
    const el = build(
      '<div class="cp-app"><header class="cp-header"><nav class="cp-nav" aria-label="Main"><a class="cp-nav-item" href="#"><span class="cp-nav-label">Library</span></a></nav></header>' +
        '<main class="cp-main"><form><div style="block-size: 2000px"></div><div class="cp-savebar"><span>1 unsaved change</span></div></form></main></div>' +
        '<section class="cp-toaster"><div style="block-size: 40px"></div></section>',
    );
    const nav = (el.querySelector(".cp-nav") as HTMLElement).getBoundingClientRect();
    expect(nav.bottom).toBeCloseTo(700, 2);
    const bar = (el.querySelector(".cp-savebar") as HTMLElement).getBoundingClientRect();
    expect(nav.top - bar.bottom).toBeCloseTo(12, 2);
    const toaster = (el.querySelector(".cp-toaster") as HTMLElement).getBoundingClientRect();
    expect(nav.top - toaster.bottom).toBeCloseTo(12, 2);
  });

  it("turns the categories into the made select on a narrow screen, and pops in only a dot added later", async () => {
    theme("light");
    const dot = (added: string) =>
      `<span data-part="end"><span class="cp-dot" data-tone="accent" aria-hidden="true"${added}></span><span class="cp-visually-hidden">, unsaved changes</span></span>`;
    const markup =
      '<div class="cp-settings"><nav class="cp-settings-nav" aria-label="Settings"><ul class="cp-list" data-surface="plain" data-divider="none" data-density="control">' +
      `<li><a class="cp-list-row" href="#c" aria-current="location"><span class="cp-cell-stack">Connections</span>${dot("")}</a></li>` +
      `<li><a class="cp-list-row" href="#l"><span class="cp-cell-stack">Languages</span>${dot(" data-cp-added")}</a></li></ul>` +
      '<div class="cp-field"><label class="cp-label" for="cat">Category</label><div class="cp-select"><select class="cp-input" id="cat"><option>Connections, unsaved changes</option><option>Languages, unsaved changes</option></select></div></div></nav>' +
      '<div><div class="cp-setting"><div><label class="cp-label" for="n">Notifications</label></div><input class="cp-switch" id="n" type="checkbox" role="switch"></div></div></div>';
    await page.viewport(1280, 720);
    const wide = build(markup);
    const shown = (el: HTMLElement, sel: string) =>
      getComputedStyle(el.querySelector(sel) as Element).display !== "none";
    expect([
      shown(wide, ".cp-settings-nav > .cp-list"),
      shown(wide, ".cp-settings-nav > .cp-field"),
    ]).toEqual([true, false]);
    const [still, added] = [...wide.querySelectorAll(".cp-dot")].map(
      (d) => getComputedStyle(d).animationName,
    );
    expect([still, added]).toEqual(["none", "cp-token-in"]);
    const end = (wide.querySelector(".cp-list-row") as Element).getBoundingClientRect().right;
    const mark = (wide.querySelector(".cp-dot") as Element).getBoundingClientRect();
    expect(mark.width).toBe(8);
    expect(end - mark.right).toBe(8);
    await page.viewport(600, 800);
    const narrow = build(markup);
    expect([
      shown(narrow, ".cp-settings-nav > .cp-list"),
      shown(narrow, ".cp-settings-nav > .cp-field"),
    ]).toEqual([false, true]);
    const select = narrow.querySelector("select") as HTMLSelectElement;
    const nav = (narrow.querySelector(".cp-settings-nav") as Element).getBoundingClientRect();
    expect(select.getBoundingClientRect().width).toBeCloseTo(nav.width, 0);
    expect(nav.bottom).toBeLessThanOrEqual(
      (narrow.querySelector(".cp-setting") as Element).getBoundingClientRect().top,
    );
  });

  it("draws the narrow category select's focus ring whole, cut by no box round it", async () => {
    theme("light");
    await page.viewport(400, 800);
    const el = build(
      '<div class="cp-settings"><nav class="cp-settings-nav" aria-label="Settings"><ul class="cp-list" data-surface="plain" data-divider="none" data-density="control">' +
        '<li><a class="cp-list-row" href="#c" aria-current="location"><span class="cp-cell-stack">Connections</span></a></li></ul>' +
        '<div class="cp-field"><label class="cp-label" for="cat">Category</label><div class="cp-select"><select class="cp-input" id="cat"><option>Connections</option></select></div></div></nav>' +
        '<div><div class="cp-setting"><div><label class="cp-label" for="n">Notifications</label></div><input class="cp-switch" id="n" type="checkbox" role="switch"></div></div></div>',
    );
    const select = el.querySelector("select") as HTMLSelectElement;
    select.focus({ focusVisible: true } as FocusOptions);
    const cs = getComputedStyle(select);
    expect(cs.outlineStyle).toBe("solid");
    const ring = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
    const b = select.getBoundingClientRect();
    const cut: string[] = [];
    for (let a = select.parentElement; a && a !== el.parentElement; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.overflowX === "visible" && st.overflowY === "visible") {
        continue;
      }
      const box = a.getBoundingClientRect();
      const left = box.left + a.clientLeft;
      const top = box.top + a.clientTop;
      if (
        b.left - ring < left ||
        b.top - ring < top ||
        b.right + ring > left + a.clientWidth ||
        b.bottom + ring > top + a.clientHeight
      ) {
        cut.push(a.className);
      }
    }
    expect(cut).toEqual([]);
  });

  it("puts a setting's error on its own line under the row, the control still at the end", () => {
    theme("light");
    const el = build(
      '<div class="cp-panel" style="inline-size: 40rem"><div class="cp-setting"><div><label class="cp-label" for="e">Check every</label><span class="cp-help">In minutes, 5 or more.</span></div>' +
        '<input class="cp-input" id="e" type="number" aria-invalid="true"><span class="cp-field-error">Enter 5 minutes or more.</span></div></div>',
    );
    const row = (el.querySelector(".cp-setting") as Element).getBoundingClientRect();
    const words = (el.querySelector(".cp-setting > div") as Element).getBoundingClientRect();
    const input = (el.querySelector("input") as Element).getBoundingClientRect();
    const error = (el.querySelector(".cp-field-error") as Element).getBoundingClientRect();
    expect(input.right).toBeCloseTo(row.right, 0);
    expect(input.top).toBeLessThan(words.bottom);
    expect(error.top - Math.max(input.bottom, words.bottom)).toBe(8);
    expect([error.left, error.width]).toEqual([row.left, row.width]);
  });

  it("keeps the save bar in view at the bottom of a long form, and gone while hidden", () => {
    theme("light");
    const el = build(
      '<div class="cp-savebar"><span>3 unsaved changes</span></div><div class="cp-savebar" hidden></div>',
    );
    const [shown, gone] = [...el.querySelectorAll(".cp-savebar")].map((n) => getComputedStyle(n));
    expect([shown?.position, shown?.insetBlockEnd]).toEqual(["sticky", "12px"]);
    expect(gone?.display).toBe("none");
  });

  it("scrolls a field into view clear of the save bar while it shows, and clears nothing once it hides", () => {
    theme("light");
    const fields = Array.from(
      { length: 12 },
      (_, i) =>
        `<div class="cp-field"><input class="cp-input" aria-label="Field ${String(i)}"></div>`,
    ).join("");
    const el = build(
      `<div style="block-size: 20rem; overflow-y: auto"><form class="cp-stack">${fields}<div class="cp-savebar"><span>1 unsaved change</span><button class="cp-button" type="reset">Discard</button></div></form></div>`,
    );
    const scroller = el.firstElementChild as HTMLElement;
    const form = el.querySelector("form") as HTMLFormElement;
    const bar = el.querySelector(".cp-savebar") as HTMLElement;
    const last = [...form.querySelectorAll("input")].at(-1) as HTMLInputElement;
    // The scroll a focus or a link runs; WebKit's focus() in a test page
    // scrolls nothing.
    last.scrollIntoView({ block: "nearest" });
    const ring = last.getBoundingClientRect().bottom + 4;
    expect(ring).toBeLessThanOrEqual(bar.getBoundingClientRect().top);
    expect(getComputedStyle(bar.querySelector("button") as Element).scrollMarginBlockEnd).toBe(
      "0px",
    );
    form.style.setProperty("--cp-savebar-size", "100px");
    expect(getComputedStyle(last).scrollMarginBlockEnd).toBe("116px");
    bar.hidden = true;
    scroller.scrollTop = 0;
    expect(getComputedStyle(last).scrollMarginBlockEnd).toBe("0px");
  });

  it("keeps an aria-disabled button under the pointer, so a press on it keeps focus", async () => {
    theme("light");
    const el = build('<button class="cp-button" type="button" aria-disabled="true">Full</button>');
    const b = el.querySelector("button");
    expect(b && getComputedStyle(b).pointerEvents).toBe("auto");
    expect(b && getComputedStyle(b).cursor).toBe("not-allowed");
    b?.focus();
    const r = b?.getBoundingClientRect();
    expect(r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)).toBe(b);
  });

  it("keeps a notice's button as wide as its words beside text that wraps", () => {
    theme("light");
    const el = build(
      '<div class="cp-notice" data-tone="danger" style="inline-size: 16rem"><span>The refresh did not answer, so this is the answer from a minute ago.</span><button class="cp-button" data-size="sm" type="button">Retry</button></div><button class="cp-button" data-size="sm" type="button">Retry</button>',
    );
    const [inside, free] = [...el.querySelectorAll("button")].map(
      (b) => b.getBoundingClientRect().width,
    );
    expect(inside).toBe(free);
  });

  it.each(["light", "dark"] as const)(
    "raises a plain button off a notice's wash, edged at 3:1, in %s",
    (t) => {
      theme(t);
      const el = build(
        '<div class="cp-notice" data-tone="warning"><span>Lost.</span><button class="cp-button" type="button">Retry</button></div>',
      );
      const notice = el.querySelector(".cp-notice");
      const b = el.querySelector("button");
      const [wash, edge, fill] =
        notice && b
          ? [
              getComputedStyle(notice).backgroundColor,
              getComputedStyle(b).borderTopColor,
              getComputedStyle(b).backgroundColor,
            ]
          : ["", "", ""];
      expect(fill).not.toBe(wash);
      expect(contrast(edge, wash)).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(["light", "dark"] as const)(
    "keeps a grey fill findable on a raised surface in %s",
    (t) => {
      theme(t);
      const el = build(
        '<button class="cp-button" type="button">Next</button><span class="probe"></span>',
      );
      const b = el.querySelector("button");
      const probe = el.querySelector<HTMLElement>(".probe");
      probe?.style.setProperty("background-color", "var(--cp-surface-raised)");
      const [fill, raised] =
        b && probe
          ? [getComputedStyle(b).backgroundColor, getComputedStyle(probe).backgroundColor]
          : ["", ""];
      expect(contrast(fill, raised)).toBeGreaterThanOrEqual(1.18);
    },
  );

  it("keeps a one-action row's plain button visible on the hovered row, and lets the button's own state or hover fill win", async () => {
    theme("light");
    const one = (id: string, button: string) =>
      `<tr data-cp-row-action><td>Frieren</td><td data-col="actions">${button.replace("<button", `<button id="${id}" data-cp-stretch`)}</td></tr>`;
    const el = build(
      '<table class="cp-table"><tbody>' +
        one("plain", '<button class="cp-button" type="button">Grab</button>') +
        one(
          "done",
          '<button class="cp-button" type="button" data-cp-confirm data-async-status="success">Grabbed</button>',
        ) +
        one("quiet", '<button class="cp-button" data-variant="quiet" type="button">More</button>') +
        one(
          "busy",
          '<button class="cp-button" type="button" data-async-status="busy" aria-busy="true">Refresh</button>',
        ) +
        "</tbody></table>" +
        "<style>.cp-button { transition: none; }</style>",
    );
    const fill = (id: string) =>
      getComputedStyle(el.querySelector(`#${id}`) as Element).backgroundColor;
    const token = (name: string) => {
      const probe = host("");
      probe.style.backgroundColor = `var(${name})`;
      return getComputedStyle(probe).backgroundColor;
    };
    // Each row's button covers it, so the mouse goes to the row.
    const rowOf = (id: string) => el.querySelector(`#${id}`)?.closest("tr") as HTMLTableRowElement;
    const rest = fill("plain");
    await userEvent.hover(rowOf("plain"));
    const row = getComputedStyle(rowOf("plain").cells[0] as Element).backgroundColor;
    expect(fill("plain")).not.toBe(row);
    expect(fill("plain")).not.toBe(rest);
    const lifted = fill("plain");
    await userEvent.hover(rowOf("busy"));
    expect(fill("busy")).toBe(lifted);
    await userEvent.hover(rowOf("done"));
    expect(fill("done")).toBe(token("--cp-done-fill"));
    await userEvent.hover(rowOf("quiet"));
    expect(fill("quiet")).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(el.querySelector("#quiet") as Element).backgroundImage).toContain(
      token("--cp-wash-hover"),
    );
    await userEvent.unhover(rowOf("quiet"));
  });

  // The one colour a hover or press layer paints, read from its gradient.
  const layer = (el: Element): string =>
    /^linear-gradient\((.+?) 0px,/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? "";
  const paint = (...fills: string[]): string => {
    const ctx = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
    for (const fill of fills) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 1, 1);
    }
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
  };
  const NO_FADE = "<style>* { transition: none !important; }</style>";

  it.each(["light", "dark"] as const)(
    "lays its own ink's wash over a pressable control's fill under a mouse, a step off its rest on every surface, in %s",
    async (t) => {
      theme(t);
      const controls =
        '<button class="cp-button" type="button">Save</button>' +
        '<button class="cp-button" data-variant="quiet" type="button">More</button>' +
        '<button class="cp-filter-chip" type="button" aria-pressed="false">Anime</button>' +
        '<a class="cp-filter-chip" href="#x">Library</a>' +
        '<a class="cp-filter-chip" href="#x" data-tone="accent">Origin</a>' +
        '<span class="cp-token">tag<button type="button" aria-label="Remove tag"></button></span>' +
        '<div class="cp-notice" data-tone="warning"><span>Lost.</span><button class="cp-button" type="button">Retry</button></div>' +
        '<ul class="cp-legend cp-cluster"><li><a class="cp-filter-chip" href="#x" data-series="1"><span class="cp-swatch"></span><bdi>best</bdi></a></li></ul>';
      for (const surface of ["page", "raised", "sunken"]) {
        const el = build(
          `<div style="background: var(--cp-surface-${surface})">${controls}</div>${NO_FADE}`,
        );
        const ground = el.firstElementChild as HTMLElement;
        const chain = (c: Element): string[] => {
          const fills: string[] = [];
          for (let n: Element | null = c; n !== null && n !== el; n = n.parentElement) {
            fills.unshift(getComputedStyle(n).backgroundColor);
          }
          return fills;
        };
        const pressable = ground.querySelectorAll(
          ".cp-button, .cp-filter-chip, .cp-token > button",
        );
        expect(pressable).toHaveLength(8);
        for (const c of pressable) {
          const name = `${c.outerHTML.slice(0, 60)} on ${surface}`;
          const rest = paint(...chain(c));
          await userEvent.hover(c);
          expect(layer(c), name).not.toBe("");
          expect(contrast(paint(...chain(c), layer(c)), rest), name).toBeGreaterThanOrEqual(1.15);
          await userEvent.unhover(c);
          expect(layer(c), name).toBe("");
        }
        el.remove();
      }
    },
  );

  it("steps a solid fill along its tone under a mouse, with no wash", async () => {
    theme("light");
    const el = build(
      '<button class="cp-button" data-variant="primary" type="button">Save</button>' +
        '<button class="cp-filter-chip" type="button" aria-pressed="true">Anime</button>' +
        '<div class="cp-split"><button class="cp-button" type="button">Run</button><button class="cp-button" type="button" aria-label="More"><span class="cp-icon"></span></button></div>' +
        NO_FADE,
    );
    const step = (value: string) => {
      const probe = host("");
      probe.style.backgroundColor = value;
      return getComputedStyle(probe).backgroundColor;
    };
    for (const [b, to] of [
      [el.querySelector('[data-variant="primary"]'), "var(--cp-tone-10)"],
      [el.querySelector(".cp-filter-chip"), "var(--cp-accent-hover)"],
      [el.querySelector(".cp-split > .cp-button"), "var(--cp-tone-10)"],
    ] as const) {
      await userEvent.hover(b as Element);
      expect(getComputedStyle(b as Element).backgroundImage).toBe("none");
      expect(getComputedStyle(b as Element).backgroundColor).toBe(step(to));
    }
    await userEvent.unhover(el);
  });

  it("presses an icon-only button by its ink's deeper wash over its fill, under a mouse and in the header too", async () => {
    theme("light");
    const icon = '<span class="cp-icon"></span>';
    const el = build(
      `<button class="cp-button" type="button" aria-label="Plain">${icon}</button>` +
        `<button class="cp-button" data-variant="quiet" type="button" aria-label="Quiet">${icon}</button>` +
        `<button class="cp-button" data-variant="primary" type="button" aria-label="Primary">${icon}</button>` +
        `<header class="cp-header"><button class="cp-button" data-variant="quiet" type="button" aria-label="Header">${icon}</button></header>` +
        NO_FADE,
    );
    const deeper = (b: Element) => {
      const probe = host("");
      probe.style.color = getComputedStyle(b).color;
      probe.style.backgroundColor = "var(--cp-wash-active)";
      return getComputedStyle(probe).backgroundColor;
    };
    for (const b of el.querySelectorAll("button")) {
      const name = b.getAttribute("aria-label") ?? "";
      const fill = getComputedStyle(b).backgroundColor;
      const ink = getComputedStyle(b).color;
      b.toggleAttribute("data-cp-pressed", true);
      expect(layer(b), name).toBe(deeper(b));
      expect(getComputedStyle(b).backgroundColor, name).toBe(fill);
      if (name === "Quiet") {
        const full = host("");
        full.style.color = "var(--cp-ink)";
        expect(getComputedStyle(b).color, name).toBe(getComputedStyle(full).color);
      } else {
        expect(getComputedStyle(b).color, name).toBe(ink);
      }
      await userEvent.hover(b);
      expect(layer(b), name).toBe(deeper(b));
      b.toggleAttribute("data-cp-pressed", false);
      await userEvent.unhover(b);
    }
  });

  it("leaves an unavailable quiet button without a fill and greys a plain one", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" data-variant="quiet" type="button" aria-disabled="true" id="qa">Up</button>' +
        '<button class="cp-button" data-variant="quiet" type="button" disabled id="qd">Up</button>' +
        '<button class="cp-button" type="button" disabled id="pd">Save</button>',
    );
    const fill = (id: string) =>
      getComputedStyle(el.querySelector(`#${id}`) as Element).backgroundColor;
    expect(fill("qa")).toBe("rgba(0, 0, 0, 0)");
    expect(fill("qd")).toBe("rgba(0, 0, 0, 0)");
    expect(fill("pd")).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("separates breadcrumb levels with a mark that is not read, pointing the reading way", () => {
    theme("light");
    const el = build(
      '<nav class="cp-crumbs"><a href="#">Library</a><a href="#">Frieren</a><span>Season 1</span></nav><nav class="cp-crumbs" dir="rtl"><a href="#">a</a><span>b</span></nav>',
    );
    const [ltr, rtl] = [...el.querySelectorAll(".cp-crumbs")];
    const mark = (n: Element | null | undefined) => (n ? getComputedStyle(n, "::before") : null);
    const items = ltr ? [...ltr.children] : [];
    expect(items.map((n) => mark(n)?.content)).toEqual(["none", '""', '""']);
    expect(mark(items[1])?.maskImage).toMatch(/^url\(".*svg/);
    expect(ltr?.textContent).toBe("LibraryFrierenSeason 1");
    expect(mark(rtl?.children[1])?.scale).toBe("-1 1");
  });

  it("draws a plain button beside a field at the field's full height", () => {
    theme("light");
    const el = build(
      '<div class="cp-input-row"><input class="cp-input"><button class="cp-button" type="button">Search</button></div>',
    );
    const [f, b] = [el.querySelector("input"), el.querySelector("button")];
    expect(b && getComputedStyle(b).backgroundClip).toBe("border-box");
    expect(b?.getBoundingClientRect().height).toBe(f?.getBoundingClientRect().height);
  });

  it("draws no ring on a heading that takes focus by script, and keeps a control's", () => {
    theme("light");
    const el = build(
      '<h1 tabindex="-1">Step 2 of 3</h1><button class="cp-button" type="button">Next</button>',
    );
    const h = el.querySelector("h1");
    h?.focus();
    expect(h && getComputedStyle(h).outlineStyle).toBe("none");
    const b = el.querySelector("button");
    b?.focus();
    expect(b && getComputedStyle(b).outlineStyle).not.toBe("none");
  });

  it("rings a focused field outside with a gap, like a button, in the field's state colour", () => {
    theme("light");
    const el = build(
      '<input class="cp-input" id="a"><input class="cp-input" id="b" aria-invalid="true"><input class="cp-input" id="c" data-tone="warning"><span class="probe"></span>',
    );
    const probe = el.querySelector<HTMLElement>(".probe");
    const colour = (v: string) => {
      probe?.style.setProperty("color", v);
      return probe ? getComputedStyle(probe).color : "";
    };
    const ring = (id: string) => {
      const f = el.querySelector<HTMLInputElement>(`#${id}`);
      f?.focus();
      const cs = f ? getComputedStyle(f) : null;
      return [cs?.outlineColor, cs?.borderTopColor, parseFloat(cs?.outlineOffset ?? "0")];
    };
    const a = ring("a");
    expect(a[0]).toBe(colour("var(--cp-focus-ring)"));
    expect(a[1]).toBe(colour("var(--cp-focus-ring)"));
    expect(a[2]).toBeGreaterThan(0);
    expect(ring("b")[0]).toBe(colour("var(--cp-danger-9)"));
    expect(ring("c")[0]).toBe(colour("var(--cp-warning-9)"));
  });

  it("presses an icon-only button by its fill, never by scale, and a worded one by scale", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button" data-cp-pressed="">Go</button><button class="cp-button" type="button" aria-label="Settings" data-cp-pressed=""><span class="cp-icon"></span></button>',
    );
    const [worded, icon] = [...el.querySelectorAll("button")].map((b) => {
      b.style.transition = "none";
      return getComputedStyle(b);
    });
    expect(new DOMMatrix(worded?.transform).a).toBeCloseTo(0.97, 6);
    expect(new DOMMatrix(icon?.transform).a).toBe(1);
    expect(icon?.backgroundImage).not.toBe("none");
    expect(worded?.backgroundImage).toBe("none");
  });

  it("draws a row's title link in ink without an underline, and the accent under a mouse; a link in a sentence keeps both", async () => {
    theme("light");
    const el = build(
      '<p>See <a href="#" id="s">the guide</a>.</p><div class="cp-cell-stack"><a href="#" id="t">Mushishi</a><span>TV</span></div>' +
        '<span class="probe"></span>',
    );
    const probe = el.querySelector<HTMLElement>(".probe");
    const colour = (v: string) => {
      probe?.style.setProperty("color", v);
      return probe ? getComputedStyle(probe).color : "";
    };
    for (const a of el.querySelectorAll<HTMLElement>("a")) {
      a.style.transition = "none";
    }
    const link = (id: string) => getComputedStyle(el.querySelector(`#${id}`) as Element);
    expect(link("t").textDecorationColor).toBe("rgba(0, 0, 0, 0)");
    expect(link("t").color).toBe(colour("var(--cp-ink)"));
    expect(link("s").textDecorationColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(link("s").color).toBe(colour("var(--cp-accent-ink)"));
    const title = el.querySelector("#t") as HTMLElement;
    await userEvent.hover(title);
    expect(link("t").color).toBe(colour("var(--cp-accent-ink)"));
    expect(link("t").textDecorationColor).not.toBe("rgba(0, 0, 0, 0)");
    await userEvent.unhover(title);
  });

  it("keeps a segmented choice as wide as its options inside a grid", () => {
    theme("light");
    const el = build(
      '<div style="display:grid;inline-size:40rem"><div class="cp-segmented"><label><input type="radio" name="x" checked>Today</label><label><input type="radio" name="x">7 days</label></div></div>',
    );
    const seg = el.querySelector(".cp-segmented")?.getBoundingClientRect();
    expect(seg && seg.width < 300).toBe(true);
  });

  it("gives a file field's chooser the plain button's fill, centred in the field", () => {
    theme("light");
    const el = build(
      '<input class="cp-input" type="file"><button class="cp-button" type="button">B</button>',
    );
    const f = el.querySelector("input");
    const chooser = f ? getComputedStyle(f, "::file-selector-button") : null;
    const button = el.querySelector("button");
    expect(chooser?.backgroundColor).toBe(button ? getComputedStyle(button).backgroundColor : "");
    expect(f && getComputedStyle(f).alignItems).toBe("center");
  });

  it.each(["light", "dark"] as const)("inks a success solid as the accent's in %s", (t) => {
    theme(t);
    const el = build('<span class="probe"></span><span class="probe2"></span>');
    const [a, b] = [
      el.querySelector<HTMLElement>(".probe"),
      el.querySelector<HTMLElement>(".probe2"),
    ];
    a?.style.setProperty("color", "var(--cp-success-on)");
    b?.style.setProperty("color", "var(--cp-accent-on)");
    const ink = a ? getComputedStyle(a).color : "";
    expect(ink).toBe(b ? getComputedStyle(b).color : "-");
    if (t === "light") {
      expect(ink).toBe("rgb(255, 255, 255)");
    }
  });

  it("starts the rail's content at main's height", () => {
    theme("light");
    const el = build(
      '<div class="cp-app"><header class="cp-header">H</header><nav class="cp-rail"><p>R</p></nav><main class="cp-main"><p>M</p></main></div>',
    );
    const [r, m] = [...el.querySelectorAll("p")].map((p) => p.getBoundingClientRect().top);
    expect(r).toBe(m);
  });

  it("draws a rail's filters as a plain control list of checkbox rows: 1px apart, a box, a swatch, the count at the end", async () => {
    theme("light");
    const filter = (on: boolean, word: string, n: string) =>
      `<li><label class="cp-list-row"><input class="cp-checkbox" type="checkbox" name="verdict"${on ? " checked" : ""}><span class="cp-swatch" data-tone="success"></span>` +
      `<span class="cp-cell-stack">${word}</span><span data-part="end"><span class="cp-badge" data-variant="quiet">${n}</span></span></label></li>`;
    const el = build(
      '<div style="inline-size:14rem"><h3 class="cp-list-heading">Verdict</h3>' +
        '<ul class="cp-list" data-surface="plain" data-divider="none" data-density="control">' +
        `${filter(true, "On the best", "268")}${filter(false, "Missing", "9")}</ul></div>`,
    );
    const [on, off] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
      HTMLElement,
      HTMLElement,
    ];
    const badge = (f: HTMLElement) => f.querySelector(".cp-badge") as HTMLElement;
    for (const f of [on, off]) {
      f.style.transition = "none";
      badge(f).style.transition = "none";
    }
    expect(on.getBoundingClientRect().height).toBe(26);
    expect(off.getBoundingClientRect().top - on.getBoundingClientRect().bottom).toBe(1);
    const cs = getComputedStyle(off);
    expect([cs.paddingLeft, cs.paddingRight, cs.borderTopLeftRadius]).toEqual([
      "8px",
      "8px",
      getComputedStyle(host("", { style: "border-radius: var(--cp-radius-control)" }))
        .borderTopLeftRadius,
    ]);
    const swatch = off.querySelector(".cp-swatch") as HTMLElement;
    const square = swatch.getBoundingClientRect();
    expect([square.width, square.height, getComputedStyle(swatch).borderTopLeftRadius]).toEqual([
      10,
      10,
      "3px",
    ]);
    expect(getComputedStyle(swatch).backgroundColor).toBe(
      getComputedStyle(host("", { "data-tone": "success", style: "color: var(--cp-tone-9)" }))
        .color,
    );
    const heading = (el.querySelector("h3") as HTMLElement).getBoundingClientRect();
    expect(on.getBoundingClientRect().top - heading.bottom).toBe(8);
    const probe = host("");
    probe.style.color = "var(--cp-accent)";
    probe.style.backgroundColor = "var(--cp-fill)";
    expect(getComputedStyle(badge(on)).backgroundColor).toBe(getComputedStyle(probe).color);
    expect(getComputedStyle(badge(off)).backgroundColor).toBe(
      getComputedStyle(probe).backgroundColor,
    );
    expect(Math.round(badge(off).getBoundingClientRect().right)).toBe(
      Math.round(off.getBoundingClientRect().right - 8),
    );
    const box = off.querySelector(".cp-checkbox") as HTMLElement;
    expect(swatch.getBoundingClientRect().left - box.getBoundingClientRect().right).toBe(8);
    expect(getComputedStyle(off).cursor).toBe("pointer");
    await userEvent.click(off.querySelector(".cp-cell-stack") as HTMLElement);
    expect((box as HTMLInputElement).checked).toBe(true);
    const selected = getComputedStyle(
      host("", { style: "background-color: var(--cp-selected)" }),
    ).backgroundColor;
    expect(getComputedStyle(off).backgroundColor).toBe(selected);
    off.style.removeProperty("transition");
    expect(new Set(getComputedStyle(off).transitionDuration.split(", "))).toEqual(
      new Set(["0.24s"]),
    );
  });

  it("draws a one-of rail group as radio rows: a press anywhere picks a row, the arrows move the pick, Any clears it", async () => {
    theme("light");
    const choice = (value: string, word: string, on = false) =>
      `<li><label class="cp-list-row"><input class="cp-radio" type="radio" name="monitored" value="${value}"${on ? " checked" : ""}>` +
      `<span class="cp-cell-stack">${word}</span><span data-part="end"><span class="cp-badge" data-variant="quiet">4</span></span></label></li>`;
    const el = build(
      '<div style="inline-size:14rem"><h3 class="cp-list-heading" id="mon">Monitored</h3>' +
        '<ul class="cp-list" aria-labelledby="mon" data-surface="plain" data-divider="none" data-density="control">' +
        `${choice("any", "Any", true)}${choice("yes", "Yes")}${choice("no", "No")}</ul></div>`,
    );
    const rows = [...el.querySelectorAll<HTMLElement>(".cp-list-row")];
    const radios = [...el.querySelectorAll<HTMLInputElement>(".cp-radio")];
    for (const r of rows) {
      r.style.transition = "none";
    }
    const selected = getComputedStyle(
      host("", { style: "background-color: var(--cp-selected)" }),
    ).backgroundColor;
    const fills = () => rows.map((r) => getComputedStyle(r).backgroundColor === selected);
    expect(rows.map((r) => r.getBoundingClientRect().height)).toEqual([26, 26, 26]);
    expect(fills()).toEqual([true, false, false]);
    await userEvent.click(rows[2]?.querySelector(".cp-badge") as HTMLElement);
    expect(radios.map((r) => r.checked)).toEqual([false, false, true]);
    expect(fills()).toEqual([false, false, true]);
    await userEvent.keyboard("{ArrowUp}");
    expect(radios.map((r) => r.checked)).toEqual([false, true, false]);
    expect(document.activeElement).toBe(radios[1]);
    await userEvent.click(rows[0]?.querySelector(".cp-cell-stack") as HTMLElement);
    expect(fills()).toEqual([true, false, false]);
  });

  it("marks a late part of the status line in the warning ink with a clock, and spaces its wrapped lines", () => {
    theme("light");
    const el = build(
      '<footer class="cp-status" style="inline-size:12rem"><span>412 entries</span><span data-state="late">Late: the 14:00 check has not run</span></footer>',
    );
    const late = el.querySelector('[data-state="late"]') as HTMLElement;
    const probe = host("");
    probe.style.color = "var(--cp-warning-11)";
    expect(getComputedStyle(late).color).toBe(getComputedStyle(probe).color);
    expect(decodeURIComponent(getComputedStyle(late, "::before").maskImage)).toContain(
      "M12 6v6l4 2",
    );
    const plain = late.previousElementSibling as Element;
    expect(getComputedStyle(plain, "::before").content).toBe("none");
    const status = el.querySelector(".cp-status") as HTMLElement;
    const [first, second] = [...status.children].map((n) => n.getBoundingClientRect()) as [
      DOMRect,
      DOMRect,
    ];
    expect(second.top - first.bottom).toBeGreaterThanOrEqual(4);
    expect(first.top - status.getBoundingClientRect().top).toBeGreaterThanOrEqual(4);
  });

  it("shrinks a field and the button beside it to a narrow column", () => {
    theme("light");
    const el = build(
      '<div style="inline-size:15rem"><div class="cp-field"><label class="cp-label">Search</label><div class="cp-input-row"><span style="display:flex;flex:1;min-inline-size:0"><input class="cp-input" size="40" style="flex:1;min-inline-size:0"></span><button class="cp-button" type="button">Search</button></div></div></div>',
    );
    const row = el.querySelector(".cp-input-row")?.getBoundingClientRect();
    expect(row?.width).toBe(240);
  });

  it("keeps a header link's hidden label inside a nav that scrolls", () => {
    theme("light");
    const el = build(
      '<nav class="cp-nav" style="inline-size:6rem;overflow-x:auto"><a class="cp-nav-item" href="#"><span>A</span><span class="cp-nav-label" style="position:absolute;inset-inline-start:30rem">Library</span></a></nav>',
    );
    const label = el.querySelector(".cp-nav-label");
    expect(label?.parentElement && getComputedStyle(label.parentElement).position).toBe("relative");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
  });

  it("gives a header destination a whole control's height under a mouse", () => {
    theme("light");
    const el = build(
      '<a class="cp-nav-item" href="#">Library</a><button class="cp-button" type="button">Go</button>',
    );
    const [a, b] = [el.querySelector("a"), el.querySelector("button")];
    expect(a?.getBoundingClientRect().height).toBe(b?.getBoundingClientRect().height);
  });

  it("draws a disabled field in the disabled ink on a sunken fill", () => {
    theme("light");
    const el = build(
      '<select class="cp-input" disabled><option>HD</option></select><select class="cp-input"><option>HD</option></select><span class="probe"></span>',
    );
    const [off, on] = [...el.querySelectorAll("select")].map((n) => getComputedStyle(n));
    const probe = el.querySelector<HTMLElement>(".probe");
    probe?.style.setProperty("color", "var(--cp-ink-disabled)");
    probe?.style.setProperty("background-color", "var(--cp-fill)");
    const want = probe ? getComputedStyle(probe) : null;
    expect([off?.color, off?.backgroundColor]).toEqual([want?.color, want?.backgroundColor]);
    expect(on?.color).not.toBe(off?.color);
  });

  it("masks a password in the platform's font, and shows typed text in the body font", () => {
    theme("light");
    const el = build(
      '<input class="cp-input" type="password"><input class="cp-input" type="text">',
    );
    const [pw, text] = [...el.querySelectorAll("input")].map((n) => getComputedStyle(n).fontFamily);
    expect(pw).toBe("system-ui, sans-serif");
    // Chromium quotes a family name with spaces; Firefox and WebKit do not.
    expect(text).toMatch(/^"?Atkinson Hyperlegible Next"?,/);
  });

  it("hides an element with the hidden attribute whatever display its class sets", () => {
    theme("light");
    const el = build(
      '<span class="cp-field-error" hidden>Wrong</span><section class="cp-batchbar" hidden></section><div class="cp-stack" hidden></div><span class="cp-field-error">Shown</span>',
    );
    const shown = [...el.children].map((n) => getComputedStyle(n).display);
    expect(shown).toEqual(["none", "none", "none", "flex"]);
  });

  it("drops low-priority columns under 64rem of container, and mid ones under 44rem", () => {
    theme("light");
    const el = build(
      '<div class="cp-main"><table class="cp-table"><tbody><tr><td>title</td><td data-priority="mid">mid</td><td data-priority="low">low</td></tr></tbody></table></div>',
    );
    const main = el.querySelector(".cp-main") as HTMLElement;
    const shown = () =>
      [...el.querySelectorAll("td")].map((td) => getComputedStyle(td).display !== "none");
    main.style.inlineSize = "1100px";
    expect(shown()).toEqual([true, true, true]);
    main.style.inlineSize = "900px";
    expect(shown()).toEqual([true, true, false]);
    main.style.inlineSize = "600px";
    expect(shown()).toEqual([true, false, false]);
  });

  it("drops columns by the width of the flush panel holding the table", () => {
    theme("light");
    const el = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><tbody><tr><td>title</td><td data-priority="mid">mid</td><td data-priority="low">low</td></tr></tbody></table></div>',
    );
    el.style.inlineSize = "1100px";
    const panel = el.querySelector(".cp-panel") as HTMLElement;
    const shown = () =>
      [...el.querySelectorAll("td")].map((td) => getComputedStyle(td).display !== "none");
    expect(getComputedStyle(panel).containerName).toBe("cp-table");
    expect(shown()).toEqual([true, true, true]);
    panel.style.inlineSize = "900px";
    expect(shown()).toEqual([true, true, false]);
    panel.style.inlineSize = "600px";
    expect(shown()).toEqual([true, false, false]);
  });

  it.each([1280, 360, 320])(
    "gives a flush table panel 24rem, or the window less 2rem, in a host that shrinks to fit, at a %ipx window",
    async (windowWidth) => {
      theme("light");
      await page.viewport(windowWidth, 700);
      const panel =
        '<div class="cp-panel" data-flush><table class="cp-table"><tbody><tr><td>A title</td></tr></tbody></table></div>';
      const el = build(
        `<div popover="manual">${panel}</div><div style="display: flex; align-items: flex-start">${panel}</div>`,
      );
      (el.querySelector("[popover]") as HTMLElement).showPopover();
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const boxes = [...el.querySelectorAll(".cp-panel")].map((p) => p.getBoundingClientRect());
      expect(boxes).toHaveLength(2);
      for (const box of boxes) {
        expect(box.width).toBeGreaterThanOrEqual(Math.min(24 * rem, windowWidth - 2 * rem));
        expect(box.right).toBeLessThanOrEqual(windowWidth);
      }
    },
  );

  it("drops the rail under 60rem of viewport", async () => {
    theme("light");
    const rail = build('<aside class="cp-rail">filters</aside>').firstElementChild as HTMLElement;
    await page.viewport(1280, 720);
    expect(getComputedStyle(rail).display).not.toBe("none");
    await page.viewport(800, 720);
    expect(getComputedStyle(rail).display).toBe("none");
  });

  for (const t of ["light", "dark"] as const) {
    it(`fills the header with the brand and inks it at 4.5:1 in ${t}`, () => {
      theme(t);
      const cs = getComputedStyle(host("cp-header"));
      expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    });

    it.skipIf(!emulates)(`inks the header at 7:1 with more contrast in ${t}`, async () => {
      theme(t);
      const header = host("cp-header");
      await media("prefers-contrast", "more");
      const cs = getComputedStyle(header);
      expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(7);
    });

    it(`writes a field's error text at 4.5:1 on the page in ${t}`, () => {
      theme(t);
      const error = host("cp-field-error");
      const page = getComputedStyle(root).backgroundColor;
      expect(contrast(getComputedStyle(error).color, page)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it.skipIf(!emulates)("borders chips in forced colours", async () => {
    theme("light");
    const chip = host("cp-chip");
    const button = build(
      '<button type="button" class="cp-chip">Withheld</button>',
    ).firstElementChild;
    for (const c of [chip, button] as Element[]) {
      expect(getComputedStyle(c).borderTopWidth).toBe("0px");
    }
    await media("forced-colors", "active");
    for (const c of [chip, button] as Element[]) {
      expect(getComputedStyle(c).borderTopWidth).toBe("1px");
    }
  });

  it("fills a selected row and leaves the others", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><tbody>' +
        '<tr><td data-col="select"><label><input type="checkbox" checked></label></td><td>a</td></tr>' +
        '<tr><td data-col="select"><label><input type="checkbox"></label></td><td>b</td></tr>' +
        "</tbody></table>",
    );
    const [on, off] = [...el.querySelectorAll("tr")].map(
      (tr) => getComputedStyle(tr.cells[1] as HTMLElement).backgroundColor,
    );
    expect(rgb(on ?? "")).not.toEqual(rgb(getComputedStyle(root).backgroundColor));
    expect(off).toBe("rgba(0, 0, 0, 0)");
  });

  it("keeps a disabled quiet button in the header disabled-looking", () => {
    theme("light");
    const el = build(
      '<header class="cp-header"><button class="cp-button" data-variant="quiet" type="button">On</button><button class="cp-button" data-variant="quiet" type="button" disabled>Off</button></header>',
    );
    const [on, off] = [...el.querySelectorAll("button")].map((b) => getComputedStyle(b).color);
    expect(off).not.toBe(on);
  });

  it("runs a view transition at the long duration", async () => {
    theme("light");
    const transition = document.startViewTransition(() => undefined);
    await transition.ready;
    const group = document
      .getAnimations()
      .find(
        (a) =>
          (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
            "::view-transition-group",
          ) === true,
      );
    expect(group?.effect?.getTiming().duration).toBe(360);
    await transition.finished;
  });

  it("sizes h1 to h4 at 23, 19, 16 and 14px", () => {
    theme("light");
    const el = build("<h1>a</h1><h2>b</h2><h3>c</h3><h4>d</h4>");
    const sizes = ["h1", "h2", "h3", "h4"].map(
      (t) => getComputedStyle(el.querySelector(t) as Element).fontSize,
    );
    expect(sizes).toEqual(["23px", "19px", "16px", "14px"]);
  });

  const hoverLook = async () => {
    theme("light");
    const el = build('<a href="#h">link</a> <button class="cp-button" type="button">Go</button>');
    const a = el.querySelector("a") as HTMLElement;
    const button = el.querySelector("button") as HTMLElement;
    a.style.transition = "none";
    button.style.transition = "none";
    const rest = [
      getComputedStyle(a).textDecorationColor,
      getComputedStyle(button).backgroundImage,
    ];
    // Neither element moves, so Playwright's wait for two equal animation frames
    // only adds time: WebKit under a loaded full run took over 4s to give them.
    const now = { force: true };
    await userEvent.hover(a, now);
    const link = getComputedStyle(a).textDecorationColor;
    await userEvent.hover(button, now);
    const fill = getComputedStyle(button).backgroundImage;
    await userEvent.unhover(button, now);
    return { rest, hovered: [link, fill] };
  };

  it("shows hover on a link and a button under a fine pointer", async () => {
    const { rest, hovered } = await hoverLook();
    expect(hovered[0]).not.toBe(rest[0]);
    expect(hovered[1]).not.toBe(rest[1]);
  });

  it("opens a sheet at the inline end at full height, across the window when compact", async () => {
    theme("light");
    const dialog = document.createElement("dialog");
    dialog.className = "cp-dialog";
    dialog.dataset["variant"] = "sheet";
    dialog.style.transition = "none";
    document.body.append(dialog);
    dialog.showModal();
    const rect = () => dialog.getBoundingClientRect();
    expect([rect().right, rect().width, rect().top, rect().height]).toEqual([
      innerWidth,
      416,
      0,
      innerHeight,
    ]);
    root.dir = "rtl";
    expect(rect().left).toBe(0);
    root.removeAttribute("dir");
    await page.viewport(375, 700);
    expect(rect().width).toBe(375);
    dialog.close();
  });

  it("mirrors a drawing that points along the text in a right-to-left context", () => {
    theme("light");
    const el = build(
      '<span class="cp-icon" data-cp-icon="arrow-right"></span><span class="cp-icon" data-cp-icon="chevron-up"></span>',
    );
    el.dir = "rtl";
    const [along, up] = [...el.querySelectorAll("span")].map((i) => getComputedStyle(i).transform);
    expect(along).toBe("matrix(-1, 0, 0, 1, 0, 0)");
    expect(up).toBe("none");
  });

  it("borders an invalid field in the danger colour", () => {
    theme("light");
    const el = build('<input class="cp-input"><input class="cp-input" aria-invalid="true">');
    const [valid, invalid] = [...el.querySelectorAll("input")].map(
      (i) => getComputedStyle(i).borderTopColor,
    );
    expect(invalid).not.toBe(valid);
  });

  it.skipIf(!emulates)("borders the current destination in forced colours", async () => {
    theme("light");
    const el = build('<a class="cp-nav-item" href="#" aria-current="page">Library</a>');
    await media("forced-colors", "active");
    expect(getComputedStyle(el.firstElementChild as Element).borderTopWidth).toBe("1px");
  });

  it("keeps the page inside a 320px window with a wide table and its hidden actions label", async () => {
    theme("light");
    await page.viewport(320, 700);
    build(
      '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th><th>Your copy</th>' +
        '<th data-col="actions"><span class="cp-visually-hidden">Actions</span></th></tr></thead>' +
        '<tbody><tr><td>A very long title that keeps going</td><td class="cp-mono">Some.Release.Name.1080p.BluRay.x265</td>' +
        '<td data-col="actions"><button class="cp-button" type="button">Grab</button></td></tr></tbody></table></div>',
    );
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth,
    );
  });

  it("sizes a lone row action to its words, not to its column", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><tbody>' +
        '<tr><td data-col="actions"><button class="cp-button" type="button">Grab</button></td></tr>' +
        '<tr><td data-col="actions"><button class="cp-button" type="button">Search again</button></td></tr>' +
        "</tbody></table>",
    );
    const [a, b] = [...el.querySelectorAll("button")].map((x) => x.getBoundingClientRect().width);
    expect(a).toBeLessThan(b as number);
  });
});

describe("css/system.css buttons and arrangements", () => {
  for (const t of ["light", "dark"] as const) {
    it(`writes a confirmed button's done words at 4.5:1 on its green in ${t}`, () => {
      theme(t);
      const el = build(
        '<button class="cp-button" data-variant="primary" data-cp-confirm="glide" data-async-status="success" type="button"><span class="cp-roll">Saved</span></button>',
      );
      const b = el.querySelector("button") as HTMLElement;
      b.style.transition = "none";
      const cs = getComputedStyle(b);
      expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("shows a confirmed button's busy and done drawings only in their state", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" data-cp-confirm="glide" type="button"><span class="cp-icon" data-cp-icon="save"></span><span class="cp-icon" data-part="busy"></span><span class="cp-icon" data-part="done"></span><span class="cp-roll">Save</span></button>',
    );
    const b = el.querySelector("button") as HTMLElement;
    const shown = () =>
      [...b.querySelectorAll(".cp-icon")].map((i) => getComputedStyle(i).display !== "none");
    expect(shown()).toEqual([true, false, false]);
    b.setAttribute("data-async-status", "busy");
    expect(shown()).toEqual([false, true, false]);
    b.setAttribute("data-async-status", "success");
    expect(shown()).toEqual([false, false, true]);
    b.setAttribute("data-async-status", "pending");
    expect(shown()).toEqual([true, false, false]);
  });

  it("keeps a turn button's own icon in sight while it is busy or done", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button"><span class="cp-icon" data-cp-icon="refresh-cw"></span>Refresh</button>',
    );
    const b = el.querySelector("button") as HTMLElement;
    const icon = b.querySelector(".cp-icon") as Element;
    for (const status of ["pending", "busy", "success"]) {
      b.setAttribute("data-async-status", status);
      expect(getComputedStyle(icon).display, status).not.toBe("none");
    }
  });

  it("flashes a done Copy in and fades it back on a confirmed button's durations", () => {
    theme("light");
    const el = build(
      '<div class="cp-code"><code>key</code><button class="cp-button cp-copy" type="button">Copy</button></div><button class="cp-button" data-cp-confirm="glide" type="button"><span class="cp-roll">Save</span></button>',
    );
    const [copy, save] = [...el.querySelectorAll("button")] as HTMLElement[];
    const fill = (b: HTMLElement | undefined): string[] => {
      const cs = getComputedStyle(b as Element);
      const props = cs.transitionProperty.split(", ");
      const times = cs.transitionDuration.split(", ");
      return ["background-color", "color"].map((p) => times[props.indexOf(p)] ?? "none");
    };
    expect(fill(copy)).toEqual(fill(save));
    expect(fill(save)).toEqual(["0.6s", "0.6s"]);
    for (const b of [copy, save]) {
      (b as HTMLElement).setAttribute("data-async-status", "success");
    }
    expect(fill(copy)).toEqual(fill(save));
    expect(fill(save)).toEqual(["0.16s", "0.16s"]);
  });

  it("keeps a confirmed delete red", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" data-tone="danger" data-cp-confirm="glide" type="button">Delete</button><button class="cp-button" data-tone="danger" data-cp-confirm="glide" data-async-status="success" type="button">Deleted</button>',
    );
    const [rest, done] = [...el.querySelectorAll("button")] as HTMLElement[];
    for (const b of [rest, done]) {
      (b as HTMLElement).style.transition = "none";
    }
    const tone = host("", { "data-tone": "danger" });
    tone.style.color = "var(--cp-danger-9)";
    expect(getComputedStyle(done as Element).backgroundColor).toBe(getComputedStyle(tone).color);
  });

  it("paints a split button as one shape, its parts clear, and grows the action over its caret while it works", () => {
    theme("light");
    const el = build(
      '<div class="cp-split" role="group"><button class="cp-button" data-variant="primary" type="button">Grab the best</button><button class="cp-button" data-variant="primary" type="button" aria-label="More grab choices"><span class="cp-icon"></span></button></div>',
    );
    const split = el.querySelector(".cp-split") as HTMLElement;
    const [main, caret] = [...split.querySelectorAll("button")] as HTMLElement[];
    for (const n of [split, main, caret]) {
      (n as HTMLElement).style.transition = "none";
    }
    const accent = host("");
    accent.style.color = "var(--cp-tone-9)";
    expect(getComputedStyle(split).backgroundColor).toBe(getComputedStyle(accent).color);
    expect(getComputedStyle(main as Element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(caret as Element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const width = split.getBoundingClientRect().width;
    (main as HTMLElement).setAttribute("data-async-status", "busy");
    expect(getComputedStyle(main as Element).marginInlineEnd).toBe(
      `-${getComputedStyle(caret as Element).inlineSize}`,
    );
    expect(getComputedStyle(caret as Element).visibility).toBe("hidden");
    expect(split.getBoundingClientRect().width).toBeCloseTo(width, 0);
  });

  it("keeps a split and a group as wide as their parts inside a form's grid", () => {
    theme("light");
    const el = build(
      '<form class="cp-form" style="inline-size: 30rem"><div class="cp-split" role="group"><button class="cp-button" data-variant="primary" type="button">Grab</button><button class="cp-button" data-variant="primary" type="button" aria-label="More"><span class="cp-icon"></span></button></div><div class="cp-group" role="group"><button class="cp-button" type="button">A</button><button class="cp-button" type="button">B</button></div></form>',
    );
    for (const joined of el.querySelectorAll(".cp-split, .cp-group")) {
      const parts = [...joined.children].reduce(
        (sum, b) => sum + b.getBoundingClientRect().width,
        0,
      );
      expect(joined.getBoundingClientRect().width).toBeCloseTo(parts, 0);
    }
  });

  /** Every word laid out first, so no face a cycle needs loads during it
   *  and moves the row by itself. */
  const fontsIn = async (words: string) => {
    theme("light");
    build(`<span class="cp-button">${words}</span>`).getBoundingClientRect();
    await vi.waitFor(() => {
      expect(document.fonts.status).toBe("loaded");
    });
  };

  const faces = (lead: boolean, words: string) =>
    `<button class="cp-button" data-variant="primary" type="button">${lead ? '<span class="cp-icon"></span>' : ""}<span class="cp-icon" data-part="busy"></span><span class="cp-icon" data-part="done"></span><span class="cp-roll">${words}</span></button>`;

  /** Resolves once every animation and transition in `el` has played out,
   *  on the real clock while the cycle's timers are faked. The spinner's
   *  turns are left running: a turn moves nothing the width reads. */
  const played = async (el: Element) => {
    await new Promise(requestAnimationFrame);
    await Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((a) => !(a instanceof CSSAnimation && a.animationName === "cp-spin"))
        .map((a) => a.finished.catch(() => undefined)),
    );
    await new Promise(requestAnimationFrame);
  };

  /** Runs `button`'s cycle `cycles` times, letting each state's motion play
   *  out, and returns every frame's reading of `read`. */
  const everyFrame = async (
    button: HTMLButtonElement,
    read: () => string,
    more: { width?: "fixed"; cycles?: number } = {},
  ) => {
    const c = enhanceConfirm(button, {
      busy: "Grabbing…",
      done: "Grabbed",
      ...(more.width === undefined ? {} : { width: more.width }),
    });
    const seen = new Set<string>();
    let sampling = true;
    const sample = () => {
      seen.add(read());
      if (sampling) {
        requestAnimationFrame(sample);
      }
    };
    sample();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    for (let i = 0; i < (more.cycles ?? 1); i++) {
      const run = c.run(() => new Promise((r) => setTimeout(r, ASYNC_TIMING.busyDelay + 100)));
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
      expect(button.getAttribute("data-async-status")).toBe("busy");
      await played(button);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyMin);
      await run;
      expect(button.getAttribute("data-async-status")).toBe("success");
      await played(button);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.successHold);
      await played(button);
    }
    vi.useRealTimers();
    sampling = false;
    expect(button.hasAttribute("data-async-status")).toBe(false);
    return seen;
  };

  const box = (e: Element) => {
    const r = e.getBoundingClientRect();
    return `${r.left.toFixed(1)} ${r.width.toFixed(1)}`;
  };

  for (const motion of ["allowed", "reduced"] as const) {
    for (const lead of [true, false]) {
      it.skipIf(motion === "reduced" && !emulates)(
        `holds a fixed button's width and what follows it at every frame of a cycle, ${lead ? "with" : "without"} an icon at rest, motion ${motion}`,
        async () => {
          if (motion === "reduced") {
            await media("prefers-reduced-motion", "reduce");
          }
          await fontsIn("Grab Grabbing… Grabbed Small");
          const el = build(
            `<div style="display: flex; gap: 8px">${faces(lead, "Grab")}<button class="cp-button" type="button">Small</button></div>`,
          );
          const [b, next] = [...el.querySelectorAll("button")] as [HTMLButtonElement, HTMLElement];
          const seen = await everyFrame(b, () => `${box(b)} | ${box(next)}`, { width: "fixed" });
          expect([...seen], [...seen].join(" / ")).toHaveLength(1);
        },
      );
    }
  }

  // Exact, unrounded readings: a width that drifts by Gecko's 1/60px app unit
  // still moves what follows the button.
  for (const [rest, busy, fails, icon] of [
    ["Download", "Downloading…", false, true],
    ["Grab", "Grabbing…", false, true],
    ["Save", "Saving…", false, true],
    ["Download", "Downloading…", true, true],
    ["Grab", "Grabbing…", false, false],
    ["Show all 5 running", "Loading…", false, false],
    ["Show all 5 running", "Loading…", false, true],
  ] as const) {
    it(`holds a small fixed ${rest} button ${icon ? "with" : "without"} an icon at one exact width at rest, its face centred, while ${busy} and ${fails ? "back on Retry after a failure" : "back at rest"}`, async () => {
      await fontsIn(`${rest} ${busy} Retry`);
      const b = build(
        `<button class="cp-button" data-size="sm" type="button">${icon ? '<span class="cp-icon" data-cp-icon="download"></span>' : ""}<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy"></span><span class="cp-roll">${rest}</span></button>`,
      ).querySelector("button") as HTMLButtonElement;
      const c = enhanceConfirm(b, { busy, done: false, width: "fixed" });
      const inner = b.getBoundingClientRect();
      const first = (
        b.querySelector(":scope > .cp-icon:not([data-part]), :scope > .cp-roll") as Element
      ).getBoundingClientRect().left;
      const trail = (b.querySelector(".cp-roll") as Element).getBoundingClientRect().right;
      expect(first - inner.left).toBeCloseTo(inner.right - trail, 0);
      const seen = new Map<string, string>();
      let sampling = true;
      const sample = () => {
        const words =
          b.getAttribute("data-async-status") ??
          (b.querySelector(".cp-roll") as Element).textContent;
        seen.set(String(b.getBoundingClientRect().width), words);
        if (sampling) {
          requestAnimationFrame(sample);
        }
      };
      sample();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const run = c
        .run(async () => {
          await new Promise((r) => setTimeout(r, ASYNC_TIMING.busyDelay + 150));
          if (fails) {
            c.setRest("Retry");
            throw new Error("failed");
          }
        })
        .catch(() => undefined);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
      expect(b.getAttribute("data-async-status")).toBe("busy");
      await played(b);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyMin);
      await run;
      vi.useRealTimers();
      // The old words leave the roll when its slide's finished promise
      // resolves, in a rendering update a loaded host can run after a timer.
      await played(b);
      const words = b.querySelector(".cp-roll") as Element;
      sampling = false;
      expect(b.hasAttribute("data-async-status")).toBe(false);
      expect(words.textContent).toBe(fails ? "Retry" : rest);
      expect([...seen.entries()], JSON.stringify([...seen.entries()])).toHaveLength(1);
    });
  }

  it("never moves a table's other columns while a row's Grab confirms in its actions cell", async () => {
    await fontsIn("Grab Grabbing… Grabbed Not the best 33.0 GB");
    const el = build(
      `<table class="cp-table"><tbody><tr><td>Delicious in Dungeon</td><td>Not the best</td><td data-col="num">33.0 GB</td><td data-col="actions">${faces(true, "Grab")}</td></tr></tbody></table>`,
    );
    const [, verdict, size] = [...el.querySelectorAll("td")] as HTMLElement[];
    const b = el.querySelector("button") as HTMLButtonElement;
    const seen = await everyFrame(
      b,
      () => `${box(verdict as Element)} | ${box(size as Element)} | ${box(b)}`,
    );
    expect([...seen], [...seen].join(" / ")).toHaveLength(1);
    expect(b.dataset["cpConfirm"]).toBe("fixed");
  });

  it("holds an icon-only fixed button at its icon's width through a cycle and across 44rem both ways", async () => {
    await fontsIn("Grab Grabbing… Grabbed");
    const el = build(
      `<style>@container (width < 44rem) { .t-narrow .cp-button > .cp-roll { display: none; } }</style><div class="t-narrow" style="container-type: inline-size; inline-size: 48rem"><span data-col="actions">${faces(true, "Grab")}</span></div>`,
    );
    const box = el.querySelector(".t-narrow") as HTMLElement;
    const b = el.querySelector("button") as HTMLButtonElement;
    const iconOnly = () => {
      const cs = getComputedStyle(b);
      const icon = b.querySelector(".cp-icon") as Element;
      return (
        Number.parseFloat(getComputedStyle(icon).inlineSize) +
        ["paddingInlineStart", "paddingInlineEnd", "borderInlineStartWidth", "borderInlineEndWidth"]
          .map((k) => Number.parseFloat(cs[k as "paddingInlineStart"]))
          .reduce((a, v) => a + v, 0)
      );
    };
    box.style.inlineSize = "40rem";
    const widths = await everyFrame(b, () => b.getBoundingClientRect().width.toFixed(1));
    expect([...widths], [...widths].join(" / ")).toHaveLength(1);
    const narrow = b.getBoundingClientRect().width;
    expect(narrow).toBeCloseTo(iconOnly(), 0);
    box.style.inlineSize = "48rem";
    const wide = b.getBoundingClientRect().width;
    expect(wide).toBeGreaterThan(narrow + 40);
    box.style.inlineSize = "40rem";
    expect(b.getBoundingClientRect().width).toBeCloseTo(narrow, 1);
    box.style.inlineSize = "48rem";
    expect(b.getBoundingClientRect().width).toBeCloseTo(wide, 1);
  });

  /** The widest of a fixed button's faces, icon and gap included, from
   *  words laid out in its own font. */
  const widestFace = (b: HTMLElement, faces: [string, boolean][]) => {
    const icon = Number.parseFloat(
      getComputedStyle(b.querySelector(".cp-icon") as Element).inlineSize,
    );
    const gap = Number.parseFloat(
      getComputedStyle(
        build('<button class="cp-button" type="button">A</button>').firstElementChild as Element,
      ).columnGap,
    );
    const probe = document.createElement("span");
    probe.style.whiteSpace = "nowrap";
    b.append(probe);
    const widths = faces.map(([words, lead]) => {
      probe.textContent = words;
      return probe.getBoundingClientRect().width + (lead ? icon + gap : 0);
    });
    probe.remove();
    return Math.max(...widths);
  };

  for (const outer of ["its own width", "a 40rem form"] as const) {
    it(`keeps a split as wide as its widest face and its caret through cycles, inside ${outer}`, async () => {
      await fontsIn("Grab the best Grabbing… Grabbed");
      const el = build(
        `<div class="cp-form"${outer === "a 40rem form" ? ' style="inline-size: 40rem"' : ""}><div class="cp-split" role="group">${faces(true, "Grab the best")}<button class="cp-button" data-variant="primary" type="button" aria-label="More ways to grab"><span class="cp-icon"></span></button></div></div>`,
      );
      const split = el.querySelector(".cp-split") as HTMLElement;
      const [main, caret] = [...split.querySelectorAll("button")] as [
        HTMLButtonElement,
        HTMLElement,
      ];
      const cs = getComputedStyle(main);
      const frame = [
        "paddingInlineStart",
        "paddingInlineEnd",
        "borderInlineStartWidth",
        "borderInlineEndWidth",
      ].reduce((sum, k) => sum + Number.parseFloat(cs[k as "paddingInlineStart"]), 0);
      const want =
        widestFace(main, [
          ["Grab the best", true],
          ["Grabbing…", true],
          ["Grabbed", true],
        ]) +
        frame +
        caret.getBoundingClientRect().width;
      const widths = await everyFrame(main, () => split.getBoundingClientRect().width.toFixed(1), {
        cycles: 2,
      });
      expect([...widths], [...widths].join(" / ")).toHaveLength(1);
      expect(split.getBoundingClientRect().width).toBeCloseTo(want, 0);
    });
  }

  // WCAG 2.4.13: a ring of the split's own fill on the seam shows nothing,
  // so the whole split rings outside its shape and the part inside it.
  for (const part of ["main action", "caret"] as const) {
    it(`rings a split around its shape and marks the focused ${part} at 3:1 on its fill`, async () => {
      theme("light");
      const el = build(
        '<button type="button">Before</button><div class="cp-split" role="group" aria-label="Grab"><button class="cp-button" data-variant="primary" type="button">Grab the best</button><button class="cp-button" data-variant="primary" type="button" aria-label="More ways to grab"><span class="cp-icon"></span></button></div>',
      );
      const split = el.querySelector(".cp-split") as HTMLElement;
      const target = split.children[part === "caret" ? 1 : 0] as HTMLElement;
      (el.firstElementChild as HTMLElement).focus();
      await userEvent.tab();
      if (part === "caret") {
        await userEvent.tab();
      }
      expect(document.activeElement).toBe(target);
      const ring = host("");
      ring.style.color = "var(--cp-focus-ring)";
      const outer = getComputedStyle(split);
      expect([outer.outlineStyle, outer.outlineWidth, outer.outlineColor]).toEqual([
        "solid",
        "2px",
        getComputedStyle(ring).color,
      ]);
      expect(Number.parseFloat(outer.outlineOffset)).toBeGreaterThanOrEqual(0);
      const inner = getComputedStyle(target);
      expect([inner.outlineStyle, inner.outlineWidth]).toEqual(["solid", "2px"]);
      expect(Number.parseFloat(inner.outlineOffset)).toBeLessThanOrEqual(-2);
      expect(contrast(inner.outlineColor, outer.backgroundColor)).toBeGreaterThanOrEqual(3);
    });
  }

  it("joins a group's buttons with one line and rounds only its outer corners", () => {
    theme("light");
    const el = build(
      '<div class="cp-group" role="group" aria-label="Zoom"><button class="cp-button" type="button">−</button><button class="cp-button" type="button">100%</button><button class="cp-button" type="button">+</button></div>',
    );
    const [a, b, c] = [...el.querySelectorAll("button")].map((n) => getComputedStyle(n));
    expect([a?.borderStartEndRadius, b?.borderStartStartRadius, c?.borderStartStartRadius]).toEqual(
      ["0px", "0px", "0px"],
    );
    expect(a?.borderStartStartRadius).not.toBe("0px");
    expect(c?.borderStartEndRadius).not.toBe("0px");
    expect([a?.borderInlineStartStyle, b?.borderInlineStartStyle]).toEqual(["solid", "solid"]);
    expect(b?.borderInlineStartWidth).toBe("1px");
  });

  it("colours a toggle that is on, and shows its filled drawing only then", () => {
    theme("light");
    const el = build(
      '<button class="cp-button cp-toggle" data-variant="quiet" data-kind="pin" aria-pressed="false" aria-label="Pin" type="button"><span class="cp-icon"></span><span class="cp-icon" data-part="on"></span></button>',
    );
    const b = el.querySelector("button") as HTMLElement;
    b.style.transition = "none";
    const shown = () =>
      [...b.querySelectorAll(".cp-icon")].map((i) => getComputedStyle(i).display !== "none");
    expect(shown()).toEqual([true, false]);
    const off = getComputedStyle(b).color;
    b.setAttribute("aria-pressed", "true");
    expect(shown()).toEqual([false, true]);
    const accent = host("");
    accent.style.color = "var(--cp-accent)";
    expect(getComputedStyle(b.querySelector('[data-part="on"]') as Element).backgroundColor).toBe(
      getComputedStyle(accent).color,
    );
    expect(getComputedStyle(b).color).not.toBe(off);
  });

  const toggle = (attrs: string, words = "") =>
    `<button class="cp-button cp-toggle" data-variant="quiet" ${attrs} aria-pressed="true" type="button"><span class="cp-icon"></span><span class="cp-icon" data-part="on"></span>${words}</button>`;
  const colourOf = (value: string): string => {
    const probe = host("");
    probe.style.color = value;
    return getComputedStyle(probe).color;
  };
  // A toggle that is on: its drawing's colour, its words' colour, and the
  // motion each change plays as [name, duration].
  const looks = (b: HTMLElement) => {
    const icon = b.querySelector('[data-part="on"]') as HTMLElement;
    const motion = (way: "on" | "off") => {
      b.dataset["cpToggled"] = way;
      const s = getComputedStyle(icon);
      return [s.animationName, s.animationDuration];
    };
    const look = {
      drawing: getComputedStyle(icon).backgroundColor,
      words: getComputedStyle(b).color,
      on: motion("on"),
      off: motion("off"),
    };
    delete b.dataset["cpToggled"];
    return look;
  };

  it("makes each kind a preset of a tone and a motion", () => {
    theme("light");
    const el = build(
      `<p>${toggle('data-kind="pin"')}${toggle('data-tone="accent" data-motion="drop"')}</p>` +
        `<p>${toggle('data-kind="favourite"')}${toggle('data-motion="beat"')}</p>` +
        `<p>${toggle('data-kind="theme"')}${toggle('data-motion="turn"')}</p>`,
    );
    const [pin, drop, favourite, beat, themed, turn] = [
      ...el.querySelectorAll<HTMLElement>("button"),
    ].map(looks);
    const ink = getComputedStyle(el.querySelector("p") as Element).color;
    expect(pin).toEqual({
      drawing: colourOf("var(--cp-accent)"),
      words: colourOf("var(--cp-accent-ink)"),
      on: ["cp-toggle-drop", "0.64s"],
      off: ["cp-toggle-lift", "0.36s"],
    });
    expect(drop).toEqual(pin);
    expect(favourite).toEqual({
      drawing: colourOf("oklch(62% 0.21 20deg)"),
      words: ink,
      on: ["cp-toggle-beat", "1.1s"],
      off: ["none", "0s"],
    });
    // With no tone, the on drawing alone marks the state, in the ink around it.
    expect(beat).toEqual({ ...favourite, drawing: ink });
    expect(themed).toEqual({
      drawing: ink,
      words: ink,
      on: ["cp-toggle-turn", "0.42s"],
      off: ["cp-toggle-turn", "0.42s"],
    });
    expect(turn).toEqual(themed);
  });

  it("lets a toggle's own tone and motion win over its kind's preset", () => {
    theme("light");
    const el = build(
      `<p>${toggle('data-kind="pin" data-tone="danger" data-motion="beat"')}${toggle('data-kind="favourite" data-motion="drop"')}</p>`,
    );
    const [pin, favourite] = [...el.querySelectorAll<HTMLElement>("button")].map(looks);
    expect(pin).toEqual({
      drawing: colourOf("var(--cp-danger-9)"),
      words: colourOf("var(--cp-danger-11)"),
      on: ["cp-toggle-beat", "1.1s"],
      off: ["none", "0s"],
    });
    expect(favourite).toEqual({
      drawing: colourOf("oklch(62% 0.21 20deg)"),
      words: getComputedStyle(el.querySelector("p") as Element).color,
      on: ["cp-toggle-drop", "0.64s"],
      off: ["cp-toggle-lift", "0.36s"],
    });
  });

  for (const t of ["light", "dark"] as const) {
    it(`gives a toned toggle's words 4.5:1 and its drawing 3:1 on the page and a raised surface, ${t}`, () => {
      theme(t);
      const tones = ["accent", "neutral", "danger", "warning", "success"];
      const el = build(tones.map((tone) => toggle(`data-tone="${tone}"`, "Watch")).join(""));
      const surfaces = ["--cp-surface-page", "--cp-surface-raised"].map((s) => {
        const probe = host("");
        probe.style.backgroundColor = `var(${s})`;
        return getComputedStyle(probe).backgroundColor;
      });
      const low = [...el.querySelectorAll<HTMLElement>("button")].flatMap((b, i) => {
        const { drawing, words } = looks(b);
        return surfaces.flatMap((s, j) => [
          ...(contrast(words, s) < 4.5 ? [`${tones[i] ?? ""} words on surface ${String(j)}`] : []),
          ...(contrast(drawing, s) < 3
            ? [`${tones[i] ?? ""} drawing on surface ${String(j)}`]
            : []),
        ]);
      });
      expect(low).toEqual([]);
    });
  }

  const hovered = async (markup: string) => {
    theme("light");
    const el = build(markup);
    const b = el.querySelector("button") as HTMLElement;
    const icon = b.querySelector(".cp-icon") as HTMLElement;
    icon.style.transition = "none";
    b.style.transition = "none";
    b.setAttribute("aria-pressed", "false");
    await userEvent.hover(b, { force: true });
    const s = getComputedStyle(icon);
    const look = {
      lift: s.translate,
      drawing: s.backgroundColor,
      words: getComputedStyle(b).color,
    };
    await userEvent.unhover(b, { force: true });
    return look;
  };

  it("hints at each motion under a mouse: drop lifts the drawing, beat tints it", async () => {
    const quiet = await hovered(toggle(""));
    expect(quiet).toEqual({ lift: "none", drawing: quiet.words, words: colourOf("var(--cp-ink)") });
    const drop = await hovered(toggle('data-motion="drop" data-tone="accent"'));
    expect(drop).toEqual({ ...quiet, lift: "0px -2px" });
    const beat = await hovered(toggle('data-kind="favourite"'));
    expect(beat).toEqual({ ...quiet, drawing: colourOf("oklch(62% 0.21 20deg)") });
    expect(await hovered(toggle('data-kind="theme"'))).toEqual(quiet);
  });

  it("keeps the header's ink on a hovered toggle's words while beat tints its drawing", async () => {
    const look = await hovered(
      `<header class="cp-header">${toggle('data-motion="beat" data-tone="accent"')}</header>`,
    );
    const header = document.querySelector(".cp-header") as Element;
    expect(look.words).toBe(getComputedStyle(header).color);
    expect(look.drawing).toBe(colourOf("var(--cp-accent)"));
  });

  it.skipIf(!emulates)("plays no motion and lifts nothing under reduced motion", async () => {
    await media("prefers-reduced-motion", "reduce");
    expect((await hovered(toggle('data-kind="pin"'))).lift).toBe("none");
    const el = build(toggle('data-kind="pin"') + toggle('data-kind="theme"'));
    expect([...el.querySelectorAll<HTMLElement>("button")].map((b) => looks(b).on[0])).toEqual([
      "none",
      "none",
    ]);
  });

  it.skipIf(!emulates)(
    "keeps the system's ink on a toggle's drawing in forced colours",
    async () => {
      await media("forced-colors", "active");
      theme("light");
      const el = build(toggle('data-tone="danger"', "Watch"));
      const { drawing, words } = looks(el.querySelector("button") as HTMLElement);
      expect(drawing).toBe(words);
    },
  );

  it("makes an icon segmented choice's segments square", () => {
    theme("light");
    const el = build(
      '<div class="cp-segmented" data-variant="icons" role="radiogroup" aria-label="View"><label><input type="radio" name="v" aria-label="List" checked><span class="cp-icon"></span></label><label><input type="radio" name="v" aria-label="Grid"><span class="cp-icon"></span></label></div>',
    );
    const box = (el.querySelector("label") as HTMLElement).getBoundingClientRect();
    expect(box.width).toBeCloseTo(box.height, 0);
  });

  it("lifts a drop zone's icon over a medium move, and holds it still under reduced motion", async () => {
    theme("light");
    const lift = () => {
      const el = build(
        '<label class="cp-drop"><span class="cp-icon" aria-hidden="true"></span><strong>Drop files here</strong><input type="file"></label>',
      );
      const zone = el.querySelector(".cp-drop") as HTMLElement;
      const icon = zone.querySelector(".cp-icon") as HTMLElement;
      void getComputedStyle(icon).translate;
      const rest = getComputedStyle(zone).borderTopColor;
      zone.toggleAttribute("data-cp-over", true);
      const moves = icon
        .getAnimations()
        .filter((a) => a instanceof CSSTransition && a.transitionProperty === "translate");
      const timing = moves.map((a) => a.effect?.getTiming().duration);
      for (const a of moves) {
        a.finish();
      }
      const look = {
        timing,
        translate: getComputedStyle(icon).translate,
        edged: getComputedStyle(zone).borderTopColor !== rest,
      };
      el.remove();
      return look;
    };
    expect(lift()).toEqual({ timing: [240], translate: "0px -4px", edged: true });
    await reduceMotion();
    expect(lift()).toEqual({ timing: [], translate: "none", edged: true });
  });

  it("shakes a chip added again, and rings it once, still, under reduced motion", async () => {
    theme("light");
    const again = () => {
      const el = build(
        '<div class="cp-tokens"><span class="cp-token" data-value="a"><span>a</span><button type="button" aria-label="Remove a"></button></span><input aria-label="Tags"></div>',
      );
      const chip = el.querySelector(".cp-token") as HTMLElement;
      const rest = getComputedStyle(chip).outlineStyle;
      chip.toggleAttribute("data-cp-again", true);
      const run = chip
        .getAnimations()
        .find(
          (a): a is CSSAnimation => a instanceof CSSAnimation && a.animationName !== "cp-token-in",
        );
      run?.pause();
      if (run !== undefined) {
        run.currentTime = 190;
      }
      const moved = (run?.effect as KeyframeEffect | undefined)
        ?.getKeyframes()
        .some((k) => ["translate", "transform", "rotate", "scale"].some((p) => p in k));
      const seen = {
        name: run?.animationName,
        duration: run?.effect?.getTiming().duration,
        moved,
        rest,
        mid: [getComputedStyle(chip).outlineStyle, parseFloat(getComputedStyle(chip).outlineWidth)],
      };
      el.remove();
      return seen;
    };
    expect(again()).toMatchObject({ name: "cp-token-again", duration: 380, moved: true });
    await reduceMotion();
    const still = again();
    expect(still).toMatchObject({ duration: 380, moved: false, rest: "none", mid: ["solid", 2] });
  });

  it("wraps a cluster, stacks a side column once the rest would be narrow, and fits a grid's columns to its box", () => {
    theme("light");
    const el = build(
      '<div class="cp-cluster"><span>one</span><span>two</span></div>' +
        '<div class="cp-side-main"><div>side</div><div>main</div></div>' +
        '<div class="cp-grid"><div>a</div><div>b</div><div>c</div></div>',
    );
    const [cluster, side, grid] = [...el.children] as HTMLElement[];
    expect(getComputedStyle(cluster as Element).flexWrap).toBe("wrap");
    (side as HTMLElement).style.inlineSize = "900px";
    const [s1, m1] = [...(side as HTMLElement).children].map((c) => c.getBoundingClientRect());
    expect(s1?.top).toBe(m1?.top);
    (side as HTMLElement).style.inlineSize = "400px";
    const [s2, m2] = [...(side as HTMLElement).children].map((c) => c.getBoundingClientRect());
    expect(m2?.top).toBeGreaterThan(s2?.top ?? 0);
    // With the side at the end the last child is the narrow one, below in turn.
    (side as HTMLElement).dataset["side"] = "end";
    const [m3, s3] = [...(side as HTMLElement).children].map((c) => c.getBoundingClientRect());
    expect(s3?.top).toBeGreaterThan(m3?.top ?? 0);
    (side as HTMLElement).style.inlineSize = "900px";
    const [m4, s4] = [...(side as HTMLElement).children].map((c) => c.getBoundingClientRect());
    expect([s4?.top, s4?.width]).toEqual([m4?.top, s1?.width]);
    expect(m4?.width).toBe(m1?.width);
    // 14rem columns and 12px gaps: four fit in 1000px (932px), three in 900px.
    (grid as HTMLElement).style.inlineSize = "1000px";
    expect(getComputedStyle(grid as Element).gridTemplateColumns.split(" ")).toHaveLength(4);
    (grid as HTMLElement).style.inlineSize = "900px";
    expect(getComputedStyle(grid as Element).gridTemplateColumns.split(" ")).toHaveLength(3);
    (grid as HTMLElement).style.inlineSize = "300px";
    expect(getComputedStyle(grid as Element).gridTemplateColumns.split(" ")).toHaveLength(1);
  });

  it("gives a docked list-and-detail two columns, and a native dialog the overlay surface", () => {
    theme("light");
    const el = build(
      '<div class="cp-list-detail"><ul><li>a</li></ul><section class="cp-detail"><header><h2>A</h2></header></section></div>',
    );
    const ld = el.firstElementChild as HTMLElement;
    ld.style.inlineSize = "1000px";
    expect(getComputedStyle(ld).gridTemplateColumns.split(" ")).toHaveLength(1);
    ld.setAttribute("data-cp-docked", "");
    expect(getComputedStyle(ld).gridTemplateColumns.split(" ")).toHaveLength(2);
    const dialog = document.createElement("dialog");
    dialog.className = "cp-dialog";
    hosts.push(dialog as unknown as HTMLElement);
    document.body.append(dialog);
    const overlay = host("");
    overlay.style.color = "var(--cp-surface-overlay)";
    expect(getComputedStyle(dialog).backgroundColor).toBe(getComputedStyle(overlay).color);
  });
});

describe("css/system.css overlays", () => {
  afterEach(() => {
    for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
      p.hidePopover();
    }
  });

  it("places a popover under the button its anchor names, and flips it above near the window's foot", async () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button" id="opener">Actions</button>' +
        '<div class="cp-popover cp-menu" popover id="pop" role="menu"><button class="cp-list-row" role="menuitem" type="button">Edit</button></div>',
    );
    const b = el.querySelector("#opener") as HTMLElement;
    const pop = el.querySelector("#pop") as HTMLElement;
    pop.style.transition = "none";
    b.style.setProperty("anchor-name", "--t-opener");
    pop.style.setProperty("position-anchor", "--t-opener");
    pop.showPopover();
    const below = b.getBoundingClientRect();
    expect(pop.getBoundingClientRect().top).toBeGreaterThanOrEqual(below.bottom);
    pop.hidePopover();
    b.style.position = "fixed";
    b.style.bottom = "4px";
    pop.showPopover();
    await new Promise((r) => requestAnimationFrame(r));
    expect(pop.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      b.getBoundingClientRect().top + 1,
    );
  });

  // 320 by 256 CSS px is a 1280 by 1024 window at 400%: a panel fits neither
  // under nor over a button there, and from a button at the line's end it is
  // wider than the room to the window's edge.
  it.each([
    ["panel", "start"],
    ["panel", "end"],
    ["select", "start"],
    ["select", "end"],
  ])(
    "keeps a %s popover inside a short window and off its button at the line's %s, scrolling what does not fit",
    async (kind, side) => {
      await page.viewport(320, 256);
      theme("light");
      const rows = Array.from({ length: 10 }, (_, i) => `<p>Row ${String(i + 1)}</p>`).join("");
      const body =
        kind === "panel"
          ? `<div class="cp-popover" data-variant="panel" popover id="pop">${rows}</div>`
          : `<div class="cp-popover cp-select-panel" data-variant="panel" popover id="pop"><form><input class="cp-input"><ul role="listbox">${rows}</ul></form></div>`;
      const el = build(
        `<div style="padding-block-start: 96px; text-align: ${side}"><button class="cp-button" type="button" id="opener">Filters</button></div>${body}`,
      );
      const b = el.querySelector("#opener") as HTMLElement;
      const pop = el.querySelector("#pop") as HTMLElement;
      pop.style.transition = "none";
      b.style.setProperty("anchor-name", "--t-short");
      pop.style.setProperty("position-anchor", "--t-short");
      pop.showPopover();
      await new Promise((r) => requestAnimationFrame(r));
      const p = pop.getBoundingClientRect();
      const o = b.getBoundingClientRect();
      expect([Math.round(p.top) >= 0, Math.round(p.bottom) <= innerHeight]).toEqual([true, true]);
      expect(p.bottom <= o.top + 0.5 || p.top >= o.bottom - 0.5).toBe(true);
      expect(pop.scrollHeight).toBeGreaterThan(pop.clientHeight);
    },
  );

  it("turns a checked menu item's box into an accent circle and shows a radio item's tick only when checked", () => {
    theme("light");
    const el = build(
      '<div class="cp-menu" role="menu"><button class="cp-list-row" role="menuitemcheckbox" aria-checked="true" type="button"><span class="cp-checkbox" aria-hidden="true"></span>Posters</button>' +
        '<button class="cp-list-row" role="menuitemradio" aria-checked="false" type="button">By name</button></div>',
    );
    const [check, radio] = [...el.querySelectorAll("button")] as HTMLElement[];
    const box = getComputedStyle(check?.querySelector("span.cp-checkbox") as Element);
    // Only the box shows the check: the row takes no wash.
    expect(getComputedStyle(check as Element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(check as Element, "::before").content).toBe("none");
    const accent = host("");
    accent.style.color = "var(--cp-accent)";
    expect(box.borderRadius).toBe("50%");
    expect(box.backgroundColor).toBe(getComputedStyle(accent).color);
    expect(getComputedStyle(radio as Element, "::after").visibility).toBe("hidden");
    (radio as HTMLElement).setAttribute("aria-checked", "true");
    expect(getComputedStyle(radio as Element, "::after").visibility).toBe("visible");
    // The tick is the check icon at an icon's size, 18px.
    expect(getComputedStyle(radio as Element, "::after").width).toBe("18px");
  });

  const pressedCheckItem = (): Element =>
    build(
      '<div class="cp-menu" role="menu"><button class="cp-list-row" role="menuitemcheckbox" aria-checked="true" type="button" data-cp-pressed=""><span class="cp-checkbox" aria-hidden="true"></span>Posters</button></div>',
    ).querySelector("span.cp-checkbox") as Element;

  it("shrinks a pressed menu item's box as a checkbox's", () => {
    theme("light");
    const box = getComputedStyle(pressedCheckItem());
    // Firefox keeps the scale as a float32.
    expect(Number(box.scale)).toBeCloseTo(0.88, 6);
    expect(box.rotate).toBe("90deg");
  });

  it.skipIf(!emulates)(
    "neither turns nor shrinks a menu item's box under reduced motion",
    async () => {
      theme("light");
      const item = pressedCheckItem();
      await media("prefers-reduced-motion", "reduce");
      for (const a of document.getAnimations()) {
        a.finish();
      }
      expect(getComputedStyle(item).scale).toBe("none");
      expect(getComputedStyle(item).rotate).toBe("none");
    },
  );

  it("checks a select panel option with the form checkbox's box, and no wash", () => {
    theme("light");
    const el = build(
      '<div class="cp-select-panel"><ul role="listbox"><li class="cp-list-row" role="option" aria-selected="false"><span class="cp-checkbox" aria-hidden="true"></span>Watch next</li>' +
        '<li class="cp-list-row" role="option" aria-selected="true"><span class="cp-checkbox" aria-hidden="true"></span>Rewatch</li></ul></div>',
    );
    const [off, on] = [...el.querySelectorAll<HTMLElement>("li > span.cp-checkbox")] as [
      HTMLElement,
      HTMLElement,
    ];
    expect(getComputedStyle(off).borderRadius).toBe("30%");
    expect(getComputedStyle(off, "::before").clipPath).toBe("inset(0px 100% 0px 0px)");
    const accent = host("");
    accent.style.color = "var(--cp-accent)";
    expect(getComputedStyle(on).borderRadius).toBe("50%");
    expect(getComputedStyle(on).backgroundColor).toBe(getComputedStyle(accent).color);
    expect(getComputedStyle(on.parentElement as Element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // A form checkbox is the same box at the same size.
    const form = build('<input class="cp-checkbox" type="checkbox">').firstElementChild as Element;
    expect(getComputedStyle(on).width).toBe(getComputedStyle(form).width);
  });

  it("shrinks a select panel option's box while data-cp-pressed marks it", () => {
    theme("light");
    const [rest, pressed] = [
      ...build(
        '<div class="cp-select-panel"><ul role="listbox"><li class="cp-list-row" role="option" aria-selected="false"><span class="cp-checkbox" aria-hidden="true"></span>Watch next</li>' +
          '<li class="cp-list-row" role="option" aria-selected="false" data-cp-pressed=""><span class="cp-checkbox" aria-hidden="true"></span>Rewatch</li></ul></div>',
      ).querySelectorAll<HTMLElement>("li > span.cp-checkbox"),
    ] as [HTMLElement, HTMLElement];
    expect(getComputedStyle(rest).scale).toBe("none");
    // Firefox keeps the scale as a float32.
    expect(Number(getComputedStyle(pressed).scale)).toBeCloseTo(0.88, 6);
  });

  it.skipIf(!emulates)(
    "holds a pressed select panel option's box still under reduced motion",
    async () => {
      theme("light");
      const option = build(
        '<div class="cp-select-panel"><ul role="listbox"><li class="cp-list-row" role="option" aria-selected="false" data-cp-pressed=""><span class="cp-checkbox" aria-hidden="true"></span>Rewatch</li></ul></div>',
      ).querySelector("li > span.cp-checkbox") as HTMLElement;
      await media("prefers-reduced-motion", "reduce");
      for (const a of document.getAnimations()) {
        a.finish();
      }
      expect(getComputedStyle(option).scale).toBe("none");
    },
  );

  it.each([
    ["a small confirmation", "cp-popconfirm", "<p>Remove it?</p>", "256px", "12px 16px", "12px"],
    ["a select panel", "cp-select-panel", "<input>", "288px", "8px", "8px"],
    ["a plain panel", "", "<input>", "288px", "16px", "12px"],
  ])(
    "draws %s on the panel's box, only while open, its form at the panel's gap",
    (_, cls, part, width, padding, gap) => {
      theme("light");
      const el = build(
        `<div class="cp-popover ${cls}" data-variant="panel" popover><form>${part}</form></div>`,
      );
      const pop = el.querySelector<HTMLElement>("[popover]") as HTMLElement;
      pop.style.transition = "none";
      expect(getComputedStyle(pop).display).toBe("none");
      pop.showPopover();
      const s = getComputedStyle(pop);
      const form = getComputedStyle(pop.querySelector("form") as Element);
      expect([s.display, s.inlineSize, s.padding, s.rowGap, s.overflowY]).toEqual([
        "grid",
        width,
        padding,
        gap,
        "auto",
      ]);
      expect(s.maxBlockSize).toBe(`${String(Math.min(36 * 16, innerHeight - 5 * 16))}px`);
      expect([form.display, form.rowGap]).toEqual(["grid", gap]);
      pop.hidePopover();
    },
  );

  it("shows a trigger's filled drawing in the accent while it is on, beside its solid count", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button"><span class="cp-icon"></span><span class="cp-icon" data-part="on"></span>Filters<span class="cp-badge">2</span></button>',
    );
    const b = el.querySelector("button") as HTMLElement;
    const [off, on] = [...b.querySelectorAll<HTMLElement>(".cp-icon")] as [
      HTMLElement,
      HTMLElement,
    ];
    const shown = () => [off, on].map((i) => getComputedStyle(i).display !== "none");
    expect(shown()).toEqual([true, false]);
    b.setAttribute("data-active", "");
    expect(shown()).toEqual([false, true]);
    const accent = host("");
    accent.style.color = "var(--cp-accent)";
    const ink = host("");
    ink.style.color = "var(--cp-on-accent)";
    expect(getComputedStyle(on).color).toBe(getComputedStyle(accent).color);
    const badge = getComputedStyle(b.querySelector(".cp-badge") as Element);
    expect(badge.backgroundColor).toBe(getComputedStyle(accent).color);
    expect(badge.color).toBe(getComputedStyle(ink).color);
  });

  it("shows a pressed Show button's drawing marked on, which the trigger rule leaves to it", () => {
    theme("light");
    const el = build(
      '<div class="cp-input-wrap"><input class="cp-input" type="text"><button class="cp-button" type="button" aria-pressed="true" aria-label="Show password">' +
        '<span class="cp-icon"></span><span class="cp-icon" data-part="on"></span></button></div>',
    );
    const b = el.querySelector("button") as HTMLElement;
    const shown = () =>
      [...b.querySelectorAll(".cp-icon")].map((i) => getComputedStyle(i).display !== "none");
    expect(shown()).toEqual([false, true]);
    b.setAttribute("aria-pressed", "false");
    expect(shown()).toEqual([true, false]);
  });

  it("shows any pressed button's drawing marked on in place of the one before it, and no other", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button" aria-pressed="false"><span class="cp-icon"></span><span class="cp-icon" data-part="on"></span>Columns<span class="cp-icon"></span></button>',
    );
    const b = el.querySelector("button") as HTMLElement;
    const shown = () =>
      [...b.querySelectorAll(".cp-icon")].map((i) => getComputedStyle(i).display !== "none");
    expect(shown()).toEqual([true, false, true]);
    b.setAttribute("aria-pressed", "true");
    expect(shown()).toEqual([false, true, true]);
  });

  it.skipIf(!emulates)(
    "rounds a checked menu item's box without turning it under reduced motion",
    async () => {
      theme("light");
      // A fresh item each time, so no transition is under way when it is read.
      const box = () =>
        getComputedStyle(
          build(
            '<div class="cp-menu" role="menu"><button class="cp-list-row" role="menuitemcheckbox" aria-checked="true" type="button"><span class="cp-checkbox" aria-hidden="true"></span>Posters</button></div>',
          ).querySelector("span.cp-checkbox") as Element,
        );
      expect(box().rotate).toBe("90deg");
      await media("prefers-reduced-motion", "reduce");
      const reduced = box();
      expect([reduced.rotate, reduced.borderRadius]).toEqual(["none", "50%"]);
    },
  );

  it("opens a sheet the window's height at the inline end, and a confirmation narrower than a dialog", () => {
    theme("light");
    const sheet = document.createElement("dialog");
    sheet.className = "cp-dialog";
    sheet.dataset["variant"] = "sheet";
    sheet.style.transition = "none";
    const confirm = document.createElement("dialog");
    confirm.className = "cp-dialog";
    confirm.dataset["variant"] = "confirm";
    hosts.push(sheet as unknown as HTMLElement, confirm as unknown as HTMLElement);
    document.body.append(sheet, confirm);
    sheet.showModal();
    const r = sheet.getBoundingClientRect();
    expect(r.height).toBeCloseTo(innerHeight, 0);
    expect(r.right).toBeCloseTo(document.documentElement.clientWidth, 0);
    sheet.close();
    confirm.showModal();
    expect(confirm.getBoundingClientRect().width).toBeLessThanOrEqual(26 * 16 + 1);
    confirm.close();
  });

  it.each([
    ["dialog", 1280, 720, undefined],
    ["dialog", 375, 700, undefined],
    ["sheet", 1280, 720, "sheet"],
    ["sheet", 375, 700, "sheet"],
  ])(
    "lays out a %s framed by a div as one framed by a form, at %s by %s",
    async (_, width, height, variant) => {
      await page.viewport(width, height);
      theme("light");
      const rows = Array.from({ length: 40 }, (_, i) => `<p>Line ${String(i + 1)}</p>`).join("");
      const measure = (tag: "form" | "div") => {
        const d = document.createElement("dialog");
        d.className = "cp-dialog";
        if (variant !== undefined) {
          d.dataset["variant"] = variant;
        }
        d.style.transition = "none";
        d.innerHTML =
          `<${tag === "div" ? 'div data-part="frame"' : tag}><header><h2>New key</h2></header>` +
          `<div class="cp-dialog-body">${rows}</div>` +
          `<footer><button class="cp-button" type="button">Done</button></footer></${tag}>`;
        document.body.append(d);
        d.showModal();
        const box = (s: string) => {
          const r = (d.querySelector(s) as Element).getBoundingClientRect();
          return [r.left, r.top, r.width, r.height];
        };
        const body = d.querySelector(".cp-dialog-body") as HTMLElement;
        const look = {
          dialog: box("dialog > *"),
          header: box("header"),
          body: box(".cp-dialog-body"),
          footer: box("footer"),
          scrolls: body.scrollHeight > body.clientHeight,
          footerEnds:
            Math.round(d.querySelector("footer")!.getBoundingClientRect().bottom) ===
            Math.round((d.firstElementChild as Element).getBoundingClientRect().bottom),
        };
        d.close();
        d.remove();
        return look;
      };
      const form = measure("form");
      expect([form.scrolls, form.footerEnds]).toEqual([true, true]);
      expect(measure("div")).toEqual(form);
    },
  );

  it.each([
    [
      "groups",
      '<fieldset class="cp-choices"><label class="cp-list-row"><input type="checkbox"><span>3 files</span></label></fieldset>',
    ],
    ["facts", '<dl class="cp-facts"><dt>Key</dt><dd>ci-deploy</dd></dl>'],
  ])("sets a confirmation's %s 12px under its words", (_, under) => {
    theme("light");
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.dataset["variant"] = "confirm";
    d.innerHTML =
      '<form><div class="cp-dialog-body"><span class="cp-icon"></span><div><h2>Delete?</h2><p>Choose which.</p>' +
      under +
      "</div></div></form>";
    hosts.push(d as unknown as HTMLElement);
    document.body.append(d);
    d.showModal();
    const words = (d.querySelector("p") as Element).getBoundingClientRect();
    const list = (d.querySelector("p + *") as Element).getBoundingClientRect();
    expect(Math.round(list.top - words.bottom)).toBe(12);
    d.close();
  });

  it.skipIf(!emulates)(
    "dims a refusing dialog once in place of the shake under reduced motion",
    async () => {
      theme("light");
      const d = document.createElement("dialog");
      d.className = "cp-dialog";
      d.setAttribute("data-cp-refused", "");
      hosts.push(d as unknown as HTMLElement);
      document.body.append(d);
      expect(getComputedStyle(d).animationName).toBe("cp-refuse");
      await media("prefers-reduced-motion", "reduce");
      expect(getComputedStyle(d).animationName).toBe("cp-refuse-still");
    },
  );

  it.skipIf(!emulates)(
    "fades a sheet and a dialog on a phone in place under reduced motion",
    async () => {
      theme("light");
      const at = (attrs: Record<string, string>) => {
        const d = document.createElement("dialog");
        d.className = "cp-dialog";
        for (const [k, v] of Object.entries(attrs)) {
          d.setAttribute(k, v);
        }
        hosts.push(d as unknown as HTMLElement);
        document.body.append(d);
        const { translate, opacity } = getComputedStyle(d);
        return { translate, opacity };
      };
      const probe = host("");
      probe.style.translate = "0 0";
      const still = { translate: getComputedStyle(probe).translate, opacity: "0" };
      await media("prefers-reduced-motion", "reduce");
      expect(at({ "data-variant": "sheet" })).toEqual(still);
      expect(at({ "data-variant": "sheet", dir: "rtl" })).toEqual(still);
      await page.viewport(390, 720);
      try {
        expect(at({})).toEqual(still);
      } finally {
        await page.viewport(1280, 720);
      }
    },
  );

  it("stops the page scrolling while a modal dialog is open", () => {
    theme("light");
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    hosts.push(d as unknown as HTMLElement);
    document.body.append(d);
    expect(getComputedStyle(root).overflow).not.toBe("hidden");
    d.showModal();
    expect(getComputedStyle(root).overflow).toBe("hidden");
    d.close();
    expect(getComputedStyle(root).overflow).not.toBe("hidden");
  });

  // 320x256 is a 1280x1024 window at 400% zoom (WCAG 1.4.10 Reflow).
  it("keeps a question's footer whole in the dialog and the window at 400% zoom, its body scrolling", async () => {
    const kept: PromiseLike<unknown>[] = [];
    theme("light");
    await page.viewport(320, 256);
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
    });
    kept.push(
      ask("Revoking it signs out every machine that deploys with it. ".repeat(6), {
        title: "Revoke the deploy key?",
        confirmLabel: "Revoke",
        cancelLabel: "Keep it",
        tone: "danger",
        signal: life.signal,
      }),
    );
    const d = document.querySelector<HTMLDialogElement>("dialog.cp-dialog[open]");
    expect(d).not.toBeNull();
    await Promise.allSettled((d as HTMLDialogElement).getAnimations().map((a) => a.finished));
    const box = (d as HTMLDialogElement).getBoundingClientRect();
    const body = (d as HTMLDialogElement).querySelector(".cp-dialog-body") as HTMLElement;
    const buttons = [...(d as HTMLDialogElement).querySelectorAll("footer button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Keep it", "Revoke"]);
    for (const b of buttons) {
      const r = b.getBoundingClientRect();
      expect(r.height).toBeGreaterThanOrEqual(24);
      expect(r.top).toBeGreaterThanOrEqual(box.top);
      expect(r.bottom).toBeLessThanOrEqual(Math.min(box.bottom, innerHeight) + 0.5);
    }
    // Focus on a button below the box would scroll the box itself, cutting the body's top.
    const foot = (
      (d as HTMLDialogElement).querySelector("footer") as Element
    ).getBoundingClientRect();
    const inner = body.getBoundingClientRect();
    expect(inner.top).toBeGreaterThanOrEqual(box.top);
    expect(foot.top).toBeGreaterThanOrEqual(inner.bottom - 0.5);
    expect(foot.bottom).toBeLessThanOrEqual(Math.min(box.bottom, innerHeight) + 0.5);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    life.abort();
    await Promise.all(kept);
  });

  it("keeps a long form's footer and its focus ring inside a dialog a page caps at 12rem", async () => {
    theme("light");
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.style.transition = "none";
    d.style.maxBlockSize = "12rem";
    // Text, not fields: twelve fields left Firefox scrolling the next test's Tab by half a pixel.
    const text = "<p>Every machine that deploys with this key is signed out.</p>".repeat(12);
    d.innerHTML =
      `<form method="dialog"><header><h2>New message</h2></header><div class="cp-dialog-body">${text}</div>` +
      '<footer><button class="cp-button" type="submit">Send</button></footer></form>';
    hosts.push(d as unknown as HTMLElement);
    document.body.append(d);
    d.showModal();
    const send = d.querySelector("footer button") as HTMLButtonElement;
    // A scrolling focus can move the test frame in its host page by a fraction of a pixel.
    send.focus({ preventScroll: true });
    const s = getComputedStyle(send);
    const ring = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
    expect(ring).toBe(4);
    const box = d.getBoundingClientRect();
    const inner = box.bottom - parseFloat(getComputedStyle(d).borderBottomWidth);
    const body = d.querySelector(".cp-dialog-body") as HTMLElement;
    expect(box.height).toBeLessThanOrEqual(12 * 16 + 0.5);
    // Focus on a button below the box would scroll the box itself, cutting the header.
    expect(
      (d.querySelector("header") as Element).getBoundingClientRect().top,
    ).toBeGreaterThanOrEqual(box.top);
    expect(send.getBoundingClientRect().bottom + ring).toBeLessThanOrEqual(inner + 0.5);
    expect(
      (d.querySelector("footer") as Element).getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(inner + 0.5);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  });

  it("brings the field Tab reaches at a dialog body's fold into view with its ring", async () => {
    theme("light");
    await page.viewport(320, 256);
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.style.transition = "none";
    const fields = ["Subject", "Project", "Label", "Owner", "Due", "Notes"]
      .map(
        (name, i) =>
          `<div class="cp-field"><label class="cp-label" for="t-f${String(i)}">${name}</label><input class="cp-input" id="t-f${String(i)}"></div>`,
      )
      .join("");
    d.innerHTML =
      `<form method="dialog"><header><h2>New message</h2></header><div class="cp-dialog-body">${fields}</div>` +
      '<footer><button class="cp-button" type="submit">Send</button></footer></form>';
    hosts.push(d as unknown as HTMLElement);
    document.body.append(d);
    d.showModal();
    const body = d.querySelector(".cp-dialog-body") as HTMLElement;
    const next = d.querySelector("#t-f3") as HTMLInputElement;
    (d.querySelector("#t-f2") as HTMLInputElement).focus({ preventScroll: true });
    // Firefox scrolls to a field shown in a frame after showModal(), which would
    // move the body after the line below has placed it.
    for (let i = 0; i < 2; i++) {
      await new Promise(requestAnimationFrame);
    }
    // Its box 1px inside the fold and its ring past it: an engine scrolls only to
    // bring a box into the scrollport, less its scroll padding.
    body.scrollTop += next.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + 1;
    await userEvent.tab();
    expect(document.activeElement).toBe(next);
    const s = getComputedStyle(next);
    const ring = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
    expect(ring).toBe(4);
    await expect
      .poll(() => next.getBoundingClientRect().bottom + ring - body.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(0.5);
    expect(next.getBoundingClientRect().top - ring).toBeGreaterThanOrEqual(
      body.getBoundingClientRect().top - 0.5,
    );
  });

  it.each([
    [320, 256],
    [640, 360],
  ])("keeps a palette's actions inside it at %ix%i, scrolling the list", async (w, h) => {
    await page.viewport(w, h);
    theme("light");
    const d = document.createElement("dialog");
    d.className = "cp-dialog cp-palette";
    d.style.transition = "none";
    const options = Array.from(
      { length: 14 },
      (_, i) => `<li class="cp-list-row" role="option"><span>Action ${String(i + 1)}</span></li>`,
    ).join("");
    d.innerHTML = `<div class="cp-palette-field"><input aria-label="Search"></div><ul role="listbox" aria-label="Actions">${options}</ul>`;
    hosts.push(d as unknown as HTMLElement);
    document.body.append(d);
    d.showModal();
    const box = d.getBoundingClientRect();
    const list = d.querySelector("ul") as HTMLElement;
    expect(Math.round(box.bottom)).toBeLessThanOrEqual(innerHeight);
    expect(list.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    list.scrollTop = list.scrollHeight;
    const last = (list.lastElementChild as Element).getBoundingClientRect();
    expect(last.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
    d.close();
  });

  // A palette opened as an app opens it, from a focused opener, its field
  // focused.
  function openPalette(): {
    d: HTMLDialogElement;
    row: HTMLElement;
    input: HTMLElement;
    opener: HTMLElement;
  } {
    const opener = host("", { type: "button" }, "button");
    opener.textContent = "Actions";
    opener.focus();
    const d = document.createElement("dialog");
    d.className = "cp-dialog cp-palette";
    d.style.transition = "none";
    d.innerHTML =
      '<div class="cp-palette-field"><span class="cp-icon" data-cp-icon="search" aria-hidden="true"></span><input aria-label="Search"></div><ul role="listbox" aria-label="Actions"><li class="cp-list-row" role="option"><span>Open settings</span></li><li class="cp-list-row" role="option"><span>Search</span></li></ul>';
    hosts.push(d as unknown as HTMLElement);
    document.body.append(d);
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
    });
    enhancePalette(d, { onRun: () => undefined, signal: life.signal }).open();
    const row = d.querySelector(".cp-palette-field") as HTMLElement;
    const input = row.querySelector("input") as HTMLElement;
    expect(document.activeElement).toBe(input);
    return { d, row, input, opener };
  }

  it("rings a palette's whole field row inside the dialog's edge, and the input draws no second ring", async () => {
    theme("light");
    const { d, row, input, opener } = openPalette();
    const cs = getComputedStyle(row);
    expect([cs.outlineStyle, cs.outlineWidth, cs.outlineOffset]).toEqual(["solid", "2px", "-2px"]);
    const probe = host("");
    probe.style.color = "var(--cp-focus-ring)";
    expect(cs.outlineColor).toBe(getComputedStyle(probe).color);
    expect(getComputedStyle(input).outlineStyle).toBe("none");
    // The dialog clips at its padding box, so the ring's top corners curve
    // with it: outer radius less the dialog's border.
    const dcs = getComputedStyle(d);
    const inner = `${String(Number.parseFloat(dcs.borderTopLeftRadius) - Number.parseFloat(dcs.borderTopWidth))}px`;
    expect([cs.borderTopLeftRadius, cs.borderTopRightRadius]).toEqual([inner, inner]);
    expect([cs.borderBottomLeftRadius, cs.borderBottomRightRadius]).toEqual(["0px", "0px"]);
    // The row's ring follows focus inside the palette: off while the
    // listbox holds focus, back on once the field does.
    (d.querySelector('[role="listbox"]') as HTMLElement).focus();
    expect(getComputedStyle(row).outlineStyle).toBe("none");
    input.focus();
    expect(getComputedStyle(row).outlineStyle).toBe("solid");
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(opener);
    // Read once the close settles: on a loaded host WebKit has still drawn the
    // ring just after focus went back to the opener.
    await expect.poll(() => getComputedStyle(row).outlineStyle, { timeout: 3000 }).toBe("none");
  });

  it("draws the palette field's ring at 3:1 on the dialog, in both themes", () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const { d, row } = openPalette();
      const cs = getComputedStyle(row);
      expect(cs.outlineStyle, t).toBe("solid");
      expect(
        contrast(cs.outlineColor, getComputedStyle(d).backgroundColor),
        t,
      ).toBeGreaterThanOrEqual(3);
      d.close();
    }
  });

  it("rings the palette's field in Highlight in forced colours", async () => {
    await forceColours();
    theme("light");
    const { d, row } = openPalette();
    const probe = host("");
    probe.style.color = "Highlight";
    const cs = getComputedStyle(row);
    expect(cs.outlineStyle).toBe("solid");
    expect(cs.outlineColor).toBe(getComputedStyle(probe).color);
    d.close();
  });
});

describe("css/system.css feedback and steps", () => {
  it("draws each toast kind's glyph in its tone, and drains a passing toast's line", () => {
    theme("light");
    const el = build(
      '<div class="cp-toast" data-kind="danger"><span class="cp-toast-lead cp-icon" data-cp-icon="circle-x"></span><div class="cp-toast-text"><strong>No</strong></div></div>' +
        '<div class="cp-toast" data-kind="success"><span class="cp-toast-lead cp-icon" data-cp-icon="circle-check"></span><div class="cp-toast-text"><strong>Yes</strong></div><span class="cp-toast-time"></span></div>',
    );
    const [error, success] = [...el.querySelectorAll<HTMLElement>(".cp-toast")];
    const lead = (t: HTMLElement | undefined) =>
      getComputedStyle(t?.querySelector(".cp-toast-lead") as Element);
    const danger = host("");
    danger.style.color = "var(--cp-danger-9)";
    expect(lead(error).backgroundColor).toBe(getComputedStyle(danger).color);
    // The dev server inlines each drawing, so the glyphs are told apart, not named.
    expect(lead(error).maskImage).toMatch(/^url\(/);
    expect(lead(error).maskImage).not.toBe(lead(success).maskImage);
    expect(
      getComputedStyle(success?.querySelector(".cp-toast-time") as Element).animationName,
    ).toBe("cp-toast-drain");
  });

  for (const t of ["light", "dark"] as const) {
    it(`draws a danger toast's glyphs in the theme of the ${t} .cp subtree it was raised from`, () => {
      const app = host("cp", { "data-theme": t });
      const from = document.createElement("button");
      const probe = document.createElement("span");
      probe.style.color = "var(--cp-danger-9)";
      app.append(from, probe);
      from.focus();
      toast({ kind: "danger", title: "Not saved" });
      const stack = document.querySelector(".cp-toaster") as HTMLElement;
      onTestFinished(() => {
        stack.remove();
      });
      const lead = getComputedStyle(stack.querySelector(".cp-toast-lead") as Element);
      const x = getComputedStyle(stack.querySelector(".cp-toast-close .cp-icon") as Element);
      expect([lead.maskImage, x.maskImage].map((m) => /^url\(/.test(m))).toEqual([true, true]);
      expect(lead.backgroundColor).toBe(getComputedStyle(probe).color);
    });
  }

  for (const t of ["light", "dark"] as const) {
    it(`draws a toast raised with focus on the body in the ${t} theme the page's .cp subtree pins`, () => {
      const app = host("cp", { "data-theme": t });
      const probe = document.createElement("span");
      probe.style.color = "var(--cp-danger-9)";
      app.append(probe);
      (document.activeElement as HTMLElement | null)?.blur();
      expect(document.activeElement).toBe(document.body);
      toast({ kind: "danger", title: "Not saved" });
      const stack = document.querySelector(".cp-toaster") as HTMLElement;
      onTestFinished(() => {
        stack.remove();
      });
      const lead = getComputedStyle(stack.querySelector(".cp-toast-lead") as Element);
      expect([stack.getAttribute("data-theme"), lead.backgroundColor]).toEqual([
        t,
        getComputedStyle(probe).color,
      ]);
    });
  }

  it("flashes a chip's solid at 110% and fades it back to its wash from the first fifth", () => {
    theme("light");
    const el = build('<span class="cp-chip" data-tone="danger" data-cp-flash="">Down</span>');
    const chip = el.querySelector(".cp-chip") as HTMLElement;
    const at = (ms: number) => {
      for (const a of chip.getAnimations()) {
        a.pause();
        a.currentTime = ms;
      }
      return getComputedStyle(chip);
    };
    const solid = host("", { "data-tone": "danger" });
    solid.style.cssText = "background: var(--cp-tone-9); color: var(--cp-tone-on)";
    const wash = host("");
    wash.style.background = "var(--cp-danger-3)";
    // An animated colour reads back in its interpolation space, so compare pixels.
    const solidBg = rgb(getComputedStyle(solid).backgroundColor);
    const on = rgb(getComputedStyle(solid).color);
    expect([rgb(at(0).backgroundColor), rgb(at(0).color)]).toEqual([solidBg, on]);
    expect([rgb(at(162).backgroundColor), at(162).scale]).toEqual([solidBg, "1.1"]);
    expect(rgb(at(600).backgroundColor)).not.toEqual(solidBg);
    expect(Number(at(600).scale)).toBeLessThan(1.1);
    chip.removeAttribute("data-cp-flash");
    expect(getComputedStyle(chip).backgroundColor).toBe(getComputedStyle(wash).backgroundColor);
  });

  it.skipIf(!emulates)("keeps a chip's flash but not its growth under reduced motion", async () => {
    theme("light");
    const el = build('<span class="cp-chip" data-tone="success" data-cp-flash="">Up</span>');
    await media("prefers-reduced-motion", "reduce");
    expect(getComputedStyle(el.querySelector(".cp-chip") as Element).animationName).toBe(
      "cp-chip-flash",
    );
  });

  it("puts a tooltip above its control, the source that opened it", () => {
    theme("light");
    const el = build(
      '<button class="cp-button" type="button" id="tipped">Go</button><div class="cp-tooltip" popover="manual">Go there</div>',
    );
    const b = el.querySelector("#tipped") as HTMLElement;
    const tip = el.querySelector(".cp-tooltip") as HTMLElement;
    tip.style.transition = "none";
    b.style.marginBlockStart = "120px";
    tip.showPopover({ source: b });
    expect(tip.getBoundingClientRect().bottom).toBeLessThanOrEqual(b.getBoundingClientRect().top);
    tip.hidePopover();
  });

  it("fills the current step, ticks a done one, and hides text from the eye but keeps it for a reader", () => {
    theme("light");
    const el = build(
      '<ol class="cp-steps"><li data-state="done">Account<span class="cp-visually-hidden">, done</span></li><li data-state="current" aria-current="step">Sonarr</li><li data-state="todo">Check</li></ol>',
    );
    const [done, current, todo] = [...el.querySelectorAll("li")].map((l) =>
      getComputedStyle(l, "::before"),
    );
    const accent = host("");
    accent.style.color = "var(--cp-accent)";
    expect(current?.backgroundColor).toBe(getComputedStyle(accent).color);
    expect(done?.maskImage).toMatch(/^url\(/);
    expect(todo?.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    const hidden = el.querySelector(".cp-visually-hidden") as HTMLElement;
    expect([hidden.getBoundingClientRect().width, hidden.getBoundingClientRect().height]).toEqual([
      1, 1,
    ]);
    expect(hidden.textContent).toBe(", done");
  });

  it("under 24rem takes the steps out of the Tab order and leaves the compact line", async () => {
    theme("light");
    const el = build(
      '<div style="container-type: inline-size; inline-size: 20rem"><button type="button">Before</button><ol class="cp-steps"><li data-state="done"><a href="#a">Account</a><span class="cp-visually-hidden">, done</span></li><li data-state="current" aria-current="step">Sonarr</li></ol><p class="cp-steps-compact">Step 2 of 2<span class="cp-visually-hidden">: Account, done; Sonarr, current step</span></p><button type="button">After</button></div>',
    );
    const [before, after] = [...el.querySelectorAll("button")];
    before?.focus();
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(after);
    expect(getComputedStyle(el.querySelector(".cp-steps") as Element).display).toBe("none");
    expect(getComputedStyle(el.querySelector(".cp-steps-compact") as Element).display).toBe(
      "block",
    );
    el.remove();
  });

  it("widens a steps gate, makes its panel the steps' container, and puts the primary at the row's end", () => {
    theme("light");
    const el = build(
      '<main class="cp-gate" data-variant="steps" style="min-block-size: 0"><div class="cp-panel"><div class="cp-stack"><ol class="cp-steps"><li data-state="current" aria-current="step">Account</li><li data-state="todo">Sonarr</li></ol><h1>Step 1 of 2</h1><div data-part="actions"><button class="cp-button" type="button">Back</button><button class="cp-button" data-variant="primary" type="button">Next</button></div></div></div></main>',
    );
    const panel = el.querySelector(".cp-panel") as HTMLElement;
    expect(getComputedStyle(el.querySelector(".cp-gate") as Element).gridTemplateColumns).toBe(
      "448px",
    );
    expect(getComputedStyle(panel).containerType).toBe("inline-size");
    expect(getComputedStyle(el.querySelector(".cp-steps") as Element).marginBlockEnd).toBe("0px");
    const [back, next] = [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
    const row = (el.querySelector('[data-part="actions"]') as HTMLElement).getBoundingClientRect();
    expect([back?.top, Math.round(back?.left ?? 0)]).toEqual([next?.top, Math.round(row.left)]);
    expect(Math.round(next?.right ?? 0)).toBe(Math.round(row.right));
    expect(getComputedStyle(el.querySelector("h1") as Element).fontSize).toBe(
      getComputedStyle(host("", { style: "font-size: var(--cp-text-lg)" })).fontSize,
    );
  });

  it("sizes a skeleton's heading and last lines, and leads an empty state with its glyph or loader", () => {
    theme("light");
    const el = build(
      '<div class="cp-stack"><div class="cp-skeleton" data-variant="heading"></div><div class="cp-skeleton"></div><div class="cp-skeleton" data-variant="last"></div></div>' +
        '<div class="cp-empty"><span class="cp-icon" data-tone="danger"></span><strong>Failed</strong></div>' +
        '<div class="cp-empty"><span class="cp-icon"></span><strong><span class="cp-loader"><span></span></span>Reading</strong></div>',
    );
    el.style.inlineSize = "500px";
    root.classList.add("cp");
    const [heading, line, last] = [...el.querySelectorAll<HTMLElement>(".cp-skeleton")].map(
      (s) => s.getBoundingClientRect().width,
    ) as [number, number, number];
    expect([heading / line, last / line]).toEqual([0.4, 0.85]);
    const [failed, plain] = [...el.querySelectorAll<HTMLElement>(".cp-empty > .cp-icon")] as [
      HTMLElement,
      HTMLElement,
    ];
    const danger = host("");
    danger.style.color = "var(--cp-danger-9)";
    const accent = host("");
    accent.style.color = "var(--cp-accent-9)";
    expect([getComputedStyle(failed).width, getComputedStyle(failed).color]).toEqual([
      "48px",
      getComputedStyle(danger).color,
    ]);
    expect(getComputedStyle(plain).color).toBe(getComputedStyle(accent).color);
    const head = el.querySelector("strong:has(.cp-loader)") as HTMLElement;
    const loader = (head.firstElementChild as HTMLElement).getBoundingClientRect();
    const box = head.getBoundingClientRect();
    expect([getComputedStyle(head).display, getComputedStyle(head).columnGap]).toEqual([
      "flex",
      "8px",
    ]);
    expect(loader.top + loader.height / 2).toBeCloseTo(box.top + box.height / 2, 0);
  });

  it.each(["light", "dark"] as const)(
    "edges each of a loader's shapes at 3:1 on every surface, grey harmony included, in %s",
    (t) => {
      theme(t);
      root.style.setProperty("--cp-accent-h", "305");
      root.style.setProperty("--cp-accent-c", "0");
      root.style.setProperty("--cp-neutral-c", "0");
      const el = build(
        '<span class="cp-loader" aria-hidden="true"><span></span></span><span class="cp-loader" data-variant="trio"><span></span><span></span><span></span></span>',
      );
      const [single, trio] = [...el.querySelectorAll<HTMLElement>(".cp-loader")] as [
        HTMLElement,
        HTMLElement,
      ];
      const shape = single.firstElementChild as HTMLElement;
      const layers: [Element, string | undefined][] = [
        [shape, "::before"],
        [shape, "::after"],
        [single, "::before"],
        [single, "::after"],
        [trio.firstElementChild as Element, undefined],
        [trio.firstElementChild as Element, "::before"],
      ];
      for (const [e, p] of layers) {
        const edge = /^(.+?) 0px 0px 0px (\S+) inset$/.exec(getComputedStyle(e, p).boxShadow);
        expect(edge, `${p ?? "span"} edge`).not.toBeNull();
        for (const surface of ["page", "raised", "sunken", "overlay"]) {
          const probe = host("");
          probe.style.color = `var(--cp-surface-${surface})`;
          expect(
            contrast(edge?.[1] ?? "", getComputedStyle(probe).color),
            `${p ?? "span"} on ${surface}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
      root.style.removeProperty("--cp-accent-h");
      root.style.removeProperty("--cp-accent-c");
      root.style.removeProperty("--cp-neutral-c");
    },
  );

  it("twirls a loader through the harmony colours", () => {
    theme("light");
    const el = build('<span class="cp-loader" aria-hidden="true"><span></span></span>');
    expect(getComputedStyle(el.querySelector(".cp-loader > span") as Element).animationName).toBe(
      "cp-twirl-loop",
    );
  });

  it("shows harmony 2, 3, 1 and 4 in turn, a square, a circle, a square and a circle", () => {
    theme("light");
    const el = build('<span class="cp-loader" aria-hidden="true"><span></span></span>');
    const loader = el.firstElementChild as HTMLElement;
    const shape = loader.firstElementChild as HTMLElement;
    // Top to bottom, the way they paint.
    const layers: [Element, string][] = [
      [shape, "::after"],
      [shape, "::before"],
      [loader, "::after"],
      [loader, "::before"],
    ];
    const animations = loader.getAnimations({ subtree: true });
    expect(animations.length).toBe(4);
    const seen = [0, 1, 2, 3].map((quarter) => {
      for (const a of animations) {
        a.pause();
        a.currentTime = quarter * 600;
      }
      const top = layers.find(([e, p]) => Number(getComputedStyle(e, p).opacity) > 0.999);
      const style = top === undefined ? null : getComputedStyle(top[0], top[1]);
      return [style?.backgroundColor, style?.borderTopLeftRadius, getComputedStyle(shape).rotate];
    });
    const harmony = (n: number) => {
      const probe = host("");
      probe.style.backgroundColor = `var(--cp-harmony-${String(n)})`;
      return getComputedStyle(probe).backgroundColor;
    };
    expect(seen).toEqual([
      [harmony(2), "30%", "0deg"],
      [harmony(3), "50%", "90deg"],
      [harmony(1), "30%", "180deg"],
      [harmony(4), "50%", "270deg"],
    ]);
  });

  it("centres a whole screen loading's three shapes over the name, its status line waiting 1.5s", () => {
    theme("light");
    const el = build(
      '<main class="cp-gate"><span class="cp-loader" data-variant="trio" role="progressbar" aria-label="Loading"><span></span><span></span><span></span></span><strong>Release tracker</strong><p role="status">Connecting to Sonarr…</p></main>',
    );
    const gate = el.firstElementChild as HTMLElement;
    const trio = gate.querySelector(".cp-loader") as HTMLElement;
    const status = gate.querySelector("p") as HTMLElement;
    const mid = (e: Element) => {
      const r = e.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const shapes = [...trio.children].map((s) => s.getBoundingClientRect());
    expect(shapes.map((r) => [r.width, Math.round(r.top)])).toEqual(
      shapes.map(() => [20, Math.round(shapes[0]?.top ?? 0)]),
    );
    expect((shapes[1]?.left ?? 0) - (shapes[0]?.right ?? 0)).toBe(12);
    expect(mid(trio)[0]).toBeCloseTo(mid(gate)[0] ?? 0, 0);
    // The status line waits 4px low until it rises in.
    for (const a of status.getAnimations()) {
      a.finish();
    }
    const box = gate.getBoundingClientRect();
    const [top, bottom] = [trio.getBoundingClientRect().top, status.getBoundingClientRect().bottom];
    expect(top - box.top).toBeCloseTo(box.bottom - bottom, 0);
    const words = getComputedStyle(status);
    expect([words.animationName, words.animationDelay, words.fontSize, words.color]).toEqual([
      "cp-loader-status",
      "1.5s",
      getComputedStyle(host("", { style: "font-size: var(--cp-text-sm)" })).fontSize,
      getComputedStyle(host("", { style: "color: var(--cp-ink-muted)" })).color,
    ]);
    expect(
      trio.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName),
    ).toEqual([
      "cp-twirl-quarter",
      "cp-twirl-round",
      "cp-twirl-quarter",
      "cp-twirl-round",
      "cp-twirl-quarter",
      "cp-twirl-round",
    ]);
  });

  it.runIf(emulates)("pulses the whole loader under reduced motion, its layers still", async () => {
    theme("light");
    await media("prefers-reduced-motion", "reduce");
    const el = build(
      '<span class="cp-loader" aria-hidden="true"><span></span></span><span class="cp-loader" data-variant="trio"><span></span><span></span><span></span></span>',
    );
    for (const loader of el.querySelectorAll<HTMLElement>(".cp-loader")) {
      expect(getComputedStyle(loader).animationName).toBe("cp-busy-pulse");
      expect(
        loader.getAnimations({ subtree: true }).map((a) => (a as CSSAnimation).animationName),
      ).toEqual(["cp-busy-pulse"]);
    }
  });

  it("pulses a loader, a trio and a refresh line twice under reduced motion, resting at full opacity within 5 seconds", async () => {
    theme("light");
    await reduceMotion();
    const el = build(
      '<span class="cp-loader" aria-hidden="true"><span></span></span><span class="cp-loader" data-variant="trio"><span></span><span></span><span></span></span><div data-cp-load="refreshing"><p>Old rows</p></div>',
    );
    const ends = [...el.children].map((part) => {
      const pulses = part
        .getAnimations({ subtree: true })
        .filter(
          (a): a is CSSAnimation =>
            a instanceof CSSAnimation && a.animationName === "cp-busy-pulse",
        );
      return pulses.map((a) => {
        const timing = a.effect?.getComputedTiming();
        const end = Number(timing?.endTime);
        if (!Number.isFinite(end)) {
          return { name: a.animationName, iterations: timing?.iterations, end };
        }
        a.pause();
        a.currentTime = end - 1;
        const pseudo = (a.effect as KeyframeEffect).pseudoElement;
        const last = Number(getComputedStyle(part, pseudo).opacity);
        a.finish();
        return {
          name: a.animationName,
          iterations: timing?.iterations,
          end,
          last: last > 0.99,
          rest: getComputedStyle(part, pseudo).opacity,
        };
      });
    });
    expect(ends).toEqual([
      [{ name: "cp-busy-pulse", iterations: 2, end: 4000, last: true, rest: "1" }],
      [{ name: "cp-busy-pulse", iterations: 2, end: 4000, last: true, rest: "1" }],
      [{ name: "cp-busy-pulse", iterations: 2, end: 4000, last: true, rest: "1" }],
    ]);
  });

  it("stops a loader and a trio on their rest frames within 5 seconds, the status line still saying what loads", async () => {
    theme("light");
    const el = build(
      '<span class="cp-loader" aria-hidden="true"><span></span></span><main class="cp-gate"><span class="cp-loader" data-variant="trio" role="progressbar" aria-label="Loading"><span></span><span></span><span></span></span><strong>Release tracker</strong><p role="status">Connecting to Sonarr…</p></main>',
    );
    const [single, trio] = [...el.querySelectorAll<HTMLElement>(".cp-loader")] as [
      HTMLElement,
      HTMLElement,
    ];
    const status = el.querySelector("p") as HTMLElement;
    const all = () => [single, trio].flatMap((l) => l.getAnimations({ subtree: true }));
    const ends = all().map((a) => Number(a.effect?.getComputedTiming().endTime));
    expect(ends.length).toBe(10);
    expect(ends.filter((end) => !(end <= 5000))).toEqual([]);
    await Promise.all(all().map((a) => a.finished));
    expect(all().filter((a) => a.playState === "running")).toEqual([]);
    const opacity = (e: Element, p: string) => getComputedStyle(e, p).opacity;
    const shape = single.firstElementChild as HTMLElement;
    expect([
      getComputedStyle(shape).rotate,
      opacity(shape, "::before"),
      opacity(shape, "::after"),
      opacity(single, "::after"),
    ]).toEqual(["none", "1", "0", "0"]);
    for (const s of trio.children) {
      expect([getComputedStyle(s).rotate, opacity(s, "::before")]).toEqual(["none", "1"]);
    }
    expect([status.textContent, getComputedStyle(status).opacity]).toEqual([
      "Connecting to Sonarr…",
      "1",
    ]);
  }, 15_000);

  // An endless animation of a painted property re-runs style and paint every
  // frame it shows, and a loader shows for as long as its work runs; these
  // five run on the compositor.
  it("animates only compositor properties in an endless animation or a loader's", () => {
    const allowed = new Set(["transform", "opacity", "translate", "rotate", "scale"]);
    const keyframes = new Map<string, CSSKeyframesRule[]>();
    const uses: string[][] = [];
    // A shorthand holding a var() leaves its longhands empty in the CSSOM, so
    // each animation is read from the shorthand's words, split at top-level commas.
    const animations = (style: CSSStyleDeclaration): string[][] => {
      if (style.animationName !== "") {
        const counts = style.animationIterationCount.split(",").map((n) => n.trim());
        return style.animationName
          .split(",")
          .map((n, i) => [n.trim(), counts[i % counts.length] ?? ""]);
      }
      const parts: string[] = [];
      let depth = 0;
      let word = "";
      for (const c of style.getPropertyValue("animation")) {
        depth += c === "(" ? 1 : c === ")" ? -1 : 0;
        if (c === "," && depth === 0) {
          parts.push(word);
          word = "";
        } else {
          word += c;
        }
      }
      return [...parts, word].map((p) => p.trim().split(/\s+/));
    };
    const walk = (rules: CSSRuleList): void => {
      for (const rule of rules) {
        if (rule instanceof CSSKeyframesRule) {
          keyframes.set(rule.name, [...(keyframes.get(rule.name) ?? []), rule]);
          continue;
        }
        if (rule instanceof CSSStyleRule) {
          const loader = rule.selectorText.includes(".cp-loader");
          uses.push(
            ...animations(rule.style).filter((words) => loader || words.includes("infinite")),
          );
        }
        if ("cssRules" in rule) {
          walk(rule.cssRules as CSSRuleList);
        }
      }
    };
    walk((sheet.sheet as CSSStyleSheet).cssRules);
    const walked = new Set(uses.flat().filter((word) => keyframes.has(word)));
    expect([...walked]).toEqual(
      expect.arrayContaining(["cp-twirl-loop", "cp-twirl-quarter", "cp-busy-pulse"]),
    );
    const painted: string[] = [];
    for (const name of walked) {
      expect(keyframes.has(name), name).toBe(true);
      for (const rule of keyframes.get(name) ?? []) {
        for (const frame of rule.cssRules) {
          const style = (frame as CSSKeyframeRule).style;
          for (const property of style) {
            if (!allowed.has(property) && property !== "animation-timing-function") {
              painted.push(`${name} ${(frame as CSSKeyframeRule).keyText} ${property}`);
            }
          }
        }
      }
    }
    expect(painted).toEqual([]);
  });

  // WCAG 3 draft 2.6.1.4: a busy indicator stops moving within 5 seconds,
  // on a whole cycle, so it rests on the frame it started from.
  const BUSY =
    '<span class="cp-icon" data-cp-icon="spinner-arc" aria-hidden="true"></span>' +
    '<button class="cp-button" type="button" data-async-status="busy" aria-busy="true"><span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>Saving…</button>' +
    '<span class="cp-state" data-cp-state="busy">Uploading…</span>' +
    '<div class="cp-skeleton"></div>';
  const runs = (el: HTMLElement) =>
    el.getAnimations({ subtree: true }).filter((a): a is CSSAnimation => a instanceof CSSAnimation);

  it("rests every busy indicator within 5 seconds, on a whole cycle", () => {
    theme("light");
    const el = build(BUSY);
    const found = runs(el).map((a) => {
      const t = a.effect?.getComputedTiming();
      return {
        name: a.animationName,
        whole:
          a.animationName === "cp-skeleton"
            ? t?.direction === "alternate" && Number(t.iterations) % 2 === 0
            : Number.isInteger(t?.iterations),
        within: Number(t?.endTime) <= 5000,
      };
    });
    expect(found).toEqual([
      ...Array.from({ length: 3 }, () => ({ name: "cp-spin", whole: true, within: true })),
      { name: "cp-skeleton", whole: true, within: true },
    ]);
  });

  it("ends each busy indicator on the frame it started from", () => {
    theme("light");
    const el = build(BUSY);
    for (const a of runs(el)) {
      a.pause();
      a.currentTime = Number(a.effect?.getComputedTiming().endTime) - 1;
    }
    const turn = (style: CSSStyleDeclaration) => {
      const [cos = Number.NaN, sin = Number.NaN] =
        /matrix\(([^)]*)\)/.exec(style.transform)?.[1]?.split(",").map(Number) ?? [];
      return Math.round((Math.atan2(sin, cos) * 180) / Math.PI) + 0;
    };
    const state = el.querySelector(".cp-state") as HTMLElement;
    expect([
      ...[...el.querySelectorAll(".cp-icon")].map((i) => turn(getComputedStyle(i))),
      turn(getComputedStyle(state, "::before")),
      Number(getComputedStyle(el.querySelector(".cp-skeleton") as Element).opacity),
    ]).toEqual([0, 0, 0, expect.closeTo(1, 2)]);
  });

  it("holds every busy indicator still under reduced motion", async () => {
    await reduceMotion();
    theme("light");
    const el = build(BUSY);
    expect(runs(el).map((a) => a.animationName)).toEqual([]);
  });

  it("draws a skeleton's lines in GrayText in forced colours", async () => {
    await forceColours();
    theme("light");
    const el = build('<div class="cp-skeleton"></div>');
    const gray = host("");
    gray.style.backgroundColor = "GrayText";
    expect(getComputedStyle(el.firstElementChild as Element).backgroundColor).toBe(
      getComputedStyle(gray).backgroundColor,
    );
  });
});

describe("css/system.css lists, feeds and counts", () => {
  const resolved = (value: string, property: "color" | "backgroundColor" = "color"): string => {
    const probe = host("");
    probe.style[property] = value;
    return getComputedStyle(probe)[property];
  };

  it("gives a wrap row's details summary a 24px target under a mouse", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list" role="list" data-lines="wrap"><li><div class="cp-list-row"><div class="cp-cell-stack"><a href="#g">Grab, Frieren</a><p>Sent to the client.</p></div><details><summary>Phases</summary><p>Found, sent</p></details></div></li></ul>',
    );
    const summary = el.querySelector("summary") as HTMLElement;
    expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
  });

  it("draws a dot as an 8px circle in its tone", () => {
    theme("light");
    const el = build('<span class="cp-dot" data-tone="success"></span>');
    const dot = el.querySelector(".cp-dot") as HTMLElement;
    const box = dot.getBoundingClientRect();
    expect([box.width, box.height]).toEqual([8, 8]);
    expect(getComputedStyle(dot).borderRadius).toBe("50%");
    expect(getComputedStyle(dot).backgroundColor).toBe(resolved("var(--cp-success-9)"));
    expect(getComputedStyle(dot).animationName).toBe("none");
  });

  it("rings a live dot twice, within the 5 seconds a loop may run without a pause control", () => {
    theme("light");
    const el = build('<span class="cp-dot" data-tone="success" data-live></span>');
    const cs = getComputedStyle(el.querySelector(".cp-dot") as Element);
    expect(cs.animationName).toBe("cp-dot-live");
    expect(cs.animationIterationCount).toBe("2");
    expect(parseFloat(cs.animationDuration) * 2).toBeLessThanOrEqual(5);
  });

  it("replays a dot's rings when its state turns live again", () => {
    theme("light");
    const el = build('<span class="cp-dot" data-tone="success" data-live></span>');
    const dot = el.querySelector(".cp-dot") as HTMLElement;
    const first = dot.getAnimations()[0];
    expect(first).toBeDefined();
    dot.removeAttribute("data-live");
    expect(getComputedStyle(dot).animationName).toBe("none");
    expect(dot.getAnimations()).toEqual([]);
    dot.setAttribute("data-live", "");
    const again = dot.getAnimations()[0];
    expect(again).toBeDefined();
    expect(again).not.toBe(first);
  });

  it.skipIf(!emulates)("holds a live dot still under reduced motion", async () => {
    theme("light");
    await media("prefers-reduced-motion", "reduce");
    const el = build('<span class="cp-dot" data-tone="success" data-live></span>');
    expect(getComputedStyle(el.querySelector(".cp-dot") as Element).animationName).toBe("none");
  });

  it.skipIf(!emulates)(
    "paints a dot in the text colour in forced colours, where a background is dropped",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build('<span class="cp-dot" data-tone="success"></span>');
      const fill = getComputedStyle(el.querySelector(".cp-dot") as Element).backgroundColor;
      expect(fill).toBe(resolved("CanvasText"));
      expect(fill).not.toBe(resolved("Canvas"));
    },
  );

  it("draws a badge's count in the accent at 13px or more in even figures, and a quiet one muted", () => {
    theme("light");
    const el = build(
      '<span class="cp-badge">12</span><span class="cp-badge" data-variant="quiet">3</span>',
    );
    const [solid, quiet] = [...el.querySelectorAll(".cp-badge")].map((b) =>
      getComputedStyle(b),
    ) as [CSSStyleDeclaration, CSSStyleDeclaration];
    expect(parseFloat(solid.fontSize)).toBeGreaterThanOrEqual(13);
    expect(solid.fontVariantNumeric).toBe("tabular-nums");
    expect(solid.backgroundColor).toBe(resolved("var(--cp-accent)"));
    expect(solid.color).toBe(resolved("var(--cp-on-accent)"));
    expect(quiet.backgroundColor).toBe(resolved("var(--cp-fill)"));
    expect(quiet.color).toBe(resolved("var(--cp-ink-muted)"));
    expect(contrast(solid.color, solid.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(quiet.color, quiet.backgroundColor)).toBeGreaterThanOrEqual(4.5);
  });

  it("centres a badge's figures on their cap height, the same in every engine", () => {
    theme("light");
    const el = build(
      '<span class="cp-badge">3</span><span class="cp-badge" data-variant="quiet">12</span>',
    );
    for (const badge of el.querySelectorAll<HTMLElement>(".cp-badge")) {
      const baseline = document.createElement("span");
      baseline.style.cssText = "display: inline-block; inline-size: 1px; block-size: 0";
      const cap = document.createElement("span");
      cap.style.cssText = "position: absolute; block-size: 100cap";
      badge.append(baseline, cap);
      const box = badge.getBoundingClientRect();
      const base = baseline.getBoundingClientRect().bottom - box.top;
      const capHeight = cap.getBoundingClientRect().height / 100;
      expect(box.height).toBe(20);
      expect(Math.abs(base - capHeight - (box.height - base))).toBeLessThanOrEqual(1);
    }
  });

  it.skipIf(!emulates)(
    "outlines a badge in forced colours, where its fill is dropped",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build('<span class="cp-badge">12</span>');
      expect(getComputedStyle(el.querySelector(".cp-badge") as Element).borderStyle).toBe("solid");
    },
  );
  const conversation = (attrs = "", title = "/workspace/tracker/internal") =>
    `<ul class="cp-list"><li><a class="cp-list-row" href="#c" ${attrs}><span class="cp-cell-stack"><span class="cp-truncate cp-mono">${title}</span><small class="cp-truncate">@kiro: the reservation is yours</small></span><span data-part="end"><time datetime="2026-11-11T10:00">4 min ago</time><span class="cp-cluster"><span class="cp-meta"><span class="cp-icon"></span>3</span><span class="cp-badge">2</span></span></span></a></li></ul>`;
  const row = (el: HTMLElement) => el.querySelector(".cp-list-row") as HTMLElement;
  // A cut line's text room: its clip sits a padding past each end, so ink
  // drawn before a glyph's box shows, and the text ends at its content box.
  const room = (line: Element): DOMRect => {
    const r = line.getBoundingClientRect();
    const cs = getComputedStyle(line);
    const [start, end] = [cs.paddingLeft, cs.paddingRight].map(Number.parseFloat) as [
      number,
      number,
    ];
    return new DOMRect(r.left + start, r.top, r.width - start - end, r.height);
  };
  /** The one colour a control's hover or press layer paints, or "" with none. */
  const washLayer = (el: Element): string =>
    /^linear-gradient\((.+?) 0px,/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? "";
  /** A wash token as `el` paints it, in its own ink. */
  const washIn = (el: Element, token: string): string => {
    const probe = host("");
    probe.style.color = getComputedStyle(el).color;
    probe.style.backgroundColor = `var(${token})`;
    return getComputedStyle(probe).backgroundColor;
  };
  /** Each of `over` painted in turn on `surface`, read back as one opaque sRGB colour. */
  const on = (surface: string, ...over: string[]): string => {
    const ctx = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
    for (const fill of [surface, ...over]) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 1, 1);
    }
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
  };

  it("fills a hovered one-action row under a mouse, lifting its plain button", async () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row" data-cp-row-action><span class="cp-cell-stack">Frieren.ass<small>48 KB</small></span><a class="cp-button" data-size="sm" href="#d" data-cp-stretch>Download</a></div></li></ul>',
    );
    const r = row(el);
    const button = el.querySelector(".cp-button") as HTMLElement;
    r.style.transition = "none";
    button.style.transition = "none";
    const hovered = async () => {
      await userEvent.hover(r);
      const fills = [getComputedStyle(r).backgroundColor, getComputedStyle(button).backgroundColor];
      await userEvent.unhover(r);
      return fills;
    };
    expect(await hovered()).toEqual([
      resolved("var(--cp-wash-hover)", "backgroundColor"),
      resolved("var(--cp-surface-raised)", "backgroundColor"),
    ]);
  });

  it("gives a one-action row's quiet button its own hover over the hovered row's, and a press its fill under a mouse", async () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row" data-cp-row-action><span class="cp-cell-stack">Frieren</span><button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="More for Frieren" data-cp-stretch><span class="cp-icon"></span></button></div></li></ul>' +
        '<table class="cp-table"><tbody><tr data-cp-row-action><td>Frieren</td><td><button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="More for Frieren" data-cp-stretch><span class="cp-icon"></span></button></td></tr></tbody></table>',
    );
    const [inRow, inTable] = [...el.querySelectorAll<HTMLButtonElement>(".cp-button")] as [
      HTMLButtonElement,
      HTMLButtonElement,
    ];
    const wash = resolved("var(--cp-wash-hover)", "backgroundColor");
    const ground = resolved("var(--cp-surface-page)", "backgroundColor");
    for (const [more, under] of [
      [inRow, row(el)],
      [inTable, el.querySelector("td") as HTMLElement],
    ] as const) {
      under.style.transition = "none";
      more.style.transition = "none";
      await userEvent.hover(more);
      expect(getComputedStyle(under).backgroundColor).toBe(wash);
      expect(washLayer(more)).toBe(washIn(more, "--cp-wash-hover"));
      expect(contrast(on(ground, wash, washLayer(more)), on(ground, wash))).toBeGreaterThanOrEqual(
        1.1,
      );
      more.toggleAttribute("data-cp-pressed", true);
      expect(washLayer(more)).toBe(washIn(more, "--cp-wash-active"));
      more.disabled = true;
      more.toggleAttribute("data-cp-pressed", false);
      expect(getComputedStyle(more).backgroundColor).toBe(
        resolved("transparent", "backgroundColor"),
      );
      expect(washLayer(more)).toBe("");
      await userEvent.unhover(more);
    }
    const bare = build(
      '<button class="cp-button" data-variant="quiet" type="button" aria-label="Pin"><span class="cp-icon"></span></button>',
    ).firstElementChild as HTMLElement;
    bare.style.transition = "none";
    await userEvent.hover(bare);
    expect(washLayer(bare)).toBe(washIn(bare, "--cp-wash-hover"));
    bare.toggleAttribute("data-cp-pressed", true);
    expect(washLayer(bare)).toBe(washIn(bare, "--cp-wash-active"));
    await userEvent.unhover(bare);
  });

  it("sets a quiet button's hover and press 1.2:1 apart from every surface, in both themes", async () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      for (const surface of ["page", "raised", "sunken", "overlay"]) {
        const box = build(
          `<div style="background: var(--cp-surface-${surface})"><button class="cp-button" data-variant="quiet" type="button" aria-label="Copy"><span class="cp-icon"></span></button></div>`,
        );
        const ground = getComputedStyle(box.firstElementChild as Element).backgroundColor;
        const b = box.querySelector("button") as HTMLButtonElement;
        b.style.transition = "none";
        await userEvent.hover(b);
        const hover = washLayer(b);
        b.toggleAttribute("data-cp-pressed", true);
        const press = washLayer(b);
        await userEvent.unhover(b);
        const base = on(ground);
        expect(contrast(on(ground, hover), base), `${t} ${surface} hover`).toBeGreaterThanOrEqual(
          1.2,
        );
        expect(contrast(on(ground, press), base), `${t} ${surface} press`).toBeGreaterThan(
          contrast(on(ground, hover), base),
        );
      }
    }
  });

  it("hovers and presses every row that is a control in the quiet button's wash, a foot's button too, and never a row of its own actions", async () => {
    theme("light");
    const el = build(
      '<ul class="cp-list">' +
        '<li><a class="cp-list-row" href="#a"><span class="cp-cell-stack">A link</span></a></li>' +
        '<li><button class="cp-list-row" type="button"><span class="cp-cell-stack">A button</span></button></li>' +
        '<li><label class="cp-list-row"><input class="cp-checkbox" type="checkbox"><span class="cp-cell-stack">A box</span></label></li>' +
        '<li><div class="cp-list-row" data-cp-row-action><span class="cp-cell-stack"><a href="#b" data-cp-stretch>One action</a></span></div></li>' +
        '<li><div class="cp-list-row"><span class="cp-cell-stack">Two actions</span><button class="cp-button" data-size="sm" type="button">Grab</button><button class="cp-button" data-size="sm" type="button">Skip</button></div></li>' +
        '<li class="cp-list-foot"><button class="cp-button" type="button">Show older</button></li>' +
        "</ul>",
    );
    const [link, button, label, one, two] = [
      ...el.querySelectorAll<HTMLElement>(".cp-list-row"),
    ] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    const foot = el.querySelector(".cp-list-foot > .cp-button") as HTMLElement;
    const stretch = one.querySelector("[data-cp-stretch]") as HTMLElement;
    const wash = resolved("var(--cp-wash-hover)", "backgroundColor");
    const washed = resolved("var(--cp-wash-active)", "backgroundColor");
    for (const [target, pressed] of [
      [link, link],
      [button, button],
      [label, label],
      [one, stretch],
      [foot, foot],
    ] as const) {
      target.style.transition = "none";
      await userEvent.hover(target);
      expect(getComputedStyle(target).backgroundColor, target.textContent).toBe(wash);
      pressed.toggleAttribute("data-cp-pressed", true);
      expect(getComputedStyle(target).backgroundColor, target.textContent).toBe(washed);
      pressed.toggleAttribute("data-cp-pressed", false);
      await userEvent.unhover(target);
    }
    await userEvent.hover(two, { position: { x: 4, y: 4 } });
    two.toggleAttribute("data-cp-pressed", true);
    expect(getComputedStyle(two).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.unhover(two);
  });

  it("steps a row's hover 1.2:1 off every surface it sits on and its press past that, in both themes", async () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      for (const surface of ["page", "raised", "sunken", "overlay"]) {
        const box = build(
          `<div style="background: var(--cp-surface-${surface})"><ul class="cp-list" data-surface="plain"><li><a class="cp-list-row" href="#a"><span class="cp-cell-stack">Frieren</span></a></li></ul></div>`,
        );
        const ground = getComputedStyle(box.firstElementChild as Element).backgroundColor;
        const r = row(box);
        r.style.transition = "none";
        await userEvent.hover(r);
        const hover = getComputedStyle(r).backgroundColor;
        r.toggleAttribute("data-cp-pressed", true);
        const press = getComputedStyle(r).backgroundColor;
        await userEvent.unhover(r);
        const base = on(ground);
        expect(contrast(on(ground, hover), base), `${t} ${surface} hover`).toBeGreaterThanOrEqual(
          1.2,
        );
        expect(contrast(on(ground, press), base), `${t} ${surface} press`).toBeGreaterThan(
          contrast(on(ground, hover), base),
        );
      }
    }
  });

  it("ends a row that opens a page with its chevron, which turns to face right to left", () => {
    theme("light");
    const markup =
      '<ul class="cp-list"><li><a class="cp-list-row" href="#p"><span class="cp-cell-stack">Christophe<small>Owner</small></span><span class="cp-icon" data-cp-icon="chevron-right"></span></a></li></ul>';
    for (const dir of ["ltr", "rtl"] as const) {
      const el = build(markup);
      el.dir = dir;
      const r = row(el).getBoundingClientRect();
      const chevron = el.querySelector('[data-cp-icon="chevron-right"]') as Element;
      const c = chevron.getBoundingClientRect();
      expect(dir === "ltr" ? r.right - c.right : c.left - r.left).toBeCloseTo(16, 1);
      expect(getComputedStyle(chevron).transform).toBe(
        dir === "ltr" ? "none" : "matrix(-1, 0, 0, 1, 0, 0)",
      );
    }
  });

  it("keeps the selected fill on a hovered open row, under the pressed fill", async () => {
    theme("light");
    const el = build(conversation('aria-current="page"') + conversation('aria-current="false"'));
    const [open, other] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
      HTMLElement,
      HTMLElement,
    ];
    open.style.transition = "none";
    other.style.transition = "none";
    await userEvent.hover(open);
    expect(getComputedStyle(open).backgroundColor).toBe(
      resolved("var(--cp-selected)", "backgroundColor"),
    );
    open.toggleAttribute("data-cp-pressed", true);
    expect(getComputedStyle(open).backgroundColor).toBe(washIn(open, "--cp-wash-active"));
    await userEvent.hover(other);
    expect(getComputedStyle(other).backgroundColor).toBe(
      resolved("var(--cp-wash-hover)", "backgroundColor"),
    );
    await userEvent.unhover(other);
  });

  it("selects a row by any aria-current but false, and keeps muted text readable on it", () => {
    const fills = (t: "light" | "dark") => {
      theme(t);
      const el = build(
        conversation('aria-current="page"') +
          conversation('aria-current="true"') +
          conversation('aria-current="false"'),
      );
      return [...el.querySelectorAll(".cp-list-row")].map(
        (r) => getComputedStyle(r).backgroundColor,
      );
    };
    for (const t of ["light", "dark"] as const) {
      const [page, current, none] = fills(t);
      const selected = resolved("var(--cp-selected)", "backgroundColor");
      expect([page, current]).toEqual([selected, selected]);
      expect(none).toBe("rgba(0, 0, 0, 0)");
      expect(contrast(resolved("var(--cp-ink-muted)"), selected)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("gives a row picked for a bulk action the selected wash while its box is checked", () => {
    const row = (checked: string) =>
      `<li><div class="cp-list-row"><label data-part="select"><input class="cp-checkbox" type="checkbox" aria-label="Select Frieren"${checked}></label>` +
      '<span class="cp-cell-stack"><a href="#t">Frieren</a></span></div></li>';
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const el = build(`<ul class="cp-list" role="list">${row(" checked")}${row("")}</ul>`);
      const [on, off] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
        HTMLElement,
        HTMLElement,
      ];
      on.style.transition = "none";
      expect(getComputedStyle(on).backgroundColor, t).toBe(
        resolved("var(--cp-selected)", "backgroundColor"),
      );
      expect(getComputedStyle(off).backgroundColor, t).toBe("rgba(0, 0, 0, 0)");
    }
  });

  it("presses a link row, not a row that only holds an action", () => {
    theme("light");
    const el = build(
      conversation("data-cp-pressed") +
        '<ul class="cp-list"><li><div class="cp-list-row" data-cp-pressed><span class="cp-cell-stack">A file</span></div></li></ul>',
    );
    const [link, plain] = [...el.querySelectorAll(".cp-list-row")] as [HTMLElement, HTMLElement];
    expect(getComputedStyle(link).backgroundColor).toBe(
      resolved("var(--cp-wash-active)", "backgroundColor"),
    );
    expect(getComputedStyle(plain).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("rings a focused row inside its edge, which the list's clip would cut outside", () => {
    theme("light");
    const el = build(conversation());
    row(el).focus({ focusVisible: true } as FocusOptions);
    const cs = getComputedStyle(row(el));
    expect(cs.outlineStyle).toBe("solid");
    expect(cs.outlineOffset).toBe("-2px");
  });

  it("cuts a long title at the row's edge with an ellipsis", () => {
    theme("light");
    const el = build(
      conversation("", "/workspace/tracker/internal/server/handlers/conversations/read"),
    );
    el.style.inlineSize = "20rem";
    const title = el.querySelector(".cp-truncate") as HTMLElement;
    expect(getComputedStyle(title).textOverflow).toBe("ellipsis");
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    const end = (el.querySelector('[data-part="end"]') as Element).getBoundingClientRect();
    expect(room(title).right).toBeCloseTo(end.left - 12, 1);
    expect(el.getBoundingClientRect().width).toBe(320);
  });

  it("wraps a long machine name anywhere rather than widen the row", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-cell-stack"><code class="cp-mono">Frieren.Beyond.Journeys.End.S01E04.1080p.WEB.H264-VARYG.en.ass</code></span></div></li></ul>',
    );
    el.style.inlineSize = "16rem";
    const list = el.querySelector(".cp-list") as HTMLElement;
    expect(list.scrollWidth).toBe(list.clientWidth);
    expect((el.querySelector("code") as Element).getBoundingClientRect().height).toBeGreaterThan(
      20,
    );
  });

  it("sets an unread row's title in the heading weight and leaves its preview plain", () => {
    theme("light");
    const el = build(conversation("data-unread"));
    expect(getComputedStyle(el.querySelector(".cp-truncate") as Element).fontWeight).toBe("700");
    expect(getComputedStyle(el.querySelector("small") as Element).fontWeight).toBe("400");
  });

  it("puts the end column at the start of a right-to-left row", () => {
    theme("light");
    const el = build(conversation());
    el.dir = "rtl";
    const r = row(el).getBoundingClientRect();
    const stack = (el.querySelector(".cp-cell-stack") as Element).getBoundingClientRect();
    const end = (el.querySelector('[data-part="end"]') as Element).getBoundingClientRect();
    expect(end.left).toBeCloseTo(r.left + 16, 1);
    expect(stack.right).toBeCloseTo(r.right - 16, 1);
    expect(getComputedStyle(el.querySelector("time") as Element).fontVariantNumeric).toBe(
      "tabular-nums",
    );
  });

  it("mutes a kept row, its reason a line after a 14px glyph", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row" data-kept><span class="cp-cell-stack">Radarr\'s queue<small><span class="cp-icon"></span>Kept from 03:00</small></span></div></li></ul>',
    );
    expect(getComputedStyle(row(el)).color).toBe(resolved("var(--cp-ink-muted)"));
    const glyph = (el.querySelector("small > .cp-icon") as Element).getBoundingClientRect();
    expect([glyph.width, glyph.height]).toEqual([14, 14]);
    const line = (el.querySelector("small") as Element).getBoundingClientRect();
    expect(glyph.top + glyph.height / 2).toBeCloseTo(line.top + line.height / 2, 0);
  });

  it("draws a skeleton row as a square lead and two lines at 60% and 85%", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list" aria-busy="true"><li><div class="cp-list-row" data-skeleton><span class="cp-skeleton"></span><span class="cp-cell-stack"><span class="cp-skeleton"></span><span class="cp-skeleton"></span></span></div></li></ul>',
    );
    el.style.inlineSize = "20rem";
    const [lead, title, preview] = [...el.querySelectorAll(".cp-skeleton")].map((s) =>
      s.getBoundingClientRect(),
    ) as [DOMRect, DOMRect, DOMRect];
    const column = (el.querySelector(".cp-cell-stack") as Element).getBoundingClientRect().width;
    expect([lead.width, lead.height]).toEqual([32, 32]);
    expect(title.width).toBeCloseTo(column * 0.6, 1);
    expect(preview.width).toBeCloseTo(column * 0.85, 1);
  });

  // A loading row's lead stands in the bone's paint at the lead's size, so it
  // keeps the bone's rules too: a beat that rests within 5 seconds, stillness
  // under reduced motion and GrayText in forced colours.
  const LEADS =
    '<ul class="cp-list" aria-busy="true">' +
    '<li><div class="cp-list-row" data-skeleton><span class="cp-avatar"></span><span class="cp-cell-stack"><span class="cp-skeleton"></span></span></div></li>' +
    '<li><div class="cp-list-row" data-skeleton><span class="cp-cover"></span><span class="cp-cell-stack"><span class="cp-skeleton"></span></span></div></li>' +
    '<li><div class="cp-list-row" data-skeleton><span class="cp-icon" data-cp-icon="folder"></span><span class="cp-cell-stack"><span class="cp-skeleton"></span></span></div></li>' +
    "</ul>" +
    '<ul class="cp-list" data-density="compact" aria-busy="true">' +
    '<li><div class="cp-list-row" data-skeleton><span class="cp-swatch"></span><span class="cp-cell-stack"><span class="cp-skeleton"></span></span></div></li>' +
    "</ul>";
  const leads = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>(".cp-list-row[data-skeleton] > :first-child")].map(
      (lead) => ({ lead, name: lead.className }),
    );

  it("rests a loading row's lead within 5 seconds, on a whole cycle, as its bars do", () => {
    theme("light");
    const el = build(LEADS);
    const found = leads(el).map(({ lead, name }) => {
      const beats = lead
        .getAnimations()
        .filter((a): a is CSSAnimation => a instanceof CSSAnimation);
      const t = beats[0]?.effect?.getComputedTiming();
      for (const a of beats) {
        a.currentTime = 5000;
      }
      return {
        name,
        beats: beats.map((a) => a.animationName),
        whole: t?.direction === "alternate" && Number(t.iterations) % 2 === 0,
        within: Number(t?.endTime) <= 5000,
        still: beats.every((a) => a.playState === "finished"),
        opacity: Number(getComputedStyle(lead).opacity),
      };
    });
    expect(found).toEqual(
      ["cp-avatar", "cp-cover", "cp-icon", "cp-swatch"].map((name) => ({
        name,
        beats: ["cp-skeleton"],
        whole: true,
        within: true,
        still: true,
        opacity: 1,
      })),
    );
  });

  it("holds a loading row's lead still under reduced motion", async () => {
    await reduceMotion();
    theme("light");
    const el = build(LEADS);
    expect(leads(el).map(({ lead }) => lead.getAnimations().length)).toEqual([0, 0, 0, 0]);
  });

  it("draws a loading row's lead in GrayText in forced colours, a swatch's included", async () => {
    await forceColours();
    theme("light");
    const el = build(LEADS);
    const gray = resolved("GrayText", "backgroundColor");
    expect(
      leads(el).map(({ name, lead }) => [name, getComputedStyle(lead).backgroundColor]),
    ).toEqual(["cp-avatar", "cp-cover", "cp-icon", "cp-swatch"].map((name) => [name, gray]));
  });

  it("draws a swatch in CanvasText in forced colours, a colour choice's keeping its hue", async () => {
    await forceColours();
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-swatch"></span><span class="cp-cell-stack"><span>Sonarr</span></span></div></li></ul>' +
        '<span class="cp-chip" data-series="1"><span class="cp-swatch"></span>On the best</span>' +
        '<ul class="cp-legend cp-cluster" role="list"><li><button class="cp-chip" type="button" data-series="2"><span class="cp-swatch"></span><bdi>Movies</bdi></button></li></ul>' +
        '<div class="cp-chart"><ul class="cp-legend cp-cluster" data-part="legend"><li><span class="cp-chip" data-series="3"><span class="cp-swatch"></span><bdi>Plays</bdi></span></li></ul></div>' +
        '<div class="cp-segmented" data-variant="icons" role="radiogroup" aria-label="Accent colour">' +
        '<label><input type="radio" name="fc" checked><span class="cp-swatch" data-tone="accent"></span></label>' +
        '<label><input type="radio" name="fc"><span class="cp-swatch" data-tone="accent" style="--cp-tone-h: 300"></span></label></div>',
    );
    const [row, chip, share, legend, own, other] = [
      ...el.querySelectorAll<HTMLElement>(".cp-swatch"),
    ].map((swatch) => getComputedStyle(swatch).backgroundColor);
    expect([row, chip, share, legend]).toEqual(
      Array(4).fill(resolved("CanvasText", "backgroundColor")),
    );
    expect(own).not.toBe(other);
  });

  it("offers held-back rows on the batch bar's accent wash in readable ink, in both themes", () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const el = build('<div class="cp-list-pending">3 newer rows</div>');
      const cs = getComputedStyle(el.firstElementChild as Element);
      expect(cs.backgroundColor).toBe(resolved("var(--cp-accent-wash)", "backgroundColor"));
      expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    }
  });

  const job = (attrs = "") =>
    `<ul class="cp-list"><li><div class="cp-list-row" ${attrs}><span class="cp-cell-stack"><strong>Finding subtitles</strong><a href="#j">Frieren, Season 1</a></span><button class="cp-button" data-size="sm" type="button">Stop</button><progress max="40" value="12" aria-label="Finding subtitles"></progress><small>12 of 40 · Searching providers</small></div></li><li class="cp-list-foot"><button class="cp-button" data-size="sm" type="button">Show all 5 running</button></li></ul>`;

  it("lays a job row out as its words and action over a bar the row's width, then how far", () => {
    theme("light");
    const el = build(job());
    el.style.inlineSize = "24rem";
    const r = row(el);
    const box = (s: string) => (r.querySelector(s) as Element).getBoundingClientRect();
    const [text, stop, bar, far] = [".cp-cell-stack", "button", "progress", "small"].map(box) as [
      DOMRect,
      DOMRect,
      DOMRect,
      DOMRect,
    ];
    expect(bar.height).toBe(8);
    expect(bar.left).toBeCloseTo(r.getBoundingClientRect().left + 16, 1);
    expect(bar.right).toBeCloseTo(r.getBoundingClientRect().right - 16, 1);
    expect(bar.top).toBeGreaterThanOrEqual(Math.max(text.bottom, stop.bottom));
    expect(far.top).toBeGreaterThanOrEqual(bar.bottom);
    expect(stop.right).toBeCloseTo(bar.right, 1);
    // 26px is --cp-control-h-sm under a mouse.
    expect([stop.top, stop.height]).toEqual([text.top, 26]);
    const link = getComputedStyle(r.querySelector("a") as Element);
    expect([link.color, link.fontWeight]).toEqual([resolved("var(--cp-ink)"), "500"]);
    const small = getComputedStyle(r.querySelector("small") as Element);
    expect([small.color, small.fontSize]).toEqual([resolved("var(--cp-ink-muted)"), "13px"]);
  });

  const status = (title: string) =>
    `<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-icon" data-cp-icon="plug" aria-hidden="true"></span><div class="cp-cell-stack">${title}<small>The API key was refused</small></div><span data-part="end"><span class="cp-state" data-tone="danger">Failing</span></span><div class="cp-cluster" data-part="actions"><a class="cp-button" data-size="sm" href="#k">Replace the key</a><button class="cp-button" data-size="sm" type="button">Test again</button></div><details><summary>Show details</summary><p>401 from the provider</p></details></div></li></ul>`;

  it("lays a row's remedies side by side on a line of their own, 8px under its words and over its details", () => {
    theme("light");
    const el = build(status("<h3>OpenSubtitles</h3>"));
    el.style.inlineSize = "30rem";
    const r = row(el).getBoundingClientRect();
    const box = (s: string) => (el.querySelector(s) as Element).getBoundingClientRect();
    const [text, end, actions, details] = [
      ".cp-cell-stack",
      '[data-part="end"]',
      '[data-part="actions"]',
      "details",
    ].map(box) as [DOMRect, DOMRect, DOMRect, DOMRect];
    const [replace, retry] = [...el.querySelectorAll('[data-part="actions"] > *')].map((b) =>
      b.getBoundingClientRect(),
    ) as [DOMRect, DOMRect];
    expect(actions.top - Math.max(text.bottom, end.bottom)).toBeCloseTo(8, 0);
    expect(actions.left).toBeCloseTo(r.left + 16, 1);
    expect(actions.right).toBeCloseTo(r.right - 16, 1);
    expect(retry.top).toBeCloseTo(replace.top, 1);
    expect(retry.left).toBeGreaterThan(replace.right);
    expect(details.top).toBeGreaterThanOrEqual(actions.bottom);
    expect(details.left).toBeCloseTo(actions.left, 1);
  });

  it("tops a failing status row's lead and state on its heading", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-icon" data-cp-icon="radio-tower" aria-hidden="true"></span><div class="cp-cell-stack"><h3 id="st-sd" tabindex="-1">Prowlarr</h3><small>Its API answers 503 Service Unavailable</small><small>Since 14:02</small></div><span data-part="end"><span class="cp-state" data-tone="danger"><span class="cp-icon" data-cp-icon="circle-x" aria-hidden="true"></span>Failing</span></span><div class="cp-cluster" data-part="actions"><button class="cp-button" data-size="sm" type="button">Test again</button></div><details open><summary>Show details</summary><p>503 from the provider</p></details></div></li></ul>',
    );
    el.style.inlineSize = "30rem";
    const top = (s: string) => (el.querySelector(s) as Element).getBoundingClientRect().top;
    const heading = top("h3");
    expect(top(".cp-list-row > .cp-icon"), "lead").toBeCloseTo(heading, 1);
    expect(top(".cp-state"), "state").toBeCloseTo(heading, 1);
  });

  it("titles a row with a heading in the row's own font, size and line, at a title link's weight", () => {
    theme("light");
    const el = build(status('<h3 id="st-os" tabindex="-1">OpenSubtitles</h3>'));
    el.style.setProperty("--cp-font-display", "Georgia, serif");
    const heading = el.querySelector("h3") as HTMLElement;
    const own = getComputedStyle(heading);
    const of = getComputedStyle(row(el));
    expect([own.fontFamily, own.fontSize, own.lineHeight, own.letterSpacing]).toEqual([
      of.fontFamily,
      of.fontSize,
      of.lineHeight,
      of.letterSpacing,
    ]);
    expect(own.fontWeight).toBe("500");
    heading.focus();
    expect(document.activeElement).toBe(heading);
    expect(getComputedStyle(heading).outlineStyle).toBe("none");
    const tile = build(
      '<ul class="cp-list" data-layout="grid"><li><a class="cp-list-row" href="#t"><span class="cp-cover"></span><div class="cp-cell-stack"><h3>Frieren</h3><small>2023</small></div></a></li></ul>',
    );
    expect(getComputedStyle(tile.querySelector("h3") as Element).fontWeight, "a tile's title").toBe(
      "700",
    );
  });

  it("puts a list's new-since marker in line with its rows' content, its line standing in for theirs", () => {
    theme("light");
    const rowOf = (title: string) =>
      `<li><div class="cp-list-row"><span class="cp-cell-stack">${title}</span></div></li>`;
    const el = build(
      `<ul class="cp-list">${rowOf("Seen")}<li class="cp-since">New since your last visit</li>${rowOf("New")}</ul>` +
        `<ul class="cp-list" data-density="compact">${rowOf("Seen")}<li class="cp-since">New since your last visit</li>${rowOf("New")}</ul>`,
    );
    for (const list of el.querySelectorAll(".cp-list")) {
      const since = list.querySelector(".cp-since") as Element;
      const text = (list.querySelector(".cp-cell-stack") as Element).getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(since);
      expect(words.getBoundingClientRect().left).toBeCloseTo(text.left, 0);
      expect(getComputedStyle(since).borderTopWidth).toBe("0px");
      expect(getComputedStyle(since.nextElementSibling as Element).borderTopWidth).toBe("0px");
      expect(getComputedStyle(since, "::after").borderTopColor).toBe(
        resolved("var(--cp-border-strong)"),
      );
      expect(Number(getComputedStyle(since).fontWeight)).toBe(500);
      expect(getComputedStyle(since).color).toBe(resolved("var(--cp-ink)"));
    }
  });

  it("stops a timeline's joining line at its new-since marker and lines the marker up with the marks", () => {
    theme("light");
    const event = (tone: string) =>
      `<li><div class="cp-list-row"><span data-part="mark" data-tone="${tone}"><span class="cp-icon" data-cp-icon="plus"></span></span><div><p>Added</p></div></div></li>`;
    const el = build(
      `<ol class="cp-list" data-divider="timeline" data-surface="plain" data-lines="wrap">${event("neutral")}<li class="cp-since">Since your last visit, Sat 21:40</li>${event("success")}${event("success")}</ol>`,
    );
    const [before, since, after] = [...el.querySelectorAll("li")] as [
      HTMLLIElement,
      HTMLLIElement,
      HTMLLIElement,
    ];
    expect(getComputedStyle(before, "::before").content).toBe("none");
    expect(getComputedStyle(since, "::before").content).toBe("none");
    expect(getComputedStyle(after, "::before").borderLeftWidth).toBe("2px");
    const mark = (after.querySelector('[data-part="mark"]') as Element).getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(since);
    expect(words.getBoundingClientRect().left).toBeCloseTo(mark.left, 0);
  });

  it("mutes a job that ended", () => {
    theme("light");
    const el = build(job("data-ended"));
    expect(getComputedStyle(row(el)).color).toBe(resolved("var(--cp-ink-muted)"));
  });

  it("draws a native progress as the measuring bar on the neutral fill, whatever its tone", () => {
    theme("light");
    const el = build(
      '<progress max="4" value="1"></progress><progress data-tone="success" max="4" value="1"></progress>',
    );
    const [plain, toned] = [...el.querySelectorAll("progress")].map((p) => getComputedStyle(p)) as [
      CSSStyleDeclaration,
      CSSStyleDeclaration,
    ];
    expect(plain.appearance).toBe("none");
    expect([plain.height, plain.borderTopLeftRadius]).toEqual(["8px", "2px"]);
    expect(plain.backgroundColor).toBe(resolved("var(--cp-fill)", "backgroundColor"));
    expect(toned.backgroundColor).toBe(resolved("var(--cp-fill)", "backgroundColor"));
  });

  it.skipIf(!emulates)(
    "outlines a native progress in forced colours on Canvas, as the known-amount bar",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build('<progress max="4" value="1"></progress>');
      const cs = getComputedStyle(el.querySelector("progress") as Element);
      expect(cs.outlineStyle).toBe("solid");
      expect(cs.outlineColor).toBe(resolved("CanvasText"));
      expect(cs.backgroundColor).toBe(resolved("Canvas", "backgroundColor"));
    },
  );

  it("lays a step track or a details child under a row's text, across the row", () => {
    theme("light");
    for (const under of [
      '<ol class="cp-track" aria-label="Grab progress"><li data-state="done">Found</li><li data-state="current">Downloading</li><li data-state="todo">Imported</li></ol>',
      "<details><summary>What changed</summary><p>Replaced the web release.</p></details>",
    ]) {
      const el = build(
        `<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-cell-stack">Frieren<small>Season 1</small></span><button class="cp-button" data-size="sm" type="button">Stop</button>${under}</div></li></ul>`,
      );
      el.style.inlineSize = "24rem";
      const r = row(el).getBoundingClientRect();
      const text = (el.querySelector(".cp-cell-stack") as Element).getBoundingClientRect();
      const part = (row(el).lastElementChild as Element).getBoundingClientRect();
      expect([part.left - r.left, r.right - part.right]).toEqual([16, 16]);
      expect(part.top).toBeCloseTo(text.bottom + 8, 1);
    }
  });

  it("stacks a row's under parts 8px apart in source order, a meter and a state strip included", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-cell-stack"><h3>borgcube</h3></span>' +
        '<div class="cp-meter"><div data-part="bar"><meter max="100" value="60" aria-label="Disk">60%</meter></div></div>' +
        '<div class="cp-state-history" aria-label="Last 3 days"><svg viewBox="0 0 3 1"><rect data-tone="success" x="0" width="1" height="1"></rect><rect data-tone="success" x="1" width="1" height="1"></rect><rect data-tone="warning" x="2" width="1" height="1"></rect></svg></div>' +
        "<details><summary>Checks</summary><p>All good.</p></details></div></li></ul>",
    );
    el.style.inlineSize = "24rem";
    const box = (s: string) => (el.querySelector(s) as Element).getBoundingClientRect();
    const [text, meter, strip, details] = [
      ".cp-cell-stack",
      ".cp-meter",
      ".cp-state-history",
      "details",
    ].map(box) as [DOMRect, DOMRect, DOMRect, DOMRect];
    expect(meter.top - text.bottom).toBeCloseTo(8, 0);
    expect(strip.top - meter.bottom).toBeCloseTo(8, 0);
    expect(details.top - strip.bottom).toBeCloseTo(8, 0);
    for (const part of [meter, strip, details]) {
      expect(part.left).toBeCloseTo(text.left, 1);
    }
  });

  it("sets a wrapping row's toned glyph on its first line, before its sentences and its one fix", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list" data-lines="wrap"><li><div class="cp-list-row"><span class="cp-icon" data-tone="warning"></span><div><p>The disk with /media/anime is full.</p><p>New subtitles cannot be saved until there is room.</p><time>10 minutes ago</time></div><a href="#s">Open storage</a></div></li></ul>',
    );
    const r = row(el);
    const glyph = r.querySelector(".cp-icon") as Element;
    const [first, second] = [...r.querySelectorAll("p")].map((p) => p.getBoundingClientRect()) as [
      DOMRect,
      DOMRect,
    ];
    const g = glyph.getBoundingClientRect();
    expect(Math.abs(g.top + g.height / 2 - (first.top + first.height / 2))).toBeLessThanOrEqual(1);
    expect(second.top).toBeCloseTo(first.bottom, 1);
    expect(getComputedStyle(glyph).color).toBe(resolved("var(--cp-warning-9)"));
    expect(getComputedStyle(r).fontSize).toBe("14px");
    const fix = (r.querySelector("a") as Element).getBoundingClientRect();
    expect(fix.top).toBeCloseTo(first.top, 1);
    expect(fix.right).toBeCloseTo(r.getBoundingClientRect().right - 16, 1);
  });

  it("puts each sentence's own time under it in a wrapping row that carries two", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list" data-lines="wrap"><li><div class="cp-list-row"><span class="cp-icon" data-tone="warning"></span><div><p>OpenSubtitles is paused until 14:20.</p><time>2 hours ago</time><p>Its data is out of date.</p><time>1 day ago</time></div></div></li></ul>',
    );
    const r = row(el);
    const [first, second] = [...r.querySelectorAll("p")].map((p) => p.getBoundingClientRect()) as [
      DOMRect,
      DOMRect,
    ];
    const [since, older] = [...r.querySelectorAll("time")] as [HTMLTimeElement, HTMLTimeElement];
    const a = since.getBoundingClientRect();
    const b = older.getBoundingClientRect();
    expect(a.top).toBeGreaterThanOrEqual(first.bottom - 1);
    expect(second.top).toBeGreaterThanOrEqual(a.bottom - 1);
    expect(b.top).toBeGreaterThanOrEqual(second.bottom - 1);
    expect(Math.abs(a.left - first.left)).toBeLessThanOrEqual(1);
    for (const time of [since, older]) {
      expect(getComputedStyle(time).color).toBe(resolved("var(--cp-ink-muted)"));
    }
  });

  it("shows a wrapping row's exact time beside its words once the row is 40rem wide", () => {
    theme("light");
    const markup =
      '<ul class="cp-list" data-lines="wrap"><li><div class="cp-list-row"><span class="cp-icon" data-tone="warning"></span><div><p>The disk with /media/anime is full.</p><time datetime="2026-11-12T14:02:00Z" data-cp-tip="12 Nov 2026, 14:02">2 hours ago</time></div></div></li></ul>';
    const widthAt = (rem: number) => {
      const el = build(markup);
      el.style.inlineSize = `${String(rem)}rem`;
      const time = el.querySelector("time") as Element;
      return [time.getBoundingClientRect().width, getComputedStyle(time, "::after").content];
    };
    const [narrow, none] = widthAt(40) as [number, string];
    const [wide, shown] = widthAt(44) as [number, string];
    expect(["none", "normal"]).toContain(none);
    expect(shown).toContain("(");
    expect(wide - narrow).toBeGreaterThan(80);
    const plain = build(markup.replace(' data-lines="wrap"', ""));
    plain.style.inlineSize = "44rem";
    expect(["none", "normal"]).toContain(
      getComputedStyle(plain.querySelector("time") as Element, "::after").content,
    );
  });

  it("cuts a line marked data-cut=start at its start, its end in view, in either direction", () => {
    theme("light");
    const el = build(
      '<span class="cp-truncate cp-mono" data-cut="start">/workspace/tracker/internal/server/webui</span>' +
        '<span class="cp-truncate cp-mono" data-cut="start">/ui</span>' +
        '<div dir="rtl"><span class="cp-truncate" data-cut="start">תיקייה ארוכה מאוד של סדרות אנימה ישנות</span>' +
        '<span class="cp-truncate cp-mono" data-cut="start" dir="ltr">/workspace/tracker/internal/server/webui</span></div>',
    );
    el.style.setProperty("--cp-truncate-w", "8rem");
    const [path, short, hebrew, machine] = [
      ...el.querySelectorAll<HTMLElement>(".cp-truncate"),
    ] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    const char = (line: HTMLElement, at: number) => {
      const text = line.firstChild as Text;
      const range = document.createRange();
      range.setStart(text, at < 0 ? text.length + at : at);
      range.setEnd(text, (at < 0 ? text.length + at : at) + 1);
      return range.getBoundingClientRect();
    };
    // WebKit gives a character under the ellipsis an empty box at its edge.
    const shown = (r: DOMRect, box: DOMRect) =>
      r.width > 0 && r.left >= box.left - 1 && r.right <= box.right + 1;
    for (const ltr of [path, machine]) {
      const box = room(ltr);
      expect(Math.abs(char(ltr, -1).right - box.right)).toBeLessThanOrEqual(1);
      expect(shown(char(ltr, -1), box)).toBe(true);
      expect(shown(char(ltr, 0), box)).toBe(false);
    }
    const fits = room(short);
    expect(Math.abs(char(short, 0).left - fits.left)).toBeLessThanOrEqual(1);
    expect(char(short, 0).left).toBeLessThan(char(short, 1).left);
    const box = room(hebrew);
    expect(Math.abs(char(hebrew, -1).left - box.left)).toBeLessThanOrEqual(1);
    expect(shown(char(hebrew, -1), box)).toBe(true);
    expect(shown(char(hebrew, 0), box)).toBe(false);
  });

  it("draws a cut line that is a tip toggle button as the same text, cut at either end", () => {
    theme("light");
    const path = "/workspace/tracker/internal/server/webui";
    const el = build(
      `<span class="cp-truncate cp-mono" data-cut="start">${path}</span>` +
        `<button type="button" class="cp-truncate cp-mono" data-cut="start">${path}</button>` +
        `<span class="cp-truncate">${path}</span>` +
        `<button type="button" class="cp-truncate">${path}</button>`,
    );
    el.style.setProperty("--cp-truncate-w", "8rem");
    const [startSpan, startButton, endSpan, endButton] = [
      ...el.querySelectorAll<HTMLElement>(".cp-truncate"),
    ] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    for (const [span, button] of [
      [startSpan, startButton],
      [endSpan, endButton],
    ] as const) {
      const s = getComputedStyle(span);
      const b = getComputedStyle(button);
      for (const p of [
        "fontFamily",
        "fontSize",
        "fontWeight",
        "lineHeight",
        "color",
        "textAlign",
        "textOverflow",
        "paddingInlineStart",
        "paddingBlockStart",
        "borderInlineStartWidth",
        "backgroundColor",
      ] as const) {
        expect(b[p], p).toBe(s[p]);
      }
      expect(button.getBoundingClientRect().width).toBeCloseTo(
        span.getBoundingClientRect().width,
        0,
      );
    }
    const leaf = (line: HTMLElement, at: number) => {
      const text = line.firstChild as Text;
      const range = document.createRange();
      const i = at < 0 ? text.length + at : at;
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      return range.getBoundingClientRect();
    };
    const box = room(startButton);
    expect(Math.abs(leaf(startButton, -1).right - box.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(leaf(endButton, 0).left - room(endButton).left)).toBeLessThanOrEqual(1);
  });

  it("scrolls a virtual list inside its own 22rem, its rows in flow at the density's height", () => {
    theme("light");
    const item = (i: number) =>
      `<li><div class="cp-list-row"><span class="cp-cell-stack"><a class="cp-truncate" href="#t${String(i)}">Frieren ${String(i)}</a></span><span data-part="end">3 of 26 episodes</span></div></li>`;
    const el = build(
      `<ul class="cp-list" data-virtual><li data-part="spacer" aria-hidden="true"></li>${Array.from({ length: 20 }, (_, i) => item(i)).join("")}</ul>`,
    );
    const list = el.querySelector(".cp-list") as HTMLElement;
    (list.firstElementChild as HTMLElement).style.blockSize = "530px";
    const placed = [...list.querySelectorAll<HTMLElement>(".cp-list-row")];
    expect(list.getBoundingClientRect().height).toBe(352);
    expect(getComputedStyle(list).overflowY).toBe("auto");
    expect(getComputedStyle(list).contain).toBe("strict");
    const [one, two] = placed.map((r) => r.getBoundingClientRect()) as [DOMRect, DOMRect];
    expect(getComputedStyle(placed[0] as Element).position).toBe("static");
    expect([one.height, two.top - one.top]).toEqual([52, 53]);
    // The list's border, the spacer, then the line above the row's item.
    expect(one.top - list.getBoundingClientRect().top).toBe(1 + 530 + 1);
    list.scrollTop = 531;
    expect(Math.round((placed[0] as Element).getBoundingClientRect().top)).toBe(
      Math.round(list.getBoundingClientRect().top + 1),
    );
  });

  it("holds a windowed table's columns still and paints nothing for its spacer row", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><thead><tr><th>Copy</th><th>Verdict</th></tr></thead>' +
        '<tbody data-virtual><tr data-part="spacer" aria-hidden="true"><td colspan="2"></td></tr>' +
        "<tr><td>Frieren: Beyond Journey&apos;s End, with a title long enough to widen its column</td><td>On the best</td></tr>" +
        '<tr data-skeleton aria-hidden="true"><td><span class="cp-skeleton"></span></td><td><span class="cp-skeleton"></span></td></tr></tbody></table>',
    );
    const table = el.querySelector("table") as HTMLTableElement;
    const spacer = table.tBodies[0]?.rows[0] as HTMLTableRowElement;
    spacer.style.blockSize = "5px";
    expect(getComputedStyle(table).tableLayout).toBe("fixed");
    const [copy, verdict] = [...(table.tHead?.rows[0]?.cells ?? [])].map(
      (th) => th.getBoundingClientRect().width,
    );
    expect(copy).toBe(verdict);
    expect(spacer.getBoundingClientRect().height).toBe(5);
    // Its line below is a row's width, as the rows beside it share it, and
    // unseen; the first spacer has no line above, as the first row has none.
    const cell = getComputedStyle(spacer.cells[0] as Element);
    expect([cell.paddingTop, cell.borderTopWidth, cell.borderBottomWidth]).toEqual([
      "0px",
      "0px",
      "1px",
    ]);
    expect(cell.borderBottomColor).toBe("rgba(0, 0, 0, 0)");
    const bar = table.querySelector(".cp-skeleton") as HTMLElement;
    const td = bar.parentElement as HTMLElement;
    expect(bar.getBoundingClientRect().width / td.clientWidth).toBeLessThan(0.8);
  });

  it.skipIf(!emulates)(
    "outlines a selected row in forced colours, where its fill is dropped",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build(conversation('aria-current="page"'));
      expect(getComputedStyle(row(el)).outlineStyle).toBe("solid");
    },
  );

  const BOX = '<input class="cp-checkbox" type="checkbox">';
  const BOX_ON = '<input class="cp-checkbox" type="checkbox" checked>';
  const RADIO_ON = '<input class="cp-radio" type="radio" name="r" checked>';
  const item = (lead = "", attrs = "", tag = "a") =>
    `<li><${tag} class="cp-list-row" ${tag === "a" ? 'href="#l"' : ""} ${attrs}>${lead}<span class="cp-cell-stack">Frieren<small>Sonarr, TV, 2023</small></span><span data-part="end"><time>4 min ago</time><span class="cp-cluster"><span class="cp-badge" data-variant="quiet">3</span></span></span></${tag}></li>`;

  it("runs a compact row's time and count along its one line", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list" data-density="compact"><li><a class="cp-list-row" href="#l"><span class="cp-cell-stack">Frieren</span><span data-part="end"><time>4 min ago</time><span class="cp-cluster"><span class="cp-badge" data-variant="quiet">3</span></span></span></a></li></ul>',
    );
    expect(row(el).getBoundingClientRect().height).toBe(50);
    const [time, count] = ["time", ".cp-badge"].map((s) =>
      (el.querySelector(s) as Element).getBoundingClientRect(),
    ) as [DOMRect, DOMRect];
    expect(count.left - time.right).toBeCloseTo(8, 0);
    expect(time.top + time.height / 2).toBeCloseTo(count.top + count.height / 2, 0);
  });

  it("sizes an avatar and a 2:3 cover lead by the list's density", () => {
    theme("light");
    const lead = (density: string, part: string) => {
      const el = build(`<ul class="cp-list" ${density}>${item(part)}</ul>`);
      const box = (
        el.querySelector(".cp-list-row > :first-child") as Element
      ).getBoundingClientRect();
      return [box.width, box.height];
    };
    const avatar = '<span class="cp-avatar">CP</span>';
    const cover = '<span class="cp-cover"><span class="cp-icon"></span></span>';
    expect(lead('data-density="compact"', avatar)).toEqual([24, 24]);
    expect(lead('data-density="control"', avatar)).toEqual([24, 24]);
    expect(lead("", avatar)).toEqual([32, 32]);
    expect(lead('data-density="tall"', avatar)).toEqual([40, 40]);
    expect(lead('data-density="compact"', cover)).toEqual([22, 33]);
    expect(lead('data-density="control"', cover)).toEqual([22, 33]);
    expect(lead("", cover)).toEqual([32, 48]);
    expect(lead('data-density="tall"', cover)).toEqual([40, 60]);
  });

  // A list's attributes reach the rows through properties every list sets,
  // so a list in a row's disclosure, such as a job's steps, is set by its
  // own attributes and never takes its parent's.
  it("sets a list nested in a row by its own attributes, never its parent's", () => {
    theme("light");
    const inner = (attrs: string) =>
      `<ul class="cp-list" ${attrs}><li><div class="cp-list-row"><span class="cp-avatar">CP</span><span class="cp-cell-stack"><span>Scan</span></span><span data-part="end"><time datetime="2026-11-12T14:02:00Z" data-cp-tip="12 Nov 2026, 14:02">now</time><span class="cp-badge">2</span></span></div></li></ul>`;
    const measure = (r: HTMLElement) => {
      const box = r.getBoundingClientRect();
      const avatar = (r.querySelector(".cp-avatar") as Element).getBoundingClientRect();
      const cs = getComputedStyle(r);
      return {
        height: box.height,
        lead: [avatar.left - box.left, avatar.width],
        end: getComputedStyle(r.querySelector('[data-part="end"]') as Element).display,
        align: cs.alignItems,
        container: cs.containerType,
        tip: getComputedStyle(r.querySelector("time") as Element, "::after").content,
      };
    };
    const nested = (outer: string, attrs: string) => {
      const el = build(
        `<ul class="cp-list" ${outer}><li><div class="cp-list-row"><span class="cp-cell-stack"><span>Full check</span></span><details open><summary>Steps</summary>${inner(attrs)}</details></div></li></ul>`,
      );
      el.style.inlineSize = "48rem";
      const [parent, row] = el.querySelectorAll<HTMLElement>(".cp-list-row") as unknown as [
        HTMLElement,
        HTMLElement,
      ];
      return { ...measure(row), parent: getComputedStyle(parent) };
    };
    const alone = (attrs: string) =>
      measure(build(inner(attrs)).querySelector(".cp-list-row") as HTMLElement);
    const regular = nested('data-density="compact"', "");
    expect([regular.height, regular.lead, regular.end]).toEqual([
      alone("").height,
      [16, 32],
      "grid",
    ]);
    const compact = nested('data-density="tall"', 'data-density="compact"');
    expect([compact.height, compact.lead, compact.end]).toEqual([50, [8, 24], "flex"]);
    const one = nested('data-lines="wrap"', "");
    expect([one.parent.alignItems, one.parent.containerType]).toEqual(["start", "inline-size"]);
    expect([one.align, one.container]).toEqual(["center", "normal"]);
    expect(["none", "normal"]).toContain(one.tip);
    const wrap = nested("", 'data-lines="wrap"');
    expect([wrap.align, wrap.container]).toEqual(["start", "inline-size"]);
    expect(wrap.tip).toContain("(");
  });

  // A popup shell sets the same properties as a control list, so a row in
  // a menu, a listbox, a select panel or a palette is a control row, also
  // inside a row of another list.
  it("sets a row in a popup shell as a control list's row, whatever list holds the shell", () => {
    theme("light");
    const control = (
      build('<div style="block-size: var(--cp-control-h-sm)"></div>').firstElementChild as Element
    ).getBoundingClientRect().height;
    for (const shell of ["cp-menu", "cp-listbox", "cp-select-panel", "cp-palette"]) {
      for (const outer of [
        "",
        '<ul class="cp-list" data-density="tall" data-lines="wrap"><li><div class="cp-list-row"><span class="cp-cell-stack">Frieren</span>',
      ]) {
        const el = build(
          `${outer}<div class="${shell}"><div class="cp-list-row"><span class="cp-avatar">CP</span><span class="cp-cell-stack"><span>Rename</span></span></div></div>${outer === "" ? "" : "</div></li></ul>"}`,
        );
        const r = el.querySelector(`.${shell} > .cp-list-row`) as HTMLElement;
        const box = r.getBoundingClientRect();
        const avatar = (r.querySelector(".cp-avatar") as Element).getBoundingClientRect();
        const at = `${shell}${outer === "" ? "" : " in a wrap row"}`;
        expect(box.height, at).toBe(control);
        expect([avatar.left - box.left, avatar.width], at).toEqual([8, 24]);
        expect(getComputedStyle(r).alignItems, at).toBe("center");
        expect(getComputedStyle(r).containerType, at).toBe("normal");
      }
    }
  });

  it("drops a plain list's box, and a divider-free list's lines for rounded fills a hairline apart", () => {
    theme("light");
    const el = build(
      `<ul class="cp-list" data-surface="plain">${item()}${item()}</ul><ul class="cp-list" data-divider="none">${item()}${item()}</ul><ul class="cp-list" data-surface="plain" data-divider="none">${item()}</ul>`,
    );
    const [plain, boxed, bare] = [...el.querySelectorAll<HTMLElement>(".cp-list")] as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    const cs = getComputedStyle(plain);
    expect([cs.borderTopWidth, cs.borderTopLeftRadius, cs.backgroundColor]).toEqual([
      "0px",
      "0px",
      "rgba(0, 0, 0, 0)",
    ]);
    expect(getComputedStyle(plain.children[1] as Element).borderTopWidth).toBe("1px");
    const [one, two] = [...boxed.querySelectorAll(".cp-list-row")] as [HTMLElement, HTMLElement];
    expect(getComputedStyle(boxed.children[1] as Element).borderTopWidth).toBe("0px");
    expect(getComputedStyle(one).borderTopLeftRadius).toBe("4px");
    expect(two.getBoundingClientRect().top - one.getBoundingClientRect().bottom).toBe(1);
    expect(one.getBoundingClientRect().left - boxed.getBoundingClientRect().left).toBe(5);
    const lone = bare.querySelector(".cp-list-row") as HTMLElement;
    expect(lone.getBoundingClientRect().left).toBe(bare.getBoundingClientRect().left);
  });

  it("gives an open and a checked row one selected look, readable in both themes, and a list row's aria-selected none", () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const el = build(
        `<ul class="cp-list">${item("", 'aria-current="page"')}${item(BOX_ON, "", "label")}${item(RADIO_ON, "", "label")}${item(BOX, "", "label")}${item("", 'aria-selected="true"', "div")}${item("", 'type="button" aria-pressed="true"', "button")}</ul>`,
      );
      const rows = [...el.querySelectorAll<HTMLElement>(".cp-list-row")];
      const selected = resolved("var(--cp-selected)", "backgroundColor");
      const ink = resolved("var(--cp-accent-12)");
      const muted = resolved("var(--cp-ink-muted)");
      const look = (r: HTMLElement) => {
        const [cs, line, time, badge] = [
          r,
          r.querySelector("small"),
          r.querySelector("time"),
          r.querySelector(".cp-badge"),
        ].map((n) => getComputedStyle(n as Element)) as [
          CSSStyleDeclaration,
          CSSStyleDeclaration,
          CSSStyleDeclaration,
          CSSStyleDeclaration,
        ];
        return [
          cs.backgroundColor,
          cs.color,
          cs.fontWeight,
          line.color,
          line.fontWeight,
          time.fontWeight,
          badge.backgroundColor,
          badge.color,
        ];
      };
      for (const r of rows.slice(0, 3)) {
        expect(look(r)).toEqual([
          selected,
          ink,
          "500",
          muted,
          "400",
          "400",
          resolved("var(--cp-accent)", "backgroundColor"),
          resolved("var(--cp-on-accent)"),
        ]);
      }
      for (const r of rows.slice(3)) {
        r.style.transition = "none";
        expect(look(r).slice(0, 3)).toEqual(["rgba(0, 0, 0, 0)", resolved("var(--cp-ink)"), "400"]);
      }
      expect(contrast(ink, selected)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(muted, selected)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("inks a selected row's title link as the row, until it is focused", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row" aria-current="true"><span class="cp-cell-stack"><a href="#t">Frieren</a><small>Sonarr, TV, 2023</small></span></div></li></ul>',
    );
    const link = el.querySelector("a") as HTMLElement;
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-accent-12)"));
    link.focus({ focusVisible: true } as FocusOptions);
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-accent-ink)"));
  });

  it("keeps the selected fill on a hovered checked or open row, under the pressed fill", async () => {
    theme("light");
    const el = build(
      `<ul class="cp-list">${item(BOX_ON, "", "label")}${item("", 'aria-current="page"')}</ul>`,
    );
    const selected = resolved("var(--cp-selected)", "backgroundColor");
    for (const r of el.querySelectorAll<HTMLElement>(".cp-list-row")) {
      r.style.transition = "none";
      await userEvent.hover(r);
      expect(getComputedStyle(r).backgroundColor).toBe(selected);
    }
    const toggle = el.querySelector("label") as HTMLElement;
    toggle.toggleAttribute("data-cp-pressed", true);
    expect(getComputedStyle(toggle).backgroundColor).toBe(washIn(toggle, "--cp-wash-active"));
    await userEvent.unhover(toggle);
  });

  it("fades a checkbox or radio row's wash and its count over 240ms, and a link row's wash at once", () => {
    theme("light");
    const el = build(
      `<ul class="cp-list">${item(BOX, "", "label")}${item(RADIO_ON, "", "label")}${item()}</ul>`,
    );
    const [box, radio, link] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    for (const row of [box, radio]) {
      const badge = getComputedStyle(row.querySelector(".cp-badge") as Element);
      expect(getComputedStyle(row).transitionDuration).toBe("0.24s, 0.24s");
      expect(badge.transitionProperty).toBe("background-color, color");
      expect(badge.transitionDuration).toBe("0.24s, 0.24s");
    }
    expect(getComputedStyle(link).transitionDuration).toBe("0.09s");
  });

  it("lands a checkbox row's wash and its count at once under reduced motion", async () => {
    theme("light");
    await reduceMotion();
    const el = build(`<ul class="cp-list">${item(BOX, "", "label")}</ul>`);
    const row = el.querySelector(".cp-list-row") as HTMLElement;
    expect(getComputedStyle(row).transitionDuration).toBe("0s");
    expect(getComputedStyle(row.querySelector(".cp-badge") as Element).transitionDuration).toBe(
      "0s",
    );
  });

  it.skipIf(!emulates)(
    "outlines a checked box or radio row in forced colours, as the open one",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build(
        `<ul class="cp-list">${item(BOX_ON, "", "label")}${item(RADIO_ON, "", "label")}</ul>`,
      );
      for (const r of el.querySelectorAll(".cp-list-row")) {
        expect(getComputedStyle(r).outlineStyle).toBe("solid");
      }
    },
  );

  it("draws no box for a list a script has not filled, and its rows once it has", () => {
    theme("light");
    const el = build('<div><ul class="cp-list"></ul><ul class="cp-list">\n  </ul></div>');
    const [list, spaced] = el.querySelectorAll<HTMLElement>(".cp-list");
    expect(getComputedStyle(list as HTMLElement).display).toBe("none");
    expect(getComputedStyle(spaced as HTMLElement).display).toBe("none");
    (list as HTMLElement).setHTMLUnsafe(item());
    expect(getComputedStyle(list as HTMLElement).display).toBe("grid");
  });

  it("wraps a name with no break point inside its row rather than widening it", () => {
    theme("light");
    const el = build(
      `<ul class="cp-list" style="inline-size: 16rem"><li><div class="cp-list-row"><span class="cp-cell-stack">${"x".repeat(80)}.ass</span></div></li></ul>`,
    );
    const row = el.querySelector(".cp-list-row") as HTMLElement;
    const name = (row.querySelector(".cp-cell-stack") as Element).getBoundingClientRect();
    expect(name.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
    expect(name.height).toBeGreaterThan(40);
  });

  it("heads a group in ink at 13px and the heading weight, lined up with a plain list's rows", () => {
    theme("light");
    const el = build(
      `<h3 class="cp-list-heading">Verdict</h3><ul class="cp-list" data-surface="plain" data-density="control">${item(`${BOX}<span class="cp-swatch"></span>`, "", "label")}</ul><h3 class="cp-list-heading">Today</h3><ul class="cp-list" data-surface="plain">${item('<span class="cp-icon"></span>')}</ul><h3 class="cp-list-heading">Library</h3><ul class="cp-list">${item()}</ul>`,
    );
    const heads = [...el.querySelectorAll<HTMLElement>(".cp-list-heading")];
    const lists = [...el.querySelectorAll<HTMLElement>(".cp-list")];
    const textLeft = (h: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(h);
      return range.getBoundingClientRect().left;
    };
    const cs = getComputedStyle(heads[0] as Element);
    expect([cs.fontSize, cs.fontWeight, cs.color]).toEqual([
      "13px",
      "700",
      resolved("var(--cp-ink)"),
    ]);
    expect(cs.marginTop).toBe("0px");
    expect(getComputedStyle(heads[1] as Element).marginTop).toBe("16px");
    heads.forEach((h, i) => {
      expect(
        (lists[i] as Element).getBoundingClientRect().top - h.getBoundingClientRect().bottom,
      ).toBe(8);
    });
    const leadOf = (list: HTMLElement) =>
      (list.querySelector(".cp-list-row > :first-child") as Element).getBoundingClientRect().left;
    const [compact, plain, boxed] = lists as [HTMLElement, HTMLElement, HTMLElement];
    const [overCompact, overPlain, overBoxed] = heads as [HTMLElement, HTMLElement, HTMLElement];
    expect(textLeft(overCompact)).toBeCloseTo(leadOf(compact), 0);
    expect(textLeft(overPlain)).toBeCloseTo(leadOf(plain), 0);
    expect(textLeft(overBoxed)).toBeCloseTo(boxed.getBoundingClientRect().left, 0);
  });

  const ordered = (lifted = "") =>
    `<ol class="cp-list cp-reorder"><li ${lifted}><div class="cp-list-row"><span data-part="handle"></span><span data-part="rank">1</span><span class="cp-cell-stack">Japanese</span><span data-part="move"><button class="cp-button" data-size="sm" type="button">Up</button></span></div></li><li><div class="cp-list-row">English</div></li></ol>`;

  it("makes a reorder handle a grab cursor that takes no touch gesture", () => {
    theme("light");
    const el = build(ordered());
    const handle = el.querySelector('[data-part="handle"]') as Element;
    expect(getComputedStyle(handle).touchAction).toBe("none");
    expect(getComputedStyle(handle).cursor).toBe("grab");
  });

  it("puts a reorder item's moves at the end of its line and its rank in muted figures", () => {
    theme("light");
    const el = build(ordered());
    const r = row(el);
    const moves = (r.querySelector('[data-part="move"]') as Element).getBoundingClientRect();
    expect(moves.right).toBeCloseTo(r.getBoundingClientRect().right - 16, 1);
    const rank = getComputedStyle(r.querySelector('[data-part="rank"]') as Element);
    expect(rank.color).toBe(resolved("var(--cp-ink-muted)"));
    expect(rank.fontSize).toBe("13px");
    expect(rank.fontVariantNumeric).toBe("tabular-nums");
  });

  it("slides reorder items on the move curve only during a drag, and lifts a dragged one above the others", () => {
    theme("light");
    const rest = build(ordered());
    expect(getComputedStyle(rest.querySelectorAll("li")[1] as Element).transitionDuration).toBe(
      "0s",
    );
    const el = build(ordered("data-cp-lifted"));
    el.querySelector("ol")?.setAttribute("data-cp-dragging", "");
    const [lifted, other] = [...el.querySelectorAll("li")].map((li) => getComputedStyle(li)) as [
      CSSStyleDeclaration,
      CSSStyleDeclaration,
    ];
    expect(other.transitionProperty).toBe("translate");
    expect(other.transitionDuration).toBe("0.24s");
    expect(other.transitionTimingFunction).toBe("cubic-bezier(0.4, 0, 0.2, 1)");
    expect(lifted.transitionDuration).toBe("0s");
    expect(lifted.boxShadow).not.toBe("none");
    expect(lifted.backgroundColor).toBe(resolved("var(--cp-surface-raised)", "backgroundColor"));
    expect(lifted.cursor).toBe("grabbing");
    expect(Number(lifted.zIndex)).toBeGreaterThan(0);
  });

  it("rounds a lifted card, but not a lifted row of a list that clips its corners", () => {
    theme("light");
    const cards = build(
      '<ol class="cp-stack cp-reorder"><li data-cp-lifted><section class="cp-panel">OpenSubtitles</section></li></ol>',
    );
    const card = getComputedStyle(cards.querySelector("li") as Element);
    expect(card.listStyleType).toBe("none");
    expect(card.borderTopLeftRadius).not.toBe("0px");
    const rows = build(ordered("data-cp-lifted"));
    expect(getComputedStyle(rows.querySelector("li") as Element).borderTopLeftRadius).toBe("0px");
  });

  it.skipIf(!emulates)("moves reorder items at once under reduced motion", async () => {
    theme("light");
    await media("prefers-reduced-motion", "reduce");
    const el = build(ordered());
    expect(getComputedStyle(el.querySelectorAll("li")[1] as Element).transitionDuration).toBe("0s");
  });

  it.skipIf(!emulates)(
    "outlines a lifted item in forced colours, where its shadow is dropped",
    async () => {
      theme("light");
      await media("forced-colors", "active");
      const el = build(ordered("data-cp-lifted"));
      const cs = getComputedStyle(el.querySelector("li") as Element);
      expect(cs.outlineStyle).toBe("solid");
      expect(cs.outlineColor).toBe(resolved("CanvasText"));
    },
  );

  // A message: a sentence row on a card, its body the markdown renderer's
  // prose, holding a time and a small of its author's own.
  const message = (attrs = "") =>
    `<li><div class="cp-list-row"${attrs} tabindex="-1"><div class="cp-cell-stack"><p><a href="#a">kiro</a></p><h4>Feed scroll</h4><div class="cp-prose"><p>The reservation is yours.</p><p>Until <time datetime="11:30">11:30</time>, <small>then codex</small>.</p></div></div><span data-part="end"><time datetime="2026-11-11T10:00">4m ago</time></span></div></li>`;
  const thread = (items: string) =>
    build(
      `<ol class="cp-list" data-surface="card" data-lines="wrap" aria-label="Messages" style="inline-size: 30rem">${items}</ol>`,
    );

  it("keeps a message's prose paragraphs the prose's gap apart, its author's time at the prose's size and ink", () => {
    theme("light");
    const el = thread(message());
    const [one, two] = [...el.querySelectorAll(".cp-prose > p")] as [Element, Element];
    const size = Number.parseFloat(getComputedStyle(two).fontSize);
    expect(two.getBoundingClientRect().top - one.getBoundingClientRect().bottom).toBeCloseTo(
      Math.max(12, size),
      0,
    );
    const prose = getComputedStyle(el.querySelector(".cp-prose") as Element);
    const own = getComputedStyle(el.querySelector(".cp-prose time") as Element);
    expect([own.fontSize, own.color]).toEqual([prose.fontSize, prose.color]);
    const end = getComputedStyle(el.querySelector('[data-part="end"] > time') as Element);
    expect([end.fontSize, end.color]).toEqual(["13px", resolved("var(--cp-ink-muted)")]);
  });

  it("draws the author in ink at the medium weight, accent under a mouse and on keyboard focus", async () => {
    theme("light");
    const el = thread(message());
    const a = el.querySelector(".cp-cell-stack > p > a") as HTMLAnchorElement;
    a.style.transition = "none";
    const ink = resolved("var(--cp-ink)");
    const accent = resolved("var(--cp-accent-ink)");
    expect([getComputedStyle(a).color, getComputedStyle(a).fontWeight]).toEqual([ink, "500"]);
    await userEvent.hover(a);
    expect(getComputedStyle(a).color).toBe(accent);
    await userEvent.unhover(a);
    a.focus({ focusVisible: true } as FocusOptions);
    expect(getComputedStyle(a).color).toBe(accent);
  });

  it("leaves a link in a message's prose a link in the accent, not the author's ink", () => {
    theme("light");
    const el = thread(
      '<li><div class="cp-list-row"><div class="cp-cell-stack"><p><a href="#a">kiro</a></p><div class="cp-prose"><p><a href="#b">the scroll fix</a> merged.</p></div></div></div></li>',
    );
    const link = el.querySelector(".cp-prose a") as Element;
    expect(getComputedStyle(link).color).not.toBe(resolved("var(--cp-ink)"));
  });

  // A docked wide list and detail holding a conversation of `n` messages.
  const wide = (n: number, width = 1200) => {
    const el = build(
      `<div class="cp-list-detail" data-variant="wide" data-cp-docked><ul class="cp-list"><li>Row</li></ul><section class="cp-detail"><header><h2>internal/feed</h2></header><div class="cp-detail-body"><ol class="cp-list" data-surface="card" data-lines="wrap">${message().repeat(n)}</ol></div></section></div>`,
    );
    el.style.inlineSize = `${String(width)}px`;
    return el;
  };

  it("gives the wide list 30% of the box within 16rem and 22rem, and its docked detail the rest", () => {
    theme("light");
    for (const [width, list] of [
      [1400, 352],
      [1000, 300],
      [832, 256],
    ] as const) {
      const el = wide(2, width);
      const [l, d] = [".cp-list", ".cp-detail"].map(
        (s) => (el.querySelector(s) as Element).getBoundingClientRect().width,
      ) as [number, number];
      expect(l, `list at ${String(width)}`).toBeCloseTo(list, 0);
      expect(d, `detail at ${String(width)}`).toBeCloseTo(width - list - 16, 0);
    }
  });

  it("holds the wide docked detail to the window, scrolling the conversation inside its body", () => {
    theme("light");
    const el = wide(30);
    const detail = el.querySelector(".cp-detail") as HTMLElement;
    const body = el.querySelector(".cp-detail-body") as HTMLElement;
    expect(getComputedStyle(detail).position).toBe("sticky");
    expect(detail.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight + 0.5);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  });

  it("keeps a docked list's rows at their own height beside a taller detail, the wide list too", () => {
    theme("light");
    for (const variant of ["", ' data-variant="wide"']) {
      const el = build(
        `<div class="cp-list-detail"${variant} data-cp-docked><ul class="cp-list"><li><a class="cp-list-row" href="#a"><span class="cp-cell-stack">A</span></a></li><li><a class="cp-list-row" href="#b"><span class="cp-cell-stack">B</span></a></li></ul><section class="cp-detail"><header><h2>internal/feed</h2></header><div class="cp-detail-body"><div style="block-size: 40rem"></div></div></section></div>`,
      );
      el.style.inlineSize = "1200px";
      const row = (el.querySelector(".cp-list-row") as Element).getBoundingClientRect().height;
      expect(row, variant).toBeCloseTo(52, 0);
      const [list, detail] = [".cp-list", ".cp-detail"].map(
        (s) => (el.querySelector(s) as Element).getBoundingClientRect().height,
      ) as [number, number];
      expect(list, variant).toBeCloseTo(2 * 52 + 3, 0);
      expect(detail, variant).toBeGreaterThan(list);
      el.remove();
    }
  });

  it("wraps a path in a detail's heading rather than push its close button out", () => {
    theme("light");
    const el = build(
      `<section class="cp-detail" style="inline-size: 16rem"><header><h2 class="cp-mono">/workspace/tracker/internal/feed/scroll/keeping</h2><button class="cp-button" data-variant="quiet" type="button" aria-label="Close">x</button></header></section>`,
    );
    const detail = (el.querySelector(".cp-detail") as Element).getBoundingClientRect();
    const close = (el.querySelector("button") as Element).getBoundingClientRect();
    expect(close.right).toBeLessThanOrEqual(detail.right + 0.5);
  });
});

describe("css/system.css data tables", () => {
  const resolve = (value: string, property: "color" | "backgroundColor" = "color"): string => {
    const h = host("");
    h.style[property] = value;
    return getComputedStyle(h)[property];
  };

  it("draws a sort button's arrow from the stylesheet, shown on the sorted column and turned over for descending", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><thead><tr>' +
        '<th><button class="cp-sort" type="button">Title</button></th>' +
        '<th aria-sort="ascending"><button class="cp-sort" type="button">Size</button></th>' +
        '<th aria-sort="descending"><button class="cp-sort" type="button">Added</button></th>' +
        "</tr></thead></table>",
    );
    const [off, up, down] = [...el.querySelectorAll(".cp-sort")].map((b) =>
      getComputedStyle(b, "::after"),
    );
    expect(off?.maskImage).toMatch(/^url\(/);
    expect([off?.opacity, up?.opacity, down?.opacity]).toEqual(["0", "1", "1"]);
    expect([up?.rotate, down?.rotate]).toEqual(["none", "180deg"]);
  });

  it.skipIf(!emulates)("keeps a sort arrow in the button's ink in forced colours", async () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><thead><tr><th aria-sort="ascending"><button class="cp-sort" type="button">Title</button></th></tr></thead></table>',
    );
    await media("forced-colors", "active");
    const button = el.querySelector(".cp-sort") as HTMLElement;
    expect(getComputedStyle(button, "::after").backgroundColor).toBe(
      resolve("ButtonText", "backgroundColor"),
    );
  });

  it("draws no title inside a table: a caption keeps the table's own type", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><caption>Library</caption><tbody><tr><td>Mushishi</td></tr></tbody></table>',
    );
    const [caption, cell] = ["caption", "td"].map((s) =>
      getComputedStyle(el.querySelector(s) as Element),
    ) as [CSSStyleDeclaration, CSSStyleDeclaration];
    expect(caption.fontSize).toBe(cell.fontSize);
    expect(caption.color).toBe(cell.color);
  });

  it("hugs a number column and a bar column to their widest cell, the text column taking the rest", () => {
    theme("light");
    const el = build(
      '<table class="cp-table" style="inline-size: 800px"><thead><tr><th data-col="num">Slot</th><th>Name</th><th data-bar>Sent</th><th data-col="num">Size</th></tr></thead>' +
        '<tbody><tr><td data-col="num">1</td><td>On the best</td><td data-bar><data value="9">9</data></td><td data-col="num">33.0 GB</td></tr>' +
        '<tr><td data-col="num">12</td><td>Missing</td><td data-bar><data value="3">3</data></td><td data-col="num">1.4 GB</td></tr></tbody></table>',
    );
    const head = [...el.querySelectorAll("thead th")] as HTMLElement[];
    for (const i of [0, 2, 3]) {
      const th = head[i] as HTMLElement;
      const cs = getComputedStyle(th);
      const pad = parseFloat(cs.paddingInlineStart) + parseFloat(cs.paddingInlineEnd);
      const widest = Math.max(
        ...[...el.querySelectorAll(`tr > :nth-child(${String(i + 1)})`)].map((c) => {
          const words = document.createRange();
          words.selectNodeContents(c);
          return words.getBoundingClientRect().width;
        }),
      );
      expect(th.getBoundingClientRect().width).toBeLessThanOrEqual(widest + pad + 1);
    }
    expect((head[1] as HTMLElement).getBoundingClientRect().width).toBeGreaterThan(500);
  });

  it("centres a one-line cell in a two-line row, and never breaks a number or a date", () => {
    theme("light");
    const el = build(
      '<table class="cp-table" style="inline-size: 200px"><tbody><tr><td><div class="cp-cell-stack">Frieren<span class="cp-meta">TV, 2023</span></div></td>' +
        '<td data-col="num">1.4 GB</td><td><time datetime="2023-10-20">2023-10-20</time></td></tr></tbody></table>',
    );
    const [, size, added] = [...el.querySelectorAll("td")] as HTMLElement[];
    const row = (el.querySelector("tr") as Element).getBoundingClientRect();
    for (const cell of [size, added]) {
      const words = document.createRange();
      words.selectNodeContents(cell as HTMLElement);
      expect(new Set([...words.getClientRects()].map((r) => Math.round(r.bottom))).size).toBe(1);
      const box = words.getBoundingClientRect();
      expect(Math.abs(box.top + box.height / 2 - (row.top + row.height / 2))).toBeLessThanOrEqual(
        1,
      );
    }
  });

  it("insets a title cell's 2:3 cover 6px from its row's edges, in a cell or a row's header", () => {
    theme("light");
    const cell = (tag: "td" | "th") =>
      `<tr><${tag}><div class="cp-title-cell"><span class="cp-cover" data-harmony="4"><span class="cp-icon" data-cp-icon="tv"></span></span>` +
      `<div class="cp-cell-stack"><a href="#t">Mushishi</a><span class="cp-meta">TV, 2005</span></div></div></${tag}></tr>`;
    const el = build(`<table class="cp-table"><tbody>${cell("td")}${cell("th")}</tbody></table>`);
    const radius = getComputedStyle(
      host("", { style: "border-radius: var(--cp-radius-control)" }),
    ).borderStartStartRadius;
    for (const row of el.querySelectorAll("tr")) {
      const cover = row.querySelector(".cp-cover") as Element;
      const box = cover.getBoundingClientRect();
      const cs = getComputedStyle(row.cells[0] as Element);
      expect([box.width, box.height]).toEqual([32, 48]);
      expect([cs.paddingBlockStart, cs.paddingBlockEnd]).toEqual(["6px", "6px"]);
      expect(
        (row.cells[0] as Element).getBoundingClientRect().height - box.height,
      ).toBeLessThanOrEqual(13);
      expect(getComputedStyle(cover).borderStartStartRadius).toBe(radius);
      expect((cover.querySelector(".cp-icon") as Element).getBoundingClientRect().width).toBe(16);
    }
  });

  it("lays the filters in force in a wrapping row whose chips arrive still and shrink away", () => {
    theme("light");
    const el = build(
      '<span class="cp-token" id="field-chip"><span>a</span><button type="button"></button></span>' +
        '<div class="cp-active-filters"><span class="cp-token"><span>Kind: TV</span><button type="button"></button></span>' +
        '<span class="cp-token" data-cp-leaving><span>Verdict: Best</span><button type="button"></button></span></div>',
    );
    const row = getComputedStyle(el.querySelector(".cp-active-filters") as Element);
    expect([row.display, row.flexWrap, row.columnGap]).toEqual(["flex", "wrap", "8px"]);
    const [still, leaving] = [...el.querySelectorAll(".cp-active-filters > .cp-token")].map(
      (c) => getComputedStyle(c).animationName,
    );
    expect(getComputedStyle(el.querySelector("#field-chip") as Element).animationName).toBe(
      "cp-token-in",
    );
    expect([still, leaving]).toEqual(["none", "cp-token-out"]);
  });

  it("turns an open row's chevron to point down, in either direction of text", () => {
    theme("light");
    const row = (dir: string, open: string) =>
      `<tr dir="${dir}"><td data-col="expand"><button type="button" aria-expanded="${open}">` +
      '<span class="cp-icon" data-cp-icon="chevron-right"></span></button></td></tr>';
    const el = build(
      `<table class="cp-table"><tbody>${row("ltr", "false")}${row("ltr", "true")}${row("rtl", "true")}</tbody></table>`,
    );
    const turns = [...el.querySelectorAll(".cp-icon")].map((i) => getComputedStyle(i).rotate);
    expect(turns).toEqual(["none", "90deg", "-90deg"]);
  });

  it("gives a detail row its content's height, the padding on the cell's one child", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><tbody><tr data-part="detail"><td>' +
        '<div><p style="margin: 0; line-height: 12px">Same episode</p></div></td></tr></tbody></table>',
    );
    const cell = el.querySelector("td") as Element;
    expect(getComputedStyle(cell.firstElementChild as Element).paddingBlock).toBe("16px 20px");
    expect(cell.getBoundingClientRect().height).toBe(48);
  });

  it("starts a detail row's content in line with its row's first data column", () => {
    theme("light");
    const el = build(
      '<table class="cp-table"><tbody><tr><td data-col="expand">' +
        '<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-expanded="true">' +
        '<span class="cp-icon" data-cp-icon="chevron-right"></span></button></td>' +
        "<td><strong>Arid</strong></td></tr>" +
        '<tr data-part="detail"><td colspan="2"><div><p style="margin: 0">Same episode</p></div></td></tr>' +
        "</tbody></table>",
    );
    const title = (el.querySelector("strong") as Element).getBoundingClientRect();
    const fact = (el.querySelector("p") as Element).getBoundingClientRect();
    expect(fact.left).toBe(title.left);
  });

  const historyEvent = (tone: string, more = "") =>
    `<li><div class="cp-list-row"><span data-part="mark" data-tone="${tone}"><span class="cp-icon" data-cp-icon="plus"></span></span>` +
    `<div><p><strong>Added</strong> from Sonarr</p>${more}</div><span data-part="end"><time>today</time></span></div></li>`;
  const timeline = (events: string, attrs = 'data-surface="plain"') =>
    `<ol class="cp-list" data-divider="timeline" data-lines="wrap" ${attrs}>${events}</ol>`;

  const day = (name: string) => `<li><h3 class="cp-list-heading">${name}</h3></li>`;
  const foot =
    '<li class="cp-list-foot"><button class="cp-button" type="button">Load older</button></li>';

  it("draws a mark in a row's end as its glyph alone, at the end's icon size and in the accent", () => {
    theme("light");
    const el = build(
      '<ul class="cp-list" data-surface="card" data-lines="wrap"><li><div class="cp-list-row"><span data-part="mark"><span class="cp-icon" data-cp-icon="plus"></span></span>' +
        '<div class="cp-cell-stack"><p>Merge the scroll fix first.</p></div><span data-part="end"><time>today</time>' +
        '<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="Read by 3 of 4"><span class="cp-icon" data-cp-icon="check-check"></span></button>' +
        '<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="Read by 4 of 4"><span data-part="mark"><span class="cp-icon" data-cp-icon="check-check"></span></span></button>' +
        "</span></div></li></ul>",
    );
    const [lead, end] = [...el.querySelectorAll<HTMLElement>('[data-part="mark"]')] as [
      HTMLElement,
      HTMLElement,
    ];
    const [some, all] = [...el.querySelectorAll<HTMLElement>("button .cp-icon")] as [
      HTMLElement,
      HTMLElement,
    ];
    const box = (n: Element) => {
      const r = n.getBoundingClientRect();
      return [r.width, r.height];
    };
    expect(box(all)).toEqual(box(some));
    expect(box(end)).toEqual(box(some));
    const cs = getComputedStyle(end);
    expect([cs.backgroundColor, cs.borderRadius]).toEqual(["rgba(0, 0, 0, 0)", "0px"]);
    expect(getComputedStyle(all).backgroundColor).toBe(getComputedStyle(lead).color);
    expect(getComputedStyle(some).backgroundColor).not.toBe(getComputedStyle(lead).color);
    expect((all.closest("button") as Element).getBoundingClientRect().height).toBe(
      (some.closest("button") as Element).getBoundingClientRect().height,
    );
  });

  it("heads each day of a timeline with a group heading item, lined up with its marks", () => {
    theme("light");
    const el = build(
      timeline(
        day("Today") + historyEvent("neutral") + day("Last week") + historyEvent("neutral") + foot,
      ),
    );
    const [first, second] = [...el.querySelectorAll<HTMLElement>("h3")] as [
      HTMLElement,
      HTMLElement,
    ];
    const heading = getComputedStyle(first);
    expect([heading.color, heading.fontWeight, heading.paddingLeft]).toEqual([
      resolve("var(--cp-ink)"),
      "700",
      "0px",
    ]);
    expect([heading.marginTop, heading.marginBottom]).toEqual(["0px", "8px"]);
    expect(getComputedStyle(second).marginTop).toBe("16px");
    const mark = el.querySelector('[data-part="mark"]') as Element;
    expect(mark.getBoundingClientRect().left).toBe(first.getBoundingClientRect().left);
  });

  it("stops a timeline's line at each day's heading and at its foot, the foot on its own line", () => {
    theme("light");
    const el = build(
      timeline(
        day("Today") +
          historyEvent("success") +
          historyEvent("success") +
          day("Last week") +
          historyEvent("success") +
          foot,
      ),
    );
    const items = [...(el.querySelector("ol") as Element).children];
    const lines = items.map((li) => getComputedStyle(li, "::before").content !== "none");
    expect(lines).toEqual([false, true, false, false, false, false]);
    const footStyle = getComputedStyle(items.at(-1) as Element);
    expect([footStyle.borderTopStyle, footStyle.borderTopWidth]).toEqual(["solid", "1px"]);
    expect(footStyle.borderTopColor).toBe(resolve("var(--cp-line)"));
  });

  it("opens an event's details at the summary's words, muted, 8px under the summary", () => {
    theme("light");
    const el = build(
      timeline(
        historyEvent(
          "success",
          "<details open><summary>What changed</summary><p>Replaced the web release.</p></details>",
        ),
      ),
    );
    const summary = el.querySelector("summary") as Element;
    const words = document.createRange();
    words.selectNodeContents(summary);
    const opened = el.querySelector("details > p") as Element;
    const box = opened.getBoundingClientRect();
    expect(box.left).toBeCloseTo([...words.getClientRects()].at(-1)?.left ?? 0, 0);
    expect(box.top - summary.getBoundingClientRect().bottom).toBeCloseTo(8, 0);
    expect(getComputedStyle(opened).color).toBe(resolve("var(--cp-ink-muted)"));
  });

  it("marks each event with a round in its tone, joined to the next by a line", () => {
    theme("light");
    const el = build(timeline(historyEvent("success") + historyEvent("warning")));
    const [mark] = [...el.querySelectorAll('[data-part="mark"]')];
    const box = (mark as Element).getBoundingClientRect();
    expect([box.width, box.height]).toEqual([32, 32]);
    const style = getComputedStyle(mark as Element);
    expect(style.borderRadius).toBe("50%");
    expect(style.backgroundColor).toBe(
      getComputedStyle(host("", { "data-tone": "success", style: "background: var(--cp-tone-3)" }))
        .backgroundColor,
    );
    expect(style.color).toBe(
      getComputedStyle(host("", { "data-tone": "success", style: "color: var(--cp-tone-11)" }))
        .color,
    );
    const [joined, last] = [...el.querySelectorAll("li")].map((li) =>
      getComputedStyle(li, "::before"),
    );
    expect([joined?.borderInlineStartWidth, joined?.insetInlineStart, joined?.top]).toEqual([
      "2px",
      "15px",
      "36px",
    ]);
    expect(last?.content).toBe("none");
    const [first, second] = [...el.querySelectorAll("li")];
    expect(getComputedStyle(second as Element).borderTopStyle).toBe("none");
    const row = getComputedStyle(first?.firstElementChild as Element);
    expect([row.paddingTop, row.paddingLeft, row.alignItems, row.fontSize]).toEqual([
      "8px",
      "0px",
      "start",
      "14px",
    ]);
    const time = getComputedStyle(el.querySelector("time") as Element);
    expect([time.color, time.whiteSpace]).toEqual([resolve("var(--cp-ink-muted)"), "nowrap"]);
    const words = (el.querySelector("p") as Element).getBoundingClientRect();
    expect(words.left - box.right).toBe(12);
  });

  it("insets a boxed timeline's rows and moves the line with its marks", () => {
    theme("light");
    const el = build(timeline(historyEvent("success") + historyEvent("success"), ""));
    const li = el.querySelector("li") as Element;
    const mark = (li.querySelector('[data-part="mark"]') as Element).getBoundingClientRect();
    expect(mark.left - el.getBoundingClientRect().left).toBe(17);
    expect(getComputedStyle(li, "::before").insetInlineStart).toBe("31px");
  });

  it("gives a plain timeline's rows no fill under a mouse", async () => {
    theme("light");
    const el = build(timeline(historyEvent("success")));
    const row = el.querySelector(".cp-list-row") as HTMLElement;
    row.style.transition = "none";
    await userEvent.hover(row);
    expect(getComputedStyle(row).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it.skipIf(!emulates)("outlines an event's mark in forced colours", async () => {
    await media("forced-colors", "active");
    theme("light");
    const el = build(timeline(historyEvent("success")));
    const cs = getComputedStyle(el.querySelector('[data-part="mark"]') as Element);
    expect([cs.borderTopStyle, cs.borderTopWidth]).toEqual(["solid", "1px"]);
  });

  it("turns an open event's chevron down in either direction", () => {
    theme("light");
    const more = (open: string) =>
      `<details ${open}><summary>What changed</summary><p>Replaced</p></details>`;
    const el = build(
      `<div>${timeline(historyEvent("success", more("")) + historyEvent("success", more("open")))}` +
        `<div dir="rtl">${timeline(historyEvent("success", more("open")))}</div></div>`,
    );
    const turns = [...el.querySelectorAll("summary")].map(
      (summary) => getComputedStyle(summary, "::before").rotate,
    );
    expect(turns).toEqual(["-90deg", "none", "none"]);
    const summary = el.querySelector("summary") as Element;
    expect(getComputedStyle(summary).color).toBe(resolve("var(--cp-accent-11)"));
    expect(summary.getBoundingClientRect().height).toBeCloseTo(24, 0);
  });

  const stateHistory = (table = false) =>
    `<div class="cp-state-history"><svg viewBox="0 0 100 10" preserveAspectRatio="none"${table ? " hidden" : ""}>` +
    '<rect x="0" width="50" height="10" data-tone="success"></rect>' +
    '<rect x="50" width="50" height="10" data-tone="neutral"></rect></svg>' +
    `<ul class="cp-legend cp-cluster" role="list"${table ? " hidden" : ""}>` +
    '<li><span class="cp-chip" data-tone="success"><span class="cp-swatch"></span><bdi>Answered</bdi></span></li>' +
    '<li><span class="cp-chip" data-tone="neutral"><span class="cp-swatch"></span><bdi>Not checked</bdi></span></li></ul>' +
    `<div class="cp-panel" data-flush data-part="table"${table ? "" : " hidden"}><p>Table</p></div></div>`;

  it("draws a state history's cells in their tones, a not-checked one in the neutral line", () => {
    theme("light");
    const el = build(stateHistory());
    const strip = (el.querySelector("svg") as Element).getBoundingClientRect();
    expect([strip.width, strip.height]).toEqual([el.getBoundingClientRect().width, 28]);
    const [answered, skipped] = [...el.querySelectorAll("rect")].map(
      (r) => getComputedStyle(r).fill,
    );
    expect(rgb(answered as string)).toEqual(rgb(resolve("var(--cp-success-9)")));
    expect(rgb(skipped as string)).toEqual(rgb(resolve("var(--cp-neutral-6)")));
    expect(getComputedStyle(el.firstElementChild as Element).rowGap).toBe("8px");
  });

  it("pairs each state's word in the legend with a chip's square swatch of its cells' colour", () => {
    theme("dark");
    const el = build(stateHistory());
    const legend = getComputedStyle(el.querySelector(".cp-legend") as Element);
    expect([legend.display, legend.flexWrap, legend.rowGap, legend.columnGap]).toEqual([
      "flex",
      "wrap",
      "8px",
      "12px",
    ]);
    expect([legend.listStyleType, legend.paddingInlineStart, legend.marginBlockStart]).toEqual([
      "none",
      "0px",
      "0px",
    ]);
    const [answered, skipped] = [...el.querySelectorAll(".cp-legend .cp-chip")];
    const chip = getComputedStyle(answered as Element);
    expect(chip.fontSize).toBe(
      getComputedStyle(host("", { style: "font-size: var(--cp-text-xs)" })).fontSize,
    );
    expect(rgb(chip.backgroundColor)).toEqual(rgb(resolve("var(--cp-success-3)")));
    const [a, b] = [answered, skipped].map((k) =>
      getComputedStyle(k?.querySelector(".cp-swatch") as Element),
    );
    expect([a?.width, a?.height, a?.borderRadius]).toEqual(["10px", "10px", "3px"]);
    expect(rgb(a?.backgroundColor as string)).toEqual(rgb(resolve("var(--cp-success-9)")));
    expect(rgb(b?.backgroundColor as string)).toEqual(rgb(resolve("var(--cp-neutral-6)")));
  });

  it("shows a state history's table in the strip's and the legend's place", () => {
    theme("light");
    const el = build(stateHistory(true));
    const history = el.querySelector(".cp-state-history") as Element;
    const panel = history.querySelector('[data-part="table"]') as Element;
    expect([...history.children].map((c) => getComputedStyle(c).display === "none")).toEqual([
      true,
      true,
      false,
    ]);
    expect(panel.getBoundingClientRect().top).toBe(history.getBoundingClientRect().top);
    expect(panel.getBoundingClientRect().height).toBe(history.getBoundingClientRect().height);
  });

  it("hides a state history's strip and legend in Table view outside a .cp root", () => {
    const el = build(stateHistory(true));
    const history = el.querySelector(".cp-state-history") as Element;
    expect([...history.children].map((c) => c.checkVisibility())).toEqual([false, false, true]);
  });

  const track = (attrs = "") =>
    `<ol class="cp-track" ${attrs}><li data-state="done">Found</li>` +
    '<li data-state="current" aria-current="step"><progress max="100" value="42" aria-label="Sent"></progress>Sent</li>' +
    '<li data-state="todo">Imported</li></ol>';
  const bars = (el: Element) =>
    [...el.querySelectorAll(".cp-track > li")].map((li) => getComputedStyle(li, "::before"));

  it("fills a track's done steps and its current one's progress in the accent, on the bar track", () => {
    theme("light");
    const el = build(track());
    const [done, , todo] = bars(el);
    const progress = getComputedStyle(el.querySelector("progress") as Element);
    expect(rgb(done?.backgroundColor as string)).toEqual(rgb(resolve("var(--cp-accent)")));
    expect(rgb(progress.color)).toEqual(rgb(resolve("var(--cp-accent)")));
    expect(rgb(todo?.backgroundColor as string)).toEqual(rgb(resolve("var(--cp-fill)")));
    expect(rgb(progress.backgroundColor)).toEqual(rgb(resolve("var(--cp-fill)")));
    expect([done?.height, done?.borderRadius]).toEqual(["8px", "2px"]);
    const names = [...el.querySelectorAll(".cp-track > li")].map((n) => getComputedStyle(n));
    expect(names.map((n) => n.color)).toEqual([
      resolve("var(--cp-ink-muted)"),
      resolve("var(--cp-ink)"),
      resolve("var(--cp-ink-muted)"),
    ]);
    expect(names[1]?.fontWeight).toBe("500");
    const [first, second] = [...el.querySelectorAll(".cp-track > li")].map((li) =>
      li.getBoundingClientRect(),
    );
    expect(first?.width).toBe(second?.width);
  });

  it("greys a kept track, its current step solid, and dates it under a clock", () => {
    theme("dark");
    const el = build(track("data-kept") + '<p class="cp-kept">Last known at 14:02</p>');
    const [done, , todo] = bars(el);
    const grey = rgb(resolve("var(--cp-neutral-8)"));
    expect(rgb(done?.backgroundColor as string)).toEqual(grey);
    expect(rgb(todo?.backgroundColor as string)).toEqual(rgb(resolve("var(--cp-neutral-5)")));
    const progress = getComputedStyle(el.querySelector("progress") as Element);
    expect([rgb(progress.color), rgb(progress.backgroundColor)]).toEqual([grey, grey]);
    expect(getComputedStyle(el.querySelector("[aria-current]") as Element).color).toBe(
      resolve("var(--cp-ink-muted)"),
    );
    const kept = el.querySelector(".cp-kept") as Element;
    const style = getComputedStyle(kept);
    expect([style.color, style.marginTop]).toEqual([resolve("var(--cp-ink-muted)"), "8px"]);
    const clock = getComputedStyle(kept, "::before");
    expect([clock.width, clock.height]).toEqual(["14px", "14px"]);
    expect(decodeURIComponent(clock.maskImage)).toContain("M12 6v6l4 2");
  });

  it("keeps each step's name inside its own column under WCAG text spacing, at every width", async () => {
    const spacing = document.createElement("style");
    spacing.textContent =
      ".cp-track, .cp-track * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }";
    onTestFinished(() => {
      spacing.remove();
    });
    // Each name's line boxes and its column's edges, beside its neighbours'.
    const overlaps = (list: Element) =>
      [...list.children].flatMap((li, i, all) => {
        const range = document.createRange();
        range.selectNodeContents(li);
        const own = li.getBoundingClientRect();
        const next = all[i + 1]?.getBoundingClientRect();
        return [...range.getClientRects()]
          .filter(
            (r) =>
              r.width > 0 &&
              (r.left < own.left - 0.5 ||
                r.right > own.right + 0.5 ||
                (next !== undefined && r.right > next.left + 0.5)),
          )
          .map(() => li.textContent);
      });
    for (const [width, height] of [
      [320, 700],
      [768, 1024],
      [1280, 720],
    ] as const) {
      await page.viewport(width, height);
      for (const t of ["light", "dark"] as const) {
        theme(t);
        const el = build(
          '<div style="inline-size: 14rem"><ol class="cp-track" role="list"><li data-state="done">Found</li><li data-state="done">Sent</li>' +
            '<li data-state="current">Downloading</li><li data-state="todo">Imported</li></ol></div>',
        );
        const list = el.querySelector(".cp-track") as HTMLElement;
        const at = `${String(width)} ${t}`;
        const before = list.getBoundingClientRect().width;
        expect(overlaps(list), at).toEqual([]);
        document.head.append(spacing);
        expect(list.getBoundingClientRect().width, at).toBe(before);
        expect(overlaps(list), at).toEqual([]);
        spacing.remove();
        el.remove();
      }
    }
  });

  it("edges a compact track's button in ButtonBorder in forced colours, at the tier's height", async () => {
    theme("light");
    await forceColours();
    const el = build(
      '<button class="cp-track-compact" type="button"><span class="cp-icon" data-cp-icon="download"></span>Downloading</button>',
    );
    const button = el.querySelector("button") as Element;
    const probe = host("");
    probe.style.cssText = "forced-color-adjust: none; color: ButtonBorder";
    const style = getComputedStyle(button);
    expect([style.borderTopStyle, style.borderTopWidth, style.borderTopColor]).toEqual([
      "solid",
      "1px",
      getComputedStyle(probe).color,
    ]);
    expect(button.getBoundingClientRect().height).toBe(24);
  });

  it("draws a compact track's button in the accent", () => {
    theme("light");
    const el = build(
      '<button class="cp-track-compact" type="button"><span class="cp-icon" data-cp-icon="download"></span>Downloading</button>',
    );
    const button = el.querySelector("button") as Element;
    const style = getComputedStyle(button);
    expect([style.color, style.fontWeight, style.backgroundColor]).toEqual([
      resolve("var(--cp-accent-11)"),
      "500",
      "rgba(0, 0, 0, 0)",
    ]);
  });

  it("greys a compact track kept alone in a live row", () => {
    theme("light");
    const el = build(
      '<button class="cp-track-compact" type="button" data-kept><span class="cp-icon" data-cp-icon="download"></span>Downloading</button>',
    );
    const button = el.querySelector("button") as Element;
    expect(getComputedStyle(button).color).toBe(resolve("var(--cp-ink-muted)"));
    expect(getComputedStyle(button.querySelector(".cp-icon") as Element).color).toBe(
      resolve("var(--cp-ink-muted)"),
    );
  });

  it.skipIf(!emulates)("greys a kept compact track in forced colours", async () => {
    theme("light");
    await media("forced-colors", "active");
    const el = build(
      '<button class="cp-track-compact" type="button">Sent</button>' +
        '<button class="cp-track-compact" type="button" data-kept>Downloading</button>',
    );
    const [live, kept] = [...el.querySelectorAll("button")].map((b) => getComputedStyle(b).color);
    const probe = host("");
    probe.style.cssText = "forced-color-adjust: none; color: GrayText";
    const grey = getComputedStyle(probe).color;
    expect(kept).toBe(grey);
    expect(live).not.toBe(grey);
  });

  const batchReport = () =>
    '<div class="cp-batch-report">' +
    "<p>Started 246 of 248. None remain. 2 couldn't start:</p>" +
    '<dl class="cp-facts" data-variant="compare">' +
    '<dt>Kaiba, episode 4</dt><dd><span class="cp-state" data-cp-state="failed">No provider has Basque subtitles</span><small>Checked 6 providers</small></dd>' +
    '<dt>Kaiba, episode 12</dt><dd><span class="cp-state" data-cp-state="failed">The video file is missing</span></dd>' +
    '<dt>Kaiba, episode 13</dt><dd><span class="cp-state" data-cp-state="failed">The video file is missing</span></dd>' +
    "</dl></div>";

  it("writes a batch report's summary muted and small, 8px under what runs it", () => {
    theme("light");
    const el = build(batchReport());
    const report = el.querySelector(".cp-batch-report") as Element;
    const style = getComputedStyle(report);
    expect([style.color, style.fontSize]).toEqual([
      resolve("var(--cp-ink-muted)"),
      getComputedStyle(host("", { style: "font-size: var(--cp-text-sm)" })).fontSize,
    ]);
    const summary = (report.querySelector("p") as Element).getBoundingClientRect();
    expect(summary.top - report.getBoundingClientRect().top).toBe(0);
    expect(style.marginTop).toBe("8px");
    const misses = (report.querySelector("dl") as Element).getBoundingClientRect();
    expect(misses.top - summary.bottom).toBeCloseTo(8, 1);
  });

  it("lines up each miss's reason in one column, a miss with no note keeping the next in line", async () => {
    theme("light");
    const el = build(batchReport());
    const box = (e: Element | undefined) => (e as Element).getBoundingClientRect();
    const names = [...el.querySelectorAll("dt")];
    const reasons = [...el.querySelectorAll(".cp-state")];
    expect(box(reasons[0]).left).toBe(box(reasons[1]).left);
    expect(box(reasons[1]).left).toBe(box(reasons[2]).left);
    expect(box(names[2]).left).toBe(box(names[0]).left);
    expect(box(names[2]).top).toBeGreaterThan(box(names[1]).bottom - 1);
    expect(getComputedStyle(reasons[0] as Element).color).toBe(resolve("var(--cp-danger-11)"));
    const glyph = getComputedStyle(reasons[0] as Element, "::before");
    expect(glyph.inlineSize).toBe(
      getComputedStyle(host("", { style: "inline-size: var(--cp-icon-ui)" })).inlineSize,
    );
    await page.viewport(390, 800);
    expect(box(reasons[0]).left).toBe(box(names[0]).left);
    expect(box(reasons[0]).top).toBeCloseTo(box(names[0]).bottom, 1);
  });

  it("lays facts in a muted label column beside their values, one column on a phone", async () => {
    theme("light");
    const el = build(
      '<dl class="cp-facts"><dt>Path</dt><dd>/media/anime/Frieren</dd><dt>Size</dt><dd>31.4 GB</dd></dl>',
    );
    const list = el.querySelector("dl") as Element;
    const [dt, dd] = [list.querySelector("dt"), list.querySelector("dd")] as Element[];
    const style = getComputedStyle(list);
    expect([style.rowGap, style.columnGap, style.margin]).toEqual(["4px", "20px", "0px"]);
    expect(getComputedStyle(dt as Element).color).toBe(resolve("var(--cp-ink-muted)"));
    expect(getComputedStyle(dd as Element).margin).toBe("0px");
    expect((dd as Element).getBoundingClientRect().top).toBe(
      (dt as Element).getBoundingClientRect().top,
    );
    await page.viewport(390, 800);
    expect((dd as Element).getBoundingClientRect().left).toBe(
      (dt as Element).getBoundingClientRect().left,
    );
    expect(getComputedStyle(dd as Element).marginBlockEnd).toBe("12px");
  });

  it("aligns compared facts' words and notes in their own columns, the word at the list's size", async () => {
    theme("light");
    const fact = (label: string, word: string, note: string) =>
      `<dt>${label}</dt><dd><span class="cp-state" data-tone="success">` +
      `<span class="cp-icon" data-cp-icon="check"></span>${word}</span><small>${note}</small></dd>`;
    const el = build(
      `<dl class="cp-facts" data-variant="compare">${fact("Episode", "Same", "S01E04 in both")}` +
        `${fact("Release group", "Differs", "Timed to a web release")}</dl>`,
    );
    const list = el.querySelector("dl") as Element;
    const words = [...list.querySelectorAll(".cp-state")];
    const notes = [...list.querySelectorAll("small")];
    const left = (e: Element | undefined) => (e as Element).getBoundingClientRect().left;
    expect(left(words[0])).toBe(left(words[1]));
    expect(left(notes[0])).toBe(left(notes[1]));
    expect(left(notes[0])).toBeGreaterThan(left(words[1]));
    expect(getComputedStyle(words[0] as Element).fontSize).toBe(getComputedStyle(list).fontSize);
    expect((words[0]?.querySelector(".cp-icon") as Element).getBoundingClientRect().width).toBe(18);
    expect(getComputedStyle(notes[0] as Element).fontSize).toBe(
      getComputedStyle(host("", { style: "font-size: var(--cp-text-xs)" })).fontSize,
    );
    await page.viewport(390, 800);
    const labels = [...list.querySelectorAll("dt")];
    expect((words[0] as Element).getBoundingClientRect().top).toBeGreaterThanOrEqual(
      (labels[0] as Element).getBoundingClientRect().bottom,
    );
    expect(left(words[0])).toBe(left(labels[0]));
  });

  it("writes an outcome small, its link to the result in the success tone", () => {
    theme("light");
    const el = build('<span class="cp-outcome"><a href="#r">Downloaded</a></span>');
    const outcome = el.querySelector(".cp-outcome") as Element;
    expect(getComputedStyle(outcome).fontSize).toBe(
      getComputedStyle(host("", { style: "font-size: var(--cp-text-sm)" })).fontSize,
    );
    expect(getComputedStyle(outcome.querySelector("a") as Element).color).toBe(
      resolve("var(--cp-success-11)"),
    );
  });

  it("fills the row a keyboard is in, and keeps a selected row's fill", async () => {
    theme("light");
    const el = build(
      '<button type="button" id="start">Start</button><table class="cp-table"><tbody>' +
        '<tr><th scope="row">a</th><td data-col="actions"><button class="cp-button" type="button">Grab</button></td></tr>' +
        '<tr><td data-col="select"><label><input type="checkbox" checked></label></td><td>b</td></tr>' +
        "</tbody></table>",
    );
    const [plain, selected] = [...el.querySelectorAll("tr")].map(
      (tr) => tr.cells[0] as HTMLElement,
    );
    const grab = el.querySelector(".cp-button") as HTMLElement;
    const rest = getComputedStyle(grab).backgroundColor;
    expect(getComputedStyle(plain as Element).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    (el.querySelector("#start") as HTMLElement).focus();
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(grab);
    expect(getComputedStyle(plain as Element).backgroundColor).toBe(
      resolve("var(--cp-wash-hover)", "backgroundColor"),
    );
    expect(getComputedStyle(grab).backgroundColor).not.toBe(rest);
    await userEvent.keyboard("{Tab}");
    expect(getComputedStyle(selected as Element).backgroundColor).toBe(
      resolve("var(--cp-selected)", "backgroundColor"),
    );
  });
});

describe("css/system.css a row's primary beside its menu", () => {
  const q = (el: ParentNode, selector: string) => el.querySelector(selector) as HTMLElement;
  const rowMarkup = (n: number) =>
    `<li><div class="cp-list-row"><span class="cp-cell-stack">Fix #${String(n)}</span><button class="cp-button" data-size="sm" type="button" data-part="primary">Merge #${String(n)}</button><button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="g3-more" aria-label="More for #${String(n)}">⋯</button></div></li>`;
  const tableMarkup = (n: number) =>
    `<tr><td>Fix #${String(n)}</td><td data-col="actions"><div class="cp-toolbar"><button class="cp-button" data-size="sm" type="button" data-part="primary">Merge #${String(n)}</button><button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="g3-more" aria-label="More for #${String(n)}">⋯</button></div></td></tr>`;
  const MENU =
    '<div id="g3-more" class="cp-popover cp-menu" popover role="menu"><button class="cp-list-row" role="menuitem" type="button">Close</button></div>';

  it("hides a list row's primary under 18rem and a table row's under 30rem, and the shared menu draws it", async () => {
    theme("light");
    const el = build(
      `<div style="inline-size: 26rem"><ul class="cp-list" role="list" style="inline-size: 17rem">${rowMarkup(482)}</ul><div class="cp-panel" data-flush><table class="cp-table"><tbody>${tableMarkup(483)}</tbody></table></div></div>` +
        `<div style="inline-size: 40rem"><ul class="cp-list" role="list" style="inline-size: 20rem">${rowMarkup(484)}</ul><div class="cp-panel" data-flush><table class="cp-table"><tbody>${tableMarkup(485)}</tbody></table></div></div>${MENU}`,
    );
    const menu = q(el, "#g3-more");
    menu.style.transition = "none";
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
      if (menu.matches(":popover-open")) {
        menu.hidePopover();
      }
    });
    enhanceMenu(menu, { signal: life.signal });
    const shown = (n: number) =>
      [...el.querySelectorAll<HTMLElement>('[data-part="primary"]')]
        .find((p) => p.textContent === `Merge #${String(n)}`)
        ?.checkVisibility() ?? false;
    expect([482, 483, 484, 485].map(shown)).toEqual([false, false, true, true]);
    for (const n of [482, 483, 484, 485]) {
      await userEvent.click(q(el, `[aria-label="More for #${String(n)}"]`));
      const first = menu.querySelector('[role="menuitem"]');
      expect(first?.textContent, String(n)).toBe(n < 484 ? `Merge #${String(n)}` : "Close");
      await userEvent.keyboard("{Escape}");
    }
  });

  it("draws a hidden primary while the copy chosen from the menu runs it, until it rests", async () => {
    const kept: PromiseLike<unknown>[] = [];
    theme("light");
    const busy =
      '<span class="cp-icon" data-part="busy"></span><span class="cp-icon" data-part="done"></span>';
    const el = build(
      `<div style="inline-size: 26rem"><ul class="cp-list" role="list" style="inline-size: 17rem"><li><div class="cp-list-row"><span class="cp-cell-stack">Fix #7</span><button class="cp-button" data-size="sm" type="button" data-part="primary">${busy}<span class="cp-roll">Merge #7</span></button><button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="g3-more" aria-label="More for #7">⋯</button></div></li></ul>` +
        `<div class="cp-panel" data-flush><table class="cp-table"><tbody><tr><td>Fix #8</td><td data-col="actions"><div class="cp-toolbar"><button class="cp-button" data-size="sm" type="button" data-part="primary">${busy}<span class="cp-roll">Merge #8</span></button><button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="g3-more" aria-label="More for #8">⋯</button></div></td></tr></tbody></table></div></div>${MENU}`,
    );
    const menu = q(el, "#g3-more");
    menu.style.transition = "none";
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
      if (menu.matches(":popover-open")) {
        menu.hidePopover();
      }
    });
    enhanceMenu(menu, { signal: life.signal });
    for (const n of [7, 8]) {
      const source = [...el.querySelectorAll<HTMLButtonElement>('[data-part="primary"]')].find(
        (p) => p.textContent.includes(`Merge #${String(n)}`),
      ) as HTMLButtonElement;
      const work = Promise.withResolvers<undefined>();
      const cycle = enhanceConfirm(source, {
        busy: "Merging…",
        done: "Merged",
        signal: life.signal,
      });
      source.addEventListener(
        "click",
        () => {
          kept.push(cycle.run(() => work.promise));
        },
        { signal: life.signal },
      );
      expect(source.checkVisibility(), String(n)).toBe(false);
      await userEvent.click(q(el, `[aria-label="More for #${String(n)}"]`));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await userEvent.click(menu.querySelector('[role="menuitem"]') as HTMLElement);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
      expect(source.getAttribute("aria-busy"), String(n)).toBe("true");
      expect(source.checkVisibility(), String(n)).toBe(true);
      work.resolve(undefined);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyMin);
      expect(source.getAttribute("data-async-status"), String(n)).toBe("success");
      expect(source.checkVisibility(), String(n)).toBe(true);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.successHold);
      vi.useRealTimers();
      await expect.poll(() => source.checkVisibility(), { message: String(n) }).toBe(false);
    }
    await Promise.all(kept);
  });

  it("leaves a list with no primary in a popover at its own width, a list with one wide", () => {
    theme("light");
    const el = build(
      '<div popover="manual" id="g3-pop" class="cp-popover"><ul class="cp-list" role="list"><li><div class="cp-list-row"><span class="cp-cell-stack">A short one</span></div></li></ul></div>' +
        `<div popover="manual" id="g3-pop2" class="cp-popover"><ul class="cp-list" role="list">${rowMarkup(1)}</ul></div>`,
    );
    const [plain, held] = [q(el, "#g3-pop"), q(el, "#g3-pop2")];
    plain.showPopover();
    held.showPopover();
    onTestFinished(() => {
      plain.hidePopover();
      held.hidePopover();
    });
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    expect(getComputedStyle(q(plain, ".cp-list")).containerType).toBe("normal");
    expect(q(plain, ".cp-list").getBoundingClientRect().width).toBeLessThan(16 * rem);
    // Contained, the list asks its host for 24rem, which the popover's own
    // cap may trim; it never shrinks to its words.
    expect(q(held, ".cp-list").getBoundingClientRect().width).toBeGreaterThan(20 * rem);
  });
});

describe("css/system.css popup option row", () => {
  const popups = () => popupRows(build);
  const resolve = (prop: "backgroundColor" | "color" | "blockSize", value: string) => {
    const probe = host("");
    probe.style[prop] = value;
    return getComputedStyle(probe)[prop];
  };
  const rest = (el: HTMLElement) =>
    el.parentElement?.querySelector<HTMLElement>(":scope > :nth-child(2)") as HTMLElement;

  it("marks the option the keys reach with the selected wash, in each popup", () => {
    theme("light");
    const wash = resolve("backgroundColor", "var(--cp-selected)");
    const ink = resolve("color", "var(--cp-accent-12)");
    for (const row of popups()) {
      const cs = getComputedStyle(row);
      expect([cs.backgroundColor, cs.color], row.textContent).toEqual([wash, ink]);
      // A checked select panel option the keys have not reached is not lit.
      expect(getComputedStyle(rest(row)).backgroundColor, rest(row).textContent).toBe(
        "rgba(0, 0, 0, 0)",
      );
    }
  });

  for (const [at, popup] of ["menu", "listbox", "select panel", "palette"].entries()) {
    it(`fills a ${popup} option under a mouse and keeps the reached one washed under it`, async () => {
      theme("light");
      const row = popups()[at] as HTMLElement;
      await userEvent.hover(rest(row));
      expect(getComputedStyle(rest(row)).backgroundColor).toBe(
        resolve("backgroundColor", "var(--cp-wash-hover)"),
      );
      await userEvent.hover(row);
      expect(getComputedStyle(row).backgroundColor).toBe(
        resolve("backgroundColor", "var(--cp-selected)"),
      );
    });
  }

  // Each popup enhanced and opened from the keyboard, then one Arrow press:
  // the row it reached, a row it did not, and the popup's own surface.
  const KINDS = ["menu", "listbox", "select panel", "palette"] as const;
  let opened = 0;
  async function reach(kind: (typeof KINDS)[number]) {
    const id = `ring-${String(++opened)}`;
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
      for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
        p.hidePopover();
      }
    });
    const { signal } = life;
    const rows = (n: number, tag: string, role: string) =>
      Array.from(
        { length: n },
        (_, i) =>
          `<${tag} class="cp-list-row" role="${role}" aria-selected="false">Row ${String(i + 1)}</${tag}>`,
      ).join("");
    let popup: HTMLElement;
    if (kind === "menu") {
      const el = build(
        `<button type="button" popovertarget="${id}">Actions</button><div id="${id}" class="cp-popover cp-menu" popover role="menu">${rows(3, "button", "menuitem").replaceAll(' aria-selected="false"', ' type="button"')}</div>`,
      );
      popup = el.querySelector(".cp-menu") as HTMLElement;
      popup.style.transition = "none";
      enhanceMenu(popup, { signal });
      (el.querySelector("button") as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
    } else if (kind === "listbox") {
      const el = build(
        `<input aria-label="Language"><ul class="cp-popover cp-listbox" role="listbox" aria-label="Languages">${rows(3, "li", "option")}</ul>`,
      );
      popup = el.querySelector(".cp-listbox") as HTMLElement;
      popup.style.transition = "none";
      enhanceCombobox(el.querySelector("input") as HTMLInputElement, popup, {
        onAccept: () => undefined,
        signal,
      });
      (el.querySelector("input") as HTMLElement).focus();
    } else if (kind === "select panel") {
      const el = build(
        `<button type="button" popovertarget="${id}">Lists</button><div id="${id}" class="cp-popover cp-select-panel" data-variant="panel" popover><form><input aria-label="Filter lists"><ul role="listbox" aria-label="Lists" aria-multiselectable="true">${rows(3, "li", "option")}</ul><button type="submit">Apply</button></form></div>`,
      );
      popup = el.querySelector(".cp-select-panel") as HTMLElement;
      popup.style.transition = "none";
      enhanceSelectPanel(popup, { onApply: () => undefined, signal });
      (el.querySelector("button") as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
    } else {
      const el = build(
        `<dialog class="cp-dialog cp-palette"><div class="cp-palette-field"><input aria-label="Search"></div><ul role="listbox" aria-label="Actions">${rows(3, "li", "option")}</ul></dialog>`,
      );
      const d = el.querySelector("dialog") as HTMLDialogElement;
      d.style.transition = "none";
      popup = d;
      enhancePalette(d, { onRun: () => undefined, signal }).open();
    }
    // A closed combobox's first ArrowDown opens it on its first row; the
    // other popups open there.
    const presses = kind === "listbox" ? 2 : 1;
    await userEvent.keyboard("{ArrowDown}".repeat(presses));
    const all = [...popup.querySelectorAll<HTMLElement>('[role^="menuitem"], [role="option"]')];
    const row = all[1] as HTMLElement;
    const rest = all[2] as HTMLElement;
    const lit =
      kind === "menu"
        ? document.activeElement === row
        : kind === "select panel"
          ? row.hasAttribute("data-cp-active")
          : row.getAttribute("aria-selected") === "true";
    expect(lit, `${kind}: the Arrow key reached the second row`).toBe(true);
    return { row, rest, surface: getComputedStyle(popup).backgroundColor };
  }
  const ring = (row: HTMLElement) => {
    const cs = getComputedStyle(row);
    return [cs.outlineStyle, cs.outlineWidth, cs.outlineOffset];
  };

  for (const kind of KINDS) {
    it(`rings the ${kind} row an Arrow key reaches inside it, and no other row`, async () => {
      theme("light");
      const { row, rest } = await reach(kind);
      expect(ring(row)).toEqual(["solid", "2px", "-2px"]);
      expect(getComputedStyle(row).outlineColor).toBe(resolve("color", "var(--cp-focus-ring)"));
      expect(ring(rest)[0]).toBe("none");
    });

    it(`keeps a ${kind} row under a mouse to its fill, with no ring`, async () => {
      theme("light");
      const { rest } = await reach(kind);
      await userEvent.hover(rest);
      expect(getComputedStyle(rest).backgroundColor).toBe(
        resolve("backgroundColor", "var(--cp-wash-hover)"),
      );
      expect(ring(rest)[0]).toBe("none");
    });

    it(`draws the ${kind}'s ring at 3:1 on the wash and on the popup, in both themes`, async () => {
      for (const t of ["light", "dark"] as const) {
        theme(t);
        const { row, surface } = await reach(kind);
        const cs = getComputedStyle(row);
        expect(cs.outlineStyle, t).toBe("solid");
        expect(contrast(cs.outlineColor, cs.backgroundColor), `${t} wash`).toBeGreaterThanOrEqual(
          3,
        );
        expect(contrast(cs.outlineColor, surface), `${t} surface`).toBeGreaterThanOrEqual(3);
        for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
          p.hidePopover();
        }
        for (const d of document.querySelectorAll("dialog")) {
          d.close();
        }
      }
    });
  }

  it("rings no menu item a mouse click opened the menu on, until a key moves", async () => {
    theme("light");
    const el = build(
      '<button type="button" popovertarget="ring-click">Actions</button><div id="ring-click" class="cp-popover cp-menu" popover role="menu"><button class="cp-list-row" role="menuitem" type="button">Edit</button><button class="cp-list-row" role="menuitem" type="button">Export</button></div>',
    );
    const menu = el.querySelector(".cp-menu") as HTMLElement;
    menu.style.transition = "none";
    const life = new AbortController();
    onTestFinished(() => {
      life.abort();
      menu.hidePopover();
    });
    enhanceMenu(menu, { signal: life.signal });
    await userEvent.click(el.querySelector("button") as HTMLElement);
    const [first, second] = [...menu.children] as [HTMLElement, HTMLElement];
    expect(document.activeElement).toBe(first);
    expect(ring(first)[0]).toBe("none");
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(second);
    expect(ring(second)[0]).toBe("solid");
  });

  it.skipIf(!emulates)("rings the reached row in Highlight in forced colours", async () => {
    await media("forced-colors", "active");
    theme("light");
    for (const kind of KINDS) {
      const { row } = await reach(kind);
      const cs = getComputedStyle(row);
      expect(cs.outlineStyle, kind).toBe("solid");
      expect(cs.outlineColor, kind).toBe(resolve("color", "Highlight"));
      for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
        p.hidePopover();
      }
      for (const d of document.querySelectorAll("dialog")) {
        d.close();
      }
    }
  });

  it("ends a row with its keys, its muted word or a quiet badge, 12px from the edge", () => {
    theme("light");
    const [menu, listbox, , palette] = popups() as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    const muted = resolve("color", "var(--cp-ink-muted)");
    const badge = rest(menu).querySelector(".cp-badge") as HTMLElement;
    const ends = [
      menu.querySelector("kbd"),
      badge,
      rest(listbox).querySelector("small"),
      palette.querySelector("kbd"),
    ] as HTMLElement[];
    for (const end of ends) {
      const row = end.parentElement as HTMLElement;
      expect(Math.round(end.getBoundingClientRect().right), end.textContent).toBe(
        Math.round(row.getBoundingClientRect().right) - 12,
      );
    }
    expect(getComputedStyle(rest(listbox).querySelector("small") as Element).color).toBe(muted);
    expect(getComputedStyle(badge).backgroundColor).toBe(
      resolve("backgroundColor", "var(--cp-fill)"),
    );
    expect(getComputedStyle(badge).color).toBe(muted);
  });

  it("ends a choosable option with a muted word read with its name, at 4.5:1 on the popup", async () => {
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const list = build(
        '<ul class="cp-popover cp-listbox" role="listbox" aria-label="To"><li class="cp-list-row" role="option">@mira</li><li class="cp-list-row" role="option">@otto<small>Dormant</small></li></ul>',
      ).firstElementChild as HTMLElement;
      const option = list.lastElementChild as HTMLElement;
      const word = option.querySelector("small") as HTMLElement;
      await expect.element(option).toHaveAccessibleName("@otto Dormant");
      expect([getComputedStyle(option).color, getComputedStyle(option).cursor], t).toEqual([
        resolve("color", "var(--cp-ink)"),
        "pointer",
      ]);
      expect(getComputedStyle(word).color, t).toBe(resolve("color", "var(--cp-ink-muted)"));
      expect(
        contrast(getComputedStyle(word).color, getComputedStyle(list).backgroundColor),
        t,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("draws an option led by a cover as an entry, its title over its facts beside it", () => {
    theme("light");
    const list = build(
      '<ul class="cp-popover cp-listbox" role="listbox" aria-label="Entries"><li class="cp-list-row" role="option"><span class="cp-cover"><span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span></span><strong>Frieren</strong><small>2023 · TV · Sonarr</small></li></ul>',
    ).firstElementChild as HTMLElement;
    const option = list.firstElementChild as HTMLElement;
    const rects = () =>
      ["span.cp-cover", "strong", "small"].map((s) =>
        (option.querySelector(s) as HTMLElement).getBoundingClientRect(),
      ) as [DOMRect, DOMRect, DOMRect];
    const [cover, title, facts] = rects();
    expect(cover.left).toBeCloseTo(list.getBoundingClientRect().left + list.clientLeft, 0);
    expect(cover.height).toBeCloseTo((cover.width * 3) / 2, 0);
    expect(facts.top).toBeGreaterThanOrEqual(title.bottom - 1);
    expect(facts.left).toBeCloseTo(title.left, 0);
    expect(title.left).toBeGreaterThan(cover.right);
  });

  it("keeps a reached option's words, end and danger ink at 4.5:1 on the wash, in both themes", () => {
    const ratio = (el: Element) => {
      const row = el.closest('[role^="menuitem"], [role="option"]') as Element;
      return contrast(getComputedStyle(el).color, getComputedStyle(row).backgroundColor);
    };
    for (const t of ["light", "dark"] as const) {
      theme(t);
      const reached = popups();
      for (const el of [
        ...reached,
        ...reached.flatMap((r) => [...r.querySelectorAll("kbd, small")]),
      ]) {
        expect(ratio(el), `${t} ${el.textContent}`).toBeGreaterThanOrEqual(4.5);
      }
      const danger = (reached[0] as HTMLElement).parentElement?.lastElementChild as HTMLElement;
      danger.focus();
      expect(ratio(danger), `${t} danger`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.skipIf(!emulates)("fills the reached option with Highlight in forced colours", async () => {
    await media("forced-colors", "active");
    theme("light");
    for (const row of popups()) {
      const cs = getComputedStyle(row);
      expect([cs.backgroundColor, cs.color], row.textContent).toEqual([
        resolve("backgroundColor", "Highlight"),
        resolve("color", "HighlightText"),
      ]);
      for (const end of row.querySelectorAll("kbd, small")) {
        expect(getComputedStyle(end).color).toBe(resolve("color", "HighlightText"));
      }
    }
  });

  const lists = () => popupLists(build);
  const apart = (upper: Element, lower: Element) =>
    lower.getBoundingClientRect().top - upper.getBoundingClientRect().bottom;

  it("draws every popup option as a list row at a control row's height, 8px and 12px in", () => {
    theme("light");
    const { rows } = lists();
    for (const row of rows) {
      const cs = getComputedStyle(row);
      expect(row.classList.contains("cp-list-row"), row.textContent).toBe(true);
      expect(
        [row.getBoundingClientRect().height, cs.paddingLeft, cs.paddingRight, cs.borderRadius],
        row.textContent,
      ).toEqual([26, "8px", "12px", "4px"]);
    }
  });

  it("names a menu's group by a hidden list heading at an option's inset, the smallest space above", () => {
    theme("light");
    const { menu } = lists();
    const heading = menu.firstElementChild as HTMLElement;
    const next = heading.nextElementSibling as HTMLElement;
    const cs = getComputedStyle(heading);
    expect(heading.matches('.cp-list-heading[aria-hidden="true"]')).toBe(true);
    expect([cs.marginTop, cs.marginBottom, cs.paddingTop, cs.paddingLeft]).toEqual([
      "0px",
      "0px",
      "4px",
      "8px",
    ]);
    expect(next.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBeCloseTo(
      2,
      1,
    );
  });

  it("gives a popup check option no hit area past its box, so a press on the next row is that row's", () => {
    theme("light");
    const menu = build(
      '<div class="cp-menu" role="menu"><button class="cp-list-row" role="menuitemcheckbox" aria-checked="false" type="button"><span class="cp-checkbox" aria-hidden="true"></span>Posters</button><button class="cp-list-row" role="menuitem" type="button">Refresh</button></div>',
    ).firstElementChild as HTMLElement;
    const [check, next] = [...menu.children] as [HTMLElement, HTMLElement];
    const box = (check.querySelector("span.cp-checkbox") as HTMLElement).getBoundingClientRect();
    expect(
      getComputedStyle(check.querySelector("span.cp-checkbox") as Element, "::after").content,
    ).toBe("none");
    const top = next.getBoundingClientRect().top;
    expect(document.elementFromPoint(box.left + box.width / 2, top + 2)).toBe(next);
  });

  it("keeps a menu separator 4px clear of the rows on each side, the gap included", () => {
    theme("light");
    const [above, line, below] = lists().separator;
    expect(apart(above, line)).toBeCloseTo(4, 1);
    expect(apart(line, below)).toBeCloseTo(4, 1);
  });

  it("shows the menu between the reached item and the item under a mouse", async () => {
    theme("light");
    const menu = build(
      '<div class="cp-popover cp-menu" popover="manual" role="menu" aria-label="Actions"><button class="cp-list-row" role="menuitem" type="button">Search for a release<kbd>S</kbd></button><button class="cp-list-row" role="menuitem" type="button">Refresh this season</button><button class="cp-list-row" role="menuitem" type="button">Open in Sonarr</button></div>',
    ).firstElementChild as HTMLElement;
    menu.style.transition = "none";
    menu.showPopover();
    const [reached, hovered] = [...menu.children] as [HTMLElement, HTMLElement];
    reached.focus();
    await userEvent.hover(hovered);
    expect(getComputedStyle(reached).backgroundColor).toBe(
      resolve("backgroundColor", "var(--cp-selected)"),
    );
    expect(getComputedStyle(hovered).backgroundColor).toBe(
      resolve("backgroundColor", "var(--cp-wash-hover)"),
    );
    const box = reached.getBoundingClientRect();
    const middle = (box.bottom + hovered.getBoundingClientRect().top) / 2;
    expect(document.elementFromPoint(box.left + box.width / 2, middle)).toBe(menu);
  });

  it("keeps each list's padding around its first and last rows", () => {
    theme("light");
    for (const [what, box, first, last, want] of lists().padding) {
      const b = box.getBoundingClientRect();
      expect(first.getBoundingClientRect().top - b.top, `${what} top`).toBeCloseTo(want, 1);
      expect(b.bottom - last.getBoundingClientRect().bottom, `${what} bottom`).toBeCloseTo(want, 1);
    }
  });

  it("hides a closed menu and a closed listbox, which their grid would show", () => {
    theme("light");
    const { menu, listbox } = lists();
    expect([getComputedStyle(menu).display, getComputedStyle(listbox).display]).toEqual([
      "grid",
      "grid",
    ]);
    menu.hidePopover();
    listbox.hidePopover();
    expect([getComputedStyle(menu).display, getComputedStyle(listbox).display]).toEqual([
      "none",
      "none",
    ]);
  });
});

// docs/design.md "Nothing else is wider than the window at 320px, and
// nothing is clipped": app text with no break point and a code line longer
// than the window, in every part that holds app content.
describe("css/system.css at 320px", () => {
  const word = `https://tracker.example/agents/${"alpha-".repeat(24)}end`;
  const line = `curl -sS -H 'Authorization: Bearer test-key' 'https://tracker.example/api/v1/agents/alpha/messages?since=2026-11-13T00:00:00Z&limit=100'`;
  const code = `<div class="cp-code" data-variant="block"><pre tabindex="0"><code>${line}</code></pre></div>`;
  const cases: [string, string][] = [
    [
      "a message's rendered markdown",
      `<ol class="cp-list" data-surface="card" data-lines="wrap"><li><div class="cp-list-row"><div class="cp-cell-stack"><p><a href="#">alpha</a></p><div class="cp-prose"><p>${word}</p>${code}</div></div><span data-part="end"><time>09:12</time></span></div></li></ol>`,
    ],
    [
      "a list row",
      `<ul class="cp-list"><li><div class="cp-list-row"><div class="cp-cell-stack"><a href="#">${word}</a><small>${word}</small></div></div></li></ul>`,
    ],
    ["an empty state", `<section class="cp-empty"><h2>${word}</h2><p>${word}</p></section>`],
    ["a notice", `<div class="cp-notice" data-tone="warning"><span>${word}</span></div>`],
    [
      "a detail",
      `<section class="cp-detail"><header><h2>${word}</h2></header><div class="cp-detail-body"><p>${word}</p>${code}</div></section>`,
    ],
    [
      "a detail's rendered markdown",
      `<section class="cp-detail"><header><h2>Notes</h2></header><div class="cp-detail-body"><div class="cp-prose">${code}</div></div></section>`,
    ],
    [
      "an accordion of one",
      `<div class="cp-accordion"><details open><summary>${word}</summary><div><section><h3>Paths</h3><p>${word}</p></section></div></details></div>`,
    ],
    [
      "an accordion of one unbroken word",
      `<div class="cp-accordion"><details><summary>${"relay".repeat(20)}.example</summary><div></div></details></div>`,
    ],
    [
      "an accordion holding a code block",
      `<div class="cp-accordion"><details open><summary>Request</summary><div>${code}</div></details></div>`,
    ],
    [
      "an accordion section with its menu",
      `<div class="cp-accordion"><div class="cp-accordion-section"><details open><summary>${word}</summary><div><p>${word}</p></div></details><button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="Actions"><span class="cp-icon" data-cp-icon="ellipsis" aria-hidden="true"></span></button></div></div>`,
    ],
    [
      "a dialog body",
      `<div class="cp-dialog-body"><div><h2>${word}</h2><p>${word}</p></div></div>`,
    ],
    [
      "facts",
      `<dl class="cp-facts"><dt>Path</dt><dd><code class="cp-mono">${word}</code></dd></dl>`,
    ],
    [
      "a toolbar's button",
      `<div class="cp-toolbar"><button class="cp-button" type="button">Message @${"alpha-".repeat(12)}end</button></div>`,
    ],
    [
      "chips in a cluster",
      `<div class="cp-cluster"><span class="cp-chip" data-tone="neutral">from @${"alpha-".repeat(12)}end</span></div>`,
    ],
  ];

  it.each(cases)("keeps %s inside a 320px column", (_name, markup) => {
    theme("light");
    const el = build(`<div style="inline-size: 20rem">${markup}</div>`);
    const column = el.firstElementChild as HTMLElement;
    const right = column.getBoundingClientRect().right;
    for (const summary of column.querySelectorAll("summary")) {
      expect(summary.scrollWidth, "a summary's words run past its edge").toBeLessThanOrEqual(
        summary.clientWidth,
      );
    }
    expect(column.scrollWidth, "something is wider than the column").toBeLessThanOrEqual(
      column.clientWidth,
    );
    // A part inside a box that scrolls or clips is that box's to hold.
    const held = (part: Element): boolean => {
      for (let up = part.parentElement; up !== null && up !== column; up = up.parentElement) {
        if (getComputedStyle(up).overflowX !== "visible") {
          return true;
        }
      }
      return false;
    };
    for (const part of [...column.querySelectorAll("*")].filter((p) => !held(p))) {
      expect(part.getBoundingClientRect().right, part.outerHTML.slice(0, 80)).toBeLessThanOrEqual(
        right + 0.5,
      );
    }
  });
});

describe("motion tokens", () => {
  const durations = (cs: CSSStyleDeclaration) => new Set(cs.transitionDuration.split(", "));

  it("opens a popover over the short token and closes it over the exit one", () => {
    const pop = host("cp-popover", { popover: "manual" });
    expect(durations(getComputedStyle(pop))).toEqual(new Set(["0.12s"]));
    pop.showPopover();
    expect(durations(getComputedStyle(pop))).toEqual(new Set(["0.16s"]));
  });

  it("shows and hides a tip over the exit token", () => {
    const tip = host("cp-tooltip", { popover: "manual" });
    expect(durations(getComputedStyle(tip))).toEqual(new Set(["0.12s"]));
  });

  it("fades a dialog's backdrop with the dialog, medium in and short out", () => {
    const dialog = host("cp-dialog", {}, "dialog") as HTMLDialogElement;
    expect(durations(getComputedStyle(dialog, "::backdrop"))).toEqual(new Set(["0.16s"]));
    dialog.showModal();
    expect(durations(getComputedStyle(dialog, "::backdrop"))).toEqual(new Set(["0.24s"]));
  });

  const chevron = () => {
    const box = host("cp cp-accordion");
    box.innerHTML = "<details open><summary>Advanced</summary><p>More</p></details>";
    return getComputedStyle(box.querySelector("summary") as Element, "::before");
  };

  it("turns an accordion's chevron over the short token", () => {
    expect(chevron().transitionDuration).toBe("0.16s");
  });

  it.skipIf(!emulates)("turns an accordion's chevron at once under reduced motion", async () => {
    await media("prefers-reduced-motion", "reduce");
    expect(chevron().transitionDuration).toBe("0s");
  });
});
