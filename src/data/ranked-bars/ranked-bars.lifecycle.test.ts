import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceRankedBars } from "./ranked-bars.js";

interface Table {
  readonly table: HTMLTableElement;
  readonly counts: readonly HTMLDataElement[];
  last: string;
}

const fills = (t: Table): string =>
  [...t.table.querySelectorAll('[data-bar] > [data-part="bar"]')]
    .map((bar) => (bar.firstElementChild as HTMLElement | null)?.style.inlineSize ?? "")
    .join(" ");

lifecycle<Table>({
  module: "ranked-bars",
  contract: "replace",
  setup: () => {
    const table = document.createElement("table");
    table.className = "cp-table";
    const body = table.createTBody();
    const counts = [148, 61].map((n) => {
      const cell = body.insertRow().insertCell();
      cell.dataset["bar"] = "posts";
      const count = document.createElement("data");
      count.value = String(n);
      count.textContent = String(n);
      cell.append(count);
      return count;
    });
    document.body.append(table);
    return { table, counts, last: "" };
  },
  enhance: ({ table }, signal) => {
    enhanceRankedBars(table, { signal });
  },
  // The second count passes the first or falls back, as a live re-read brings.
  act: async ({ counts }) => {
    const [, b] = counts as [HTMLDataElement, HTMLDataElement];
    b.value = b.value === "296" ? "61" : "296";
    await Promise.resolve();
  },
  // A change of the drawn bars. Its abort takes them away, which is none.
  effects: (t) => {
    const now = fills(t);
    if (now === "") {
      return 0;
    }
    const changed = now === t.last ? 0 : 1;
    t.last = now;
    return changed;
  },
});
