/**
 * dialogs.ts — the `.cp-dialog` an Account and security action asks in:
 * its heading, its sentence, a notice slot, Cancel and its primary, held
 * open while a request runs, and focus back to the opener as it closes.
 * @module
 */

import { authCode, type AuthErr } from "@cplieger/access";

import { enhanceConfirm, type Confirm } from "../../buttons/confirm/confirm.js";
import { dialogOpening, type Opening } from "../../core/top-modal/top-modal.js";
import { closeDialog, holdDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { toggleId } from "../../core/aria-list/aria-list.js";
import { h, setAttr } from "../../core/tree/tree.js";
import { retryAfter } from "./answer.js";
import { accountForm, actionButton, forgetting, heading } from "./dom.js";
import { cycle, holdFor, slot, type Hold, type Slot } from "./screen.js";
import type { AccountWords } from "./words.js";
import { isHTML } from "../../core/realm/realm.js";

interface FormDialogSpec {
  readonly words: AccountWords;
  readonly title: string;
  readonly sentence?: string;
  /** The primary's words, busy words and done words. */
  readonly submit: string;
  readonly busy: string;
  readonly done: string | false;
  /** Takes focus as the dialog closes. Default: what had focus as it
   *  opened. */
  readonly opener?: HTMLElement;
  /** Closes the dialog as it aborts; one already aborted opens none, and
   *  `closed` settles at once. */
  readonly signal?: AbortSignal;
}

export interface FormDialog {
  readonly form: HTMLFormElement;
  /** Where the fields go, after the sentence and the notice slot. */
  readonly stack: HTMLElement;
  readonly notices: Slot;
  readonly submit: HTMLButtonElement;
  readonly cancel: HTMLButtonElement;
  /**
   * Runs `work` on `confirm`'s cycle, the primary's by default, holding
   * the dialog and Cancel while it runs; answers as `cycle` does. Once
   * the dialog is closed or closing it runs nothing and answers undefined.
   */
  run<T>(
    work: () => Promise<T>,
    ok: (answer: T) => boolean,
    confirm?: Confirm,
  ): Promise<{ readonly answer: T } | undefined>;
  /** Whether a request is running or the dialog is closed or closing,
   *  however its close began. */
  busy(): boolean;
  /** `busy`, or a rate limit holds the primary: no submit counts then. */
  held(): boolean;
  /** Holds the primary, and `more`, for the wait a rate limit names; false
   *  for any other refusal, and for one that names no wait. */
  waits(r: AuthErr, more?: readonly HTMLElement[]): boolean;
  /** Closes the dialog; settles once it has closed. */
  close(): Promise<void>;
  /** Settles once the dialog has closed, by any way. */
  readonly closed: Promise<void>;
  /** Aborts as the dialog closes, for what its fields listen to. */
  readonly signal: AbortSignal;
}

export function formDialog(spec: FormDialogSpec): FormDialog {
  const { signal, words: w } = spec;
  const life = signal === undefined ? {} : { signal };
  installDialogs(life);
  const opener =
    spec.opener ?? (isHTML(document.activeElement) ? document.activeElement : undefined);
  const dialog = h("dialog", { class: "cp cp-dialog" });
  const form = accountForm();
  const head = h("header");
  const headline = heading(2, spec.title);
  head.append(headline);
  dialog.setAttribute("aria-labelledby", headline.id);
  const body = h("div", { class: "cp-dialog-body" });
  const stack = h("div", { class: "cp-stack" });
  if (spec.sentence !== undefined) {
    const p = h("p", {}, spec.sentence);
    p.id = `${headline.id}-sentence`;
    toggleId(dialog, "aria-describedby", p.id, true);
    stack.append(p);
  }
  const notices = slot(h("div"));
  notices.root.dataset["part"] = "notice";
  stack.append(notices.root);
  body.append(stack);
  const footer = h("footer");
  const cancel = h("button", { class: "cp-button" }, w["security.cancel"]);
  cancel.type = "button";
  const submit = actionButton(spec.submit, { primary: true, type: "submit" });
  const main = enhanceConfirm(submit, { busy: spec.busy, done: spec.done, ...life });
  footer.append(cancel, submit);
  form.append(head, body, footer);
  dialog.append(form);

  let running = 0;
  // Its close, by Cancel, Escape or close(), ends it: a submit during the
  // exit the stylesheet plays would write.
  let opening: Opening | null = null;
  let hold: Hold | undefined;
  const busy = (): boolean => running > 0 || opening?.live() !== true;
  holdDialog(dialog, () => running > 0, life);
  cancel.addEventListener("click", () => {
    if (!busy()) {
      closeDialog(dialog, "cancel");
    }
  });
  const { promise: closed, resolve: hasClosed } = Promise.withResolvers<undefined>();
  const shut = new AbortController();
  // An abort listener added to an aborted signal never runs, so a dialog
  // opened then would stay open with nothing left to close it.
  if (signal?.aborted === true) {
    shut.abort();
    hasClosed(undefined);
  } else {
    forgetting(dialog, shut.signal);
    dialog.addEventListener(
      "close",
      () => {
        shut.abort();
        dialog.remove();
        if (opener?.isConnected === true) {
          opener.focus();
        }
        hasClosed(undefined);
      },
      { once: true },
    );
    signal?.addEventListener(
      "abort",
      () => {
        closeDialog(dialog, "cancel");
      },
      { once: true, signal: shut.signal },
    );
    document.body.append(dialog);
    dialog.showModal();
    opening = dialogOpening(dialog);
  }

  return {
    form,
    stack,
    notices,
    cancel,
    submit,
    async run(work, ok, confirm = main) {
      if (opening?.live() !== true) {
        return undefined;
      }
      running += 1;
      setAttr(cancel, "aria-disabled", "true");
      try {
        return await cycle(confirm, work, ok);
      } finally {
        running -= 1;
        if (running === 0) {
          cancel.removeAttribute("aria-disabled");
        }
      }
    },
    busy,
    held: () => busy() || hold?.active() === true,
    waits(r, more = []) {
      const seconds = authCode(r) === "rate_limited" ? retryAfter(r) : undefined;
      if (seconds === undefined || seconds <= 0) {
        return false;
      }
      hold = holdFor(
        seconds,
        notices,
        [submit, ...more],
        { text: w.rate_limited, again: w["stepUp.again"] },
        signal,
      );
      return true;
    },
    close() {
      closeDialog(dialog, "done");
      return closed;
    },
    closed,
    signal: shut.signal,
  };
}
