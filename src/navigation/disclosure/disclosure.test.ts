import { afterEach, describe, expect, it } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const root = document.documentElement;
// Firefox 159 ships no interpolate-size, so a section there opens and shuts
// at once; WebKit 27.2 glides one open and shuts it at once (design.md).
const opens = CSS.supports("interpolate-size: allow-keywords");
const shuts = opens && server.browser !== "webkit";

afterEach(async () => {
  root.style.removeProperty("--cp-dur-medium");
  if (server.browser === "chromium") {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  }
});

const words = "<p>Replaced the web release by the BD remux: 24 episodes, dual audio.</p>";

/** The section's height at each frame from a press on its summary until the
 *  height has held for 10 frames, and the heights at which what it opens
 *  was not drawn. */
async function sample(d: HTMLDetailsElement): Promise<{ heights: number[]; undrawn: number[] }> {
  const content = q(d, ":scope > summary + *");
  q(d, ":scope > summary").click();
  const heights: number[] = [];
  const undrawn: number[] = [];
  for (let still = 0; still < 10;) {
    await new Promise((r) => requestAnimationFrame(r));
    const h = d.getBoundingClientRect().height;
    still = h === heights.at(-1) ? still + 1 : 0;
    heights.push(h);
    if (!content.checkVisibility()) {
      undrawn.push(h);
    }
  }
  return { heights, undrawn };
}

/** Whether `heights` pass from `from` to `to` through a height between them,
 *  each no further from `to` than the one before. */
function glided(heights: number[], from: number, to: number): boolean {
  const step = Math.sign(to - from);
  const between = heights.some((h) => (h - from) * step > 0.5 && (to - h) * step > 0.5);
  const steady = heights.every((h, k) => (h - (heights[k - 1] ?? from)) * step >= -0.01);
  return between && steady && Math.abs((heights.at(-1) ?? from) - to) < 0.01;
}

/** Whether every one of `heights` is `from` or `to`, with none between. */
const snapped = (heights: number[], from: number, to: number): boolean =>
  heights.every((h) => Math.abs(h - from) < 0.5 || Math.abs(h - to) < 0.5);

describe("a details", () => {
  it("starts what it opens where the summary's words start, past the chevron", () => {
    const d = q(
      build(`<details open><summary>What changed</summary>${words}</details>`),
      "details",
    );
    const summary = q(d, "summary");
    const range = document.createRange();
    range.selectNodeContents(summary);
    const body = q(d, "p").getBoundingClientRect();
    expect(body.left).toBeCloseTo([...range.getClientRects()].at(-1)?.left ?? 0, 0);
    expect(body.left).toBeGreaterThan(summary.getBoundingClientRect().left);
  });

  const forms: [string, string][] = [
    ["an inline section", `<details><summary>What changed</summary>${words}</details>`],
    [
      "a timeline event's section",
      `<ol class="cp-list" data-divider="timeline" data-lines="wrap"><li><div class="cp-list-row"><span data-part="mark"></span><div><p>Grabbed</p><details><summary>Phases</summary>${words}</details></div></div></li></ol>`,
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
      "a conversation's accordion of one, its body two sections",
      `<div class="cp-accordion" style="inline-size: 20rem"><details><summary>1 reservation, 4 followers</summary><div><section><h3>Reservations</h3>${words}</section><section><h3>Followers</h3>${words}</section></div></details></div>`,
    ],
  ];

  it.each(forms)(
    "glides %s open and shut where the engine can, ending where it rests",
    async (_, html) => {
      // Slowed, so a busy host still draws frames inside the glide.
      root.style.setProperty("--cp-dur-medium", "600ms");
      // The twin is drawn open from the start, so no transition moves it.
      const host = build(`${html}${html.replaceAll("<details>", "<details open>")}`);
      const all = [...host.querySelectorAll("details")];
      const [d, twin] = [all[all.length / 2 - 1], all.at(-1)] as [
        HTMLDetailsElement,
        HTMLDetailsElement,
      ];
      const shut = d.getBoundingClientRect().height;
      const open = twin.getBoundingClientRect().height;
      expect(open).toBeGreaterThan(shut + 20);

      const opened = await sample(d);
      expect([
        d.open,
        glided(opened.heights, shut, open),
        snapped(opened.heights, shut, open),
      ]).toEqual([true, opens, !opens]);
      expect(opened.heights.at(-1)).toBeCloseTo(open, 1);

      const closed = await sample(d);
      expect([
        d.open,
        glided(closed.heights, open, shut),
        snapped(closed.heights, open, shut),
      ]).toEqual([false, shuts, !shuts]);
      // What it opens stays drawn until the glide reaches the shut height.
      expect([closed.heights.at(-1), closed.undrawn.filter((h) => h > shut + 0.5)]).toEqual([
        shut,
        [],
      ]);
    },
    20_000,
  );

  it("opens a section that shares a name and shuts the open one, one at a time", async () => {
    const el = build(
      `<details name="settings" open><summary>Sources</summary>${words}</details>` +
        `<details name="settings"><summary>Languages</summary>${words}</details>`,
    );
    const [a, b] = [...el.querySelectorAll("details")] as [HTMLDetailsElement, HTMLDetailsElement];
    await userEvent.click(q(b, "summary"));
    expect([a.open, b.open]).toEqual([false, true]);
    await userEvent.click(q(a, "summary"));
    expect([a.open, b.open]).toEqual([true, false]);
  });

  it("glides a section's content on the medium token and the out curve", () => {
    const d = q(build(`<details><summary>What changed</summary>${words}</details>`), "details");
    const content = getComputedStyle(d, "::details-content");
    const out = getComputedStyle(
      q(build('<i style="transition-timing-function: var(--cp-ease-out)"></i>'), "i"),
    ).transitionTimingFunction;
    expect([
      content.transitionProperty,
      content.transitionDuration,
      content.transitionTimingFunction.startsWith(`${out}, `),
      content.overflowY,
    ]).toEqual(["block-size, content-visibility", "0.24s, 0.24s", true, "clip"]);
  });

  it.runIf(server.browser === "chromium")(
    "opens and shuts at once under reduced motion",
    async () => {
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      const host = build(
        `<details><summary>What changed</summary>${words}</details>` +
          `<details open><summary>What changed</summary>${words}</details>`,
      );
      const [d, twin] = [...host.querySelectorAll("details")] as [
        HTMLDetailsElement,
        HTMLDetailsElement,
      ];
      const opened = await sample(d);
      expect(opened.heights[0]).toBeCloseTo(twin.getBoundingClientRect().height, 1);
    },
  );

  it("leaves a focused field's ring inside an open section unclipped", async () => {
    const d = q(
      build(
        '<details open><summary>Owner sign-in</summary><div><input class="cp-input" aria-label="Username"></div></details>',
      ),
      "details",
    );
    const input = q(d, "input");
    await userEvent.click(input);
    const style = getComputedStyle(d, "::details-content");
    const field = input.getBoundingClientRect();
    const content = q(d, "div").getBoundingClientRect();
    const room =
      Number.parseFloat(getComputedStyle(input).outlineWidth) +
      Number.parseFloat(getComputedStyle(input).outlineOffset);
    expect(room).toBeGreaterThan(0);
    // The clip runs at the content box's padding edge, `room` above and below
    // the field, and not at all across it.
    expect([style.overflowX, style.paddingTop, style.paddingBottom]).toEqual([
      "visible",
      `${String(room)}px`,
      `${String(room)}px`,
    ]);
    expect([field.left - content.left, field.top - content.top]).toEqual([0, 0]);
  });
});
