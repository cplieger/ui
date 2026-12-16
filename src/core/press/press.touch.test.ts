import { afterEach, expect, it } from "vitest";
import { server } from "vitest/browser";

import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import { installPress } from "./press.js";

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
  document.body.replaceChildren();
});

it("shows an unavailable control's reason at a real tap, which reaches none of the app's handlers", async () => {
  installPress({ signal: life.signal });
  installTooltips({ signal: life.signal });
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = "Hand on";
  b.setAttribute("aria-disabled", "true");
  b.dataset["cpTip"] = "Only the task's owner hands it on";
  document.body.append(b);
  const heard: string[] = [];
  b.addEventListener("click", () => heard.push("control"));
  document.addEventListener("click", () => heard.push("document"), { signal: life.signal });
  const r = b.getBoundingClientRect();
  await server.commands.tap({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const tip = document.querySelector(".cp-tooltip") as HTMLElement;
  await expect
    .poll(() => tip.matches(":popover-open") && tip.textContent)
    .toBe("Only the task's owner hands it on");
  expect(heard).toEqual([]);
});
