import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { renderMarkdown } from "../../content/markdown/render.js";
import { enhanceActiveFilters } from "../../data/active-filters/active-filters.js";
import { enhanceLoadMore } from "../../data/load-more/load-more.js";
import { toast } from "../../feedback/toast/toast.js";
import { enhanceFiles } from "../../forms/file/file.js";
import { enhanceRules } from "../../forms/rules/rules.js";
import { enhanceSearch } from "../../forms/search/search.js";
import { enhanceTokens } from "../../forms/tokens/tokens.js";
import { dressGlyph, glyph } from "./glyph.js";

let sheet: HTMLLinkElement;
let life = new AbortController();

beforeAll(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll<HTMLElement>(".cp-toaster")) {
    d.remove();
  }
  document.body.replaceChildren();
});

function build(markup: string): HTMLElement {
  const el = document.createElement("div");
  // Static test markup, never caller text.
  el.setHTMLUnsafe(markup);
  document.body.append(el);
  return el;
}

/** The names `el`'s own icon spans carry, each checked to paint a drawing
 *  from the stylesheet alone: no icon script runs in this file. */
function painted(el: Element | null | undefined): string[] {
  expect(el).toBeTruthy();
  return [...(el as Element).querySelectorAll<HTMLElement>(":scope > .cp-icon")].map((s) => {
    const css = getComputedStyle(s);
    expect(css.maskImage, s.dataset["cpIcon"]).toMatch(/^url\(/);
    expect(css.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(s.getAttribute("aria-hidden")).toBe("true");
    expect(s.getAttribute("style")).toBeNull();
    return s.dataset["cpIcon"] ?? "";
  });
}

describe("glyph", () => {
  it("makes a hidden icon span the list paints, and dresses a button once", () => {
    const span = glyph("x");
    expect(span.outerHTML).toBe(
      '<span class="cp-icon" data-cp-icon="x" aria-hidden="true"></span>',
    );
    expect(glyph("x", "busy").dataset["part"]).toBe("busy");
    expect(span.hasAttribute("data-part")).toBe(false);
    const b = document.createElement("button");
    b.append("Clear");
    document.body.append(b);
    dressGlyph(b, "x");
    dressGlyph(b, "plus");
    expect(painted(b)).toEqual(["x"]);
    expect(b.firstChild).toBe(b.querySelector(".cp-icon"));
  });

  it("makes its span in the document it is given", () => {
    const other = document.implementation.createHTMLDocument("other");
    expect(glyph("x", undefined, other).ownerDocument).toBe(other);
    expect(glyph("x").ownerDocument).toBe(document);
  });

  it("paints octagon-alert, a glyph a page writes by name", () => {
    const span = build(
      '<span class="cp-icon" data-cp-icon="octagon-alert" aria-hidden="true"></span>',
    );
    expect(painted(span)).toEqual(["octagon-alert"]);
  });

  it("leaves a button that holds an icon alone", () => {
    const b = build('<button><span class="cp-icon" data-cp-icon="trash-2"></span></button>')
      .firstElementChild as HTMLElement;
    dressGlyph(b, "x");
    expect([...b.querySelectorAll(".cp-icon")].map((s) => s.getAttribute("data-cp-icon"))).toEqual([
      "trash-2",
    ]);
  });
});

describe("the glyphs modules write, painted with no icon script", () => {
  it("leads a toast with its kind's glyph, and its Dismiss with a cross", () => {
    const glyphs: string[] = [];
    for (const kind of ["info", "success", "warning", "danger"] as const) {
      toast({ kind, title: kind, sticky: true });
    }
    for (const t of document.querySelectorAll<HTMLElement>(".cp-toast")) {
      const lead = t.querySelector<HTMLElement>(".cp-toast-lead");
      glyphs.push(lead?.dataset["cpIcon"] ?? "");
      expect(lead?.classList.contains("cp-icon")).toBe(true);
      expect(getComputedStyle(lead as Element).maskImage).toMatch(/^url\(/);
      expect(painted(t.querySelector(".cp-toast-close"))).toEqual(["x"]);
    }
    expect(glyphs).toEqual(["info", "circle-check", "triangle-alert", "circle-x"]);
  });

  it("swaps a working toast's glyph for the loader and back", () => {
    const handle = toast({ title: "Saving", busy: true });
    const lead = document.querySelector<HTMLElement>(".cp-toast-lead") as HTMLElement;
    expect(lead.classList.contains("cp-loader")).toBe(true);
    expect(lead.classList.contains("cp-icon")).toBe(false);
    expect(lead.dataset["cpIcon"]).toBeUndefined();
    handle.update({ kind: "success", title: "Saved" });
    expect(lead.classList.contains("cp-loader")).toBe(false);
    expect(lead.dataset["cpIcon"]).toBe("circle-check");
    expect(getComputedStyle(lead).maskImage).toMatch(/^url\(/);
    expect(lead.childElementCount).toBe(0);
  });

  it("gives a token's Remove and an active filter's Remove a cross", () => {
    const box = build(
      '<div class="cp-tokens"><span class="cp-token" data-value="English"><span>English</span><button></button></span><input aria-label="Languages"></div>',
    ).firstElementChild as HTMLElement;
    enhanceTokens(box, { signal: life.signal });
    expect(painted(box.querySelector(".cp-token > button"))).toEqual(["x"]);
    const input = box.querySelector("input") as HTMLInputElement;
    input.value = "French";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const added = box.querySelectorAll(".cp-token > button");
    expect(added).toHaveLength(2);
    expect(painted(added[1])).toEqual(["x"]);

    const row = build(
      '<div class="cp-active-filters"><span class="cp-token" data-value="kind=tv"><span>Kind: TV</span><button></button></span><button class="cp-button" data-filters-clear>Clear filters</button></div><strong>3</strong>',
    );
    enhanceActiveFilters(row.firstElementChild as HTMLElement, {
      count: row.querySelector("strong") as HTMLElement,
      signal: life.signal,
    });
    expect(painted(row.querySelector(".cp-token > button"))).toEqual(["x"]);
  });

  it("gives the rules' buttons their + and ×, and a search's Clear its cross", () => {
    const box = build(
      '<div class="cp-rules"><ol><li data-when="when the audio is Japanese"><span data-part="targets"><span class="cp-rule-target"><select aria-label="Language"><option>English</option></select></span><span class="cp-rule-target"><select aria-label="Language"><option>French</option></select></span></span></li></ol></div>',
    ).firstElementChild as HTMLElement;
    enhanceRules(box, {
      target: () => document.createElement("select"),
      rule: () => document.createElement("li"),
      signal: life.signal,
    });
    expect(painted(box.querySelector("[data-add-target]"))).toEqual(["plus"]);
    expect(painted(box.querySelector("[data-remove-rule]"))).toEqual(["x"]);
    expect(painted(box.querySelector("[data-remove-target]"))).toEqual(["x"]);

    const search = build(
      '<div class="cp-search"><input class="cp-input" type="search" aria-label="Search" value="Frieren"><button class="cp-button" data-variant="quiet" aria-label="Clear search"></button></div>',
    ).firstElementChild as HTMLElement;
    enhanceSearch(search, { signal: life.signal });
    expect(painted(search.querySelector(":scope > button"))).toEqual(["x"]);
  });

  it("gives the + and × a page wrote for its rules their glyphs", () => {
    const box = build(
      '<div class="cp-rules"><ol><li data-when="when the audio is Japanese"><span data-part="targets"><span class="cp-rule-target"><select aria-label="Language"><option>English</option></select><button class="cp-button" type="button" data-variant="quiet" data-size="sm" data-remove-target></button></span><span class="cp-rule-target"><select aria-label="Language"><option>French</option></select><button class="cp-button" type="button" data-variant="quiet" data-size="sm" data-remove-target></button></span></span><span data-part="actions"><button class="cp-button" type="button" data-variant="quiet" data-size="sm" data-add-target></button><button class="cp-button" type="button" data-variant="quiet" data-size="sm" data-remove-rule></button></span></li></ol></div>',
    ).firstElementChild as HTMLElement;
    enhanceRules(box, {
      target: () => document.createElement("select"),
      rule: () => document.createElement("li"),
      signal: life.signal,
    });
    expect(painted(box.querySelector("[data-add-target]"))).toEqual(["plus"]);
    expect(painted(box.querySelector("[data-remove-rule]"))).toEqual(["x"]);
    for (const x of box.querySelectorAll("[data-remove-target]")) {
      expect(painted(x)).toEqual(["x"]);
    }
    expect(box.querySelectorAll("button")).toHaveLength(4);
  });

  it("names the busy span a page wrote in its load-more button", () => {
    const list = build(
      '<div><ul class="cp-list"><li><div class="cp-list-row">One</div></li></ul><div class="cp-list-foot"><button class="cp-button"><span class="cp-icon" data-part="busy" aria-hidden="true"></span><span class="cp-roll">Show more</span></button></div></div>',
    );
    const more = list.querySelector("button") as HTMLButtonElement;
    enhanceLoadMore(more, {
      load: () => Promise.resolve({ items: [], more: false }),
      signal: life.signal,
    });
    const spins = more.querySelectorAll<HTMLElement>('.cp-icon[data-part="busy"]');
    expect(spins).toHaveLength(1);
    expect(spins[0]?.dataset["cpIcon"]).toBe("spinner-arc");
    expect(getComputedStyle(spins[0] as Element).maskImage).toMatch(/^url\(/);
  });

  it("makes a code block's Copy glyphs in its host's document, not the page's", () => {
    const other = document.implementation.createHTMLDocument("other");
    const host = other.createElement("div");
    other.body.append(host);
    const made = vi.spyOn(document, "createElement").mockImplementation(() => {
      throw new Error("the page's document made an element");
    });
    try {
      renderMarkdown(host, "```\nx\n```\n");
    } finally {
      made.mockRestore();
    }
    const spans = [...host.querySelectorAll<HTMLElement>(".cp-copy > .cp-icon")];
    expect(spans.map((s) => s.dataset["cpIcon"])).toEqual(["copy", "check"]);
    expect(spans.every((s) => s.ownerDocument === other)).toBe(true);
  });

  it("names the load-more spinner, a file row's glyph and a code block's Copy", () => {
    const list = build(
      '<div><ul class="cp-list"><li><div class="cp-list-row">One</div></li></ul><div class="cp-list-foot"><button class="cp-button">Show more</button></div></div>',
    );
    const more = list.querySelector("button") as HTMLButtonElement;
    enhanceLoadMore(more, {
      load: () => Promise.resolve({ items: [], more: false }),
      signal: life.signal,
    });
    const spin = more.querySelector<HTMLElement>('.cp-icon[data-part="busy"]');
    expect(spin?.dataset["cpIcon"]).toBe("spinner-arc");
    expect(getComputedStyle(spin as Element).maskImage).toMatch(/^url\(/);

    const zone = build('<input type="file" multiple><ul class="cp-list"></ul>');
    const input = zone.querySelector("input") as HTMLInputElement;
    enhanceFiles(input, { list: zone.querySelector("ul") as HTMLElement, signal: life.signal });
    const files = new DataTransfer();
    files.items.add(new File(["x"], "subs.ass"));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(painted(zone.querySelector(".cp-list-row"))).toEqual(["file-text"]);

    const prose = build("");
    prose.className = "cp-prose";
    renderMarkdown(prose, "```\nx\n```\n");
    expect(painted(prose.querySelector(".cp-copy"))).toEqual(["copy", "check"]);
  });
});
