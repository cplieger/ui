import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { frame } from "../../core/test-helpers/frame.js";
import { attributeWrites } from "../../core/test-helpers/writes.js";
import { installAnchors, showPopoverAt } from "./anchor.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
    p.hidePopover();
  }
  document.body.replaceChildren();
});

function menuFor(...openers: string[]): { pop: HTMLElement; buttons: HTMLButtonElement[] } {
  const pop = document.createElement("div");
  pop.id = "menu";
  pop.popover = "auto";
  pop.textContent = "Menu";
  const buttons = openers.map((word) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = word;
    b.setAttribute("popovertarget", "menu");
    return b;
  });
  document.body.append(...buttons, pop);
  return { pop, buttons };
}

/** A popover placed under its implicit anchor. */
function placed(pop: HTMLElement): void {
  Object.assign(pop.style, {
    position: "fixed",
    inset: "auto",
    margin: "0",
    positionArea: "block-end span-inline-end",
  });
}

describe("installAnchors", () => {
  it("places a popover shared by several buttons by the one pressed, writing no anchor names", async () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Row one", "Row two");
    const [one, two] = buttons as [HTMLButtonElement, HTMLButtonElement];
    placed(pop);
    two.style.marginInlineStart = "200px";
    await userEvent.click(one);
    expect(pop.getBoundingClientRect().left).toBeCloseTo(one.getBoundingClientRect().left, 0);
    expect(pop.getBoundingClientRect().top).toBeCloseTo(one.getBoundingClientRect().bottom, 0);
    pop.hidePopover();
    await userEvent.click(two);
    expect(pop.getBoundingClientRect().left).toBeCloseTo(two.getBoundingClientRect().left, 0);
    for (const el of [one, two, pop]) {
      expect(el.getAttribute("style") ?? "").not.toMatch(/anchor-name|position-anchor/);
    }
  });

  it("gives focus inside a popover back to the source a script opened it from, which never had focus", () => {
    installAnchors({ signal: life.signal });
    const { pop } = menuFor();
    const opener = document.createElement("button");
    opener.textContent = "Open";
    const inner = document.createElement("button");
    inner.textContent = "Inside";
    pop.append(inner);
    document.body.append(opener);
    pop.showPopover({ source: opener });
    inner.focus();
    pop.hidePopover();
    expect(document.activeElement).toBe(opener);
  });

  it("leaves focus that moved out of the popover where it went", () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Open");
    const other = document.createElement("input");
    document.body.append(other);
    pop.showPopover({ source: buttons[0] as HTMLButtonElement });
    other.focus();
    pop.hidePopover();
    expect(document.activeElement).toBe(other);
  });
});

describe("showPopoverAt", () => {
  it("opens a popover at a point, kept inside the window, and goes back to its opener after", async () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Open");
    pop.style.inlineSize = "200px";
    pop.style.blockSize = "120px";
    placed(pop);
    showPopoverAt(pop, innerWidth - 10, 40);
    expect(pop.matches(":popover-open")).toBe(true);
    expect(pop.hasAttribute("data-cp-at")).toBe(true);
    const at = pop.getBoundingClientRect();
    expect(at.right).toBeLessThanOrEqual(innerWidth);
    expect(at.top).toBeCloseTo(40, 0);
    pop.hidePopover();
    const [b] = buttons as [HTMLButtonElement];
    await userEvent.click(b);
    expect(pop.hasAttribute("data-cp-at")).toBe(false);
    expect(pop.style.inset).toBe("auto");
    expect(pop.getBoundingClientRect().top).toBeCloseTo(b.getBoundingClientRect().bottom, 0);
  });

  it("rewrites no data-cp-at when it opens a placed popover at another point", async () => {
    installAnchors({ signal: life.signal });
    const { pop } = menuFor("Open");
    placed(pop);
    showPopoverAt(pop, 40, 40);
    const writes = await attributeWrites(pop, () => {
      showPopoverAt(pop, 80, 60);
    }, ["data-cp-at"]);
    expect(writes).toEqual([]);
    expect(pop.getBoundingClientRect().top).toBeCloseTo(60, 0);
  });

  it("frees a popover opened at a point from its opener's size where position-anchor takes only auto or a name, as Safari 26.4", async () => {
    const { pop, buttons } = menuFor("Open");
    const opener = buttons[0] as HTMLButtonElement;
    opener.style.inlineSize = "300px";
    placed(pop);
    pop.style.inlineSize = "anchor-size(width)";
    pop.style.padding = "0";
    pop.style.border = "0";
    // Safari 26.4 drops a position-anchor value other than auto or a name.
    const style = pop.style;
    const set = style.setProperty.bind(style);
    Object.defineProperty(style, "setProperty", {
      configurable: true,
      value: (property: string, value: string, priority?: string) => {
        if (property !== "position-anchor" || /^(auto|--[\w-]+)$/.test(value)) {
          set(property, value, priority);
        }
      },
    });
    await userEvent.click(opener);
    expect(pop.getBoundingClientRect().width).toBeCloseTo(300, 0);
    pop.hidePopover();
    showPopoverAt(pop, 10, 10);
    expect(pop.getBoundingClientRect().width).toBeLessThan(300);
  });
});

describe("showPopoverAt in the part of the window in view", () => {
  function sized(width: number, height: number): HTMLElement {
    const { pop } = menuFor();
    Object.assign(pop.style, {
      inlineSize: `${String(width)}px`,
      blockSize: `${String(height)}px`,
      padding: "0",
      border: "0",
    });
    return pop;
  }
  /** Stands in for the visual viewport an on-screen keyboard or a pinch zoom
   *  leaves, since the test runs in a frame, whose own visual viewport the
   *  page's zoom does not shrink. */
  function inView(left: number, top: number, width: number, height: number): void {
    vi.stubGlobal("visualViewport", { offsetLeft: left, offsetTop: top, width, height });
  }
  const at = (pop: HTMLElement): DOMRect => pop.getBoundingClientRect();

  it("keeps a popover 8px inside the visual viewport, which an on-screen keyboard or a pinch zoom shrinks", () => {
    const pop = sized(200, 120);
    inView(100, 50, 400, 300);
    for (const [x, y] of [
      [480, 340],
      [20, 10],
    ] as const) {
      showPopoverAt(pop, x, y);
      const box = at(pop);
      expect(box.left).toBeGreaterThanOrEqual(108);
      expect(box.right).toBeLessThanOrEqual(492);
      expect(box.top).toBeGreaterThanOrEqual(58);
      expect(box.bottom).toBeLessThanOrEqual(342);
    }
    vi.stubGlobal("visualViewport", null);
    showPopoverAt(pop, innerWidth - 4, innerHeight - 4);
    expect(at(pop).right).toBeLessThanOrEqual(innerWidth - 8);
    expect(at(pop).bottom).toBeLessThanOrEqual(innerHeight - 8);
  });

  it("opens a popover near the bottom above the point, 16px clear of the finger, growing from the corner at the point", () => {
    const pop = sized(200, 120);
    const y = innerHeight - 40;
    showPopoverAt(pop, 40, y);
    expect(at(pop).left).toBeCloseTo(40, 0);
    expect(at(pop).bottom).toBeCloseTo(y - 16, 0);
    expect(getComputedStyle(pop).transformOrigin).toBe("0px 120px");
    showPopoverAt(pop, 40, 40);
    expect(at(pop).top).toBeCloseTo(40, 0);
    expect(getComputedStyle(pop).transformOrigin).toBe("0px 0px");
  });

  it("opens a popover near the right edge left of the point, at its full width", () => {
    const { pop } = menuFor();
    Object.assign(pop.style, { padding: "0", border: "0" });
    pop.textContent = "Move to another collection";
    pop.showPopover();
    const width = pop.offsetWidth;
    pop.hidePopover();
    const x = innerWidth - 60;
    expect(width).toBeGreaterThan(120);
    showPopoverAt(pop, x, 40);
    expect(pop.offsetWidth).toBe(width);
    expect(at(pop).right).toBeCloseTo(x, 0);
    const [ox, oy] = getComputedStyle(pop).transformOrigin.split(" ").map(parseFloat);
    expect(ox).toBeCloseTo(width, 0);
    expect(oy).toBe(0);
  });

  it("moves a popover in where it fits on neither side of the point, and shrinks one taller than the view to scroll", () => {
    const pop = sized(200, 120);
    inView(0, 0, innerWidth, 200);
    showPopoverAt(pop, 40, 100);
    expect(at(pop).top).toBeCloseTo(8, 0);
    expect(at(pop).bottom).toBeCloseTo(128, 0);

    const { pop: tall } = menuFor();
    tall.id = "tall";
    Object.assign(tall.style, {
      padding: "4px",
      border: "2px solid",
      boxSizing: "content-box",
      overflow: "visible",
    });
    const rows = document.createElement("div");
    rows.style.blockSize = "300px";
    tall.replaceChildren(rows);
    inView(0, 20, innerWidth, 100);
    showPopoverAt(tall, 40, 60);
    expect(at(tall).top).toBeCloseTo(28, 0);
    expect(at(tall).bottom).toBeCloseTo(112, 0);
    expect(tall.scrollHeight).toBeGreaterThan(tall.clientHeight);
    vi.unstubAllGlobals();
    tall.hidePopover();
    showPopoverAt(tall, 40, 40);
    expect(at(tall).height).toBeCloseTo(312, 0);
  });

  it("opens a popover in a right-to-left context left of the point, and flips and moves it the same way", () => {
    const pop = sized(200, 120);
    const rtl = document.createElement("div");
    rtl.dir = "rtl";
    document.body.append(rtl);
    rtl.append(pop);
    showPopoverAt(pop, 400, 40);
    expect(at(pop).right).toBeCloseTo(400, 0);
    expect(at(pop).top).toBeCloseTo(40, 0);
    expect(getComputedStyle(pop).transformOrigin).toBe("200px 0px");
    const y = innerHeight - 40;
    showPopoverAt(pop, 60, y);
    expect(at(pop).left).toBeCloseTo(60, 0);
    expect(at(pop).bottom).toBeCloseTo(y - 16, 0);
    expect(getComputedStyle(pop).transformOrigin).toBe("0px 120px");
    inView(0, 0, 150, innerHeight);
    showPopoverAt(pop, 100, 40);
    expect(at(pop).right).toBeCloseTo(142, 0);
  });
});

describe("showPopoverAt in a second document", () => {
  it("keeps a popover 8px inside its own frame's view", () => {
    const { doc } = frame();
    const pop = doc.createElement("div");
    pop.popover = "manual";
    Object.assign(pop.style, { inlineSize: "100px", blockSize: "60px", padding: "0", border: "0" });
    doc.body.append(pop);
    showPopoverAt(pop, 316, 236);
    const box = pop.getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(312);
    expect(box.bottom).toBeLessThanOrEqual(232);
  });

  it("holds a popover a frame's document made once it moves into the page", () => {
    installAnchors({ signal: life.signal });
    const { doc } = frame();
    const pop = doc.createElement("div");
    pop.popover = "manual";
    const inner = doc.createElement("button");
    pop.append(inner);
    const opener = document.createElement("button");
    document.body.append(opener, pop);
    pop.showPopover({ source: opener });
    inner.focus();
    pop.hidePopover();
    expect(document.activeElement).toBe(opener);
  });
});
