import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addAnchorName,
  anchorOf,
  anchorTo,
  installAnchors,
  removeAnchorName,
  showPopoverAt,
} from "./anchor.js";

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

describe("installAnchors", () => {
  it("anchors a popover to the button that opens it, by one name per pair", () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Row one");
    const [b] = buttons as [HTMLButtonElement];
    b.click();
    expect(pop.matches(":popover-open")).toBe(true);
    const name = b.style.getPropertyValue("anchor-name");
    expect(name).toMatch(/^--cp-anchor-\d+$/);
    expect(pop.style.getPropertyValue("position-anchor")).toBe(name);
  });

  it("moves a popover shared by several buttons to the one pressed", () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Row one", "Row two");
    const [one, two] = buttons as [HTMLButtonElement, HTMLButtonElement];
    one.click();
    pop.hidePopover();
    two.click();
    expect(pop.style.getPropertyValue("position-anchor")).toBe(
      two.style.getPropertyValue("anchor-name"),
    );
    expect(one.style.getPropertyValue("anchor-name")).not.toBe(
      two.style.getPropertyValue("anchor-name"),
    );
  });

  it("follows a commandfor button with a popover command too", () => {
    installAnchors({ signal: life.signal });
    const { pop } = menuFor();
    const b = document.createElement("button");
    b.setAttribute("commandfor", "menu");
    b.setAttribute("command", "toggle-popover");
    document.body.append(b);
    b.click();
    expect(pop.style.getPropertyValue("position-anchor")).toBe(
      b.style.getPropertyValue("anchor-name"),
    );
  });

  it("leaves a button inside its own popover, and every press once its signals abort, alone", () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Open");
    const inner = document.createElement("button");
    inner.setAttribute("popovertarget", "menu");
    pop.append(inner);
    pop.showPopover();
    inner.click();
    expect(inner.style.getPropertyValue("anchor-name")).toBe("");
    life.abort();
    (buttons[0] as HTMLButtonElement).click();
    expect((buttons[0] as HTMLButtonElement).style.getPropertyValue("anchor-name")).toBe("");
  });
});

describe("anchorTo and showPopoverAt", () => {
  it("opens a popover at a point, kept inside the window, and goes back to its anchor after", () => {
    const { pop, buttons } = menuFor("Open");
    pop.style.inlineSize = "200px";
    pop.style.blockSize = "120px";
    pop.style.position = "fixed";
    pop.style.margin = "0";
    showPopoverAt(pop, innerWidth - 10, 40);
    expect(pop.matches(":popover-open")).toBe(true);
    expect(pop.hasAttribute("data-cp-at")).toBe(true);
    const box = pop.getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(innerWidth);
    expect(box.top).toBeCloseTo(40, 0);
    anchorTo(pop, buttons[0] as HTMLButtonElement);
    expect(pop.hasAttribute("data-cp-at")).toBe(false);
    expect(pop.style.left).toBe("");
  });

  it("names the element a popover sits by: the opener pressed last, none at a point", () => {
    installAnchors({ signal: life.signal });
    const { pop, buttons } = menuFor("Row one", "Row two");
    const [one, two] = buttons as [HTMLButtonElement, HTMLButtonElement];
    expect(anchorOf(pop)).toBeNull();
    one.click();
    expect(anchorOf(pop)).toBe(one);
    pop.hidePopover();
    two.click();
    expect(anchorOf(pop)).toBe(two);
    pop.hidePopover();
    showPopoverAt(pop, 10, 10);
    expect(anchorOf(pop)).toBeNull();
  });

  it("frees a popover opened at a point from its old opener's name and size where position-anchor takes only auto or a name, as Safari 26.4", () => {
    const { pop, buttons } = menuFor("Open");
    const opener = buttons[0] as HTMLButtonElement;
    opener.style.inlineSize = "300px";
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
    anchorTo(pop, opener);
    pop.showPopover();
    expect(pop.getBoundingClientRect().width).toBeCloseTo(300, 0);
    pop.hidePopover();
    showPopoverAt(pop, 10, 10);
    expect(anchorOf(pop)).toBeNull();
    expect(pop.style.getPropertyValue("position-anchor")).not.toBe(
      opener.style.getPropertyValue("anchor-name"),
    );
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

describe("addAnchorName and removeAnchorName", () => {
  function named(): { el: HTMLElement; done: () => void } {
    const el = document.createElement("button");
    el.id = "named";
    const css = document.createElement("style");
    css.textContent = "#named { anchor-name: --sheet; }";
    document.head.append(css);
    document.body.append(el);
    return {
      el,
      done: () => {
        css.remove();
      },
    };
  }
  const declared = (el: HTMLElement): [string, string] => [
    el.style.getPropertyValue("anchor-name"),
    el.style.getPropertyPriority("anchor-name"),
  ];

  it("puts an element's none !important back over its stylesheet's name once its last added name is out", () => {
    const { el, done } = named();
    try {
      el.style.setProperty("anchor-name", "none", "important");
      addAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--tip", "important"]);
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["none", "important"]);
      expect(getComputedStyle(el).getPropertyValue("anchor-name")).toBe("none");
    } finally {
      done();
    }
  });

  it("keeps the declaration the element's own code writes while a name is added, and takes out only that name", () => {
    const { el, done } = named();
    try {
      addAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--sheet, --tip", ""]);
      el.style.setProperty("anchor-name", "--app", "important");
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--app", "important"]);
      el.style.setProperty("anchor-name", "--app");
      addAnchorName(el, "--tip");
      el.style.setProperty("anchor-name", "--app, --tip, --more");
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--app, --more", ""]);
    } finally {
      done();
    }
  });

  it("leaves a declaration it never added a name to as it was, the name included", () => {
    const { el, done } = named();
    try {
      el.style.setProperty("anchor-name", "none");
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["none", ""]);
      el.style.setProperty("anchor-name", "--a, --tip", "important");
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--a, --tip", "important"]);
    } finally {
      done();
    }
  });

  it("adds a name beside the names an inherit or a var() declaration gives, and puts that declaration back", () => {
    const { el, done } = named();
    const parent = document.createElement("div");
    parent.style.setProperty("anchor-name", "--parent");
    parent.style.setProperty("--names", "--app");
    document.body.append(parent);
    parent.append(el);
    const computed = () => getComputedStyle(el).getPropertyValue("anchor-name");
    try {
      for (const [own, names] of [
        ["inherit", "--parent"],
        ["var(--names)", "--app"],
      ] as const) {
        el.style.setProperty("anchor-name", own);
        addAnchorName(el, "--tip");
        expect(computed()).toBe(`${names}, --tip`);
        removeAnchorName(el, "--tip");
        expect(declared(el)).toEqual([own, ""]);
        expect(computed()).toBe(names);
      }
    } finally {
      done();
    }
  });

  it("keeps a name the element declared itself once that name is added and taken out", () => {
    const { el, done } = named();
    try {
      el.style.setProperty("anchor-name", "--app, --tip");
      addAnchorName(el, "--tip");
      addAnchorName(el, "--more");
      expect(declared(el)).toEqual(["--app, --tip, --more", ""]);
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--app, --tip, --more", ""]);
      removeAnchorName(el, "--more");
      expect(declared(el)).toEqual(["--app, --tip", ""]);
    } finally {
      done();
    }
  });

  it("takes a name added to an element out of its copy, and leaves the copy's own names", () => {
    const { el, done } = named();
    try {
      el.style.setProperty("anchor-name", "--app");
      addAnchorName(el, "--tip");
      const copy = el.cloneNode(true) as HTMLElement;
      copy.id = "";
      document.body.append(copy);
      removeAnchorName(copy, "--app");
      expect(declared(copy)).toEqual(["--app, --tip", ""]);
      addAnchorName(copy, "--more");
      removeAnchorName(copy, "--more");
      expect(declared(copy)).toEqual(["--app", ""]);
      expect(getComputedStyle(copy).getPropertyValue("anchor-name")).toBe("--app");
      removeAnchorName(el, "--tip");
      expect(declared(el)).toEqual(["--app", ""]);
    } finally {
      done();
    }
  });
});
