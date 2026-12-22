import { afterEach, describe, expect, it } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const root = document.documentElement;
// Firefox 159 ships no interpolate-size, so a section there opens and shuts
// at once; WebKit 27.2 glides one open and shuts it at once (design.md).
const opens = CSS.supports("interpolate-size: allow-keywords");
const shuts = opens && server.browser !== "webkit";

// A negative `--t-delay` starts a press's glide that far into its course, so
// a read in the press's own task sees one known moment of it at any frame
// rate; a section marked `t-still` does not glide.
const moments = document.createElement("style");
moments.textContent = `.cp details::details-content { transition-delay: var(--t-delay, 0s); }
.cp details.t-still::details-content { transition: none; }`;

afterEach(async () => {
  moments.remove();
  root.style.removeProperty("--cp-dur-medium");
  if (server.browser === "chromium") {
    await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  }
});

const words = "<p>Replaced the web release by the BD remux: 24 episodes, dual audio.</p>";

/** Puts `d` at rest, shut when `opening` and open when not, then presses its
 *  summary with the glide started `into` ms in. Returns whether `d` is open
 *  after the press, its height at rest before, its height and whether what
 *  it opens is drawn in the press's own task, and its height at rest after. */
function press(d: HTMLDetailsElement, opening: boolean, into: number) {
  const content = q(d, ":scope > summary + *");
  const rest = (): number => {
    d.classList.add("t-still");
    const h = d.getBoundingClientRect().height;
    d.classList.remove("t-still");
    return h;
  };
  d.style.setProperty("--t-delay", `${String(-into)}ms`);
  d.open = !opening;
  const before = rest();
  q(d, ":scope > summary").click();
  const height = d.getBoundingClientRect().height;
  const drawn = content.checkVisibility();
  return { open: d.open, before, height, drawn, after: rest() };
}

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
    (_, html) => {
      root.style.setProperty("--cp-dur-medium", "600ms");
      document.head.append(moments);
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

      for (const [opening, from, to, glides] of [
        [true, shut, open, opens],
        [false, open, shut, shuts],
      ] as const) {
        const reads = [60, 180, 300, 599].map((into) => press(d, opening, into));
        const step = Math.sign(to - from);
        const where = (h: number): string =>
          Math.abs(h - to) < 0.5
            ? "rest"
            : (h - from) * step > 0.5 && (to - h) * step > 0.5
              ? "between"
              : "outside";
        const heights = reads.map((r) => r.height);
        expect(heights.map(where)).toEqual(
          glides ? ["between", "between", "between", "rest"] : ["rest", "rest", "rest", "rest"],
        );
        expect(heights).toEqual(heights.toSorted((a, b) => (a - b) * step));
        expect(reads.map((r) => [r.open, r.before, r.after])).toEqual(
          reads.map(() => [opening, expect.closeTo(from, 1), expect.closeTo(to, 1)]),
        );
        // What it opens is drawn at each of these heights above the shut one.
        expect(reads.filter((r) => !r.drawn && r.height > shut + 0.5)).toEqual([]);
      }
    },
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
    const delay = content.transitionDelay;
    d.setAttribute("open", "");
    expect([
      content.transitionProperty,
      content.transitionDuration,
      [delay, content.transitionDelay],
      content.transitionTimingFunction.startsWith(`${out}, `),
      content.overflowY,
    ]).toEqual([
      "block-size, content-visibility",
      "0.24s, 0.24s",
      ["0s, 0s", "0s, 0s"],
      true,
      "clip",
    ]);
  });

  it.runIf(server.browser === "chromium")(
    "opens and shuts at once under reduced motion",
    async () => {
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      document.head.append(moments);
      const host = build(
        `<details><summary>What changed</summary>${words}</details>` +
          `<details open><summary>What changed</summary>${words}</details>`,
      );
      const [d, twin] = [...host.querySelectorAll("details")] as [
        HTMLDetailsElement,
        HTMLDetailsElement,
      ];
      const shut = d.getBoundingClientRect().height;
      const open = twin.getBoundingClientRect().height;
      expect([press(d, true, 0).height, press(d, false, 0).height]).toEqual([
        expect.closeTo(open, 1),
        shut,
      ]);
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
