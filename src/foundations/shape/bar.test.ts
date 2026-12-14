import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { enhanceMeter } from "../../data/meter/meter.js";
import { enhanceRankedBars } from "../../data/ranked-bars/ranked-bars.js";
import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet({ still: true });

const box = (el: Element) => el.getBoundingClientRect();

// An element's paint from one screenshot, read back by CSS pixel as RGB.
async function paint(el: Element): Promise<(x: number, y: number) => string> {
  const shot = await page.screenshot({ element: el, base64: true, save: false });
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.drawImage(img, 0, 0);
  const scale = img.width / box(el).width;
  const px = ctx.getImageData(0, 0, img.width, img.height).data;
  const origin = box(el);
  return (x, y) => {
    const at =
      (Math.floor((y - origin.top) * scale) * img.width + Math.floor((x - origin.left) * scale)) *
      4;
    return [px[at], px[at + 1], px[at + 2]].join(",");
  };
}

const METER =
  '<div class="cp-meter"><div data-part="bar"><meter max="10" value="4"></meter></div></div>';
const PROGRESS =
  '<span class="cp-progress"><progress max="10" value="4" aria-label="Reading"></progress><span>4 of 10</span></span>';
const BARE = '<progress max="10" value="4" aria-label="Sending"></progress>';
const TRACK =
  '<ol class="cp-track" role="list" aria-label="Grab"><li data-state="done">Found</li>' +
  '<li data-state="current" aria-current="step"><progress max="100" value="40" aria-label="Downloading"></progress>Downloading</li>' +
  '<li data-state="todo">Imported<span class="cp-visually-hidden">, to come</span></li></ol>';
const RANKED =
  '<table class="cp-table"><tbody><tr><td data-bar><data value="4">4</data></td></tr>' +
  '<tr><td data-bar><data value="8">8</data></td></tr></tbody></table>';

describe("the bar every measuring element draws", () => {
  it.each(["light", "dark"] as const)(
    "is 8px tall with a 2px corner on the one bar track, in %s",
    (theme) => {
      const el = build(
        `<div style="inline-size: 30rem">${METER}${PROGRESS}${BARE}${TRACK}${RANKED}</div>`,
        theme,
      );
      enhanceMeter(q(el, ".cp-meter"));
      enhanceRankedBars(el.querySelector("table") as HTMLTableElement);
      const fill = resolved("var(--cp-fill)");
      const bars = [
        q(el, ".cp-meter meter"),
        q(el, ".cp-progress > progress"),
        q(el, ":scope > div > progress"),
        q(el, ".cp-track progress"),
      ];
      for (const bar of bars) {
        const cs = getComputedStyle(bar);
        const name = bar.parentElement?.className ?? "bare";
        expect([box(bar).height, cs.borderTopLeftRadius], name).toEqual([8, "2px"]);
        expect(cs.backgroundColor, name).toBe(fill);
      }
      const step = getComputedStyle(q(el, '.cp-track > [data-state="todo"]'), "::before");
      expect([step.height, step.borderTopLeftRadius, step.backgroundColor]).toEqual([
        "8px",
        "2px",
        fill,
      ]);
      const ranked = q(el, '[data-bar] > [data-part="bar"]');
      expect(box(ranked).height).toBe(8);
      expect(getComputedStyle(q(ranked, "span")).borderTopLeftRadius).toBe("2px");
    },
  );

  it("draws the share bar at a figure's height with the bar's corner on the bar track", () => {
    const el = build('<div class="cp-share"><div class="cp-share-bar"></div></div>');
    const cs = getComputedStyle(q(el, ".cp-share-bar"));
    expect([cs.height, cs.borderTopLeftRadius, cs.backgroundColor]).toEqual([
      "24px",
      "2px",
      resolved("var(--cp-fill)"),
    ]);
  });

  it("draws a loading row's bar at the bar height", () => {
    const el = build(
      '<div class="cp-list-row" data-skeleton><span class="cp-skeleton" data-part="under"></span></div>',
    );
    expect(box(q(el, '[data-part="under"]')).height).toBe(8);
  });
});

describe("a step track's current step", () => {
  it("draws its bar as its native progress, in place of a drawn one, across its column", () => {
    const el = build(`<div style="inline-size: 30rem">${TRACK}</div>`);
    const current = q(el, '[data-state="current"]');
    expect(getComputedStyle(current, "::before").content).toBe("none");
    const bar = q(current, "progress");
    expect([box(bar).left, box(bar).width]).toEqual([box(current).left, box(current).width]);
    expect(box(bar).top).toBe(box(q(el, '[data-state="done"]')).top);
  });

  it("fills its progress in the accent from the line's start, in either direction", async () => {
    const el = build(
      ["ltr", "rtl"]
        .map((dir) => `<div dir="${dir}" style="inline-size: 30rem">${TRACK}</div>`)
        .join(""),
    );
    const at = await paint(el);
    const swatch = async (colour: string) => {
      const chip = q(
        build(`<div style="inline-size: 4px; block-size: 4px; background: ${colour}"></div>`),
        "div",
      );
      return (await paint(chip))(box(chip).left + 2, box(chip).top + 2);
    };
    const [inAccent, inFill] = [await swatch("var(--cp-accent)"), await swatch("var(--cp-fill)")];
    for (const dir of ["ltr", "rtl"]) {
      const r = box(q(el, `[dir="${dir}"] .cp-track progress`));
      const y = r.top + r.height / 2;
      const [start, end] =
        dir === "ltr"
          ? [r.left + r.width * 0.2, r.right - r.width * 0.2]
          : [r.right - r.width * 0.2, r.left + r.width * 0.2];
      expect([at(start, y), at(end, y)], dir).toEqual([inAccent, inFill]);
    }
  });

  it("goes solid grey on a kept track", () => {
    const el = build(TRACK.replace('role="list"', 'role="list" data-kept'), "dark");
    const bar = getComputedStyle(q(el, ".cp-track progress"));
    expect(bar.backgroundColor).toBe(resolved("var(--cp-neutral-8)"));
    expect(bar.color).toBe(resolved("var(--cp-neutral-8)"));
  });
});
