import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const root = document.documentElement;

afterEach(() => {
  root.removeAttribute("data-targets");
});

const LINK = '<a href="#frieren">Frieren: Beyond Journey\'s End</a><small>Sonarr, TV, 2023</small>';
const CUT =
  '<button type="button" class="cp-truncate" data-cp-tip-toggle data-cp-tip="/media/anime/Frieren/Season 01">/media/anime/Frieren/Season 01</button><small>28 files</small>';
const JOB =
  '<strong data-part="kind">Finding subtitles</strong><a href="#steps">Frieren, Season 1</a>';

/** A list row whose stack is `lines`, beside a second action, then
 *  `under`, after a button the keys start from. */
function listRow(lines: string, under = ""): HTMLElement {
  return build(
    `<button type="button" id="from">From</button><ul class="cp-list" role="list" style="inline-size: 40rem"><li><div class="cp-list-row"><span class="cp-icon" aria-hidden="true"></span><span class="cp-cell-stack">${lines}</span><button class="cp-button" data-size="sm" type="button">Stop</button>${under}</div></li></ul>`,
  );
}

/** A job's row: its kind over its scope's link, then its bar and count. */
const job = () =>
  listRow(
    JOB,
    '<progress max="40" value="12" aria-label="Finding subtitles"></progress><small>12 of 40</small>',
  );

/** A table row whose title cell holds a link over `under`, by default a
 *  cut line's tip toggle. */
function titleCell(
  under = '<button type="button" class="cp-meta" data-cp-tip="TV, 2024, 24 episodes" data-cp-tip-toggle>TV, 2024, 24 episodes</button>',
): HTMLElement {
  return build(
    `<button type="button" id="from">From</button><table class="cp-table" style="inline-size: 50rem"><tbody><tr><td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#dungeon">Delicious in Dungeon</a>${under}</div></div></td><td><button class="cp-button" type="button">Grab</button></td></tr></tbody></table>`,
  );
}

const CASES = [
  ["a list row's title link", () => listRow(LINK)],
  ["a list row's cut line", () => listRow(CUT)],
  ["a job row's link", job],
  ["a title cell's link", () => titleCell()],
] as const;

describe("a stack's focused line", () => {
  // The lines are trimmed into each other, so a ring round one crosses the
  // other's words; an outline of the stack round them paints after them.
  it.each(CASES)("rings %s's whole stack, never the line alone", async (_, make) => {
    const el = make();
    const stack = q(el, ".cp-cell-stack");
    const control = q(stack, "a, button");
    q(el, "#from").focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(control);
    const ringed = [control, stack].filter((e) => getComputedStyle(e).outlineStyle !== "none");
    expect(ringed).toEqual([stack]);
    expect(getComputedStyle(stack).outlineWidth).toBe("2px");
    expect(getComputedStyle(stack).outlineOffset).toBe("2px");
  });
});

/** The span of heights at `x` over which a press lands on `control`,
 *  sampled every quarter pixel across `within`. */
function pressSpan(control: Element, within: DOMRect, x: number): number {
  let top: number | null = null;
  let bottom = 0;
  for (let y = within.top; y < within.bottom; y += 0.25) {
    if (document.elementFromPoint(x, y)?.closest("a, button") === control) {
      top ??= y;
      bottom = y + 0.25;
    }
  }
  return top === null ? 0 : bottom - top;
}

describe("a stack's first control under larger targets", () => {
  it.each([
    ["a list row's title link", LINK],
    ["a list row's cut line", CUT],
  ])("takes a press anywhere in %s's stack, 44px tall at least", (_, lines) => {
    root.dataset["targets"] = "larger";
    const el = listRow(lines);
    const stack = q(el, ".cp-cell-stack");
    const control = q(stack, "a, button");
    const s = stack.getBoundingClientRect();
    for (const x of [s.left + 4, s.left + s.width / 2, s.right - 4]) {
      for (let y = s.top + 0.5; y < s.bottom; y += 1) {
        expect(
          document.elementFromPoint(x, y)?.closest("a, button"),
          `${String(x)},${String(y)}`,
        ).toBe(control);
      }
    }
    const row = q(el, ".cp-list-row").getBoundingClientRect();
    expect(pressSpan(control, row, s.left + 20)).toBeGreaterThanOrEqual(44);
  });

  it("gives a job row's link under its kind 44px", () => {
    root.dataset["targets"] = "larger";
    const el = job();
    const link = q(el, ".cp-cell-stack > a");
    const row = q(el, ".cp-list-row").getBoundingClientRect();
    expect(pressSpan(link, row, link.getBoundingClientRect().left + 20)).toBeGreaterThanOrEqual(44);
  });

  it("takes a press across a title cell over a plain line, its cover included", () => {
    root.dataset["targets"] = "larger";
    const el = titleCell('<span class="cp-meta">TV, 2024, 24 episodes</span>');
    const link = q(el, ".cp-cell-stack > a");
    const cell = q(el, "td").getBoundingClientRect();
    const x = link.getBoundingClientRect().left + 20;
    expect(pressSpan(link, cell, x)).toBeGreaterThanOrEqual(44);
    for (let y = cell.top + 0.5; y < cell.bottom; y += 1) {
      expect(document.elementFromPoint(x, y)?.closest("a, button"), String(y)).toBe(link);
    }
    const cover = q(el, ".cp-cover").getBoundingClientRect();
    expect(document.elementFromPoint(cover.left + 4, cover.bottom - 4)?.closest("a")).toBe(link);
  });

  // Two controls cannot each take 44px of a cover's height, so each keeps
  // its side of the gap between the lines.
  it("takes a press over a title cell down to its gap over a tip toggle, which keeps its own", () => {
    root.dataset["targets"] = "larger";
    const el = titleCell();
    const link = q(el, ".cp-cell-stack > a");
    const tip = q(el, ".cp-cell-stack > button");
    const cell = q(el, "td").getBoundingClientRect();
    const l = link.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const x = l.left + 20;
    for (let y = cell.top + 0.5; y < t.top; y += 1) {
      expect(document.elementFromPoint(x, y)?.closest("a, button"), String(y)).toBe(link);
    }
    for (let y = t.top + t.height / 2; y < t.bottom; y += 1) {
      expect(document.elementFromPoint(x, y), String(y)).toBe(tip);
    }
    const cover = q(el, ".cp-cover").getBoundingClientRect();
    expect(document.elementFromPoint(cover.left + 4, cover.top + 4)?.closest("a")).toBe(link);
  });
});
