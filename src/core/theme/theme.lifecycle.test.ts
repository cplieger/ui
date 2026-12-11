import { lifecycle } from "../lifetime/test-helpers/table.js";

import { createTheme } from "./theme.js";

const KEY = "cp-theme";

lifecycle<null>({
  module: "theme",
  contract: "replace",
  setup: () => {
    localStorage.setItem(KEY, "light");
    document.documentElement.removeAttribute("data-theme");
    return null;
  },
  // Only a change after the call is the action's: the call applies the
  // stored theme as it starts.
  enhance: (_, signal, hit) => {
    let started = false;
    createTheme({
      onChange: () => {
        if (started) {
          hit();
        }
      },
      signal,
    });
    started = true;
  },
  // Another tab of the origin picks the other theme.
  act: async () => {
    localStorage.setItem(KEY, localStorage.getItem(KEY) === "dark" ? "light" : "dark");
    dispatchEvent(new StorageEvent("storage", { key: KEY, storageArea: localStorage }));
    await Promise.resolve();
  },
});
