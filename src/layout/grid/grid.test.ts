import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const items = (n: number) => Array.from({ length: n }, (_, i) => `<div>Part ${String(i)}</div>`);

/** A grid in a box `width` px wide, as an app's page would hold it. */
function grid(width: number, attrs: string, children: string[]): HTMLElement {
  const host = build(
    `<div style="inline-size: ${String(width)}px"><div class="cp-grid"${attrs}>${children.join("")}</div></div>`,
  );
  return q(host, ".cp-grid");
}

const tracks = (el: Element) => getComputedStyle(el).gridTemplateColumns.split(" ").map(parseFloat);
const box = (el: Element) => el.getBoundingClientRect();

describe("grid", () => {
  it("takes columns of 14rem or more by default", () => {
    const g = grid(1000, "", items(6));
    expect(tracks(g)).toHaveLength(4);
    expect(getComputedStyle(g).columnGap).toBe("12px");
  });

  it("takes columns of 22rem or more with data-min wide, 24px apart", () => {
    const g = grid(1000, ' data-min="wide"', items(6));
    const cols = tracks(g);
    expect(cols).toHaveLength(2);
    for (const c of cols) {
      expect(c).toBeGreaterThanOrEqual(352);
    }
    expect([getComputedStyle(g).columnGap, getComputedStyle(g).rowGap]).toEqual(["24px", "24px"]);
  });

  it("stretches a default grid's items to their row's height", () => {
    const g = grid(1000, "", ["<div>Short</div>", "<div><p>Tall</p><p>Tall</p><p>Tall</p></div>"]);
    const [short, tall] = [...g.children].map(box) as [DOMRect, DOMRect];
    expect(short.height).toBe(tall.height);
  });

  it("keeps one wide column in a box under 22rem", () => {
    const g = grid(320, ' data-min="wide"', items(3));
    expect(tracks(g)).toEqual([320]);
  });

  it("fits a short wide row's items to its width with data-variant fit", () => {
    // Three 22rem tracks fit 1,200px, so a filled row would leave two
    // items a third each.
    const g = grid(1200, ' data-min="wide" data-variant="fit"', items(2));
    const [a, b] = [...g.children].map(box) as [DOMRect, DOMRect];
    expect(a.width).toBe(588);
    expect(b.width).toBe(588);
  });

  it("stacks a fitted wide pair under two 22rem tracks and their gap", () => {
    expect(getComputedStyle(document.documentElement).fontSize).toBe("16px");
    expect(tracks(grid(727, ' data-min="wide" data-variant="fit"', items(2)))).toEqual([727]);
    expect(tracks(grid(728, ' data-min="wide" data-variant="fit"', items(2)))).toEqual([352, 352]);
  });

  it("puts an item with data-span row on a row of its own, across every column", () => {
    const g = grid(1000, "", [...items(2), '<section data-span="row">Wide</section>', ...items(2)]);
    const [first, , wide, after] = [...g.children].map(box) as [DOMRect, DOMRect, DOMRect, DOMRect];
    expect(wide.left).toBe(box(g).left);
    expect(wide.width).toBe(box(g).width);
    expect(wide.top).toBeGreaterThan(first.bottom);
    expect(after.top).toBeGreaterThan(wide.bottom);
    expect(after.left).toBe(box(g).left);
  });

  it("spans a wide grid's row too", () => {
    const g = grid(1000, ' data-min="wide"', [
      ...items(1),
      '<section data-span="row">Wide</section>',
    ]);
    const wide = q(g, "[data-span]");
    expect(box(wide).width).toBe(1000);
  });

  it("gives a list laid out as a grid the same columns as a .cp-grid at the same minimum", () => {
    const host = build(
      '<div style="inline-size: 1000px; --cp-grid-min: 11rem"><div class="cp-grid" style="--cp-grid-min: inherit"><div>a</div><div>b</div></div>' +
        '<ul class="cp-list" data-layout="grid" style="--cp-grid-min: inherit"><li>a</li><li>b</li></ul></div>',
    );
    const g = getComputedStyle(q(host, ".cp-grid"));
    const list = getComputedStyle(q(host, ".cp-list"));
    expect(tracks(q(host, ".cp-grid"))).toHaveLength(5);
    expect([list.gridTemplateColumns, list.columnGap, list.rowGap]).toEqual([
      g.gridTemplateColumns,
      g.columnGap,
      g.rowGap,
    ]);
  });

  it("keeps a list grid's gap and edge when it is also given data-divider none", () => {
    const host = build(
      '<div style="inline-size: 1000px"><ul class="cp-list" data-layout="grid" data-divider="none"><li>a</li><li>b</li></ul></div>',
    );
    const list = getComputedStyle(q(host, ".cp-list"));
    expect([list.columnGap, list.paddingTop, list.paddingLeft]).toEqual(["12px", "0px", "0px"]);
  });
});
