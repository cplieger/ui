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
  /** Says for a while, where the button was, that all is saved. */
  readonly done: (ms?: number) => void;
}
/** How long it says so. */
export const A_WHILE = 5000;

export function savingForm(
  said: Speech,
  signal: AbortSignal,
  kids: readonly Child[],
  save: (form: HTMLFormElement, summary: HTMLElement) => Promise<void>,
  mayPress: boolean,
  /** On the button of a step: it stands there also while nothing changed,
   *  since to save what the app came with is a decision too. */
  step?: string,
  /** Told when nothing is changed any more. */
  clean?: () => void,
): Saving {
  const { say } = said;
  const summary = h(
    "div",
    { class: "cp-notice", "data-tone": "danger", hidden: "", id: uid("errors") },
    glyph("circle-x"),
    h("div", { "data-part": "body" }),
  );
  const count = h("span", { "data-part": "count" });
  const go = button(step ?? say("form.save"), { primary: true, type: "submit" });
  const discard = button(say("form.discard"), { type: "reset" });
  discard.hidden = true;
  const bar = h(
    "div",
    { class: "cp-savebar", role: "group", "aria-label": step ?? say("form.unsaved_label") },
    count,
    discard,
    go,
  );
  bar.hidden = step === undefined;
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
  let told: ReturnType<typeof setTimeout> | undefined;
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
      const none = changes.length === 0;
      clearTimeout(told);
      go.hidden = false;
      bar.hidden = none && step === undefined;
      discard.hidden = none;
      count.textContent = none ? "" : say("form.unsaved", { count: changes.length });
      if (none) {
        clean?.();
      }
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
  signal.addEventListener("abort", () => {
    clearTimeout(told);
  });
  const done = (ms = A_WHILE): void => {
    if (guard.count > 0 || step !== undefined) {
      return;
    }
    count.replaceChildren(
      h("span", { class: "cp-cluster" }, glyph("circle-check"), say("form.saved")),
    );
    discard.hidden = true;
    go.hidden = true;
    bar.hidden = false;
    clearTimeout(told);
    told = setTimeout(() => {
      bar.hidden = true;
      go.hidden = false;
      count.textContent = "";
    }, ms);
  };
  return { form, summary, guard, done };
}
