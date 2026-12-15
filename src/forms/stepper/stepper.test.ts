import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { enhanceStepper } from "./stepper.js";
import { frame } from "../../core/test-helpers/frame.js";
import { sameValueWrites } from "../../core/test-helpers/writes.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function stepper(
  value = "3",
  step = "1",
  doc: Document = document,
): { s: HTMLElement; input: HTMLInputElement; minus: HTMLButtonElement; plus: HTMLButtonElement } {
  const s = doc.createElement("div");
  s.className = "cp-stepper";
  s.setAttribute("role", "group");
  s.setAttribute("aria-label", "Parallel checks");
  // Static test markup, never caller text.
  s.setHTMLUnsafe(
    `<button class="cp-button" type="button" data-step="-1" aria-label="Fewer">-</button><input type="number" min="1" max="8" step="${step}" value="${value}" aria-label="Parallel checks"><button class="cp-button" type="button" data-step="1" aria-label="More">+</button>`,
  );
  doc.body.append(s);
  const [minus, plus] = [...s.querySelectorAll("button")] as HTMLButtonElement[];
  return {
    s,
    input: s.querySelector("input") as HTMLInputElement,
    minus: minus as HTMLButtonElement,
    plus: plus as HTMLButtonElement,
  };
}

describe("enhanceStepper", () => {
  it("steps by the field's own step within its range, and tells the form at each change", async () => {
    const { s, input, minus, plus } = stepper("3", "2");
    const seen: string[] = [];
    input.addEventListener("change", () => seen.push(input.value));
    enhanceStepper(s, { signal: life.signal });
    await userEvent.click(plus);
    await userEvent.click(plus);
    expect(input.value).toBe("7");
    await userEvent.click(minus);
    expect(seen).toEqual(["5", "7", "5"]);
  });

  it("marks both buttons unavailable while its field is disabled, and a press does nothing", async () => {
    const { s, input, minus, plus } = stepper("3");
    enhanceStepper(s, { signal: life.signal });
    const marks = (): (string | null)[] =>
      [minus, plus].map((b) => b.getAttribute("aria-disabled"));
    input.disabled = true;
    await expect.poll(marks).toEqual(["true", "true"]);
    // A press reaches a button marked unavailable, which Playwright only sends forced.
    await userEvent.click(plus, { force: true });
    expect(input.value).toBe("3");
    input.disabled = false;
    await expect.poll(marks).toEqual([null, null]);
  });

  it("marks the button at the end it cannot pass, and a press of it does nothing", async () => {
    const { s, input, minus, plus } = stepper("7");
    let changes = 0;
    input.addEventListener("change", () => (changes += 1));
    enhanceStepper(s, { signal: life.signal });
    expect(plus.hasAttribute("aria-disabled")).toBe(false);
    await userEvent.click(plus);
    expect([input.value, plus.getAttribute("aria-disabled")]).toEqual(["8", "true"]);
    // A press reaches a button marked unavailable, which Playwright only sends forced.
    await userEvent.click(plus, { force: true });
    expect([input.value, changes]).toEqual(["8", 1]);
    input.value = "1";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(minus.getAttribute("aria-disabled")).toBe("true");
    expect(plus.hasAttribute("aria-disabled")).toBe(false);
  });

  it("says each new value through the announcer", async () => {
    installAnnouncer({ signal: life.signal });
    const { s, plus } = stepper("3");
    enhanceStepper(s, { signal: life.signal });
    await userEvent.click(plus);
    const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;
    await expect.poll(polite).toBe("4");
  });

  it("says only the last value of a held press, with no run of the values before it", async () => {
    installAnnouncer({ signal: life.signal });
    const { s, plus } = stepper("1");
    enhanceStepper(s, { signal: life.signal });
    // A held Enter on a button presses it at each key repeat, about 33ms.
    for (let i = 0; i < 6; i++) {
      plus.click();
      await new Promise((r) => setTimeout(r, 33));
    }
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("7");
  });

  it("rolls the number over the field while it changes, and a keystroke ends the roll at once", async () => {
    const { s, input, plus } = stepper("3");
    enhanceStepper(s, { signal: life.signal });
    const rolling: boolean[] = [];
    // Read as the press lands, since a slow press can outlast the roll.
    document.addEventListener("click", () => rolling.push(s.hasAttribute("data-cp-rolling")), {
      signal: life.signal,
    });
    await userEvent.click(plus);
    expect(rolling).toEqual([true]);
    await Promise.allSettled(s.getAnimations({ subtree: true }).map((a) => a.finished));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.hasAttribute("data-cp-rolling")).toBe(false);
    // Held mid-roll, so only the keystroke can end it.
    document.addEventListener(
      "click",
      () => {
        for (const a of s.getAnimations({ subtree: true })) {
          a.pause();
        }
      },
      { signal: life.signal },
    );
    await userEvent.click(plus);
    expect(rolling).toEqual([true, true]);
    expect(s.hasAttribute("data-cp-rolling")).toBe(true);
    input.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(s.hasAttribute("data-cp-rolling")).toBe(false);
  });

  it("writes no same-value data-cp-rolling for a step while it rolls", async () => {
    const { s, input, plus } = stepper("3");
    enhanceStepper(s, { signal: life.signal });
    plus.click();
    expect(s.hasAttribute("data-cp-rolling")).toBe(true);
    const writes = await sameValueWrites(s, () => {
      plus.click();
    }, ["data-cp-rolling"]);
    expect([writes, input.value]).toEqual([[], "5"]);
  });

  it("removes its roll and the end marks once its signal aborts", async () => {
    const { s, plus } = stepper("8");
    enhanceStepper(s, { signal: life.signal });
    expect(plus.getAttribute("aria-disabled")).toBe("true");
    life.abort();
    expect(s.querySelector(".cp-stepper-show")).toBeNull();
    expect(plus.hasAttribute("aria-disabled")).toBe(false);
  });

  it("moves a number field ten steps on Shift with Up or Down", async () => {
    const { input } = stepper("3");
    input.max = "40";
    enhanceStepper(input.parentElement as HTMLElement, { signal: life.signal });
    input.focus();
    await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
    expect(input.value).toBe("13");
    await userEvent.keyboard("{ArrowDown}");
    expect(input.value).toBe("12");
  });
});

function nudge(value = "+1.25"): {
  s: HTMLElement;
  input: HTMLInputElement;
  button: (label: string) => HTMLButtonElement;
} {
  const wrap = document.createElement("div");
  // Static test markup, never caller text.
  wrap.setHTMLUnsafe(
    `<div class="cp-stepper"><button type="button" data-step="-10">-1 s</button><button type="button" data-step="-1">-0.1 s</button><input id="offset" value="${value}" inputmode="decimal" data-min="-2" data-max="2" data-step="0.1" aria-label="Offset"><button type="button" data-step="1">+0.1 s</button><button type="button" data-step="10">+1 s</button></div><button type="button" data-reset="0" aria-controls="offset">Reset</button><button type="button" data-reset aria-controls="offset">Undo</button><button type="button" data-reset="1" aria-controls="other">Other</button>`,
  );
  document.body.append(wrap);
  return {
    s: wrap.querySelector(".cp-stepper") as HTMLElement,
    input: wrap.querySelector("input") as HTMLInputElement,
    button: (label) =>
      [...wrap.querySelectorAll("button")].find(
        (b) => b.textContent === label,
      ) as HTMLButtonElement,
  };
}

describe("enhanceStepper with a signed text field", () => {
  it("steps by multiples of its data-step, shows the sign, and keeps within its range", async () => {
    const { s, input, button } = nudge();
    const seen: string[] = [];
    input.addEventListener("change", () => seen.push(input.value));
    enhanceStepper(s, { signal: life.signal });
    await userEvent.click(button("+0.1 s"));
    expect(input.value).toBe("+1.35");
    await userEvent.click(button("-1 s"));
    await userEvent.click(button("-1 s"));
    expect(input.value).toBe("\u22120.65");
    await userEvent.click(button("-1 s"));
    await userEvent.click(button("-1 s"));
    expect(input.value).toBe("\u22122.00");
    expect(button("-1 s").getAttribute("aria-disabled")).toBe("true");
    expect(seen).toEqual(["+1.35", "+0.35", "\u22120.65", "\u22121.65", "\u22122.00"]);
  });

  it("steps on Up and Down, ten steps with Shift", async () => {
    const { s, input } = nudge("0.00");
    enhanceStepper(s, { signal: life.signal });
    input.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(input.value).toBe("+0.10");
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(input.value).toBe("\u22120.90");
  });

  it("resets from a button beside it that controls its field, to its data-reset or else the markup's value", async () => {
    const { s, input, button } = nudge();
    enhanceStepper(s, { signal: life.signal });
    await userEvent.click(button("Other"));
    expect(input.value).toBe("+1.25");
    await userEvent.click(button("Reset"));
    expect(input.value).toBe("0.00");
    // The roll lays its words beside the field while it runs, which moves the
    // next button under a pointer aimed before the roll settled.
    await Promise.allSettled(s.getAnimations({ subtree: true }).map((a) => a.finished));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.hasAttribute("data-cp-rolling")).toBe(false);
    await userEvent.click(button("Undo"));
    expect(input.value).toBe("+1.25");
    life.abort();
    await userEvent.click(button("Reset"));
    expect(input.value).toBe("+1.25");
  });

  it("resets from a Reset rendered after it was enhanced, before it was attached", async () => {
    const { s, input, button } = nudge();
    const wrap = s.parentElement as HTMLElement;
    wrap.remove();
    for (const b of wrap.querySelectorAll("[data-reset]")) {
      b.remove();
    }
    enhanceStepper(s, { signal: life.signal });
    document.body.append(wrap);
    wrap.insertAdjacentHTML(
      "beforeend",
      '<button type="button" data-reset="0" aria-controls="offset">Reset</button>',
    );
    await userEvent.click(button("Reset"));
    expect(input.value).toBe("0.00");
  });

  it("resets from a Reset whose aria-controls lists its field among others, and not from one naming another", async () => {
    const { s, input, button } = nudge();
    s.parentElement?.insertAdjacentHTML(
      "beforeend",
      '<button type="button" data-reset="1" aria-controls="other  offset">Both</button><button type="button" data-reset="-1" aria-controls="offsets">Near</button>',
    );
    enhanceStepper(s, { signal: life.signal });
    await userEvent.click(button("Near"));
    expect(input.value).toBe("+1.25");
    await userEvent.click(button("Both"));
    expect(input.value).toBe("+1.00");
  });

  it("does nothing from a Reset marked unavailable", async () => {
    const { s, input, button } = nudge();
    button("Reset").setAttribute("aria-disabled", "true");
    enhanceStepper(s, { signal: life.signal });
    // A press reaches a button marked unavailable, which Playwright only sends forced.
    await userEvent.click(button("Reset"), { force: true });
    expect(input.value).toBe("+1.25");
  });

  it("does nothing from a Reset once its stepper is gone from the page, with no signal to end it", async () => {
    installAnnouncer({ signal: life.signal });
    const { s, input, button } = nudge();
    const heard: string[] = [];
    for (const type of ["input", "change"]) {
      input.addEventListener(type, () => heard.push(type));
    }
    enhanceStepper(s);
    s.remove();
    await userEvent.click(button("Reset"));
    await new Promise((r) => setTimeout(r, 200));
    expect([input.value, heard]).toEqual(["+1.25", []]);
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("");
  });

  it("settles a typed value to its form within the range, and puts back the last for text", async () => {
    const { s, input } = nudge();
    enhanceStepper(s, { format: (v) => `${v.toFixed(1)} s`, signal: life.signal });
    expect(input.value).toBe("1.3 s");
    await userEvent.clear(input);
    await userEvent.type(input, "\u22121,5");
    input.blur();
    expect(input.value).toBe("-1.5 s");
    await userEvent.clear(input);
    await userEvent.type(input, "soon");
    input.blur();
    expect(input.value).toBe("-1.5 s");
    await userEvent.clear(input);
    await userEvent.type(input, "9");
    input.blur();
    expect(input.value).toBe("2.0 s");
  });
});

describe("enhanceStepper in a second document", () => {
  it("steps on a press of its buttons", () => {
    const { doc } = frame();
    const { s, input, plus } = stepper("3", "1", doc);
    enhanceStepper(s, { signal: life.signal });
    plus.click();
    expect(input.value).toBe("4");
  });
});
