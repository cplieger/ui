import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceHeldList, type HeldList } from "./held-list.js";

interface List {
  readonly list: HTMLUListElement;
  handle?: HeldList;
  offered: number;
}

function row(text: string): HTMLLIElement {
  const li = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  li.append(button);
  return li;
}

const offer = (): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>(".cp-list-pending > button");

lifecycle<List>({
  module: "held-list",
  contract: "replace",
  setup: () => {
    const list = document.createElement("ul");
    list.className = "cp-list";
    // Served with a style of its own, which the module's anchoring keeps.
    list.style.overflowAnchor = "auto";
    list.append(row("Frieren"), row("Mushishi"));
    document.body.append(list);
    return { list, offered: 0 };
  },
  enhance: (l, signal) => {
    l.handle = enhanceHeldList(l.list, { settle: 10, signal });
  },
  // A row arrives while the reader is in the list: it waits behind the
  // offer, and Show puts it in.
  act: async (l) => {
    l.list.querySelector("button")?.focus();
    l.handle?.change(() => {
      l.list.prepend(row("Dungeon Meshi"));
      return undefined;
    });
    const show = offer();
    if (show !== null) {
      l.offered += 1;
      show.click();
    }
    await Promise.resolve();
  },
  // An offer whose count is said 10 ms later.
  start: (l) => {
    l.list.querySelector("button")?.focus();
    l.handle?.change(() => {
      l.list.prepend(row("Dungeon Meshi"));
      return undefined;
    });
  },
  effects: (l) => {
    const n = l.offered;
    l.offered = 0;
    return n;
  },
});
