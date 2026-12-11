import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceDateRange } from "./date-range.js";

interface Range {
  readonly range: HTMLElement;
  readonly from: HTMLInputElement | null;
  readonly quick: readonly HTMLInputElement[];
  picked: HTMLInputElement | null;
  last: string;
}

function served(dates: number): Range {
  const range = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = "When";
  range.append(legend);
  const fields = Array.from({ length: dates }, (_, n) => {
    const input = document.createElement("input");
    input.type = "date";
    input.setAttribute("aria-label", n === 0 ? "From" : "To");
    range.append(input);
    return input;
  });
  const quick = ["7", "30"].map((days) => {
    const label = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "quick";
    radio.value = days;
    label.append(radio, ` ${days} days`);
    range.append(label);
    return radio;
  });
  document.body.append(range);
  return { range, from: fields[0] ?? null, quick, picked: null, last: "" };
}

lifecycle<Range>({
  module: "date-range",
  contract: "replace",
  setup: () => served(2),
  enhance: ({ range }, signal) => {
    enhanceDateRange(range, { today: () => new Date(2026, 10, 15), signal });
  },
  act: async (r) => {
    const next = r.quick.find((q) => !q.checked) ?? r.quick[0];
    r.picked = next ?? null;
    next?.click();
    await Promise.resolve();
  },
  // A quick range that filled the dates and is still the one chosen.
  effects: (r) => {
    const now = r.from?.value ?? "";
    const filled = now !== r.last && r.picked?.checked === true ? 1 : 0;
    r.last = now;
    return filled;
  },
  broken: () => served(1),
});
