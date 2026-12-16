import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceCombobox } from "./combobox.js";

interface Field {
  readonly input: HTMLInputElement;
  readonly list: HTMLElement;
}

const key = (input: HTMLInputElement, k: string): void => {
  input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
};

lifecycle<Field>({
  module: "combobox",
  contract: "replace",
  setup: () => {
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Jump to an entry");
    const list = document.createElement("ul");
    list.className = "cp-popover cp-listbox";
    list.setAttribute("aria-label", "Entries");
    for (const word of ["Frieren", "Mushishi"]) {
      const li = document.createElement("li");
      li.className = "cp-list-row";
      li.setAttribute("role", "option");
      li.textContent = word;
      list.append(li);
    }
    document.body.append(input, list);
    return { input, list };
  },
  enhance: ({ input, list }, signal, hit) => {
    enhanceCombobox(input, list, { onAccept: hit, onSettle: hit, settle: 10, signal });
  },
  // Down opens the list on its first option, and Enter accepts it.
  act: async ({ input }) => {
    input.focus();
    key(input, "ArrowDown");
    key(input, "Enter");
    await Promise.resolve();
  },
  // An edit, whose settle runs 10 ms later.
  start: ({ input }) => {
    input.focus();
    input.value = "Fr";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  },
});
