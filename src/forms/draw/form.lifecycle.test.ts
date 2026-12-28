import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { form } from "./form.js";

interface Held {
  readonly host: HTMLElement;
  done: () => void;
}

const press = (c: Held): void => {
  const name = c.host.querySelector("input");
  if (name !== null) {
    name.value += "x";
    name.dispatchEvent(new Event("input", { bubbles: true }));
  }
  c.host.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
};

lifecycle<Held>({
  module: "form",
  contract: "replace",
  setup: () => {
    const host = document.createElement("div");
    host.textContent = "Loading the profile";
    document.body.append(host);
    return { host, done: () => undefined };
  },
  enhance: (c, signal, hit) => {
    form(c.host, {
      name: "Profile",
      fields: [{ name: "name", label: "Name", kind: "text" }],
      submit: "Save",
      save: () => {
        hit();
        return new Promise((done) => {
          c.done = () => {
            done(undefined);
          };
        });
      },
      signal,
    }).show({ data: { name: "Akira" } });
  },
  act: async (c) => {
    press(c);
    await new Promise((settled) => setTimeout(settled, 5));
    c.done();
    await new Promise((settled) => setTimeout(settled, 20));
  },
  start: press,
});
