/**
 * question.ts — the question before an act that a person fills in, and what an
 * act shows once.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { enhanceCopy } from "@cplieger/ui/copy";
import { closeDialog, holdDialog } from "@cplieger/ui/dialog";
import { form, type Field, type FieldRefusal, type FormShown } from "@cplieger/ui/form";

export interface Question {
  readonly title: string;
  readonly text?: string;
  /** The words of the button that says yes. */
  readonly press: string;
  readonly danger: boolean;
  readonly facts: readonly { readonly label: string; readonly value: string }[];
}

/** One that is answered by filling it in. */
export interface Asking extends Question {
  readonly fields: readonly Field[];
  /** What stands in them at the start. */
  readonly start: FormShown["data"];
  /** Sends what was filled in. It gives why that was refused, and nothing once
   *  the question is over. */
  readonly send: (filled: FormShown["data"]) => Promise<readonly FieldRefusal[] | undefined>;
}

/** What is shown once, such as a new key. */
export interface Once {
  readonly title: string;
  readonly facts: readonly {
    readonly label: string;
    readonly value: string;
    readonly secret: boolean;
  }[];
}

const WORDS = {
  cancel: "Cancel",
  done: "Done",
  once: "This is shown only now. Copy it before you close this.",
  copy: "Copy",
};

/** A dialog that `fill` puts something into, with one plain button. Ends once
 *  it is closed. */
function opened(
  title: string,
  close: string,
  fill: (stack: HTMLElement, dialog: HTMLDialogElement, life: AbortSignal) => void,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  const life = new AbortController();
  const button = el("button", { className: "cp-button", type: "button" }, close);
  const stack = el("div", { className: "cp-stack" });
  const dialog = el(
    "dialog",
    { className: "cp-dialog", "aria-label": title },
    el(
      "div",
      { "data-part": "frame" },
      el("header", {}, el("h2", {}, title)),
      el("div", { className: "cp-dialog-body" }, stack),
      el("footer", {}, button),
    ),
  ) as HTMLDialogElement;
  const shut = (): void => {
    closeDialog(dialog);
  };
  button.addEventListener("click", shut);
  signal.addEventListener("abort", shut, { signal: life.signal });
  document.body.append(dialog);
  dialog.showModal();
  fill(stack, dialog, life.signal);
  return new Promise((over) => {
    dialog.addEventListener("close", () => {
      life.abort();
      dialog.remove();
      over();
    });
  });
}

const factsOf = (facts: Question["facts"]): readonly HTMLElement[] =>
  facts.length === 0
    ? []
    : [
        el(
          "dl",
          { className: "cp-facts" },
          ...facts.flatMap(({ label, value }) => [el("dt", {}, label), el("dd", {}, value)]),
        ),
      ];

/** Asks until what was filled in is taken, or a person gives up. Whether it was
 *  taken. */
export async function fillIn(
  { title, text, press, facts, fields, start, send }: Asking,
  signal: AbortSignal,
): Promise<boolean> {
  let isTaken = false;
  let isSending = false;
  await opened(
    title,
    WORDS.cancel,
    (stack, dialog, life) => {
      const host = el("div");
      stack.append(...(text === undefined ? [] : [el("p", {}, text)]), ...factsOf(facts), host);
      holdDialog(dialog, () => isSending, { signal: life });
      form(host, {
        name: title,
        fields,
        submit: press,
        signal: life,
        save: async ({ whole }) => {
          isSending = true;
          try {
            const refused = await send(whole);
            if (refused !== undefined) {
              return { refused };
            }
          } finally {
            isSending = false;
          }
          isTaken = true;
          closeDialog(dialog);
          return undefined;
        },
      }).show({ data: start });
      host.querySelector<HTMLElement>("input, select, textarea")?.focus();
    },
    signal,
  );
  return isTaken;
}

/** Shows `facts` until a person closes them. A secret is not closed by chance
 *  before it was copied. */
export function showOnce({ title, facts }: Once, signal: AbortSignal): Promise<void> {
  return opened(
    title,
    WORDS.done,
    (stack, dialog, life) => {
      const left = new Set(facts.filter(({ secret }) => secret));
      holdDialog(dialog, () => left.size > 0, { say: WORDS.once, signal: life });
      stack.append(
        ...(left.size === 0 ? [] : [el("p", {}, WORDS.once)]),
        ...factsOf(facts.filter(({ secret }) => !secret)),
        ...[...left].map((fact) => {
          const source = el("code", {}, fact.value);
          const copy = el(
            "button",
            { className: "cp-button cp-copy", type: "button" },
            el("span", { className: "cp-icon", "data-cp-icon": "copy", "aria-hidden": "true" }),
            el("span", {
              className: "cp-icon",
              "data-cp-icon": "check",
              "data-part": "done",
              "aria-hidden": "true",
            }),
            WORDS.copy,
          ) as HTMLButtonElement;
          enhanceCopy(copy, {
            source,
            signal: life,
            onCopy: () => {
              left.delete(fact);
            },
          });
          return el(
            "div",
            { className: "cp-field" },
            el("span", { className: "cp-label" }, fact.label),
            el(
              "div",
              { className: "cp-code", role: "group", "aria-label": fact.label },
              source,
              copy,
            ),
          );
        }),
      );
    },
    signal,
  );
}
