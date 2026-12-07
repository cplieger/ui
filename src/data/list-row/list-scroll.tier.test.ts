import { describe, expect, it } from "vitest";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const FOOT = '<button class="cp-button" data-size="sm" type="button">Show older</button>';

// The foot's action grows to a finger's size under touch, and the box's
// end padding with it, so the tier is the engine's own (TIER).
describe(`list scroll region under a ${TIER} pointer`, () => {
  it("brings a focused row into view clear of the foot", () => {
    const links = Array.from(
      { length: 40 },
      (_, i) => `<li><a class="cp-list-row" href="#r${String(i)}">Entry ${String(i)}</a></li>`,
    ).join("");
    const region = q(
      build(
        `<div class="cp-list-scroll" style="--cp-list-h: 16rem"><ul class="cp-list" data-surface="plain">${links}</ul><div class="cp-list-foot">${FOOT}</div></div>`,
      ),
      ".cp-list-scroll",
    );
    const foot = q(region, ".cp-list-foot");
    expect(q(foot, "button").getBoundingClientRect().height).toBeGreaterThanOrEqual(TARGET);
    // The row's own ring is drawn inside it; a ring outside a control,
    // the base rule's, stands this far past its box.
    const ring = 4;
    for (const n of [12, 20]) {
      const row = q(region, `a[href="#r${String(n)}"]`);
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
      expect(row.getBoundingClientRect().bottom + ring).toBeLessThanOrEqual(
        foot.getBoundingClientRect().top + 0.5,
      );
    }
    const last = q(region, 'a[href="#r39"]');
    last.scrollIntoView({ block: "nearest" });
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      foot.getBoundingClientRect().top + 0.5,
    );
  });
});
