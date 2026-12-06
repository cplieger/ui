import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { closeDialog, installDialogs } from "./dialog.js";

useSystemSheet();

afterEach(async () => {
  vi.restoreAllMocks();
  await page.viewport(1280, 720);
});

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

function corners(dialog: HTMLDialogElement): string[] {
  const cs = getComputedStyle(dialog);
  return [
    cs.borderTopLeftRadius,
    cs.borderTopRightRadius,
    cs.borderBottomRightRadius,
    cs.borderBottomLeftRadius,
  ];
}

/** The overlay radius token as a computed length, read off a probe beside `dialog`. */
function overlayRadius(dialog: HTMLDialogElement): string {
  const probe = document.createElement("div");
  probe.style.setProperty("border-top-left-radius", "var(--cp-radius-overlay)");
  dialog.after(probe);
  try {
    const radius = getComputedStyle(probe).borderTopLeftRadius;
    expect(parseFloat(radius)).toBeGreaterThan(0);
    return radius;
  } finally {
    probe.remove();
  }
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
    expect(corners(dialog)).toEqual(Array(4).fill(overlayRadius(dialog)));
    expect(cs.boxShadow).not.toBe("none");
    expect(cs.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("keeps every corner rounded on a phone", async () => {
    await page.viewport(390, 800);
    const { dialog } = inPlace(variant, 360);
    expect(dialog.getBoundingClientRect().width).toBe(360);
    expect(corners(dialog)).toEqual(Array(4).fill(overlayRadius(dialog)));
  });

  it("takes its content's height, its body under its header", () => {
    const { host, dialog } = inPlace(variant);
    const body = q(host, ".cp-dialog-body").getBoundingClientRect();
    expect(dialog.getBoundingClientRect().height).toBeLessThan(window.innerHeight);
    expect(body.top).toBeGreaterThan(q(host, "header").getBoundingClientRect().top);
  });
});

/** A form taller than the window: a body of many fields, its last one a
 *  control, and a footer of buttons. */
const TALL = `<form method="dialog"><header><h3 id="t">Filters</h3></header><div class="cp-dialog-body">${Array.from({ length: 40 }, (_, i) => `<p>Field ${String(i)}</p>`).join("")}<input id="last" aria-label="Last"></div><footer><button type="button" id="done">Done</button></footer></form>`;

function tall(variant: Variant): { host: HTMLElement; dialog: HTMLDialogElement } {
  const attr = variant === "dialog" ? "" : ` data-variant="${variant}"`;
  const host = build(
    `<div style="inline-size: 600px"><dialog class="cp-dialog"${attr} aria-labelledby="t" open>${TALL}</dialog></div>`,
  );
  return { host, dialog: q(host, "dialog") as HTMLDialogElement };
}

describe("a form taller than the window drawn in place", () => {
  it("is the sheet at its whole content's height, its last control and footer inside it", () => {
    const { host, dialog } = tall("sheet");
    const box = dialog.getBoundingClientRect();
    const body = q(host, ".cp-dialog-body");
    expect(box.height).toBeGreaterThan(window.innerHeight);
    expect(body.scrollHeight).toBe(body.clientHeight);
    expect(q(host, "#last").getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
    expect(q(host, "#done").getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
  });

  it.each(["dialog", "confirm"] as const)(
    "is the %s capped at the window, its body scrolling to its last control above the footer",
    (variant) => {
      const { host, dialog } = tall(variant);
      const box = dialog.getBoundingClientRect();
      const body = q(host, ".cp-dialog-body");
      const footer = q(host, "footer").getBoundingClientRect();
      // The cap is the window less 4rem, inside its two 1px borders.
      expect(box.height).toBeLessThanOrEqual(window.innerHeight - 64 + 2 + 0.5);
      expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
      expect(footer.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
      body.scrollTop = body.scrollHeight;
      expect(q(host, "#last").getBoundingClientRect().bottom).toBeLessThanOrEqual(footer.top + 0.5);
    },
  );
});

describe("closing a dialog drawn in place", () => {
  it.each(["dialog", "sheet"] as const)(
    "closes the %s at once with its value, with no exit, where the engine scripts the exit",
    (variant) => {
      vi.spyOn(CSS, "supports").mockReturnValue(false);
      vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
      const { dialog } = inPlace(variant);
      const closed = vi.fn();
      dialog.addEventListener("close", closed);
      closeDialog(dialog, "kept");
      expect(dialog.open).toBe(false);
      expect(dialog.returnValue).toBe("kept");
      expect(dialog.getAnimations()).toEqual([]);
      return expect.poll(() => closed.mock.calls.length).toBe(1);
    },
  );
});

/** Closed at once: hidden, with no transition or animation left running, now and a frame later. */
async function closedAtOnce(dialog: HTMLDialogElement): Promise<void> {
  expect(dialog.open).toBe(false);
  expect(getComputedStyle(dialog).display).toBe("none");
  expect(dialog.getAnimations()).toEqual([]);
  await new Promise(requestAnimationFrame);
  expect(getComputedStyle(dialog).display).toBe("none");
  expect(dialog.getAnimations()).toEqual([]);
}

describe("closing a dialog drawn in place, as the engine runs", () => {
  // Each case reads the open dialog's style first, so a close that changes
  // it starts the stylesheet's transitions if anything lets them run.
  it.each(["dialog", "sheet"] as const)("closeDialog closes the %s at once", async (variant) => {
    const { dialog } = inPlace(variant);
    expect(getComputedStyle(dialog).opacity).toBe("1");
    closeDialog(dialog, "kept");
    expect(dialog.returnValue).toBe("kept");
    await closedAtOnce(dialog);
  });

  it.each(["dialog", "sheet"] as const)("dialog.close() closes the %s at once", async (variant) => {
    const life = new AbortController();
    installDialogs({ signal: life.signal });
    try {
      const { dialog } = inPlace(variant);
      expect(getComputedStyle(dialog).opacity).toBe("1");
      dialog.close("kept");
      await closedAtOnce(dialog);
    } finally {
      life.abort();
    }
  });

  it("a dialog form's submit closes it at once", async () => {
    const life = new AbortController();
    installDialogs({ signal: life.signal });
    try {
      const { host, dialog } = inPlace("dialog");
      const button = document.createElement("button");
      button.value = "done";
      q(host, "form").append(button);
      expect(getComputedStyle(dialog).opacity).toBe("1");
      (q(host, "form") as HTMLFormElement).requestSubmit(button);
      await expect.poll(() => dialog.open).toBe(false);
      expect(dialog.returnValue).toBe("done");
      await closedAtOnce(dialog);
    } finally {
      life.abort();
    }
  });

  it("leaves a modal dialog's exit to the engine that animates it", () => {
    const { dialog } = inPlace("dialog");
    dialog.close();
    dialog.setAttribute("data-cp-still", "");
    dialog.showModal();
    expect(getComputedStyle(dialog).opacity).toBe("1");
    dialog.removeAttribute("data-cp-still");
    expect(getComputedStyle(dialog).opacity).toBe("1");
    dialog.close();
    const animating = dialog.getAnimations().length > 0;
    expect(animating).toBe(CSS.supports("overlay", "auto"));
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
