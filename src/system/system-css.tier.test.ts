import { expect, it, onTestFinished } from "vitest";
import { page, server, userEvent } from "vitest/browser";

import { TARGET, TIER } from "../core/test-helpers/tier.js";
import { enhanceShareBar } from "../data/share-bar/share-bar.js";
import { build, q, useSystemSheet } from "./test-helpers/css.js";
import { popupLists, popupRows } from "./test-helpers/popups.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    move: (at: { x: number; y: number }) => Promise<void>;
  }
}

useSystemSheet();

/** A line's baseline, cap height and line box height, read from probes set
 *  in its own font. */
function lineMetrics(line: Element): { baseline: number; cap: number; lh: number } {
  const base = document.createElement("span");
  base.style.cssText = "display: inline-block; inline-size: 1px; block-size: 0";
  const cap = document.createElement("span");
  cap.style.cssText = "position: absolute; block-size: 100cap";
  const lh = document.createElement("span");
  lh.style.cssText = "position: absolute; block-size: 100lh";
  line.append(base, cap, lh);
  return {
    baseline: base.getBoundingClientRect().bottom,
    cap: cap.getBoundingClientRect().height / 100,
    lh: lh.getBoundingClientRect().height / 100,
  };
}

/** The bottom edge, in page px, of the ink in an element's screenshot, or
 *  null when it paints nothing over its background (its commonest colour). A
 *  part-covered last row counts by its ink's strength against the fullest row. */
async function inkBottom(el: Element): Promise<number | null> {
  const r = el.getBoundingClientRect();
  const shot = await page.screenshot({ element: el, base64: true, save: false });
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, img.width, img.height).data;
  const counts = new Map<string, number>();
  for (let at = 0; at < px.length; at += 4) {
    const c = px.slice(at, at + 3).join(",");
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const bg = ([...counts].sort((a, b) => b[1] - a[1])[0] as [string, number])[0]
    .split(",")
    .map(Number);
  const strength = Array.from({ length: img.height }, (_, y) => {
    let most = 0;
    for (let x = 0; x < img.width; x++) {
      const at = (y * img.width + x) * 4;
      most = Math.max(most, ...[0, 1, 2].map((ch) => Math.abs((px[at + ch] ?? 0) - (bg[ch] ?? 0))));
    }
    return most;
  });
  const full = Math.max(...strength);
  const last = strength.findLastIndex((v) => v > 8);
  if (last < 0) {
    return null;
  }
  return r.top + (last + (strength[last] ?? 0) / full) * (r.height / img.height);
}

const coarse = TIER === "coarse";

/** `value` as the browser computes `prop` for it, read from a probe. */
function resolve(prop: "backgroundColor" | "color" | "blockSize", value: string): string {
  const probe = build("").appendChild(document.createElement("div"));
  probe.style[prop] = value;
  return getComputedStyle(probe)[prop];
}

/** The height a popup row takes on this tier, in CSS pixels. */
const rowHeight = (): number =>
  Number.parseFloat(
    resolve("blockSize", coarse ? "var(--cp-control-h)" : "var(--cp-control-h-sm)"),
  );

const second = (el: HTMLElement) =>
  el.parentElement?.querySelector<HTMLElement>(":scope > :nth-child(2)") as HTMLElement;

it(`makes every share legend chip ${coarse ? "44" : "24"}px tall under a ${TIER} pointer`, () => {
  const el = build(
    '<div class="cp-share" style="inline-size: 402px"><table class="cp-table"><tbody><tr data-series="1"><th><a href="#best">best</a></th><td><data value="3">3</data></td></tr><tr data-series="2"><th>plain</th><td><data value="1">1</data></td></tr></tbody></table></div>',
  );
  const life = new AbortController();
  onTestFinished(() => {
    life.abort();
  });
  enhanceShareBar(el.querySelector(".cp-share") as HTMLElement, { signal: life.signal });
  const chip = el.querySelector(".cp-share-legend a.cp-chip") as HTMLElement;
  const plain = el.querySelector(".cp-share-legend button.cp-chip") as HTMLElement;
  const want = coarse ? 44 : 24;
  expect(chip.getBoundingClientRect().height).toBe(want);
  expect(plain.getBoundingClientRect().height).toBe(want);
});

it(`${coarse ? "keeps" : "strengthens"} a button figure's border under a ${TIER} pointer's hover`, async () => {
  const fig = build(
    '<div class="cp-grid" style="inline-size: 20rem"><button class="cp-figure" type="button"><span data-part="label">Store used</span> <span data-part="value"><data value="85">85</data></span></button></div>',
  ).querySelector(".cp-figure") as HTMLElement;
  fig.style.transition = "none";
  // A real mouse, since vitest's userEvent finds an element by a role and
  // name it computes itself, which reads a part's spoken space as words.
  const at = fig.getBoundingClientRect();
  await server.commands.move({ x: at.left + 10, y: at.top + 10 });
  expect(getComputedStyle(fig).borderColor).toBe(
    resolve("color", coarse ? "var(--cp-line)" : "var(--cp-border-strong)"),
  );
});

it(`${coarse ? "does not lift" : "lifts"} a tile's cover under a ${TIER} pointer's hover`, async () => {
  const a = build(
    '<ul class="cp-list" data-layout="grid" style="inline-size: 40rem"><li><a class="cp-list-row" href="#x"><span class="cp-cover"><span class="cp-icon" data-cp-icon="tv"></span></span><span class="cp-cell-stack"><strong>Frieren</strong><small>2023, 28 episodes</small></span></a></li></ul>',
  ).querySelector(".cp-list-row") as HTMLElement;
  const cover = a.querySelector(".cp-cover") as HTMLElement;
  cover.style.transition = "none";
  expect(getComputedStyle(cover).boxShadow).toBe("none");
  await userEvent.hover(a);
  expect(getComputedStyle(cover).scale).toBe(coarse ? "none" : "1.03");
  expect(getComputedStyle(cover).boxShadow === "none").toBe(coarse);
});

it(`sizes the account button as the header's other controls under a ${TIER} pointer`, () => {
  const el = build(
    '<header class="cp-header"><a class="cp-wordmark" href="/"><span class="cp-mark">G</span>grelot</a><button class="cp-button cp-account" data-variant="quiet" type="button" aria-label="CP, account" aria-expanded="false"><span class="cp-avatar" data-size="sm">CP</span></button><button class="cp-button" data-variant="quiet" type="button" aria-label="Settings"><span class="cp-icon"></span></button></header>',
  );
  const [button, settings] = [...el.querySelectorAll<HTMLElement>("button")] as [
    HTMLElement,
    HTMLElement,
  ];
  const avatar = el.querySelector(".cp-avatar") as HTMLElement;
  avatar.style.transition = "none";
  const [control, hit] = coarse ? [44, 44] : [32, 24];
  expect(button.getBoundingClientRect().height).toBe(control);
  expect(button.getBoundingClientRect().width).toBe(control);
  expect(settings.getBoundingClientRect().height).toBe(control);
  expect(avatar.getBoundingClientRect().width).toBe(control - 6);
  const wordmark = el.querySelector(".cp-wordmark") as HTMLElement;
  expect(wordmark.getBoundingClientRect().height).toBeGreaterThanOrEqual(hit);
});

const caret = (): DOMRect =>
  build(
    '<div class="cp-split" role="group" aria-label="Grab"><button class="cp-button" data-variant="primary" type="button">Grab</button><button class="cp-button" data-variant="primary" type="button" aria-label="More ways to grab"><span class="cp-icon"></span></button></div>',
  )
    .querySelector("[aria-label='More ways to grab']")
    ?.getBoundingClientRect() as DOMRect;

// WCAG 2.5.5, which the bar adopts on the coarse tier.
it.runIf(coarse)("gives a split button's caret a 44px target under a finger", () => {
  const r = caret();
  expect([r.width, r.height].map((n) => n >= 44)).toEqual([true, true]);
});

it.runIf(!coarse)("keeps a split button's caret 36px wide under a mouse", () => {
  expect(caret().width).toBeCloseTo(36, 0);
});

it(`makes a palette's field a target its whole row tall, 44px or more, under a ${TIER} pointer`, () => {
  const d = document.createElement("dialog");
  d.className = "cp-dialog cp-palette";
  d.style.transition = "none";
  d.innerHTML =
    '<div class="cp-palette-field"><span class="cp-icon" data-cp-icon="search" aria-hidden="true"></span><input aria-label="Search"></div><ul role="listbox" aria-label="Actions"><li role="option"><span>Open settings</span></li></ul>';
  build("").append(d);
  d.showModal();
  onTestFinished(() => {
    d.close();
  });
  const row = d.querySelector(".cp-palette-field") as HTMLElement;
  const input = (row.querySelector("input") as HTMLElement).getBoundingClientRect();
  expect(input.height).toBeGreaterThanOrEqual(44);
  expect(input.height).toBeCloseTo(row.clientHeight, 0);
});

it(`gives a reorder handle ${coarse ? "the 44px hit floor" : "28px"} under a ${TIER} pointer`, () => {
  const handle = build(
    '<ol class="cp-list cp-reorder"><li><div class="cp-list-row"><span data-part="handle"></span><span data-part="rank">1</span><span class="cp-cell-stack">Japanese</span></div></li></ol>',
  ).querySelector('[data-part="handle"]') as Element;
  const r = handle.getBoundingClientRect();
  expect([r.width, r.height]).toEqual(coarse ? [44, 44] : [28, 28]);
});

it.each([1440, 390])(
  `draws a loading readers panel at the loaded one's height, at %ipx under a ${TIER} pointer`,
  async (width) => {
    await page.viewport(width, 900);
    onTestFinished(async () => {
      await page.viewport(1280, 720);
    });
    const names = (n: number) => '<li><a href="#a">@kiro</a></li>'.repeat(n);
    const panel = build(
      `<div class="cp-popover cp-feed-readers" data-variant="panel" popover="manual"><section><h4>Read</h4><ul>${names(3)}</ul></section><section><h4>Not read yet</h4><ul>${names(1)}</ul></section></div>`,
    ).querySelector(".cp-feed-readers") as HTMLElement;
    panel.showPopover();
    const loaded = panel.getBoundingClientRect().height;
    for (const link of panel.querySelectorAll("li > a")) {
      const bar = document.createElement("span");
      bar.className = "cp-skeleton";
      link.replaceWith(bar);
    }
    expect(panel.querySelectorAll("li > .cp-skeleton")).toHaveLength(4);
    expect(panel.getBoundingClientRect().height).toBe(loaded);
  },
);

it(`makes every popup's rows its ${TIER} height, the menu's compact one under a mouse`, () => {
  const reached = popupRows(build);
  expect(reached).toHaveLength(4);
  const want = rowHeight();
  for (const row of [...reached, ...reached.map(second)]) {
    expect(row.getBoundingClientRect().height, row.textContent).toBeCloseTo(want, 0);
  }
});

it(`${coarse ? "fills no" : "fills an"} option under a ${TIER} pointer's hover`, async () => {
  const [, listbox] = popupRows(build);
  const option = second(listbox as HTMLElement);
  await userEvent.hover(option);
  expect(getComputedStyle(option).backgroundColor).toBe(
    coarse ? "rgba(0, 0, 0, 0)" : resolve("backgroundColor", "var(--cp-fill)"),
  );
});

it(`grows an option led by a cover past its ${TIER} row height, the cover its full height`, () => {
  const option = build(
    '<ul class="cp-popover cp-listbox" role="listbox" aria-label="Entries"><li role="option"><span class="cp-cover"><span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span></span><strong>Frieren</strong><small>2023 · TV · Sonarr</small></li></ul>',
  ).querySelector('[role="option"]') as HTMLElement;
  const height = option.getBoundingClientRect().height;
  expect(height).toBeGreaterThan(rowHeight());
  expect((option.querySelector(".cp-cover") as Element).getBoundingClientRect().height).toBeCloseTo(
    height,
    0,
  );
});

it(`sets every popup's rows 2px apart, each row its ${TIER} height`, () => {
  const { neighbours, rows } = popupLists(build);
  for (const [what, upper, lower] of neighbours) {
    expect(
      lower.getBoundingClientRect().top - upper.getBoundingClientRect().bottom,
      what,
    ).toBeCloseTo(2, 1);
  }
  const want = rowHeight();
  for (const row of rows) {
    expect(row.getBoundingClientRect().height, row.textContent).toBeCloseTo(want, 1);
    expect(getComputedStyle(row).marginBlock, row.textContent).toBe("0px");
  }
});

it(`sizes a button and a table row for a ${TIER} pointer`, () => {
  const el = build(
    '<button class="cp-button" type="button">Go</button><table class="cp-table"><tbody><tr><td>x</td></tr></tbody></table>',
  );
  expect([
    q(el, ".cp-button").getBoundingClientRect().height,
    q(el, "td").getBoundingClientRect().height,
  ]).toEqual(coarse ? [44, 48] : [32, 36]);
});

it.runIf(coarse)("gives the small buttons inside fields a finger's target", () => {
  const el = build(
    '<div style="padding: 40px; inline-size: 20rem"><div class="cp-search"><input class="cp-input" type="search" placeholder="Search" value="x"><button class="cp-button" aria-label="Clear"></button></div></div>' +
      '<div style="padding: 40px; inline-size: 20rem"><div class="cp-input-wrap"><input class="cp-input" type="password"><button class="cp-button" aria-label="Show"></button></div></div>' +
      '<div style="padding: 40px; inline-size: 20rem"><div class="cp-secret" data-cp-state="saved"><div data-part="saved"><span>Saved</span><button class="cp-button" data-size="sm" aria-label="Replace">Replace</button></div><div data-part="edit"></div></div></div>' +
      '<div style="padding: 40px"><div class="cp-stepper"><button class="cp-button" aria-label="Fewer">-</button><input type="number" value="3"><button class="cp-button" aria-label="More">+</button></div></div>',
  );
  for (const b of el.querySelectorAll("button")) {
    b.style.transition = "none";
    const box = b.getBoundingClientRect();
    const mid = box.left + box.width / 2;
    const reach = (44 - box.height) / 2 - 0.5;
    expect(
      document.elementFromPoint(mid, box.top - reach),
      b.getAttribute("aria-label") ?? "",
    ).toBe(b);
  }
});

const lone =
  '<div dir="ltr"><details><summary>What changed</summary><p>Replaced the web release.</p></details></div>';

it(`reaches a lone details' summary to ${String(TARGET)}px under a ${TIER} pointer`, () => {
  const hit = getComputedStyle(q(build(lone), "summary"), "::after");
  expect([hit.position, hit.height]).toEqual(["absolute", `${String(TARGET)}px`]);
});

it(`sizes a switch for a ${TIER} pointer, its thumb travelling to the end when on`, () => {
  const sw = q(build('<input class="cp-switch" type="checkbox" role="switch" checked>'), "input");
  const box = sw.getBoundingClientRect();
  // The thumb is a pseudo-element with its own transition.
  for (const a of document.getAnimations()) {
    a.finish();
  }
  const tx = Number.parseFloat(getComputedStyle(sw, "::after").translate);
  expect([box.width, box.height, tx]).toEqual(coarse ? [52, 30, 22] : [44, 24, 20]);
});

it.runIf(coarse)(
  "gives a stepper's number a finger's target under a finger, the stepper one control tall",
  () => {
    const el = build(
      '<div class="cp-stepper" role="group" aria-label="Parallel checks"><button class="cp-button" data-variant="quiet" type="button" aria-label="Fewer"><span class="cp-icon" data-cp-icon="minus" aria-hidden="true"></span></button><input type="number" min="1" max="8" value="3" aria-label="Parallel checks"><button class="cp-button" data-variant="quiet" type="button" aria-label="More"><span class="cp-icon" data-cp-icon="plus" aria-hidden="true"></span></button></div>',
    );
    const stepper = el.querySelector(".cp-stepper") as HTMLElement;
    const input = el.querySelector("input") as HTMLInputElement;
    const box = input.getBoundingClientRect();
    expect([box.width >= 44, box.height >= 44]).toEqual([true, true]);
    expect(stepper.getBoundingClientRect().height).toBe(44);
    // A press on the number's edge still lands on the number.
    expect(document.elementFromPoint(box.left + box.width / 2, box.top + 0.5)).toBe(input);
    expect(document.elementFromPoint(box.left + box.width / 2, box.bottom - 0.5)).toBe(input);
  },
);

it(`keeps a header inside a 320px viewport by wrapping it under a ${TIER} pointer`, async () => {
  await page.viewport(320, 700);
  onTestFinished(async () => {
    await page.viewport(1280, 720);
  });
  const el = build(
    '<div class="cp-app"><header class="cp-header">' +
      '<a class="cp-wordmark" href="#"><span class="cp-mark">R</span><span class="cp-hidden-narrow">Release tracker</span></a>' +
      '<nav class="cp-nav">' +
      ["Overview", "Library", "Releases"]
        .map(
          (w) =>
            `<a class="cp-nav-item" href="#"><span class="cp-icon"></span><span class="cp-nav-label">${w}</span></a>`,
        )
        .join("") +
      '</nav><div class="cp-toolbar"><span class="cp-chip">Full check 3 of 8</span>' +
      '<button class="cp-button" data-variant="quiet" type="button" aria-label="Theme"><span class="cp-icon"></span></button>'.repeat(
        3,
      ) +
      "</div></header></div>",
  );
  const past = [...el.querySelectorAll("*")].filter((n) => n.getBoundingClientRect().right > 320.5);
  expect(past.map((n) => n.className)).toEqual([]);
  // The toolbar takes a row of its own, under the mark and the destinations.
  const below = (el.querySelector(".cp-wordmark") as HTMLElement).getBoundingClientRect().bottom;
  for (const item of el.querySelectorAll(".cp-toolbar > *")) {
    expect(item.getBoundingClientRect().top).toBeGreaterThanOrEqual(below);
    expect(item.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  }
});

it.runIf(coarse)("shows no hover on a link or a button under a finger", async () => {
  const el = build('<a href="#h">link</a> <button class="cp-button" type="button">Go</button>');
  const a = q(el, "a");
  const button = q(el, "button");
  a.style.transition = "none";
  button.style.transition = "none";
  const rest = [getComputedStyle(a).textDecorationColor, getComputedStyle(button).backgroundColor];
  const now = { force: true };
  await userEvent.hover(a, now);
  const link = getComputedStyle(a).textDecorationColor;
  await userEvent.hover(button, now);
  const fill = getComputedStyle(button).backgroundColor;
  await userEvent.unhover(button, now);
  expect([link, fill]).toEqual(rest);
});

it.runIf(coarse)("gives a toggle no hover hint under a finger", async () => {
  const b = q(
    build(
      '<button class="cp-button cp-toggle" data-variant="quiet" data-kind="favourite" data-motion="drop" aria-pressed="false" type="button"><span class="cp-icon"></span><span class="cp-icon" data-part="on"></span></button>',
    ),
    "button",
  );
  const icon = q(b, ".cp-icon");
  icon.style.transition = "none";
  b.style.transition = "none";
  await userEvent.hover(b, { force: true });
  const s = getComputedStyle(icon);
  expect([s.translate, s.backgroundColor]).toEqual(["none", getComputedStyle(b).color]);
  await userEvent.unhover(b, { force: true });
});

it(`${coarse ? "stops a context menu zone selecting" : "lets a context menu zone select"} text under a ${TIER} pointer`, () => {
  const zone = q(build("<div data-cp-context>Frieren</div>"), "[data-cp-context]");
  expect(getComputedStyle(zone).userSelect === "none").toBe(coarse);
});

it.runIf(coarse)(
  "fills no hovered one-action row under a finger, nor lifts its plain button",
  async () => {
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row" data-cp-row-action><span class="cp-cell-stack">Frieren.ass<small>48 KB</small></span><a class="cp-button" data-size="sm" href="#d" data-cp-stretch>Download</a></div></li></ul>',
    );
    const r = q(el, ".cp-list-row");
    const button = q(el, ".cp-button");
    r.style.transition = "none";
    button.style.transition = "none";
    const fills = () => [
      getComputedStyle(r).backgroundColor,
      getComputedStyle(button).backgroundColor,
    ];
    const rest = fills();
    await userEvent.hover(r);
    expect(fills()).toEqual(rest);
    await userEvent.unhover(r);
  },
);

it.runIf(coarse)("keeps a feed entry's author link in ink under a finger's hover", async () => {
  const a = q(
    build(
      '<ol class="cp-feed"><li class="cp-feed-entry"><header><a href="#a">@kiro</a><time datetime="2026-11-11T10:00">4 min ago</time></header><h3>Feed scroll</h3><p class="cp-feed-text">The reservation is yours.</p></li></ol>',
    ),
    ".cp-feed-entry > header > a",
  );
  a.style.transition = "none";
  await userEvent.hover(a);
  expect(getComputedStyle(a).color).toBe(resolve("color", "var(--cp-ink)"));
  await userEvent.unhover(a);
});

it(`gives the context panel's summary a hit height of ${String(TARGET)}px or more under a ${TIER} pointer`, () => {
  const summary = q(
    build(
      '<details class="cp-context-panel"><summary>Reservations, queue and followers</summary><section><h3>Reservations</h3><ul><li><a href="#k">@kiro</a></li></ul></section></details>',
    ),
    "summary",
  );
  expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(TARGET);
});

it(`gives a sort button ${coarse ? "a finger's" : "a small control's"} height under a ${TIER} pointer`, () => {
  const button = q(
    build(
      '<table class="cp-table"><thead><tr><th><button class="cp-sort" type="button">Title</button></th></tr></thead></table>',
    ),
    ".cp-sort",
  );
  expect(button.getBoundingClientRect().height).toBe(coarse ? 44 : 26);
});

it(`sizes a compact track's button to ${String(TARGET)}px under a ${TIER} pointer`, () => {
  const button = q(
    build(
      '<button class="cp-track-compact" type="button"><span class="cp-icon" data-cp-icon="download"></span>Downloading</button>',
    ),
    "button",
  );
  expect(button.getBoundingClientRect().height).toBe(TARGET);
});

it(`sizes a segmented control and date and time fields to one control height under a ${TIER} pointer, level with an input and a button`, () => {
  const el = build(
    '<input class="cp-input" id="t"><button class="cp-button" type="button">Go</button>' +
      '<input class="cp-input" type="date"><input class="cp-input" type="time">' +
      '<div class="cp-segmented"><label>A<input type="radio" name="s" checked></label>' +
      '<label>B<input type="radio" name="s"></label></div>',
  );
  const h = (sel: string) => (el.querySelector(sel) as HTMLElement).getBoundingClientRect().height;
  const line = h("#t");
  expect(h(".cp-button")).toBe(line);
  expect(h(".cp-segmented")).toBe(line);
  expect(h('[type="date"]')).toBe(line);
  expect(h('[type="time"]')).toBe(line);
});

it(`gives a checkbox and a radio a hit area of ${String(TARGET)}px around their box under a ${TIER} pointer`, () => {
  const el = build(
    '<div style="padding: 40px"><input class="cp-checkbox" type="checkbox" aria-label="A"></div><div style="padding: 40px"><input class="cp-radio" type="radio" aria-label="B"></div>',
  );
  for (const input of el.querySelectorAll("input")) {
    const box = input.getBoundingClientRect();
    const reach = (TARGET - box.width) / 2 - 0.5;
    expect(document.elementFromPoint(box.right + reach, box.top + box.height / 2)).toBe(input);
    expect(document.elementFromPoint(box.right + reach + 2, box.top + box.height / 2)).not.toBe(
      input,
    );
  }
});

it(`keeps a stepper one control tall and as wide as what it holds under a ${TIER} pointer`, () => {
  const el = build(
    '<input class="cp-input" id="line"><div class="cp-field" style="inline-size: 30rem"><div class="cp-stepper"><button class="cp-button" type="button">-</button><input type="number" value="3"><button class="cp-button" type="button">+</button></div></div>',
  );
  const box = (el.querySelector(".cp-stepper") as Element).getBoundingClientRect();
  expect(box.height).toBe((el.querySelector("#line") as Element).getBoundingClientRect().height);
  expect(box.width).toBeLessThan(200);
  // 16px on touch, so iOS does not zoom into the number.
  const size = Number.parseFloat(
    getComputedStyle(el.querySelector(".cp-stepper > input") as Element).fontSize,
  );
  expect(size >= 16).toBe(coarse);
});

it(`keeps a stepper's width and its plus in place as its value shortens under a ${TIER} pointer`, () => {
  const el = build(
    '<div class="cp-stepper" role="group" aria-label="Zoom"><button class="cp-button" data-variant="quiet" type="button" aria-label="Zoom out">-</button><button class="cp-button cp-stepper-value" data-variant="quiet" type="button">100%</button><button class="cp-button" data-variant="quiet" type="button" aria-label="Zoom in">+</button></div>',
  );
  const stepper = el.querySelector(".cp-stepper") as HTMLElement;
  const value = el.querySelector(".cp-stepper-value") as HTMLElement;
  const plus = stepper.lastElementChild as HTMLElement;
  const at = (text: string): string => {
    value.textContent = text;
    const box = stepper.getBoundingClientRect();
    return `${String(box.width)} ${String(plus.getBoundingClientRect().x - box.x)}`;
  };
  const full = at("100%");
  expect(at("75%")).toBe(full);
  expect(at("5%")).toBe(full);
  expect(at("100%")).toBe(full);
});

it(`draws a signed stepper with steps of several sizes as the zoom stepper is drawn under a ${TIER} pointer`, () => {
  const el = build(
    '<div class="cp-stepper" id="zoom" role="group" aria-label="Zoom"><button class="cp-button" data-variant="quiet" type="button" aria-label="Zoom out">-</button><button class="cp-button cp-stepper-value" data-variant="quiet" type="button">100%</button><button class="cp-button" data-variant="quiet" type="button" aria-label="Zoom in">+</button></div>' +
      '<div class="cp-field"><label class="cp-label" for="offset">Offset, in seconds</label><div class="cp-stepper" id="offset-bar" role="group"><button class="cp-button" data-variant="quiet" type="button" data-step="-10">−1 s</button><button class="cp-button" data-variant="quiet" type="button" data-step="-1">−0.1 s</button><input id="offset" value="+1.25" inputmode="decimal" data-min="-60" data-max="60" data-step="0.1"><button class="cp-button" data-variant="quiet" type="button" data-step="1">+0.1 s</button><button class="cp-button" data-variant="quiet" type="button" data-step="10">+1 s</button></div><div class="cp-cluster" data-gap="tight"><button class="cp-button" data-variant="quiet" type="button" data-reset="0" aria-controls="offset">Reset</button></div></div>',
  );
  const zoom = el.querySelector("#zoom") as HTMLElement;
  const bar = el.querySelector("#offset-bar") as HTMLElement;
  const input = el.querySelector("#offset") as HTMLInputElement;
  const look = (s: HTMLElement): string => {
    const edge = getComputedStyle(s, "::after");
    const b = s.querySelector(".cp-button") as HTMLElement;
    return [
      edge.borderTopWidth,
      edge.borderTopStyle,
      edge.borderTopColor,
      getComputedStyle(s).borderTopLeftRadius,
      String(s.getBoundingClientRect().height),
      String(b.getBoundingClientRect().height),
      getComputedStyle(b).backgroundColor,
    ].join(" ");
  };
  expect(look(bar), TIER).toBe(look(zoom));
  const type = (v: Element): string => {
    const cs = getComputedStyle(v);
    return [cs.fontFamily, cs.fontSize, cs.fontWeight, cs.fontVariantNumeric, cs.color].join(" ");
  };
  expect(type(input), TIER).toBe(type(zoom.querySelector(".cp-stepper-value") as Element));
  // Its widest value, a sign, two digits, a point and two decimals, fits
  // the one width every value keeps.
  const width = input.getBoundingClientRect().width;
  for (const v of ["−60.00", "+1.25", "0.00", "−0.10"]) {
    input.value = v;
    expect(input.getBoundingClientRect().width, `${TIER} ${v}`).toBe(width);
    expect(input.scrollWidth <= input.clientWidth, `${TIER} ${v}`).toBe(true);
  }
  expect(input.labels?.[0]?.textContent, TIER).toBe("Offset, in seconds");
});

it(`keeps a single line of chosen values one control tall under a ${TIER} pointer, and draws each chip's remove mark`, () => {
  const el = build(
    '<input class="cp-input" id="line"><div class="cp-tokens"><span class="cp-token" data-value="a"><span>a</span><button type="button" aria-label="Remove a"></button></span><input aria-label="Tags"></div>',
  );
  expect((el.querySelector(".cp-tokens") as Element).getBoundingClientRect().height).toBe(
    (el.querySelector("#line") as Element).getBoundingClientRect().height,
  );
  const mark = getComputedStyle(el.querySelector(".cp-token > button") as Element, "::before");
  expect(decodeURIComponent(mark.maskImage)).toContain("M18 6 6 18");
});

it(`keeps a field with a fixed part one control tall under a ${TIER} pointer, and rings the whole box for its focused field`, () => {
  const el = build(
    '<input class="cp-input" id="line"><div class="cp-affix"><span>https://</span><input class="cp-input" id="host"></div>',
  );
  expect((el.querySelector(".cp-affix") as Element).getBoundingClientRect().height).toBe(
    (el.querySelector("#line") as Element).getBoundingClientRect().height,
  );
  (el.querySelector("#host") as HTMLElement).focus({ focusVisible: true });
  expect(getComputedStyle(el.querySelector(".cp-affix") as Element).outlineStyle).toBe("solid");
});

// WCAG 1.4.4, 1.4.10 and 2.5.5: the box clips what overflows it, and its
// field is the target, so the field fills the box's whole height.
it(`fills a fixed part's box with its field under a ${TIER} pointer, so the box cuts none of it and a press anywhere lands`, () => {
  const el = build(
    '<div class="cp-affix"><span>https://</span><input class="cp-input" id="host"></div>',
  );
  const affix = el.querySelector(".cp-affix") as HTMLElement;
  const field = el.querySelector("#host") as HTMLElement;
  expect(affix.scrollHeight, TIER).toBe(affix.clientHeight);
  expect(field.getBoundingClientRect().height, TIER).toBe(affix.getBoundingClientRect().height);
});

// WCAG 2.4.13: where a ring crosses its box's border, those pixels change
// from the border's colour to the ring's, under 3:1, so the control rings
// in the room inside the border.
for (const [what, markup, box] of [
  [
    "a field's quiet control",
    '<div class="cp-input-wrap"><input class="cp-input" type="password"><button class="cp-button" data-variant="quiet" type="button" aria-label="Show password"></button></div>',
    ".cp-input",
  ],
  [
    "a saved secret's Replace",
    '<div class="cp-secret" data-cp-state="saved"><span class="cp-label">Key</span><div data-part="saved"><span>Saved</span><button class="cp-button" data-size="sm" type="button">Replace</button></div><div data-part="edit"></div></div>',
    "[data-part='saved']",
  ],
] as const) {
  it(`rings ${what} inside its box's border under a ${TIER} pointer`, () => {
    const el = build(`<div style="padding: 40px; inline-size: 20rem">${markup}</div>`);
    const button = el.querySelector("button") as HTMLElement;
    const frame = el.querySelector(box) as HTMLElement;
    button.focus({ focusVisible: true });
    const ring = getComputedStyle(button);
    expect([ring.outlineStyle, ring.outlineWidth], TIER).toEqual(["solid", "2px"]);
    const reach = Number.parseFloat(ring.outlineOffset) + Number.parseFloat(ring.outlineWidth);
    expect(Number.parseFloat(ring.outlineOffset), TIER).toBeGreaterThanOrEqual(0);
    const b = button.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    const edge = getComputedStyle(frame);
    const inside = {
      top: f.top + Number.parseFloat(edge.borderTopWidth),
      right: f.right - Number.parseFloat(edge.borderRightWidth),
      bottom: f.bottom - Number.parseFloat(edge.borderBottomWidth),
      left: f.left + Number.parseFloat(edge.borderLeftWidth),
    };
    expect(b.top - reach, TIER).toBeGreaterThanOrEqual(inside.top - 0.5);
    expect(b.right + reach, TIER).toBeLessThanOrEqual(inside.right + 0.5);
    expect(b.bottom + reach, TIER).toBeLessThanOrEqual(inside.bottom + 0.5);
    expect(b.left - reach, TIER).toBeGreaterThanOrEqual(inside.left - 0.5);
  });
}

it(`gives every segment of a segmented control the control's whole height as its target under a ${TIER} pointer`, () => {
  const min = coarse ? 44 : 32;
  const el = build(
    '<div style="padding: 40px"><div class="cp-segmented" role="radiogroup" aria-label="Theme"><label><input type="radio" name="hit" checked>System</label><label><input type="radio" name="hit">Light</label></div></div>',
  );
  const group = el.querySelector(".cp-segmented") as HTMLElement;
  expect(group.getBoundingClientRect().height).toBe(min);
  for (const label of group.querySelectorAll("label")) {
    const input = label.querySelector("input") as HTMLInputElement;
    const box = group.getBoundingClientRect();
    const mid = label.getBoundingClientRect().left + label.getBoundingClientRect().width / 2;
    expect(document.elementFromPoint(mid, box.top + 0.5)).toBe(input);
    expect(document.elementFromPoint(mid, box.bottom - 0.5)).toBe(input);
    expect(document.elementFromPoint(mid, box.top - 1)).not.toBe(input);
  }
});

it(`gives a done step's link a hit area of ${String(TARGET)}px under a ${TIER} pointer that takes in its number`, () => {
  const el = build(
    '<div style="padding: 40px; inline-size: 40rem"><ol class="cp-steps"><li data-state="done"><a href="#a">Account</a></li><li data-state="current" aria-current="step">Sonarr</li></ol></div>',
  );
  const a = el.querySelector("a") as HTMLAnchorElement;
  const box = a.getBoundingClientRect();
  expect(getComputedStyle(a, "::after").height).toBe(`${String(TARGET)}px`);
  const number = getComputedStyle(a.parentElement as Element, "::before");
  const reach = (TARGET - box.height) / 2 - 0.5;
  expect(document.elementFromPoint(box.left + 4, box.top - reach)).toBe(a);
  expect(document.elementFromPoint(box.left + 4, box.top - reach - 2)).not.toBe(a);
  expect(
    document.elementFromPoint(
      box.left - Number.parseFloat(number.width) / 2,
      box.top + box.height / 2,
    ),
  ).toBe(a);
});

const conversation = (attrs = "", title = "/workspace/grelot/internal") =>
  `<ul class="cp-list"><li><a class="cp-list-row" href="#c" ${attrs}><span class="cp-cell-stack"><span class="cp-truncate cp-mono">${title}</span><small class="cp-truncate">@kiro: the reservation is yours</small></span><span data-part="end"><time datetime="2026-11-11T10:00">4 min ago</time><span class="cp-cluster"><span class="cp-meta"><span class="cp-icon"></span>3</span><span class="cp-badge">2</span></span></span></a></li></ul>`;
const row = (el: HTMLElement) => el.querySelector(".cp-list-row") as HTMLElement;

it(`holds a one-line row at 52px under a ${TIER} pointer, above the 44px a finger needs, and lets two lines grow it`, () => {
  const el = build(
    '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-cell-stack">Japanese</span></div></li></ul>',
  );
  expect(row(el).getBoundingClientRect().height).toBe(52);
  const two = build(conversation());
  expect(row(two).getBoundingClientRect().height).toBeGreaterThan(52);
});

const titleOnly =
  '<li><div class="cp-list-row"><span class="cp-cell-stack">Japanese</span></div></li>';

it(`holds a compact row ${coarse ? "44px" : "a small control"} tall under a ${TIER} pointer, and a tall row at 72px`, () => {
  const compact = coarse ? 44 : 26;
  const el = build(
    `<ul class="cp-list" data-density="compact">${titleOnly}</ul><ul class="cp-list" data-density="tall">${titleOnly}</ul>`,
  );
  const [small, tall] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
    HTMLElement,
    HTMLElement,
  ];
  expect(small.getBoundingClientRect().height).toBe(compact);
  expect(tall.getBoundingClientRect().height).toBe(72);
  const text = (small.firstElementChild as Element).getBoundingClientRect();
  expect(text.left - small.getBoundingClientRect().left).toBe(8);
});

it(`sets a two-line row's lines a space apart and as much room above them as below, at every height, under a ${TIER} pointer`, () => {
  const two = (title: string, lines: string) =>
    `<li><a class="cp-list-row" href="#l"><span class="cp-icon"></span><span class="cp-cell-stack">${title}${lines}</span><span data-part="end"><time>4 min ago</time><span class="cp-cluster"><span class="cp-badge" data-variant="quiet">3</span></span></span></a></li>`;
  // A plain title, a mono one, a meta line led by a glyph, and a kept row
  // whose facts line is hidden.
  const rows =
    two('<span class="cp-truncate">Frieren</span>', "<small>TV, 2023</small>") +
    two('<code class="cp-mono">Frieren.S01E04.en.ass</code>', "<small>48 KB</small>") +
    two(
      "<span>Household</span>",
      '<span class="cp-meta"><span class="cp-icon"></span>3 people</span>',
    ) +
    two(
      "<span>Mushishi</span>",
      '<small hidden>TV, 2005</small><small class="cp-kept">Kept</small>',
    );
  const space = (
    build('<div style="block-size: var(--cp-space-1)"></div>').firstElementChild as Element
  ).getBoundingClientRect().height;
  for (const density of ["compact", "", "tall"]) {
    const el = build(`<ul class="cp-list" data-density="${density}">${rows}</ul>`);
    const all = [...el.querySelectorAll<HTMLElement>(".cp-list-row")];
    // A mono title, a meta line or a badge: every two-line row one height.
    const tall = all.map((r) => r.getBoundingClientRect().height);
    expect(Math.max(...tall) - Math.min(...tall), `${TIER} ${density} heights`).toBeLessThan(0.01);
    for (const [i, r] of all.entries()) {
      const [title, sub] = [...r.querySelectorAll(".cp-cell-stack > :not([hidden])")] as [
        Element,
        Element,
      ];
      const t = lineMetrics(title);
      const s = lineMetrics(sub);
      const box = r.getBoundingClientRect();
      const at = `${TIER} ${density || "regular"} row ${String(i)}`;
      expect(s.baseline - s.cap - t.baseline, `${at} gap`).toBeCloseTo(space, 0);
      const above = t.baseline - t.cap - box.top;
      const below = box.bottom - s.baseline;
      expect(
        Math.abs(above - below),
        `${at} above ${String(above)} below ${String(below)}`,
      ).toBeLessThanOrEqual(0.5);
      // Two of the row's lines 2px apart, whatever each line's font, and
      // in a compact list 50px, so each line's press areas keep 24px.
      const cs = getComputedStyle(r);
      const end = (r.querySelector('[data-part="end"]') as Element).getBoundingClientRect().height;
      const lh = parseFloat(
        getComputedStyle(r.querySelector(".cp-cell-stack") as Element).lineHeight,
      );
      const budget = Math.max(
        parseFloat(cs.minBlockSize),
        parseFloat(cs.paddingTop) +
          parseFloat(cs.paddingBottom) +
          Math.max(2 * lh + 2, density === "compact" ? 50 : 0, end),
      );
      expect(box.height, `${at} height`).toBeCloseTo(budget, 1);
    }
  }
});

it(`leaves a row whose second line is hidden at one line's height under a ${TIER} pointer, its title untrimmed`, () => {
  for (const density of ["compact", "", "tall"]) {
    const row = (lines: string) =>
      `<li><a class="cp-list-row" href="#l"><span class="cp-icon"></span><span class="cp-cell-stack"><span class="cp-truncate">Frieren</span>${lines}</span><span data-part="end"><time>4 min ago</time></span></a></li>`;
    const el = build(
      `<ul class="cp-list" data-density="${density}">${row("")}${row("<small hidden>TV, 2023</small>")}</ul>`,
    );
    const [alone, hidden] = [...el.querySelectorAll<HTMLElement>(".cp-list-row")] as [
      HTMLElement,
      HTMLElement,
    ];
    const at = `${TIER} ${density || "regular"}`;
    expect(hidden.getBoundingClientRect().height, at).toBe(alone.getBoundingClientRect().height);
    const title = hidden.querySelector(".cp-truncate") as Element;
    expect(title.getBoundingClientRect().height, at).toBe(
      (alone.querySelector(".cp-truncate") as Element).getBoundingClientRect().height,
    );
  }
});

it(`holds a row with a selection box at the ${TIER} row height, as a row of text`, () => {
  const [rowH, hit] = coarse ? [48, 44] : [36, 24];
  const row = (select: string) => `<tr>${select}<td>Frieren</td><td data-col="num">1</td></tr>`;
  const box =
    '<td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select"></label></td>';
  const el = build(
    `<table class="cp-table"><tbody>${row(box)}${row(box)}</tbody></table>` +
      `<table class="cp-table"><tbody>${row("")}${row("")}</tbody></table>`,
  );
  const [picked, plain] = [...el.querySelectorAll("table")].map((t) =>
    [...t.rows].map((r) => r.getBoundingClientRect().height),
  ) as [number[], number[]];
  expect(picked, TIER).toEqual(plain);
  expect(plain[0], TIER).toBe(rowH);
  const label = (el.querySelector("label") as Element).getBoundingClientRect();
  expect(Math.min(label.width, label.height), TIER).toBeGreaterThanOrEqual(hit);
});

it(`sets a title cell's two lines a space apart under a ${TIER} pointer, centred beside its cover, the row's height unchanged`, () => {
  const cell = (tag: "td" | "th", title: string, line: string) =>
    `<tr><${tag}><div class="cp-title-cell"><span class="cp-cover" data-harmony="4"><span class="cp-icon" data-cp-icon="film"></span></span>` +
    `<div class="cp-cell-stack">${title}${line}</div></div></${tag}><td data-col="num">1</td></tr>`;
  const rows =
    cell("td", '<a href="#t">Perfect Blue</a>', '<span class="cp-meta">Film, 1997</span>') +
    cell("th", '<span class="cp-truncate">Mushishi</span>', "<small>TV, 2005</small>") +
    cell("td", "<span>Frieren</span>", "<small hidden>TV</small><small>TV, 2023</small>");
  const space = (
    build('<div style="block-size: var(--cp-space-1)"></div>').firstElementChild as Element
  ).getBoundingClientRect().height;
  const el = build(`<table class="cp-table"><tbody>${rows}</tbody></table>`);
  for (const [i, box] of [...el.querySelectorAll(".cp-title-cell")].entries()) {
    const [title, sub] = [...box.querySelectorAll(".cp-cell-stack > :not([hidden])")] as [
      Element,
      Element,
    ];
    const t = lineMetrics(title);
    const s = lineMetrics(sub);
    const at = `${TIER} row ${String(i)}`;
    expect(s.baseline - s.cap - t.baseline, `${at} gap`).toBeCloseTo(space, 0);
    const r = box.getBoundingClientRect();
    const above = t.baseline - t.cap - r.top;
    const below = r.bottom - s.baseline;
    expect(
      Math.abs(above - below),
      `${at} above ${String(above)} below ${String(below)}`,
    ).toBeLessThanOrEqual(0.5);
    const cover = (box.querySelector(".cp-cover") as Element).getBoundingClientRect().height;
    expect(r.height, `${at} height`).toBeCloseTo(cover, 1);
  }
});

it.each([1440, 390])(
  `cuts a title cell's long title and its line to one line each with an ellipsis at %ipx under a ${TIER} pointer, a space apart, the row its cover's height`,
  async (width) => {
    await page.viewport(width, 900);
    onTestFinished(async () => {
      await page.viewport(1280, 720);
    });
    const long = "Frieren: Beyond Journey's End, the long road after the hero's party ".repeat(4);
    const cell = (title: string, line: string) =>
      `<tr><td><div class="cp-title-cell"><span class="cp-cover" data-harmony="4"><span class="cp-icon" data-cp-icon="tv"></span></span>` +
      `<div class="cp-cell-stack"><a href="#t">${title}</a><span class="cp-meta">${line}</span></div></div></td><td data-col="num">1</td></tr>`;
    const el = build(
      `<div class="cp-panel" data-flush><table class="cp-table"><tbody>${cell("Mushishi", "TV")}${cell(long, long)}</tbody></table></div>`,
    );
    const space = (
      build('<div style="block-size: var(--cp-space-1)"></div>').firstElementChild as Element
    ).getBoundingClientRect().height;
    const [short, cut] = [...el.querySelectorAll("tbody tr")] as [HTMLElement, HTMLElement];
    const lines = (r: HTMLElement) =>
      [...r.querySelectorAll(".cp-cell-stack > *")] as [HTMLElement, HTMLElement];
    const at = `${String(width)} ${TIER}`;
    const shortLines = lines(short);
    for (const [i, line] of lines(cut).entries()) {
      const cs = getComputedStyle(line);
      expect(
        [cs.textOverflow, line.scrollWidth > line.clientWidth],
        `${at} line ${String(i)}`,
      ).toEqual(["ellipsis", true]);
      expect(line.getBoundingClientRect().height, `${at} line ${String(i)} height`).toBeCloseTo(
        (shortLines[i] as Element).getBoundingClientRect().height,
        1,
      );
    }
    const cover = (cut.querySelector(".cp-cover") as Element).getBoundingClientRect().height;
    for (const r of [short, cut]) {
      const [title, sub] = lines(r);
      const t = lineMetrics(title);
      const s = lineMetrics(sub);
      expect(s.baseline - s.cap - t.baseline, `${at} gap`).toBeCloseTo(space, 0);
      expect(
        (r.querySelector(".cp-title-cell") as Element).getBoundingClientRect().height,
        `${at} row`,
      ).toBeCloseTo(cover, 1);
    }
  },
);

const titleCell = (title: string, line: string) =>
  `<table class="cp-table"><tbody><tr><td><div class="cp-title-cell"><span class="cp-cover" data-harmony="4"><span class="cp-icon" data-cp-icon="film"></span></span>` +
  `<div class="cp-cell-stack">${title}${line}</div></div></td></tr></tbody></table>`;
const listRow = (title: string, line: string) =>
  `<ul class="cp-list" style="inline-size: 20rem"><li><div class="cp-list-row"><span class="cp-cell-stack">${title}${line}</span></div></li></ul>`;
const underlined =
  titleCell('<a href="#t">Perfect Blue</a>', '<span class="cp-meta">OVA, 1997</span>') +
  titleCell('<a class="cp-truncate" href="#t">Mushishi</a>', "<small>TV, 2005</small>") +
  listRow('<a href="#t">Frieren</a>', "<small>TV, 2023</small>") +
  listRow('<a class="cp-mono" href="#t">Perfect Blue</a>', '<span class="cp-meta">TV, 2005</span>');
const states: readonly (readonly [string, string, (link: HTMLElement) => Promise<void>])[] = [
  ["hovered", ":hover", (link) => userEvent.hover(link)],
  [
    "focused",
    ":focus-visible",
    async (link) => {
      await userEvent.unhover(link);
      link.focus({ focusVisible: true } as FocusOptions);
    },
  ],
];
// One test per state: each stack takes a pointer move and a screenshot,
// and on a loaded host eight of them outlast one test's limit.
for (const [state, pseudo, enter] of states) {
  it(`keeps a two-line title link's underline 1.5px clear of the line under it, ${state}, under a ${TIER} pointer`, async () => {
    const el = build(underlined);
    for (const [i, stack] of [...el.querySelectorAll(".cp-cell-stack")].entries()) {
      const [link, sub] = [...stack.children] as [HTMLElement, HTMLElement];
      const s = lineMetrics(sub);
      const capTop = s.baseline - s.cap;
      // The text is unpainted and the underline drawn solid, so the
      // underline is the stack's only ink, in whichever state.
      for (const line of [link, sub]) {
        line.style.setProperty("-webkit-text-fill-color", "transparent");
      }
      link.style.textDecorationColor = "rgb(255, 0, 0)";
      link.style.outlineStyle = "none";
      await enter(link);
      expect(link.matches(pseudo), `stack ${String(i)} ${pseudo}`).toBe(true);
      const bottom = await inkBottom(stack);
      const at = `stack ${String(i)} underline ${String(bottom)} caps ${String(capTop)}`;
      expect(bottom, at).not.toBeNull();
      expect(capTop - (bottom ?? Infinity), at).toBeGreaterThanOrEqual(1.5);
    }
  });
}
