import { afterEach, describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { installTooltips } from "./tooltip.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    tap: (at: { x: number; y: number }) => Promise<void>;
  }
}

useSystemSheet();

let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
});

const WORDS = "People sharing the release right now";

describe("info glyph with a real touchscreen", () => {
  it("toggles its tip at a tap, with no box drawn while it shows", async () => {
    installTooltips({ signal: life.signal });
    const el = build(
      `<p>Seeders<button type="button" class="cp-info" data-cp-tip="${WORDS}" data-cp-tip-toggle><span class="cp-visually-hidden">About seeders</span></button></p>`,
    );
    const glyph = q(el, ".cp-info");
    const tip = q(document, ".cp-tooltip");
    const at = () => {
      const b = glyph.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    };
    await server.commands.tap(at());
    await expect.poll(() => tip.matches(":popover-open")).toBe(true);
    expect(tip.textContent).toBe(WORDS);
    expect(glyph.getAttribute("aria-describedby")).toBe(tip.id);
    expect(getComputedStyle(glyph).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await server.commands.tap(at());
    await expect.poll(() => tip.matches(":popover-open")).toBe(false);
  });
});
