import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhancePill } from "./pill.js";
import { layoutPasses, mostPasses, readInOneFrame } from "../test-helpers/layout-passes.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const frames = (n = 3) =>
  new Promise<void>((resolve) => {
    const step = (left: number) =>
      left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
    step(n);
  });

function segmented(checked: number | null = 1): { group: HTMLElement; labels: HTMLLabelElement[] } {
  const group = document.createElement("div");
  group.className = "cp-segmented";
  group.style.display = "inline-flex";
  group.style.gap = "4px";
  const labels = ["System", "Light", "Dark"].map((word, i) => {
    const label = document.createElement("label");
    label.style.padding = `0 ${String(8 + i * 6)}px`;
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "theme";
    input.checked = i === checked;
    label.append(input, word);
    group.append(label);
    return label;
  });
  document.body.append(group);
  return { group, labels };
}

const pillOf = (group: HTMLElement) => group.querySelector(":scope > .cp-pill") as HTMLElement;
const at = (pill: HTMLElement) =>
  ["x", "y", "w", "h"].map((k) => pill.style.getPropertyValue(`--cp-pill-${k}`));
const box = (l: HTMLElement) =>
  [l.offsetLeft, l.offsetTop, l.offsetWidth, l.offsetHeight].map((n) => `${String(n)}px`);

describe("enhancePill", () => {
  it("puts one hidden-from-readers pill under the chosen segment, landing without motion", async () => {
    const { group, labels } = segmented(1);
    enhancePill(group, { signal: life.signal });
    const pill = pillOf(group);
    expect(pill.getAttribute("aria-hidden")).toBe("true");
    expect(at(pill)).toEqual(box(labels[1] as HTMLElement));
    expect(pill.hasAttribute("data-cp-still")).toBe(true);
    // The resize observer's first call lands it still once more.
    await frames(6);
    expect(pill.hasAttribute("data-cp-still")).toBe(false);
  });

  it("slides to a new choice", async () => {
    const { group, labels } = segmented(1);
    enhancePill(group, { signal: life.signal });
    await frames();
    await userEvent.click(labels[2] as HTMLElement);
    const pill = pillOf(group);
    expect(at(pill)).toEqual(box(labels[2] as HTMLElement));
    expect(pill.hasAttribute("data-cp-still")).toBe(false);
  });

  it("hides the pill while nothing is chosen", () => {
    const { group } = segmented(null);
    enhancePill(group, { signal: life.signal });
    expect(pillOf(group).hidden).toBe(true);
  });

  it("adds the pill once however often it is called", () => {
    const { group } = segmented();
    enhancePill(group, { signal: life.signal });
    enhancePill(group, { signal: life.signal });
    expect(group.querySelectorAll(".cp-pill")).toHaveLength(1);
  });

  it("lies under a tab strip's selected tab and follows aria-selected whatever sets it", async () => {
    const list = document.createElement("div");
    list.setAttribute("role", "tablist");
    list.style.cssText = "display: flex; gap: 4px; padding: 4px; position: relative";
    const tabs = ["Episodes", "Subtitles", "History"].map((word, i) => {
      const tab = document.createElement("button");
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(i === 0));
      tab.style.padding = `0 ${String(8 + i * 6)}px`;
      tab.textContent = word;
      list.append(tab);
      return tab;
    });
    document.body.append(list);
    enhancePill(list, { signal: life.signal });
    const pill = pillOf(list);
    expect(at(pill)).toEqual(box(tabs[0] as HTMLElement));
    await frames(6);
    tabs[0]?.setAttribute("aria-selected", "false");
    tabs[2]?.setAttribute("aria-selected", "true");
    await Promise.resolve();
    expect(at(pill)).toEqual(box(tabs[2] as HTMLElement));
    expect(pill.hasAttribute("data-cp-still")).toBe(false);
    tabs[2]?.setAttribute("aria-selected", "false");
    await Promise.resolve();
    expect(pill.hidden).toBe(true);
  });

  it("lies under a nav's current link and follows aria-current whatever sets it", async () => {
    const list = document.createElement("nav");
    list.style.cssText = "display: flex; gap: 4px; padding: 4px; position: relative";
    const links = ["Episodes", "Subtitles", "History"].map((word, i) => {
      const a = document.createElement("a");
      a.href = `#${word}`;
      a.style.padding = `0 ${String(8 + i * 6)}px`;
      a.textContent = word;
      if (i === 1) {
        a.setAttribute("aria-current", "page");
      }
      list.append(a);
      return a;
    });
    document.body.append(list);
    enhancePill(list, { signal: life.signal });
    const pill = pillOf(list);
    expect(at(pill)).toEqual(box(links[1] as HTMLElement));
    await frames(6);
    links[1]?.removeAttribute("aria-current");
    links[0]?.setAttribute("aria-current", "page");
    await Promise.resolve();
    expect(at(pill)).toEqual(box(links[0] as HTMLElement));
    expect(pill.hasAttribute("data-cp-still")).toBe(false);
    links[0]?.removeAttribute("aria-current");
    await Promise.resolve();
    expect(pill.hidden).toBe(true);
  });

  it("removes the pill when its signal aborts, and adds none under one already aborted", () => {
    const { group } = segmented();
    enhancePill(group, { signal: life.signal });
    life.abort();
    expect(pillOf(group)).toBeNull();
    enhancePill(group, { signal: AbortSignal.abort() });
    expect(pillOf(group)).toBeNull();
  });

  it("hides once a change elsewhere clears the choice, as a typed date clears a quick range", async () => {
    const { group } = segmented(1);
    const date = document.createElement("input");
    date.type = "date";
    document.body.append(date);
    date.addEventListener("change", () => {
      for (const r of group.querySelectorAll("input")) {
        r.checked = false;
      }
    });
    enhancePill(group, { signal: life.signal });
    expect(pillOf(group).hidden).toBe(false);
    date.value = "2026-11-11";
    date.dispatchEvent(new Event("change", { bubbles: true }));
    expect(pillOf(group).hidden).toBe(true);
  });

  it("follows its form's reset back to the first choice", async () => {
    const form = document.createElement("form");
    const { group, labels } = segmented(0);
    // A reset goes back to the markup's choice, the checked attribute.
    (labels[0]?.querySelector("input") as HTMLInputElement).defaultChecked = true;
    form.append(group);
    document.body.append(form);
    enhancePill(group, { signal: life.signal });
    await userEvent.click(labels[2] as HTMLElement);
    expect(at(pillOf(group))).toEqual(box(labels[2] as HTMLElement));
    form.reset();
    await expect.poll(() => at(pillOf(group))).toEqual(box(labels[0] as HTMLElement));
  });
});

describe("enhancePill with the stylesheet", () => {
  let sheet: HTMLLinkElement;

  beforeAll(async () => {
    sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../../../css/system.css", import.meta.url).href;
    const loaded = new Promise((resolve, reject) => {
      sheet.addEventListener("load", resolve, { once: true });
      sheet.addEventListener("error", reject, { once: true });
    });
    document.head.append(sheet);
    await loaded;
  });

  afterAll(() => {
    sheet.remove();
  });

  it.each([
    [
      "a segmented control",
      '<div class="cp-segmented" role="radiogroup" aria-label="Theme"><label><input type="radio" name="t" checked>System</label><label><input type="radio" name="t">Light</label><label><input type="radio" name="t">Dark</label></div>',
      "label:has(:checked)",
    ],
    [
      "a tablist",
      '<div class="cp-tabs" role="tablist" aria-label="Item"><button class="cp-tab" role="tab" type="button" aria-selected="true">Episodes</button><button class="cp-tab" role="tab" type="button" aria-selected="false">History</button></div>',
      '[aria-selected="true"]',
    ],
    [
      "a nav.cp-tabs of links",
      '<nav class="cp-tabs" aria-label="Item"><a href="#a" aria-current="page">Episodes</a><a href="#b">Subtitles</a><a href="#c">History</a></nav>',
      '[aria-current="page"]',
    ],
  ])(
    "stacks every choice of %s above the pill and paints no fill on the chosen one",
    async (_, markup, chosenSelector) => {
      document.body.innerHTML = markup;
      const group = document.body.firstElementChild as HTMLElement;
      const chosen = group.querySelector(`:scope > ${chosenSelector}`) as HTMLElement;
      expect(getComputedStyle(chosen).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      enhancePill(group, { signal: life.signal });
      expect(getComputedStyle(group).position).toBe("relative");
      const choices = [...group.children].filter((c) => !c.classList.contains("cp-pill"));
      expect(choices.length).toBeGreaterThan(1);
      for (const c of choices) {
        expect(getComputedStyle(c).zIndex).toBe("1");
      }
      // The chosen one's own fill fades out on its colour transition.
      await Promise.all(chosen.getAnimations().map((a) => a.finished));
      expect(getComputedStyle(chosen).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(chosen).boxShadow).toBe("none");
    },
  );

  it("draws a served pill's group as an enhanced one, then takes that pill over", async () => {
    document.body.innerHTML =
      '<nav class="cp-tabs" aria-label="Item"><span class="cp-pill" aria-hidden="true"></span><a href="#a">Episodes</a><a href="#b" aria-current="page">Subtitles</a><a href="#c">History</a></nav>';
    const group = document.body.firstElementChild as HTMLElement;
    const served = pillOf(group);
    const links = [...group.querySelectorAll("a")];
    const current = links[1] as HTMLElement;
    await Promise.all(current.getAnimations().map((a) => a.finished));
    expect(getComputedStyle(group).position).toBe("relative");
    expect(links.map((a) => getComputedStyle(a).zIndex)).toEqual(["1", "1", "1"]);
    expect(getComputedStyle(current).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    enhancePill(group, { signal: life.signal });
    expect(group.querySelectorAll(".cp-pill")).toHaveLength(1);
    expect(pillOf(group)).toBe(served);
    expect(at(served)).toEqual(box(current));
    (links[1] as HTMLElement).removeAttribute("aria-current");
    (links[2] as HTMLElement).setAttribute("aria-current", "page");
    await expect.poll(() => at(served)).toEqual(box(links[2] as HTMLElement));
  });

  it("moves a pill served after the choices to the front, so they still draw over it", async () => {
    document.body.innerHTML =
      '<nav class="cp-tabs" aria-label="Item"><a href="#a">Episodes</a><a href="#b" aria-current="page">Subtitles</a><span class="cp-pill" aria-hidden="true"></span></nav>';
    const group = document.body.firstElementChild as HTMLElement;
    const served = pillOf(group);
    const links = [...group.querySelectorAll("a")];
    const current = links[1] as HTMLElement;
    enhancePill(group, { signal: life.signal });
    expect(group.firstElementChild).toBe(served);
    expect(group.querySelectorAll(".cp-pill")).toHaveLength(1);
    await Promise.all(current.getAnimations().map((a) => a.finished));
    expect(links.map((a) => getComputedStyle(a).zIndex)).toEqual(["1", "1"]);
    expect(getComputedStyle(current).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });
});

describe("enhancePill on a page of groups", () => {
  const strips = (n: number) =>
    Array.from({ length: n }, () => {
      const list = document.createElement("div");
      list.setAttribute("role", "tablist");
      list.style.cssText = "display: flex; gap: 4px; padding: 4px; position: relative";
      const tabs = ["Episodes", "Subtitles", "History"].map((word, i) => {
        const tab = document.createElement("button");
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(i === 0));
        tab.textContent = word;
        list.append(tab);
        return tab;
      });
      document.body.append(list);
      enhancePill(list, { signal: life.signal });
      return { list, tabs };
    });

  it("lands every resized group's pill from one pass a frame over their layout", async () => {
    const all = strips(12);
    await frames(6);
    const passes = await layoutPasses(
      document.body,
      () => {
        for (const { list } of all) {
          list.style.padding = "12px";
        }
      },
      () => all.every(({ list, tabs }) => at(pillOf(list))[0] === box(tabs[0] as HTMLElement)[0]),
    );
    expect(mostPasses(passes)).toBe(1);
    expect(
      readInOneFrame(
        passes,
        all.map(({ tabs }) => tabs[0] as HTMLElement),
      ),
    ).toBe(true);
  });
});
