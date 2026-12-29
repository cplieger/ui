/**
 * passkey-page.ts — whether this page may run a passkey ceremony, past
 * what the server offers and `passkeySupport` answers.
 * @module
 */

/** The ceremony an operation runs: an assertion, or a registration. */
export type PasskeyUse = "get" | "create";

interface PolicyView {
  allowsFeature(feature: string): boolean;
  features(): string[];
}

let refused = false;
const retirers = new Set<() => void>();

/** Whether this page may run a `use` ceremony. Where one works at all is
 *  the server's to say (`state()`, `methods`, `step_up`) and
 *  `passkeySupport`'s; this adds a refusal `noteRefusal` recorded and the
 *  page's own permissions policy, where a browser tells it
 *  (https://www.w3.org/TR/webauthn-3/#sctn-permissions-policy). */
export function passkeysWork(use: PasskeyUse): boolean {
  const doc = document as {
    readonly permissionsPolicy?: PolicyView;
    readonly featurePolicy?: PolicyView;
  };
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  const feature = `publickey-credentials-${use}`;
  return (
    !refused && (policy?.features().includes(feature) !== true || policy.allowsFeature(feature))
  );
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

/** Test seam: clears the page's refusal mark. */
// deadset:ignore DS1102 -- test seam: the account tests reset the page's refusal mark between cases
export function _resetForTest(): void {
  refused = false;
  retirers.clear();
}
