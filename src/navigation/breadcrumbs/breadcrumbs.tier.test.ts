import { expect, it } from "vitest";

import { TARGET, TIER } from "../../core/test-helpers/tier.js";
import { build, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

/** How far a press reaches `a` from its centre, sampled every quarter pixel
 *  along each axis: [width, height]. */
function pressSize(a: HTMLElement): [number, number] {
  const b = a.getBoundingClientRect();
  const x = b.left + b.width / 2;
  const y = b.top + b.height / 2;
  const reach = (dx: number, dy: number): number => {
    let d = 0;
    while (
      d < 80 &&
      a.contains(document.elementFromPoint(x + dx * (d + 0.25), y + dy * (d + 0.25)))
    ) {
      d += 0.25;
    }
    return d;
  };
  return [reach(-1, 0) + reach(1, 0) + 0.25, reach(0, -1) + reach(0, 1) + 0.25];
}

it(`makes each level a ${TIER} target of ${String(TARGET)}px, its line wrapped or not`, () => {
  const el = build(
    '<div style="padding: 4rem; inline-size: 9rem"><nav class="cp-crumbs"><a href="#">TV</a><a href="#">Library</a><a href="#">Frieren</a><a href="#">Season 1</a><span aria-current="page">Episode 7</span></nav><p>Under the trail.</p></div>',
  );
  const links = [...el.querySelectorAll<HTMLElement>(".cp-crumbs a")];
  const lines = new Set(links.map((a) => Math.round(a.getBoundingClientRect().top)));
  expect(lines.size).toBeGreaterThan(1);
  for (const a of links) {
    const [w, h] = pressSize(a);
    expect(w, a.textContent).toBeGreaterThanOrEqual(TARGET - 0.5);
    expect(h, a.textContent).toBeGreaterThanOrEqual(TARGET - 0.5);
  }
});
