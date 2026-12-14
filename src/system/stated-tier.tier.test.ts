import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { pointerTier } from "../core/platform/platform.js";
import { TIER } from "../core/test-helpers/tier.js";
import { build, q, useSystemSheet } from "./test-helpers/css.js";

useSystemSheet();

const root = document.documentElement;

afterEach(() => {
  delete root.dataset["pointer"];
  delete root.dataset["targets"];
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

describe(`under a ${TIER} pointer, one mounted control`, () => {
  it("takes the tier of each value data-pointer is given, in CSS and in script", () => {
    const button = q(build('<button class="cp-button" type="button">Go</button>'), "button");
    button.style.transition = "none";
    const seen = [];
    const want = [];
    for (const value of ["fine", "coarse", "", "auto", "corase", undefined]) {
      if (value === undefined) {
        delete root.dataset["pointer"];
      } else {
        root.dataset["pointer"] = value;
      }
      const tier = value === "fine" || value === "coarse" ? value : TIER;
      seen.push([
        value,
        getComputedStyle(root).getPropertyValue("--cp-pointer").trim(),
        button.getBoundingClientRect().height,
        pointerTier(document),
      ]);
      want.push([value, tier, SIZES[tier].controlH, tier]);
    }
    expect(seen).toEqual(want);
  });

  it("takes the coarse sizes under data-targets=larger and the stated tier's once it goes", () => {
    const el = build(
      '<button class="cp-button" type="button">Go</button><input class="cp-checkbox" type="checkbox" aria-label="Box">',
    );
    const button = q(el, "button");
    button.style.transition = "none";
    root.dataset["pointer"] = "fine";
    const read = (): unknown[] => [
      getComputedStyle(root).getPropertyValue("--cp-pointer").trim(),
      getComputedStyle(root).getPropertyValue("--cp-targets").trim(),
      button.getBoundingClientRect().height,
      q(el, ".cp-checkbox").getBoundingClientRect().width,
      pointerTier(document),
    ];
    root.dataset["targets"] = "larger";
    const larger = read();
    delete root.dataset["targets"];
    expect([larger, read()]).toEqual([
      ["fine", "coarse", SIZES.coarse.controlH, SIZES.coarse.box, "fine"],
      ["fine", "fine", SIZES.fine.controlH, SIZES.fine.box, "fine"],
    ]);
  });
});

describe.each(["coarse", "fine"] as const)(
  `under a ${TIER} pointer, a page that loads with data-pointer=%s`,
  (stated) => {
    it("gives Copy its target before any input reaches the page", async () => {
      const frame = document.createElement("iframe");
      frame.style.cssText = "inline-size: 30rem; block-size: 10rem; border: 0";
      const sheet = new URL("../../css/system.css", import.meta.url).href;
      frame.srcdoc =
        `<!doctype html><html class="cp" data-theme="light" data-pointer="${stated}"><head><link rel="stylesheet" href="${sheet}"></head>` +
        '<body><div style="padding: 40px"><div class="cp-code"><code>cpk_test-key</code><button class="cp-button cp-copy" type="button" aria-label="Copy">Copy</button></div></div></body></html>';
      const loaded = new Promise((resolve) => {
        frame.addEventListener("load", resolve, { once: true });
      });
      document.body.append(frame);
      try {
        await loaded;
        const doc = frame.contentDocument as Document;
        const copy = q(doc, "button");
        const box = copy.getBoundingClientRect();
        const mid = box.left + box.width / 2;
        const reach = stated === "coarse" ? (SIZES.coarse.hitMin - box.height) / 2 - 0.5 : 1;
        const reached = (y: number): boolean => doc.elementFromPoint(mid, y) === copy;
        expect([reached(box.top - reach), reached(box.bottom + reach)]).toEqual(
          stated === "coarse" ? [true, true] : [false, false],
        );
      } finally {
        frame.remove();
      }
    });
  },
);

// No attribute follows the primary pointer; either value states the tier
// under either pointer. data-targets="larger" gives the coarse tier's sizes
// and keeps the pointer kind, which hover, selection and text size follow.
describe.each([
  [undefined, undefined, TIER, TIER],
  ["fine", undefined, "fine", "fine"],
  ["coarse", undefined, "coarse", "coarse"],
  ["fine", "larger", "coarse", "fine"],
  [undefined, "larger", "coarse", TIER],
] as const)(
  `under a ${TIER} pointer, data-pointer=%s and data-targets=%s`,
  (stated, targets, sizes, kind) => {
    const want = SIZES[sizes];

    function state(): void {
      if (stated !== undefined) {
        root.dataset["pointer"] = stated;
      }
      if (targets !== undefined) {
        root.dataset["targets"] = targets;
      }
    }

    it(`sets the ${sizes} tier's tokens on the root`, () => {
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

    it("lets an app's later plain :root token win over the tier's", () => {
      state();
      const style = document.createElement("style");
      style.textContent = ":root { --cp-control-h: 52px; }";
      document.head.append(style);
      try {
        const probe = build("").appendChild(document.createElement("div"));
        probe.style.blockSize = "var(--cp-control-h)";
        expect(probe.getBoundingClientRect().height).toBe(52);
      } finally {
        style.remove();
      }
    });

    it(`gives a field's buttons a target of the ${sizes} tier's minimum`, () => {
      state();
      const el = build(FIELD_BUTTONS);
      for (const b of el.querySelectorAll("button")) {
        b.style.transition = "none";
        const label = b.getAttribute("aria-label") ?? "";
        const box = b.getBoundingClientRect();
        const mid = box.left + box.width / 2;
        // Half a pixel short of a finger's target's edge; a mouse's target is
        // the box, so a pixel past it misses.
        const reach = sizes === "coarse" ? (want.hitMin - box.height) / 2 - 0.5 : 1;
        const reached = (y: number): boolean => document.elementFromPoint(mid, y) === b;
        expect([reached(box.top - reach), reached(box.bottom + reach)], label).toEqual(
          sizes === "coarse" ? [true, true] : [false, false],
        );
      }
    });

    it(`spaces wrapped chips for the ${sizes} tier's remove targets`, () => {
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
        sizes === "coarse"
          ? ["20px", "8px", "10px", "24px", "20px"]
          : ["4px", "4px", "4px", "20px", "8px"],
      );
    });

    it(`sizes a switch, a checkbox and a radio for the ${sizes} tier`, () => {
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

    it(`gives a menu's options the ${sizes} tier's height`, () => {
      state();
      const el = build(
        '<div class="cp-menu" role="menu" aria-label="Actions"><button class="cp-list-row" role="menuitem" type="button">Edit</button></div>',
      );
      expect(q(el, '[role="menuitem"]').getBoundingClientRect().height).toBe(
        sizes === "coarse" ? want.controlH : want.controlHSm,
      );
    });

    it(`gives a menu's options the ${sizes} tier's height under a local small-control token`, () => {
      state();
      const el = build(
        '<div class="cp-menu" role="menu" aria-label="Actions" style="--cp-control-h-sm: 28px"><button class="cp-list-row" role="menuitem" type="button">Edit</button></div>',
      );
      expect(q(el, '[role="menuitem"]').getBoundingClientRect().height).toBe(
        sizes === "coarse" ? want.controlH : 28,
      );
    });

    it(`${kind === "coarse" ? "selects no" : "selects"} text a hold reaches when the root is the context zone`, () => {
      build("");
      state();
      root.setAttribute("data-cp-context", "");
      try {
        // user-select does not inherit: a child takes its parent's "none" as
        // its used value, so the body carries the root zone's rule.
        const zone = getComputedStyle(document.body);
        expect((zone.userSelect || zone.webkitUserSelect) === "none").toBe(kind === "coarse");
      } finally {
        root.removeAttribute("data-cp-context");
      }
    });

    it(`keeps a select panel's filter at the ${kind} tier's text size when it takes focus`, () => {
      state();
      const el = build(
        '<button class="cp-button" type="button" popovertarget="tier-sp">Labels</button>' +
          '<div class="cp-popover cp-select-panel" data-variant="panel" id="tier-sp" popover role="dialog" aria-label="Labels"><form>' +
          '<input class="cp-input" aria-label="Filter labels"><ul role="listbox" aria-label="Labels"><li class="cp-list-row" role="option" aria-selected="false">bug</li></ul>' +
          '<div class="cp-cluster"><button class="cp-button" data-size="sm">Apply</button></div></form></div>',
      );
      const panel = q(el, ".cp-popover");
      panel.showPopover();
      try {
        const filter = q(el, ".cp-input");
        const before = getComputedStyle(filter).fontSize;
        filter.focus();
        const gap =
          q(el, '[role="listbox"]').getBoundingClientRect().top -
          filter.getBoundingClientRect().bottom;
        const size = kind === "coarse" ? "16px" : "14px";
        expect([before, getComputedStyle(filter).fontSize]).toEqual([size, size]);
        expect(gap).toBeCloseTo(8, 0);
        // Safari 26.4 drops a style query's declarations from a restyled child
        // of a display: contents parent (WebKit bug 301871).
        expect(getComputedStyle(q(el, "form")).display).not.toBe("contents");
      } finally {
        panel.hidePopover();
      }
    });

    it(`${kind === "coarse" ? "selects no" : "selects"} text a hold reaches in a context zone`, () => {
      state();
      const zone = getComputedStyle(
        q(build("<div data-cp-context>Frieren</div>"), "[data-cp-context]"),
      );
      const select = zone.userSelect || zone.webkitUserSelect;
      expect(select === "none").toBe(kind === "coarse");
    });

    it(`sets a field's text at ${kind === "coarse" ? "16px or more" : "the interface size"}`, () => {
      state();
      const el = build(
        '<input class="cp-input" aria-label="Name"><div class="cp-tokens"><input aria-label="Tags"></div>' +
          '<div class="cp-stepper"><button class="cp-button" aria-label="Fewer">-</button><input type="number" value="3" aria-label="Count"><button class="cp-button" aria-label="More">+</button></div>',
      );
      const want = kind === "coarse" ? "16px" : "14px";
      expect(
        [".cp-input", ".cp-tokens > input", ".cp-stepper > input"].map(
          (sel) => getComputedStyle(q(el, sel)).fontSize,
        ),
      ).toEqual([want, want, want]);
    });

    it(`${kind === "coarse" ? "keeps" : "stops"} the page's overscroll`, () => {
      build("");
      state();
      expect(getComputedStyle(root).overscrollBehaviorY).toBe(kind === "coarse" ? "auto" : "none");
    });

    it(`${kind === "coarse" ? "leaves" : "replaces"} an app's own layered overscroll rule`, () => {
      build("");
      state();
      const style = document.createElement("style");
      style.textContent = "@layer reset { html { overscroll-behavior-y: contain; } }";
      document.head.append(style);
      try {
        expect(getComputedStyle(root).overscrollBehaviorY).toBe(
          kind === "coarse" ? "contain" : "none",
        );
      } finally {
        style.remove();
      }
    });

    it(`${kind === "fine" && anyHover ? "fills" : "fills no"} a hovered button or link`, async () => {
      state();
      const el = build('<a href="#h">link</a> <button class="cp-button" type="button">Go</button>');
      const a = q(el, "a");
      const button = q(el, "button");
      a.style.transition = "none";
      button.style.transition = "none";
      const rest = [
        getComputedStyle(a).textDecorationColor,
        getComputedStyle(button).backgroundImage,
      ];
      const now = { force: true };
      await userEvent.hover(a, now);
      const link = getComputedStyle(a).textDecorationColor;
      await userEvent.hover(button, now);
      const fill = getComputedStyle(button).backgroundImage;
      await userEvent.unhover(button, now);
      expect([link === rest[0], fill === rest[1]]).toEqual(
        kind === "fine" && anyHover ? [false, false] : [true, true],
      );
    });

    it.runIf(kind === "fine" && anyHover)(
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
  },
);
