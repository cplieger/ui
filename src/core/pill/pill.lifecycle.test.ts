import { lifecycle } from "../lifetime/test-helpers/table.js";

import { enhancePill } from "./pill.js";

interface Group {
  readonly group: HTMLElement;
  readonly radios: readonly HTMLInputElement[];
  last: string;
}

const at = (g: Group): string =>
  g.group.querySelector<HTMLElement>(".cp-pill")?.style.getPropertyValue("--cp-pill-x") ?? "";

lifecycle<Group>({
  module: "pill",
  contract: "replace",
  setup: () => {
    const group = document.createElement("div");
    group.className = "cp-segmented";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", "Range");
    // Served with its pill, as a page that draws the choice before script.
    const pill = document.createElement("span");
    pill.className = "cp-pill";
    pill.setAttribute("aria-hidden", "true");
    group.append(pill);
    const radios = ["Day", "Week"].map((name, n) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "range";
      input.checked = n === 0;
      label.append(input, ` ${name} `);
      group.append(label);
      return input;
    });
    document.body.append(group);
    return { group, radios, last: "" };
  },
  enhance: ({ group }, signal) => {
    enhancePill(group, { signal });
  },
  act: async (g) => {
    g.radios.find((r) => !r.checked)?.click();
    await Promise.resolve();
  },
  // A form's reset, after which the pill moves a task later.
  start: ({ group }) => {
    group.dispatchEvent(new Event("reset", { bubbles: true }));
  },
  // A move of the placed pill. Its abort hands a served pill back unplaced,
  // which is no move.
  effects: (g) => {
    const now = at(g);
    if (now === "") {
      return 0;
    }
    const changed = now === g.last ? 0 : 1;
    g.last = now;
    return changed;
  },
});
