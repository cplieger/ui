import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { rootView } from "./thread.js";

interface View {
  readonly el: HTMLElement;
}

function item(): HTMLLIElement {
  const row = document.createElement("div");
  row.className = "cp-list-row";
  const li = document.createElement("li");
  li.append(row);
  return li;
}

const older = (el: Element) =>
  el.querySelector<HTMLButtonElement>(":scope > ol > li.cp-list-foot > button");

lifecycle<View>({
  module: "thread",
  contract: "replace",
  setup: () => {
    const el = document.createElement("section");
    document.body.append(el);
    return { el };
  },
  // Each page leaves another, so Show older stays to press again.
  enhance: ({ el }, signal, hit) => {
    rootView(el, {
      name: "Feed scroll",
      root: item(),
      composer: document.createElement("form"),
      comments: [item()],
      older: () => {
        hit();
        return Promise.resolve({ items: [item()], more: true });
      },
      signal,
    });
  },
  act: async ({ el }) => {
    older(el)?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  },
  start: ({ el }) => {
    older(el)?.click();
  },
});
