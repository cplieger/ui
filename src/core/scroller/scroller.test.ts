import { afterEach, describe, expect, it } from "vitest";

import { frame } from "../test-helpers/frame.js";
import { coveredEnd, scrollersOf, viewOf } from "./scroller.js";

afterEach(() => {
  const root = document.documentElement;
  root.style.scrollPaddingTop = "";
  root.style.zoom = "";
  root.style.transform = "";
  root.style.transformOrigin = "";
  document.body.replaceChildren();
});

function box(height: number, into: Element = document.body): HTMLElement {
  const el = into.ownerDocument.createElement("div");
  el.style.overflowY = "auto";
  el.style.blockSize = `${String(height)}px`;
  const inner = into.ownerDocument.createElement("div");
  inner.style.blockSize = `${String(height * 4)}px`;
  el.append(inner);
  into.append(el);
  return el;
}

describe("scroller", () => {
  it("reads a percentage scroll-padding at its used length", () => {
    const el = box(200);
    el.style.scrollPadding = "10% 0 25%";
    const top = el.getBoundingClientRect().top + el.clientTop;
    expect(viewOf(el).top).toBeCloseTo(top + 20, 0);
    expect(coveredEnd(el)).toBeCloseTo(50, 0);
  });

  it("reads a percentage inside calc() against the scrollport", () => {
    const el = box(200);
    el.style.scrollPaddingTop = "calc(10% + 8px)";
    const top = el.getBoundingClientRect().top + el.clientTop;
    expect(viewOf(el).top).toBeCloseTo(top + 28, 0);
  });

  it("converts the root's scroll-padding by its zoom", () => {
    const root = document.documentElement;
    root.style.scrollPaddingTop = "48px";
    root.style.zoom = "1.5";
    expect(viewOf(document.scrollingElement as HTMLElement).top).toBeCloseTo(72, 0);
  });

  it("leaves the root's scroll-padding as written under a transform", () => {
    const root = document.documentElement;
    root.style.scrollPaddingTop = "48px";
    root.style.transform = "scale(1.25)";
    root.style.transformOrigin = "0 0";
    expect(viewOf(document.scrollingElement as HTMLElement).top).toBeCloseTo(48, 0);
  });

  it("lists every box that scrolls an element, innermost first, then the page", () => {
    const outer = box(300);
    const inner = box(100, outer);
    const row = document.createElement("p");
    inner.append(row);
    expect(scrollersOf(row)).toEqual([inner, outer, document.scrollingElement]);
  });

  it("stops past a fixed box", () => {
    const fixed = box(100);
    fixed.style.position = "fixed";
    const row = document.createElement("p");
    fixed.append(row);
    expect(scrollersOf(row)).toEqual([fixed]);
  });

  it("lists no scroller for a fixed element, not even itself", () => {
    const fixed = box(100);
    fixed.style.position = "fixed";
    expect(scrollersOf(fixed)).toEqual([]);
  });
});

describe("scroller in a second document", () => {
  it("lists the boxes that scroll an element, then its own page, seen to its frame's foot", () => {
    const { doc } = frame();
    const outer = box(300, doc.body);
    const inner = box(100, outer);
    const row = doc.createElement("p");
    inner.append(row);
    const page = doc.scrollingElement as HTMLElement;
    expect(scrollersOf(row)).toEqual([inner, outer, page]);
    expect(viewOf(page).bottom).toBe(240);
  });
});
