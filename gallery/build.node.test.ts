import { describe, expect, it } from "vitest";

import { drawnClasses, nameMain } from "./build.js";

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

describe("nameMain", () => {
  it("names the main by its heading's own id, never a data-id", () => {
    expect(nameMain('<main><h1 id="top" class="t">Top</h1></main>', "Top")).toBe(
      '<main aria-labelledby="top"><h1 id="top" class="t">Top</h1></main>',
    );
    expect(nameMain('<main><h1 data-id="x">Top</h1></main>', "Top")).toBe(
      '<main aria-labelledby="g-title"><h1 id="g-title" data-id="x">Top</h1></main>',
    );
  });

  it("names a main whose heading a module writes by the page's title", () => {
    expect(nameMain('<main class="cp-gate"><section></section></main>', "Screen: sign-in")).toBe(
      '<main aria-label="Screen: sign-in" class="cp-gate"><section></section></main>',
    );
  });

  it("refuses a page with no main", () => {
    expect(() => nameMain("<h1>Top</h1>", "Top")).toThrow(TypeError);
  });
});
