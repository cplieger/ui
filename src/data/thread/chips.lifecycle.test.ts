import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhancePollChips } from "./thread.js";

interface Chips {
  readonly group: HTMLElement;
}

lifecycle<Chips>({
  module: "thread",
  contract: "replace",
  setup: () => {
    const group = document.createElement("div");
    group.className = "cp-cluster";
    document.body.append(group);
    return { group };
  },
  enhance: ({ group }, signal, hit) => {
    enhancePollChips(
      group,
      {
        state: "open",
        options: [
          { option: "newest", count: 3 },
          { option: "oldest", count: 1 },
        ],
      },
      { current: null, choose: hit, signal },
    );
  },
  // Presses a chip that is not pressed, which chooses it.
  act: async ({ group }) => {
    group.querySelector<HTMLButtonElement>('button[aria-pressed="false"]')?.click();
    await Promise.resolve();
  },
});
