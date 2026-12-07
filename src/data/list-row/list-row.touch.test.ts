import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { cdp, server } from "vitest/browser";

import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { installRowActions } from "./list-row.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    tap: (at: { x: number; y: number }) => Promise<void>;
  }
}

useSystemSheet();

const life = new AbortController();
beforeAll(() => {
  document.documentElement.classList.add("cp");
  installRowActions({ signal: life.signal });
  installTooltips({ signal: life.signal });
});
afterAll(() => {
  life.abort();
  document.documentElement.classList.remove("cp");
});
afterEach(() => {
  document.body.replaceChildren();
});

/** A list row of a title link and a tipped part, in a 40rem list. */
function tipped(): HTMLElement {
  const ul = document.createElement("ul");
  ul.className = "cp-list";
  ul.style.inlineSize = "40rem";
  ul.innerHTML =
    '<li><div class="cp-list-row"><span class="cp-cell-stack"><a href="#frieren">Frieren</a><small>Checked 4 minutes ago</small></span><button type="button" data-cp-tip-toggle data-cp-tip="Step 2 of 4: grabbing">2/4</button></div></li>';
  document.body.append(ul);
  return ul.querySelector(".cp-list-row") as HTMLElement;
}

const settle = () => new Promise((ok) => setTimeout(ok, 0));
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const tip = () => document.querySelector(".cp-tooltip");
const tipSays = () => (tip()?.matches(":popover-open") === true ? tip()?.textContent : null);
function centre(el: Element): { x: number; y: number } {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}
/** The hrefs of the links a click reached, in order. */
function clicks(): string[] {
  const heard: string[] = [];
  document.body.addEventListener("click", (e) => {
    const a = (e.target as Element).closest("a");
    if (a !== null) {
      e.preventDefault();
      heard.push(a.getAttribute("href") ?? "");
    }
  });
  return heard;
}

describe("a row's tipped part with a real touchscreen", () => {
  it("toggles the part's tip at a tap and follows no action, while a tap at the row's far end follows it", async () => {
    const r = tipped();
    await settle();
    const part = r.querySelector("[data-cp-tip-toggle]") as HTMLElement;
    const heard = clicks();
    await server.commands.tap(centre(part));
    await expect.poll(tipSays).toBe("Step 2 of 4: grabbing");
    expect(part.getAttribute("aria-describedby")).toBe(tip()?.id);
    expect(document.activeElement).toBe(part);
    await server.commands.tap(centre(part));
    await expect.poll(tipSays).toBeNull();
    expect(heard).toEqual([]);
    const box = r.getBoundingClientRect();
    await server.commands.tap({ x: box.right - 4, y: box.top + box.height / 2 });
    await expect.poll(() => heard).toEqual(["#frieren"]);
  });
});

// Only Chromium's driver holds a finger down and moves it, through CDP; it
// takes page coordinates, and the test page is a frame inside the runner.
describe.runIf(server.browser === "chromium")(
  "a row's tipped part with Chromium's touch input",
  () => {
    const touch = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      at?: { x: number; y: number },
      timestamp?: number,
    ) => {
      const f = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
      await cdp().send("Input.dispatchTouchEvent", {
        type,
        touchPoints: at === undefined ? [] : [{ x: f.left + at.x, y: f.top + at.y }],
        ...(timestamp === undefined ? {} : { timestamp }),
      });
    };

    it("leaves the part's tip as it was, and follows no action, when a scroll takes a finger's press on it", async () => {
      const r = tipped();
      r.closest("ul")?.style.setProperty("margin-block", "40vh 200vh");
      await settle();
      const part = r.querySelector("[data-cp-tip-toggle]") as HTMLElement;
      const heard = clicks();
      // Timed 16ms apart and held 0.4s before the lift, so Chromium reads a
      // slow drag and flings nothing past the lift.
      const scroll = async () => {
        const c = centre(part);
        const t = Date.now() / 1000;
        await touch("touchStart", c, t);
        for (const i of [1, 2, 3, 4, 5, 6]) {
          await touch("touchMove", { x: c.x, y: c.y - i * 12 }, t + i * 0.016);
        }
        await touch("touchEnd", undefined, t + 0.4);
        await frames();
      };
      await scroll();
      expect(tipSays()).toBeNull();
      scrollTo(0, 0);
      await touch("touchStart", centre(part));
      await touch("touchEnd");
      await expect.poll(tipSays).toBe("Step 2 of 4: grabbing");
      await scroll();
      expect(tipSays()).toBe("Step 2 of 4: grabbing");
      expect(heard).toEqual([]);
    });

    it("follows neither row's action, nor shows a part's tip, when a row lands above the row a finger holds", async () => {
      const r = tipped();
      await settle();
      const ul = r.closest("ul") as HTMLElement;
      const part = r.querySelector("[data-cp-tip-toggle]") as HTMLElement;
      const heard = clicks();
      const at = centre(part);
      await touch("touchStart", at);
      const li = document.createElement("li");
      li.innerHTML = r.outerHTML.replace("#frieren", "#dandadan");
      ul.prepend(li);
      await settle();
      await touch("touchEnd");
      await frames();
      expect(heard).toEqual([]);
      expect(tipSays()).toBeNull();
    });
  },
);
