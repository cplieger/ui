import { lifecycle } from "../lifetime/test-helpers/table.js";

import { installRadioFocus } from "./radio-focus.js";

const ATTR = "data-cp-focus-ring";

interface Group {
  readonly from: HTMLInputElement;
  readonly to: HTMLInputElement;
}

lifecycle<Group>({
  module: "radio-focus",
  contract: "shared",
  setup: () => {
    const box = document.createElement("div");
    box.setAttribute("role", "radiogroup");
    box.setAttribute("aria-label", "Theme");
    const [from, to] = ["light", "dark"].map((value) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "theme";
      input.value = value;
      label.append(input, value);
      box.append(label);
      return input;
    }) as [HTMLInputElement, HTMLInputElement];
    from.checked = true;
    document.body.append(box);
    return { from, to };
  },
  enhance: (_, signal) => {
    installRadioFocus({ signal });
  },
  // WebKit's arrow: the next radio takes focus without :focus-visible.
  act: async ({ from, to }) => {
    from.focus();
    from.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }),
    );
    to.focus({ focusVisible: false });
    await Promise.resolve();
  },
  effects: ({ from, to }) => {
    const ringed = to.hasAttribute(ATTR) ? 1 : 0;
    from.focus();
    return ringed;
  },
});
