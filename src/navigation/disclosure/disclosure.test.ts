import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhanceDisclosure, glideShow, groupDisclosures } from "./disclosure.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function section(title: string, name?: string): HTMLDetailsElement {
  const d = document.createElement("details");
  if (name !== undefined) {
    d.setAttribute("name", name);
  }
  const s = document.createElement("summary");
  s.textContent = title;
  const body = document.createElement("p");
  body.textContent = "What changed: the interval and the release rules.";
  body.style.blockSize = "120px";
  d.append(s, body);
  document.body.append(d);
  return d;
}

// Ends every glide now, so no test waits out frames a busy host holds back; a press
// on a section a glide is still moving waits for it to stop.
const settle = async () => {
  for (const a of document.getAnimations()) {
    a.finish();
  }
  await new Promise((r) => setTimeout(r, 0));
};

describe("enhanceDisclosure", () => {
  it("glides open, its height growing from the summary's to the content's", async () => {
    const d = section("What changed");
    enhanceDisclosure(d, { signal: life.signal });
    const shut = d.getBoundingClientRect().height;
    const summary = d.querySelector("summary") as HTMLElement;
    let keys: ComputedKeyframe[] = [];
    // Read as the press lands, since a slow press can outlast the glide.
    summary.addEventListener("click", () => {
      keys = (d.getAnimations()[0]?.effect as KeyframeEffect | undefined)?.getKeyframes() ?? [];
    });
    await userEvent.click(summary);
    expect(d.open).toBe(true);
    expect(Number.parseFloat(String(keys[0]?.["blockSize"]))).toBeCloseTo(shut, 0);
    expect(Number.parseFloat(String(keys.at(-1)?.["blockSize"]))).toBeGreaterThan(shut + 100);
    await settle();
    expect(d.getAnimations()).toHaveLength(0);
  });

  it("stays open while it glides shut, so its content stays drawn, and shuts at the end", async () => {
    const d = section("What changed");
    enhanceDisclosure(d, { signal: life.signal });
    const summary = d.querySelector("summary") as HTMLElement;
    await userEvent.click(summary);
    await settle();
    const gliding: boolean[] = [];
    summary.addEventListener("click", () => {
      gliding.push(d.open, d.hasAttribute("data-cp-closing"));
    });
    await userEvent.click(summary);
    expect(gliding).toEqual([true, true]);
    await settle();
    expect(d.open).toBe(false);
    expect(d.hasAttribute("data-cp-closing")).toBe(false);
  });

  it("opens on one press and shuts on the next when enhanced twice", async () => {
    const d = section("What changed");
    enhanceDisclosure(d, { signal: life.signal });
    enhanceDisclosure(d, { signal: life.signal });
    const summary = d.querySelector("summary") as HTMLElement;
    await userEvent.click(summary);
    await settle();
    expect(d.open).toBe(true);
    await userEvent.click(summary);
    await settle();
    expect(d.open).toBe(false);
  });

  it("opens a section that shares a name and glides the open one shut, one at a time", async () => {
    const a = section("Sources", "settings");
    const b = section("Languages", "settings");
    for (const d of [a, b]) {
      enhanceDisclosure(d, { signal: life.signal });
    }
    await userEvent.click(a.querySelector("summary") as HTMLElement);
    await settle();
    await userEvent.click(b.querySelector("summary") as HTMLElement);
    expect(b.open).toBe(true);
    await settle();
    expect([a.open, b.open]).toEqual([false, true]);
  });

  it("glides a section whose summary a re-render replaced, and keeps its named pair one at a time", async () => {
    const a = section("Sources", "settings");
    const b = section("Languages", "settings");
    for (const d of [a, b]) {
      enhanceDisclosure(d, { signal: life.signal });
    }
    await userEvent.click(a.querySelector("summary") as HTMLElement);
    await settle();
    const fresh = document.createElement("summary");
    fresh.textContent = "Languages, 3 set";
    b.querySelector("summary")?.replaceWith(fresh);
    enhanceDisclosure(b, { signal: life.signal });
    const pressed: boolean[][] = [];
    fresh.addEventListener("click", () => {
      pressed.push([
        b.open,
        b.getAnimations().length > 0,
        a.hasAttribute("data-cp-closing"),
        b.hasAttribute("data-cp-closing"),
      ]);
    });
    await userEvent.click(fresh);
    await settle();
    expect([a.open, b.open]).toEqual([false, true]);
    await userEvent.click(fresh);
    // The first press glides it open while the open sibling glides shut; the
    // second glides it shut.
    expect(pressed).toEqual([
      [true, true, true, false],
      [true, true, false, true],
    ]);
    await settle();
    expect(b.open).toBe(false);
  });

  it("lets sections without a shared name open together, and gives the name back when its signal aborts", async () => {
    const a = section("One");
    const b = section("Two");
    const named = section("Three", "group");
    for (const d of [a, b, named]) {
      enhanceDisclosure(d, { signal: life.signal });
    }
    await userEvent.click(a.querySelector("summary") as HTMLElement);
    await settle();
    await userEvent.click(b.querySelector("summary") as HTMLElement);
    await settle();
    expect([a.open, b.open]).toEqual([true, true]);
    expect(named.hasAttribute("name")).toBe(false);
    life.abort();
    expect(named.getAttribute("name")).toBe("group");
  });

  it("keeps the open section open when its signal aborts while a sibling glides shut", async () => {
    const a = section("Sources", "settings");
    const b = section("Languages", "settings");
    for (const d of [a, b]) {
      enhanceDisclosure(d, { signal: life.signal });
    }
    await userEvent.click(a.querySelector("summary") as HTMLElement);
    await settle();
    let closing = false;
    // Aborts as the press lands, while the glide still holds the sibling open.
    (b.querySelector("summary") as HTMLElement).addEventListener("click", () => {
      closing = a.hasAttribute("data-cp-closing") && a.open;
      life.abort();
    });
    await userEvent.click(b.querySelector("summary") as HTMLElement);
    expect(closing).toBe(true);
    await settle();
    expect([a.open, b.open]).toEqual([false, true]);
    expect([a.getAttribute("name"), b.getAttribute("name")]).toEqual(["settings", "settings"]);
  });
});

describe("groupDisclosures", () => {
  it("groups sections at run time, keeping the first open one and gliding the others shut", async () => {
    const [a, b, c] = [section("One"), section("Two"), section("Three")];
    for (const d of [a, b, c]) {
      enhanceDisclosure(d, { signal: life.signal });
      await userEvent.click(d.querySelector("summary") as HTMLElement);
      await settle();
    }
    groupDisclosures([a, b, c], "seasons");
    expect(a.hasAttribute("data-cp-closing")).toBe(false);
    expect([b, c].map((d) => d.hasAttribute("data-cp-closing"))).toEqual([true, true]);
    await settle();
    expect([a.open, b.open, c.open]).toEqual([true, false, false]);
    await userEvent.click(c.querySelector("summary") as HTMLElement);
    await settle();
    expect([a.open, b.open, c.open]).toEqual([false, false, true]);
  });

  it("lets grouped sections open on their own once ungrouped, and gives back the group they hold when the signal aborts", async () => {
    const [a, b] = [section("One", "seasons"), section("Two", "seasons")];
    const c = section("Three");
    for (const d of [a, b, c]) {
      enhanceDisclosure(d, { signal: life.signal });
    }
    groupDisclosures([a, b], null);
    groupDisclosures([c], "other");
    await userEvent.click(a.querySelector("summary") as HTMLElement);
    await settle();
    await userEvent.click(b.querySelector("summary") as HTMLElement);
    await settle();
    expect([a.open, b.open]).toEqual([true, true]);
    life.abort();
    expect([a.hasAttribute("name"), b.hasAttribute("name")]).toEqual([false, false]);
    expect(c.getAttribute("name")).toBe("other");
  });

  it("gives sections it has not enhanced the name itself", () => {
    const [a, b] = [section("One"), section("Two")];
    groupDisclosures([a, b], "seasons");
    expect([a.getAttribute("name"), b.getAttribute("name")]).toEqual(["seasons", "seasons"]);
    expect(a.hasAttribute("data-cp-group")).toBe(false);
    groupDisclosures([a, b], null);
    expect([a.hasAttribute("name"), b.hasAttribute("name")]).toEqual([false, false]);
  });
});

describe("glideShow", () => {
  it("glides an element in from no height, and out to none before it hides", async () => {
    const bar = document.createElement("div");
    bar.textContent = "3 selected";
    bar.style.blockSize = "40px";
    bar.hidden = true;
    document.body.append(bar);
    glideShow(bar, true);
    expect(bar.hidden).toBe(false);
    const keys = (bar.getAnimations()[0]?.effect as KeyframeEffect).getKeyframes();
    expect(keys[0]?.["blockSize"]).toBe("0px");
    glideShow(bar, false);
    expect(bar.hidden).toBe(false);
    await settle();
    expect(bar.hidden).toBe(true);
  });
});

describe("with the stylesheet", () => {
  let sheet: HTMLLinkElement;

  beforeAll(async () => {
    document.documentElement.classList.add("cp");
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
    document.documentElement.classList.remove("cp");
  });

  it("starts what it opens where the summary's words start, past the chevron", () => {
    const d = section("What changed");
    d.open = true;
    const summary = d.querySelector("summary") as HTMLElement;
    const words = document.createRange();
    words.selectNodeContents(summary);
    const body = summary.nextElementSibling as HTMLElement;
    const wordsStart = [...words.getClientRects()].at(-1)?.left ?? 0;
    expect(body.getBoundingClientRect().left).toBeCloseTo(wordsStart, 0);
    expect(body.getBoundingClientRect().left).toBeGreaterThan(summary.getBoundingClientRect().left);
  });

  const words = "<p>Replaced the web release by the BD remux: 24 episodes, dual audio.</p>";
  const forms: [string, string][] = [
    ["an inline section", `<details><summary>What changed</summary>${words}</details>`],
    [
      "a timeline event's section",
      `<ol class="cp-list" data-variant="timeline"><li><div class="cp-list-row" data-lines="wrap"><span data-part="mark"></span><div><p>Grabbed</p><details><summary>Phases</summary>${words}</details></div></div></li></ol>`,
    ],
    [
      "a state history's table",
      `<div class="cp-state-history"><details><summary>Show as a table</summary>${words}</details></div>`,
    ],
    [
      "an accordion's later section",
      `<div class="cp-accordion"><details><summary>Season 1</summary>${words}</details><details><summary>Season 2</summary>${words}</details></div>`,
    ],
    [
      "an accordion section with a menu",
      `<div class="cp-accordion"><div class="cp-accordion-section"><details><summary>Specials</summary>${words}</details><button class="cp-button" type="button" aria-label="More">…</button></div></div>`,
    ],
    [
      "an inline section whose summary has an end margin",
      `<details><summary style="margin-block-end: 8px">What changed</summary>${words}</details>`,
    ],
    [
      "an accordion section whose summary has an end margin",
      `<div class="cp-accordion"><details><summary style="margin-block-end: 8px">Season 1</summary>${words}</details></div>`,
    ],
    [
      "a context panel above its main column",
      `<div class="cp-context" style="inline-size: 20rem"><details class="cp-context-panel"><summary>Reservations</summary><section><h3>Queue</h3>${words}</section></details><div class="cp-context-main"></div></div>`,
    ],
  ];

  /** The section's height at every 8ms of the glide a press on its summary
   *  starts, then once the glide has ended and the section is committed. */
  async function sample(d: HTMLDetailsElement): Promise<{ heights: number[]; after: number }> {
    (d.querySelector(":scope > summary") as HTMLElement).click();
    const run = d.getAnimations()[0];
    expect(run).toBeDefined();
    run?.pause();
    const heights: number[] = [];
    for (let t = 0; t <= 240; t += 8) {
      if (run !== undefined) {
        run.currentTime = t;
      }
      heights.push(d.getBoundingClientRect().height);
    }
    await settle();
    return { heights, after: d.getBoundingClientRect().height };
  }

  it.each(forms)(
    "glides %s shut and open monotonically, ending where it stays",
    async (_, html) => {
      const host = document.createElement("div");
      host.innerHTML = html;
      document.body.append(host);
      const d = [...host.querySelectorAll("details")].at(-1) as HTMLDetailsElement;
      enhanceDisclosure(d, { signal: life.signal });
      d.open = true;
      const open = d.getBoundingClientRect().height;

      const shut = await sample(d);
      expect(d.open).toBe(false);
      for (const [k, h] of shut.heights.entries()) {
        expect(h).toBeLessThanOrEqual((shut.heights[k - 1] ?? open) + 0.01);
        expect(h).toBeGreaterThanOrEqual(shut.after - 0.01);
      }
      expect(shut.heights.at(-1)).toBeCloseTo(shut.after, 1);

      const opened = await sample(d);
      expect(d.open).toBe(true);
      for (const [k, h] of opened.heights.entries()) {
        expect(h).toBeGreaterThanOrEqual((opened.heights[k - 1] ?? shut.after) - 0.01);
        expect(h).toBeLessThanOrEqual(opened.after + 0.01);
      }
      expect(opened.heights.at(-1)).toBeCloseTo(opened.after, 1);
      expect(opened.after).toBeCloseTo(open, 1);
    },
  );
});
