import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

let sheet: HTMLLinkElement;
const still = document.createElement("style");
still.textContent = "*, ::before, ::after { transition: none !important; }";

beforeAll(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet, still);
  await loaded;
});

afterAll(() => {
  sheet.remove();
  still.remove();
  document.documentElement.classList.remove("cp");
});

afterEach(async () => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-pointer");
  await page.viewport(1280, 720);
});

function build(html: string): HTMLElement {
  const host = document.createElement("div");
  host.setHTMLUnsafe(html);
  document.body.append(host);
  return host;
}

const q = (el: ParentNode, selector: string): HTMLElement => {
  const found = el.querySelector<HTMLElement>(selector);
  if (found === null) {
    throw new Error(`no ${selector}`);
  }
  return found;
};

const cs = (el: ParentNode, selector: string): CSSStyleDeclaration =>
  getComputedStyle(q(el, selector));

/** `value` resolved as a colour in the page. */
function paint(value: string): string {
  const probe = document.createElement("span");
  probe.style.color = value;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

const CLEAR = "rgba(0, 0, 0, 0)";

describe("a split button", () => {
  const split = (state: string): HTMLElement =>
    build(
      `<div class="cp-split"><button class="cp-button" type="button"${state}>Grab</button><button class="cp-button" type="button" aria-label="More"><span class="cp-icon"></span></button></div>`,
    );

  it("grows its working action over the caret, and hides the caret and its chevron", () => {
    const el = split(' data-cp-state="busy"');
    expect(Number.parseFloat(cs(el, ".cp-split > :first-child").marginInlineEnd)).toBeLessThan(0);
    expect(cs(el, ".cp-split > :last-child").visibility).toBe("hidden");
    expect(cs(el, ".cp-split > :last-child > .cp-icon").opacity).toBe("0");
  });

  it("keeps both parts at rest", () => {
    const el = split("");
    expect(cs(el, ".cp-split > :first-child").marginInlineEnd).toBe("0px");
    expect(cs(el, ".cp-split > :last-child").visibility).toBe("visible");
    expect(cs(el, ".cp-split > :last-child > .cp-icon").opacity).toBe("1");
  });
});

describe("a notice", () => {
  it("draws a reasons notice's head as a row in the tone's glyph ink and its foot small", () => {
    const el = build(
      '<div class="cp-notice" data-tone="warning"><strong><span class="cp-icon"></span>Restart</strong><ul><li>Port</li></ul><small>Saved.</small></div>',
    );
    expect(cs(el, "strong").display).toBe("flex");
    expect(cs(el, "strong > .cp-icon").color).toBe(paint("var(--cp-warning-11)"));
    expect(cs(el, "small").color).toBe(paint("var(--cp-warning-11)"));
    expect(cs(el, "small").fontSize).toBe("13px");
  });

  it("leaves a notice with no list its words' own look", () => {
    const el = build(
      '<div class="cp-notice" data-tone="warning"><strong><span class="cp-icon"></span>Restart</strong><small>Saved.</small></div>',
    );
    expect(cs(el, "strong").display).toBe("block");
    expect(cs(el, "strong > .cp-icon").color).toBe(cs(el, "strong").color);
    expect(cs(el, "small").color).toBe(cs(el, ".cp-notice").color);
  });
});

describe("a set of choices", () => {
  const set = (button: string): HTMLElement =>
    build(
      `<fieldset class="cp-choices"><legend>Formats</legend>${button}<label class="cp-choice"><input type="checkbox"><span>SRT</span></label></fieldset>`,
    );

  it("floats its legend into a row beside a button that follows it", () => {
    const el = set('<button class="cp-button" type="button">Reset</button>');
    expect(cs(el, "legend").float).not.toBe("none");
    expect(cs(el, "legend").display).toBe("flex");
  });

  it("leaves its legend in place with no button", () => {
    const el = set("");
    expect(cs(el, "legend").float).toBe("none");
    expect(cs(el, "legend").display).toBe("block");
  });

  it("mutes a disabled choice's line and its field's labels with the choice", () => {
    const html = (disabled: string): string =>
      `<label class="cp-choice"><input type="checkbox"${disabled}><span>SRT<small>Plain text</small></span></label><div class="cp-choice"><input type="radio"${disabled}><div class="cp-choice-field"><label>Every</label><input class="cp-input"></div></div>`;
    const off = build(html(" disabled"));
    expect(cs(off, "small").color).toBe(cs(off, ".cp-choice").color);
    expect(cs(off, "small").color).toBe(paint("var(--cp-ink-disabled)"));
    expect(cs(off, ".cp-choice-field > label").cursor).toBe("not-allowed");
    const on = build(html(""));
    expect(cs(on, "small").color).toBe(paint("var(--cp-ink-muted)"));
    expect(cs(on, ".cp-choice-field > label").cursor).toBe("pointer");
  });
});

it("sets an entry option's line under its title, against the cover", () => {
  const el = build(
    '<ul class="cp-listbox" role="listbox"><li role="option"><span class="cp-cover"></span><strong>Frieren</strong><small>2023</small></li></ul>',
  );
  const left = (s: string): number => q(el, s).getBoundingClientRect().left;
  expect(left("small")).toBe(left("strong"));
});

describe("a slider's tip", () => {
  const row = (held: string): HTMLElement =>
    build(
      `<div class="cp-range-row"${held}><input class="cp-range" type="range" aria-label="Volume"><span class="cp-range-tip">50</span></div>`,
    );

  it("shows while the slider is held or keyboard-focused, and hides otherwise", async () => {
    expect(cs(row(" data-cp-held"), ".cp-range-tip").opacity).toBe("1");
    document.body.replaceChildren();
    const el = row("");
    expect(cs(el, ".cp-range-tip").opacity).toBe("0");
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(q(el, ".cp-range"));
    expect(cs(el, ".cp-range-tip").opacity).toBe("1");
  });
});

it("hides a search's clear button while the field is empty", () => {
  const el = build(
    '<div class="cp-search"><input class="cp-input" type="search" placeholder="Search" aria-label="Search"><button class="cp-button" type="button" aria-label="Clear search"></button></div>',
  );
  expect(cs(el, ".cp-button").visibility).toBe("hidden");
  q(el, "input").setAttribute("value", "Frieren");
  expect(cs(el, ".cp-button").visibility).toBe("visible");
});

it("swaps a narrow settings nav's links for its select, and keeps them with no select", async () => {
  await page.viewport(390, 800);
  const nav = (field: string): HTMLElement =>
    build(
      `<div class="cp-settings"><nav class="cp-settings-nav"><ul class="cp-list"><li>General</li></ul>${field}</nav></div>`,
    );
  expect(cs(nav('<div class="cp-field"></div>'), ".cp-list").display).toBe("none");
  document.body.replaceChildren();
  expect(cs(nav(""), ".cp-list").display).toBe("flex");
});

it("lets a list row's words shrink to 4rem beside its own action, and not without one", () => {
  const row = (action: string): HTMLElement =>
    build(
      `<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-cell-stack">Upload</span>${action}</div></li></ul>`,
    );
  const withAction = cs(
    row('<button class="cp-button" type="button">Retry</button>'),
    ".cp-cell-stack",
  );
  expect([withAction.flexGrow, withAction.flexBasis]).toEqual(["1", "64px"]);
  document.body.replaceChildren();
  expect(cs(row(""), ".cp-cell-stack").flexBasis).not.toBe("64px");
});

describe("a table row's fill", () => {
  const table = (cells: string, attrs = ""): HTMLElement =>
    build(`<table class="cp-table"><tbody><tr${attrs}>${cells}</tr></tbody></table>`);
  const fills = (el: HTMLElement): string[] =>
    [...el.querySelectorAll("td, th")].map((c) => getComputedStyle(c).backgroundColor);

  it("fills a row a keyboard is in and lifts its plain buttons, and leaves it clear otherwise", async () => {
    const el = table(
      '<th scope="row">Frieren</th><td><button class="cp-button" type="button">Grab</button></td><td><button class="cp-button" type="button">Skip</button></td>',
    );
    const [grab, skip] = [...el.querySelectorAll("button")] as HTMLElement[];
    expect(fills(el)).toEqual([CLEAR, CLEAR, CLEAR]);
    expect(getComputedStyle(skip as Element).backgroundColor).toBe(paint("var(--cp-fill)"));
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(grab);
    const fill = paint("var(--cp-fill)");
    expect(fills(el)).toEqual([fill, fill, fill]);
    expect(getComputedStyle(skip as Element).backgroundColor).toBe(
      paint("var(--cp-surface-raised)"),
    );
  });

  it("fills a selected row in the selection's colour, its buttons at rest", () => {
    const el = table(
      '<td data-col="select"><label><input type="checkbox" checked aria-label="Pick"></label></td><td>Frieren</td><td><button class="cp-button" type="button">Grab</button></td>',
    );
    const selected = paint("var(--cp-selected)");
    expect(fills(el)).toEqual([selected, selected, selected]);
    expect(cs(el, ".cp-button").backgroundColor).toBe(paint("var(--cp-fill)"));
  });

  it("lifts a one-action row's plain button under the mouse", async () => {
    document.documentElement.setAttribute("data-pointer", "fine");
    const el = table(
      '<td>Frieren</td><td><button class="cp-button" type="button" data-cp-stretch>Open</button></td>',
      " data-cp-row-action",
    );
    await userEvent.hover(q(el, ".cp-button"));
    const fill = paint("var(--cp-fill)");
    expect(fills(el)).toEqual([fill, fill]);
    expect(cs(el, ".cp-button").backgroundColor).toBe(paint("var(--cp-surface-raised)"));
  });

  it("leaves a table inside a selected row's cell clear", () => {
    const el = table(
      '<td data-col="select"><label><input type="checkbox" checked aria-label="Pick"></label></td><td><table class="cp-table"><tbody><tr><td>Inner</td></tr></tbody></table></td>',
    );
    expect(cs(el, "table table td").backgroundColor).toBe(CLEAR);
  });
});

it("fills the open entry's table row in a list and detail, and no other", () => {
  const el = build(
    '<div class="cp-list-detail"><table class="cp-table"><tbody><tr><td><a href="#a" aria-current="true">A</a></td><td>1</td></tr><tr><td><a href="#b">B</a></td><td>2</td></tr></tbody></table></div>',
  );
  const [open, shut] = [...el.querySelectorAll("tr")].map((tr) =>
    [...tr.cells].map((c) => getComputedStyle(c).backgroundColor),
  );
  const selected = paint("var(--cp-selected)");
  expect(open).toEqual([selected, selected]);
  expect(shut).toEqual([CLEAR, CLEAR]);
});

it("lifts a one-action list row's plain button under the mouse, and not at rest", async () => {
  document.documentElement.setAttribute("data-pointer", "fine");
  const el = build(
    '<ul class="cp-list"><li><div class="cp-list-row" data-cp-row-action><span class="cp-cell-stack">Frieren</span><button class="cp-button" type="button" aria-label="Open" data-cp-stretch><span class="cp-icon"></span></button></div></li></ul>',
  );
  expect(cs(el, ".cp-button").backgroundColor).toBe(paint("var(--cp-fill)"));
  await userEvent.hover(q(el, ".cp-button"));
  const raised = paint("var(--cp-surface-raised)");
  expect(cs(el, ".cp-button").backgroundColor).toBe(raised);
  q(el, ".cp-button").toggleAttribute("data-cp-pressed", true);
  expect(cs(el, ".cp-button").backgroundColor).toBe(raised);
});
