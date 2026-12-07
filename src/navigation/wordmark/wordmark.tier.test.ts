import { expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

it(`keeps a ${TIER} pointer's minimum press width when a narrow screen drops the name`, async () => {
  await page.viewport(308, 560);
  onTestFinished(() => page.viewport(1280, 720));
  const host = build(
    '<header class="cp-header"><a class="cp-wordmark" href="#"><span class="cp-mark" aria-hidden="true">R</span><span class="cp-hidden-narrow">Release tracker</span></a></header>',
  );
  const link = q(host, "a");
  const mark = q(host, ".cp-mark").getBoundingClientRect();
  const box = link.getBoundingClientRect();
  expect([box.width, box.height]).toEqual([TARGET, TARGET]);
  expect(mark.left).toBeCloseTo(box.left, 0);
});
