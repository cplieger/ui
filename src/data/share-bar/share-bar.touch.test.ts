import { afterEach, describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { enhanceShareBar } from "./share-bar.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    tap: (at: { x: number; y: number }) => Promise<void>;
  }
}

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

describe("enhanceShareBar with a real touchscreen", () => {
  it("toggles a plain chip's tip with a tap", async () => {
    const box = document.createElement("div");
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      '<div class="cp-share"><div class="wrap"><table><thead><tr><th>Verdict</th><th>Copies</th></tr></thead><tbody>' +
        '<tr data-series="1"><th scope="row"><a href="#best">On the best</a></th><td><data value="402">402</data></td></tr>' +
        '<tr data-tone="warning"><th scope="row">Withheld</th><td><data value="9">9</data></td></tr>' +
        "</tbody></table></div></div>",
    );
    document.body.append(box);
    enhanceShareBar(box.querySelector(".cp-share") as HTMLElement, { signal: life.signal });
    const withheld = box.querySelectorAll<HTMLElement>(
      ".cp-share-legend .cp-chip",
    )[1] as HTMLElement;
    const at = () => {
      const b = withheld.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    };
    const tip = () => document.querySelector(".cp-tooltip") as HTMLElement | null;
    await server.commands.tap(at());
    await expect.poll(() => tip()?.matches(":popover-open")).toBe(true);
    expect(tip()?.textContent).toBe("Withheld: 9, 2.2%");
    expect(location.hash).toBe("");
    await server.commands.tap(at());
    await expect.poll(() => tip()?.matches(":popover-open")).toBe(false);
  });
});
