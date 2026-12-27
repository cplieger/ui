import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { list } from "./list.js";

interface Held {
  readonly host: HTMLElement;
  done: () => void;
}

const press = (c: Held): void => {
  c.host.querySelector<HTMLButtonElement>("button")?.click();
};

lifecycle<Held>({
  module: "list",
  contract: "replace",
  setup: () => {
    const host = document.createElement("div");
    host.textContent = "Loading the films";
    document.body.append(host);
    return { host, done: () => undefined };
  },
  enhance: (c, signal, hit) => {
    list<string>(c.host, {
      name: "Films",
      key: (film) => film,
      row: { title: (film) => film },
      empty: "None.",
      acts: () => [
        {
          name: "grab",
          label: "Grab",
          run: () => {
            hit();
            return new Promise<void>((done) => {
              c.done = done;
            });
          },
        },
      ],
      signal,
    }).show({ items: ["Frieren"] });
  },
  act: async (c) => {
    press(c);
    c.done();
    await new Promise((settled) => setTimeout(settled, 20));
  },
  start: press,
});
