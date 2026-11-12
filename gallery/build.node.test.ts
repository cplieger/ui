import { describe, expect, it } from "vitest";

import { drawnClasses } from "./build.js";

describe("drawnClasses", () => {
  it("lists every class a selector names, whatever its prefix", () => {
    const css = `
      .loader { color: red; }
      .card.wide > .g-row:is(.boot-trio, .f-box) span { gap: 0; }
      @media (width < 40rem) { .screen.is-full .boot { scale: 1.25; } }
      .cog-turn { & .turning { rotate: 0deg; } }
    `;
    expect(drawnClasses(css)).toEqual([
      "boot",
      "boot-trio",
      "card",
      "cog-turn",
      "f-box",
      "g-row",
      "is-full",
      "loader",
      "screen",
      "turning",
      "wide",
    ]);
  });

  it("leaves out the library's classes and names that are not selectors", () => {
    const css = `
      /* gallery.js sets .flip; the .roll below is a comment too */
      .cp-button[data-icon=".spin"] { mask: url("icons/svg/check.svg"); }
      @keyframes twirl { 12.5% { rotate: 45deg; } }
      :root { --ease: linear(0, 0.5, 1); }
      a[href$=".html"] { color: inherit; }
    `;
    expect(drawnClasses(css)).toEqual([]);
  });
});
