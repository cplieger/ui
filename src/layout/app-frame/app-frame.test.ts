import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet({ still: true });

// No browser emulates a notch, so the tests set the tokens the frame reads
// in place of the insets the platform would give.
const root = document.documentElement;
const TOKENS = ["--cp-safe-left", "--cp-safe-right", "--cp-safe-bottom"] as const;

afterEach(async () => {
  for (const name of TOKENS) {
    root.style.removeProperty(name);
  }
  root.removeAttribute("dir");
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  await page.viewport(1280, 720);
});

function insets(left: string, right: string, bottom = "0px"): void {
  root.style.setProperty("--cp-safe-left", left);
  root.style.setProperty("--cp-safe-right", right);
  root.style.setProperty("--cp-safe-bottom", bottom);
}

const FRAME = `
  <div class="cp-app">
    <a class="cp-skip" href="#work">Skip to content</a>
    <header class="cp-header">
      <a class="cp-wordmark" href="#">App</a>
      <nav class="cp-nav" aria-label="Main">
        <a class="cp-nav-item" href="#a" aria-current="page"><span class="cp-nav-label">One</span></a>
        <a class="cp-nav-item" href="#b"><span class="cp-nav-label">Two</span></a>
      </nav>
    </header>
    <aside class="cp-rail">Filters</aside>
    <main class="cp-main" id="work">Work</main>
    <footer class="cp-status"><span>Ready</span></footer>
  </div>
  <section class="cp cp-toaster" aria-label="Notifications"><p>Saved</p></section>`;

const GATE = `<div class="cp-gate"><div class="cp-panel">Sign in</div></div>`;

const DIALOGS = `
  <dialog class="cp-dialog" data-variant="sheet"><div data-part="frame">Sheet</div></dialog>
  <dialog class="cp-dialog"><div data-part="frame">Dialog</div></dialog>`;

const px = (el: Element, property: string): number =>
  Number.parseFloat(getComputedStyle(el).getPropertyValue(property));

/** How far `el`'s content box starts from the window's left edge and ends
 *  from its right edge. */
function contentGaps(el: Element): { left: number; right: number } {
  const r = el.getBoundingClientRect();
  return {
    left: r.left + px(el, "border-left-width") + px(el, "padding-left"),
    right: root.clientWidth - (r.right - px(el, "border-right-width") - px(el, "padding-right")),
  };
}

/** How far `el`'s border box sits from the window's left and right edges. */
function edgeGaps(el: Element): { left: number; right: number } {
  const r = el.getBoundingClientRect();
  return { left: r.left, right: root.clientWidth - r.right };
}

/** The computed values of `properties` on the first match of each selector. */
function computed(
  host: ParentNode,
  table: Record<string, readonly string[]>,
): Record<string, Record<string, string>> {
  return Object.fromEntries(
    Object.entries(table).map(([selector, properties]) => {
      const style = getComputedStyle(q(host, selector));
      return [selector, Object.fromEntries(properties.map((p) => [p, style.getPropertyValue(p)]))];
    }),
  );
}

describe.each(["ltr", "rtl"] as const)("with side insets, %s", (dir) => {
  // Each inset outgrows the 32 px gutter, so max() gives the inset and a sum
  // would give 92 px and 72 px.
  it("pads the header and status line with the larger of the gutter and each inset", () => {
    root.dir = dir;
    insets("60px", "40px");
    const host = build(FRAME);
    for (const selector of [".cp-header", ".cp-status"]) {
      const el = q(host, selector);
      expect(px(el, "padding-left"), selector).toBe(60);
      expect(px(el, "padding-right"), selector).toBe(40);
      const gaps = contentGaps(el);
      expect([gaps.left, gaps.right], selector).toEqual([60, 40]);
    }
  });

  it("pads main with the larger of the gutter and the inset on the side away from the rail", () => {
    root.dir = dir;
    insets("60px", "40px");
    const main = q(build(FRAME), ".cp-main");
    if (dir === "ltr") {
      expect(px(main, "padding-right")).toBe(40);
      expect(contentGaps(main).right).toBe(40);
    } else {
      expect(px(main, "padding-left")).toBe(60);
      expect(contentGaps(main).left).toBe(60);
    }
  });

  it("pads the rail on the side it meets the window", () => {
    root.dir = dir;
    insets("60px", "40px");
    const rail = q(build(FRAME), ".cp-rail");
    if (dir === "ltr") {
      expect(edgeGaps(rail).left).toBe(0);
      expect(px(rail, "padding-left")).toBe(60);
      expect(px(rail, "padding-right")).toBe(12);
    } else {
      expect(edgeGaps(rail).right).toBe(0);
      expect(px(rail, "padding-right")).toBe(40);
      expect(px(rail, "padding-left")).toBe(12);
    }
  });

  it("puts the skip link a gap past the inset on its start side", () => {
    root.dir = dir;
    insets("60px", "40px");
    const gaps = edgeGaps(q(build(FRAME), ".cp-skip"));
    if (dir === "ltr") {
      expect(gaps.left).toBeCloseTo(8 + 60, 1);
    } else {
      expect(gaps.right).toBeCloseTo(8 + 40, 1);
    }
  });

  it("puts the toast stack a gap past the inset on its end side, inside the window", () => {
    root.dir = dir;
    insets("60px", "40px");
    const stack = q(build(FRAME), ".cp-toaster");
    const gaps = edgeGaps(stack);
    if (dir === "ltr") {
      expect(gaps.right).toBeCloseTo(16 + 40, 1);
    } else {
      expect(gaps.left).toBeCloseTo(16 + 60, 1);
    }
    expect(gaps.left).toBeGreaterThanOrEqual(60);
    expect(gaps.right).toBeGreaterThanOrEqual(40);
  });

  it("pads the gate with the larger of the gutter and each inset", () => {
    root.dir = dir;
    insets("60px", "40px");
    const gate = q(build(GATE), ".cp-gate");
    expect(px(gate, "padding-left")).toBe(60);
    expect(px(gate, "padding-right")).toBe(40);
    expect(contentGaps(gate)).toEqual({ left: 60, right: 40 });
  });

  it("pads a sheet on the window side it meets, and at its foot", () => {
    root.dir = dir;
    insets("60px", "40px", "30px");
    const sheet = q(build(DIALOGS), '[data-variant="sheet"]') as HTMLDialogElement;
    sheet.showModal();
    expect(px(sheet, "padding-left")).toBe(dir === "ltr" ? 0 : 60);
    expect(px(sheet, "padding-right")).toBe(dir === "ltr" ? 40 : 0);
    expect(px(sheet, "padding-bottom")).toBe(30);
    expect(px(sheet, "padding-top")).toBe(0);
  });
});

describe("at the compact width", () => {
  it("pads the bottom bar on both sides and over the bottom inset", async () => {
    await page.viewport(390, 844);
    insets("60px", "40px", "30px");
    const host = build(FRAME);
    const bar = q(host, ".cp-header > .cp-nav");
    expect(px(bar, "padding-left")).toBe(60);
    expect(px(bar, "padding-right")).toBe(40);
    expect(px(bar, "padding-bottom")).toBe(30);
    // --cp-nav-inset is what .cp-app keeps clear at its foot.
    const line = px(bar, "border-top-width");
    expect(px(q(host, ".cp-app"), "padding-bottom")).toBeCloseTo(56 + line + 30, 1);
  });

  it("keeps the status line's own foot above the bottom bar", async () => {
    await page.viewport(390, 844);
    insets("0px", "0px", "30px");
    expect(px(q(build(FRAME), ".cp-status"), "padding-bottom")).toBe(4);
  });

  it.each(["ltr", "rtl"] as const)(
    "keeps the toast stack clear of both side insets, %s",
    async (dir) => {
      await page.viewport(390, 844);
      root.dir = dir;
      insets("60px", "40px");
      const gaps = edgeGaps(q(build(FRAME), ".cp-toaster"));
      expect(gaps.left).toBeCloseTo(12 + 60, 1);
      expect(gaps.right).toBeCloseTo(12 + 40, 1);
    },
  );

  it.each(["ltr", "rtl"] as const)(
    "pads a dialog and a sheet on both sides and at the foot, %s",
    async (dir) => {
      await page.viewport(390, 844);
      root.dir = dir;
      insets("60px", "40px", "30px");
      const host = build(DIALOGS);
      for (const dialog of host.querySelectorAll("dialog")) {
        dialog.showModal();
        expect(px(dialog, "padding-left"), dialog.textContent).toBe(60);
        expect(px(dialog, "padding-right"), dialog.textContent).toBe(40);
        expect(px(dialog, "padding-bottom"), dialog.textContent).toBe(30);
        dialog.close();
      }
    },
  );
});

it("pads the status line's foot over the bottom inset wider than 40rem", () => {
  insets("0px", "0px", "30px");
  expect(px(q(build(FRAME), ".cp-status"), "padding-bottom")).toBe(30);
});

it("leaves a dialog drawn in the page's flow unpadded", () => {
  insets("60px", "40px", "30px");
  const sheet = q(build(DIALOGS), '[data-variant="sheet"]') as HTMLDialogElement;
  sheet.show();
  expect(getComputedStyle(sheet).padding).toBe("0px");
});

// What rests on the window's foot with no bottom bar under it clears the
// bottom inset; over the bar, the bar's height already holds it.
const FOOT = `
  <form class="cp-settings"><div class="cp-savebar"><span>Unsaved changes</span></div></form>
  <div class="cp-list-detail" data-variant="wide" data-cp-docked>
    <ul class="cp-list"></ul><section class="cp-detail">Detail</section>
  </div>
  <div class="cp-context" data-cp-docked><details class="cp-context-panel" open></details></div>`;

describe("at the window's foot", () => {
  it.each([
    ["a 30 px bottom inset", "30px", 42],
    ["no inset", "0px", 12],
  ])("lifts the save bar 12 px past %s", (_, bottom, lift) => {
    insets("0px", "0px", bottom);
    expect(px(q(build(FOOT), ".cp-savebar"), "bottom")).toBe(lift);
  });

  it("lifts the save bar 12 px past the bottom bar, whose height holds the inset", async () => {
    await page.viewport(390, 844);
    insets("0px", "0px", "30px");
    const host = build(FRAME + FOOT);
    const line = px(q(host, ".cp-header > .cp-nav"), "border-top-width");
    expect(px(q(host, ".cp-savebar"), "bottom")).toBeCloseTo(56 + line + 30 + 12, 1);
  });

  it("pads the page's scroll end by the bottom inset, so focus stops clear of it", () => {
    insets("0px", "0px", "30px");
    build(FRAME);
    expect(px(root, "scroll-padding-bottom")).toBe(30);
  });

  it("keeps a docked detail and context panel short of the bottom inset", () => {
    insets("0px", "0px", "30px");
    const host = build(FOOT);
    for (const selector of [".cp-detail", ".cp-context-panel"]) {
      expect(px(q(host, selector), "max-height"), selector).toBeCloseTo(innerHeight - 30, 1);
    }
  });

  it("pads the gate's and the rail's foot with the larger of their gap and the inset", () => {
    insets("0px", "0px", "40px");
    expect(px(q(build(GATE), ".cp-gate"), "padding-bottom")).toBe(40);
    expect(px(q(build(FRAME), ".cp-rail"), "padding-bottom")).toBe(40);
  });
});

// The frame with no inset, as on a desktop browser, written from the rules'
// gutters: 32 px at 1280 px (the cap), 16 px at 390 px (the floor), and 12vh
// of 720 px is 86.4 px.
const WIDE: Record<string, readonly string[]> = {
  ".cp-header": ["padding-left", "padding-right"],
  ".cp-main": ["padding-top", "padding-right", "padding-bottom", "padding-left"],
  ".cp-status": ["padding-top", "padding-right", "padding-bottom", "padding-left"],
  ".cp-rail": ["padding-top", "padding-right", "padding-bottom", "padding-left"],
  ".cp-toaster": ["bottom", "inline-size"],
};
const WIDE_TODAY = {
  ".cp-header": { "padding-left": "32px", "padding-right": "32px" },
  ".cp-main": {
    "padding-top": "24px",
    "padding-right": "32px",
    "padding-bottom": "40px",
    "padding-left": "32px",
  },
  ".cp-status": {
    "padding-top": "4px",
    "padding-right": "32px",
    "padding-bottom": "4px",
    "padding-left": "32px",
  },
  ".cp-rail": {
    "padding-top": "24px",
    "padding-right": "12px",
    "padding-bottom": "16px",
    "padding-left": "12px",
  },
  ".cp-toaster": { bottom: "64px", "inline-size": "384px" },
};

describe.each([
  ["unset, as on a browser with no inset", false],
  ["0px", true],
])("with the tokens %s", (_, zero) => {
  const tokens = (): void => {
    if (zero) {
      insets("0px", "0px", "0px");
    }
  };

  it.each(["ltr", "rtl"] as const)("draws the wide frame as before, %s", (dir) => {
    root.dir = dir;
    tokens();
    const host = build(FRAME);
    expect(computed(host, WIDE)).toEqual(WIDE_TODAY);
    const start = dir === "ltr" ? "left" : "right";
    const end = dir === "ltr" ? "right" : "left";
    expect(getComputedStyle(q(host, ".cp-skip")).getPropertyValue(start)).toBe("8px");
    expect(getComputedStyle(q(host, ".cp-toaster")).getPropertyValue(end)).toBe("16px");
  });

  it("draws the save bar, the docked panes and the page's scroll end as before", () => {
    tokens();
    const host = build(FRAME + FOOT);
    expect(px(q(host, ".cp-savebar"), "bottom")).toBe(12);
    for (const selector of [".cp-detail", ".cp-context-panel"]) {
      expect(px(q(host, selector), "max-height"), selector).toBeCloseTo(innerHeight, 1);
    }
    expect(px(root, "scroll-padding-bottom") || 0).toBe(0);
  });

  it("draws the gate as before", () => {
    tokens();
    const gate = q(build(GATE), ".cp-gate");
    // WebKit keeps 12vh as 86.400002px.
    expect(px(gate, "padding-top")).toBeCloseTo(86.4, 3);
    expect(["padding-right", "padding-bottom", "padding-left"].map((p) => px(gate, p))).toEqual([
      32, 32, 32,
    ]);
  });

  it("draws the sheet as before", () => {
    tokens();
    const sheet = q(build(DIALOGS), '[data-variant="sheet"]') as HTMLDialogElement;
    sheet.showModal();
    expect(px(sheet, "padding-left") + px(sheet, "padding-right")).toBe(0);
    expect(px(sheet, "padding-top") + px(sheet, "padding-bottom")).toBe(0);
  });

  it("draws the compact bar, status line, toast stack and dialogs as before", async () => {
    await page.viewport(390, 844);
    tokens();
    const host = build(FRAME + DIALOGS);
    const bar = q(host, ".cp-header > .cp-nav");
    const line = px(bar, "border-top-width");
    expect(
      computed(host, { ".cp-header > .cp-nav": ["padding"], ".cp-status": ["padding"] }),
    ).toEqual({
      ".cp-header > .cp-nav": { padding: "0px" },
      ".cp-status": { padding: "4px 16px" },
    });
    expect(px(q(host, ".cp-app"), "padding-bottom")).toBeCloseTo(56 + line, 1);
    const stack = edgeGaps(q(host, ".cp-toaster"));
    expect([stack.left, stack.right]).toEqual([12, 12]);
    for (const dialog of host.querySelectorAll("dialog")) {
      dialog.showModal();
      expect(getComputedStyle(dialog).padding, dialog.textContent).toBe("0px");
      dialog.close();
    }
  });
});
