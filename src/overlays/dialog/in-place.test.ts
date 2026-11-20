import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const FORM =
  '<form method="dialog"><header><h3 id="t">Filters</h3></header><div class="cp-dialog-body"><p>Verdict</p></div></form>';

type Variant = "dialog" | "confirm" | "sheet";

/** A dialog opened with its `open` attribute in a box after a heading, as a reference page shows one. */
function inPlace(
  variant: Variant,
  width = 600,
): { host: HTMLElement; dialog: HTMLDialogElement; before: HTMLElement } {
  const attr = variant === "dialog" ? "" : ` data-variant="${variant}"`;
  const host = build(
    `<div style="inline-size: ${String(width)}px"><h2>Dialog</h2><dialog class="cp-dialog"${attr} aria-labelledby="t" open>${FORM}</dialog><p id="after">After</p></div>`,
  );
  return { host, dialog: q(host, "dialog") as HTMLDialogElement, before: q(host, "h2") };
}

const WIDTHS: [Variant, number][] = [
  ["dialog", 512],
  ["confirm", 416],
  ["sheet", 416],
];

describe.each(WIDTHS)("a %s drawn in place", (variant, width) => {
  it("sits in the page's flow under what precedes it, at the box's start", () => {
    const { host, dialog, before } = inPlace(variant);
    const box = dialog.getBoundingClientRect();
    const frame = q(host, "div").getBoundingClientRect();
    expect(dialog.matches(":modal")).toBe(false);
    expect(getComputedStyle(dialog).position).toBe("static");
    expect(box.top).toBeGreaterThanOrEqual(before.getBoundingClientRect().bottom);
    expect(box.left).toBe(frame.left);
    expect(q(host, "#after").getBoundingClientRect().top).toBeGreaterThanOrEqual(box.bottom);
  });

  it("shows at the inline size it opens at, with no entrance", () => {
    const { dialog } = inPlace(variant);
    const cs = getComputedStyle(dialog);
    expect(dialog.getBoundingClientRect().width).toBe(width);
    expect([cs.translate, cs.opacity, cs.scale, cs.display]).toEqual(["none", "1", "1", "block"]);
  });

  it("fits a box narrower than the dialog", () => {
    const { dialog } = inPlace(variant, 300);
    expect(dialog.getBoundingClientRect().width).toBe(300);
  });

  it("draws the overlay's surface, outlined on every side with its corners", () => {
    const { dialog } = inPlace(variant);
    const cs = getComputedStyle(dialog);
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
    const { host, dialog } = inPlace(variant);
    const body = q(host, ".cp-dialog-body").getBoundingClientRect();
    expect(dialog.getBoundingClientRect().height).toBeLessThan(window.innerHeight);
    expect(body.top).toBeGreaterThan(q(host, "header").getBoundingClientRect().top);
  });
});

/** Opens the in-place dialog as a modal with no entrance, and closes it after `check`. */
function asModal(variant: Variant, check: (dialog: HTMLDialogElement) => void): void {
  const { dialog } = inPlace(variant);
  dialog.close();
  dialog.setAttribute("data-cp-still", "");
  dialog.showModal();
  try {
    expect(dialog.matches(":modal")).toBe(true);
    expect(getComputedStyle(dialog).position).toBe("fixed");
    check(dialog);
  } finally {
    dialog.close();
  }
}

describe("a dialog drawn in place, opened as a modal", () => {
  it.each([
    ["dialog", 512],
    ["confirm", 416],
  ] as const)("is the %s in the middle of the window", (variant, width) => {
    asModal(variant, (dialog) => {
      const box = dialog.getBoundingClientRect();
      expect(box.width).toBe(width);
      expect(Math.round(box.left + box.width / 2)).toBe(
        Math.round(document.documentElement.clientWidth / 2),
      );
    });
  });

  it("is the whole-height sheet at the inline end", () => {
    asModal("sheet", (dialog) => {
      expect(dialog.getBoundingClientRect().height).toBe(window.innerHeight);
      expect(Math.round(dialog.getBoundingClientRect().right)).toBe(
        document.documentElement.clientWidth,
      );
    });
  });
});
