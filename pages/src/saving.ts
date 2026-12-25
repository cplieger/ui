/**
 * saving.ts: a form that is saved as a whole: a bar while something is not
 * saved, a list of what is wrong, and a question before changes are lost.
 * @module
 */

import { guardChanges } from "../../src/forms/form/form.js";
import { button, glyph, h, uid, type Child } from "./draw.js";
import type { Speech } from "./speech.js";

export interface Saving {
  readonly form: HTMLFormElement;
  /** Where the faults of a save are listed. */
  readonly summary: HTMLElement;
  readonly guard: ReturnType<typeof guardChanges>;
}

export function savingForm(
  said: Speech,
  signal: AbortSignal,
  kids: readonly Child[],
  save: (form: HTMLFormElement, summary: HTMLElement) => Promise<void>,
  mayPress: boolean,
  words = said.say("form.save"),
): Saving {
  const { say } = said;
  const summary = h(
    "div",
    { class: "cp-notice", "data-tone": "danger", hidden: "", id: uid("errors") },
    glyph("circle-x"),
    h("div", { "data-part": "body" }),
  );
  const count = h("span", { "data-part": "count" });
  const go = button(words, { primary: true, type: "submit" });
  const bar = h(
    "div",
    { class: "cp-savebar", role: "group", "aria-label": say("form.unsaved_label"), hidden: "" },
    count,
    button(say("form.discard"), { type: "reset" }),
    go,
  );
  const form = h(
    "form",
    { class: "cp-stack", method: "dialog", novalidate: "" },
    summary,
    ...kids,
    bar,
  );
  if (!mayPress) {
    for (const c of form.querySelectorAll<HTMLInputElement>("input, select, textarea")) {
      c.disabled = true;
    }
  }
  const guard = guardChanges(form, {
    signal,
    within: () => true, // the runner asks before it leaves
    words: {
      question: say("form.leave"),
      detail: say("form.leave_more"),
      discard: say("form.leave_yes"),
      keep: say("form.leave_no"),
      elsewhere: (v) =>
        say("form.elsewhere_value", { value: v === null || v === "" ? say("form.nothing") : v }),
    },
    onChange: (changes) => {
      bar.hidden = changes.length === 0;
      count.textContent = say("form.unsaved", { count: changes.length });
    },
  });
  let sending = false;
  form.addEventListener("reset", (e) => {
    if (sending) {
      e.preventDefault(); // what is under way cannot be taken back
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (sending) {
      return;
    }
    sending = true;
    go.setAttribute("aria-disabled", "true");
    void save(form, summary).finally(() => {
      sending = false;
      go.removeAttribute("aria-disabled");
    });
  });
  return { form, summary, guard };
}
