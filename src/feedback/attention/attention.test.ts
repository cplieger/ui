import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { reported } from "../test-helpers/reported.js";
import { createAttention } from "./attention.js";

let life = new AbortController();
let badge: { set: Mock<(count?: number) => Promise<void>>; clear: Mock<() => Promise<void>> };
let links: HTMLLinkElement[] = [];
let visibility: DocumentVisibilityState = "visible";
/** The runner's own tab icon, held out so the document has only the fixture's. */
let harness: Element[] = [];

const SVG = "/assets/icon-any-ab12.svg";
const PNG = "/assets/icon-any-32-ab12.png";
const TOUCH = "/assets/icon-any-180-ab12.png";

/** Lets the task that writes the badge run. */
const tick = () => new Promise((r) => setTimeout(r, 20));

function link(rel: string, href: string, extra: Record<string, string> = {}): HTMLLinkElement {
  const el = document.createElement("link");
  el.rel = rel;
  el.setAttribute("href", href);
  for (const [k, v] of Object.entries(extra)) {
    el.setAttribute(k, v);
  }
  document.head.append(el);
  links.push(el);
  return el;
}

function webbundleIcons() {
  return {
    svg: link("icon", SVG, { type: "image/svg+xml" }),
    png: link("icon", PNG, { sizes: "32x32" }),
    touch: link("apple-touch-icon", TOUCH),
  };
}

function stubBadge(withClear = true): void {
  badge = { set: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()) };
  Object.defineProperty(navigator, "setAppBadge", { configurable: true, value: badge.set });
  Object.defineProperty(navigator, "clearAppBadge", {
    configurable: true,
    value: withClear ? badge.clear : undefined,
  });
}

function setVisibility(state: DocumentVisibilityState): void {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

const variant = (v: string, href: string) => href.replace("icon-any", `icon-${v}`);

beforeEach(() => {
  harness = [...document.querySelectorAll('link[rel~="icon"]')];
  for (const el of harness) {
    el.remove();
  }
  document.title = "Inbox";
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  stubBadge();
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const el of links) {
    el.remove();
  }
  links = [];
  document.head.append(...harness);
  Reflect.deleteProperty(navigator, "setAppBadge");
  Reflect.deleteProperty(navigator, "clearAppBadge");
  Reflect.deleteProperty(document, "visibilityState");
});

describe("the title", () => {
  it("puts the count first on the title it found", () => {
    const a = createAttention({ signal: life.signal });
    a.report({ count: 3, icon: null });
    expect(document.title).toBe("(3) Inbox");
    a.report({ count: 12, icon: null });
    expect(document.title).toBe("(12) Inbox");
    a.report({ count: 0, icon: null });
    expect(document.title).toBe("Inbox");
  });

  it("writes the title only when the count changes", () => {
    const marks: string[] = [];
    const a = createAttention({ title: (m) => marks.push(m), signal: life.signal });
    a.report({ count: 3, icon: null });
    a.report({ count: 3, icon: "alert" });
    a.report({ count: 0, icon: null });
    a.report({ count: 0, icon: null });
    expect(marks).toEqual(["(3) ", ""]);
  });

  it("hands the mark to a custom writer and leaves document.title alone", () => {
    const marks: string[] = [];
    const a = createAttention({ title: (m) => marks.push(m), signal: life.signal });
    a.report({ count: 2, icon: null });
    expect(marks).toEqual(["(2) "]);
    expect(document.title).toBe("Inbox");
  });
});

describe("the badge", () => {
  it("sets the count as a number, and clears it at 0", async () => {
    const a = createAttention({ signal: life.signal });
    a.report({ count: 3, icon: null });
    await tick();
    expect(badge.set.mock.calls).toEqual([[3]]);
    a.report({ count: 0, icon: null });
    await tick();
    expect(badge.clear).toHaveBeenCalledTimes(1);
    expect(badge.set).toHaveBeenCalledTimes(1);
  });

  it("clears with setAppBadge(0) where clearAppBadge is absent", async () => {
    stubBadge(false);
    const a = createAttention({ signal: life.signal });
    a.report({ count: 0, icon: null });
    await tick();
    expect(badge.set.mock.calls).toEqual([[0]]);
  });

  it("writes once for several reports in one task", async () => {
    const a = createAttention({ signal: life.signal });
    a.report({ count: 1, icon: null });
    a.report({ count: 2, icon: null });
    a.resync();
    await tick();
    expect(badge.set.mock.calls).toEqual([[2]]);
  });

  it("writes nothing again for a report of the same count", async () => {
    const a = createAttention({ signal: life.signal });
    a.report({ count: 4, icon: null });
    await tick();
    a.report({ count: 4, icon: "alert" });
    await tick();
    expect(badge.set).toHaveBeenCalledTimes(1);
  });

  it("writes it again on pageshow, focus, a return to visible and resync", async () => {
    const a = createAttention({ signal: life.signal });
    a.report({ count: 5, icon: null });
    await tick();
    window.dispatchEvent(new PageTransitionEvent("pageshow"));
    await tick();
    window.dispatchEvent(new FocusEvent("focus"));
    await tick();
    setVisibility("hidden");
    await tick();
    expect(badge.set).toHaveBeenCalledTimes(3);
    setVisibility("visible");
    await tick();
    a.resync();
    await tick();
    expect(badge.set.mock.calls).toEqual([[5], [5], [5], [5], [5]]);
  });

  it("writes nothing on resync before the first report", async () => {
    const a = createAttention({ signal: life.signal });
    a.resync();
    window.dispatchEvent(new FocusEvent("focus"));
    await tick();
    expect(badge.set).not.toHaveBeenCalled();
    expect(badge.clear).not.toHaveBeenCalled();
    a.report({ count: 1, icon: null });
    await tick();
    expect(badge.set.mock.calls).toEqual([[1]]);
  });

  it("swallows a rejected or a throwing setAppBadge", async () => {
    const errors = reported();
    badge.set.mockImplementationOnce(() => Promise.reject(new Error("no badge")));
    const a = createAttention({ signal: life.signal });
    a.report({ count: 1, icon: null });
    await tick();
    badge.set.mockImplementationOnce(() => {
      throw new Error("no badge");
    });
    a.report({ count: 2, icon: null });
    await tick();
    expect(badge.set.mock.calls).toEqual([[1], [2]]);
    expect(document.title).toBe("(2) Inbox");
    expect(errors).toEqual([]);
  });

  it("writes nothing where the Badging API is absent", async () => {
    Object.defineProperty(navigator, "setAppBadge", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: undefined });
    const a = createAttention({ signal: life.signal });
    a.report({ count: 3, icon: null });
    await tick();
    expect(document.title).toBe("(3) Inbox");
  });
});

describe("the tab icon", () => {
  it("maps every icon link with webbundle's names and skips apple-touch-icon", () => {
    const { svg, png, touch } = webbundleIcons();
    const seen: [string, string][] = [];
    const a = createAttention({
      icon: (v, href) => {
        seen.push([v, href]);
        return variant(v, href);
      },
      signal: life.signal,
    });
    a.report({ count: 1, icon: "alert" });
    expect(svg.getAttribute("href")).toBe("/assets/icon-alert-ab12.svg");
    expect(png.getAttribute("href")).toBe("/assets/icon-alert-32-ab12.png");
    expect(touch.getAttribute("href")).toBe(TOUCH);
    expect(seen).toContainEqual(["alert", SVG]);
    expect(seen).toContainEqual(["alert", PNG]);
    expect(seen.some(([, href]) => href === TOUCH)).toBe(false);
  });

  it("maps from each link's original href, so a second variant does not stack", () => {
    const { svg } = webbundleIcons();
    const a = createAttention({ icon: variant, signal: life.signal });
    a.report({ count: 1, icon: "alert" });
    a.report({ count: 1, icon: "done" });
    expect(svg.getAttribute("href")).toBe("/assets/icon-done-ab12.svg");
  });

  it("leaves a link alone where the mapping returns null", () => {
    const { svg, png } = webbundleIcons();
    const a = createAttention({
      icon: (v, href) => (href.endsWith(".svg") ? variant(v, href) : null),
      signal: life.signal,
    });
    a.report({ count: 1, icon: "alert" });
    expect(svg.getAttribute("href")).toBe("/assets/icon-alert-ab12.svg");
    expect(png.getAttribute("href")).toBe(PNG);
  });

  it("writes no link without an icon option", () => {
    const { svg, png } = webbundleIcons();
    const a = createAttention({ signal: life.signal });
    a.report({ count: 1, icon: "alert" });
    expect(document.title).toBe("(1) Inbox");
    expect(svg.getAttribute("href")).toBe(SVG);
    expect(png.getAttribute("href")).toBe(PNG);
  });

  it("restores the original icons for icon: null", () => {
    const { svg, png } = webbundleIcons();
    const a = createAttention({ icon: variant, signal: life.signal });
    a.report({ count: 1, icon: "alert" });
    expect(png.getAttribute("href")).toBe("/assets/icon-alert-32-ab12.png");
    a.report({ count: 1, icon: null });
    expect(svg.getAttribute("href")).toBe(SVG);
    expect(png.getAttribute("href")).toBe(PNG);
  });

  it("calls the mapping only when the variant changes", () => {
    webbundleIcons();
    const map = vi.fn(variant);
    const a = createAttention({ icon: map, signal: life.signal });
    a.report({ count: 1, icon: "alert" });
    a.report({ count: 2, icon: "alert" });
    expect(map).toHaveBeenCalledTimes(2);
  });
});

describe("the page's lifecycle", () => {
  it("restores the title and icons on pagehide, leaves the badge, and paints them on pageshow", async () => {
    const { svg } = webbundleIcons();
    const a = createAttention({ icon: variant, signal: life.signal });
    a.report({ count: 2, icon: "alert" });
    await tick();
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(document.title).toBe("Inbox");
    expect(svg.getAttribute("href")).toBe(SVG);
    await tick();
    expect(badge.clear).not.toHaveBeenCalled();
    expect(badge.set.mock.calls).toEqual([[2]]);
    window.dispatchEvent(new PageTransitionEvent("pageshow"));
    expect(document.title).toBe("(2) Inbox");
    expect(svg.getAttribute("href")).toBe("/assets/icon-alert-ab12.svg");
  });

  it("restores the title and icons and clears the badge when the signal aborts", async () => {
    const { svg } = webbundleIcons();
    const a = createAttention({ icon: variant, signal: life.signal });
    a.report({ count: 2, icon: "alert" });
    await tick();
    life.abort();
    expect(document.title).toBe("Inbox");
    expect(svg.getAttribute("href")).toBe(SVG);
    expect(badge.clear).toHaveBeenCalledTimes(1);
    a.report({ count: 7, icon: "alert" });
    a.resync();
    window.dispatchEvent(new FocusEvent("focus"));
    await tick();
    expect(document.title).toBe("Inbox");
    expect(badge.set).toHaveBeenCalledTimes(1);
  });

  it("drops a badge write still waiting when the signal aborts", async () => {
    const a = createAttention({ signal: life.signal });
    a.report({ count: 2, icon: null });
    life.abort();
    await tick();
    expect(badge.set).not.toHaveBeenCalled();
    expect(badge.clear).toHaveBeenCalledTimes(1);
  });

  it("writes nothing under a signal already aborted", async () => {
    const { svg } = webbundleIcons();
    const marks: string[] = [];
    const done = AbortSignal.abort();
    const a = createAttention({ title: (m) => marks.push(m), icon: variant, signal: done });
    a.report({ count: 2, icon: "alert" });
    a.resync();
    window.dispatchEvent(new FocusEvent("focus"));
    await tick();
    expect(marks).toEqual([]);
    expect(svg.getAttribute("href")).toBe(SVG);
    expect(badge.set).not.toHaveBeenCalled();
    expect(badge.clear).not.toHaveBeenCalled();
  });
});

describe("a host function that throws", () => {
  it("reports a throwing title writer and still writes the badge", async () => {
    const errors = reported();
    const boom = new Error("no title");
    const a = createAttention({
      title: () => {
        throw boom;
      },
      signal: life.signal,
    });
    a.report({ count: 3, icon: null });
    await tick();
    expect(errors).toEqual([boom]);
    expect(badge.set.mock.calls).toEqual([[3]]);
  });

  it("reports a throwing icon mapping and leaves that link alone", () => {
    const errors = reported();
    const { svg } = webbundleIcons();
    const a = createAttention({
      icon: () => {
        throw new Error("no icon");
      },
      signal: life.signal,
    });
    a.report({ count: 1, icon: "alert" });
    expect(svg.getAttribute("href")).toBe(SVG);
    expect(errors).toHaveLength(2);
    expect(document.title).toBe("(1) Inbox");
  });
});
