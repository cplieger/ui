import { describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";

import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const root = document.documentElement;
const ABOUT = `<span class="cp-meta" data-part="about">
  <span>Version 3.0.0</span>
  <a href="#source" rel="external">Source<span class="cp-visually-hidden">, opens GitHub</span></a>
  <a href="#licence" rel="external">Licence<span class="cp-visually-hidden">, opens GitHub</span></a>
</span>`;
const status = (width: number) =>
  `<footer class="cp-status" style="width: ${String(width)}px"><span>Data as of <time>14:02</time></span>${ABOUT}</footer>`;
const box = (el: Element) => el.getBoundingClientRect();
// The test's own sheet comes after the system's, so it wins at equal weight.
const STILL = "<style>.cp-meta a { transition: none; }</style>";

describe("the about line", () => {
  it("keeps its links in the line's muted ink at rest", () => {
    const host = build(status(800));
    const link = q(host, 'a[href="#source"]');
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-ink-muted)"));
    expect(getComputedStyle(link).textDecorationLine).toBe("underline");
  });

  it("inks a link in the accent under a mouse, not a finger", async () => {
    root.setAttribute("data-pointer", "fine");
    const link = q(build(status(800)), 'a[href="#source"]');
    await userEvent.hover(link);
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-accent-ink)"));
    root.setAttribute("data-pointer", "coarse");
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-ink-muted)"));
    await userEvent.unhover(link);
  });

  it("inks a link and its underline in the accent when the keyboard reaches it", async () => {
    // Tab from a known place: where focus last stood is the engine's.
    const host = build(`${STILL}<button type="button">Before</button>${status(800)}`);
    const link = q(host, 'a[href="#source"]');
    q(host, "button").focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-accent-ink)"));
    expect(getComputedStyle(link).textDecorationColor).toBe(resolved("var(--cp-accent-ink)"));
  });

  it("gives each link the hit area's height under a mouse and a finger", () => {
    const host = build(status(800));
    for (const tier of ["fine", "coarse"] as const) {
      root.setAttribute("data-pointer", tier);
      for (const link of host.querySelectorAll("a")) {
        expect(box(link).height).toBeGreaterThanOrEqual(tier === "fine" ? 24 : 44);
      }
    }
  });

  it.each([800, 220])("ends a status line %ipx wide, on the line it wraps to too", (width) => {
    const footer = q(build(status(width)), ".cp-status");
    const about = q(footer, '[data-part="about"]');
    const end = box(footer).right - parseFloat(getComputedStyle(footer).paddingRight);
    expect(box(about).right).toBeCloseTo(end, 0);
    const first = q(footer, ":scope > span:first-child");
    expect(box(about).top >= box(first).bottom - 0.5).toBe(width < 300);
  });

  it("centres its parts under a gate's panel", () => {
    const host = build(
      `<main class="cp-gate" style="min-block-size: 0"><div class="cp-wordmark"><span class="cp-mark" aria-hidden="true">R</span>Release tracker</div><section class="cp-panel"><h1>Sign in</h1></section>${ABOUT.replace("<span class", "<p class").replace(/<\/span>$/, "</p>")}</main>`,
    );
    const gate = box(q(host, ".cp-gate"));
    const parts = [...q(host, '[data-part="about"]').children].map(box);
    const left = Math.min(...parts.map((r) => r.left));
    const right = Math.max(...parts.map((r) => r.right));
    expect((left + right) / 2).toBeCloseTo(gate.left + gate.width / 2, 0);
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

it.each([
  ["fine", 24],
  ["coarse", 44],
])("makes each link on a cell's muted lines a %s target of %ipx", (tier, min) => {
  root.setAttribute("data-pointer", tier);
  const host = build(
    '<div style="padding: 4rem"><div class="cp-cell-stack"><span>deploy</span><small><a href="#ci">Minted by ci</a></small><small><a href="#reached">By</a></small><small>Made in a signed-in session</small></div><p>Under the cell.</p></div>',
  );
  for (const a of host.querySelectorAll<HTMLElement>("small a")) {
    const [w, h] = pressSize(a);
    expect(w, a.textContent).toBeGreaterThanOrEqual(min - 0.5);
    expect(h, a.textContent).toBeGreaterThanOrEqual(min - 0.5);
  }
});

const TITLE = '<a href="#t">Mushishi, the travelling doctor</a>';
const TEXT = "<span data-title>Mushishi, the travelling doctor</span>";
const MUTED = '<small><a href="#m">Sonarr</a></small>';
const META = '<span class="cp-meta"><a href="#m">Sonarr</a></span>';
const listRow = (lines: string) =>
  `<ul class="cp-list" style="inline-size: 20rem"><li><div class="cp-list-row"><span class="cp-cell-stack">${lines}</span></div></li></ul>`;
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
  ["a list row over a link line", listRow(`${TITLE}<a href="#m">Sonarr</a>`), false],
] as const;

describe.each([
  [1440, "fine", 24],
  [1440, "coarse", 44],
  [390, "fine", 24],
  [390, "coarse", 44],
] as const)("a two-line stack at %ipx under a %s pointer", (width, tier, min) => {
  it.each(TWO_LINES)(
    "keeps a press on the words of %s, and its link's own press",
    async (_name, markup, reaches) => {
      await page.viewport(width, 900);
      onTestFinished(async () => {
        await page.viewport(1280, 720);
      });
      root.setAttribute("data-pointer", tier);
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
      const linkStyle = getComputedStyle(link);
      const centre =
        (l.top +
          parseFloat(linkStyle.paddingTop) +
          l.bottom -
          parseFloat(linkStyle.paddingBottom)) /
        2;
      const x = l.left + l.width / 2;
      const edge = below
        ? l.top + parseFloat(linkStyle.paddingTop) + 0.5
        : l.bottom - parseFloat(linkStyle.paddingBottom) - 0.5;
      for (const y of [centre, edge]) {
        expect(link.contains(at(x, y)), `its own words at ${y.toFixed(2)}`).toBe(true);
      }
      if (reaches) {
        // The list clips at the row's edge.
        const row = box(host.querySelector(".cp-list-row") as Element);
        const reach = Math.min(min / 2, below ? row.bottom - centre : centre - row.top) - 0.5;
        const far = centre + (below ? 1 : -1) * reach;
        expect(link.contains(at(x, far)), `a press ${reach.toFixed(2)}px out`).toBe(true);
      }
    },
  );
});

it.each([
  ["the title", (link: string) => listRow(`${link}<small>kept</small>`)],
  ["the second line", (link: string) => listRow(`<span>Mushishi</span>${link}`)],
])("draws a start-cut link that is %s of a two-line row in its own order", (_name, row) => {
  const host = build(
    row('<a class="cp-truncate" data-cut="start" href="#t">/srv/media/anime/</a>'),
  );
  const text = q(host, 'a[href="#t"]').firstChild as Text;
  const left = (at: number) => {
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + 1);
    return range.getBoundingClientRect().left;
  };
  const lefts = Array.from(text.data, (_c, at) => left(at));
  expect(lefts).toEqual(lefts.toSorted((a, b) => a - b));
});

/** The colour of each CSS pixel of `el`'s paint, from one screenshot. */
async function paint(el: Element): Promise<(x: number, y: number) => string> {
  const shot = await page.screenshot({ element: el, base64: true, save: false });
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.drawImage(img, 0, 0);
  const scale = img.width / box(el).width;
  const px = ctx.getImageData(0, 0, img.width, img.height).data;
  return (x, y) => {
    const at = (Math.floor(y * scale) * img.width + Math.floor(x * scale)) * 4;
    return px.slice(at, at + 3).join(",");
  };
}

const firstGlyph = (a: Element): DOMRect => {
  const range = document.createRange();
  range.setStart(a.firstChild as Text, 0);
  range.setEnd(a.firstChild as Text, 1);
  return range.getBoundingClientRect();
};

describe.each([
  ["a <small> line", "small", ""],
  ["a .cp-meta line", "span", ' class="cp-meta"'],
] as const)("a link inside %s of a two-line row", (_name, tag, attrs) => {
  const row = (line: string) =>
    `<ul class="cp-list" style="inline-size: 16rem"><li><div class="cp-list-row"><span class="cp-cell-stack"><span>Mushishi</span>${line}</span></div></li></ul>`;
  const cut = attrs === "" ? ' class="cp-truncate"' : ' class="cp-meta cp-truncate"';

  it("keeps its words up to a cut line's ellipsis", async () => {
    const host = build(
      row(`<${tag}${cut}>From <a href="#m">a-very-long-release-group-name-here</a> today</${tag}>`),
    );
    const rowEl = q(host, ".cp-list-row");
    const line = q(host, ".cp-truncate");
    const r = box(rowEl);
    const l = box(line);
    const ink = await paint(rowEl);
    // The row's own fill, in its start padding beside the line.
    const ground = ink((l.left - r.left) / 2, (l.top + l.bottom) / 2 - r.top);
    // Halfway from the link's first glyph to the line's end, a cut line
    // still draws the link's words.
    const mid = (firstGlyph(q(line, "a")).left + l.right) / 2 - r.left;
    let drawn = false;
    for (let x = mid - 8; x <= mid + 8; x += 0.5) {
      for (let y = l.top - r.top + 1; y < l.bottom - r.top - 1; y += 0.5) {
        drawn ||= ink(x, y) !== ground;
      }
    }
    expect(drawn).toBe(true);
  });

  it("starts a wrapping line's link on the line of the words before it", () => {
    const host = build(
      row(
        `<${tag}${attrs}>By <a href="#m">the long named release group that encoded the whole season</a></${tag}>`,
      ),
    );
    const line = q(host, ".cp-cell-stack > :last-child");
    const by = document.createRange();
    by.setStart(line.firstChild as Text, 0);
    by.setEnd(line.firstChild as Text, 2);
    expect(firstGlyph(q(line, "a")).top).toBeCloseTo(by.getBoundingClientRect().top, 0);
  });
});
