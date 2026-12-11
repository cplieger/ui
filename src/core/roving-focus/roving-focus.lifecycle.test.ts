import { lifecycle } from "../lifetime/test-helpers/table.js";

import { enhanceRovingFocus } from "./roving-focus.js";

interface Toolbar {
  readonly items: readonly HTMLButtonElement[];
  moved: number;
}

lifecycle<Toolbar>({
  module: "roving-focus",
  contract: "replace",
  setup: () => {
    const bar = document.createElement("div");
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Format");
    // Served as one Tab stop already, as a page that draws it before script.
    const items = ["Bold", "Italic", "Code"].map((name, n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.tabIndex = n === 0 ? 0 : -1;
      bar.append(b);
      return b;
    });
    document.body.append(bar);
    return { items, moved: 0 };
  },
  enhance: (t, signal) => {
    enhanceRovingFocus(t.items[0]?.parentElement as HTMLElement, { signal });
  },
  act: async (t) => {
    const from = t.items.find((i) => i === document.activeElement) ?? t.items[0];
    from?.focus();
    const key = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    from?.dispatchEvent(key);
    if (document.activeElement !== from) {
      t.moved += 1;
    }
    await Promise.resolve();
  },
  effects: (t) => {
    const moved = t.moved;
    t.moved = 0;
    return moved;
  },
});
