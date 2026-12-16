import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { attributeWrites, sameValueWrites } from "../../core/test-helpers/writes.js";
import { layoutPasses, mostPasses, readInOneFrame } from "../../core/test-helpers/layout-passes.js";
import { enhanceTabs } from "./tabs.js";
import { frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const WORDS = ["Episodes", "Subtitles", "History"];

function strip(selected: number | null = 0): {
  list: HTMLElement;
  tabs: HTMLButtonElement[];
  panels: HTMLElement[];
  after: HTMLButtonElement;
} {
  const list = document.createElement("div");
  list.className = "cp-tabs";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Item");
  const panels: HTMLElement[] = [];
  const tabs = WORDS.map((word, i) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.id = `tab-${String(i)}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `panel-${String(i)}`);
    tab.setAttribute("aria-selected", String(i === selected));
    tab.textContent = word;
    list.append(tab);
    const panel = document.createElement("div");
    panel.id = `panel-${String(i)}`;
    panel.setAttribute("role", "tabpanel");
    panel.textContent = word;
    panels.push(panel);
    return tab;
  });
  const after = document.createElement("button");
  after.type = "button";
  after.textContent = "After";
  document.body.append(list, ...panels, after);
  return { list, tabs, panels, after };
}

function narrow(list: HTMLElement, tabs: HTMLElement[]): void {
  list.style.cssText = "display: flex; inline-size: 6rem; overflow-x: auto";
  for (const t of tabs) {
    t.style.cssText = "flex: none; inline-size: 5rem";
  }
}

function inView(list: HTMLElement, tab: HTMLElement | undefined): boolean {
  const port = list.getBoundingClientRect();
  const box = (tab as HTMLElement).getBoundingClientRect();
  return box.left >= port.left - 0.5 && box.right <= port.right + 0.5;
}

/** Resolves on the strip's first scroll that leaves `tab` in view: the
 *  reveal runs from a resize observer, whose frame a loaded machine delays
 *  past any fixed wait. */
function scrolledTo(list: HTMLElement, tab: HTMLElement | undefined): Promise<void> {
  return new Promise((done) => {
    const check = (): void => {
      if (inView(list, tab)) {
        list.removeEventListener("scroll", check);
        done();
      }
    };
    list.addEventListener("scroll", check);
  });
}

function nav(current: number | null = 0): { list: HTMLElement; links: HTMLAnchorElement[] } {
  const list = document.createElement("nav");
  list.className = "cp-tabs";
  list.setAttribute("aria-label", "Item");
  const links = WORDS.map((word, i) => {
    const a = document.createElement("a");
    a.href = `#${word.toLowerCase()}`;
    a.textContent = word;
    if (i === current) {
      a.setAttribute("aria-current", "page");
    }
    list.append(a);
    return a;
  });
  document.body.append(list);
  return { list, links };
}

/** A focusable element three screens below the strip. */
function below(): HTMLElement {
  const spacer = document.createElement("div");
  spacer.style.blockSize = "300vh";
  const far = document.createElement("div");
  far.tabIndex = -1;
  far.textContent = "Far";
  document.body.append(spacer, far);
  return far;
}

/** Arms a wait on the page's scroll before a focus. The function it returns
 *  resolves once `ok()` holds: at once when it already does, or on the
 *  scroll after which it does. WebKit scrolls to a focused element on a
 *  zero-delay timer (LocalFrameView::scheduleScrollToFocusedElement); the
 *  other engines scroll inside focus(). */
function pageScrolledUntil(ok: () => boolean): () => Promise<void> {
  let wake = (): void => undefined;
  const scrolled = (): void => {
    wake();
  };
  document.addEventListener("scroll", scrolled);
  return async () => {
    while (!ok()) {
      await new Promise<void>((done) => {
        wake = done;
      });
    }
    document.removeEventListener("scroll", scrolled);
  };
}

function onScreen(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  return box.top >= 0 && box.bottom <= document.documentElement.clientHeight;
}

/** Sets the motion preference the library reads, with a real
 *  MediaQueryList whose `matches` is `reduce`. */
function motion(reduce: boolean): void {
  const real = matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) =>
    query === "(prefers-reduced-motion: reduce)" ? real(reduce ? "all" : "not all") : real(query),
  );
}

/** Resolves once `el`'s first resize observation is delivered. Observers run
 *  in the order they were made (https://drafts.csswg.org/resize-observer/#broadcast-active-resize-observations),
 *  so one made after enhanceTabs runs after its reveal. */
function observed(el: HTMLElement): Promise<void> {
  return new Promise((done) => {
    const ro = new ResizeObserver(() => {
      ro.disconnect();
      done();
    });
    ro.observe(el);
  });
}

/** Records the strip's effective scroll-behavior at each write that moves it,
 *  by the scrollLeft setter or a scroll method, as the browser reads it then
 *  (https://drafts.csswg.org/cssom-view/#scrolling). */
function scrollWrites(list: HTMLElement): string[] {
  const seen: string[] = [];
  const effective = (behavior: unknown): string =>
    behavior === "smooth" || behavior === "instant"
      ? behavior
      : getComputedStyle(list).scrollBehavior;
  const left = Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft");
  const get = left?.get as () => number;
  const set = left?.set as (v: number) => void;
  Object.defineProperty(list, "scrollLeft", {
    configurable: true,
    get: () => get.call(list),
    set: (v: number) => {
      if (v !== get.call(list)) {
        seen.push(effective(undefined));
      }
      set.call(list, v);
    },
  });
  for (const name of ["scroll", "scrollTo", "scrollBy"] as const) {
    const real = Element.prototype[name];
    Object.defineProperty(list, name, {
      configurable: true,
      value: (...args: unknown[]) => {
        const options: unknown = args[0];
        seen.push(
          effective(
            typeof options === "object" && options !== null
              ? Reflect.get(options, "behavior")
              : undefined,
          ),
        );
        Reflect.apply(real, list, args);
      },
    });
  }
  return seen;
}

/** Adds `css` to the document, removed with the body after each test. */
function sheet(css: string): void {
  const style = document.createElement("style");
  style.textContent = css;
  document.body.append(style);
}

const currents = (links: HTMLElement[]) => links.map((a) => a.getAttribute("aria-current"));

const chosen = (tabs: HTMLElement[]) => tabs.map((t) => t.getAttribute("aria-selected"));
const shown = (panels: HTMLElement[]) => panels.map((p) => !p.hidden);

describe("enhanceTabs", () => {
  it("starts on the selected tab, the one Tab stop, and hides the other panels", () => {
    const { list, tabs, panels } = strip(1);
    enhanceTabs(list, { signal: life.signal });
    expect(chosen(tabs)).toEqual(["false", "true", "false"]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    expect(shown(panels)).toEqual([false, true, false]);
  });

  it("starts on the first tab when none is selected", () => {
    const { list, tabs, panels } = strip(null);
    const tabsApi = enhanceTabs(list, { signal: life.signal });
    expect(tabsApi.selected).toBe(tabs[0]);
    expect(shown(panels)).toEqual([true, false, false]);
  });

  it("selects the tab an arrow, Home or End moves to, and tells onSelect once per change", async () => {
    const { list, tabs, panels } = strip();
    const onSelect = vi.fn();
    enhanceTabs(list, { onSelect, signal: life.signal });
    tabs[0]?.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tabs[1]);
    expect(chosen(tabs)).toEqual(["false", "true", "false"]);
    expect(shown(panels)).toEqual([false, true, false]);
    expect(onSelect).toHaveBeenLastCalledWith(tabs[1], panels[1]);
    await userEvent.keyboard("{End}");
    expect(chosen(tabs)).toEqual(["false", "false", "true"]);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tabs[0]);
    await userEvent.keyboard("{Home}");
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it("keeps Home on the first tab and End on the last from scrolling the page", () => {
    const { list, tabs } = strip();
    enhanceTabs(list, { signal: life.signal });
    const press = (on: HTMLElement | undefined, key: string) =>
      (on as HTMLElement).dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    tabs[0]?.focus();
    expect(press(tabs[0], "Home"), "Home").toBe(false);
    tabs[2]?.focus();
    expect(press(tabs[2], "End"), "End").toBe(false);
  });

  it("selects on a press, and a press on the selected tab changes nothing", async () => {
    const { list, tabs, panels } = strip();
    const onSelect = vi.fn();
    enhanceTabs(list, { onSelect, signal: life.signal });
    await userEvent.click(tabs[2] as HTMLElement);
    expect(shown(panels)).toEqual([false, false, true]);
    await userEvent.click(tabs[2] as HTMLElement);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("moves the selection with an arrow by rewriting only the tabs and panels it moves between", async () => {
    const { list, tabs, panels } = strip();
    enhanceTabs(list, { signal: life.signal });
    tabs[0]?.focus();
    expect(await sameValueWrites(document.body, () => userEvent.keyboard("{ArrowRight}"))).toEqual(
      [],
    );
    expect(shown(panels)).toEqual([false, true, false]);
  });

  it("hides a panel authored hidden=until-found as the hidden property does, with an empty value", async () => {
    const { list, tabs, panels } = strip();
    panels[2]?.setAttribute("hidden", "until-found");
    enhanceTabs(list, { signal: life.signal });
    await userEvent.click(tabs[1] as HTMLElement);
    expect(panels[2]?.getAttribute("hidden")).toBe("");
  });

  it("writes no tab state when select() names the selected tab or focus leaves the strip", async () => {
    const { list, tabs } = strip();
    const api = enhanceTabs(list, { signal: life.signal });
    tabs[0]?.focus();
    const writes = await attributeWrites(document.body, async () => {
      api.select(tabs[0] as HTMLElement);
      await userEvent.tab();
    });
    expect(writes).toEqual([]);
  });

  it("under manual activation moves focus with the arrows and selects on Enter or Space", async () => {
    const { list, tabs, panels } = strip();
    const onSelect = vi.fn();
    enhanceTabs(list, { activation: "manual", onSelect, signal: life.signal });
    tabs[0]?.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tabs[1]);
    expect(chosen(tabs)).toEqual(["true", "false", "false"]);
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(shown(panels)).toEqual([false, true, false]);
    expect(onSelect).toHaveBeenLastCalledWith(tabs[1], panels[1]);
    await userEvent.keyboard("{ArrowRight}{ }");
    expect(chosen(tabs)).toEqual(["false", "false", "true"]);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("brings focus back to the selected tab, not the one last arrowed to", async () => {
    const { list, tabs, after } = strip();
    enhanceTabs(list, { activation: "manual", signal: life.signal });
    tabs[0]?.focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.tab();
    expect(document.activeElement).toBe(after);
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(tabs[0]);
  });

  it("selects through select() without onSelect, and ignores a tab from another list", () => {
    const { list, tabs, panels } = strip();
    const onSelect = vi.fn();
    const api = enhanceTabs(list, { onSelect, signal: life.signal });
    api.select(tabs[2] as HTMLElement);
    expect(api.selected).toBe(tabs[2]);
    expect(shown(panels)).toEqual([false, false, true]);
    const stranger = document.createElement("button");
    stranger.setAttribute("role", "tab");
    document.body.append(stranger);
    api.select(stranger);
    expect(api.selected).toBe(tabs[2]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("scrolls a strip too narrow for its tabs to a tab pressed half out of view", async () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    enhanceTabs(list, { signal: life.signal });
    const scrolled = scrolledTo(list, tabs[1]);
    await userEvent.click(tabs[1] as HTMLElement, { position: { x: 4, y: 4 } });
    await scrolled;
    expect(inView(list, tabs[1])).toBe(true);
  });

  it("scrolls a strip too narrow for its tabs to the tab a key selects", async () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    enhanceTabs(list, { signal: life.signal });
    tabs[0]?.focus();
    const scrolled = scrolledTo(list, tabs[2]);
    await userEvent.keyboard("{End}");
    await scrolled;
    expect(inView(list, tabs[2])).toBe(true);
  });

  it("scrolls a strip too narrow for its tabs to the one select() picks, never the page", () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    const spacer = document.createElement("div");
    spacer.style.blockSize = "300vh";
    document.body.prepend(spacer);
    const page = document.scrollingElement as Element;
    page.scrollTop = 0;
    const api = enhanceTabs(list, { signal: life.signal });
    api.select(tabs[2] as HTMLElement);
    expect(inView(list, tabs[2])).toBe(true);
    expect(page.scrollTop).toBe(0);
  });

  it("glides a strip on screen to a pressed tab, so it has not moved yet when the press returns", async () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    const before = list.getAttribute("style");
    motion(false);
    enhanceTabs(list, { signal: life.signal });
    await observed(list);
    const writes = scrollWrites(list);
    const ended = new Promise((done) => {
      list.addEventListener("scrollend", done, { once: true });
    });
    (tabs[2] as HTMLElement).click();
    expect(list.scrollLeft).toBe(0);
    await ended;
    expect({
      writes,
      moved: list.scrollLeft > 0,
      inView: inView(list, tabs[2]),
      style: list.getAttribute("style"),
    }).toEqual({ writes: ["smooth"], moved: true, inView: true, style: before });
  });

  it("jumps a strip on screen to the one select() picks", () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    const api = enhanceTabs(list, { signal: life.signal });
    api.select(tabs[2] as HTMLElement);
    expect(inView(list, tabs[2])).toBe(true);
  });

  it("leaves no style attribute on a strip that had none after a press and a select()", async () => {
    const { list, tabs } = strip();
    sheet(
      ".cp-tabs { display: flex; inline-size: 6rem; overflow-x: auto; } .cp-tabs > * { flex: none; inline-size: 5rem; }",
    );
    motion(false);
    const api = enhanceTabs(list, { signal: life.signal });
    await observed(list);
    (tabs[1] as HTMLElement).click();
    api.select(tabs[2] as HTMLElement);
    expect({
      moved: list.scrollLeft > 0,
      inView: inView(list, tabs[2]),
      style: list.getAttribute("style"),
    }).toEqual({
      moved: true,
      inView: true,
      style: null,
    });
  });

  it("keeps a strip's own important scroll-behavior after a press under reduced motion", async () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    list.style.setProperty("scroll-behavior", "smooth", "important");
    motion(true);
    enhanceTabs(list, { signal: life.signal });
    await observed(list);
    (tabs[2] as HTMLElement).click();
    expect({
      jumped: inView(list, tabs[2]),
      value: list.style.getPropertyValue("scroll-behavior"),
      priority: list.style.getPropertyPriority("scroll-behavior"),
    }).toEqual({ jumped: true, value: "smooth", priority: "important" });
  });

  it("jumps under reduced motion past a stylesheet's important smooth scroll-behavior", async () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    sheet(".cp-tabs { scroll-behavior: smooth !important; }");
    const before = list.getAttribute("style");
    motion(true);
    enhanceTabs(list, { signal: life.signal });
    await observed(list);
    (tabs[2] as HTMLElement).click();
    expect({ jumped: inView(list, tabs[2]), style: list.getAttribute("style") }).toEqual({
      jumped: true,
      style: before,
    });
  });

  it("lets a strip's own smooth scroll finish when select() picks a tab already in view", async () => {
    const { list, tabs } = strip();
    narrow(list, tabs);
    const api = enhanceTabs(list, { signal: life.signal });
    await observed(list);
    const writes: MutationRecord[] = [];
    const watch = new MutationObserver((records) => writes.push(...records));
    watch.observe(list, { attributeFilter: ["style"] });
    const end = list.scrollWidth - list.clientWidth;
    const ended = new Promise((done) => {
      list.addEventListener("scrollend", done, { once: true });
    });
    list.scrollTo({ left: end, behavior: "smooth" });
    api.select(tabs[0] as HTMLElement);
    writes.push(...watch.takeRecords());
    watch.disconnect();
    await ended;
    expect({ writes: writes.length, left: list.scrollLeft }).toEqual({ writes: 0, left: end });
  });

  it("starts with the selected tab in view in a strip too narrow for its tabs", async () => {
    const { list, tabs } = strip(2);
    narrow(list, tabs);
    const scrolled = scrolledTo(list, tabs[2]);
    enhanceTabs(list, { signal: life.signal });
    await scrolled;
    expect(inView(list, tabs[2])).toBe(true);
  });

  it("brings the selected tab into view once a strip in a hidden panel is shown", async () => {
    const { list, tabs } = strip(2);
    const wrap = document.createElement("div");
    wrap.hidden = true;
    document.body.append(wrap);
    wrap.append(list);
    narrow(list, tabs);
    enhanceTabs(list, { signal: life.signal });
    const scrolled = scrolledTo(list, tabs[2]);
    wrap.hidden = false;
    await scrolled;
    expect(inView(list, tabs[2])).toBe(true);
  });

  it("brings the selected tab into view once a strip in a closed dialog is opened", async () => {
    const { list, tabs } = strip(0);
    const dialog = document.createElement("dialog");
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    document.body.append(dialog);
    dialog.append(close, list);
    narrow(list, tabs);
    const api = enhanceTabs(list, { signal: life.signal });
    api.select(tabs[2] as HTMLElement);
    const scrolled = scrolledTo(list, tabs[2]);
    dialog.showModal();
    await scrolled;
    expect(inView(list, tabs[2])).toBe(true);
  });

  it.each(["ltr", "rtl"])(
    "keeps the selected tab in view when the strip narrows (%s)",
    async (dir) => {
      const { list, tabs } = strip(2);
      list.dir = dir;
      narrow(list, tabs);
      list.style.inlineSize = "20rem";
      enhanceTabs(list, { signal: life.signal });
      await new Promise(requestAnimationFrame);
      const scrolled = scrolledTo(list, tabs[2]);
      list.style.inlineSize = "6rem";
      await scrolled;
      expect(inView(list, tabs[2])).toBe(true);
    },
  );

  it("keeps the selected tab in view when its tabs grow in a strip that keeps its size", async () => {
    const { list, tabs } = strip(2);
    list.style.cssText =
      "display: flex; inline-size: 12rem; overflow-x: auto; scrollbar-width: none";
    for (const t of tabs) {
      t.style.cssText = "flex: none; inline-size: 3rem";
    }
    enhanceTabs(list, { signal: life.signal });
    // Observers deliver in the order they were made, so once this one has
    // run, so has the strip's first reveal.
    await new Promise<void>((done) => {
      const seen = new ResizeObserver(() => {
        seen.disconnect();
        done();
      });
      seen.observe(list);
    });
    const scrolled = scrolledTo(list, tabs[2]);
    for (const t of tabs) {
      t.style.inlineSize = "5rem";
    }
    await scrolled;
    expect(inView(list, tabs[2])).toBe(true);
  });

  it.each([
    { dir: "ltr", start: "left", end: "right" },
    { dir: "rtl", start: "right", end: "left" },
  ] as const)(
    "stops a tab it scrolls to at the strip's padding, the inset its other edges have ($dir)",
    ({ dir, start, end }) => {
      const { list, tabs } = strip();
      list.dir = dir;
      narrow(list, tabs);
      list.style.padding = "4px";
      const api = enhanceTabs(list, { signal: life.signal });
      const inset = (tab: HTMLElement | undefined) => {
        const port = list.getBoundingClientRect();
        const box = (tab as HTMLElement).getBoundingClientRect();
        return {
          left: box.left - port.left,
          right: port.right - box.right,
          top: box.top - port.top,
        };
      };
      const [first, , last] = tabs;
      api.select(last as HTMLElement);
      expect(inset(last)[end]).toBeCloseTo(4, 0);
      expect(inset(last).top).toBeCloseTo(4, 0);
      api.select(first as HTMLElement);
      expect(inset(first)[start]).toBeCloseTo(4, 0);
    },
  );

  it("leaves the page's scroll to a focused element when the selected tab is at its stop", async () => {
    const { list, tabs } = strip(2);
    narrow(list, tabs);
    list.style.padding = "4px";
    const api = enhanceTabs(list, { signal: life.signal });
    api.select(tabs[2] as HTMLElement);
    const stop = list.scrollLeft;
    // A third of a pixel past the stop, as a layout's rounding can leave it.
    list.style.paddingRight = "4.3px";
    const far = below();
    const shown = pageScrolledUntil(() => onScreen(far));
    far.focus();
    api.select(tabs[2] as HTMLElement);
    expect(document.activeElement).toBe(far);
    await shown();
    expect({
      strip: list.scrollLeft,
      inView: onScreen(far),
      focused: document.activeElement === far,
    }).toEqual({ strip: stop, inView: true, focused: true });
  });

  it("leaves the page's scroll to a focused element when the strip moves to the selected tab", async () => {
    const { list, tabs } = strip(0);
    narrow(list, tabs);
    const api = enhanceTabs(list, { signal: life.signal });
    const far = below();
    const shown = pageScrolledUntil(() => onScreen(far));
    far.focus();
    api.select(tabs[2] as HTMLElement);
    expect(document.activeElement).toBe(far);
    await shown();
    expect({
      strip: inView(list, tabs[2]),
      inView: onScreen(far),
      focused: document.activeElement === far,
    }).toEqual({ strip: true, inView: true, focused: true });
  });

  it.each([
    { dir: "ltr", scroll: 32, start: (r: DOMRect) => r.left },
    { dir: "rtl", scroll: -32, start: (r: DOMRect) => r.right },
  ])("shows a tab wider than the strip from its reading start ($dir)", ({ dir, scroll, start }) => {
    const { list, tabs } = strip();
    list.dir = dir;
    list.style.cssText = "display: flex; inline-size: 6rem; overflow-x: auto";
    const widths = ["4rem", "10rem", "4rem"];
    tabs.forEach((t, i) => {
      t.style.cssText = `flex: none; inline-size: ${widths[i] ?? ""}`;
    });
    const api = enhanceTabs(list, { signal: life.signal });
    list.scrollLeft = scroll;
    api.select(tabs[1] as HTMLElement);
    const port = list.getBoundingClientRect();
    expect(start((tabs[1] as HTMLElement).getBoundingClientRect())).toBeCloseTo(start(port), 0);
  });

  it("slides a pill under the selected tab, and its signal removes the pill and the keys", async () => {
    const { list, tabs } = strip();
    enhanceTabs(list, { signal: life.signal });
    expect(list.querySelectorAll(":scope > .cp-pill")).toHaveLength(1);
    life.abort();
    expect(list.querySelector(".cp-pill")).toBeNull();
    tabs[0]?.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(chosen(tabs)).toEqual(["true", "false", "false"]);
  });
  describe("on a nav of links", () => {
    it("keeps the current link, leaves every link a Tab stop and its press followed", async () => {
      const { list, links } = nav(1);
      const onSelect = vi.fn();
      const api = enhanceTabs(list, { onSelect, signal: life.signal });
      expect(api.selected).toBe(links[1]);
      expect(links.map((a) => a.tabIndex)).toEqual([0, 0, 0]);
      expect(links.map((a) => a.getAttribute("role"))).toEqual([null, null, null]);
      links[0]?.focus();
      await userEvent.keyboard("{ArrowRight}");
      expect(document.activeElement).toBe(links[0]);
      await userEvent.click(links[2] as HTMLElement);
      expect(location.hash).toBe("#history");
      expect(currents(links)).toEqual([null, "page", null]);
      expect(onSelect).not.toHaveBeenCalled();
      history.replaceState(null, "", location.pathname + location.search);
    });

    it("writes no aria-current when select() names the current link", async () => {
      const { list, links } = nav(1);
      const api = enhanceTabs(list, { signal: life.signal });
      const writes = await attributeWrites(list, () => {
        api.select(links[1] as HTMLElement);
      });
      expect(writes).toEqual([]);
    });

    it("marks none current when the page is none of its links", () => {
      const { list, links } = nav(null);
      const api = enhanceTabs(list, { signal: life.signal });
      expect(api.selected).toBeNull();
      expect(currents(links)).toEqual([null, null, null]);
    });

    it("makes the link select() names the one aria-current, and ignores a link from elsewhere", () => {
      const { list, links } = nav(0);
      const api = enhanceTabs(list, { signal: life.signal });
      api.select(links[2] as HTMLElement);
      expect(currents(links)).toEqual([null, null, "page"]);
      const stranger = document.createElement("a");
      stranger.href = "#elsewhere";
      document.body.append(stranger);
      api.select(stranger);
      expect(api.selected).toBe(links[2]);
      expect(stranger.hasAttribute("aria-current")).toBe(false);
    });

    it("scrolls a narrow strip to the link select() names, never the page", () => {
      const { list, links } = nav(0);
      narrow(list, links);
      const spacer = document.createElement("div");
      spacer.style.blockSize = "300vh";
      document.body.prepend(spacer);
      const page = document.scrollingElement as Element;
      page.scrollTop = 0;
      enhanceTabs(list, { signal: life.signal }).select(links[2] as HTMLElement);
      expect(inView(list, links[2])).toBe(true);
      expect(page.scrollTop).toBe(0);
    });

    it("starts with the current link in view, and follows a router that moves aria-current", async () => {
      const { list, links } = nav(2);
      narrow(list, links);
      const started = scrolledTo(list, links[2]);
      enhanceTabs(list, { signal: life.signal });
      await started;
      expect(inView(list, links[2])).toBe(true);
      const followed = scrolledTo(list, links[0]);
      links[2]?.removeAttribute("aria-current");
      links[0]?.setAttribute("aria-current", "page");
      await followed;
      expect(inView(list, links[0])).toBe(true);
    });

    it("leaves the page's scroll to a focused element when a router moves aria-current", async () => {
      const { list, links } = nav(2);
      narrow(list, links);
      const started = scrolledTo(list, links[2]);
      enhanceTabs(list, { signal: life.signal });
      await started;
      const far = below();
      const shown = pageScrolledUntil(() => onScreen(far));
      far.focus();
      const followed = scrolledTo(list, links[0]);
      links[2]?.removeAttribute("aria-current");
      links[0]?.setAttribute("aria-current", "page");
      await followed;
      expect(document.activeElement).toBe(far);
      await shown();
      expect({ inView: onScreen(far), focused: document.activeElement === far }).toEqual({
        inView: true,
        focused: true,
      });
    });

    it("slides the pill under the current link, and its signal removes the pill", async () => {
      const { list, links } = nav(0);
      enhanceTabs(list, { signal: life.signal });
      const pill = list.querySelector(":scope > .cp-pill") as HTMLElement;
      expect(pill.hidden).toBe(false);
      links[0]?.removeAttribute("aria-current");
      await Promise.resolve();
      expect(pill.hidden).toBe(true);
      life.abort();
      expect(list.querySelector(".cp-pill")).toBeNull();
    });
  });

  it("shows the selected tab's panel in a strip enhanced before it joins the document", () => {
    const host = document.createElement("div");
    const { list, tabs, panels } = strip();
    host.append(list, ...panels);
    enhanceTabs(list, { signal: life.signal });
    expect(shown(panels)).toEqual([true, false, false]);
    document.body.append(host);
    (tabs[2] as HTMLButtonElement).click();
    expect(shown(panels)).toEqual([false, false, true]);
  });
});

describe("enhanceTabs in a second document", () => {
  it("selects on a press", () => {
    const { doc } = frame();
    const made = strip();
    const list = doc.importNode(made.list, true);
    const panels = made.panels.map((p) => doc.importNode(p, true));
    doc.body.append(list, ...panels);
    for (const n of [made.list, ...made.panels, made.after]) {
      n.remove();
    }
    const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
    enhanceTabs(list, { signal: life.signal });
    tabs[2]?.click();
    expect(chosen(tabs)).toEqual(["false", "false", "true"]);
    expect(shown(panels)).toEqual([false, false, true]);
  });
});

// Each strip's own geometry read, scroll-behavior writes and scroll, as
// `<frame> <what> <strip>`, through the methods the layout recorder
// instruments, so it records them too. `onSet` runs inside each temporary
// behaviour's write; `quiet` runs a test's own check unrecorded.
function stages(
  lists: readonly HTMLElement[],
  onSet: (i: number) => void = () => undefined,
): { trace: string[]; stop: () => void; quiet: <T>(check: () => T) => T } {
  const trace: string[] = [];
  let at = 0;
  let checking = false;
  let id = requestAnimationFrame(function tick() {
    at += 1;
    id = requestAnimationFrame(tick);
  });
  const note = (what: string, i: number): void => {
    if (checking) {
      return;
    }
    trace.push(`${String(at)} ${what} ${String(i)}`);
  };
  for (const [i, list] of lists.entries()) {
    for (const name of ["setProperty", "removeProperty"] as const) {
      Object.defineProperty(list.style, name, {
        configurable: true,
        value(this: CSSStyleDeclaration, ...args: [string, string?, string?]) {
          const set = name === "setProperty" && args[2] === "important";
          if (args[0] === "scroll-behavior") {
            note(set ? "set" : "restore", i);
          }
          const done = (CSSStyleDeclaration.prototype[name] as (...a: unknown[]) => unknown).apply(
            this,
            args,
          );
          if (set && args[0] === "scroll-behavior") {
            onSet(i);
          }
          return done;
        },
      });
    }
    Object.defineProperty(list, "getBoundingClientRect", {
      configurable: true,
      value(this: Element) {
        note("read", i);
        return Element.prototype.getBoundingClientRect.call(this);
      },
    });
    Object.defineProperty(list, "scrollLeft", {
      configurable: true,
      get(this: Element) {
        return Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft")!.get!.call(this);
      },
      set(this: Element, value: number) {
        note(this.ownerDocument === document ? "scroll" : "scroll-elsewhere", i);
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft")!.set!.call(this, value);
      },
    });
  }
  return {
    trace,
    stop() {
      cancelAnimationFrame(id);
    },
    quiet(check) {
      checking = true;
      try {
        return check();
      } finally {
        checking = false;
      }
    },
  };
}

/** The kinds `trace` holds of `kinds`, in order. */
const only = (trace: readonly string[], kinds: readonly string[]): string[] =>
  trace.map((t) => t.split(" ")[1]!).filter((k) => kinds.includes(k));

describe("enhanceTabs on a page of strips", () => {
  it("reads every resized strip's tab in one group, then sets every strip's scroll in one more", async () => {
    const all = Array.from({ length: 8 }, () => {
      const made = strip(2);
      narrow(made.list, made.tabs);
      made.list.style.inlineSize = "20rem";
      enhanceTabs(made.list, { signal: life.signal });
      return made;
    });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const staged = stages(all.map(({ list }) => list));
    const passes = await layoutPasses(
      document.body,
      () => {
        for (const { list } of all) {
          list.style.inlineSize = "6rem";
        }
      },
      () => staged.quiet(() => all.every(({ list, tabs }) => inView(list, tabs[2]))),
    );
    staged.stop();
    // One frame reads every strip, sets every strip's behaviour, scrolls
    // every strip, then puts every strip's own behaviour back.
    const strips = all.map((_, i) => String(i));
    const frameOf = staged.trace.find((t) => t.split(" ")[1] === "set")!.split(" ")[0];
    const inFrame = staged.trace
      .filter((t) => t.split(" ")[0] === frameOf)
      .map((t) => t.split(" ").slice(1).join(" "));
    expect(inFrame).toEqual([
      ...strips.map((i) => `read ${i}`),
      ...strips.map((i) => `set ${i}`),
      ...strips.map((i) => `scroll ${i}`),
      ...strips.map((i) => `restore ${i}`),
    ]);
    expect(only(staged.trace, ["set", "scroll", "restore"])).toHaveLength(3 * strips.length);
    expect(mostPasses(passes)).toBe(2);
    expect(
      readInOneFrame(
        passes,
        all.map(({ list }) => list),
      ),
    ).toBe(true);
  });

  it("scrolls a strip enhanced twice once, and gives its own behaviour back after both reveals", async () => {
    const { list, tabs } = strip(2);
    narrow(list, tabs);
    list.style.inlineSize = "20rem";
    enhanceTabs(list, { signal: life.signal });
    enhanceTabs(list, { signal: life.signal });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const staged = stages([list]);
    list.style.inlineSize = "6rem";
    await expect.poll(() => inView(list, tabs[2])).toBe(true);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    staged.stop();
    expect(only(staged.trace, ["set", "scroll", "restore"])).toEqual(["set", "scroll", "restore"]);
    expect(list.style.getPropertyValue("scroll-behavior")).toBe("");
  });

  it("still scrolls a strip whose other enhancement aborts as its behaviour is set", async () => {
    const { list, tabs } = strip(2);
    narrow(list, tabs);
    list.style.inlineSize = "20rem";
    const other = new AbortController();
    enhanceTabs(list, { signal: life.signal });
    enhanceTabs(list, { signal: other.signal });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const staged = stages([list], () => {
      other.abort();
    });
    list.style.inlineSize = "6rem";
    await expect.poll(() => inView(list, tabs[2])).toBe(true);
    staged.stop();
    expect([other.signal.aborted, only(staged.trace, ["set", "scroll", "restore"])]).toEqual([
      true,
      ["set", "scroll", "restore"],
    ]);
  });

  it("scrolls a strip moved to another document between its stages only once measured there", async () => {
    const { doc, win } = frame();
    const { list, tabs } = strip(2);
    narrow(list, tabs);
    list.style.inlineSize = "20rem";
    enhanceTabs(list, { signal: life.signal });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    let moved = false;
    const staged = stages([list], () => {
      if (!moved) {
        moved = true;
        doc.body.append(list);
      }
    });
    list.style.inlineSize = "6rem";
    await expect.poll(() => inView(list, tabs[2])).toBe(true);
    await new Promise((done) => win.requestAnimationFrame(() => win.requestAnimationFrame(done)));
    staged.stop();
    expect([
      list.ownerDocument === doc,
      only(staged.trace, ["set", "scroll", "scroll-elsewhere", "restore"]),
    ]).toEqual([true, ["set", "restore", "set", "scroll-elsewhere", "restore"]]);
  });
});
