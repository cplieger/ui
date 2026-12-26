import { expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const word = "Donaudampfschifffahrtsgesellschaftskapitaenswitwe";
// The chip pops as it arrives, which would scale what is read here.
const chip = `<span class="cp-token" data-value="${word}" style="animation: none"><span>${word}</span><button type="button" aria-label="Remove"></button></span>`;
const field = `<div class="cp-tokens">${chip}<input type="text" aria-label="Tags"></div>`;

it.each([
  { place: "a narrow field", html: `<div style="inline-size: 16rem">${field}</div>` },
  {
    place: "a field sized by its content in a toolbar",
    html: `<div class="cp-toolbar" style="inline-size: 16rem">${field}</div>`,
  },
])("breaks a chip's one long word inside $place, clear of its Remove", ({ html }) => {
  const host = build(html, "light");
  const box = (selector: string): DOMRect => q(host, selector).getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(q(host, ".cp-token > span"));
  const lines = [...words.getClientRects()];
  const remove = box(".cp-token > button");
  expect(box(".cp-tokens").width).toBeLessThanOrEqual(256);
  expect(lines.length).toBeGreaterThan(1);
  expect(Math.max(...lines.map((line) => line.right))).toBeLessThanOrEqual(remove.left);
  expect(remove.width).toBe(24);
  expect(box(".cp-token").right).toBeLessThanOrEqual(box(".cp-tokens").right);
});
