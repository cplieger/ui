import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceTokens } from "./tokens.js";

interface Field {
  readonly box: HTMLElement;
  readonly input: HTMLInputElement;
  typed: number;
}

function served(): HTMLElement {
  const box = document.createElement("div");
  box.className = "cp-tokens";
  // A chip the server drew, with its remove button.
  const chip = document.createElement("span");
  chip.className = "cp-token";
  chip.dataset["value"] = "Frieren";
  const words = document.createElement("span");
  words.textContent = "Frieren";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.setAttribute("aria-label", "Remove Frieren");
  chip.append(words, remove);
  box.append(chip);
  document.body.append(box);
  return box;
}

lifecycle<Field>({
  module: "enhanceTokens",
  contract: "replace",
  setup: () => {
    const box = served();
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Titles");
    input.placeholder = "Add a title";
    box.append(input);
    return { box, input, typed: 0 };
  },
  // A limit, so the call makes its note too.
  enhance: ({ box }, signal, hit) => {
    enhanceTokens(box, { max: 50, name: "title", onChange: hit, signal });
  },
  // Enter adds the typed title as a chip.
  act: async (f) => {
    f.typed += 1;
    f.input.value = `Title ${String(f.typed)}`;
    f.input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
  },
  broken: () => ({ box: served(), input: document.createElement("input"), typed: 0 }),
});
