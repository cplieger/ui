import { afterEach, describe, expect, it } from "vitest";
import { cdp, server } from "vitest/browser";

import { enhanceContextMenu } from "./menu.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    tap: (at: { x: number; y: number }) => Promise<void>;
  }
}

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const p of document.querySelectorAll<HTMLElement>(":popover-open")) {
    p.hidePopover();
  }
  document.body.replaceChildren();
});

/** A "release" zone of one line of text, its manual menu, and the clicks
 *  the line heard. */
function released(hold: number) {
  const panel = document.createElement("div");
  panel.popover = "manual";
  panel.setAttribute("role", "menu");
  const item = document.createElement("button");
  item.setAttribute("role", "menuitem");
  item.textContent = "Copy";
  panel.append(item);
  const line = document.createElement("p");
  line.textContent = "Frieren";
  Object.assign(line.style, { margin: "0", padding: "20px", inlineSize: "200px" });
  document.body.append(line, panel);
  const clicks: number[] = [];
  line.addEventListener("click", (e) => clicks.push(e.detail));
  enhanceContextMenu(line, panel, { touch: "release", hold, signal: life.signal });
  const box = line.getBoundingClientRect();
  return { panel, at: { x: box.left + 10, y: box.top + 10 }, clicks };
}

const open = (p: HTMLElement) => p.matches(":popover-open");
/** Two animation frames, past the frame after a lift. */
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

it(`opens no menu for a finger's tap under "release", and leaves its click alone`, async () => {
  const { panel, at, clicks } = released(500);
  await server.commands.tap(at);
  await frames();
  expect(open(panel)).toBe(false);
  expect(clicks).toHaveLength(1);
});

// Only Chromium's driver holds a finger down, through CDP; it takes page
// coordinates, and the test page is a frame inside the runner. CDP's touch
// makes no long press, so no contextmenu comes with it.
describe.runIf(server.browser === "chromium")(`a held finger under "release" in Chromium`, () => {
  const page = (p: { x: number; y: number }) => {
    const f = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return { x: f.left + p.x, y: f.top + p.y };
  };
  const touch = (type: "touchStart" | "touchEnd", at?: { x: number; y: number }) =>
    cdp().send("Input.dispatchTouchEvent", {
      type,
      touchPoints: at === undefined ? [] : [{ ...page(at), id: 0 }],
    });

  it("opens the menu at the lift of a finger held past the hold, not while it is down", async () => {
    const { panel, at } = released(50);
    await touch("touchStart", at);
    await new Promise((r) => setTimeout(r, 120));
    expect(open(panel)).toBe(false);
    await touch("touchEnd");
    await expect.poll(() => open(panel)).toBe(true);
    const box = panel.getBoundingClientRect();
    expect([Math.round(box.left), Math.round(box.top)]).toEqual([
      Math.round(at.x),
      Math.round(at.y),
    ]);
  });
});
