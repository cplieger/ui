import { lifecycle } from "../../core/lifetime/test-helpers/table.js";

import { enhanceTextarea } from "./textarea.js";

interface Field {
  readonly area: HTMLTextAreaElement;
  readonly count: HTMLElement;
}

lifecycle<Field>({
  module: "textarea",
  contract: "replace",
  setup: () => {
    const form = document.createElement("form");
    const area = document.createElement("textarea");
    area.setAttribute("aria-label", "Note");
    // Served with the page's own hint, and a server's mark on the field.
    area.setAttribute("aria-describedby", "note-hint");
    area.setAttribute("aria-invalid", "true");
    const hint = document.createElement("p");
    hint.id = "note-hint";
    hint.textContent = "Markdown works.";
    const count = document.createElement("span");
    form.append(area, hint, count);
    document.body.append(form);
    return { area, count };
  },
  // Only a count after the call is the action's: the call counts as it starts.
  enhance: ({ area, count }, signal, hit) => {
    let started = false;
    enhanceTextarea(area, {
      max: 100,
      count,
      words: (n) => {
        if (started) {
          hit();
        }
        return String(n);
      },
      signal,
    });
    started = true;
  },
  act: async ({ area }) => {
    area.value += "a";
    area.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  },
  // A form's reset, after which the area is counted a task later.
  start: ({ area }) => {
    area.form?.reset();
  },
});
