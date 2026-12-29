/**
 * answer.ts — the words of the answers every screen shares, and a refusal's
 * wait. A refusal's code and reason are read by `@cplieger/access`'s
 * `authCode` and `authReason`.
 * @module
 */

import {
  authCode,
  authReason,
  type AuthCode,
  type AuthErr,
  type AuthResult,
  type PasskeySignInOutcome,
  type RegisterOutcome,
  type Settled,
} from "@cplieger/access";
import { parseRetryAfter } from "@cplieger/reactive/fetch";

import type { Tone } from "../../foundations/icons/glyph.js";
import type { AccountWords } from "./words.js";

/** What a screen shows for an answer: a notice's tone and words. */
export interface Said {
  readonly tone: Tone;
  readonly text: string;
}

/** A passkey ceremony that confirmed, signed in or bound no one. */
export type PasskeyMiss =
  | Exclude<PasskeySignInOutcome, { kind: "signed-in" }>
  | Exclude<RegisterOutcome, { kind: "registered" }>;

/** A failure of the page's own, for a call that never went out. */
export const unsent = (code: string): Settled<never> =>
  ({ ok: false, status: 0, sent: false, error: code, code }) as Settled<never>;

/** Whether access refused `r` for want of HTTPS: its server, or its client
 *  before it sent anything, whose own refusals `authCode` does not read. */
export const needsSecure = (r: AuthErr): boolean => r.code === "auth_https_required";

const UNREAD: readonly unknown[] = ["network", "timeout", "decode", "unexpected"];

/** Whether `r` says the person no longer has the permission a part needs, so
 *  its controls go. */
export const noRight = (r: AuthErr): boolean => authCode(r) === "auth_right_required";

/** The refusal of a write whose permission was taken away meanwhile. */
export function rightGone(a: {
  readonly kind: string;
  readonly result?: AuthResult<unknown>;
}): AuthErr | undefined {
  return a.result?.ok === false && noRight(a.result) ? a.result : undefined;
}

/** Whether `r` is no answer of the app's own: none came, it could not be
 *  read, or a server in front of the app answered for it, as a 502 with no
 *  code. */
export const unanswered = (r: AuthResult<unknown>): boolean =>
  !r.ok && (UNREAD.includes(r.code) || (r.status >= 500 && r.code === undefined));

/** Whether a write got no answer of the app's own. It may have been done all
 *  the same, so what it changes is read again. */
export const lost = (a: {
  readonly kind: string;
  readonly result?: AuthResult<unknown>;
}): boolean => a.result !== undefined && unanswered(a.result);

/** The refusal's `Retry-After` in whole seconds, rounded up; undefined when absent or invalid. */
export function retryAfter(r: AuthErr, now = Date.now()): number | undefined {
  const ms = parseRetryAfter(r.headers?.get("Retry-After") ?? null, { now });
  return ms === undefined ? undefined : Math.ceil(ms / 1000);
}

/** "0:42" for 42 seconds. */
export function clock(seconds: number): string {
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The words for a passkey ceremony that confirmed or bound no one, the
 *  server's refusal for the caller to word, or undefined for a prompt the
 *  person closed. */
export function passkeyMiss(outcome: PasskeyMiss, w: AccountWords): Said | AuthErr | undefined {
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

/** The refusals that pass by themselves, or by another way. */
const WARNS: readonly (AuthCode | undefined)[] = [
  "auth_breach_check_unavailable",
  "auth_passkeys_unavailable",
  "auth_registration_closed",
  "auth_second_factor_unavailable",
  "auth_totp_disabled",
];

/** `w`'s sentence under `key`, when it holds one that names nothing. */
function sentence(w: AccountWords, key: string): string | undefined {
  const words = Object.hasOwn(w, key) ? w[key as keyof AccountWords] : undefined;
  return typeof words === "string" ? words : undefined;
}

/** The words for a refusal no screen words itself: those under its code and
 *  reason, else under its code. */
export function generic(r: AuthErr, w: AccountWords): Said {
  if (r.status === 0 && r.code !== "auth_cross_origin" && r.code !== "not_run") {
    return {
      tone: "danger",
      text: w[r.code === "redirect" ? "generic.redirect" : "generic.network"],
    };
  }
  const code = r.status === 0 ? (r.code as "auth_cross_origin" | undefined) : authCode(r);
  switch (code) {
    case "auth_ceremony_invalid":
      return { tone: "warning", text: w["passkey.ceremony-expired"] };
    case "auth_unknown_credential":
      return { tone: "warning", text: w["passkey.unknown-credential"] };
    case "auth_assertion_failed":
    case "auth_registration_failed":
      return { tone: "danger", text: w["passkey.verification-failed"] };
    case "rate_limited":
      return { tone: "warning", text: w["generic.later"] };
    case "auth_key_invalid":
      return { tone: "danger", text: w["generic.signInAgain"] };
    default:
      return {
        tone: WARNS.includes(code) ? "warning" : "danger",
        text:
          sentence(w, `${code ?? ""}.${authReason(r) ?? ""}`) ??
          sentence(w, code ?? "") ??
          w["generic.server"],
      };
  }
}

/** `generic`'s words for a refused re-read, after what the step that asked
 *  for it said, so the person still learns why the step went. */
export function genericAfter(said: Said | undefined, r: AuthErr, w: AccountWords): string {
  const why = generic(r, w).text;
  return said === undefined ? why : `${said.text} ${why}`;
}

/** The words of a single sign-on step-up or link that came back with
 *  `auth_error=code`, for the codes every such return can carry. */
export function failedReturn(code: AuthCode | undefined, w: AccountWords, provider: string): Said {
  switch (code) {
    case "auth_invalid_credentials":
      return { tone: "danger", text: w["oidc.otherAccount"](provider) };
    case "auth_forbidden":
      return { tone: "danger", text: w["oidc.refused"] };
    case "auth_oidc_unavailable":
      return { tone: "danger", text: w.auth_oidc_unavailable };
    case "auth_oidc_state_lost":
      return { tone: "warning", text: w.auth_oidc_state_lost(provider) };
    case "auth_second_factor_required":
      return { tone: "warning", text: w["oidc.noSecondFactor"](provider) };
    case "rate_limited":
      return { tone: "warning", text: w["generic.later"] };
    case "person_required":
      return { tone: "warning", text: w["oidc.sessionRequired"] };
    default:
      return { tone: "danger", text: w.auth_oidc_failed };
  }
}

/** `generic` for a screen the person reaches signed in, where
 *  `accounts_unavailable` is the app's, not sign-in's, and a refused
 *  credential is the session's. */
export function genericSignedIn(r: AuthErr, w: AccountWords): Said {
  switch (authCode(r)) {
    case "accounts_unavailable":
      return { tone: "danger", text: w["generic.unavailable"] };
    case "auth_invalid_credentials":
      return { tone: "danger", text: w["generic.signInAgain"] };
    default:
      return generic(r, w);
  }
}
