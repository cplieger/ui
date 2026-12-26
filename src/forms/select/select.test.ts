import { expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const LONG = "Sonarr or Radarr took a release from the feed of another server";
const SELECT = `<div class="cp-select"><select class="cp-input" aria-label="Message"><option>Short</option><option>${LONG}</option></select></div>`;

// A select is as wide as its longest option by itself, so on a phone a long
// one would push the field past its panel.
it("keeps a select with a long option inside its field", () => {
  const host = build(`<div class="cp-field" style="inline-size: 12rem">${SELECT}</div>`, "light");
  const field = q(host, ".cp-field").getBoundingClientRect();
  const select = q(host, "select").getBoundingClientRect();
  expect([select.left, select.width]).toEqual([field.left, field.width]);
});

// A table scrolls in its panel, so its columns need not squeeze a picker
// until its words are gone.
it("leaves a select in a table cell as wide as its longest option", () => {
  const cell = "A cell whose words fill the rest of a phone's width and more";
  const host = build(
    `<div class="cp-panel" data-flush style="inline-size: 20rem"><table class="cp-table"><tbody><tr><td style="white-space: nowrap">${cell}</td><td>${SELECT}</td></tr></tbody></table></div><div style="display: inline-block">${SELECT}</div>`,
    "light",
  );
  const [inTable, alone] = [...host.querySelectorAll("select")].map((s) => s.offsetWidth);
  expect(inTable).toBe(alone);
});
