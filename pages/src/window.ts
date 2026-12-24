/**
 * window.ts: one task in a window over the page: a few fields and one
 * button, a question before something is lost, or a secret shown once.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { button, h, iconButton, uid, type Child } from "./draw.js";
import type { Speech } from "./speech.js";

export interface Task {
  readonly title: string;
  /** What the window holds, made for as long as it stands. */
  readonly body: (life: AbortSignal) => readonly Child[];
  /** The words of its button. */
  readonly go: string;
  /** The button takes something away. */
  readonly danger?: boolean;
  /** Does it. Gives what went wrong, `""` when a field already says so, or
   *  nothing when it is done and the window can go. */
  readonly send?: () => Promise<string | undefined>;
  /** It is shown once: only the button closes the window. */
  readonly stays?: boolean;
}

/** Opens the window. True once its task is done, false when it was closed. */
export function inWindow(said: Speech, task: Task): Promise<boolean> {
  const life = new AbortController();
  const id = uid("task");
  const trouble = h("div", {});
  const go = button(task.go, {
    primary: true,
    type: "submit",
    attrs: task.danger === true ? { "data-tone": "danger" } : {},
  });
  const cancel = button(said.say("page.cancel"));
  const shut = iconButton(said.say("page.close"), "x");
  const form = h(
    "form",
    { method: "post", novalidate: "" },
    h("header", {}, h("h2", { id }, task.title), task.stays !== true && shut),
    h("div", { class: "cp-dialog-body" }, trouble, ...task.body(life.signal)),
    h("footer", {}, task.stays !== true && cancel, go),
  );
  const box = h(
    "dialog",
    {
      class: "cp-dialog",
      "aria-labelledby": id,
      closedby: task.stays === true ? "none" : "closerequest",
    },
    form,
  );
  return new Promise((done) => {
    let busy = false;
    const end = (did: boolean): void => {
      life.abort();
      box.close();
      box.remove();
      done(did);
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) {
        return;
      }
      busy = true;
      go.setAttribute("aria-disabled", "true");
      void (task.send?.() ?? Promise.resolve(undefined)).then((wrong) => {
        busy = false;
        go.removeAttribute("aria-disabled");
        if (wrong === undefined) {
          end(true);
        } else if (wrong !== "") {
          trouble.replaceChildren(notice("danger", wrong));
          announce(wrong, "assertive");
        }
      });
    });
    for (const b of [cancel, shut]) {
      b.addEventListener("click", () => {
        end(false);
      });
    }
    box.addEventListener("cancel", (e) => {
      e.preventDefault();
      if (task.stays !== true) {
        end(false);
      }
    });
    // A browser that does not know closedby closes at the second Escape,
    // whatever the page says to it.
    box.addEventListener("close", () => {
      if (box.isConnected && !life.signal.aborted) {
        if (task.stays === true) {
          box.showModal();
        } else {
          end(false);
        }
      }
    });
    document.body.append(box);
    box.showModal();
  });
}
