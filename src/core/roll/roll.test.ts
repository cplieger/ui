import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { DUR, EASE } from "../../foundations/motion/motion.js";
import { frame } from "../test-helpers/frame.js";
import { measureRoll, roll, rollText } from "./roll.js";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function windowOf(text: string, number = false): HTMLElement {
  const host = document.createElement("span");
  host.className = "cp-roll";
  if (number) {
    host.dataset["kind"] = "number";
  }
  // The stylesheet's window, inline, so the test needs no css/system.
  Object.assign(host.style, {
    display: "inline-grid",
    gridTemplateColumns: "max-content",
    overflow: "hidden",
    blockSize: "1lh",
  });
  host.textContent = text;
  document.body.append(host);
  return host;
}

const settle = (host: HTMLElement) =>
  Promise.all(host.getAnimations({ subtree: true }).map((a) => a.finished));

describe("roll", () => {
  it("slides the new line in and leaves it alone in the window", async () => {
    const host = windowOf("Grab");
    roll(host, "Grabbed");
    const [from, to] = [...host.children] as HTMLElement[];
    expect(from?.textContent).toBe("Grab");
    expect(to?.textContent).toBe("Grabbed");
    await settle(host);
    expect([...host.children].map((c) => c.textContent)).toEqual(["Grabbed"]);
    expect(rollText(host)).toBe("Grabbed");
  });

  it("names the button it is in by the line it rolls to, while the roll runs", () => {
    const button = document.createElement("button");
    button.append(windowOf("Grab"));
    document.body.append(button);
    roll(button.firstElementChild as HTMLElement, "Grabbed");
    expect(button.children[0]?.children).toHaveLength(2);
    expect(page.getByRole("button", { name: "Grabbed", exact: true }).query()).toBe(button);
  });

  it("glides the window to the new line's width", () => {
    const host = windowOf("Grab");
    const wide = measureRoll(host, "Grabbed");
    roll(host, "Grabbed");
    expect(Number.parseFloat(host.style.inlineSize)).toBeCloseTo(wide, 1);
  });

  it("measures and glides at the laid-out width inside a scaled box, as a pressed button is", () => {
    const flat = measureRoll(windowOf("Grabbing…"), "Grabbing…");
    const host = windowOf("Grab");
    const press = document.createElement("span");
    press.style.display = "inline-block";
    press.style.transform = "scale(0.5)";
    press.append(host);
    document.body.append(press);
    expect(measureRoll(host, "Grabbing…")).toBeCloseTo(flat, 1);
    roll(host, "Grabbing…");
    expect(Number.parseFloat(host.style.inlineSize)).toBeCloseTo(flat, 1);
  });

  it("brings the new line up from below, or down from above when it rolls down", () => {
    const up = windowOf("1");
    roll(up, "2");
    const enter = (host: HTMLElement) =>
      (host.lastElementChild as HTMLElement).getAnimations()[0]?.effect as KeyframeEffect;
    expect(enter(up).getKeyframes()[0]?.["translate"]).toMatch(/^0(px)? 110%$/);
    const down = windowOf("2");
    roll(down, "1", { down: true });
    expect(enter(down).getKeyframes()[0]?.["translate"]).toMatch(/^0(px)? -110%$/);
  });

  /** `easing` as this engine writes it back, which can round its numbers. */
  const written = (easing: string) =>
    document.createElement("i").animate([], { easing }).effect?.getTiming().easing;

  /** What each animation on `line` moves, with its duration and easing. */
  const motions = (line: Element | null) =>
    (line?.getAnimations() ?? []).map((a) => {
      const effect = a.effect as KeyframeEffect;
      const { duration, easing } = effect.getTiming();
      const props = Object.keys(effect.getKeyframes()[0] ?? {}).filter(
        (k) => !["offset", "easing", "composite", "computedOffset"].includes(k),
      );
      return { props, duration, easing };
    });

  it("slides words over the long token on the spring and fades them over the short one, easing out", () => {
    const host = windowOf("Grab");
    roll(host, "Grabbed");
    const [from, to] = [...host.children];
    for (const line of [from, to]) {
      const m = motions(line ?? null);
      expect(m.map((x) => [x.props, x.duration])).toEqual([
        [["translate"], DUR.long],
        [["opacity"], DUR.short],
      ]);
      expect([m[0]?.easing, m[1]?.easing]).toEqual([written(EASE.spring), written(EASE.out)]);
    }
  });

  it("rolls a number the window's height rounded to whole pixels over the medium token, with no fade", () => {
    const host = windowOf("100%", true);
    host.style.font = "13px/1.5 sans-serif";
    roll(host, "110%");
    const enter = motions(host.lastElementChild);
    expect(enter.map((x) => [x.props, x.duration, x.easing])).toEqual([
      [["translate"], DUR.medium, written(EASE.out)],
    ]);
    const first = (host.lastElementChild as HTMLElement).getAnimations()[0]
      ?.effect as KeyframeEffect;
    const by = /^0(?:px)? (-?[\d.]+)px$/.exec(String(first.getKeyframes()[0]?.["translate"]));
    const px = Number(by?.[1]);
    expect(Number.isInteger(px)).toBe(true);
    expect(Math.abs(px - host.getBoundingClientRect().height)).toBeLessThanOrEqual(0.5);
  });

  it("takes over a roll in flight, so two lines never show side by side", async () => {
    const host = windowOf("100", true);
    roll(host, "110");
    roll(host, "120");
    expect(host.children.length).toBe(2);
    expect([...host.children].map((c) => c.textContent)).toEqual(["110", "120"]);
    roll(host, "130");
    expect(host.textContent).not.toContain("100");
    await settle(host);
    expect(host.textContent).toBe("130");
  });

  it("does nothing when the text is already on show", () => {
    const host = windowOf("Saved");
    roll(host, "Saved");
    expect(host.getAnimations({ subtree: true })).toEqual([]);
    expect(host.children.length).toBe(1);
  });

  it.each([false, true])(
    "cross-fades the lines in place under reduced motion, a number too: %s",
    async (number) => {
      vi.stubGlobal(
        "matchMedia",
        (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList,
      );
      const host = windowOf("Save changes", number);
      roll(host, "Saved");
      const [from, to] = [...host.children];
      for (const line of [from, to]) {
        expect(motions(line ?? null)).toEqual([
          { props: ["opacity"], duration: DUR.short, easing: written(EASE.out) },
        ]);
      }
      expect(from?.getAttribute("aria-hidden")).toBe("true");
      await settle(host);
      expect([...host.children].map((c) => c.textContent)).toEqual(["Saved"]);
    },
  );

  it("measures a line without leaving anything in the window", () => {
    const host = windowOf("A");
    expect(measureRoll(host, "A much longer line")).toBeGreaterThan(measureRoll(host, "A"));
    expect(host.innerHTML).toBe("A");
  });
});

describe("roll in a second document", () => {
  it("keeps the line on show as the one it reads", () => {
    const { doc } = frame();
    const host = doc.createElement("span");
    host.className = "cp-roll";
    const line = doc.createElement("span");
    line.textContent = "Grab";
    host.append(line, doc.createTextNode(""));
    doc.body.append(host);
    expect(rollText(host)).toBe("Grab");
    expect(host.firstChild).toBe(line);
  });
});
