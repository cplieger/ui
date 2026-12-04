import { afterEach, describe, expect, it } from "vitest";
import { cdp, server } from "vitest/browser";

import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { installPointerTier } from "./follow.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns them. */
    move: (at: { x: number; y: number }) => Promise<void>;
    tap: (at: { x: number; y: number }) => Promise<void>;
  }
}

const root = document.documentElement;
let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  root.removeAttribute("data-pointer");
  document.head.querySelector("style[data-test]")?.remove();
  document.body.replaceChildren();
});

function centre(el: Element): { x: number; y: number } {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}

/** A real mouse's move off every control, so the tier is fine. */
async function mouseUse(): Promise<void> {
  await server.commands.move({ x: 2, y: 2 });
  expect(root.dataset["pointer"]).toBe("fine");
}

/** Each element on its own line, which the coarse tier moves 300px along it,
 *  as a coarse layout's larger controls move what follows them. */
function moved<T extends HTMLElement>(html: string): T {
  const style = document.createElement("style");
  style.dataset["test"] = "";
  style.textContent = `.moves { display: inline-block; padding: 8px; }
    [data-pointer="coarse"] .moves { margin-inline-start: 300px; }`;
  document.head.append(style);
  const line = document.createElement("div");
  line.innerHTML = html;
  document.body.append(line);
  return line.firstElementChild as T;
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

describe("installPointerTier with a real touchscreen", () => {
  it.each([
    ["a link", '<a class="moves" href="#frieren">Frieren</a>'],
    ["a button", '<button class="moves" type="button">Pin</button>'],
  ])("lets the first tap after mouse use activate %s the coarse tier moves", async (_, html) => {
    installPointerTier({ signal: life.signal });
    const el = moved(html);
    const heard = clicks(el);
    await mouseUse();
    await server.commands.tap(centre(el));
    await expect.poll(() => heard).toEqual([el]);
    await expect.poll(() => root.dataset["pointer"]).toBe("coarse");
  });

  it("lets the first tap after mouse use toggle a tip the coarse tier moves", async () => {
    installPointerTier({ signal: life.signal });
    installTooltips({ signal: life.signal });
    const el = moved(
      '<span class="moves" tabindex="0" data-cp-tip="Step 2 of 4" data-cp-tip-toggle>2/4</span>',
    );
    await mouseUse();
    await server.commands.tap(centre(el));
    const tip = document.querySelector(".cp-tooltip") as HTMLElement;
    await expect.poll(() => tip.matches(":popover-open")).toBe(true);
    expect(tip.textContent).toBe("Step 2 of 4");
  });

  it("switches to coarse once the tap ends, not while the finger is down", async () => {
    installPointerTier({ signal: life.signal });
    const el = moved('<button class="moves" type="button">Pin</button>');
    const during: (string | undefined)[] = [];
    for (const type of ["pointerdown", "pointerup"]) {
      el.addEventListener(type, () => during.push(root.dataset["pointer"]));
    }
    await mouseUse();
    await server.commands.tap(centre(el));
    await expect.poll(() => root.dataset["pointer"]).toBe("coarse");
    expect(during).toEqual(["fine", "fine"]);
  });

  // No driver sends a touch's scroll or long press in Firefox or WebKit, so
  // the pointercancel either ends the touch with is the engine's own event.
  it("switches to coarse at the pointercancel that ends a touch, and not for a touch that never ends", async () => {
    installPointerTier({ signal: life.signal });
    await mouseUse();
    const touch = (type: string, pointerId: number) => {
      document.body.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerType: "touch", pointerId, isPrimary: true }),
      );
    };
    touch("pointerdown", 7);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(root.dataset["pointer"]).toBe("fine");
    touch("pointercancel", 7);
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it.runIf(server.browser === "chromium")(
    "switches to coarse as a real finger's scroll takes its press, which activates nothing",
    async () => {
      installPointerTier({ signal: life.signal });
      const el = moved('<button class="moves" type="button">Pin</button>');
      el.style.marginBlock = "40vh 200vh";
      const heard = clicks(el);
      const cancelled: (string | undefined)[] = [];
      addEventListener("pointercancel", () => cancelled.push(root.dataset["pointer"]), {
        signal: life.signal,
      });
      await mouseUse();
      // CDP takes page coordinates; the test page is a frame inside the runner.
      const f = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
      const c = centre(el);
      const at = { x: f.left + c.x, y: f.top + c.y };
      await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
      for (const i of [1, 2, 3, 4, 5, 6]) {
        await cdp().send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: at.x, y: at.y - i * 12 }],
        });
      }
      await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => cancelled).toEqual(["coarse"]);
      expect(heard).toEqual([]);
    },
  );
});
