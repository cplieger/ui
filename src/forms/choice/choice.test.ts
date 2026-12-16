import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";
import { attributeWrites } from "../../core/test-helpers/writes.js";
import { enhanceChoiceFields } from "./choice.js";
import { frame } from "../../core/test-helpers/frame.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function cadence(doc: Document = document): {
  group: HTMLElement;
  every: HTMLInputElement;
  never: HTMLInputElement;
  minutes: HTMLInputElement;
} {
  const group = doc.createElement("fieldset");
  group.className = "cp-choices";
  // Static test markup, never caller text.
  group.setHTMLUnsafe(
    "<legend>Run checks</legend>" +
      '<div class="cp-list-row"><input class="cp-radio" type="radio" name="c" id="every" aria-label="Every"><span data-part="field"><input class="cp-input" id="min" type="number" value="30" aria-label="Minutes"></span></div>' +
      '<label class="cp-list-row"><input class="cp-radio" type="radio" name="c" id="never" checked><span>Only when triggered</span></label>',
  );
  doc.body.append(group);
  const get = (id: string) => group.querySelector(`#${id}`) as HTMLInputElement;
  return { group, every: get("every"), never: get("never"), minutes: get("min") };
}

describe("enhanceChoiceFields", () => {
  it("keeps a radio's field out of the tab order and unavailable until its radio is chosen", async () => {
    const { group, every, minutes } = cadence();
    enhanceChoiceFields(group, { signal: life.signal });
    expect([minutes.getAttribute("aria-disabled"), minutes.tabIndex]).toEqual(["true", -1]);
    expect(minutes.disabled).toBe(false);
    await userEvent.click(every);
    expect([minutes.getAttribute("aria-disabled"), minutes.tabIndex]).toEqual(["false", 0]);
  });

  it("chooses the radio when its field takes focus, and tells the form as a press would", async () => {
    const { group, every, never, minutes } = cadence();
    let changes = 0;
    group.addEventListener("change", () => (changes += 1));
    enhanceChoiceFields(group, { signal: life.signal });
    // A press reaches a field marked unavailable, which Playwright only sends forced.
    await userEvent.click(minutes, { force: true });
    expect(document.activeElement).toBe(minutes);
    expect([every.checked, never.checked]).toEqual([true, false]);
    expect(changes).toBe(1);
    expect(minutes.getAttribute("aria-disabled")).toBe("false");
  });

  it("marks a choice added later once sync is called", () => {
    const { group } = cadence();
    const sync = enhanceChoiceFields(group, { signal: life.signal });
    const later = document.createElement("div");
    later.className = "cp-list-row";
    // Static test markup, never caller text.
    later.setHTMLUnsafe(
      '<input class="cp-radio" type="radio" name="c" aria-label="At"><span data-part="field"><input class="cp-input" id="at" aria-label="Time"></span>',
    );
    group.append(later);
    sync();
    expect((group.querySelector("#at") as HTMLInputElement).getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("writes no state when a change or sync() leaves every field as it was", async () => {
    const { group, never } = cadence();
    const sync = enhanceChoiceFields(group, { signal: life.signal });
    const writes = await attributeWrites(group, () => {
      never.dispatchEvent(new Event("change", { bubbles: true }));
      sync();
    });
    expect(writes).toEqual([]);
  });

  it("removes the state it wrote once its signal aborts", () => {
    const { group, minutes } = cadence();
    enhanceChoiceFields(group, { signal: life.signal });
    life.abort();
    expect(minutes.hasAttribute("aria-disabled")).toBe(false);
    expect(minutes.hasAttribute("tabindex")).toBe(false);
  });
});

describe("a choice's look", () => {
  useSystemSheet();

  const set = (button: string): HTMLElement =>
    build(
      `<fieldset class="cp-choices"><legend>Formats</legend>${button}<label class="cp-list-row"><input type="checkbox"><span>SRT</span></label></fieldset>`,
    );

  it("floats its legend into a row beside a button that follows it, and not without one", () => {
    const el = set('<button class="cp-button" type="button">Reset</button>');
    expect(getComputedStyle(q(el, "legend")).float).not.toBe("none");
    expect(getComputedStyle(q(el, "legend")).display).toBe("flex");
    const bare = set("");
    expect(getComputedStyle(q(bare, "legend")).float).toBe("none");
    expect(getComputedStyle(q(bare, "legend")).display).toBe("block");
  });

  it("holds the floated legend over a later rule of one type less", () => {
    const el = build(
      '<style>.app .cp-choices > legend { float: none; }</style><div class="app"><fieldset class="cp-choices"><legend>Formats</legend><button class="cp-button" type="button">Reset</button></fieldset></div>',
    );
    expect(getComputedStyle(q(el, "legend")).float).not.toBe("none");
  });

  it.each([
    [
      "after the box",
      '<label class="cp-list-row"><input type="checkbox"{d}><span class="cp-cell-stack"><span>SRT</span><small>Plain text</small></span></label>',
    ],
    [
      "before the box",
      '<label class="cp-list-row"><span class="cp-cell-stack"><span>SRT</span><small>Plain text</small></span><input type="checkbox"{d}></label>',
    ],
  ])("mutes a note %s with its disabled choice", (_, html) => {
    const off = build(
      `<fieldset class="cp-choices">${html.replace("{d}", " disabled")}</fieldset>`,
    );
    expect(getComputedStyle(q(off, ".cp-list-row")).color).toBe(resolved("var(--cp-ink-disabled)"));
    expect(getComputedStyle(q(off, "small")).color).toBe(resolved("var(--cp-ink-disabled)"));
    const on = build(`<fieldset class="cp-choices">${html.replace("{d}", "")}</fieldset>`);
    expect(getComputedStyle(q(on, "small")).color).toBe(resolved("var(--cp-ink-muted)"));
  });

  it.each([
    [
      "after",
      '<div class="cp-list-row"><input type="radio"{d}><span data-part="field"><label>Every</label><input class="cp-input"></span></div>',
    ],
    [
      "before",
      '<div class="cp-list-row"><span data-part="field"><label>Every</label><input class="cp-input"></span><input type="radio"{d}></div>',
    ],
  ])("gives a field's labels %s a disabled radio the disabled cursor", (_, html) => {
    expect(getComputedStyle(q(build(html.replace("{d}", " disabled")), "label")).cursor).toBe(
      "not-allowed",
    );
    expect(getComputedStyle(q(build(html.replace("{d}", "")), "label")).cursor).toBe("pointer");
  });
});

describe("enhanceChoiceFields in a second document", () => {
  it("chooses the radio when its field takes focus", () => {
    const { doc, win } = frame();
    const { group, every, minutes } = cadence(doc);
    enhanceChoiceFields(group, { signal: life.signal });
    minutes.dispatchEvent(new win.FocusEvent("focusin", { bubbles: true }));
    expect(every.checked).toBe(true);
  });
});
