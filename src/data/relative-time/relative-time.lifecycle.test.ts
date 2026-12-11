import { vi } from "vitest";

import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceRelativeTime } from "./relative-time.js";

const MIN = 60_000;

interface Time {
  readonly time: HTMLTimeElement;
  /** Moves the clock, as a hidden page's late timers would. */
  readonly later: () => void;
  last: string;
}

function served(datetime: string): Time {
  const time = document.createElement("time");
  time.dateTime = datetime;
  time.textContent = "12:00";
  document.body.append(time);
  const start = Date.now();
  let ahead = 0;
  vi.spyOn(Date, "now").mockImplementation(() => start + ahead);
  return {
    time,
    later: () => {
      ahead += 20 * MIN;
    },
    last: "12:00",
  };
}

lifecycle<Time>({
  module: "relative-time",
  contract: "replace",
  setup: () => served(new Date(Date.now() - 4 * MIN).toISOString()),
  enhance: ({ time }, signal) => {
    enhanceRelativeTime(time, { locale: "en", signal });
  },
  act: async (t) => {
    t.later();
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
  },
  effects: (t) => {
    const words = t.time.firstChild?.textContent ?? "";
    const changed = words === t.last ? 0 : 1;
    t.last = words;
    return changed;
  },
  broken: () => served("soon"),
});
