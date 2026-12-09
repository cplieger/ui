import { describe, expect, it, onTestFinished } from "vitest";
import { cdp, page, server, userEvent } from "vitest/browser";

import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";
import { ABOUT, listRow, STACKS, status } from "./test-helpers/markup.js";

useSystemSheet();

const root = document.documentElement;
const box = (el: Element) => el.getBoundingClientRect();
// The test's own sheet comes after the system's, so it wins at equal weight.
const STILL = "<style>.cp-meta a { transition: none; }</style>";

describe("the about line", () => {
  it("keeps its links in the line's muted ink at rest", () => {
    const host = build(status(800));
    const link = q(host, 'a[href="#source"]');
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-ink-muted)"));
    expect(getComputedStyle(link).textDecorationLine).toBe("underline");
  });

  it("inks a link and its underline in the accent when the keyboard reaches it", async () => {
    // Tab from a known place: where focus last stood is the engine's.
    const host = build(`${STILL}<button type="button">Before</button>${status(800)}`);
    const link = q(host, 'a[href="#source"]');
    q(host, "button").focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(link);
    expect(getComputedStyle(link).color).toBe(resolved("var(--cp-accent-ink)"));
    expect(getComputedStyle(link).textDecorationColor).toBe(resolved("var(--cp-accent-ink)"));
  });

  it.each([800, 220])("ends a status line %ipx wide, on the line it wraps to too", (width) => {
    const footer = q(build(status(width)), ".cp-status");
    const about = q(footer, '[data-part="about"]');
    const end = box(footer).right - parseFloat(getComputedStyle(footer).paddingRight);
    expect(box(about).right).toBeCloseTo(end, 0);
    const first = q(footer, ":scope > span:first-child");
    expect(box(about).top >= box(first).bottom - 0.5).toBe(width < 300);
  });

  it("centres its parts under a gate's panel", () => {
    const host = build(
      `<main class="cp-gate" style="min-block-size: 0"><div class="cp-wordmark"><span class="cp-mark" aria-hidden="true">R</span>Release tracker</div><section class="cp-panel"><h1>Sign in</h1></section>${ABOUT.replace("<span class", "<p class").replace(/<\/span>$/, "</p>")}</main>`,
    );
    const gate = box(q(host, ".cp-gate"));
    const parts = [...q(host, '[data-part="about"]').children].map(box);
    const left = Math.min(...parts.map((r) => r.left));
    const right = Math.max(...parts.map((r) => r.right));
    expect((left + right) / 2).toBeCloseTo(gate.left + gate.width / 2, 0);
  });
});

it.each([
  ["the title", (link: string) => listRow(`${link}<small>kept</small>`)],
  ["the second line", (link: string) => listRow(`<span>Mushishi</span>${link}`)],
])("draws a start-cut link that is %s of a two-line row in its own order", (_name, row) => {
  const host = build(
    row('<a class="cp-truncate" data-cut="start" href="#t">/srv/media/anime/</a>'),
  );
  const text = q(host, 'a[href="#t"]').firstChild as Text;
  const left = (at: number) => {
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + 1);
    return range.getBoundingClientRect().left;
  };
  const lefts = Array.from(text.data, (_c, at) => left(at));
  expect(lefts).toEqual(lefts.toSorted((a, b) => a - b));
});

/** The colour of each CSS pixel of `el`'s paint, from one screenshot. */
async function paint(el: Element): Promise<(x: number, y: number) => string> {
  const shot = await page.screenshot({ element: el, base64: true, save: false });
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.drawImage(img, 0, 0);
  const scale = img.width / box(el).width;
  const px = ctx.getImageData(0, 0, img.width, img.height).data;
  return (x, y) => {
    const at = (Math.floor(y * scale) * img.width + Math.floor(x * scale)) * 4;
    return px.slice(at, at + 3).join(",");
  };
}

const firstGlyph = (a: Element): DOMRect => {
  const range = document.createRange();
  range.setStart(a.firstChild as Text, 0);
  range.setEnd(a.firstChild as Text, 1);
  return range.getBoundingClientRect();
};

describe.each([
  ["a <small> line", "small", ""],
  ["a .cp-meta line", "span", ' class="cp-meta"'],
] as const)("a link inside %s of a two-line row", (_name, tag, attrs) => {
  const row = (line: string) =>
    `<ul class="cp-list" style="inline-size: 16rem"><li><div class="cp-list-row"><span class="cp-cell-stack"><span>Mushishi</span>${line}</span></div></li></ul>`;
  const cut = attrs === "" ? ' class="cp-truncate"' : ' class="cp-meta cp-truncate"';

  it("keeps its words up to a cut line's ellipsis", async () => {
    const host = build(
      row(`<${tag}${cut}>From <a href="#m">a-very-long-release-group-name-here</a> today</${tag}>`),
    );
    const rowEl = q(host, ".cp-list-row");
    const line = q(host, ".cp-truncate");
    const r = box(rowEl);
    const l = box(line);
    const ink = await paint(rowEl);
    // The row's own fill, in its start padding beside the line.
    const ground = ink((l.left - r.left) / 2, (l.top + l.bottom) / 2 - r.top);
    // Halfway from the link's first glyph to the line's end, a cut line
    // still draws the link's words.
    const mid = (firstGlyph(q(line, "a")).left + l.right) / 2 - r.left;
    let drawn = false;
    for (let x = mid - 8; x <= mid + 8; x += 0.5) {
      for (let y = l.top - r.top + 1; y < l.bottom - r.top - 1; y += 0.5) {
        drawn ||= ink(x, y) !== ground;
      }
    }
    expect(drawn).toBe(true);
  });

  it("starts a wrapping line's link on the line of the words before it", () => {
    const host = build(
      row(
        `<${tag}${attrs}>By <a href="#m">the long named release group that encoded the whole season</a></${tag}>`,
      ),
    );
    const line = q(host, ".cp-cell-stack > :last-child");
    const by = document.createRange();
    by.setStart(line.firstChild as Text, 0);
    by.setEnd(line.firstChild as Text, 2);
    expect(firstGlyph(q(line, "a")).top).toBeCloseTo(by.getBoundingClientRect().top, 0);
  });
});

/** Every device pixel of `el`'s paint, from one screenshot. */
async function pixels(el: Element): Promise<Uint8ClampedArray> {
  const shot = await page.screenshot({ element: el, base64: true, save: false });
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d");
  if (ctx === null) {
    throw new Error("no 2d context");
  }
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height).data;
}

// Lines whose ink passes a Latin cap or baseline: stacked marks, scripts
// with no cap height, emoji, descenders, and a link's underline inside a
// line, each whole and cut.
const INKED = [
  ["a Vietnamese title", "<span>Ấp Bắc Quỳnh Ỗ</span>"],
  ["a cut Vietnamese title", '<span class="cp-truncate">Ấp Bắc Quỳnh Ỗ</span>'],
  [
    "a title of stacked marks",
    "<span>Z\u0308\u0302\u0303a\u0323\u0324\u0325 l\u030b\u0300\u0301</span>",
  ],
  [
    "a cut title of stacked marks",
    '<span class="cp-truncate">Z\u0308\u0302\u0303a\u0323\u0324\u0325 l\u030b\u0300\u0301</span>',
  ],
  ["a Japanese title", "<span>葬送のフリーレン</span>"],
  ["a cut Japanese title", '<span class="cp-truncate">葬送のフリーレン</span>'],
  ["a Devanagari title", "<span>हिन्दी शीर्षक</span>"],
  ["a cut Devanagari title", '<span class="cp-truncate">हिन्दी शीर्षक</span>'],
  ["an emoji title", '<span class="cp-truncate">\u{1f3ac} Frieren \u2728</span>'],
  ["a Latin title with descenders", "<span>Mushishi gypsy jqy</span>"],
  ["a title holding a link", '<span>Watch <a href="#t">Frieren gyp</a> now</span>'],
  ["a cut title link", '<span class="cp-truncate"><a href="#t">Frieren gyp</a></span>'],
  [
    "a cut title holding a far-underlined link",
    '<span class="cp-truncate">Watch <a href="#t" style="text-underline-offset: 0.7em">Frieren</a></span>',
  ],
] as const;
const MUTED_INK = [
  ["a muted line", '<small>By <a href="#m">Sonarr</a> gyp</small>'],
  ["a cut muted line", '<small class="cp-truncate">By <a href="#m">Sonarr</a> gyp</small>'],
] as const;

// Forced colours are emulated through the Chrome DevTools Protocol, which
// only Chromium speaks.
const MODES = [
  ["as set", () => Promise.resolve()],
  [
    "at twice the text size",
    () => {
      root.style.fontSize = "200%";
      onTestFinished(() => {
        root.style.removeProperty("font-size");
      });
    },
  ],
  [
    "in forced colours",
    async () => {
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "forced-colors", value: "active" }],
      });
      onTestFinished(async () => {
        await cdp().send("Emulation.setEmulatedMedia", { features: [] });
      });
    },
  ],
] as const;

describe.each([
  ["a list row", STACKS[0][1]],
  ["a title cell", STACKS[2][1]],
] as const)("in %s", (_stack, stack) => {
  describe.each(MODES)("%s", (mode, enter) => {
    it.skipIf(mode === "in forced colours" && server.browser !== "chromium").each(
      INKED.flatMap(([n, title]) =>
        MUTED_INK.flatMap(([m, muted]) => [
          [`${n} over ${m}`, title + muted],
          [`${n} under ${m}`, muted + title],
        ]),
      ),
    )("draws all the ink of %s", async (_name, lines) => {
      await enter();
      // At twice the size, as on a dense screen, an underline's row shows.
      // WebKit's runner can restart a link's underline fade mid-shot, so two
      // shots of one row differ there; the test compares ink, not the fade.
      const host = build(
        `${STILL.replace(".cp-meta a", ".cp-cell-stack a")}<div data-frame style="padding: 2rem; inline-size: 24rem; zoom: 2">${stack(lines)}</div>`,
      );
      // The padded frame round the lines, so ink past a line's box shows.
      const frame = q(host, "[data-frame]");
      const drawn = await pixels(frame);
      // The same lines with nothing clipped, neither by a clip nor by a cut
      // line's overflow.
      host.insertAdjacentHTML(
        "beforeend",
        "<style>.cp-cell-stack > * { clip-path: none !important; overflow: visible !important; }</style>",
      );
      const whole = await pixels(frame);
      let differ = 0;
      for (let at = 0; at < whole.length; at += 4) {
        for (let c = 0; c < 3; c += 1) {
          if (Math.abs((drawn[at + c] ?? 0) - (whole[at + c] ?? 0)) > 24) {
            differ += 1;
            break;
          }
        }
      }
      expect(drawn.length).toBe(whole.length);
      expect(differ).toBe(0);
    });
  });
});

describe("a cell's line holding a link beside an info glyph", () => {
  const G = (n: number) =>
    `<button type="button" class="cp-info" id="g${String(n)}" data-cp-tip="Kept" data-cp-tip-toggle><span class="cp-visually-hidden">About</span></button>`;
  const A = (n: number, attrs = "") =>
    `<a href="#m" id="a${String(n)}"${attrs}>Link ${String(n)}</a>`;
  const APART = "<code>x</code>";
  /** Each link and glyph of the line: whether it names an anchor, the part it
   *  and its ::after are placed beside, whether its press box takes the
   *  split, its ::after's layer and translation, its position and its
   *  glyph's ::before box. */
  const parts = (line: string) => {
    const host = build(
      `<div class="cp-cell-stack"><span>Frieren</span><small>${line}</small></div>`,
    );
    const small = q(host, "small");
    const all = [...small.querySelectorAll<HTMLElement>(":scope > :is(a, .cp-info)")];
    const v = (s: CSSStyleDeclaration, p: string) => s.getPropertyValue(p).trim() || "-";
    const beside = (s: CSSStyleDeclaration) =>
      all.find((el) => v(getComputedStyle(el), "anchor-name") === v(s, "--cp-beside"))?.id ?? "-";
    return [
      `line ${getComputedStyle(small).position}`,
      ...all.map((el) => {
        const cs = getComputedStyle(el);
        const after = getComputedStyle(el, "::after");
        return [
          el.id,
          v(cs, "anchor-name") === "none" ? "unnamed" : "named",
          `beside ${beside(cs)}`,
          `after ${beside(after)}`,
          v(cs, "--cp-press-x") === v(cs, "--cp-press-beside") ? "split" : "solo",
          `z${after.zIndex}`,
          after.translate === "none" ? "still" : "moved",
          cs.position,
          el.matches(".cp-info") ? getComputedStyle(el, "::before").display : "-",
        ].join(" ");
      }),
    ];
  };

  it.each([
    [
      "a link then a glyph",
      A(1) + G(1),
      [
        "line relative",
        "a1 named beside g1 after g1 split zauto still static -",
        "g1 named beside a1 after a1 split z3 still static block",
      ],
    ],
    [
      "a glyph then a link",
      G(1) + A(1),
      [
        "line relative",
        "g1 named beside a1 after a1 split z3 still static block",
        "a1 named beside g1 after g1 split zauto still static -",
      ],
    ],
    [
      "a pair, then a link apart",
      A(1) + G(1) + APART + A(2),
      [
        "line relative",
        "a1 named beside g1 after g1 split zauto still relative -",
        "g1 named beside a1 after a2 split z3 still static block",
        "a2 named beside - after - solo zauto still relative -",
      ],
    ],
    [
      "a link apart, then a pair",
      A(1) + APART + A(2) + G(1),
      [
        "line relative",
        "a1 named beside - after - solo zauto still relative -",
        "a2 named beside g1 after g1 split zauto still relative -",
        "g1 named beside a2 after a2 split z3 still static block",
      ],
    ],
    [
      "a link apart from a glyph",
      A(1) + APART + G(1),
      [
        "line static",
        "a1 unnamed beside - after - solo zauto moved relative -",
        "g1 unnamed beside - after - solo zauto still relative block",
      ],
    ],
    [
      "a row's one action beside a glyph",
      A(1, " data-cp-stretch") + G(1),
      [
        "line static",
        "a1 named beside g1 after g1 split zauto still relative -",
        "g1 named beside a1 after a1 split z3 still relative block",
      ],
    ],
    [
      "four pairs",
      [1, 2, 3, 4].map((n) => A(n) + G(n)).join(APART),
      [
        "line relative",
        "a1 named beside g1 after g1 split zauto still relative -",
        "g1 named beside a1 after a2 split z3 still static block",
        "a2 named beside g2 after g2 split zauto still relative -",
        "g2 named beside a2 after a3 split z3 still static block",
        "a3 named beside g3 after g3 split zauto still relative -",
        "g3 named beside a3 after a4 split z3 still static block",
        "a4 named beside g4 after g4 split zauto still relative -",
        "g4 named beside a4 after a4 split z3 still static block",
      ],
    ],
  ] as const)("names and places each part in %s", (_name, line, want) => {
    expect(parts(line)).toEqual(want);
  });

  it("follows a glyph moved beside a link and away again", () => {
    const host = build(
      `<div class="cp-cell-stack"><span>Frieren</span><small>${A(1)}${APART}${A(2)}${APART}${G(1)}</small></div>`,
    );
    const glyph = q(host, ".cp-info");
    const one = q(host, "#a1");
    const at = () => [
      getComputedStyle(one).getPropertyValue("anchor-name"),
      getComputedStyle(glyph).position,
    ];
    const apart = at();
    one.after(glyph);
    expect(at()).not.toEqual(apart);
    q(host, "small").append(glyph);
    expect(at()).toEqual(apart);
  });
});
