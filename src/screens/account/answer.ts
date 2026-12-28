/**
 * answer.ts — reads a refusal: its code and reason, lifted only from a real
 * error answer as `@cplieger/access`'s `authCode` does, its wait, and the
 * words of the answers every screen shares.
 * @module
 */

import { parseRetryAfter } from "@cplieger/reactive/fetch";

import type { Tone } from "../../foundations/icons/glyph.js";
import { showError } from "../../forms/form/form.js";
import type {
  PasskeyMiss,
  PasswordLength,
  Refusal,
  RegisterMiss,
  Result,
  StateResponse,
} from "./client.js";
import type { AccountWords } from "./words.js";

/** What a screen shows for an answer: a notice's tone and words. */
export interface Said {
  readonly tone: Tone;
  readonly text: string;
}

// A code from the fetch layer itself ("network", "decode") carries status 0
// or a 2xx, and must never read as the server's.
const fromServer = (r: Refusal): boolean => r.status >= 400 && r.status <= 599;

const UNREAD: readonly unknown[] = ["network", "timeout", "decode", "unexpected"];

/** Whether a write got no answer of the app's own: none came, it could not be
 *  read, or a server in front of the app answered for it, as a 502 with no
 *  code. It may have been done all the same, so what it changes is read again. */
export function lost(a: { readonly kind: string; readonly result?: Result<unknown> }): boolean {
  const r = a.result;
  return (
    r?.ok === false && (UNREAD.includes(r.code) || (r.status >= 500 && codeOf(r) === undefined))
  );
}

export function codeOf(r: Refusal): string | undefined {
  return fromServer(r) && typeof r.code === "string" && r.code !== "" ? r.code : undefined;
}

export function reasonOf(r: Refusal): string | undefined {
  const body = r.body;
  if (
    !fromServer(r) ||
    typeof body !== "object" ||
    body === null ||
    !Object.hasOwn(body, "reason")
  ) {
    return undefined;
  }
  const reason = (body as Record<string, unknown>)["reason"];
  return typeof reason === "string" && reason !== "" ? reason : undefined;
}

/** The refusal's `Retry-After` in whole seconds, rounded up; undefined when absent or invalid. */
export function retryAfter(r: Refusal, now = Date.now()): number | undefined {
  const ms = parseRetryAfter(r.headers?.get("Retry-After") ?? null, { now });
  return ms === undefined ? undefined : Math.ceil(ms / 1000);
}

/** "0:42" for 42 seconds. */
export function clock(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The words for `auth_username_invalid`, by its reason. */
export function usernameWords(r: Refusal, w: AccountWords): string {
  switch (reasonOf(r)) {
    case "empty":
      return w["auth_username_invalid.empty"];
    case "disallowed_character":
      return w["auth_username_invalid.disallowed_character"];
    default:
      return w.auth_username_invalid;
  }
}

/** The words for `auth_oidc_unavailable`, by its reason. */
export function oidcOffWords(r: Refusal, w: AccountWords): string {
  return reasonOf(r) === "oidc_multi_factor_unset"
    ? w["auth_oidc_unavailable.oidc_multi_factor_unset"]
    : w.auth_oidc_unavailable;
}

/** How many code points `text` holds, as access counts runes. */
function runes(text: string): number {
  let n = 0;
  for (const _ of text) {
    n += 1;
  }
  return n;
}

/** The bounds a new password must fit: `state()`'s, else access's fixed
 *  15 to 128, from a server that does not send them. */
export function passwordLengthOf(s: StateResponse | undefined): PasswordLength {
  return s?.password_length ?? { min: 15, max: 128 };
}

/** The words for a password outside `length`, or undefined when it fits
 *  or is empty. Counts code points of the NFC form, as access does. */
export function passwordMisfit(
  value: string,
  length: PasswordLength,
  w: AccountWords,
): string | undefined {
  if (value === "") {
    return undefined;
  }
  const n = runes(value.normalize("NFC"));
  if (n < length.min) {
    return w["auth_password_rejected.too_short"](length.min, length.max);
  }
  return n > length.max ? w["auth_password_rejected.too_long"](length.min, length.max) : undefined;
}

/** Marks `input` with its misfit when the person leaves it, before any
 *  request. */
export function checkLength(
  input: HTMLInputElement,
  length: PasswordLength,
  w: AccountWords,
  life: { readonly signal?: AbortSignal },
): void {
  input.addEventListener(
    "change",
    () => {
      const misfit = passwordMisfit(input.value, length, w);
      if (misfit !== undefined) {
        showError(input, misfit);
      }
    },
    life,
  );
}

/** The words for `auth_password_rejected`, by its reason, with the bounds
 *  of the field it refused. */
export function passwordWords(r: Refusal, w: AccountWords, length: PasswordLength): string {
  const reason = reasonOf(r);
  switch (reason) {
    case "too_short":
    case "too_long":
      return w[`auth_password_rejected.${reason}`](length.min, length.max);
    case "contains_username":
    case "contains_forbidden_word":
    case "common":
    case "breached":
    case "is_temporary_password":
      return w[`auth_password_rejected.${reason}`];
    default:
      return w.auth_password_rejected;
  }
}

/** The words for a passkey ceremony that confirmed or bound no one, the
 *  server's refusal for the caller to word, or undefined for a prompt the
 *  person closed. */
export function passkeyMiss(
  outcome: PasskeyMiss | RegisterMiss,
  w: AccountWords,
): Said | Refusal | undefined {
  switch (outcome.kind) {
    case "cancelled":
      return undefined;
    case "duplicate":
    case "not-discoverable":
      return { tone: "warning", text: w[`register.${outcome.kind}`] };
    case "timeout":
    case "ceremony-expired":
    case "unknown-credential":
      return { tone: "warning", text: w[`passkey.${outcome.kind}`] };
    case "verification-failed":
      return { tone: "danger", text: w["passkey.verification-failed"] };
    case "failed":
      if (typeof outcome.error !== "string") {
        return outcome.error;
      }
      return {
        tone: "danger",
        text: w[outcome.error === "SecurityError" ? "passkey.refused" : "passkey.failed"],
      };
  }
}

/** The words for a refusal no screen words itself. */
export function generic(r: Refusal, w: AccountWords): Said {
  if (r.status === 0) {
    return {
      tone: "danger",
      text: w[r.code === "redirect" ? "generic.redirect" : "generic.network"],
    };
  }
  switch (codeOf(r)) {
    case "auth_busy":
      return { tone: "danger", text: w.auth_busy };
    case "auth_unavailable":
      return { tone: "danger", text: w.auth_unavailable };
    case "auth_rate_limited":
      return { tone: "warning", text: w["auth_rate_limited.later"] };
    case "auth_ceremony_invalid":
      return { tone: "warning", text: w["passkey.ceremony-expired"] };
    case "auth_unknown_credential":
      return { tone: "warning", text: w["passkey.unknown-credential"] };
    case "auth_assertion_failed":
    case "auth_registration_failed":
      return { tone: "danger", text: w["passkey.verification-failed"] };
    case "auth_bad_request":
      switch (reasonOf(r)) {
        case "malformed_json":
          return { tone: "danger", text: w["generic.malformed"] };
        case "mixed_credentials":
          return { tone: "danger", text: w["generic.mixedCredentials"] };
        default:
          return { tone: "danger", text: w["generic.server"] };
      }
    default:
      return { tone: "danger", text: w["generic.server"] };
  }
}

/** Whether `r` is an `auth_bad_request` about the request as a whole,
 *  never a field it carries: a body access could not read, or an API key
 *  sent beside the session cookie. `generic` words both. */
export function aboutRequest(r: Refusal): boolean {
  const reason = reasonOf(r);
  return (
    codeOf(r) === "auth_bad_request" &&
    (reason === "malformed_json" || reason === "mixed_credentials")
  );
}

/** `generic`'s words for a refused re-read, after what the step that asked
 *  for it said, so the person still learns why the step went. */
export function genericAfter(said: Said | undefined, r: Refusal, w: AccountWords): string {
  const why = generic(r, w).text;
  return said === undefined ? why : `${said.text} ${why}`;
}

/** The words of a single sign-on step-up or link that came back with
 *  `auth_error=code`, for the codes every such return can carry. */
export function failedReturn(code: string | undefined, w: AccountWords, provider: string): Said {
  switch (code) {
    case "auth_invalid_credentials":
      return { tone: "danger", text: w["oidc.otherAccount"](provider) };
    case "auth_forbidden":
      return { tone: "danger", text: w["auth_forbidden.not_admitted"] };
    case "auth_oidc_unavailable":
      return { tone: "danger", text: w.auth_oidc_unavailable };
    case "auth_second_factor_required":
      return { tone: "warning", text: w["oidc.noSecondFactor"](provider) };
    case "auth_rate_limited":
      return { tone: "warning", text: w["auth_rate_limited.later"] };
    case "person_required":
      return { tone: "warning", text: w["oidc.sessionRequired"] };
    default:
      return { tone: "danger", text: w.auth_oidc_failed };
  }
}

/** `generic` for a screen the person reaches signed in, where
 *  `auth_unavailable` is the app's, not sign-in's. */
export function genericSignedIn(r: Refusal, w: AccountWords): Said {
  return r.status !== 0 && codeOf(r) === "auth_unavailable"
    ? { tone: "danger", text: w["generic.unavailable"] }
    : generic(r, w);
}
