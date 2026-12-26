import { expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

it("breaks a chip's one long word inside the field, clear of its Remove", () => {
  const word = "Donaudampfschifffahrtsgesellschaftskapitaenswitwe";
  // The chip pops as it arrives, which would scale what is read here.
  const host = build(
    `<div class="cp-tokens" style="inline-size: 12rem"><span class="cp-token" data-value="${word}" style="animation: none"><span>${word}</span><button type="button" aria-label="Remove"></button></span><input type="text" aria-label="Tags"></div>`,
    "light",
  );
  const box = (selector: string): DOMRect => q(host, selector).getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(q(host, ".cp-token > span"));
  const lines = [...words.getClientRects()];
  expect(lines.length).toBeGreaterThan(1);
  expect(Math.max(...lines.map((line) => line.right))).toBeLessThanOrEqual(
    box(".cp-token > button").left,
  );
  expect(box(".cp-token > button").width).toBe(24);
  expect(box(".cp-token").right).toBeLessThanOrEqual(box(".cp-tokens").right);
});
