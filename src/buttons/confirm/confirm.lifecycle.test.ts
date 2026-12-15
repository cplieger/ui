import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceConfirm, type Confirm } from "./confirm.js";

interface Button {
  readonly button: HTMLButtonElement;
  handle?: Confirm;
  done?: () => void;
}

function served(roll = true): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-button";
  const words = document.createElement("span");
  if (roll) {
    words.className = "cp-roll";
  }
  // As served: the words in their line, as a roll leaves them.
  const line = document.createElement("span");
  line.textContent = "Save";
  words.append(line);
  button.append(words);
  document.body.append(button);
  return button;
}

const work = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

lifecycle<Button>({
  module: "enhanceConfirm",
  contract: "replace",
  setup: () => ({ button: served() }),
  // A run the cycle took through to its end is the call's effect. onRest
  // is not: it also runs as the signal ends a run.
  enhance: (b, signal, hit) => {
    b.done = hit;
    b.handle = enhanceConfirm(b.button, {
      busy: "Saving…",
      done: false,
      width: "fixed",
      busyDelay: 5,
      busyMin: 0,
      signal,
    });
  },
  // The app's press runs its save through the latest call's handle.
  act: async (b) => {
    const done = b.done;
    if ((await b.handle?.run(work)) === true) {
      done?.();
    }
  },
  start: (b) => {
    void b.handle?.run(work);
  },
  broken: () => ({ button: served(false) }),
});
