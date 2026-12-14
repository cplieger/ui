import { describe, expect, it, onTestFinished } from "vitest";

import { build, contrast, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet();

const plainBanner = (cls: string) =>
  `<div ${cls} data-tone="warning" style="inline-size: 40rem"><span class="cp-icon" data-cp-icon="wifi-off"></span><span><strong>Connection lost.</strong> Reconnecting in 4 seconds.</span><button class="cp-button" data-size="sm" type="button">Retry now</button></div>`;
const reasonsBanner = (cls: string) =>
  `<div ${cls} data-tone="warning" style="inline-size: 40rem"><strong><span class="cp-icon"></span>Reachable from the internet</strong><ul><li>It answers on a public address.</li></ul><small>Seen today. <a href="#a">How to limit access</a></small></div>`;

const VARIANT = 'class="cp-notice" data-variant="banner"';

describe("notice", () => {
  it("puts a banner's action at its end and keeps its words readable", () => {
    const el = build(plainBanner(VARIANT));
    const banner = q(el, ".cp-notice").getBoundingClientRect();
    const button = q(el, "button").getBoundingClientRect();
    expect(Math.round(banner.right - button.right)).toBe(16);
    const cs = getComputedStyle(q(el, ".cp-notice"));
    expect(contrast(cs.color, cs.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect([cs.flexWrap, cs.paddingBlockStart, cs.fontSize]).toEqual(["wrap", "8px", "14px"]);
    expect(getComputedStyle(q(el, ".cp-icon")).marginBlockStart).toBe("0px");
  });

  it("stacks a banner's head, its reasons and its foot, the foot in the tone's ink", () => {
    const el = build(
      `<div ${VARIANT} data-tone="warning"><strong>Update ready.</strong> Reload to use it. <small>Saved.</small><button class="cp-button" type="button">Reload</button></div>` +
        reasonsBanner(VARIANT),
    );
    const [plain, reasons] = [...el.querySelectorAll<HTMLElement>(".cp-notice")] as [
      HTMLElement,
      HTMLElement,
    ];
    expect(getComputedStyle(plain).display).toBe("flex");
    expect(getComputedStyle(plain).paddingBlockStart).toBe("8px");
    expect(getComputedStyle(q(plain, "strong")).display).toBe("block");
    expect(getComputedStyle(q(plain, "small")).color).toBe(resolved("var(--cp-warning-11)"));
    const box = getComputedStyle(reasons);
    expect([box.display, box.paddingBlockStart, box.paddingInlineStart]).toEqual([
      "grid",
      "12px",
      "16px",
    ]);
    const head = q(reasons, "strong");
    const list = q(reasons, "ul");
    expect(list.getBoundingClientRect().top - head.getBoundingClientRect().bottom).toBe(8);
    expect([getComputedStyle(list).paddingInlineStart, getComputedStyle(list).fontSize]).toEqual([
      "28px",
      "14px",
    ]);
    expect(getComputedStyle(head).display).toBe("flex");
    const ink = resolved("var(--cp-warning-11)");
    const foot = getComputedStyle(q(reasons, "small"));
    expect([foot.color, foot.fontSize]).toEqual([ink, "13px"]);
    expect(getComputedStyle(q(reasons, ".cp-icon")).color).toBe(ink);
    expect(box.color).toBe(resolved("var(--cp-warning-12)"));
  });

  const summary = `<div class="cp-notice" data-tone="danger" role="alert"><span><strong>Two fields need a fix.</strong><ul><li><a href="#a">API key</a></li><li><a href="#b">Check every</a></li></ul></span></div>`;
  const linkGap = (el: HTMLElement) => {
    const [first, second] = [...el.querySelectorAll("a")].map((a) => a.getBoundingClientRect());
    return first && second && second.top - first.top;
  };

  it("gives each link of an error summary a 24px row, so lines of links keep their spacing", () => {
    expect(linkGap(build(summary))).toBeGreaterThanOrEqual(24);
  });

  it("keeps the 24px rows when the person's root font is smaller than 16px", () => {
    document.documentElement.style.fontSize = "12px";
    onTestFinished(() => {
      document.documentElement.style.removeProperty("font-size");
    });
    expect(linkGap(build(summary))).toBeGreaterThanOrEqual(24);
  });

  it("keeps a notice's own drawing apart from the banner's", () => {
    const el = build(
      `<div class="cp-notice" data-tone="warning"><span class="cp-icon"></span><span>Rate limited.</span></div>` +
        plainBanner(VARIANT),
    );
    const [notice, banner] = [...el.querySelectorAll<HTMLElement>(".cp-notice")].map((n) =>
      getComputedStyle(n),
    ) as [CSSStyleDeclaration, CSSStyleDeclaration];
    expect(banner.backgroundColor).toBe(notice.backgroundColor);
    expect(notice.paddingBlockStart).toBe("12px");
    expect(notice.alignItems).toBe("start");
    expect(notice.flexWrap).toBe("nowrap");
    expect(Number.parseFloat(notice.borderTopLeftRadius)).toBeGreaterThan(
      Number.parseFloat(banner.borderTopLeftRadius),
    );
  });

  it("gives a notice's links its ink and leaves a banner's in the accent", () => {
    const el = build(
      `<div class="cp-notice" data-tone="danger"><span>Two fields need a fix. <a href="#f">Address</a></span></div>` +
        reasonsBanner(VARIANT),
    );
    const [inNotice, inBanner] = [...el.querySelectorAll("a")].map(
      (a) => getComputedStyle(a).color,
    );
    expect(inNotice).toBe(resolved("var(--cp-danger-12)"));
    expect(inBanner).toBe(resolved("var(--cp-accent-ink)"));
  });

  it("stacks reasons in a notice of one screen too, at the notice's size", () => {
    const el = build(
      '<div class="cp-notice" data-tone="warning" style="inline-size: 32rem"><strong><span class="cp-icon"></span>Restart to apply 2 changes</strong><ul><li>Listen port</li><li>Data folder</li></ul><small>Saved. <a href="#r">Restart now</a></small></div>',
    );
    const box = q(el, ".cp-notice");
    const cs = getComputedStyle(box);
    expect([cs.display, cs.paddingBlockStart, cs.rowGap]).toEqual(["grid", "12px", "8px"]);
    expect(getComputedStyle(q(box, "ul")).fontSize).toBe(cs.fontSize);
    expect(getComputedStyle(q(box, "ul")).paddingInlineStart).toBe("28px");
    expect(getComputedStyle(q(box, "small")).color).toBe(resolved("var(--cp-warning-11)"));
  });

  it("raises a primary link's words off its fill inside a notice", () => {
    const el = build(
      '<div class="cp-notice" data-tone="warning"><span>Update ready.</span><a class="cp-button" data-variant="primary" href="#r">Reload</a></div>',
    );
    const a = getComputedStyle(q(el, "a"));
    expect(contrast(a.color, a.backgroundColor)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("a notice with reasons", () => {
  const notice = (inner: string): HTMLElement =>
    q(build(`<div class="cp-notice" data-tone="warning">${inner}</div>`), ".cp-notice");
  const HEAD = '<strong><span class="cp-icon"></span>Restart</strong>';
  const LIST = "<ul><li>Port</li></ul>";
  const FOOT = "<small>Saved.</small>";

  it.each([
    ["head, list, foot", HEAD + LIST + FOOT],
    ["foot, list, head", FOOT + LIST + HEAD],
  ])(
    "draws its head as a row in the tone's glyph ink and its foot small, in the order %s",
    (_, inner) => {
      const el = notice(inner);
      expect(getComputedStyle(q(el, "strong")).display).toBe("flex");
      expect(getComputedStyle(q(el, "strong > .cp-icon")).color).toBe(
        resolved("var(--cp-warning-11)"),
      );
      expect(getComputedStyle(q(el, "small")).color).toBe(resolved("var(--cp-warning-11)"));
      expect(getComputedStyle(q(el, "small")).fontSize).toBe("13px");
    },
  );

  it("follows its list as its foot moves before it and the list is removed, its foot one look", () => {
    const el = notice(HEAD + LIST + FOOT);
    const foot = (): string => getComputedStyle(q(el, "small")).fontSize;
    el.prepend(q(el, "small"));
    expect(foot()).toBe("13px");
    expect(getComputedStyle(q(el, "strong")).display).toBe("flex");
    q(el, "ul").remove();
    expect(foot()).toBe("13px");
    expect(getComputedStyle(q(el, "small")).color).toBe(resolved("var(--cp-warning-11)"));
    expect(getComputedStyle(q(el, "strong")).display).toBe("block");
  });

  it("leaves a notice with no list its head's own look and an app's icon colour", () => {
    const el = notice(
      '<style>.app-icon { color: orange; }</style><strong><span class="cp-icon app-icon"></span>Restart</strong><span class="cp-icon"></span>' +
        FOOT,
    );
    expect(getComputedStyle(q(el, "strong")).display).toBe("block");
    expect(getComputedStyle(q(el, ".app-icon")).color).toBe(resolved("orange"));
  });

  it("inks a head icon of its own tone in that tone", () => {
    const el = notice(
      '<strong><span class="cp-icon" data-tone="danger"></span>Restart</strong>' + LIST,
    );
    expect(getComputedStyle(q(el, ".cp-icon")).color).toBe(resolved("var(--cp-danger-11)"));
  });
});

describe("a notice's foot", () => {
  const GLYPH = '<span class="cp-icon" data-cp-icon="circle-x"></span>';
  const BODY = '<div data-part="body">The content did not load.<small>Sign in again.</small></div>';
  const BANNER_BODY =
    '<div data-part="body"><strong>Store full</strong><small>Seen today. <a href="#a">Details and fix</a></small></div>';
  const STACKED = `<strong>${GLYPH}Store full</strong><ul><li>No room left.</li></ul><small>Seen today.</small>`;

  it.each([
    ["light", "a notice's body", "", GLYPH + BODY],
    ["light", "a banner's body", ' data-variant="banner"', GLYPH + BANNER_BODY],
    ["light", "a notice with reasons", "", STACKED],
    ["dark", "a notice's body", "", GLYPH + BODY],
    ["dark", "a banner's body", ' data-variant="banner"', GLYPH + BANNER_BODY],
    ["dark", "a banner with reasons", ' data-variant="banner"', STACKED],
  ] as const)(
    "draws the foot of %s %s as one line, the tone's ink at the extra-small size",
    (theme, _, variant, inner) => {
      const el = q(
        build(`<div class="cp-notice" data-tone="danger"${variant}>${inner}</div>`, theme),
        ".cp-notice",
      );
      const foot = q(el, "small");
      const cs = getComputedStyle(foot);
      expect([cs.display, cs.fontSize, cs.color]).toEqual([
        "block",
        "13px",
        resolved("var(--cp-danger-11)"),
      ]);
      const above = foot.previousSibling;
      if (foot.parentElement?.dataset["part"] === "body" && above !== null) {
        const range = document.createRange();
        range.selectNode(above);
        const gap = foot.getBoundingClientRect().top - range.getBoundingClientRect().bottom;
        expect(gap).toBeGreaterThanOrEqual(4);
      }
    },
  );
});
