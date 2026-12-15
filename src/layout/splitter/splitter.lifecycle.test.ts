import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceSplitter } from "./splitter.js";

interface Split {
  readonly handle: HTMLElement;
  size: number;
}

function served(controls: boolean): Split {
  const box = document.createElement("div");
  box.style.display = "flex";
  const primary = document.createElement("div");
  primary.id = "primary-pane";
  const handle = document.createElement("div");
  handle.className = "cp-splitter";
  handle.setAttribute("aria-label", "Resize the list");
  if (controls) {
    handle.setAttribute("aria-controls", "primary-pane");
  }
  box.append(primary, handle, document.createElement("div"));
  document.body.append(box);
  return { handle, size: 300 };
}

const key = (el: Element, type: "keydown" | "keyup"): void => {
  el.dispatchEvent(new KeyboardEvent(type, { key: "ArrowRight", bubbles: true }));
};

lifecycle<Split>({
  module: "splitter",
  contract: "replace",
  setup: () => served(true),
  enhance: (s, signal, hit) => {
    enhanceSplitter(s.handle, {
      orientation: "vertical",
      primary: "before",
      size: () => s.size,
      span: () => 100_000,
      limits: () => ({ min: 0, max: 100_000 }),
      onMove: (size) => {
        s.size = size;
      },
      onCommit: hit,
      onRevert: (size) => {
        s.size = size;
      },
      signal,
    });
  },
  act: async (s) => {
    key(s.handle, "keydown");
    key(s.handle, "keyup");
    await Promise.resolve();
  },
  start: (s) => {
    key(s.handle, "keydown");
  },
  broken: () => served(false),
});
