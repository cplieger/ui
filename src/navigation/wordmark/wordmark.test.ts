import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cdp, page, server } from "vitest/browser";

import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";
import { enhanceWordmark } from "./wordmark.js";

useSystemSheet();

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

  it("cancels only its own flip on a replay, leaving the app's own animation on the mark", () => {
    const { link, mark } = wordmark();
    enhanceWordmark(link);
    const own = mark.animate([{ opacity: 1 }, { opacity: 0.5 }], { duration: 10_000 });
    press(link, 5);
    const [, first] = flips(mark);
    press(link, 5);
    expect(own.playState).toBe("running");
    expect(first?.playState).toBe("idle");
    expect(flips(mark)).toHaveLength(2);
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

const root = document.documentElement;
const SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentcolor" d="M4 4h16v16H4z"/></svg>';
const IMG = (scheme: string) =>
  `<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 20'/%3E" alt="" data-cp-scheme="${scheme}">`;
const PAIR = `<span class="cp-mark">${IMG("light")}${IMG("dark")}</span>`;
const header = (mark: string) =>
  `<header class="cp-header"><a class="cp-wordmark" href="#">${mark}<span class="cp-hidden-narrow">Release tracker</span></a></header>`;
const gate = (mark: string) =>
  `<main class="cp-gate"><div class="cp-wordmark">${mark}Release tracker</div></main>`;

/** Which of a mark's light and dark images shows. */
const shown = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLImageElement>("img[data-cp-scheme]")]
    .filter((img) => getComputedStyle(img).display !== "none")
    .map((img) => img.dataset["cpScheme"]);

const size = (el: Element) => {
  const r = el.getBoundingClientRect();
  return [Math.round(r.width), Math.round(r.height)];
};

it.each([
  ["fine", 24],
  ["coarse", 44],
] as const)(
  "keeps a %s pointer's minimum press width when a narrow screen drops the name",
  async (tier, min) => {
    await page.viewport(308, 560);
    onTestFinished(() => page.viewport(1280, 720));
    root.dataset["pointer"] = tier;
    const host = build(header('<span class="cp-mark" aria-hidden="true">R</span>'));
    const link = q(host, "a");
    const mark = q(host, ".cp-mark").getBoundingClientRect();
    const box = link.getBoundingClientRect();
    expect([box.width, box.height]).toEqual([min, min]);
    expect(mark.left).toBeCloseTo(box.left, 0);
  },
);

it.each([
  [308, "a letter beside a narrow screen's hidden name"],
  [1280, "a letter beside the name"],
] as const)("names the link home by its words at %i px, %s", async (width, _what) => {
  await page.viewport(width, 560);
  onTestFinished(() => page.viewport(1280, 720));
  build(header('<span class="cp-mark" aria-hidden="true">R</span>'));
  await expect
    .element(page.getByRole("link", { name: "Release tracker", exact: true }))
    .toBeInTheDocument();
});

it("names a mark-only link home by its hidden svg's label", async () => {
  build(
    `<header class="cp-header"><a class="cp-wordmark" href="#" aria-label="Release tracker"><span class="cp-mark">${SVG}</span></a></header>`,
  );
  await expect
    .element(page.getByRole("link", { name: "Release tracker", exact: true }))
    .toBeInTheDocument();
});

it("keeps the letter's fill when the mark holds a letter", () => {
  const mark = q(build(header('<span class="cp-mark" aria-hidden="true">R</span>')), ".cp-mark");
  expect(getComputedStyle(mark).backgroundColor).toBe(resolved("var(--cp-shell-ink)"));
});

it.each(["light", "dark"] as const)(
  "draws an inline svg in the shell's ink in the header, with no fill, in %s",
  (theme) => {
    const host = build(header(`<span class="cp-mark">${SVG}</span>`), theme);
    const mark = q(host, ".cp-mark");
    expect(getComputedStyle(mark).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(q(host, "svg")).color).toBe(resolved("var(--cp-shell-ink)"));
    expect(size(q(host, "svg"))).toEqual([24, 24]);
  },
);

it.each(["light", "dark"] as const)(
  "draws an inline svg on a gate page in the name's ink, at the gate's size, in %s",
  (theme) => {
    const host = build(gate(`<span class="cp-mark">${SVG}</span>`), theme);
    expect(getComputedStyle(q(host, ".cp-mark")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(q(host, "svg")).color).toBe(
      getComputedStyle(q(host, ".cp-wordmark")).color,
    );
    expect(size(q(host, "svg"))).toEqual([36, 36]);
  },
);

it("fits an image to the mark's box at the image's own aspect ratio", () => {
  const host = build(header(`<span class="cp-mark">${IMG("light")}</span>`));
  const img = q(host, "img");
  expect(size(img)).toEqual([24, 24]);
  expect(getComputedStyle(img).objectFit).toBe("contain");
});

it.each(["light", "dark"] as const)(
  "shows a single image with no scheme at the mark's size in the header and on a gate, in %s",
  (theme) => {
    const single = `<span class="cp-mark">${IMG("light").replace(' data-cp-scheme="light"', "")}</span>`;
    const inHeader = q(build(header(single), theme), "img");
    expect(getComputedStyle(inHeader).display).not.toBe("none");
    expect(size(inHeader)).toEqual([24, 24]);
    const onGate = q(build(gate(single), theme), "img");
    expect(getComputedStyle(onGate).display).not.toBe("none");
    expect(size(onGate)).toEqual([36, 36]);
  },
);

it.each(["light", "dark"] as const)("shows only the image pinned by data-theme=%s", (theme) => {
  expect(shown(build(header(PAIR), theme))).toEqual([theme]);
});

it("follows the nearest pin when a pinned part sits in a page pinned the other way", () => {
  const host = build(`<section class="cp" data-theme="dark">${gate(PAIR)}</section>`, "light");
  expect(shown(host)).toEqual(["dark"]);
  const back = build(`<section class="cp" data-theme="light">${gate(PAIR)}</section>`, "dark");
  expect(shown(back)).toEqual(["light"]);
  const deep = build(
    `<section class="cp" data-theme="dark"><div class="cp" data-theme="light">${gate(PAIR)}</div></section>`,
    "light",
  );
  expect(shown(deep)).toEqual(["light"]);
});

it("follows the system's scheme in forced colours, whatever the page pins", () => {
  // A forced palette is the system's, so in every engine the sheet's blocks
  // are switched in place: forced colours on, a light system.
  const sheet = [...document.styleSheets].find((s) => s.href?.endsWith("css/system.css"));
  const changed: [CSSMediaRule, string][] = [];
  const flip = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        const was = rule.media.mediaText;
        const now = was
          .replaceAll(/\(forced-colors:\s*active\)/g, "(min-width: 0px)")
          .replaceAll(
            /\(forced-colors:\s*none\)|\(prefers-color-scheme:\s*dark\)/g,
            "(max-width: -1px)",
          );
        if (now !== was) {
          changed.push([rule, was]);
          rule.media.mediaText = now;
        }
      }
      if ("cssRules" in rule) {
        flip(rule.cssRules as CSSRuleList);
      }
    }
  };
  flip((sheet as CSSStyleSheet).cssRules);
  onTestFinished(() => {
    for (const [rule, was] of changed) {
      rule.media.mediaText = was;
    }
  });
  expect(shown(build(header(PAIR), "dark"))).toEqual(["light"]);
});

// Media emulation goes through the Chrome DevTools Protocol, which only
// Chromium speaks; Firefox and WebKit skip the test that needs it.
it.skipIf(server.browser !== "chromium").each(["light", "dark"] as const)(
  "follows the system's %s scheme on a page with no pin",
  async (scheme) => {
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: scheme }],
    });
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [] });
    });
    const host = build(header(PAIR));
    root.removeAttribute("data-theme");
    expect(shown(host)).toEqual([scheme]);
  },
);
