import { describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";
import { listRow, STACKS, status } from "./test-helpers/markup.js";

useSystemSheet();

const box = (el: Element) => el.getBoundingClientRect();

describe("the about line", () => {
  it(`inks a link in the accent under a mouse only, here under a ${TIER} pointer`, async () => {
    const link = q(build(status(800)), 'a[href="#source"]');
    await userEvent.hover(link);
    expect(getComputedStyle(link).color).toBe(
      resolved(TIER === "fine" ? "var(--cp-accent-ink)" : "var(--cp-ink-muted)"),
    );
    await userEvent.unhover(link);
  });

  it(`gives each link the ${TIER} pointer's ${String(TARGET)}px hit area height`, () => {
    const host = build(status(800));
    for (const link of host.querySelectorAll("a")) {
      expect(box(link).height).toBeGreaterThanOrEqual(TARGET);
    }
  });
});

/** How far a press reaches `a` from its centre, sampled every quarter pixel
 *  along each axis: [width, height]. */
function pressSize(a: HTMLElement): [number, number] {
  const b = a.getBoundingClientRect();
  const x = b.left + b.width / 2;
  const y = b.top + b.height / 2;
  const reach = (dx: number, dy: number): number => {
    let d = 0;
    while (
      d < 80 &&
      a.contains(document.elementFromPoint(x + dx * (d + 0.25), y + dy * (d + 0.25)))
    ) {
      d += 0.25;
    }
    return d;
  };
  return [reach(-1, 0) + reach(1, 0) + 0.25, reach(0, -1) + reach(0, 1) + 0.25];
}

it(`makes each link on a cell's muted lines a ${TIER} target of ${String(TARGET)}px`, () => {
  const host = build(
    '<div style="padding: 4rem"><div class="cp-cell-stack"><span>deploy</span><small><a href="#ci">Minted by ci</a></small><small><a href="#reached">By</a></small><small>Made in a signed-in session</small></div><p>Under the cell.</p></div>',
  );
  for (const a of host.querySelectorAll<HTMLElement>("small a")) {
    const [w, h] = pressSize(a);
    expect(w, a.textContent).toBeGreaterThanOrEqual(TARGET - 0.5);
    expect(h, a.textContent).toBeGreaterThanOrEqual(TARGET - 0.5);
  }
});

const GLYPH =
  '<button type="button" class="cp-info" data-cp-tip="Kept" data-cp-tip-toggle><span class="cp-visually-hidden">About</span></button>';

/** Lines holding two link and glyph groups, in each order, with words or
 *  a `<span>` between the groups. Each glyph then has a link on both sides,
 *  as a glyph between two links does, so neither is a lone pair. */
function groups([one, then, two]: readonly [string, string, string]): [string, false][] {
  const a = (href: string, word: string) => `<a href="${href}">${word}</a>`;
  return [` ${then} `, `<span> ${then} </span>`].flatMap((gap) => [
    [`<small>${a("#m", one)}${GLYPH}${gap}${a("#n", two)}${GLYPH}</small>`, false],
    [`<small>${GLYPH}${a("#m", one)}${gap}${GLYPH}${a("#n", two)}</small>`, false],
  ]);
}

describe(`an info glyph beside a link under a ${TIER} pointer`, () => {
  // A line of a cell's stack, and whether it has room for a whole target.
  const stack = (line: string) => `<div class="cp-cell-stack"><span>Frieren</span>${line}</div>`;
  it.each([
    ["a cell's muted line", stack, true],
    [
      "a cut line",
      (line: string) => stack(line.replace("<small>", '<small class="cp-truncate">')),
      false,
    ],
    [
      "a title cell's line",
      (line: string) =>
        `<table class="cp-table"><tbody><tr><td><div class="cp-title-cell">${stack(line)}</div></td></tr></tbody></table>`,
      false,
    ],
    [
      "a list row's muted line",
      (line: string) =>
        `<ul class="cp-list" style="inline-size: 20rem"><li><div class="cp-list-row">${stack(line).replace("<div", "<span").replace("</div>", "</span>")}</div></li></ul>`,
      false,
    ],
  ] as const)("keeps the link's words and the glyph each its own in %s", (_name, markup, room) => {
    const wrong: string[] = [];
    for (const dir of ["ltr", "rtl"]) {
      // A link and a glyph in each order, then a glyph between two links
      // and a link between two glyphs, whose press each neighbour bounds.
      for (const [n, [line, pair]] of (
        [
          [`<small>By <a href="#m">S</a>${GLYPH}</small>`, true],
          [`<small>${GLYPH}<a href="#m">S</a> kept</small>`, true],
          [`<small>By <a href="#m">One</a>${GLYPH}<a href="#n">Two</a> kept</small>`, false],
          [`<small>By ${GLYPH}<a href="#m">S</a>${GLYPH} kept</small>`, false],
          // Two groups in one line, each its own link and glyph, in the
          // line's own script. Words between them leave each group's
          // glyph between two links; an element between them does not.
          ...groups(dir === "rtl" ? ["אחד", "ואז", "שתיים"] : ["One", "then", "Two"]),
        ] as const
      ).entries()) {
        const host = build(`<div dir="${dir}" style="padding: 4rem">${markup(line)}</div>`);
        const at = (x: number, y: number) => document.elementFromPoint(x, y);
        const [top, bottom] = band(q(host, "small"));
        // The two can touch, as can the line and the title over it, and a
        // hit test rounds a point to a whole pixel, so each is sampled a
        // pixel inside its edges and its line's.
        for (const [el, r] of [...host.querySelectorAll<HTMLElement>("small a, .cp-info")].map(
          (el) => {
            const words = document.createRange();
            words.selectNodeContents(el);
            return [el, el.matches("a") ? words.getBoundingClientRect() : box(el)] as const;
          },
        )) {
          for (let x = r.left + 1; x < r.right - 1; x += 0.5) {
            for (let y = Math.max(r.top, top) + 1; y < Math.min(r.bottom, bottom) - 1; y += 0.5) {
              if (!el.contains(at(x, y))) {
                wrong.push(
                  `${dir} line ${String(n)}: ${el.textContent || el.className} ${x.toFixed(1)},${y.toFixed(1)} is ${at(x, y)?.outerHTML.slice(0, 30) ?? "nothing"}`,
                );
              }
            }
          }
          if (room && pair && pressSize(el)[0] < TARGET - 0.5) {
            wrong.push(
              `${dir} line ${String(n)}: ${el.textContent || el.className} ${String(pressSize(el)[0])} wide`,
            );
          }
        }
        host.remove();
      }
    }
    // Each case's first wrong point, and how many there are.
    const cases = Map.groupBy(wrong, (w) => w.split(" ").slice(0, 4).join(" "));
    expect(
      [...cases].map(([k, v]) => `${v[0] ?? k} (${String(v.length)}x)`),
      `${String(wrong.length)} points`,
    ).toEqual([]);
  });
});

const TITLE = '<a href="#t">Mushishi, the travelling doctor</a>';
const TEXT = "<span data-title>Mushishi, the travelling doctor</span>";
const MUTED = '<small><a href="#m">Sonarr</a></small>';
const META = '<span class="cp-meta"><a href="#m">Sonarr</a></span>';
const titleCell = (cover: string) =>
  `<table class="cp-table"><tbody><tr><td><div class="cp-title-cell">${cover}<div class="cp-cell-stack">${TITLE}${MUTED}</div></div></td><td>1</td></tr></tbody></table>`;
// Each two-line stack of a title and a link, and whether the link's press
// reaches past its far side (a title cell's line clips it, and a .cp-meta
// link has no reach of its own).
const TWO_LINES = [
  ["a list row over its muted link", listRow(TITLE + MUTED), true],
  ["a list row under its muted link", listRow(MUTED + TITLE), true],
  ["a plain title over its muted link", listRow(TEXT + MUTED), true],
  ["a plain title over its .cp-meta link", listRow(TEXT + META), false],
  ["a plain title under its .cp-meta link", listRow(META + TEXT), false],
  ["a list row over its .cp-meta link", listRow(TITLE + META), false],
  [
    "a title cell with a cover",
    titleCell('<span class="cp-cover" aria-hidden="true"></span>'),
    false,
  ],
  ["a title cell", titleCell(""), false],
  ["a list row over a link line", listRow(`${TITLE}<a href="#m">Sonarr</a>`), true],
  ["a list row under a link line", listRow(`<a href="#m">Sonarr</a>${TITLE}`), true],
] as const;

describe.each([1440, 390] as const)(`a two-line stack at %ipx under a ${TIER} pointer`, (width) => {
  it.each(TWO_LINES)(
    "keeps a press on the words of %s, and its link's own press",
    async (_name, markup, reaches) => {
      await page.viewport(width, 900);
      onTestFinished(async () => {
        await page.viewport(1280, 720);
      });
      const host = build(`<div style="padding: 4rem 1rem">${markup}</div>`);
      const keep = q(host, 'a[href="#t"], [data-title]');
      const link = q(host, 'a[href="#m"]');
      const line = keep.closest(".cp-cell-stack > *") as HTMLElement;
      const style = getComputedStyle(line);
      const top = box(line).top + parseFloat(style.paddingTop);
      const bottom = box(line).bottom - parseFloat(style.paddingBottom);
      const l = box(link);
      const below = l.top + l.height / 2 > (top + bottom) / 2;
      const at = (x: number, y: number) => document.elementFromPoint(x, y);
      const words = document.createRange();
      words.selectNodeContents(keep);
      const w = words.getBoundingClientRect();
      const [from, to] = [Math.max(l.left, w.left) + 1, Math.min(l.right, w.right) - 1];
      const off: string[] = [];
      for (const x of [from, (from + to) / 2, to]) {
        for (const [where, y] of [
          ["middle", (top + bottom) / 2],
          ["edge", below ? bottom - 0.5 : top + 0.5],
        ] as const) {
          // What a press activates: the line's own link, or none for text.
          if (at(x, y)?.closest("a") !== keep.closest("a")) {
            off.push(`the ${where} at ${x.toFixed(2)} is ${at(x, y)?.outerHTML ?? "nothing"}`);
          }
        }
      }
      expect(off).toEqual([]);
      // The link's words: its line's text band, up to the gap's middle.
      const [linkTop, linkBottom] = band(link.closest(".cp-cell-stack > *") as Element);
      const centre = (linkTop + linkBottom) / 2;
      const x = l.left + l.width / 2;
      const edge = below ? linkTop + 0.5 : linkBottom - 0.5;
      for (const y of [centre, edge]) {
        expect(link.contains(at(x, y)), `its own words at ${y.toFixed(2)}`).toBe(true);
      }
      if (reaches) {
        // The list clips at the row's edge.
        const row = box(host.querySelector(".cp-list-row") as Element);
        const reach = Math.min(TARGET / 2, below ? row.bottom - centre : centre - row.top) - 0.5;
        const far = centre + (below ? 1 : -1) * reach;
        expect(link.contains(at(x, far)), `a press ${reach.toFixed(2)}px out`).toBe(true);
      }
    },
  );
});

const RELEASE = "the long named release group that encoded the whole season";
// Each muted line beside a title: its links are the `#m` ones.
const MUTED_LINES = [
  ["one link", '<small><a href="#m">Sonarr</a></small>'],
  ["a link inside words", '<small>Ep <a href="#m">3</a> of 12</small>'],
  ["two adjacent short links", '<small>Ep <a href="#m">3</a>,<a href="#m">4</a></small>'],
  ["a wrapping link", `<small>By <a href="#m">${RELEASE}</a></small>`],
  ["a wrapping .cp-meta link", `<span class="cp-meta">By <a href="#m">${RELEASE}</a></span>`],
  [
    "a cut line's link",
    '<small class="cp-truncate">From <a href="#m">a-very-long-release-group-name-here</a> today</small>',
  ],
] as const;
const TITLES = [
  ["plain title", "<span data-title>Mushishi Élan gyp</span>"],
  ["title link", '<a data-title href="#t">Mushishi Élan gyp</a>'],
] as const;
/** A line's text band: its box less the padding its trim takes back. */
function band(line: Element): [number, number] {
  const style = getComputedStyle(line);
  return [
    box(line).top + parseFloat(style.paddingTop),
    box(line).bottom - parseFloat(style.paddingBottom),
  ];
}

describe(`a two-line stack's presses under a ${TIER} pointer`, () => {
  describe.each(STACKS)("in %s", (_stack, stack) => {
    describe.each(TITLES)("with a %s", (_title, title) => {
      it.each(
        MUTED_LINES.flatMap(([n, l]) => [
          [`${n} under it`, title + l],
          [`${n} over it`, l + title],
        ]),
      )("gives %s each of its words and none of the title's", (_name, lines) => {
        const host = build(`<div style="padding: 3rem 2rem">${stack(lines)}</div>`);
        const title = q(host, "[data-title]");
        const links = [...host.querySelectorAll('a[href="#m"]')];
        const line = links[0]?.parentElement as Element;
        const [lineTop, lineBottom] = band(line);
        const [titleTop, titleBottom] = band(title);
        // A cut line's clip and its ellipsis hide the words past them.
        const shown = box(line);
        const ink = new OffscreenCanvas(1, 1).getContext("2d") as OffscreenCanvasRenderingContext2D;
        ink.font = getComputedStyle(line).font;
        const cut = getComputedStyle(line).textOverflow === "ellipsis";
        const end = shown.right - (cut ? ink.measureText("\u2026").width + 1 : 0);
        const start = shown.left + (cut ? ink.measureText("\u2026").width + 1 : 0);
        const wrong: string[] = [];
        const at = (x: number, y: number) => document.elementFromPoint(x, y);
        for (const link of links) {
          const words = document.createRange();
          words.selectNodeContents(link);
          for (const g of words.getClientRects()) {
            for (let x = g.left + 1; x < g.right - 1; x += 1) {
              for (
                let y = Math.max(g.top, lineTop) + 0.5;
                y < Math.min(g.bottom, lineBottom);
                y += 1
              ) {
                if (x > start && x < end && at(x, y)?.closest("a") !== link) {
                  wrong.push(
                    `the link's ${x.toFixed(1)},${y.toFixed(1)} is ${at(x, y)?.outerHTML.slice(0, 60) ?? "nothing"}`,
                  );
                }
              }
            }
          }
        }
        const words = document.createRange();
        words.selectNodeContents(title);
        for (const g of words.getClientRects()) {
          for (let x = g.left + 1; x < g.right - 1; x += 2) {
            for (
              let y = Math.max(g.top, titleTop) + 0.25;
              y < Math.min(g.bottom, titleBottom);
              y += 1
            ) {
              // What a press activates: the title's own link, or none.
              if (at(x, y)?.closest("a") !== title.closest("a")) {
                wrong.push(
                  `the title's ${x.toFixed(1)},${y.toFixed(1)} is ${at(x, y)?.outerHTML.slice(0, 60) ?? "nothing"}`,
                );
              }
            }
          }
        }
        expect(wrong.slice(0, 5), `${String(wrong.length)} points`).toEqual([]);
      });
    });
  });
});

describe(`an info glyph in a two-line row's title under a ${TIER} pointer`, () => {
  it.each([
    ["over a muted line", true],
    ["under a muted line", false],
  ])("takes a press %s across the tier's minimum on its side of the gap", (_name, first) => {
    const title =
      '<span data-title>Frieren<button type="button" class="cp-info" data-cp-tip="Kept" data-cp-tip-toggle><span class="cp-visually-hidden">About</span></button></span>';
    const muted = '<small>By <a href="#m">Sonarr</a></small>';
    const host = build(
      `<div style="padding: 3rem 2rem">${STACKS[0][1](first ? title + muted : muted + title)}</div>`,
    );
    const glyph = q(host, ".cp-info");
    const other = q(host, "small");
    const [titleTop, titleBottom] = band(q(host, "[data-title]"));
    const [lineTop, lineBottom] = band(other);
    const middle = first ? (titleBottom + lineTop) / 2 : (lineBottom + titleTop) / 2;
    const row = box(q(host, ".cp-list-row"));
    const g = box(glyph);
    const at = (x: number, y: number) => glyph.contains(document.elementFromPoint(x, y));
    const x = g.left + g.width / 2;
    const y = g.top + g.height / 2;
    let up = 0;
    let down = 0;
    while (at(x, y - up - 0.25)) {
      up += 0.25;
    }
    while (at(x, y + down + 0.25)) {
      down += 0.25;
    }
    // Toward the gap it stops at the gap's middle; away, it reaches the
    // tier's minimum or the row's edge.
    if (first) {
      expect(y + down, "past the gap's middle").toBeLessThanOrEqual(middle + 0.5);
    } else {
      expect(y - up, "past the gap's middle").toBeGreaterThanOrEqual(middle - 0.5);
    }
    // The first line paints over the gap's half on the second's side.
    const room = first ? middle - row.top : row.bottom - box(other).bottom;
    expect(up + down + 0.25).toBeGreaterThanOrEqual(Math.min(TARGET, room) - 1);
    let wide = 0;
    for (let px = g.left - TARGET; px < g.right + TARGET; px += 0.25) {
      if (at(px, y)) {
        wide += 0.25;
      }
    }
    expect(wide).toBeGreaterThanOrEqual(TARGET - 0.5);
  });
});
