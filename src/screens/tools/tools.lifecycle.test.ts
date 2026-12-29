import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { mountTools, tools } from "./tools.js";
import type { Tools } from "./tools.js";
import { bench } from "./test-helpers/server.js";

interface Held {
  readonly host: HTMLElement;
  readonly tools: Tools;
}

const press = (c: Held): void => {
  c.host.querySelector<HTMLButtonElement>(".cp-toolbar button:last-child")?.click();
};

lifecycle<Held>({
  module: "tools",
  contract: "replace",
  setup: () => {
    const host = document.createElement("div");
    host.textContent = "Loading the tools";
    document.body.append(host);
    return { host, tools: tools(bench().options) };
  },
  enhance: (c, signal, hit) => {
    mountTools(c.host, { tools: c.tools, signal, openList: hit });
  },
  act: async (c) => {
    press(c);
    await new Promise((settled) => setTimeout(settled, 20));
  },
});
