import { describe, expect, it } from "vitest";

import { APP_STYLE, SEEDS_AND_LOGO } from "./test-helpers/fixtures.js";
import { checkCSS } from "./testing.js";

const IMPORT = '@import url("@cplieger/ui/css/system");\n';
const details = (css: string, glyphs?: readonly string[]): string[] =>
  checkCSS(css, glyphs === undefined ? {} : { glyphs }).map((f) => `${f.where}: ${f.detail}`);

describe("checkCSS on an app's stylesheet", () => {
  it("passes the stylesheet that holds only the seeds, its logo drawn by .cp-mark", () => {
    expect(checkCSS(SEEDS_AND_LOGO.css)).toEqual([]);
  });

  it("fails an app rule beyond the seeds, even one built from shared tokens", () => {
    expect(checkCSS(APP_STYLE.css)).toEqual([
      { rule: "css", where: ".app-board", detail: "a rule of the app's own" },
    ]);
  });

  it.each([
    `${IMPORT}/* seeds */\n:root { --cp-accent-h: 200; --cp-neutral-c: 0.012; }`,
    '@charset "utf-8";\n@import "@cplieger/ui/css/system.css";\n:root { --cp-accent-c: .137; }',
    "@import url(../node_modules/@cplieger/ui/css/system.css);\n:root { --cp-brand-h: -20; }",
    ":root { --cp-accent-h: 200; }\n/* a } in a comment, and .app-x { } */\n:root { --cp-danger-c: 0.2 }",
    '[data-tone="best"] {\n  --cp-tone-h: 162;\n  --cp-tone-c: 0.11;\n}',
    '[data-tone = "best"] { --cp-tone-h: 162; }\n[ data-tone=best ] { --cp-tone-c: 0.11; }',
  ])("passes %s", (css) => {
    expect(details(css)).toEqual([]);
  });

  it.each([
    [":root { --cp-accent-h: 200; color: red; }", ":root: color is no seed"],
    [":root { --cp-surface-page: white; }", ":root: --cp-surface-page is no seed"],
    [":root {\n  --sx-gap: 1rem;\n}\n", ":root: --sx-gap is no seed"],
    [":root {\n  --cp-radius-control: 0;\n}\n", ":root: --cp-radius-control is no seed"],
    [":root { --cp-accent-h: var(--x); }", ":root: --cp-accent-h is no bare number"],
    [":root { --cp-accent-h: 255.; }", ":root: --cp-accent-h is no bare number"],
    [":root {\n  --cp-accent-h: 255 !important;\n}\n", ":root: --cp-accent-h is !important"],
    ['@import "./mine.css";', "@import: only the system stylesheet's @import is an app's at-rule"],
    [
      '@import url("https://cdn.example/@cplieger/ui/css/system.css");',
      "@import: only the system stylesheet's @import is an app's at-rule",
    ],
    [
      '@import " https://example.org/node_modules/@cplieger/ui/css/system.css";',
      "@import: only the system stylesheet's @import is an app's at-rule",
    ],
    [
      "@media (width < 40rem) { :root { --cp-accent-h: 1; } }",
      "@media: only the system stylesheet's @import is an app's at-rule",
    ],
    [".sx-card {\n  gap: 1rem;\n}\n", ".sx-card: a rule of the app's own"],
    [
      '[data-series="3"] {\n  --cp-accent-h: 30;\n}\n',
      '[data-series="3"]: a rule of the app\'s own',
    ],
    ['[data-tone="danger"] { --cp-tone-h: 10; }', '[data-tone="danger"]: ui draws the danger tone'],
    [
      '[data-tone="best"] { color: green; }',
      '[data-tone="best"]: a tone sets only --cp-tone-h and --cp-tone-c, not color',
    ],
    [":root { .app-x { color: red; } }", ":root: a rule outside a selector and its declarations"],
    ['.cp-stack { content: "}"; gap: 0; }', ".cp-stack: a rule of the app's own"],
  ])("fails %s", (css, want) => {
    expect(details(css)).toEqual([want]);
  });

  describe("with the glyphs the app declares", () => {
    const glyphs = ["circle-x", "triangle-alert"];

    it.each([
      '[data-cp-icon="circle-x"] {\n  --cp-icon-image: url("@cplieger/ui/icons/svg/circle-x.svg");\n}\n',
      '[data-cp-icon="triangle-alert"] {\n  --cp-icon-image: url("../node_modules/@cplieger/ui/icons/svg/triangle-alert.svg");\n}\n',
    ])("passes %s", (css) => {
      expect(details(css, glyphs)).toEqual([]);
    });

    it.each([
      [
        '[data-cp-icon="circle-x"] {\n  mask: none;\n}\n',
        '[data-cp-icon="circle-x"]: a glyph sets only --cp-icon-image, not mask',
      ],
      [
        '[data-cp-icon="circle-x"] {\n  --cp-icon-image: url("data:image/svg+xml,x");\n}\n',
        '[data-cp-icon="circle-x"]: --cp-icon-image is not ui\'s icons/svg/circle-x.svg',
      ],
      [
        '[data-cp-icon="circle-x"] {\n  --cp-icon-image: url("@cplieger/ui/icons/svg/settings.svg");\n}\n',
        '[data-cp-icon="circle-x"]: --cp-icon-image is not ui\'s icons/svg/circle-x.svg',
      ],
      [
        '[data-cp-icon="circle-x"] {\n  --cp-icon-image: url(" https://example.org/node_modules/@cplieger/ui/icons/svg/circle-x.svg");\n}\n',
        '[data-cp-icon="circle-x"]: --cp-icon-image is not ui\'s icons/svg/circle-x.svg',
      ],
      [
        '[data-cp-icon="settings"] {\n  --cp-icon-image: url("@cplieger/ui/icons/svg/settings.svg");\n}\n',
        '[data-cp-icon="settings"]: a rule of the app\'s own',
      ],
    ])("fails %s", (css, want) => {
      expect(details(css, glyphs)).toEqual([want]);
    });

    it("fails a declared glyph ui does not ship", () => {
      const css =
        '[data-cp-icon="made-up"] { --cp-icon-image: url("@cplieger/ui/icons/svg/made-up.svg"); }';
      expect(details(css, ["made-up"])).toEqual([
        '[data-cp-icon="made-up"]: a rule of the app\'s own',
      ]);
    });
  });
});
