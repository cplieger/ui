import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { TIER } from "../core/test-helpers/tier.js";
import { build, q, useSystemSheet } from "./test-helpers/css.js";

useSystemSheet();

const root = document.documentElement;

afterEach(() => {
  delete root.dataset["pointer"];
});

/** The sizes each tier gives, in CSS pixels at a 16px rem. */
const SIZES = {
  fine: { controlH: 32, controlHSm: 26, hitMin: 24, rowH: 36, switch: [44, 24], box: 22, dot: 10 },
  coarse: {
    controlH: 44,
    controlHSm: 44,
    hitMin: 44,
    rowH: 48,
    switch: [52, 30],
    box: 26,
    dot: 12,
  },
} as const;

/** A field's buttons whose target reaches the tier's minimum, each in a box
 *  of its own with room round it. */
const FIELD_BUTTONS =
  '<div style="padding: 40px; inline-size: 20rem"><div class="cp-code"><code>cpk_test-key</code><button class="cp-button cp-copy" type="button" aria-label="Copy">Copy</button></div></div>' +
  '<div style="padding: 40px; inline-size: 20rem"><div class="cp-search"><input class="cp-input" type="search" aria-label="Search" value="x"><button class="cp-button" aria-label="Clear"></button></div></div>' +
  '<div style="padding: 40px; inline-size: 20rem"><div class="cp-input-wrap"><input class="cp-input" type="password" aria-label="Key"><button class="cp-button" aria-label="Show"></button></div></div>' +
  '<div style="padding: 40px; inline-size: 20rem"><div class="cp-secret" data-cp-state="saved"><div data-part="saved"><span>Saved</span><button class="cp-button" data-size="sm" aria-label="Replace">Replace</button></div><div data-part="edit"></div></div></div>' +
  '<div style="padding: 40px"><button class="cp-button cp-toast-close" type="button" aria-label="Dismiss"></button></div>' +
  '<div style="padding: 40px"><span class="cp-token" style="animation: none"><span>i</span><button type="button" aria-label="Remove i"></button></span></div>';

const anyHover = matchMedia("(any-hover: hover)").matches;

// No attribute follows the primary pointer; either value states the tier
// under either pointer.
describe.each([
  [undefined, TIER],
  ["fine", "fine"],
  ["coarse", "coarse"],
] as const)(`under a ${TIER} pointer, data-pointer=%s`, (stated, tier) => {
  const want = SIZES[tier];

  function state(): void {
    if (stated !== undefined) {
      root.dataset["pointer"] = stated;
    }
  }

  it(`sets the ${tier} tier's tokens on the root`, () => {
    build("");
    state();
    const px = (name: string): number => {
      const probe = build("").appendChild(document.createElement("div"));
      probe.style.blockSize = `var(${name})`;
      return probe.getBoundingClientRect().height;
    };
    expect([
      px("--cp-control-h"),
      px("--cp-control-h-sm"),
      px("--cp-hit-min"),
      px("--cp-row-h"),
    ]).toEqual([want.controlH, want.controlHSm, want.hitMin, want.rowH]);
  });

  it(`gives a field's buttons a target of the ${tier} tier's minimum`, () => {
    state();
    const el = build(FIELD_BUTTONS);
    for (const b of el.querySelectorAll("button")) {
      b.style.transition = "none";
      const label = b.getAttribute("aria-label") ?? "";
      const box = b.getBoundingClientRect();
      const mid = box.left + box.width / 2;
      // Half a pixel short of a finger's target's edge; a mouse's target is
      // the box, so a pixel past it misses.
      const reach = tier === "coarse" ? (want.hitMin - box.height) / 2 - 0.5 : 1;
      const reached = (y: number): boolean => document.elementFromPoint(mid, y) === b;
      expect([reached(box.top - reach), reached(box.bottom + reach)], label).toEqual(
        tier === "coarse" ? [true, true] : [false, false],
      );
    }
  });

  it(`spaces wrapped chips for the ${tier} tier's remove targets`, () => {
    state();
    const el = build(
      '<div class="cp-tokens"><span class="cp-token"><span>i</span><button type="button" aria-label="Remove i"></button></span><input aria-label="Tags"></div>' +
        '<div class="cp-active-filters"><span class="cp-token"><span>i</span><button type="button" aria-label="Remove i"></button></span></div>',
    );
    const tokens = getComputedStyle(q(el, ".cp-tokens"));
    expect([
      tokens.rowGap,
      tokens.columnGap,
      tokens.paddingBlockStart,
      getComputedStyle(q(el, ".cp-tokens > input")).minBlockSize,
      getComputedStyle(q(el, ".cp-active-filters")).rowGap,
    ]).toEqual(
      tier === "coarse"
        ? ["20px", "8px", "10px", "24px", "20px"]
        : ["4px", "4px", "4px", "20px", "8px"],
    );
  });

  it(`sizes a switch, a checkbox and a radio for the ${tier} tier`, () => {
    state();
    const el = build(
      '<input class="cp-switch" type="checkbox" role="switch" aria-label="On"><input class="cp-checkbox" type="checkbox" aria-label="Box"><input class="cp-radio" type="radio" aria-label="Dot" checked>',
    );
    const size = (sel: string): number[] => {
      const r = q(el, sel).getBoundingClientRect();
      return [r.width, r.height];
    };
    expect([
      size(".cp-switch"),
      size(".cp-checkbox"),
      size(".cp-radio"),
      getComputedStyle(q(el, ".cp-radio")).getPropertyValue("--cp-radio-dot").trim(),
    ]).toEqual([
      [...want.switch],
      [want.box, want.box],
      [want.box, want.box],
      `${String(want.dot / 16)}rem`,
    ]);
  });

  it(`gives a menu's options the ${tier} tier's height`, () => {
    state();
    const el = build(
      '<div class="cp-menu" role="menu" aria-label="Actions"><button role="menuitem" type="button">Edit</button></div>',
    );
    expect(q(el, '[role="menuitem"]').getBoundingClientRect().height).toBe(
      tier === "coarse" ? want.controlH : want.controlHSm,
    );
  });

  it(`${tier === "coarse" ? "selects no" : "selects"} text a hold reaches in a context zone`, () => {
    state();
    const zone = getComputedStyle(
      q(build("<div data-cp-context>Frieren</div>"), "[data-cp-context]"),
    );
    const select = zone.userSelect || zone.webkitUserSelect;
    expect(select === "none").toBe(tier === "coarse");
  });

  it(`sets a field's text at ${tier === "coarse" ? "16px or more" : "the interface size"}`, () => {
    state();
    const el = build(
      '<input class="cp-input" aria-label="Name"><div class="cp-tokens"><input aria-label="Tags"></div>' +
        '<div class="cp-stepper"><button class="cp-button" aria-label="Fewer">-</button><input type="number" value="3" aria-label="Count"><button class="cp-button" aria-label="More">+</button></div>',
    );
    const want = tier === "coarse" ? "16px" : "14px";
    expect(
      [".cp-input", ".cp-tokens > input", ".cp-stepper > input"].map(
        (sel) => getComputedStyle(q(el, sel)).fontSize,
      ),
    ).toEqual([want, want, want]);
  });

  it(`${tier === "coarse" ? "keeps" : "stops"} the page's overscroll`, () => {
    build("");
    state();
    expect(getComputedStyle(root).overscrollBehaviorY).toBe(tier === "coarse" ? "auto" : "none");
  });

  it(`${tier === "fine" && anyHover ? "fills" : "fills no"} a hovered button or link`, async () => {
    state();
    const el = build('<a href="#h">link</a> <button class="cp-button" type="button">Go</button>');
    const a = q(el, "a");
    const button = q(el, "button");
    a.style.transition = "none";
    button.style.transition = "none";
    const rest = [
      getComputedStyle(a).textDecorationColor,
      getComputedStyle(button).backgroundColor,
    ];
    const now = { force: true };
    await userEvent.hover(a, now);
    const link = getComputedStyle(a).textDecorationColor;
    await userEvent.hover(button, now);
    const fill = getComputedStyle(button).backgroundColor;
    await userEvent.unhover(button, now);
    expect([link === rest[0], fill === rest[1]]).toEqual(
      tier === "fine" && anyHover ? [false, false] : [true, true],
    );
  });

  it.runIf(tier === "fine" && anyHover)(
    "lets an app's own hover rule of the same selector win",
    async () => {
      state();
      const style = document.createElement("style");
      style.textContent =
        '.cp-button:hover:not(:disabled, [aria-disabled="true"]) { background: rgb(1, 2, 3); }';
      document.head.append(style);
      try {
        const button = q(build('<button class="cp-button" type="button">Go</button>'), "button");
        button.style.transition = "none";
        await userEvent.hover(button, { force: true });
        expect(getComputedStyle(button).backgroundColor).toBe("rgb(1, 2, 3)");
        await userEvent.unhover(button, { force: true });
      } finally {
        style.remove();
      }
    },
  );
});
