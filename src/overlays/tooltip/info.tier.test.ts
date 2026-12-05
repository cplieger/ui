import { expect, it } from "vitest";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

it(`keeps an info glyph's text size and gives a ${TIER} pointer a ${String(TARGET)}px target`, () => {
  const el = build(
    '<p>Seeders<span class="cp-info" tabindex="0" role="img" aria-label="About seeders" data-cp-tip="People sharing the release right now" data-cp-tip-toggle></span></p>',
  );
  const glyph = q(el, ".cp-info");
  const size = glyph.getBoundingClientRect().width;
  expect(size).toBeCloseTo(Number.parseFloat(getComputedStyle(glyph).fontSize), 1);
  const reach = size - 2 * Number.parseFloat(getComputedStyle(glyph, "::after").left);
  expect(reach).toBeCloseTo(TARGET, 1);
});
