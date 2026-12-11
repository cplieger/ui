import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { shownOnce } from "./secret.js";

const KEY = "cpk_7f3a9c";

interface Shown {
  readonly dialog: HTMLDialogElement;
  readonly code: HTMLElement;
}

lifecycle<Shown>({
  module: "shown-once",
  contract: "replace",
  setup: () => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "New key");
    const code = document.createElement("code");
    code.className = "cp-code";
    code.textContent = KEY;
    dialog.append(code);
    document.body.append(dialog);
    return { dialog, code };
  },
  enhance: ({ dialog, code }, signal) => {
    shownOnce(code, { dialog, signal });
  },
  // The key shows, and the dialog closes.
  act: async ({ dialog, code }) => {
    code.textContent = KEY;
    dialog.show();
    const closed = new Promise((resolve) => {
      dialog.addEventListener("close", resolve, { once: true });
    });
    dialog.close();
    await closed;
  },
  // A close that cleared the key. The key shows again for the next read.
  effects: ({ code }) => {
    const cleared = code.textContent === "" ? 1 : 0;
    code.textContent = KEY;
    return cleared;
  },
});
