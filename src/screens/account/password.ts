/**
 * password.ts — the field of a new password, held to the bounds the server
 * states, and the words of a refused one.
 * @module
 */

import { authReason, type AuthErr, type PasswordLengthView } from "@cplieger/access";

import { showError, type FieldError } from "../../forms/form/form.js";
import { enhanceReveal } from "../../forms/secret/secret.js";
import { generic } from "./answer.js";
import { passwordField, type Field } from "./dom.js";
import type { AccountWords } from "./words.js";

export interface NewPassword extends Field {
  /** What is wrong with what the field holds. */
  readonly errors: () => FieldError[];
}

/** The field of a new password within `length`. */
export function newPassword(
  w: AccountWords,
  length: PasswordLengthView,
  life: { readonly signal?: AbortSignal },
  spec: { readonly label: string; readonly name: string } = {
    label: w["setup.password"],
    name: "password",
  },
): NewPassword {
  const f = passwordField(
    {
      ...spec,
      autocomplete: "new-password",
      help: w["setup.passwordHelp"](length.min, length.max),
    },
    w["password.show"],
  );
  enhanceReveal(f.reveal, f.input, life);
  const misfit = (): string | undefined => {
    // Code points of the NFC form, as access counts.
    const n = Array.from(f.input.value.normalize("NFC")).length;
    return n < length.min
      ? w["auth_password_rejected.too_short"](length.min, length.max)
      : n > length.max
        ? w["auth_password_rejected.too_long"](length.min, length.max)
        : undefined;
  };
  // Said when the person leaves the field, before any request.
  f.input.addEventListener(
    "change",
    () => {
      const message = misfit();
      if (f.input.value !== "" && message !== undefined) {
        showError(f.input, message);
      }
    },
    life,
  );
  return {
    root: f.root,
    input: f.input,
    errors: () => {
      const message = f.input.value === "" ? w["setup.passwordEmpty"] : misfit();
      return message === undefined ? [] : [{ field: f.input, message }];
    },
  };
}

/** The words for `auth_password_rejected`, by its reason, with the bounds
 *  of the field it refused. */
export function passwordWords(r: AuthErr, w: AccountWords, length: PasswordLengthView): string {
  const reason = authReason(r);
  return reason === "too_short" || reason === "too_long"
    ? w[`auth_password_rejected.${reason}`](length.min, length.max)
    : generic(r, w).text;
}
