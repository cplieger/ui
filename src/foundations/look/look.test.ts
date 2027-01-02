import { afterEach, describe, expect, it } from "vitest";

import { build, fontOf, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";

useSystemSheet({ still: true });

const root = document.documentElement;
afterEach(() => {
  root.removeAttribute("style");
  root.removeAttribute("data-pointer");
});

const COLOUR = "rgb(1, 2, 3)";
const LIST =
  '<ul class="cp-list" role="list"><li><div class="cp-list-row"><span class="cp-cell-stack">' +
  '<span>gopls</span><small>0.21.0</small></span></div></li><li><div class="cp-list-row">b</div></li></ul>';
const INPUT = '<input class="cp-input" aria-label="Port">';
const BUTTON = '<button class="cp-button" type="button">Look</button>';
const PRIMARY = '<button class="cp-button" type="button" data-variant="primary">Save</button>';
const SMALL = '<button class="cp-button" type="button" data-size="sm">Look</button>';
const HELP = '<p class="cp-help">Each night</p>';
const MENU =
  '<div class="cp-popover" popover="manual"><div class="cp-menu" role="menu"></div></div>';
const CHIP = '<span class="cp-chip" data-tone="danger">Failed</span>';

type Seen = readonly [name: string, value: string, markup: string, at: string, property: string];
const onPart: readonly (readonly [...Seen, is?: string])[] = [
  ["--cp-surface-page", COLOUR, "", ":scope", "background-color"],
  ["--cp-surface-raised", COLOUR, INPUT, "input", "background-color"],
  ["--cp-surface-overlay", COLOUR, MENU, ".cp-popover", "background-color"],
  ["--cp-ink", COLOUR, "", ":scope", "color"],
  ["--cp-ink-muted", COLOUR, HELP, "p", "color"],
  ["--cp-line", COLOUR, LIST, "li + li", "border-top-color"],
  ["--cp-border-strong", COLOUR, INPUT, "input", "border-top-color"],
  ["--cp-fill", COLOUR, BUTTON, "button", "background-color"],
  [
    "--cp-accent",
    COLOUR,
    '<button class="cp-button" aria-pressed="true"></button>',
    "button",
    "--cp-tone-9",
  ],
  ["--cp-accent-fill", COLOUR, PRIMARY, "button", "background-color"],
  ["--cp-accent-ink", COLOUR, '<a href="#x">x</a>', "a", "color"],
  [
    "--cp-selected",
    COLOUR,
    '<div class="cp-list"><button class="cp-list-row" aria-current="true">x</button></div>',
    "button",
    "background-color",
  ],
  ["--cp-font-body", "serif", BUTTON, "button", "font-family"],
  ["--cp-font-mono", "serif", "<code>x</code>", "code", "font-family"],
  ["--cp-text-xs", "9px", HELP, "p", "font-size"],
  ["--cp-text-sm", "9px", BUTTON, "button", "font-size"],
  ["--cp-text-md", "9px", "<h3>x</h3>", "h3", "font-size"],
  ["--cp-text-lg", "9px", "<h2>x</h2>", "h2", "font-size"],
  ["--cp-leading-ui", "3", "", ":scope", "line-height", "42px"],
  ["--cp-radius-control", "7px", BUTTON, "button", "border-top-left-radius"],
  ["--cp-radius-surface", "7px", LIST, "ul", "border-top-left-radius"],
  ["--cp-radius-overlay", "7px", MENU, ".cp-popover", "border-top-left-radius"],
  ["--cp-radius-chip", "7px", CHIP, ".cp-chip", "border-top-left-radius"],
  ["--cp-look-control", "37px", BUTTON, "button", "min-height"],
  ["--cp-look-control-sm", "29px", SMALL, "button", "min-height"],
  ["--cp-look-row", "61px", LIST, ".cp-list-row", "min-height"],
  ["--cp-look-row-pad", "3px", LIST, ".cp-list-row", "padding-top"],
  ["--cp-look-row-inset", "5px", LIST, ".cp-list-row", "padding-left"],
  ["--cp-look-list-surface", COLOUR, LIST, "ul", "background-color"],
  ["--cp-look-title-font", "serif", LIST, ".cp-cell-stack > span", "font-family"],
];
const onRoot: readonly Seen[] = [
  ["--cp-accent-h", "140", PRIMARY, "button", "background-color"],
  ["--cp-accent-c", "0.02", PRIMARY, "button", "background-color"],
  ["--cp-neutral-h", "140", BUTTON, "button", "background-color"],
  ["--cp-neutral-c", "0.05", BUTTON, "button", "background-color"],
];

/** The markup in an element of its own in the page, as in an app with a look. */
const part = (markup: string): HTMLElement => {
  const el = build(markup);
  root.classList.remove("cp");
  el.classList.add("cp");
  root.setAttribute("data-pointer", "fine");
  return el;
};
const read = (el: HTMLElement, at: string, property: string): string =>
  getComputedStyle(at === ":scope" ? el : q(el, at)).getPropertyValue(property);

describe("the look an app gives a part of its page", () => {
  for (const [name, value, markup, at, property, is = value] of onPart) {
    it(`${name} arrives, from the root and from the part`, () => {
      const el = part(markup);
      const own = read(el, at, property);
      expect(own).not.toBe(is);
      for (const { style } of [root, el]) {
        style.setProperty(name, value);
        expect(read(el, at, property)).toBe(is);
        style.removeProperty(name);
        expect(read(el, at, property)).toBe(own);
      }
    });
  }

  it.each(onRoot)("%s arrives from the root", (name, value, markup, at, property) => {
    const el = part(markup);
    const before = read(el, at, property);
    root.style.setProperty(name, value);
    expect(read(el, at, property)).not.toBe(before);
  });

  it("is the list of the guide, name for name", async () => {
    const file = await fetch(new URL("../../../docs/foundations/look.md", import.meta.url));
    const guide = await file.text();
    const named = [...guide.matchAll(/^\| (`--cp-.*?) \|/gm)].flatMap(([, cell = ""]) =>
      [...cell.matchAll(/`(--cp-[\w-]+)`/g)].map(([, name]) => name),
    );
    expect(named.toSorted()).toEqual([...onPart, ...onRoot].map(([name]) => name).toSorted());
  });

  it("takes the colours of the steps where an app sets none", () => {
    expect(resolved("var(--cp-accent-hover)")).toBe(resolved("var(--cp-accent-10)"));
    expect(resolved("var(--cp-on-accent)")).toBe(resolved("var(--cp-accent-on)"));
    expect(resolved("var(--cp-focus-ring)")).toBe(resolved("var(--cp-accent-9)"));
  });

  it("draws what follows from the accent anew", () => {
    const el = part(
      `${PRIMARY}<button class="cp-button" type="button" data-variant="primary" data-tone="danger">Remove</button>`,
    );
    const danger = getComputedStyle(q(el, "[data-tone]")).backgroundColor;
    el.style.setProperty("--cp-accent-fill", "rgb(255, 255, 200)");
    expect(getComputedStyle(q(el, "button")).color).toBe("rgb(0, 0, 0)");
    expect(getComputedStyle(q(el, "[data-tone]")).backgroundColor).toBe(danger);
    el.style.setProperty("--cp-accent-fill", "rgb(0, 0, 80)");
    expect(getComputedStyle(q(el, "button")).color).toBe("rgb(255, 255, 255)");
  });

  it("keeps a finger's 44px whatever the app's sizes are", () => {
    const el = part(`${BUTTON}${SMALL}${LIST}`);
    for (const name of ["--cp-look-control", "--cp-look-control-sm", "--cp-look-row"]) {
      el.style.setProperty(name, "20px");
    }
    root.setAttribute("data-pointer", "coarse");
    for (const at of [".cp-button", "[data-size]", ".cp-list-row"]) {
      expect(Number.parseFloat(read(el, at, "min-height"))).toBeGreaterThanOrEqual(44);
    }
  });

  it("leaves a name that has a font of its own in it", () => {
    const el = part(LIST.replace("<span>gopls</span>", '<span class="cp-mono">gopls</span>'));
    const own = read(el, ".cp-mono", "font-family");
    expect(own).not.toBe(read(el, "small", "font-family"));
    el.style.setProperty("--cp-look-title-font", "serif");
    expect(read(el, ".cp-mono", "font-family")).toBe(own);
  });

  it("draws a part without a look as the page's own", () => {
    const markup = `${LIST}${INPUT}${BUTTON}${PRIMARY}${SMALL}${HELP}${CHIP}`;
    const page = build(markup);
    const all = (el: HTMLElement) =>
      [...el.querySelectorAll("*")].map((node) => {
        const style = getComputedStyle(node);
        return [
          style.background,
          style.color,
          fontOf(node),
          style.borderRadius,
          style.minHeight,
          style.padding,
        ];
      });
    root.setAttribute("data-pointer", "fine");
    const own = all(page);
    expect(all(part(markup))).toEqual(own);
  });
});
