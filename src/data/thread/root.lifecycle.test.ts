import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceRootRow } from "./thread.js";

interface Root {
  readonly row: HTMLElement;
}

const follow = (row: Element) =>
  row.querySelector<HTMLButtonElement>('[data-part="end"] button[data-part="follow"]');

lifecycle<Root>({
  module: "thread",
  contract: "replace",
  setup: () => {
    const row = document.createElement("div");
    row.className = "cp-list-row";
    const end = document.createElement("span");
    end.dataset["part"] = "end";
    const time = document.createElement("time");
    time.dateTime = "2026-12-12T14:10:00Z";
    end.append(time);
    row.append(end);
    document.body.append(row);
    return { row };
  },
  // Each follow's re-read still says not followed, so Follow stays to press again.
  enhance: ({ row }, signal, hit) => {
    enhanceRootRow(
      row,
      { name: "Feed scroll", comments: 3, href: "#post-2231", following: false },
      {
        follow: () => {
          hit();
          return Promise.resolve(false);
        },
        signal,
      },
    );
  },
  act: async ({ row }) => {
    follow(row)?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
  },
  start: ({ row }) => {
    follow(row)?.click();
  },
  broken: () => {
    const row = document.createElement("div");
    row.className = "cp-list-row";
    document.body.append(row);
    return { row };
  },
});
