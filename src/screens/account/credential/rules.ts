/**
 * Each route's rule: why the state the runner sees keeps a request home.
 * @module
 */

import { passwordNeedsHttps, passwordSendable, ssoOffered, type Policy } from "../screen.js";
import type { Route, RequestOf } from "./raw.js";

/** Why the state keeps a call home: the transport no longer lets its
 *  credential cross, the value reads as a temporary password on a plain
 *  request that forbids one, or the state no longer offers it. */
export type Refusal = "https" | "temporary" | "changed";

/** How a rule reads what the state alone cannot tell. */
export interface Reading {
  /** `@cplieger/access`'s `looksLikeTemporaryPassword`. */
  readonly recognise?: (value: string) => boolean;
  /** True when this page is served over plain HTTP. Default: reads
   *  `location.protocol`. */
  readonly plain?: () => boolean;
}

/** A plain request that refuses a temporary password and `value` reads as
 *  one, or there is nothing to tell whether it does. */
function looksTemporary(r: Reading, p: Policy, value: string): boolean {
  if (p.kind !== "valid" || p.state.secure || p.state.temporary_password_https_only !== true) {
    return false;
  }
  return r.recognise === undefined || r.recognise(value);
}

/** Why `route` may not send `q` on the state `p`, or undefined. */
export function refusal<R extends Route>(
  r: Reading,
  route: R,
  p: Policy,
  q: RequestOf<R>,
): Refusal | undefined {
  const s = p.kind === "valid" ? p.state : undefined;
  const ordinary = (): "https" | undefined =>
    s !== undefined && passwordSendable(s, "ordinary") ? undefined : "https";
  const password = (q as { readonly password?: string }).password ?? "";
  switch (route) {
    case "sign-in":
      return ordinary() ?? (looksTemporary(r, p, password) ? "temporary" : undefined);
    case "step-up-password":
      if (p.kind === "omitted") {
        // No state says nothing of the transport, so the server decides,
        // except for a value the recogniser reads as temporary on plain HTTP.
        const plain = r.plain?.() ?? location.protocol === "http:";
        return plain && r.recognise?.(password) === true ? "temporary" : undefined;
      }
      return ordinary() ?? (looksTemporary(r, p, password) ? "temporary" : undefined);
    case "fresh-sign-in":
      if (s === undefined || passwordNeedsHttps(s)) {
        return "https";
      }
      if (!s.password_login) {
        return "changed";
      }
      return looksTemporary(r, p, password) ? "temporary" : undefined;
    case "temporary-sign-in":
    case "admin-link":
      return s !== undefined && passwordSendable(s, "temporary") ? undefined : "https";
    case "set-password":
    case "remove-password":
    case "set-credential":
      return ordinary();
    case "invite-accept":
      return s?.secure === true ? undefined : "https";
    case "invite-oidc":
      return s !== undefined && ssoOffered(s) ? undefined : "changed";
    case "setup":
      if (s === undefined) {
        return "https";
      }
      if (!s.setup_required) {
        return "changed";
      }
      return !s.secure &&
        (s.https_required.includes("setup") || s.https_required.includes("password"))
        ? "https"
        : undefined;
    default:
      return undefined;
  }
}
