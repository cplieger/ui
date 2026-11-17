import { describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const rows = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<li><div class="cp-list-row"><span class="cp-cell-stack">Entry ${String(i)}</span></div></li>`,
  ).join("");

const FOOT = '<button class="cp-button" data-size="sm" type="button">Show older</button>';

/** The region's content box, the band its rows scroll in. */
function band(region: Element): { top: number; bottom: number } {
  const r = region.getBoundingClientRect();
  const cs = getComputedStyle(region);
  return {
    top: r.top + parseFloat(cs.borderTopWidth),
    bottom: r.bottom - parseFloat(cs.borderBottomWidth),
  };
}

describe("list scroll region", () => {
  it("bounds a long list at the window's height and scrolls it inside its own box", () => {
    const region = q(
      build(
        `<div class="cp-list-scroll"><ul class="cp-list" data-surface="plain">${rows(200)}</ul></div>`,
      ),
      ".cp-list-scroll",
    );
    expect(region.getBoundingClientRect().height).toBe(window.innerHeight);
    expect(region.scrollHeight).toBeGreaterThan(region.clientHeight);
    expect(getComputedStyle(region).overflowY).toBe("auto");
    region.scrollTop = 120;
    expect(region.scrollTop).toBe(120);
  });

  it("takes its height from --cp-list-h", () => {
    const host = build(
      `<div class="cp-list-scroll"><ul class="cp-list" data-surface="plain">${rows(40)}</ul></div>`,
    );
    const region = q(host, ".cp-list-scroll");
    region.style.setProperty("--cp-list-h", "12rem");
    expect(region.getBoundingClientRect().height).toBe(192);
  });

  it("draws a short list at its own height, with nothing to scroll", () => {
    const region = q(
      build(
        `<div class="cp-list-scroll"><ul class="cp-list" data-surface="plain">${rows(2)}</ul></div>`,
      ),
      ".cp-list-scroll",
    );
    expect(region.getBoundingClientRect().height).toBeLessThan(200);
    expect(region.scrollHeight).toBe(region.clientHeight);
  });

  it("is outlined with no fill of its own", () => {
    const region = q(
      build(
        `<div class="cp-list-scroll"><ul class="cp-list" data-surface="plain">${rows(2)}</ul></div>`,
      ),
      ".cp-list-scroll",
    );
    const cs = getComputedStyle(region);
    expect(cs.borderTopStyle).toBe("solid");
    expect(parseFloat(cs.borderTopWidth)).toBeGreaterThan(0);
    expect(parseFloat(cs.borderTopLeftRadius)).toBeGreaterThan(0);
    expect(cs.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it.each([
    [
      "a foot after the list",
      `<ul class="cp-list" data-surface="plain">${rows(40)}</ul><div class="cp-list-foot">${FOOT}</div>`,
    ],
    [
      "the list's last item",
      `<ul class="cp-list" data-surface="plain">${rows(40)}<li class="cp-list-foot">${FOOT}</li></ul>`,
    ],
  ])("pins %s to the box's end while the rows scroll under it", (_, inner) => {
    const region = q(build(`<div class="cp-list-scroll">${inner}</div>`), ".cp-list-scroll");
    const foot = q(region, ".cp-list-foot");
    for (const at of [0, 200, region.scrollHeight]) {
      region.scrollTop = at;
      expect(Math.round(foot.getBoundingClientRect().bottom)).toBe(Math.round(band(region).bottom));
    }
    expect(getComputedStyle(foot).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });
});
