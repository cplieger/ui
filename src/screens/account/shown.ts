/**
 * shown.ts — a secret shown once in its own `.cp-dialog`, as
 * docs/guide/screens.md "Secrets shown once" says: the warning, the
 * secret in a `.cp-code` with Copy, and held open until it is copied or,
 * with `saved`, until the person says they saved it.
 * @module
 */

import { announce } from "../../feedback/announce/announce.js";
import { enhanceCopy } from "../../forms/copy/copy.js";
import { shownOnce } from "../../forms/secret/secret.js";
import { closeDialog, holdDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { h } from "../../core/tree/tree.js";
import { heading, accountId } from "./dom.js";
import { notice } from "../../feedback/notice/notice.js";
import { isHeld } from "./screen.js";
import type { AccountWords } from "./words.js";

interface ShownSpec {
  readonly title: string;
  /** The sentence under the warning. */
  readonly line?: string;
  /** The secret's label. */
  readonly label: string;
  readonly secret: string;
  /** Offers the secret as a text file of this name. */
  readonly download?: string;
  /** A muted line under the secret, such as where to keep it; a node goes
   *  in as it is. */
  readonly help?: string | Node;
  /** A box the person checks once they saved the secret; the dialog stays
   *  open until it is checked. */
  readonly saved?: { readonly label: string; readonly first: string };
  /** The closing button's words. Default `shown.done`. */
  readonly done?: string;
}

/** Shows `spec.secret` once; resolves when the dialog has closed. It
 *  takes no signal: the answer that issued the secret is its one showing,
 *  so only the person closes it, even after the screen that asked ended. */
export function showSecret(spec: ShownSpec, w: AccountWords): Promise<void> {
  installDialogs();
  const dialog = h("dialog", { class: "cp-dialog" });
  // For a page that takes its dialogs away while nobody is signed in: this one
  // has to come back, since nobody can ask for the secret again.
  dialog.dataset["cpOnce"] = "";
  const headline = heading(2, spec.title);
  dialog.setAttribute("aria-labelledby", headline.id);
  const head = h("header");
  head.append(headline);
  const stack = h("div", { class: "cp-stack" });
  stack.append(notice("warning", w["shown.warning"]));
  if (spec.line !== undefined) {
    stack.append(h("p", {}, spec.line));
  }

  const box = h("div", { class: "cp-field" });
  const label = h("span", { class: "cp-label" }, spec.label);
  label.id = accountId("secret");
  const code = h("div", { class: "cp-code" });
  code.setAttribute("role", "group");
  code.setAttribute("aria-labelledby", label.id);
  const text = h("code", { class: "cp-mono" }, spec.secret);
  const copy = h("button", { class: "cp-button cp-copy" });
  copy.type = "button";
  copy.append(glyph("copy"), glyph("check", "done"), w["shown.copy"]);
  code.append(text, copy);
  box.append(label, code);
  stack.append(box);

  // Until the person has it, a reload or a closed tab gets the browser's own
  // question; a page that hid has emptied the text and has nothing to keep.
  // Listened to no longer than that, so the page can stay in the back-forward
  // cache.
  const onUnload = (e: BeforeUnloadEvent): void => {
    if (text.textContent !== "") {
      e.preventDefault();
    }
  };
  const asking = (on: boolean): void => {
    if (on) {
      addEventListener("beforeunload", onUnload);
    } else {
      removeEventListener("beforeunload", onUnload);
    }
  };
  asking(true);
  const kept = shownOnce(text, spec.saved === undefined ? { dialog } : {});
  enhanceCopy(copy, {
    source: text,
    copied: w["shown.copied"],
    ...(spec.saved === undefined
      ? {
          onCopy: () => {
            kept.copied();
            asking(false);
          },
        }
      : {}),
  });

  // The download outlives the code's text unless it goes with it: on close,
  // and on a page hide that the back/forward cache may restore.
  const drop = new AbortController();
  if (spec.download !== undefined) {
    const url = URL.createObjectURL(new Blob([`${spec.secret}\n`], { type: "text/plain" }));
    const a = h("a", { class: "cp-button" });
    a.href = url;
    a.download = spec.download;
    a.append(glyph("download"), w["shown.download"]);
    const actions = h("div", { class: "cp-cluster" });
    actions.append(a);
    stack.append(actions);
    const gone = (): void => {
      URL.revokeObjectURL(url);
      actions.remove();
      drop.abort();
    };
    addEventListener("pagehide", gone, { signal: drop.signal });
    dialog.addEventListener("close", gone, { signal: drop.signal });
  }
  if (spec.help !== undefined) {
    stack.append(
      typeof spec.help === "string" ? h("p", { class: "cp-help" }, spec.help) : spec.help,
    );
  }

  const done = h("button", { class: "cp-button" }, spec.done ?? w["shown.done"]);
  done.type = "button";
  done.dataset["variant"] = "primary";
  if (spec.saved !== undefined) {
    const { saved } = spec;
    const choice = h("label", { class: "cp-list-row" });
    const check = h("input", { class: "cp-checkbox" });
    check.type = "checkbox";
    choice.append(check, h("span", {}, saved.label));
    stack.append(choice);
    done.setAttribute("aria-disabled", "true");
    check.addEventListener("change", () => {
      asking(!check.checked);
      if (check.checked) {
        done.removeAttribute("aria-disabled");
      } else {
        done.setAttribute("aria-disabled", "true");
      }
    });
    holdDialog(dialog, () => !check.checked, { say: saved.first });
    dialog.addEventListener(
      "close",
      () => {
        text.textContent = "";
      },
      { once: true },
    );
    done.addEventListener("click", () => {
      if (isHeld(done)) {
        announce(saved.first);
      }
    });
  }
  done.addEventListener("click", () => {
    if (!isHeld(done)) {
      closeDialog(dialog, "done");
    }
  });

  const body = h("div", { class: "cp-dialog-body" });
  body.append(stack);
  const footer = h("footer");
  footer.append(done);
  // No form: a script's form.submit() would close the dialog unheld.
  const frame = h("div");
  frame.dataset["part"] = "frame";
  frame.append(head, body, footer);
  dialog.append(frame);
  document.body.append(dialog);
  dialog.showModal();
  copy.focus();
  announce(`${spec.title}. ${w["shown.warning"]}`);
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        asking(false);
        dialog.remove();
        resolve();
      },
      { once: true },
    );
  });
}
