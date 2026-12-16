import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { build, q, useSystemSheet } from "../../system/test-helpers/css.js";
import { layoutPasses, mostPasses, readInOneFrame } from "../../core/test-helpers/layout-passes.js";
import { measure } from "../../core/measure/measure.js";
import { enhanceRange } from "./range.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const twoFrames = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        done();
      });
    });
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
    // The slider's observer paints its value on its first delivery, which a
    // loaded engine can hold past the polls below, painting the script's
    // value. Observers deliver in the order they were made.
    await new Promise<void>((done) => {
      const seen = new ResizeObserver(() => {
        seen.disconnect();
        done();
      });
      seen.observe(range);
    });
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

  it("shows a value the page set without an input event once the slider resizes", async () => {
    const { range, output, r } = row("10");
    enhanceRange(range, { output, format: (v) => `${String(v)} seeders`, signal: life.signal });
    await twoFrames();
    range.value = "30";
    range.style.inlineSize = "200px";
    const tip = r.querySelector(".cp-range-tip") as HTMLElement;
    await expect
      .poll(() => [
        range.style.getPropertyValue("--cp-range-fill"),
        output.value,
        tip.textContent,
        range.getAttribute("aria-valuetext"),
      ])
      .toEqual(["60%", "30 seeders", "30 seeders", "30 seeders"]);
  });

  it("paints nothing from a resize's frame once an earlier read there aborts it", async () => {
    const { range } = row("10");
    let armed = false;
    let late = 0;
    const format = (v: number): string => {
      late += armed ? 1 : 0;
      return String(v);
    };
    // Observed before the slider's own observer, so its read comes first in the frame.
    const first = new ResizeObserver(() => {
      if (armed) {
        measure(range, () => {
          life.abort();
          return undefined;
        });
      }
    });
    first.observe(range);
    enhanceRange(range, { format, signal: life.signal });
    // The slider's first observation queues a read for the frame after the
    // next, which would read the value set below before the aborting read.
    await twoFrames();
    await twoFrames();
    armed = true;
    range.value = "30";
    range.style.inlineSize = "200px";
    await expect.poll(() => life.signal.aborted).toBe(true);
    await twoFrames();
    first.disconnect();
    expect([range.style.getPropertyValue("--cp-range-fill"), late]).toEqual(["20%", 0]);
  });

  it("puts its value in words once per input", async () => {
    const { range, output } = row("10");
    let calls = 0;
    const format = (v: number): string => {
      calls += 1;
      return `${String(v)} seeders`;
    };
    enhanceRange(range, { output, format, signal: life.signal });
    await twoFrames();
    calls = 0;
    range.value = "30";
    range.dispatchEvent(new Event("input", { bubbles: true }));
    expect([calls, output.value]).toEqual([1, "30 seeders"]);
  });

  it("places its tip and stops reading when its words differ at every call", async () => {
    const { range, r } = row("10");
    let calls = 0;
    const format = (v: number): string => {
      calls += 1;
      return `${String(v)} (${String(calls)})`;
    };
    enhanceRange(range, { format, signal: life.signal });
    await twoFrames();
    range.style.inlineSize = "200px";
    await twoFrames();
    await twoFrames();
    const settled = calls;
    await twoFrames();
    await twoFrames();
    const tip = r.querySelector(".cp-range-tip") as HTMLElement;
    expect([calls, tip.style.getPropertyValue("--cp-range-tip-x") !== ""]).toEqual([settled, true]);
  });

  it("paints nothing from a resize's frame once its own words abort it", async () => {
    const { range, output } = row("10");
    let armed = false;
    const format = (v: number): string => {
      if (armed) {
        life.abort();
      }
      return `${String(v)} seeders`;
    };
    enhanceRange(range, { output, format, signal: life.signal });
    await twoFrames();
    armed = true;
    range.value = "30";
    range.style.inlineSize = "200px";
    await expect.poll(() => life.signal.aborted).toBe(true);
    await twoFrames();
    expect([range.getAttribute("aria-valuetext"), output.value]).toEqual([null, "10 seeders"]);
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

describe("a slider's tip", () => {
  useSystemSheet({ still: true });

  const INPUT = '<input class="cp-range" type="range" aria-label="Volume">';
  const TIP = '<span class="cp-range-tip">50</span>';
  // A later rule a class short of each branch, as an app's page could add.
  const LATER = "<style>.app .cp-range-row .cp-range-tip { opacity: 0; }</style>";

  it.each([
    ["after", INPUT + TIP],
    ["before", TIP + INPUT],
  ])(
    "shows a tip %s the slider while it is held or keyboard-focused, and hides it otherwise",
    async (_, inner) => {
      const el = build(`${LATER}<div class="app"><div class="cp-range-row">${inner}</div></div>`);
      const tip = (): string => getComputedStyle(q(el, ".cp-range-tip")).opacity;
      expect(tip()).toBe("0");
      q(el, ".cp-range-row").toggleAttribute("data-cp-held", true);
      expect(tip()).toBe("1");
      q(el, ".cp-range-row").removeAttribute("data-cp-held");
      await userEvent.keyboard("{Tab}");
      expect(document.activeElement).toBe(q(el, ".cp-range"));
      expect(tip()).toBe("1");
    },
  );
});

describe("enhanceRange on a page of sliders", () => {
  useSystemSheet();

  it("places every resized slider's tip from one pass a frame over their layout", async () => {
    const all = Array.from({ length: 12 }, () => {
      const made = row("25");
      enhanceRange(made.range, { output: made.output, signal: life.signal });
      return made;
    });
    const tipOf = (r: HTMLElement) =>
      r.querySelector<HTMLElement>(".cp-range-tip")?.style.getPropertyValue("--cp-range-tip-x");
    await expect.poll(() => all.every(({ r }) => tipOf(r) !== "")).toBe(true);
    const before = all.map(({ r }) => tipOf(r));
    const passes = await layoutPasses(
      document.body,
      () => {
        for (const { range } of all) {
          range.style.inlineSize = "240px";
        }
      },
      () => all.every(({ r }, i) => tipOf(r) !== before[i]),
    );
    expect(mostPasses(passes)).toBe(1);
    expect(
      readInOneFrame(
        passes,
        all.map(({ range }) => range),
      ),
    ).toBe(true);
  });
});
