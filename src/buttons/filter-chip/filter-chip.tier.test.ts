import { expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { TIER } from "../../core/test-helpers/tier.js";
import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const button = () =>
  '<button class="cp-filter-chip" type="button" aria-pressed="false">Releases</button>';
const link = () => '<a class="cp-filter-chip" href="#releases">Releases</a>';
// The test's own sheet comes after the system's, so it wins at equal weight.
const STILL = "<style>.cp-filter-chip, .cp-filter-chip::after { transition: none; }</style>";

const HEIGHT = TIER === "coarse" ? 44 : 26;

it(`is ${String(HEIGHT)}px tall under a ${TIER} pointer, as the button is`, () => {
  const host = build(button() + link());
  const height = (el: Element) => el.getBoundingClientRect().height;
  expect([height(q(host, "button")), height(q(host, "a"))]).toEqual([HEIGHT, HEIGHT]);
});

it(`${TIER === "coarse" ? "leaves a hovered link as it rests" : "washes a hovered link, strengthens its edge and inks its mark"} under a ${TIER} pointer`, async () => {
  const a = q(build(STILL + link()), "a");
  await userEvent.hover(a);
  const cs = getComputedStyle(a);
  const mark = getComputedStyle(a, "::after");
  expect([cs.borderTopColor, cs.backgroundColor, mark.backgroundColor]).toEqual(
    TIER === "coarse"
      ? [resolved("var(--cp-line)"), "rgba(0, 0, 0, 0)", resolved("var(--cp-ink-muted)")]
      : [resolved("var(--cp-border-strong)"), "rgba(0, 0, 0, 0)", resolved("var(--cp-ink)")],
  );
  expect(cs.backgroundImage === "none").toBe(TIER === "coarse");
  await userEvent.unhover(a);
});
