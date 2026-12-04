import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { createHeaderStatus, type StatusModel, type StatusStart } from "./header-status.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    tap: (at: { x: number; y: number }) => Promise<void>;
  }
}

useSystemSheet();

let life = new AbortController();

beforeAll(() => {
  document.documentElement.classList.add("cp");
});
afterAll(() => {
  document.documentElement.classList.remove("cp");
});
beforeEach(() => {
  installAnnouncer({ signal: life.signal });
  installTooltips({ signal: life.signal, delay: 10 });
});
afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

/** A header's status button and its panel, opened, with `starts`. */
async function opened(starts: StatusStart[]) {
  const header = document.createElement("header");
  header.className = "cp-header";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-header-status";
  button.dataset["state"] = "ok";
  button.innerHTML = "<span>All good</span>";
  const panel = document.createElement("div");
  panel.className = "cp-popover cp-status-panel";
  panel.dataset["variant"] = "panel";
  panel.popover = "auto";
  header.append(button, panel);
  document.body.append(header);
  const status = createHeaderStatus({ button, panel });
  const moving = (step: number): StatusModel => ({
    conditions: [],
    work: [{ id: "Full check", title: "Full check", value: step, max: 8 }],
    starts,
  });
  status.update(moving(1));
  panel.showPopover({ source: button });
  // Its controls show no tip during the fade-in from opacity 0.
  await expect.poll(() => getComputedStyle(panel).opacity).toBe("1");
  const start = (id: string) =>
    panel.querySelector<HTMLButtonElement>(`[data-cp-start="${id}"]`) as HTMLButtonElement;
  return { panel, status, moving, start };
}

const centre = (el: HTMLElement) => {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};
const tip = () => document.getElementById("cp-tooltip") as HTMLElement | null;
const REASON = "Refreshed 10 seconds ago";

describe("the starts with a real touchscreen", () => {
  it("toggles an unavailable start's reason as its tip with a tap, and keeps it on it across an update", async () => {
    const ran = vi.fn(() => Promise.resolve());
    const { panel, status, moving, start } = await opened([
      { id: "r", label: "Refresh now", unavailable: REASON, run: ran },
    ]);
    const r = start("r");
    const own = r.getAttribute("aria-describedby");
    await server.commands.tap(centre(r));
    await expect.poll(() => tip()?.matches(":popover-open")).toBe(true);
    expect(tip()?.textContent).toBe(REASON);
    const at = r.style.getPropertyValue("anchor-name");
    expect(at).not.toBe("");
    status.update(moving(2));
    expect(start("r")).toBe(r);
    expect(r.style.getPropertyValue("anchor-name")).toBe(at);
    expect(r.getAttribute("aria-describedby")).toBe(own);
    expect(tip()?.matches(":popover-open")).toBe(true);
    await server.commands.tap(centre(r));
    await expect.poll(() => tip()?.matches(":popover-open")).toBe(false);
    expect(ran).not.toHaveBeenCalled();
    expect(panel.matches(":popover-open")).toBe(true);
  });

  it("leaves a tap on a start that can run to the start", async () => {
    const ran = vi.fn(() => Promise.resolve());
    const { start } = await opened([
      { id: "q", label: "Quick check", tip: "Reads the last 48 hours.", run: ran },
    ]);
    await server.commands.tap(centre(start("q")));
    await expect.poll(() => ran.mock.calls.length).toBe(1);
    expect(tip()?.matches(":popover-open") ?? false).toBe(false);
  });
});
