import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhanceKeyedList } from "../keyed-list/keyed-list.js";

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

  it("spans a grid list's last-item foot across every column, pinned to the box's end", () => {
    const region = q(
      build(
        `<div class="cp-list-scroll" style="inline-size: 900px; --cp-list-h: 12rem"><ul class="cp-list" data-layout="grid" data-surface="plain">${rows(61)}<li class="cp-list-foot">${FOOT}</li></ul></div>`,
      ),
      ".cp-list-scroll",
    );
    const list = q(region, "ul");
    const foot = q(region, ".cp-list-foot");
    expect(region.scrollHeight).toBeGreaterThan(region.clientHeight);
    for (const at of [0, 120, region.scrollHeight]) {
      region.scrollTop = at;
      const f = foot.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      expect([Math.round(f.left), Math.round(f.right)]).toEqual([
        Math.round(l.left),
        Math.round(l.right),
      ]);
      expect(Math.round(f.bottom)).toBe(Math.round(band(region).bottom));
    }
  });

  it("scrolls a windowed list and its foot as one box, drawing the rows it brings into view", async () => {
    const host = build(
      `<div class="cp-list-scroll" style="--cp-list-h: 12rem"><ul class="cp-list" data-virtual data-surface="plain" aria-label="Entries"></ul><div class="cp-list-foot">${FOOT}</div></div>`,
    );
    const region = q(host, ".cp-list-scroll");
    const list = q(host, "ul") as HTMLUListElement;
    const life = new AbortController();
    enhanceKeyedList(list, {
      keys: Array.from({ length: 500 }, (_, i) => `k${String(i)}`),
      row: (key) => {
        const li = document.createElement("li");
        li.innerHTML = `<div class="cp-list-row"><span class="cp-cell-stack">${key}</span></div>`;
        return li;
      },
      signal: life.signal,
    });
    try {
      expect(region.getBoundingClientRect().height).toBe(192);
      expect(list.scrollHeight).toBe(list.clientHeight);
      region.scrollTop = 4000;
      const drawn = () =>
        Math.max(
          ...[...list.querySelectorAll<HTMLElement>("li[aria-posinset]")].map((li) =>
            Number(li.getAttribute("aria-posinset")),
          ),
        );
      await expect.poll(drawn).toBeGreaterThan(60);
      const foot = q(region, ".cp-list-foot");
      expect(Math.round(foot.getBoundingClientRect().bottom)).toBe(Math.round(band(region).bottom));
    } finally {
      life.abort();
    }
  });

  it("scrolls by keyboard as a named region that takes focus", async () => {
    const region = q(
      build(
        `<div class="cp-list-scroll" role="region" aria-label="Entries" tabindex="0" style="--cp-list-h: 12rem"><ul class="cp-list" data-surface="plain">${rows(40)}</ul></div>`,
      ),
      ".cp-list-scroll",
    );
    region.focus();
    expect(document.activeElement).toBe(region);
    await userEvent.keyboard("{PageDown}");
    await expect.poll(() => region.scrollTop).toBeGreaterThan(0);
  });

  it.each(["fine", "coarse"])(
    "brings a focused row into view clear of the foot under a %s pointer",
    (pointer) => {
      document.documentElement.setAttribute("data-pointer", pointer);
      const links = Array.from(
        { length: 40 },
        (_, i) => `<li><a class="cp-list-row" href="#r${String(i)}">Entry ${String(i)}</a></li>`,
      ).join("");
      const region = q(
        build(
          `<div class="cp-list-scroll" style="--cp-list-h: 16rem"><ul class="cp-list" data-surface="plain">${links}</ul><div class="cp-list-foot">${FOOT}</div></div>`,
        ),
        ".cp-list-scroll",
      );
      const foot = q(region, ".cp-list-foot");
      // The row's own ring is drawn inside it; a ring outside a control,
      // the base rule's, stands this far past its box.
      const ring = 4;
      for (const n of [12, 20]) {
        const row = q(region, `a[href="#r${String(n)}"]`);
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: "nearest" });
        expect(row.getBoundingClientRect().bottom + ring).toBeLessThanOrEqual(
          foot.getBoundingClientRect().top + 0.5,
        );
      }
      const last = q(region, 'a[href="#r39"]');
      last.scrollIntoView({ block: "nearest" });
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        foot.getBoundingClientRect().top + 0.5,
      );
    },
  );
});
