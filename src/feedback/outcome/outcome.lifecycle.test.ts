import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceOutcome, type Outcome } from "./outcome.js";

interface Cell {
  readonly button: HTMLButtonElement;
  handle?: Outcome;
}

function served(roll = true): HTMLButtonElement {
  const cell = document.createElement("span");
  cell.className = "cp-outcome";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-button";
  button.dataset["size"] = "sm";
  const words = document.createElement("span");
  if (roll) {
    words.className = "cp-roll";
  }
  words.textContent = "Download";
  button.append(words);
  cell.append(button);
  document.body.append(cell);
  return button;
}

lifecycle<Cell>({
  module: "enhanceOutcome",
  contract: "replace",
  setup: () => ({ button: served() }),
  // The server answers a moment later, as a real action's does.
  enhance: (c, signal, hit) => {
    c.handle = enhanceOutcome(c.button, {
      run: () => {
        hit();
        return new Promise((resolve) => {
          setTimeout(() => {
            resolve({ words: "Downloaded" });
          }, 20);
        });
      },
      words: { busy: "Downloading…" },
      signal,
    });
  },
  // A press runs the action; the app's record then puts the row back.
  act: async (c) => {
    c.button.click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    c.handle?.rest();
  },
  start: ({ button }) => {
    button.click();
  },
  broken: () => ({ button: served(false) }),
});
