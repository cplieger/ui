import { describe, expect, it, onTestFinished } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import {
  build,
  contrast,
  drawing,
  maskUrl,
  over,
  q,
  resolved,
  shipped,
  useSystemSheet,
} from "../../system/test-helpers/css.js";

useSystemSheet();

const CHECK = '<span class="cp-icon" data-cp-icon="check" aria-hidden="true"></span>';
const button = (pressed = false) =>
  `<button class="cp-filter-chip" type="button" aria-pressed="${String(pressed)}">${CHECK}Releases</button>`;
const link = (attrs = "", words = "Releases") =>
  `<a class="cp-filter-chip" href="#releases"${attrs}>${words}</a>`;
// The test's own sheet comes after the system's, so it wins at equal weight.
const STILL = "<style>.cp-filter-chip, .cp-filter-chip::after { transition: none; }</style>";

const box = (el: Element) => el.getBoundingClientRect();
const mark = (el: Element) => getComputedStyle(el, "::after");
const glyph = (el: Element) => drawing(maskUrl(el, "::after"));

// Media emulation goes through the Chrome DevTools Protocol, which only
// Chromium speaks; Firefox and WebKit skip the tests that need it.
const emulates = server.browser === "chromium";

async function media(name: string, value: string): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", { features: [{ name, value }] });
  onTestFinished(async () => {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  });
}

// Firefox and WebKit take no media emulation from a browser test, so there
// the linked sheet's own blocks for a feature are switched on in place,
// keeping their place in the cascade, and put back after the test.
function switchOn(feature: string, on: string, off: string): void {
  const link = document.querySelector<HTMLLinkElement>('link[href*="css/system.css"]');
  const flipped: [CSSMediaRule, string][] = [];
  const onAt = new RegExp(`\\(${feature}:\\s*${on}\\)`, "g");
  const offAt = new RegExp(`\\(${feature}:\\s*${off}\\)`, "g");
  const flip = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule && rule.media.mediaText.includes(feature)) {
        flipped.push([rule, rule.media.mediaText]);
        rule.media.mediaText = rule.media.mediaText
          .replaceAll(onAt, "(min-width: 0px)")
          .replaceAll(offAt, "(max-width: -1px)");
      }
      if ("cssRules" in rule) {
        flip(rule.cssRules as CSSRuleList);
      }
    }
  };
  const rules = link?.sheet?.cssRules;
  if (rules !== undefined) {
    flip(rules);
  }
  expect(flipped.length, `the sheet's ${feature} blocks`).toBeGreaterThan(0);
  onTestFinished(() => {
    for (const [rule, text] of flipped) {
      rule.media.mediaText = text;
    }
  });
}

async function reduceMotion(): Promise<void> {
  if (emulates) {
    await media("prefers-reduced-motion", "reduce");
    return;
  }
  switchOn("prefers-reduced-motion", "reduce", "no-preference");
}

// Out of a real forced mode, Firefox and WebKit show what the sheet's
// forced-colours blocks set, never the palette itself.
async function forceColours(): Promise<void> {
  if (emulates) {
    await media("forced-colors", "active");
    return;
  }
  switchOn("forced-colors", "active", "none");
}

describe("filter chip", () => {
  it("keeps the button raised on a strong edge, its check at no width until pressed", () => {
    const host = build(button() + button(true));
    const [off, on] = [...host.querySelectorAll(".cp-filter-chip")] as [HTMLElement, HTMLElement];
    const cs = getComputedStyle(off);
    expect([cs.borderTopColor, cs.backgroundColor, cs.color]).toEqual([
      resolved("var(--cp-border-strong)"),
      resolved("var(--cp-surface-raised)"),
      resolved("var(--cp-ink)"),
    ]);
    const check = (chip: Element) => getComputedStyle(q(chip, ".cp-icon"));
    expect([check(off).width, check(off).opacity]).toEqual(["0px", "0"]);
    expect(getComputedStyle(on).backgroundColor).toBe(resolved("var(--cp-accent)"));
    expect([check(on).width, check(on).marginInlineEnd]).toEqual(["14px", "4px"]);
  });

  it("draws a link as the same pill, outlined on the page and not underlined", () => {
    const host = build(button() + link());
    const chip = q(host, "button");
    const a = q(host, "a");
    const [b, l] = [getComputedStyle(chip), getComputedStyle(a)];
    for (const prop of [
      "display",
      "height",
      "paddingInlineStart",
      "paddingInlineEnd",
      "borderTopWidth",
      "borderTopLeftRadius",
      "fontSize",
      "fontWeight",
      "color",
    ] as const) {
      expect([prop, l[prop]]).toEqual([prop, b[prop]]);
    }
    expect([l.borderTopColor, l.backgroundColor, l.textDecorationLine]).toEqual([
      resolved("var(--cp-line)"),
      "rgba(0, 0, 0, 0)",
      "none",
    ]);
    expect(box(a).height).toBe(26);
  });

  it("draws a chevron after an in-app link's words, 4px after them, in the muted ink", async () => {
    const host = build(button() + link());
    const a = q(host, "a");
    const m = mark(a);
    expect([m.content, m.width, m.height]).toEqual(['""', "14px", "14px"]);
    expect(await glyph(a)).toBe(await shipped("chevron-right"));
    expect(m.backgroundColor).toBe(resolved("var(--cp-ink-muted)"));
    // The same words in the button, whose check holds no width: the link is
    // wider by the gap and the mark.
    expect(Math.round(box(a).width - box(q(host, "button")).width)).toBe(18);
  });

  it("draws the external mark for a link whose rel holds external", async () => {
    const host = build(link(' rel="external"') + link(' rel="noopener external"'));
    const [bare, listed] = [...host.querySelectorAll("a")] as [
      HTMLAnchorElement,
      HTMLAnchorElement,
    ];
    const file = await shipped("external-link");
    expect([await glyph(bare), await glyph(listed)]).toEqual([file, file]);
  });

  it("turns the chevron to point the reading way, and leaves the external mark", () => {
    const host = build(`<div dir="rtl">${link()}${link(' rel="external"')}</div>${link()}`);
    const [inApp, out, ltr] = [...host.querySelectorAll("a")] as [
      HTMLAnchorElement,
      HTMLAnchorElement,
      HTMLAnchorElement,
    ];
    expect([mark(inApp).scale, mark(out).scale, mark(ltr).scale]).toEqual(["-1 1", "none", "none"]);
  });

  it("keeps a leaving link's hidden words in its name and out of its size", () => {
    const host = build(
      link(' rel="external"', "AniList") +
        link(' rel="external"', 'AniList<span class="cp-visually-hidden">, opens AniList</span>'),
    );
    const [bare, named] = [...host.querySelectorAll("a")] as [HTMLAnchorElement, HTMLAnchorElement];
    expect(named.textContent).toBe("AniList, opens AniList");
    // Gecko lays the two out a hundred-thousandth of a pixel apart.
    expect(box(named).width).toBeCloseTo(box(bare).width, 2);
    expect(box(named).height).toBeCloseTo(box(bare).height, 2);
  });

  it("shows a link's own glyph, which only the button holds back until pressed", () => {
    const host = build(
      link("", '<span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span>Sonarr'),
    );
    const icon = getComputedStyle(q(host, ".cp-icon"));
    expect([icon.width, icon.height, icon.opacity]).toEqual(["14px", "14px", "1"]);
  });

  it("paints a toned link in its tone's wash and ink, with no edge, its ink's wash over it under a mouse", async () => {
    const host = build(STILL + link(' data-tone="success"') + '<span data-tone="success"></span>');
    const a = q(host, "a");
    const tone = q(host, "span[data-tone]");
    tone.style.backgroundColor = "var(--cp-tone-3)";
    tone.style.color = "var(--cp-tone-11)";
    const cs = getComputedStyle(a);
    const want = getComputedStyle(tone);
    expect([cs.backgroundColor, cs.color, cs.borderTopColor, mark(a).backgroundColor]).toEqual([
      want.backgroundColor,
      want.color,
      "rgba(0, 0, 0, 0)",
      want.color,
    ]);
    expect(await glyph(a)).toBe(await shipped("chevron-right"));
    const wash = document.createElement("span");
    wash.dataset["tone"] = "success";
    wash.style.color = "var(--cp-tone-11)";
    wash.style.backgroundColor = "var(--cp-wash-hover)";
    host.append(wash);
    await userEvent.hover(a);
    expect([cs.backgroundColor, cs.borderTopColor, mark(a).backgroundColor]).toEqual([
      want.backgroundColor,
      "rgba(0, 0, 0, 0)",
      want.color,
    ]);
    expect(cs.backgroundImage).toContain(getComputedStyle(wash).backgroundColor);
    await userEvent.unhover(a);
  });

  it("shows a pressed chip's check at its width at once under reduced motion, fading it in", async () => {
    await reduceMotion();
    const chip = q(build(button()), "button");
    const check = q(chip, ".cp-icon");
    // Reading the style at rest makes the press a change the browser transitions.
    expect(getComputedStyle(check).width).toBe("0px");
    chip.setAttribute("aria-pressed", "true");
    chip.setAttribute("data-cp-pressed", "");
    const running = [chip, check].flatMap((el) => el.getAnimations());
    const name = (a: Animation) => (a instanceof CSSTransition ? a.transitionProperty : a.id);
    expect(running.map(name).filter((p) => /^(inline-size|width|margin)/.test(p))).toEqual([]);
    expect(getComputedStyle(check).width).toBe("14px");
    expect(check.getAnimations().map(name)).toContain("opacity");
    const short = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--cp-dur-short"),
    );
    expect(short).toBe(160);
    for (const a of running) {
      expect(Number(a.effect?.getTiming().duration), name(a)).toBeLessThanOrEqual(short);
    }
  });

  it("presses a link as it presses the button", () => {
    const a = q(build(link()), "a");
    a.setAttribute("data-cp-pressed", "");
    expect(getComputedStyle(a).transform).not.toBe("none");
  });

  it.each(["light", "dark"] as const)(
    "keeps a link's words and mark readable on every surface, hovered or not, in %s",
    (theme) => {
      build("", theme);
      // WCAG 2.2: 4.5:1 for the words (1.4.3), 3:1 for the mark (1.4.11).
      for (const surface of ["--cp-surface-page", "--cp-surface-raised"]) {
        const ground = resolved(`var(${surface})`);
        for (const under of [ground, over(resolved("var(--cp-fill)"), ground)]) {
          expect(contrast(resolved("var(--cp-ink)"), under), surface).toBeGreaterThanOrEqual(4.5);
          expect(contrast(resolved("var(--cp-ink-muted)"), under), surface).toBeGreaterThanOrEqual(
            3,
          );
        }
      }
    },
  );

  it("draws a link's edge and mark in LinkText in forced colours, toned or hovered too", async () => {
    await forceColours();
    const host = build(STILL + button() + link() + link(' data-tone="accent"'));
    expect(getComputedStyle(q(host, "button")).borderTopColor).toBe(resolved("ButtonText"));
    for (const a of host.querySelectorAll("a")) {
      const at = a.getAttribute("data-tone") ?? "plain";
      expect([getComputedStyle(a).borderTopColor, mark(a).backgroundColor], at).toEqual([
        resolved("LinkText"),
        resolved("LinkText"),
      ]);
      await userEvent.hover(a);
      expect([getComputedStyle(a).borderTopColor, mark(a).backgroundColor], at).toEqual([
        resolved("LinkText"),
        resolved("LinkText"),
      ]);
      await userEvent.unhover(a);
    }
  });
  it("sets a count's badge 4px after the words, turned to the accent's ink while pressed", () => {
    const badge = '<span class="cp-badge" data-variant="quiet">3</span>';
    const chip = (pressed: boolean) =>
      `<button class="cp-filter-chip" type="button" aria-pressed="${String(pressed)}">${CHECK}Newest ${badge}</button>`;
    const host = build(STILL + chip(false) + chip(true));
    const [off, on] = [...host.querySelectorAll(".cp-filter-chip")] as [HTMLElement, HTMLElement];
    const rest = getComputedStyle(q(off, ".cp-badge"));
    const set = getComputedStyle(q(on, ".cp-badge"));
    expect(rest.marginInlineStart).toBe("4px");
    expect([rest.backgroundColor, rest.color]).toEqual([
      resolved("var(--cp-fill)"),
      resolved("var(--cp-ink-muted)"),
    ]);
    expect([set.backgroundColor, set.color]).toEqual([
      resolved("var(--cp-on-accent)"),
      resolved("var(--cp-accent)"),
    ]);
  });

  it("draws a pressed chip's badge in HighlightText on Highlight in forced colours", async () => {
    await forceColours();
    const host = build(
      STILL +
        `<button class="cp-filter-chip" type="button" aria-pressed="true">${CHECK}Newest <span class="cp-badge" data-variant="quiet">3</span></button>`,
    );
    const cs = getComputedStyle(q(host, ".cp-badge"));
    expect([cs.backgroundColor, cs.color, cs.borderTopColor]).toEqual([
      resolved("HighlightText"),
      resolved("Highlight"),
      resolved("HighlightText"),
    ]);
  });
});
