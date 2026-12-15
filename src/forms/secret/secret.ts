/**
 * secret.ts — secrets in a form. `enhanceSecret()` drives a stored secret,
 * whose value never comes back: its read state, Replace, Keep saved value
 * and Clear. `enhanceReveal()` shows and hides a password field's text.
 * `shownOnce()` holds a dialog showing a new secret until it is copied.
 * @module
 */

import { instances, until } from "../../core/lifetime/lifetime.js";
import { setAttr, setProp } from "../../core/tree/tree.js";
import { clearError, showError } from "../form/field-error.js";
import { holdDialog } from "../../overlays/dialog/dialog.js";
import { isTag, windowOf } from "../../core/realm/realm.js";

/** The words `enhanceSecret` writes. Each defaults to the word in quotes. */
export interface SecretWords {
  /** The state of a stored secret. Default "Saved". */
  readonly set?: string;
  /** The state of a secret with no value. Default "Not set". */
  readonly notSet?: string;
  /** The state of a stored secret that cannot be read. Default "Saved, but it cannot be read". */
  readonly unreadable?: string;
  /** The state while Clear is pressed. Default "Clears when you save". */
  readonly clears?: string;
  /** The button that opens the field for a stored secret. Default "Replace". */
  readonly replace?: string;
  /** The button that opens the field for a secret with no value. Default "Set". */
  readonly setNew?: string;
  /** The button that closes the field of a stored secret. Default "Keep saved value". */
  readonly keep?: string;
  /** The button that closes the field of a secret with no value. Default "Cancel". */
  readonly cancel?: string;
  /** The error of a submit with the field open and empty, given the closing
   *  button's words. Default "Type the new value, or choose {keep}." */
  readonly empty?: (keep: string) => string;
}

export interface SecretOptions {
  readonly words?: SecretWords;
  /** Removes the listeners. */
  readonly signal?: AbortSignal;
}

/** A stored secret's state as a read's `secrets` object gives it. */
export type SecretState = "set" | "not_set" | "unreadable";

/** What a save did to a stored secret, as its answer gives it per path. */
export type SecretOutcome = "kept" | "replaced" | "cleared";

export interface Secret {
  /**
   * Shows `state`, the field's `secrets` entry, else throws a `TypeError`. It
   * drops a typed replacement or a Clear unless the person changed the field
   * after the form's last submit. After a save, call it before `guard.saved(values)`.
   */
  read(state: SecretState): void;
  /** As `read`, from a save's `outcome` for the field: kept leaves the state,
   *  replaced reads as set and cleared as not set. */
  saved(outcome: SecretOutcome): void;
}

const ICONS = {
  set: "lock",
  not_set: "circle-dashed",
  unreadable: "triangle-alert",
  clear: "trash-2",
} as const;

// The refused value may be the secret itself, so no error or attribute holds it.
function stateOf(value: unknown): SecretState {
  if (value === "set" || value === "not_set" || value === "unreadable") {
    return value;
  }
  throw new TypeError("secret: a state is set, not_set or unreadable");
}

const AFTER: Record<SecretOutcome, SecretState | null> = {
  kept: null,
  replaced: "set",
  cleared: "not_set",
};

function outcomeOf(value: unknown): SecretOutcome {
  if (value === "kept" || value === "replaced" || value === "cleared") {
    return value;
  }
  throw new TypeError("secret: a save outcome is kept, replaced or cleared");
}

function clear(input: HTMLInputElement): void {
  if (input.value !== "") {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

const secrets = instances();

/**
 * `secret` is a `.cp-secret` whose `data-cp-state` is `set`, `not_set` or
 * `unreadable`, holding `data-part="saved"` (icon, `data-part="state"`, Replace,
 * an optional `data-part="clear"` and its `input[name=clear]`, on only in `clear`)
 * and `data-part="edit"` (the field, on only in `edit`, and `data-part="keep"`).
 * An open, empty field stops a submit. Throws a `TypeError` on a bad state,
 * which it removes, or naming each missing part. A second call replaces the first.
 */
export function enhanceSecret(secret: HTMLElement, options: SecretOptions = {}): Secret {
  const { words: w = {} } = options;
  const states = {
    set: w.set ?? "Saved",
    not_set: w.notSet ?? "Not set",
    unreadable: w.unreadable ?? "Saved, but it cannot be read",
    clear: w.clears ?? "Clears when you save",
  };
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
  const missing = Object.entries({
    '[data-part="saved"]': saved,
    "Replace button": replace,
    '[data-part="keep"]': keep,
    '[data-part="edit"] input': input,
  }).flatMap(([hook, el]) => (el === null ? [hook] : []));
  if (saved === null || replace === null || keep === null || input === null) {
    throw new TypeError(`secret: the secret has no ${missing.join(", ")}`);
  }
  if ((wipe === null) !== (box === null)) {
    throw new TypeError("secret: the Clear button and the clear checkbox go together");
  }
  const served = (): SecretState => {
    try {
      return stateOf(secret.dataset["cpState"]);
    } catch (e) {
      delete secret.dataset["cpState"];
      throw e;
    }
  };
  const signal = secrets.replace(secret, options.signal);
  if (signal === null) {
    // Only a live instance writes edit or clear, and it stays.
    const now = secret.dataset["cpState"];
    if (now !== "edit" && now !== "clear") {
      served();
    }
    return { read: (state) => void stateOf(state), saved: (outcome) => void outcomeOf(outcome) };
  }
  // Read after the replace: the instance it ends has written its state back.
  let wire = served();
  box?.setAttribute("autocomplete", "off");
  let view: SecretState | "edit" | "clear" = wire;
  // An edit after the last submit is newer than what that save sent.
  let edits = 0;
  let sent = 0;
  const show = (next: typeof view): void => {
    view = next;
    setAttr(secret, "data-cp-state", next);
    setProp(input, "disabled", next !== "edit");
    if (box !== null) {
      const on = next === "clear";
      if (box.checked !== on) {
        box.checked = on;
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
      setProp(box, "disabled", !on);
    }
    const look = next === "edit" ? wire : next;
    const icon = saved.querySelector(".cp-icon");
    if (icon !== null) {
      setAttr(icon, "data-cp-icon", ICONS[look]);
    }
    const words = saved.querySelector("[data-part='state']");
    if (words !== null) {
      words.textContent = states[look];
    }
    replace.textContent = wire === "not_set" ? (w.setNew ?? "Set") : (w.replace ?? "Replace");
    keep.textContent = wire === "not_set" ? (w.cancel ?? "Cancel") : (w.keep ?? "Keep saved value");
    if (wipe !== null) {
      setAttr(wipe, "hidden", wire === "not_set" ? "" : null);
      setAttr(wipe, "aria-pressed", String(next === "clear"));
    }
  };
  const edit = (next: typeof view): void => {
    edits += 1;
    clearError(input, "secret");
    show(next);
  };
  if (box !== null) {
    box.checked = false;
    box.defaultChecked = false;
  }
  show(wire);
  const read = (state: SecretState): void => {
    wire = stateOf(state);
    if (edits === sent || view === wire) {
      clear(input);
      setProp(input, "defaultValue", "");
      if (box !== null) {
        box.defaultChecked = false;
      }
      show(wire);
      sent = edits;
    } else {
      if (view !== "edit") {
        clear(input);
        setProp(input, "defaultValue", "");
      }
      show(view === "clear" && wire === "not_set" ? wire : view);
    }
  };
  const result: Secret = {
    read,
    saved: (outcome) => {
      read(AFTER[outcomeOf(outcome)] ?? wire);
    },
  };
  const listen = until(signal);
  replace.addEventListener(
    "click",
    () => {
      edit("edit");
      clear(input);
      input.focus();
    },
    listen,
  );
  wipe?.addEventListener(
    "click",
    () => {
      edit(view === "clear" ? wire : "clear");
    },
    listen,
  );
  keep.addEventListener(
    "click",
    () => {
      clear(input);
      edit(wire);
      replace.focus();
    },
    listen,
  );
  input.addEventListener(
    "input",
    () => {
      edits += 1;
      clearError(input, "secret");
    },
    listen,
  );
  const form = input.form;
  form?.addEventListener(
    "submit",
    (e) => {
      if (view === "edit" && input.value === "") {
        e.preventDefault();
        e.stopImmediatePropagation();
        const choose = keep.textContent;
        showError(
          input,
          w.empty?.(choose) ?? `Type the new value, or choose ${choose}.`,
          undefined,
          "secret",
        );
        input.focus();
        return;
      }
      sent = edits;
    },
    until(signal, true),
  );
  // A reset puts the field and the checkbox back with no input event, and a
  // listener after this one may still cancel it.
  form?.addEventListener(
    "reset",
    (e) => {
      setTimeout(() => {
        if (!e.defaultPrevented && !signal.aborted) {
          edit(wire);
        }
      });
    },
    listen,
  );
  windowOf(secret).addEventListener(
    "pageshow",
    () => {
      show(view);
    },
    listen,
  );
  // `show` wrote the view, `edit` or `clear` too, where the next call reads
  // the server's state.
  signal.addEventListener(
    "abort",
    () => {
      secret.dataset["cpState"] = wire;
    },
    { once: true },
  );
  return result;
}

const reveals = instances();

/**
 * `button`, a `.cp-button` inside the field's `.cp-input-wrap`, keeps its own
 * name, such as "Show password", and `aria-pressed` says whether the text
 * shows. It holds the drawing at rest followed by the one marked
 * `data-part="on"`, shown while pressed. A second call on the same button
 * replaces the first.
 */
export function enhanceReveal(
  button: HTMLButtonElement,
  input: HTMLInputElement,
  options: SecretOptions = {},
): void {
  const signal = reveals.replace(button, options.signal);
  if (signal === null) {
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
    if (isTag(secret, "input") || isTag(secret, "textarea")) {
      secret.value = "";
      setProp(secret, "defaultValue", "");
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
  windowOf(secret).addEventListener("pagehide", clear, listen);
  return {
    copied() {
      isCopied = true;
    },
  };
}
