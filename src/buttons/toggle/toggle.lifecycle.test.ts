import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceToggle } from "./toggle.js";

lifecycle<HTMLButtonElement>({
  module: "toggle",
  contract: "replace",
  setup: () => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cp-button cp-toggle";
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", "Pin");
    const off = document.createElement("span");
    off.className = "cp-icon";
    const on = document.createElement("span");
    on.className = "cp-icon";
    on.dataset["part"] = "on";
    b.append(off, on);
    document.body.append(b);
    return b;
  },
  enhance: (b, signal, hit) => {
    enhanceToggle(b, { onChange: hit, signal });
  },
  act: async (b) => {
    b.click();
    await Promise.resolve();
  },
});
