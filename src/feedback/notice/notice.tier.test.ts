import { describe, expect, it } from "vitest";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { build, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const reasonsBanner = (cls: string) =>
  `<div ${cls} data-tone="warning" style="inline-size: 40rem"><strong><span class="cp-icon"></span>Reachable from the internet</strong><ul><li>It answers on a public address.</li></ul><small>Seen today. <a href="#a">How to limit access</a></small></div>`;

const VARIANT = 'class="cp-notice" data-variant="banner"';

describe("notice", () => {
  // Where a press lands, sampled every quarter pixel from the link's centre.
  const pressHeight = (a: HTMLElement): number => {
    const b = a.getBoundingClientRect();
    const x = b.left + b.width / 2;
    let up = 0;
    let down = 0;
    while (a.contains(document.elementFromPoint(x, b.top + b.height / 2 - up - 0.25))) {
      up += 0.25;
    }
    while (a.contains(document.elementFromPoint(x, b.top + b.height / 2 + down + 0.25))) {
      down += 0.25;
    }
    return up + down + 0.25;
  };

  it(`makes a notice's foot link a ${TIER} target of ${String(TARGET)}px`, () => {
    const el = build(
      `<div style="padding-block: 3rem"><div ${VARIANT} data-tone="danger"><span class="cp-icon"></span><span><strong>Store full</strong> <small>Last seen 2m ago. <a href="#s">Details and fix</a></small></span></div>${reasonsBanner(VARIANT)}</div>`,
    );
    for (const a of el.querySelectorAll<HTMLElement>("small a")) {
      expect(pressHeight(a)).toBeGreaterThanOrEqual(TARGET - 0.5);
    }
  });
});
