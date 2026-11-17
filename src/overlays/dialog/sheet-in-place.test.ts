import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const SHEET =
  '<form method="dialog"><header><h3 id="t">Filters</h3></header><div class="cp-dialog-body"><p>Verdict</p></div></form>';

/** A sheet in a box after a heading, as a reference page shows one. */
function inPlace(width = 600): {
  host: HTMLElement;
  sheet: HTMLDialogElement;
  before: HTMLElement;
} {
  const host = build(
    `<div style="inline-size: ${String(width)}px"><h2>Sheet</h2><dialog class="cp-dialog" data-variant="sheet" aria-labelledby="t" open>${SHEET}</dialog><p id="after">After</p></div>`,
  );
  return { host, sheet: q(host, "dialog") as HTMLDialogElement, before: q(host, "h2") };
}

describe("a sheet drawn in place", () => {
  it("sits in the page's flow under what precedes it, at the box's start", () => {
    const { host, sheet, before } = inPlace();
    const box = sheet.getBoundingClientRect();
    const frame = q(host, "div").getBoundingClientRect();
    expect(sheet.matches(":modal")).toBe(false);
    expect(getComputedStyle(sheet).position).toBe("static");
    expect(box.top).toBeGreaterThanOrEqual(before.getBoundingClientRect().bottom);
    expect(box.left).toBe(frame.left);
    expect(q(host, "#after").getBoundingClientRect().top).toBeGreaterThanOrEqual(box.bottom);
  });

  it("shows at the inline size it opens at, with no slide or fade", () => {
    const { sheet } = inPlace();
    const cs = getComputedStyle(sheet);
    expect(sheet.getBoundingClientRect().width).toBe(416);
    expect([cs.translate, cs.opacity, cs.display]).toEqual(["none", "1", "block"]);
  });

  it("fits a box narrower than the sheet", () => {
    const { sheet } = inPlace(300);
    expect(sheet.getBoundingClientRect().width).toBe(300);
  });

  it("draws the overlay's surface, outlined on every side with its corners", () => {
    const { sheet } = inPlace();
    const cs = getComputedStyle(sheet);
    const sides = [
      cs.borderTopStyle,
      cs.borderRightStyle,
      cs.borderBottomStyle,
      cs.borderLeftStyle,
    ];
    expect(sides).toEqual(["solid", "solid", "solid", "solid"]);
    expect(parseFloat(cs.borderTopLeftRadius)).toBeGreaterThan(0);
    expect(cs.boxShadow).not.toBe("none");
    expect(cs.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("takes its content's height, its body under its header", () => {
    const { host, sheet } = inPlace();
    const body = q(host, ".cp-dialog-body").getBoundingClientRect();
    expect(sheet.getBoundingClientRect().height).toBeLessThan(window.innerHeight);
    expect(body.top).toBeGreaterThan(q(host, "header").getBoundingClientRect().top);
  });

  it("is still the whole-height sheet at the inline end when opened as a modal", () => {
    const { sheet } = inPlace();
    sheet.close();
    sheet.setAttribute("data-cp-still", "");
    sheet.showModal();
    try {
      const cs = getComputedStyle(sheet);
      expect(sheet.matches(":modal")).toBe(true);
      expect(cs.position).toBe("fixed");
      expect(sheet.getBoundingClientRect().height).toBe(window.innerHeight);
      expect(Math.round(sheet.getBoundingClientRect().right)).toBe(
        document.documentElement.clientWidth,
      );
    } finally {
      sheet.close();
    }
  });
});
