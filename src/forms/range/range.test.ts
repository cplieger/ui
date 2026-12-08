import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhanceRange } from "./range.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function row(value = "12"): { range: HTMLInputElement; output: HTMLOutputElement; r: HTMLElement } {
  const r = document.createElement("div");
  r.className = "cp-range-row";
  r.style.inlineSize = "300px";
  const range = document.createElement("input");
  range.type = "range";
  range.className = "cp-range";
  range.min = "0";
  range.max = "50";
  range.value = value;
  range.setAttribute("aria-label", "Minimum seeders");
  const output = document.createElement("output");
  r.append(range, output);
  document.body.append(r);
  return { range, output, r };
}

describe("enhanceRange", () => {
  it("fills the track to the thumb and writes the value, in the caller's words", async () => {
    const { range, output } = row("10");
    enhanceRange(range, { output, format: (v) => `${String(v)} seeders`, signal: life.signal });
    expect(range.style.getPropertyValue("--cp-range-fill")).toBe("20%");
    expect(output.value).toBe("10 seeders");
    range.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect([output.value, range.style.getPropertyValue("--cp-range-fill")]).toEqual([
      "11 seeders",
      "22%",
    ]);
  });

  it("shows the value over the thumb while a pointer holds it", async () => {
    const { range, r } = row("25");
    enhanceRange(range, { signal: life.signal });
    const tip = r.querySelector(".cp-range-tip") as HTMLElement;
    expect(tip.textContent).toBe("25");
    range.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(r.hasAttribute("data-cp-held")).toBe(true);
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    expect(r.hasAttribute("data-cp-held")).toBe(false);
  });

  it("says its value once, in the caller's words, as the slider's own value", async () => {
    const { range, output } = row("10");
    enhanceRange(range, { output, format: (v) => `${String(v)} seeders`, signal: life.signal });
    // An output is a polite live region, which would say each value again
    // after the slider says it.
    expect(output.getAttribute("aria-live")).toBe("off");
    expect(range.getAttribute("aria-valuetext")).toBe("10 seeders");
    range.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(range.getAttribute("aria-valuetext")).toBe("11 seeders");
  });

  it("gives no value text where its words are the number", () => {
    const { range, output } = row("10");
    enhanceRange(range, { output, signal: life.signal });
    expect([range.hasAttribute("aria-valuetext"), output.getAttribute("aria-live")]).toEqual([
      false,
      "off",
    ]);
  });

  it("shows its form's value again after an uncancelled reset, from the first or a newly saved one", async () => {
    const { range, output, r } = row("5");
    // The markup's value, which a reset puts back.
    range.defaultValue = "5";
    const form = document.createElement("form");
    form.append(r);
    document.body.append(form);
    enhanceRange(range, { output, format: (v) => `${String(v)} seeders`, signal: life.signal });
    const tip = r.querySelector(".cp-range-tip") as HTMLElement;
    const shown = (): string[] => [
      range.value,
      output.value,
      range.style.getPropertyValue("--cp-range-fill"),
      tip.textContent,
    ];
    const move = (to: string): void => {
      range.value = to;
      range.dispatchEvent(new Event("input", { bubbles: true }));
    };
    move("20");
    form.reset();
    await expect.poll(shown).toEqual(["5", "5 seeders", "10%", "5 seeders"]);
    // A save takes the value as the field's default, as guardChanges does.
    move("20");
    range.defaultValue = "20";
    move("30");
    form.reset();
    await expect.poll(shown).toEqual(["20", "20 seeders", "40%", "20 seeders"]);
    // A cancelled reset paints nothing again: a script's value, set with no
    // input event, stays unpainted.
    move("30");
    range.value = "40";
    form.addEventListener("reset", (e) => {
      e.preventDefault();
    });
    form.reset();
    await new Promise((done) => setTimeout(done, 20));
    expect(shown()).toEqual(["40", "30 seeders", "60%", "30 seeders"]);
  });

  it("removes its tip, its value text and the output's silence once its signal aborts", () => {
    const { range, output, r } = row();
    enhanceRange(range, { output, format: (v) => `${String(v)} GB`, signal: life.signal });
    life.abort();
    expect(r.querySelector(".cp-range-tip")).toBeNull();
    expect([range.hasAttribute("aria-valuetext"), output.hasAttribute("aria-live")]).toEqual([
      false,
      false,
    ]);
  });
});
