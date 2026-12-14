/**
 * gate.ts — what the renderer writes for a destination `@cplieger/ui/link`
 * admitted, the withhold rule, and the `payloadShaped` heuristic it applies
 * by default.
 * @module
 */

import type { Gated } from "../link/link.js";

/**
 * The attribute value for an admitted destination: the gate's own
 * serialization, or a relative destination's own text when the document's
 * base resolves that text to the same URL, so the browser follows what the
 * gate checked either way.
 */
export function written(gated: Gated, documentBase: URL): string {
  if (gated.relative && URL.parse(gated.text, documentBase)?.href === gated.url.href) {
    return gated.text;
  }
  return gated.url.href;
}

function beforeHash(href: string): string {
  const at = href.indexOf("#");
  return at < 0 ? href : href.slice(0, at);
}

/**
 * Whether following a destination stays in `page`'s document: it carries a
 * fragment, `#` alone included, and is `page` once fragments are set aside
 * (the HTML Standard's fragment navigation).
 */
export function fragmentOnly(gated: Gated, page: URL): boolean {
  const href = gated.url.href;
  return href.includes("#") && beforeHash(href) === beforeHash(page.href);
}

/**
 * Whether `withhold` keeps a link's `href` off the page. It judges only a
 * destination that leaves the page's origin: never a relative one, never
 * `mailto:`.
 */
export function withheld(
  gated: Gated,
  withhold: false | ((url: URL) => boolean),
  pageOrigin: string,
): boolean {
  if (withhold === false || gated.relative || gated.url.protocol === "mailto:") {
    return false;
  }
  return gated.url.origin !== pageOrigin && withhold(gated.url);
}

const LONG_TAIL = 200;
const PERCENT_RUN = /%[0-9a-f]{2}(?:%[0-9a-f]{2}){20,}/i;
const CREDENTIAL =
  /(?:(?:AKIA|ASIA)[A-Z0-9]{16}|(?:ssh-rsa|ssh-ed25519)[\s+%]|BEGIN[\s+%](?:RSA|DSA|EC|OPENSSH)[\s+%]PRIVATE[\s+%]KEY|xox[bpas]-[0-9a-zA-Z-]+|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})/i;
// `=` counts only as trailing padding, so `name=` and a short id do not fuse into one run.
const BASE64_RUN = /[A-Za-z0-9+/]{40,}={0,2}|[A-Za-z0-9+/]{39}=|[A-Za-z0-9+/]{38}==/;
// Encoded data in a DNS label is a run of letters and digits; a long word has no digit.
const DATA_LABEL = /^(?=.*\d)(?=.*[a-z])[a-z0-9]{32,}$/i;
const LONG_HOST = 100;

function payloadText(text: string): boolean {
  return (
    text.length >= LONG_TAIL ||
    PERCENT_RUN.test(text) ||
    CREDENTIAL.test(text) ||
    BASE64_RUN.test(text)
  );
}

/**
 * The exfiltration heuristic `withhold` applies by default: whether the
 * query and fragment, or the user info, carry 200 characters, 21 percent
 * escapes in a row, a 40-character base64 run or a credential marker, or the
 * host has a 32-character label of letters and digits holding a digit, a
 * credential marker or over 100 characters. The path is not read: commit
 * hashes and long paths are ordinary there. Outside the safety contract.
 */
export function payloadShaped(url: URL): boolean {
  const tail = (url.search + url.hash).slice(1);
  const userinfo = url.username + url.password;
  const host = url.hostname;
  return (
    payloadText(tail) ||
    payloadText(userinfo) ||
    host.length > LONG_HOST ||
    CREDENTIAL.test(host) ||
    host.split(".").some((label) => DATA_LABEL.test(label))
  );
}
