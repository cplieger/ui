import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";

import { describe, expect, it } from "vitest";

import {
  backStrip,
  buildGallery,
  drawnClasses,
  focusMain,
  frameNames,
  nameMain,
  pageNames,
  templateNames,
  withBackStrip,
} from "./build.js";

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
      /* a script sets .flip; the .roll below is a comment too */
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
    expect(nameMain('<main><h1 id="top" class="t">Top</h1></main>')).toBe(
      '<main aria-labelledby="top"><h1 id="top" class="t">Top</h1></main>',
    );
    expect(nameMain('<main><h1 data-id="x">Top</h1></main>')).toBe(
      '<main aria-labelledby="g-title"><h1 id="g-title" data-id="x">Top</h1></main>',
    );
  });

  it("leaves a main whose heading a module writes for the page to name", () => {
    const screen = '<main class="cp-gate"><section></section></main>';
    expect(nameMain(screen)).toBe(screen);
  });

  it("refuses a page with no main", () => {
    expect(() => nameMain("<h1>Top</h1>")).toThrow(TypeError);
  });
});

describe("focusMain", () => {
  it("keeps a main's own id and tabindex, and gives a main without them g-main and -1", () => {
    expect(focusMain('<main class="cp-main" id="main" tabindex="-1">x</main>')).toEqual({
      body: '<main class="cp-main" id="main" tabindex="-1">x</main>',
      id: "main",
    });
    expect(focusMain('<main class="play">x</main>')).toEqual({
      body: '<main id="g-main" tabindex="-1" class="play">x</main>',
      id: "g-main",
    });
  });
});

describe("withBackStrip", () => {
  const strip = backStrip("index.html#icons");

  it("puts the strip after the skip link, which stays the first Tab stop", () => {
    const page =
      '<body>\n    <!-- region: skip -->\n    <a class="cp-skip" href="#main">Skip</a>\n    <div class="cp-app"></div>';
    expect(withBackStrip(page, strip)).toBe(
      `<body>\n    <!-- region: skip -->\n    <a class="cp-skip" href="#main">Skip</a>\n    ${strip}\n    <div class="cp-app"></div>`,
    );
  });

  it("puts the strip first in a body with no skip link", () => {
    expect(withBackStrip("<body>\n<main></main>", strip)).toBe(
      `<body>\n    ${strip}\n<main></main>`,
    );
  });

  it("refuses a page with no body", () => {
    expect(() => withBackStrip("<main></main>", strip)).toThrow(TypeError);
  });
});

describe("buildGallery's demo pages", () => {
  it("frames no page, links each demo page from a card and each back to that card", async () => {
    const out = await mkdtemp(join(tmpdir(), "gallery-"));
    try {
      await buildGallery(out);
      const read = (page: string): Promise<string> => readFile(join(out, `${page}.html`), "utf8");
      const framed: string[] = [];
      const opened = new Map<string, string>();
      for (const page of pageNames) {
        const html = await read(page);
        if (/<iframe\b/.test(html)) {
          framed.push(page);
        }
        for (const card of html.matchAll(
          /<div class="card[^"]*" id="([^"]+)"[^]*?(?=<div class="card|<\/section>)/g,
        )) {
          for (const [, to = ""] of card[0].matchAll(
            /<a class="cp-button" href="([^"]+)" data-demo>/g,
          )) {
            opened.set(to.replace(/\.html$/, ""), `${page}.html#${card[1] ?? ""}`);
          }
        }
      }
      const wrong: string[] = [];
      for (const demo of [...frameNames, ...templateNames]) {
        const html = await read(demo);
        const back = /<nav class="g-back" aria-label="Gallery"><a href="([^"]+)">/.exec(html)?.[1];
        const to = back === undefined ? "" : normalize(join(dirname(demo), back));
        if (to !== opened.get(demo)) {
          wrong.push(`${demo}: back to ${to}, opened from ${opened.get(demo) ?? "no card"}`);
        }
      }
      expect({ framed, wrong }).toEqual({ framed: [], wrong: [] });
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  }, 60_000);
});
