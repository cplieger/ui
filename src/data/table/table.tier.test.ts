import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { TIER } from "../../core/test-helpers/tier.js";
import { build, useSystemSheet } from "../../system/test-helpers/css.js";
import { drawMarks, LINE_MARKS, reachIntoOtherLine } from "../../system/test-helpers/marks.js";
import { markKept } from "../list-row/list-row.js";
import { skeletonRow, skeletonRows } from "./table.js";
import { HEAD } from "./test-helpers/markup.js";

useSystemSheet();

afterEach(() => {
  document.body.replaceChildren();
});

describe("skeletonRow", () => {
  afterEach(async () => {
    await page.viewport(1280, 720);
  });

  const row = (title: string, meta: string) =>
    `<tr><td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select ${title}"></label></td>` +
    `<td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">${title}</a><span class="cp-meta">${meta}</span></div></div></td>` +
    '<td data-priority="mid"><span class="cp-chip">Not the best</span></td><td data-col="num" data-priority="low">33.0 GB</td>' +
    `<td data-col="actions"><div class="cp-toolbar"><button class="cp-button" data-size="sm" type="button" aria-label="Grab ${title}"><span class="cp-icon" aria-hidden="true"></span><span class="cp-roll">Grab</span></button>` +
    `<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="More for ${title}"><span class="cp-icon" aria-hidden="true"></span></button></div></td></tr>`;
  const ROWS =
    row("Delicious in Dungeon", "TV, 2024, 24 episodes") +
    row(
      "Frieren: Beyond Journey's End, the long road after the hero's party",
      "TV, 2023, 28 episodes",
    ) +
    row("Mushishi", "TV, 2005, 26 episodes") +
    row("Ping Pong the Animation", "TV, 2014, 11 episodes");
  const table = (attrs: string, body: string) => {
    const el = build(
      `<div class="cp-panel" data-flush><table class="cp-table" ${attrs}>${HEAD}<tbody>${body}</tbody></table></div>`,
    );
    return el.querySelector("table") as HTMLTableElement;
  };
  // The kept line shows its time, so a fixed time of day gives it the same
  // text in every run.
  const asOfTen = () => ({ from: new Date().setHours(10, 0, 0, 0), reason: "Sonarr walk partial" });
  // To an eighth of a pixel: the engine lays out in 64ths, and a line of 13 px
  // text is no whole number of them.
  const heights = (t: HTMLTableElement) =>
    [...(t.tBodies[0]?.rows ?? [])].map(
      (r) => Math.round(r.getBoundingClientRect().height * 8) / 8,
    );
  const shown = (r: HTMLTableRowElement) =>
    [...r.cells].map((c) => getComputedStyle(c).display !== "none");
  // A loaded row out of the document gives the shapes alone, never its
  // drawn height.
  const loading = (t: HTMLTableElement) => {
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const bones = skeletonRow(t, body.rows[0]?.cloneNode(true) as HTMLTableRowElement);
    body.replaceChildren(...[...body.rows].map(() => bones.cloneNode(true)));
  };

  it.each([1440, 390])(
    `keeps every row and the table one height while loading, inside its panel, at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const t = table("", ROWS);
      const panel = t.parentElement as HTMLElement;
      const before = {
        rows: heights(t),
        block: t.getBoundingClientRect().height,
        cells: shown(t.tBodies[0]?.rows[0] as HTMLTableRowElement),
      };
      expect(t.getBoundingClientRect().width).toBeLessThanOrEqual(panel.clientWidth + 0.5);
      for (const stack of t.querySelectorAll(".cp-title-cell > .cp-cell-stack")) {
        expect(stack.getBoundingClientRect().width).toBeGreaterThan(60);
      }
      // Every row but the last carries its line, so all but the last are one height.
      const lined = before.rows.slice(0, -1);
      expect(Math.max(...lined) - Math.min(...lined)).toBeLessThan(0.01);
      loading(t);
      expect(heights(t)).toEqual(before.rows);
      expect(t.getBoundingClientRect().height).toBe(before.block);
      expect(t.getBoundingClientRect().width).toBeLessThanOrEqual(panel.clientWidth + 0.5);
      expect(shown(t.tBodies[0]?.rows[0] as HTMLTableRowElement)).toEqual(before.cells);
    },
  );

  it(`keeps a title cell with no cover one height loading and loaded under a ${TIER} pointer`, () => {
    const bare = ROWS.replaceAll('<span class="cp-cover" aria-hidden="true"></span>', "");
    const t = table("", bare + bare);
    const before = heights(t);
    loading(t);
    expect(heights(t)).toEqual(before);
  });

  // A cell's lines in a plain stack and in a title cell with no cover, in
  // the gallery's fonts: a title, then a .cp-meta and a small.
  const LINES = [
    '<a href="#t">Mushishi</a>',
    '<strong>[Arid] Frieren S01E04</strong><span class="cp-meta">1080p, 1.4 GB</span>',
    '<a href="#t">Mushishi</a><span class="cp-meta">Sonarr, TV, 2005</span><small>Checked 4 minutes ago</small>',
  ];
  const SHAPES = [
    ["a stack of one line", 1, `<div class="cp-cell-stack">${LINES[0]}</div>`],
    ["a stack of two lines", 2, `<div class="cp-cell-stack">${LINES[1]}</div>`],
    ["a stack of three lines", 3, `<div class="cp-cell-stack">${LINES[2]}</div>`],
    [
      "a stack of bare text over a muted line",
      2,
      '<div class="cp-cell-stack">Mushishi<small>TV, 2005, 26 episodes</small></div>',
    ],
    [
      "a title cell of bare text over a muted line",
      2,
      '<div class="cp-title-cell"><div class="cp-cell-stack">Mushishi<small>TV, 2005</small></div></div>',
    ],
    [
      "a title cell of one line",
      1,
      `<div class="cp-title-cell"><div class="cp-cell-stack">${LINES[0]}</div></div>`,
    ],
    [
      "a title cell of three lines",
      3,
      `<div class="cp-title-cell"><div class="cp-cell-stack">${LINES[2]}</div></div>`,
    ],
    ["a cell holding a chip", 1, '<span class="cp-chip" data-tone="success">Best</span>'],
  ] as const;
  it.each(
    SHAPES.flatMap(([name, lines, cell]) =>
      [1440, 390].map((width) => [name, width, lines, cell] as const),
    ),
  )(
    `keeps a row of %s one height loading and loaded at %ipx under a ${TIER} pointer`,
    async (_name, width, lines, cell) => {
      await page.viewport(width, 900);
      const tr = `<tr><td>${cell}</td><td data-col="num">33.0 GB</td></tr>`;
      const t = build(
        '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th>' +
          `<th data-col="num">Size</th></tr></thead><tbody>${tr.repeat(3)}</tbody></table></div>`,
      ).querySelector("table") as HTMLTableElement;
      const before = heights(t);
      loading(t);
      expect(t.tBodies[0]?.rows[0]?.cells[0]?.querySelectorAll(".cp-skeleton")).toHaveLength(lines);
      expect(heights(t)).toEqual(before);
    },
  );

  // A stack's line holding any inline element keeps a line's height, in a
  // plain stack and a title cell, trimmed to two lines or not.
  const STACKS = [
    [
      "a stack of two lines",
      (a: string, b: string) =>
        `<div class="cp-cell-stack"><strong>Frieren ${a}</strong><span class="cp-meta">Nyaa, 1.4 GB ${b}</span></div>`,
    ],
    [
      "a stack of three lines",
      (a: string, b: string) =>
        `<div class="cp-cell-stack"><strong>Frieren ${a}</strong><span class="cp-meta">Nyaa ${b}</span><small>Checked 4 minutes ago</small></div>`,
    ],
    [
      "a title cell of two lines",
      (a: string, b: string) =>
        `<div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t">Frieren ${a}</a><span class="cp-meta">TV ${b}</span></div></div>`,
    ],
    [
      "a title cell of three lines",
      (a: string, b: string) =>
        `<div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t">Frieren ${a}</a><span class="cp-meta">TV ${b}</span><small>Checked</small></div></div>`,
    ],
  ] as const;
  const marked = (cell: string): HTMLTableElement => {
    const tr = `<tr><td>${cell}</td><td data-col="num">33.0 GB</td></tr>`;
    const t = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th>' +
        `<th data-col="num">Size</th></tr></thead><tbody>${tr.repeat(2)}</tbody></table></div>`,
    ).querySelector("table") as HTMLTableElement;
    drawMarks(t);
    return t;
  };
  it.each(
    STACKS.flatMap(([name, stack]) => [1440, 390].map((width) => [name, width, stack] as const)),
  )(
    `keeps a row of %s one height loading and loaded whatever mark a line holds, at %ipx under a ${TIER} pointer`,
    async (_name, width, stack) => {
      await page.viewport(width, 900);
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        for (const [line, cell] of [
          ["first", stack(html, "")],
          ["second", stack("", html)],
        ] as const) {
          const t = marked(cell);
          const before = heights(t);
          loading(t);
          const after = heights(t);
          if (after.some((h, i) => h !== before[i])) {
            off.push(
              `${mark} in the ${line} line: ${String(before)} loaded, ${String(after)} loading`,
            );
          }
          t.closest(".cp-panel")?.remove();
        }
      }
      expect(off).toEqual([]);
    },
  );

  // A cluster's items are flex items, which a line's text alignment does
  // not reach.
  it.each([1440, 390])(
    `keeps a row whose line holds a cluster of marks one height loading and loaded at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        const t = marked(
          `<div class="cp-cell-stack"><strong>Frieren</strong><span class="cp-meta"><span class="cp-cluster" data-gap="tight">${html}${html}</span></span></div>`,
        );
        const before = heights(t);
        loading(t);
        if (heights(t).some((h, i) => h !== before[i])) {
          off.push(`${mark}: ${String(before)} loaded, ${String(heights(t))} loading`);
        }
        t.closest(".cp-panel")?.remove();
      }
      expect(off).toEqual([]);
    },
  );

  it.each([1440, 390])(
    `draws no mark of a two-line title cell over its other line, at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const [, stack] = STACKS[2];
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        for (const [line, cell] of [
          ["first", stack(html, "")],
          ["second", stack("", html)],
          ["each", stack(html, html)],
        ] as const) {
          const t = marked(
            cell.replace(
              '<div class="cp-title-cell">',
              '<div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span>',
            ),
          );
          const reach = reachIntoOtherLine(t.querySelector(".cp-cell-stack") as Element);
          if (reach.some((px) => px > 0.01)) {
            off.push(`${mark} in the ${line} line reaches ${String(reach)}px`);
          }
          t.closest(".cp-panel")?.remove();
        }
      }
      expect(off).toEqual([]);
    },
  );

  it.each([1440, 390])(
    `draws every mark inside its line in a stack of three lines, at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const off: string[] = [];
      for (const [name, stack] of [STACKS[1], STACKS[3]]) {
        for (const [mark, html] of LINE_MARKS) {
          for (const [line, cell] of [
            ["first", stack(html, "")],
            ["second", stack("", html)],
          ] as const) {
            const t = marked(cell);
            const lines = [...(t.querySelector(".cp-cell-stack")?.children ?? [])];
            for (const el of lines.flatMap((l) => [...l.querySelectorAll("*")])) {
              const own = el.closest(".cp-cell-stack > *")?.getBoundingClientRect();
              const box = el.getBoundingClientRect();
              // WebKit sets a line-tall mark up to a sixteenth of a pixel off its line.
              if (own && (box.top < own.top - 1 / 16 || box.bottom > own.bottom + 1 / 16)) {
                off.push(
                  `${mark} in ${name}'s ${line} line: ${box.top}-${box.bottom} past ${own.top}-${own.bottom}`,
                );
              }
            }
            t.closest(".cp-panel")?.remove();
          }
        }
      }
      expect(off).toEqual([]);
    },
  );

  // A trimmed title-cell line's clip padding holds its marks, so a chip
  // shows whole: a press at its edge lands on it.
  it(`shows a chip in a title cell's line whole, its edges under a press, under a ${TIER} pointer`, () => {
    for (const [, stack] of STACKS.slice(2)) {
      const t = marked(stack("", '<span class="cp-chip" data-tone="success">Best</span>'));
      const chip = t.querySelector(".cp-chip") as HTMLElement;
      const box = chip.getBoundingClientRect();
      const x = box.left + box.width / 2;
      // Under a finger the title link's press covers the cell, chip included.
      const top = TIER === "coarse" ? chip.closest("td")?.querySelector("a") : chip;
      expect(document.elementsFromPoint(x, box.top + 0.5)).toContain(chip);
      expect(document.elementsFromPoint(x, box.bottom - 0.5)).toContain(chip);
      expect(document.elementFromPoint(x, box.top + 0.5)?.closest("a, .cp-chip")).toBe(top);
      expect(document.elementFromPoint(x, box.bottom - 0.5)?.closest("a, .cp-chip")).toBe(top);
      t.closest(".cp-panel")?.remove();
    }
  });

  // markKept hides a stack's small and .cp-meta lines and adds its own, so
  // a title over a span, a .cp-meta and a small shows three lines kept.
  it.each([1440, 390])(
    `draws a bar per shown line of a kept row, one height with it, at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const stack =
        '<div class="cp-cell-stack"><strong>[Arid] Frieren S01E04</strong><span>Nyaa</span>' +
        '<span class="cp-meta">1080p, 1.4 GB</span><small>Checked 4 minutes ago</small></div>';
      const t = build(
        '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th>' +
          `<th data-col="num">Size</th></tr></thead><tbody><tr><td>${stack}</td><td data-col="num">33.0 GB</td></tr></tbody></table></div>`,
      ).querySelector("table") as HTMLTableElement;
      const kept = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      markKept(kept, asOfTen());
      const before = heights(t);
      const bones = skeletonRow(t, kept.cloneNode(true) as HTMLTableRowElement);
      expect(bones.cells[0]?.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(3);
      t.tBodies[0]?.replaceChildren(bones);
      expect(heights(t)).toEqual(before);
    },
  );

  // A table shares out its leftover width in layout units, 1/64 px in
  // WebKit, and on some hosts adding the kept line moves a control column's
  // edge by one unit. The control keeps each side edge to within that unit,
  // and the other sides named exactly.
  const expectSameBox = (got: DOMRect, was: DOMRect, exact: readonly ("top" | "height")[]) => {
    for (const edge of ["left", "right"] as const) {
      expect(Math.abs(got[edge] - was[edge]), edge).toBeLessThanOrEqual(1 / 64);
    }
    for (const side of exact) {
      expect(got[side], side).toBe(was[side]);
    }
  };

  // A kept row with no stack takes one round its first cell that is not a
  // control column, the kept line under its title: a select or expand
  // cell keeps its control's box, and the row its loading row's height.
  const STACKLESS = [
    ["text", "<th>Title</th>", "<td>Mushishi</td>"],
    [
      "a selection box",
      '<th data-col="select"></th><th>Title</th>',
      '<td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select Mushishi"></label></td><td>Mushishi</td>',
    ],
    [
      "an expand button",
      '<th data-col="expand"></th><th>Title</th>',
      '<td data-col="expand"><button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-expanded="false" aria-label="Why Mushishi ranks first"><span class="cp-icon" data-cp-icon="chevron-right" aria-hidden="true"></span></button></td><td>Mushishi</td>',
    ],
    [
      "a link led by a glyph",
      "<th>Title</th>",
      '<td><a href="#t"><span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span>Mushishi</a></td>',
    ],
  ] as const;
  it.each(
    STACKLESS.flatMap(([name, head, cells]) =>
      [1440, 390].map((width) => [name, width, head, cells] as const),
    ),
  )(
    `puts a stackless kept row's line under the title after %s, its parts in place, one height loading and loaded at %ipx under a ${TIER} pointer`,
    async (_name, width, head, cells) => {
      await page.viewport(width, 900);
      const t = build(
        `<div class="cp-panel" data-flush><table class="cp-table"><thead><tr>${head}` +
          `<th data-col="num">Size</th></tr></thead><tbody><tr>${cells}<td data-col="num">33.0 GB</td></tr></tbody></table></div>`,
      ).querySelector("table") as HTMLTableElement;
      const kept = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const first = kept.cells[0] as HTMLTableCellElement;
      const part = first.firstElementChild ?? first;
      const control = first.hasAttribute("data-col");
      const box = part.getBoundingClientRect();
      const markup = kept.innerHTML;
      markKept(kept, asOfTen());
      if (control) {
        expectSameBox(part.getBoundingClientRect(), box, ["height"]);
      }
      expect(kept.hasAttribute("data-kept")).toBe(true);
      const title = [...kept.cells].find((c) => !c.hasAttribute("data-col")) as Element;
      const line = title.querySelector(":scope > .cp-cell-stack > .cp-kept") as HTMLElement;
      expect(line.textContent).toMatch(/: Sonarr walk partial$/);
      expect(line.checkVisibility()).toBe(true);
      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        (line.previousElementSibling as Element).getBoundingClientRect().bottom,
      );
      const ink = document.createElement("span");
      ink.style.color = "var(--cp-ink-muted)";
      t.after(ink);
      expect(getComputedStyle(kept.cells[kept.cells.length - 1] as Element).color).toBe(
        getComputedStyle(ink).color,
      );
      // The kept line wraps in a phone's width, which the row laid out
      // gives its skeleton.
      const loaded = heights(t);
      const bones = skeletonRow(t, kept);
      expect(bones.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(2);
      t.tBodies[0]?.replaceChildren(bones);
      expect(heights(t)).toEqual(loaded);
      t.tBodies[0]?.replaceChildren(kept);
      markKept(kept, null);
      expect(kept.innerHTML).toBe(markup);
    },
  );

  // A kept row with a stack in a cell after a selection box takes the
  // kept line in that stack, its first.
  it.each([1440, 390])(
    `puts a kept row's line in its first stack, past a selection box, one height with its loading row, at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const t = table("", ROWS);
      const kept = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const label = kept.querySelector('[data-col="select"] > label') as HTMLElement;
      const box = label.getBoundingClientRect();
      markKept(kept, asOfTen());
      expectSameBox(label.getBoundingClientRect(), box, ["top", "height"]);
      expect(kept.querySelector(".cp-title-cell > .cp-cell-stack > .cp-kept")).not.toBeNull();
      expect(kept.cells[0]?.querySelector(".cp-kept")).toBeNull();
      const before = heights(t);
      const bones = skeletonRow(t, kept.cloneNode(true) as HTMLTableRowElement);
      t.tBodies[0]?.replaceChildren(bones, ...[...(t.tBodies[0]?.rows ?? [])].slice(1));
      expect(heights(t)).toEqual(before);
    },
  );

  it("keeps a narrow row's actions to their icons, named as before", async () => {
    await page.viewport(390, 900);
    const t = table("", ROWS);
    const grab = t.querySelector<HTMLElement>('[data-col="actions"] .cp-button') as HTMLElement;
    expect(getComputedStyle(grab.querySelector(".cp-roll") as Element).display).toBe("none");
    expect(grab.getAttribute("aria-label")).toBe("Grab Delicious in Dungeon");
    await page.viewport(1280, 720);
    expect(getComputedStyle(grab.querySelector(".cp-roll") as Element).display).not.toBe("none");
  });

  // An action whose icons are all parts its state shows, or hidden, keeps
  // its words narrow: without them it would be a blank button.
  it.each([
    [
      "a confirming button with only a busy spinner",
      'data-cp-confirm="glide"',
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>',
    ],
    [
      "a button with a busy and a done part",
      "",
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-icon" data-cp-icon="check" data-part="done" aria-hidden="true"></span>',
    ],
    [
      "a button whose icon is hidden",
      "",
      '<span class="cp-icon" data-cp-icon="download" aria-hidden="true" hidden></span>',
    ],
  ])("keeps the words of %s in a narrow row, and its press", async (_, attrs, icons) => {
    await page.viewport(390, 900);
    const t = table("", ROWS);
    const cell = t.tBodies[0]?.rows[0]?.querySelector(
      '[data-col="actions"] .cp-toolbar',
    ) as HTMLElement;
    cell.insertAdjacentHTML(
      "afterbegin",
      `<button class="cp-button" data-size="sm" type="button" aria-label="Retry Delicious in Dungeon" ${attrs}>${icons}<span class="cp-roll">Retry</span></button>`,
    );
    const retry = cell.firstElementChild as HTMLElement;
    const grab = retry.nextElementSibling as HTMLElement;
    const scale = (b: Element) => getComputedStyle(b).getPropertyValue("--cp-press-scale").trim();
    expect(getComputedStyle(retry.querySelector(".cp-roll") as Element).display).not.toBe("none");
    expect(retry.getBoundingClientRect().width).toBeGreaterThan(grab.getBoundingClientRect().width);
    expect(scale(retry)).toBe(scale(document.documentElement));
    expect(scale(grab)).toBe("1");
  });

  it("takes each cell's head attributes and the loaded cells' shapes", () => {
    const bones = skeletonRow(table("", ROWS));
    expect([...bones.cells].map((c) => [c.dataset["col"], c.dataset["priority"]])).toEqual([
      ["select", undefined],
      [undefined, undefined],
      [undefined, "mid"],
      ["num", "low"],
      ["actions", undefined],
    ]);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    expect(bones.cells[2]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
    expect([bones.hasAttribute("data-skeleton"), bones.getAttribute("aria-hidden")]).toEqual([
      true,
      "true",
    ]);
  });

  it("takes the head row nearest the body, and each column's loaded cell past a colspan", () => {
    const t = document.createElement("table");
    t.className = "cp-table";
    t.innerHTML =
      '<thead><tr><th colspan="2">Release</th><th data-col="num">Size</th></tr>' +
      '<tr><th data-col="select">Pick</th><th>Title</th><th data-col="num" data-priority="low">GB</th></tr></thead>' +
      '<tbody><tr><td colspan="2"><div class="cp-cell-stack"><span>Frieren</span><span>TV</span></div></td><td data-col="num">33.0</td></tr></tbody>';
    build("").append(t);
    const bones = skeletonRow(t);
    expect(
      [...bones.cells].map((c) => [c.colSpan, c.dataset["col"], c.dataset["priority"]]),
    ).toEqual([
      [2, undefined, undefined],
      [1, "num", "low"],
    ]);
    expect(bones.cells[0]?.querySelector(":scope > .cp-cell-stack")).not.toBeNull();
    expect(bones.cells[1]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
  });

  it("keeps each body cell's shape under a head cell spanning them", () => {
    const t = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th colspan="2">Release</th></tr></thead><tbody>' +
        '<tr><td>Frieren</td><td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span>' +
        '<div class="cp-cell-stack"><a href="#t">S01E04</a><span class="cp-meta">TV</span></div></div></td></tr></tbody></table></div>',
    ).querySelector("table") as HTMLTableElement;
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const before = heights(t);
    const bones = skeletonRow(t, body.rows[0]?.cloneNode(true) as HTMLTableRowElement);
    expect(bones.cells).toHaveLength(2);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    body.replaceChildren(bones);
    expect(heights(t)).toEqual(before);
  });

  it("gives a headless table's first cell the cover data-row=media names", () => {
    const loaded = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><tbody><tr><td><div class="cp-title-cell">' +
        '<span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">Frieren</a>' +
        '<span class="cp-meta">TV</span></div></div></td></tr></tbody></table></div>',
    ).querySelector("table") as HTMLTableElement;
    const t = build(
      '<div class="cp-panel" data-flush><table class="cp-table" data-row="media"><tbody></tbody></table></div>',
    ).querySelector("table") as HTMLTableElement;
    const bones = skeletonRow(t);
    expect(bones.cells[0]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    t.tBodies[0]?.append(bones);
    expect(heights(t)).toEqual(heights(loaded));
  });

  it(`keeps the library page's table one height loading row by row at 390px under a ${TIER} pointer`, async () => {
    await page.viewport(390, 900);
    const html = await (
      await fetch(new URL("../../../docs/system/library.html", import.meta.url))
    ).text();
    const shipped = new DOMParser()
      .parseFromString(html, "text/html")
      .querySelector("table.cp-table") as HTMLTableElement;
    const t = build(`<div class="cp-panel" data-flush>${shipped.outerHTML}</div>`).querySelector(
      "table",
    ) as HTMLTableElement;
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const before = { rows: heights(t), block: t.getBoundingClientRect().height };
    body.replaceChildren(...[...body.rows].map((r) => skeletonRow(t, r)));
    expect(heights(t)).toEqual(before.rows);
    expect(t.getBoundingClientRect().height).toBe(before.block);
  });

  // Each visible head cell's start and end edges, so a column that takes
  // another's width shows though the table's outer box holds.
  const edges = (t: HTMLTableElement) =>
    [...(t.tHead?.rows[0]?.cells ?? [])]
      .filter((th) => getComputedStyle(th).display !== "none")
      .map((th) => {
        const { left, right } = th.getBoundingClientRect();
        return [left, right];
      });
  it.each([1440, 390])(
    `keeps the gallery table's column edges loading and loaded at %ipx under a ${TIER} pointer`,
    async (width) => {
      await page.viewport(width, 900);
      const html = await (
        await fetch(new URL("../../../gallery/pages/data.html", import.meta.url))
      ).text();
      const shipped = new DOMParser()
        .parseFromString(html, "text/html")
        .querySelector("table#g-table") as HTMLTableElement;
      const t = build(`<div class="cp-panel" data-flush>${shipped.outerHTML}</div>`).querySelector(
        "table",
      ) as HTMLTableElement;
      const body = t.tBodies[0] as HTMLTableSectionElement;
      const rows = [...body.rows];
      const before = edges(t);
      expect(before.length).toBeGreaterThan(2);
      const bones = rows.map((r) => skeletonRow(t, r));
      body.replaceChildren(...bones);
      expect(edges(t)).toEqual(before);
      body.replaceChildren(...rows);
      expect(edges(t)).toEqual(before);
    },
  );

  it("places a head cell spanning down from a row above in its column", () => {
    const t = document.createElement("table");
    t.className = "cp-table";
    t.innerHTML =
      '<thead><tr><th rowspan="2" data-col="select">Pick</th><th colspan="2">Release</th>' +
      '<th rowspan="2" data-col="num" data-priority="low">Size</th></tr>' +
      '<tr><th>Title</th><th data-priority="mid">Verdict</th></tr></thead>' +
      '<tbody><tr><td data-col="select">x</td>' +
      '<td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">Frieren</a><span class="cp-meta">TV</span></div></div></td>' +
      '<td data-priority="mid">Not the best</td><td data-col="num">33.0</td></tr></tbody>';
    build("").append(t);
    const bones = skeletonRow(t);
    expect([...bones.cells].map((c) => [c.dataset["col"], c.dataset["priority"]])).toEqual([
      ["select", undefined],
      [undefined, undefined],
      [undefined, "mid"],
      ["num", "low"],
    ]);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    expect(bones.cells[2]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
    expect(bones.cells[3]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
  });

  it("drops the loaded row's column widths once its panel narrows from 960px to 390px", async () => {
    await page.viewport(960, 900);
    const t = table("", ROWS);
    const panel = t.parentElement as HTMLElement;
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const bones = skeletonRow(t);
    body.replaceChildren(...[...body.rows].map(() => bones.cloneNode(true)));
    await page.viewport(390, 900);
    await vi.waitFor(() => {
      for (const r of body.rows) {
        expect(r.style.blockSize).toBe("");
        for (const c of r.cells) {
          expect(c.style.minInlineSize).toBe("");
        }
      }
    });
    expect(t.getBoundingClientRect().width).toBeLessThanOrEqual(panel.clientWidth + 0.5);
  });

  it("drops a stored copy's column widths as it goes in once its panel narrowed from 960px to 390px", async () => {
    await page.viewport(960, 900);
    const t = table("", ROWS);
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const bones = skeletonRow(t);
    const late = [...body.rows].map(() => bones.cloneNode(true) as HTMLTableRowElement);
    body.rows[0]?.replaceWith(bones);
    expect(bones.style.blockSize).not.toBe("");
    await page.viewport(390, 900);
    await vi.waitFor(() => {
      expect(bones.style.blockSize).toBe("");
    });
    body.replaceChildren(...late);
    await Promise.resolve();
    for (const r of late) {
      expect(r.style.blockSize).toBe("");
      expect([...r.cells].map((c) => c.style.minInlineSize)).toEqual([...r.cells].map(() => ""));
    }
  });

  it("gives a row under a scaled panel the loaded row's height and cell widths", () => {
    const t = table("", ROWS);
    (t.parentElement as HTMLElement).style.transform = "scale(0.5)";
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const loaded = body.rows[1] as HTMLTableRowElement;
    const height = loaded.offsetHeight;
    const widths = [...loaded.cells].map((c) => c.offsetWidth);
    const bones = skeletonRow(t, loaded);
    loaded.replaceWith(bones);
    expect(bones.offsetHeight).toBeCloseTo(height, 0);
    [...bones.cells].forEach((c, i) => {
      expect(c.offsetWidth).toBeGreaterThanOrEqual((widths[i] ?? 0) - 1);
    });
  });

  it("keeps a body cell spanning two rows, and the next row's cell in its own column", async () => {
    await page.viewport(1280, 900);
    const t = table(
      "",
      '<tr><td rowspan="2" data-col="select">x</td><td>Frieren</td><td data-priority="mid">Fine</td><td data-col="num" data-priority="low">33.0</td><td data-col="actions">a</td></tr>' +
        "<tr><td>Mushishi</td><td>Fine</td><td>26.0</td><td>b</td></tr>",
    );
    (t.parentElement as HTMLElement).style.inlineSize = "50rem";
    const [first, second] = [...(t.tBodies[0]?.rows ?? [])] as HTMLTableRowElement[];
    const top = skeletonRow(t, first);
    const next = skeletonRow(t, second);
    expect(top.cells[0]?.rowSpan).toBe(2);
    expect([...next.cells].map((c) => [c.dataset["col"], c.dataset["priority"]])).toEqual([
      [undefined, undefined],
      [undefined, "mid"],
      ["num", "low"],
      ["actions", undefined],
    ]);
    second?.replaceWith(next);
    expect(getComputedStyle(next.cells[2] as Element).display).toBe("none");
  });

  // A stack's lines as the browser draws them: a child its style hides
  // draws none and joins the text either side, an out-of-flow child draws
  // none but splits it, and a display: contents child gives its own.
  const DRAWN_LINES = [
    [
      '<span>Fine</span><small style="display:none">a</small><small style="display:none">b</small>',
      1,
    ],
    ['<span>Fine</span><span style="position:absolute">x</span>', 1],
    ['<span style="display:contents"><span>Fine</span><small>2 of 3</small></span>', 2],
    ['Fine<small style="display:none">x</small> again', 1],
    ['Fine<span style="position:absolute">x</span>again', 2],
  ] as const;

  it.each(DRAWN_LINES)(
    "draws a bar per line a plain stack draws, at its loaded height: %s",
    (inner, lines) => {
      const t = table(
        "",
        `<tr><td data-col="select">x</td><td><div class="cp-cell-stack">${inner}</div></td><td data-priority="mid">Fine</td>` +
          '<td data-col="num" data-priority="low">1</td><td data-col="actions">a</td></tr>',
      );
      const loaded = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const height = loaded.getBoundingClientRect().height;
      const bones = skeletonRow(t, loaded);
      loaded.replaceWith(bones);
      expect(bones.cells[1]?.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(lines);
      expect(bones.getBoundingClientRect().height).toBeCloseTo(height, 1);
    },
  );

  it("keeps a title cell's bars untrimmed when a third line its style hides leaves the loaded stack untrimmed", () => {
    const t = table(
      "",
      '<tr><td data-col="select">x</td><td><div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t">Mushishi</a><small>TV, 2005</small>' +
        '<small style="display:none">26 episodes</small></div></div></td><td data-priority="mid">Fine</td>' +
        '<td data-col="num" data-priority="low">1</td><td data-col="actions">a</td></tr>',
    );
    const loaded = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
    const height = loaded.getBoundingClientRect().height;
    const bones = skeletonRow(t, loaded);
    loaded.replaceWith(bones);
    const stack = bones.cells[1]?.querySelector(".cp-cell-stack") as HTMLElement;
    expect([stack.childElementCount, stack.hasAttribute("data-cp-untrimmed")]).toEqual([2, true]);
    expect(bones.getBoundingClientRect().height).toBeCloseTo(height, 1);
  });

  // A stack or title cell its style hides, or its hidden attribute out of
  // the document, draws nothing, the lines under it included.
  const NO_BOX = [
    [
      '<div class="cp-cell-stack" style="display:none"><span>Fine</span><small>2 of 3</small></div>',
      true,
    ],
    [
      '<div class="cp-title-cell" style="display:none"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">Mushishi</a><small>TV</small></div></div>',
      true,
    ],
    ['<div class="cp-cell-stack" hidden><span>Fine</span><small>2 of 3</small></div>', false],
  ] as const;

  it.each(NO_BOX)(
    "draws no bar for a cell's stack or title cell that draws no box: %s",
    (inner, laidOut) => {
      const t = table(
        "",
        `<tr><td data-col="select">x</td><td>${inner}</td><td data-priority="mid">Fine</td>` +
          '<td data-col="num" data-priority="low">1</td><td data-col="actions">a</td></tr>',
      );
      const loaded = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const height = loaded.getBoundingClientRect().height;
      const bones = skeletonRow(
        t,
        laidOut ? loaded : (loaded.cloneNode(true) as HTMLTableRowElement),
      );
      loaded.replaceWith(bones);
      expect(bones.cells[1]?.querySelectorAll(".cp-skeleton")).toHaveLength(0);
      if (laidOut) {
        expect(bones.getBoundingClientRect().height).toBeCloseTo(height, 1);
      }
    },
  );

  it("gives skeletonRows the rows skeletonRow gives one at a time, a cell spanning down included", () => {
    const t = table(
      "",
      ROWS.replace('<td data-col="select">', '<td data-col="select" rowspan="2">').replace(
        /(<tr>.*?<\/tr><tr>)<td data-col="select">.*?<\/td>/,
        "$1",
      ),
    );
    const rows = [...(t.tBodies[0]?.rows ?? [])];
    expect(rows[1]?.cells).toHaveLength(4);
    expect(skeletonRows(t, rows).map((r) => r.outerHTML)).toEqual(
      rows.map((r) => skeletonRow(t, r).outerHTML),
    );
  });

  it("lays out a body of 10,000 rows with a cell spanning down once for skeletonRows", () => {
    const n = 10_000;
    const plain = '<tr><td data-col="select">x</td><td>t</td><td>v</td><td>1</td><td>a</td></tr>';
    const t = document.createElement("table");
    t.className = "cp-table";
    // Static test markup, never caller text.
    t.setHTMLUnsafe(
      `${HEAD}<tbody>${plain.repeat(n / 2)}` +
        '<tr><td data-col="select" rowspan="3">x</td><td>t</td><td>v</td><td>1</td><td>a</td></tr>' +
        "<tr><td>t</td><td>v</td><td>1</td><td>a</td></tr>".repeat(2) +
        `${plain.repeat(n / 2 - 3)}</tbody>`,
    );
    const rows = [...(t.tBodies[0]?.rows ?? [])];
    expect(rows).toHaveLength(n);
    // Each row's cells are read a few times, never once per row above it.
    const limit = 4 * n;
    const cells = Object.getOwnPropertyDescriptor(HTMLTableRowElement.prototype, "cells");
    const read = cells?.get;
    if (cells === undefined || read === undefined) {
      throw new Error("no cells getter");
    }
    let reads = 0;
    Object.defineProperty(HTMLTableRowElement.prototype, "cells", {
      configurable: true,
      get(this: HTMLTableRowElement) {
        reads += 1;
        if (reads > limit) {
          throw new Error(`more than ${String(limit)} reads of a row's cells`);
        }
        return read.call(this) as HTMLCollectionOf<HTMLTableCellElement>;
      },
    });
    let bones: HTMLTableRowElement[];
    try {
      bones = skeletonRows(t, rows);
    } finally {
      Object.defineProperty(HTMLTableRowElement.prototype, "cells", cells);
    }
    expect(bones).toHaveLength(n);
    // The rows under the spanning cell start a column in.
    const under = bones[n / 2 + 1] as HTMLTableRowElement;
    expect([...under.cells].map((c) => c.dataset["col"] ?? "")).toEqual(["", "", "num", "actions"]);
  });

  it("takes the shapes from a given row out of the document", () => {
    const t = table("", "");
    const loaded = table("", ROWS).tBodies[0]?.rows[0] as HTMLTableRowElement;
    loaded.remove();
    const bones = skeletonRow(t, loaded);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
  });

  it("reads the row's shape from data-row when the table has no rows yet", () => {
    const loaded = heights(table("", ROWS))[0];
    for (const [attrs, height] of [
      ['data-row="media"', loaded],
      ['data-row="4rem"', 64],
    ] as const) {
      const t = table(attrs, "");
      const body = t.tBodies[0] as HTMLTableSectionElement;
      body.append(skeletonRow(t), skeletonRow(t));
      expect(heights(t)[0]).toBeCloseTo(height ?? 0, 1);
    }
  });
});
