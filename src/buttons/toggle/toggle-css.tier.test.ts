import { expect, it } from "vitest";

import { TIER } from "../../core/test-helpers/tier.js";
import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const kinds = [
  'data-kind="pin" aria-label="Pin"',
  'data-kind="favourite" aria-label="Favourite"',
  'data-kind="theme" aria-label="Theme"',
  'data-motion="ring" data-tone="accent"',
];
const toggle = (attrs: string, words: string) =>
  `<button class="cp-button cp-toggle" data-variant="quiet" ${attrs} type="button" aria-pressed="false"><span class="cp-icon" aria-hidden="true"></span><span class="cp-icon" data-part="on" aria-hidden="true"></span>${words}</button>`;

it(`sits a whole number of pixels into its button under a ${TIER} pointer`, () => {
  const el = build(
    `<p>${kinds.map((k) => toggle(k, "")).join("")}</p>` +
      `<p>${kinds.map((k) => toggle(k, "Notify me")).join("")}</p>` +
      `<p>${kinds.map((k) => toggle(`${k} data-size="sm"`, "")).join("")}</p>` +
      `<p>${kinds.map((k) => toggle(`${k} data-size="sm"`, "Notify me")).join("")}</p>` +
      `<header class="cp-header">${kinds.map((k) => toggle(k, "")).join("")}</header>`,
  );
  const off: string[] = [];
  for (const b of el.querySelectorAll<HTMLElement>("button")) {
    for (const pressed of ["false", "true"]) {
      b.setAttribute("aria-pressed", pressed);
      const icon = q(b, pressed === "true" ? '[data-part="on"]' : ".cp-icon:not([data-part])");
      const r = icon.getBoundingClientRect();
      const box = b.getBoundingClientRect();
      const inset = [r.top - box.top, r.left - box.left, r.width, r.height];
      if (!inset.every((v) => Number.isInteger(v))) {
        off.push(`${b.outerHTML.slice(0, 90)} ${pressed}: ${inset.join(" ")}`);
      }
    }
  }
  expect(off).toEqual([]);
});
