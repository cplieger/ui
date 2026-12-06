/**
 * secret.ts — secrets in a form. `enhanceSecret()` drives a stored secret,
 * whose value never comes back: its read state, Replace, Keep saved value
 * and Clear. `enhanceReveal()` shows and hides a password field's text.
 * `shownOnce()` holds a dialog showing a new secret until it is copied.
 * @module
 */

import { until } from "../../core/lifetime/lifetime.js";
import { holdDialog } from "../../overlays/dialog/dialog.js";

export interface SecretOptions {
  /** Removes the listeners. */
  readonly signal?: AbortSignal;
}

/** A stored secret's state as a read's `secrets` object gives it. */
export type SecretState = "set" | "not_set" | "unreadable";

export interface Secret {
  /**
   * Shows `state`, the field's `secrets` entry, else throws a `TypeError`, and
   * drops a typed replacement or a Clear. After a save, call it before `guard.saved()`.
   */
  read(state: SecretState): void;
}

const LOOK = {
  set: { icon: "lock", state: "Saved" },
  not_set: { icon: "circle-dashed", state: "Not set" },
  unreadable: { icon: "triangle-alert", state: "Saved, but it cannot be read" },
  clear: { icon: "trash-2", state: "Clears when you save" },
} as const;

function stateOf(value: unknown): SecretState {
  if (value === "set" || value === "not_set" || value === "unreadable") {
    return value;
  }
  throw new TypeError(`A secret's state is set, not_set or unreadable, not ${String(value)}`);
}

function clear(input: HTMLInputElement): void {
  if (input.value !== "") {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function tick(box: HTMLInputElement | null, on: boolean): void {
  if (box !== null && box.checked !== on) {
    box.checked = on;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/**
 * `secret` is a `.cp-secret` whose `data-cp-state` is `set`, `not_set` or
 * `unreadable`, else a `TypeError`. Its `data-part="saved"` holds an icon, a
 * `data-part="state"` text, Replace and, for a secret that may be cleared, a
 * `data-part="clear"` button with a hidden `input[type=checkbox][name=clear]`
 * valued the field's path. Its `data-part="edit"` holds the field, disabled
 * outside `edit` so a form leaves it out, and a `data-part="keep"` button.
 */
export function enhanceSecret(secret: HTMLElement, options: SecretOptions = {}): Secret {
  const { signal } = options;
  let wire = stateOf(secret.dataset["cpState"]);
  const saved = secret.querySelector<HTMLElement>("[data-part='saved']");
  const replace = secret.querySelector<HTMLButtonElement>(
    "[data-part='saved'] button:not([data-part])",
  );
  const wipe = secret.querySelector<HTMLButtonElement>(
    "[data-part='saved'] button[data-part='clear']",
  );
  const box = secret.querySelector<HTMLInputElement>("input[type='checkbox'][name='clear']");
  const keep = secret.querySelector<HTMLButtonElement>("[data-part='keep']");
  const input = secret.querySelector<HTMLInputElement>("[data-part='edit'] input");
  if (saved === null || replace === null || keep === null || input === null) {
    return { read: (state) => void stateOf(state) };
  }
  if ((wipe === null) !== (box === null)) {
    throw new TypeError("A secret's Clear button and its clear checkbox go together");
  }
  let view: SecretState | "edit" | "clear" = wire;
  const show = (next: typeof view): void => {
    view = next;
    secret.dataset["cpState"] = next;
    input.disabled = next !== "edit";
    const look = LOOK[next === "edit" ? wire : next];
    saved.querySelector(".cp-icon")?.setAttribute("data-cp-icon", look.icon);
    const words = saved.querySelector("[data-part='state']");
    if (words !== null) {
      words.textContent = look.state;
    }
    replace.textContent = wire === "not_set" ? "Set" : "Replace";
    keep.textContent = wire === "not_set" ? "Cancel" : "Keep saved value";
    if (wipe !== null) {
      wipe.hidden = wire === "not_set";
      wipe.setAttribute("aria-pressed", String(next === "clear"));
    }
  };
  show(wire);
  const read = (state: SecretState): void => {
    wire = stateOf(state);
    clear(input);
    input.defaultValue = "";
    tick(box, false);
    if (box !== null) {
      box.defaultChecked = false;
    }
    show(wire);
  };
  if (signal?.aborted === true) {
    return { read };
  }
  const listen = until(signal);
  replace.addEventListener(
    "click",
    () => {
      tick(box, false);
      show("edit");
      clear(input);
      input.focus();
    },
    listen,
  );
  wipe?.addEventListener(
    "click",
    () => {
      const on = view !== "clear";
      tick(box, on);
      show(on ? "clear" : wire);
    },
    listen,
  );
  keep.addEventListener(
    "click",
    () => {
      clear(input);
      show(wire);
      replace.focus();
    },
    listen,
  );
  // A reset puts the field and the checkbox back with no input event, and a
  // listener after this one may still cancel it.
  input.form?.addEventListener(
    "reset",
    (e) => {
      setTimeout(() => {
        if (!e.defaultPrevented && signal?.aborted !== true) {
          show(wire);
        }
      });
    },
    listen,
  );
  return { read };
}

/**
 * `button`, inside the field's `.cp-input-wrap`, keeps its own name, such as
 * "Show password", and `aria-pressed` says whether the text shows. It holds
 * the drawing at rest and one marked `data-part="on"`, shown while pressed.
 */
export function enhanceReveal(
  button: HTMLButtonElement,
  input: HTMLInputElement,
  options: SecretOptions = {},
): void {
  const { signal } = options;
  if (signal?.aborted === true) {
    return;
  }
  button.setAttribute("aria-pressed", String(input.type !== "password"));
  button.addEventListener(
    "click",
    () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-pressed", String(show));
    },
    until(signal),
  );
}

const SHOWN_ONCE = "Copy it first. It is not shown again.";

export interface ShownOnceOptions {
  /** The dialog the secret shows in, held open until it is copied. */
  readonly dialog?: HTMLDialogElement;
  /** Ends the hold and the clearing. */
  readonly signal?: AbortSignal;
}

export interface ShownOnce {
  /** The person copied the secret: the dialog closes as any other. */
  copied(): void;
}

/**
 * Shows `secret`, an element whose text is a new key or link, once. Until
 * `copied()` runs, Escape and a press outside shake `dialog` and keep it,
 * saying "Copy it first. It is not shown again." to a screen reader;
 * Done or Cancel still close it. The text is cleared when the dialog closes
 * and when the page is hidden, so it never comes back from the back-forward
 * cache. Pass `copied` as `enhanceCopy`'s `onCopy`.
 */
export function shownOnce(secret: HTMLElement, options: ShownOnceOptions = {}): ShownOnce {
  const { dialog, signal } = options;
  let isCopied = false;
  const clear = (): void => {
    if (secret instanceof HTMLInputElement || secret instanceof HTMLTextAreaElement) {
      secret.value = "";
      secret.defaultValue = "";
    } else {
      secret.textContent = "";
    }
  };
  if (signal?.aborted === true) {
    return { copied: () => undefined };
  }
  const listen = until(signal);
  if (dialog !== undefined) {
    holdDialog(dialog, () => !isCopied, {
      say: SHOWN_ONCE,
      ...(signal === undefined ? {} : { signal }),
    });
    dialog.addEventListener("close", clear, listen);
  }
  addEventListener("pagehide", clear, listen);
  return {
    copied() {
      isCopied = true;
    },
  };
}
