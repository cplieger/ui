import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { installTooltips } from "./tooltip.js";

interface Page {
  readonly button: HTMLButtonElement;
  shown: number;
}

const open = (): boolean => document.querySelector(".cp-tooltip:popover-open") !== null;

lifecycle<Page>({
  module: "tooltip",
  contract: "shared",
  setup: () => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Sync";
    button.dataset["cpTip"] = "Last synced at 09:02";
    button.setAttribute("data-cp-tip-toggle", "");
    // Served with the page's own description.
    button.setAttribute("aria-describedby", "sync-hint");
    const hint = document.createElement("p");
    hint.id = "sync-hint";
    hint.textContent = "Syncs every hour.";
    document.body.append(button, hint);
    return { button, shown: 0 };
  },
  enhance: (_, signal) => {
    installTooltips({ delay: 10, signal });
  },
  // Enter's click on the toggle shows its tip, and Escape hides it.
  act: async (p) => {
    p.button.click();
    if (open()) {
      p.shown += 1;
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
  },
  // A mouse comes to rest on the control, whose tip shows 10 ms later.
  start: ({ button }) => {
    button.dispatchEvent(
      new PointerEvent("pointerover", { pointerType: "mouse", bubbles: true, composed: true }),
    );
  },
  effects: (p) => {
    const n = p.shown;
    p.shown = 0;
    return n + (open() ? 1 : 0);
  },
});
