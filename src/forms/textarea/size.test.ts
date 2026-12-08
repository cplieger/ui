import { afterEach, describe, expect, it } from "vitest";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { enhanceTextarea } from "./textarea.js";

useSystemSheet();

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.documentElement.removeAttribute("data-pointer");
});

const px = (v: string): number => Number.parseFloat(v);

// The design's text area: 2.2 controls tall when empty, body leading, and
// at most ten lines plus 1rem, its border included, before it scrolls.
describe.each(["fine", "coarse"] as const)("textarea.cp-input, %s pointer", (pointer) => {
  it("is 2.2 controls tall when empty and ten body lines tall at most", async () => {
    document.documentElement.dataset["pointer"] = pointer;
    const host = build(
      '<div class="cp-field"><label class="cp-label" for="t">Note</label><textarea class="cp-input" id="t"></textarea></div>',
    );
    const area = q(host, "textarea") as HTMLTextAreaElement;
    enhanceTextarea(area, { signal: life.signal });
    const root = getComputedStyle(document.documentElement);
    const rem = px(root.fontSize);
    const control = px(root.getPropertyValue("--cp-control-h")) * rem;
    const style = getComputedStyle(area);
    const leading = px(style.lineHeight);
    expect(leading / px(style.fontSize)).toBeCloseTo(1.55, 2);
    expect(area.offsetHeight).toBeCloseTo(control * 2.2, 0);
    area.value = Array.from({ length: 15 }, (_, i) => `Line ${String(i + 1)}`).join("\n");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    await expect.poll(() => area.offsetHeight).toBeCloseTo(10 * leading + rem, 0);
    expect(area.scrollHeight).toBeGreaterThan(area.clientHeight);
  });
});
