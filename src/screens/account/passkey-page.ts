/**
 * passkey-page.ts — whether this page can run a passkey ceremony, past
 * what `passkeySupport` already answers.
 * @module
 */

/** The ceremony an operation runs: an assertion, or a registration. */
export type PasskeyUse = "get" | "create";

type Page = Pick<URL, "protocol" | "hostname">;

export interface PolicyView {
  allowsFeature(feature: string): boolean;
  features(): string[];
}

let refused = false;
let page: { readonly at: Page; readonly policy: PolicyView | undefined } | undefined;
const retirers = new Set<() => void>();

/** Whether `hostname`, as `location.hostname` gives it, is an IP address:
 *  the URL parser writes IPv4 as four decimal parts and IPv6 in
 *  brackets. */
export function isIPHostname(hostname: string): boolean {
  return hostname.startsWith("[") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
}

/** Whether access can take `hostname` as a relying party's host: no IP,
 *  empty label or trailing dot, and one label only for `localhost`
 *  (access docs/webauthn.md, "The origin a ceremony expects"). */
function rpHost(hostname: string): boolean {
  const labels = hostname.split(".");
  return (
    !isIPHostname(hostname) &&
    !labels.includes("") &&
    (labels.length > 1 || hostname === "localhost")
  );
}

/** Whether this page can run a `use` ceremony once `passkeySupport`
 *  answers `webauthn`. The app needs HTTPS where WebAuthn itself admits
 *  `http://localhost`, and a policy that cannot be read is no refusal
 *  (https://www.w3.org/TR/webauthn-3/#sctn-permissions-policy). A browser's
 *  refusal is recorded by `noteRefusal`; Chromium's certificate refusal is
 *  a `NotAllowedError`, which access reads as a cancel. */
export function passkeysWork(use: PasskeyUse): boolean {
  const at = page?.at ?? globalThis.location;
  if (refused || at.protocol !== "https:" || !rpHost(at.hostname)) {
    return false;
  }
  const doc = globalThis.document as {
    readonly permissionsPolicy?: PolicyView;
    readonly featurePolicy?: PolicyView;
  };
  const policy = page === undefined ? (doc.permissionsPolicy ?? doc.featurePolicy) : page.policy;
  const feature = `publickey-credentials-${use}`;
  return policy?.features().includes(feature) !== true || policy.allowsFeature(feature);
}

/** Answers `outcome`, first marking the page for its life when the
 *  browser refused the ceremony for it (a `SecurityError`) and retiring
 *  every passkey control `whenRefused` holds. */
export function noteRefusal<T>(outcome: T): T {
  const failed = outcome as { readonly kind?: unknown; readonly error?: unknown } | null;
  if (!refused && failed?.kind === "failed" && failed.error === "SecurityError") {
    refused = true;
    const run = [...retirers];
    retirers.clear();
    for (const retire of run) {
      retire();
    }
  }
  return outcome;
}

/** Runs `retire` once when a ceremony is refused for the page, unless
 *  `signal` ends first. */
export function whenRefused(retire: () => void, signal?: AbortSignal): void {
  if (signal?.aborted === true) {
    return;
  }
  retirers.add(retire);
  signal?.addEventListener(
    "abort",
    () => {
      retirers.delete(retire);
    },
    { once: true },
  );
}

/** Test seam: clears the page's refusal mark and sets the address and
 *  policy it answers for, null for the test page's own. */
// deadset:ignore DS1102 -- test seam: the account tests reset the page's refusal mark and address between cases
export function _resetForTest(
  url: string | null = "https://localhost/",
  policy?: PolicyView,
): void {
  refused = false;
  retirers.clear();
  page = url === null ? undefined : { at: new URL(url), policy };
}
