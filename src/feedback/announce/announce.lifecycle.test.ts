import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { announce, installAnnouncer } from "./announce.js";

const polite = (): Element | null =>
  document.body.querySelector(':scope > [data-cp-live-regions] > [aria-live="polite"]');

lifecycle<null>({
  module: "announce",
  contract: "shared",
  setup: () => null,
  enhance: (_, signal) => {
    installAnnouncer({ signal });
  },
  act: async () => {
    announce("3 entries removed");
    await new Promise((resolve) => setTimeout(resolve, 150));
  },
  // The message waits out its 100ms pause.
  start: () => {
    announce("3 entries removed");
  },
  effects: () => {
    const region = polite();
    const said = region?.textContent === "" || region === null ? 0 : 1;
    if (region !== null) {
      region.textContent = "";
    }
    return said;
  },
});
