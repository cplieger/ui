import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceReveal } from "./secret.js";

interface Field {
  readonly button: HTMLButtonElement;
  readonly input: HTMLInputElement;
  last: string;
}

lifecycle<Field>({
  module: "reveal",
  contract: "replace",
  setup: () => {
    const wrap = document.createElement("div");
    wrap.className = "cp-input-wrap";
    const input = document.createElement("input");
    input.type = "password";
    input.setAttribute("aria-label", "Password");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cp-button";
    button.setAttribute("aria-label", "Show password");
    button.setAttribute("aria-pressed", "false");
    wrap.append(input, button);
    document.body.append(wrap);
    return { button, input, last: input.type };
  },
  enhance: (f, signal) => {
    enhanceReveal(f.button, f.input, { signal });
  },
  act: async (f) => {
    f.button.click();
    await Promise.resolve();
  },
  effects: (f) => {
    const changed = f.input.type === f.last ? 0 : 1;
    f.last = f.input.type;
    return changed;
  },
});
