import { afterEach, describe, expect, it } from "vitest";
import { cdp, server, userEvent } from "vitest/browser";

import { installTooltips } from "./tooltip.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    tap: (at: { x: number; y: number }) => Promise<void>;
    move: (at: { x: number; y: number }) => Promise<void>;
  }
}

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const tip = () => document.querySelector(".cp-tooltip") as HTMLElement;
/** The words of the tip that shows, or null while none does. */
const says = () => (tip().matches(":popover-open") ? tip().textContent : null);

function centre(el: Element): { x: number; y: number } {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}

/** A tip toggle, as tooltip.md documents one. */
function toggle(words: string, text: string): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.style.padding = "8px";
  el.textContent = text;
  el.dataset["cpTip"] = words;
  el.dataset["cpTipToggle"] = "";
  return el;
}

/** Each element given on a line of its own, spaced so no two touch. */
function lines(...els: HTMLElement[]): void {
  for (const el of els) {
    const line = document.createElement("div");
    line.style.marginBlock = "24px";
    line.append(el);
    document.body.append(line);
  }
}

/** The elements a click reached, in order. */
function clicks(...els: Element[]): Element[] {
  const heard: Element[] = [];
  for (const el of els) {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      heard.push(el);
    });
  }
  return heard;
}

/** Two animation frames, past the frame after a lift. */
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

describe("installTooltips with a real touchscreen", () => {
  it("toggles a tip toggle's tip at a tap, keeps it through a tap on the tip, and hides it at a second tap or a tap elsewhere", async () => {
    installTooltips({ signal: life.signal });
    const el = toggle("People sharing the release right now", "Seeders");
    const other = document.createElement("p");
    other.textContent = "Library";
    lines(el, other);
    await server.commands.tap(centre(el));
    await expect.poll(says).toBe("People sharing the release right now");
    expect(el.getAttribute("aria-describedby")).toBe(tip().id);
    await server.commands.tap(centre(tip()));
    await frames();
    expect(says()).toBe("People sharing the release right now");
    await server.commands.tap(centre(el));
    await expect.poll(says).toBeNull();
    await server.commands.tap(centre(el));
    await expect.poll(says).toBe("People sharing the release right now");
    await server.commands.tap(centre(other));
    await expect.poll(says).toBeNull();
  });

  it("toggles an aria-disabled button's tip at a tap, which still reaches its click, and moves the tip from one toggle to the next", async () => {
    installTooltips({ signal: life.signal });
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Refresh now";
    b.setAttribute("aria-disabled", "true");
    b.dataset["cpTip"] = "Refreshed 10 seconds ago";
    const el = toggle("Step 2 of 4", "2/4");
    lines(b, el);
    const heard = clicks(b);
    await server.commands.tap(centre(b));
    await expect.poll(says).toBe("Refreshed 10 seconds ago");
    expect(heard).toEqual([b]);
    await server.commands.tap(centre(el));
    await expect.poll(says).toBe("Step 2 of 4");
    expect(b.hasAttribute("aria-describedby")).toBe(false);
    b.setAttribute("aria-disabled", "false");
    await server.commands.tap(centre(b));
    await expect.poll(says).toBeNull();
    await frames();
    expect(says()).toBeNull();
    expect(heard).toEqual([b, b]);
  });

  it("keeps a tip a tap showed while the mouse rests on another tipped control, until Escape", async () => {
    installTooltips({ signal: life.signal, delay: 100 });
    const el = toggle("People sharing the release right now", "Seeders");
    const other = document.createElement("button");
    other.type = "button";
    other.textContent = "Refresh";
    other.dataset["cpTip"] = "Refresh the list";
    lines(el, other);
    await server.commands.tap(centre(el));
    await expect.poll(says).toBe("People sharing the release right now");
    await server.commands.move(centre(other));
    await new Promise((r) => setTimeout(r, 500));
    expect(says()).toBe("People sharing the release right now");
    await userEvent.keyboard("{Escape}");
    expect(says()).toBeNull();
    await server.commands.move({ x: 1, y: 1 });
    await server.commands.move(centre(other));
    await expect.poll(says).toBe("Refresh the list");
  });
});

// Only Chromium's driver holds a finger down, moves it, joins a second
// contact or presses a pen, through CDP; it takes page coordinates, and the
// test page is a frame inside the runner.
describe.runIf(server.browser === "chromium")(
  "installTooltips with Chromium's touch and pen input",
  () => {
    const page = (p: { x: number; y: number }) => {
      const f = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
      return { x: f.left + p.x, y: f.top + p.y };
    };
    const touch = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      ...at: { x: number; y: number }[]
    ) => {
      await cdp().send("Input.dispatchTouchEvent", {
        type,
        touchPoints: at.map((p, id) => ({ ...page(p), id })),
      });
    };
    const pen = async (
      type: "mousePressed" | "mouseReleased",
      at: { x: number; y: number },
      button: "left" | "right" = "left",
    ) => {
      await cdp().send("Input.dispatchMouseEvent", {
        type,
        ...page(at),
        button,
        buttons: type === "mousePressed" ? (button === "left" ? 1 : 2) : 0,
        clickCount: 1,
        pointerType: "pen",
      });
    };

    it("shows a tip only for the toggle the engine both pressed and clicked, for a lift 2px over the next toggle", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      const b = toggle("Seeding", "Seeds");
      a.style.marginInlineEnd = "0";
      const line = document.createElement("div");
      line.append(a, b);
      document.body.append(line);
      const heard = clicks(a, b);
      // Chromium's touch adjustment may take the press to either toggle.
      const pressed: EventTarget[] = [];
      line.addEventListener("pointerdown", (e) => pressed.push(e.target as EventTarget));
      const edge = a.getBoundingClientRect();
      const y = edge.top + edge.height / 2;
      await touch("touchStart", { x: edge.right - 1, y });
      await touch("touchMove", { x: edge.right + 2, y });
      await touch("touchEnd");
      await frames();
      const words = new Map<EventTarget, string>([
        [a, "Step 2 of 4"],
        [b, "Seeding"],
      ]);
      const tapped = heard.length === 1 && heard[0] === pressed[0] ? heard[0] : undefined;
      expect(says()).toBe(tapped === undefined ? null : words.get(tapped));
    });

    it("leaves the tip as it was when a finger moves 50px off its toggle and back before it lifts", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      lines(a);
      const heard = clicks(a);
      const c = centre(a);
      await touch("touchStart", c);
      await touch("touchMove", { x: c.x + 25, y: c.y });
      await touch("touchMove", { x: c.x + 50, y: c.y });
      await touch("touchMove", { x: c.x + 25, y: c.y });
      await touch("touchMove", c);
      await touch("touchEnd");
      await frames();
      expect(says()).toBe(heard.length === 1 ? "Step 2 of 4" : null);
    });

    it("shows a toggle's tip at a pen tip's tap, and leaves it for a press of the pen's barrel button", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      lines(a);
      a.addEventListener("contextmenu", (e) => {
        e.preventDefault();
      });
      await pen("mousePressed", centre(a), "right");
      await pen("mouseReleased", centre(a), "right");
      await frames();
      expect(says()).toBeNull();
      await pen("mousePressed", centre(a));
      await pen("mouseReleased", centre(a));
      await expect.poll(says).toBe("Step 2 of 4");
    });

    it.each([
      ["a finger, then a pen", "finger", "pen"],
      ["a pen, then a finger", "pen", "finger"],
    ])(
      "leaves the tip as it was for two contacts that overlap, %s, until both lift",
      async (_, first, second) => {
        installTooltips({ signal: life.signal });
        const a = toggle("Step 2 of 4", "2/4");
        const b = toggle("Seeding", "Seeds");
        lines(a, b);
        const down = async (how: string, at: { x: number; y: number }) => {
          await (how === "pen" ? pen("mousePressed", at) : touch("touchStart", at));
        };
        const up = async (how: string, at: { x: number; y: number }) => {
          await (how === "pen" ? pen("mouseReleased", at) : touch("touchEnd"));
        };
        await down(first, centre(a));
        await down(second, centre(b));
        await up(second, centre(b));
        await up(first, centre(a));
        await frames();
        expect(says()).toBeNull();
        await touch("touchStart", centre(a));
        await touch("touchEnd");
        await expect.poll(says).toBe("Step 2 of 4");
      },
    );

    it("leaves the tip as it was for a second finger joining the press", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      const b = toggle("Seeding", "Seeds");
      lines(a, b);
      await touch("touchStart", centre(a));
      await touch("touchStart", centre(a), centre(b));
      await touch("touchEnd");
      await frames();
      expect(says()).toBeNull();
    });

    it("shows no tip for a finger's press the keys moved the focus during, and leaves the tip to the focus", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      const b = toggle("Seeding", "Seeds");
      lines(a, b);
      await touch("touchStart", centre(a));
      b.focus({ focusVisible: false });
      a.focus({ focusVisible: false });
      await userEvent.tab();
      expect(document.activeElement).toBe(b);
      expect(says()).toBe("Seeding");
      await touch("touchEnd");
      await frames();
      // The tap focuses A without :focus-visible, so B's tip goes at its blur.
      expect(document.activeElement).toBe(a);
      expect(says()).toBeNull();
      await touch("touchStart", centre(a));
      await touch("touchEnd");
      await expect.poll(says).toBe("Step 2 of 4");
    });

    it("shows no tip for a finger's press a long press's contextmenu ended, and leaves the menu to the page", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      lines(a);
      const menus: boolean[] = [];
      a.addEventListener("contextmenu", (e) => {
        menus.push(e.defaultPrevented);
        e.preventDefault();
      });
      await touch("touchStart", centre(a));
      // CDP's touch makes no long press, so the engine's menu event is sent.
      a.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true }),
      );
      await touch("touchEnd");
      await frames();
      expect(menus).toEqual([false]);
      expect(says()).toBeNull();
      await touch("touchStart", centre(a));
      await touch("touchEnd");
      await expect.poll(says).toBe("Step 2 of 4");
    });

    it("leaves the tip as it was when a scroll takes a finger's press on its toggle", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      lines(a);
      a.parentElement?.style.setProperty("margin-block", "40vh 200vh");
      const heard = clicks(a);
      // Timed 16ms apart and held 0.4s before the lift, so Chromium reads a
      // slow drag and flings nothing past the lift.
      const scroll = async () => {
        const c = page(centre(a));
        const t = Date.now() / 1000;
        const send = (
          type: "touchStart" | "touchMove" | "touchEnd",
          touchPoints: { x: number; y: number }[],
          timestamp: number,
        ) => cdp().send("Input.dispatchTouchEvent", { type, touchPoints, timestamp });
        await send("touchStart", [c], t);
        for (const i of [1, 2, 3, 4, 5, 6]) {
          await send("touchMove", [{ x: c.x, y: c.y - i * 12 }], t + i * 0.016);
        }
        await send("touchEnd", [], t + 0.4);
        await frames();
      };
      await scroll();
      expect(says()).toBeNull();
      scrollTo(0, 0);
      await touch("touchStart", centre(a));
      await touch("touchEnd");
      await expect.poll(says).toBe("Step 2 of 4");
      await scroll();
      expect(says()).toBe("Step 2 of 4");
      expect(heard).toEqual([a]);
    });

    it("shows no tip for a finger's press Escape dismissed before it lifts", async () => {
      installTooltips({ signal: life.signal });
      const a = toggle("Step 2 of 4", "2/4");
      lines(a);
      await touch("touchStart", centre(a));
      await userEvent.keyboard("{Escape}");
      await touch("touchEnd");
      await frames();
      expect(says()).toBeNull();
    });

    it("judges a control at the lift, so a press whose control turns enabled shows no tip and reaches the control's click", async () => {
      installTooltips({ signal: life.signal });
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Refresh now";
      b.setAttribute("aria-disabled", "true");
      b.dataset["cpTip"] = "Refreshed 10 seconds ago";
      lines(b);
      const heard = clicks(b);
      await touch("touchStart", centre(b));
      b.removeAttribute("aria-disabled");
      await touch("touchEnd");
      await frames();
      expect(heard).toEqual([b]);
      expect(says()).toBeNull();
    });
  },
);
