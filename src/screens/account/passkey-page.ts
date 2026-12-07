/**
 * passkey-page.ts — whether this page can run a passkey ceremony at all.
 * @module
 */

let refused = false;

/** Whether this page can run a passkey ceremony; `host` is the page's
 *  hostname. WebAuthn refuses an IP-address host in every engine
 *  (https://www.w3.org/TR/webauthn-3/#sctn-createCredential, "valid
 *  domain"), and `location.hostname` gives an IPv4 host in dotted form
 *  and an IPv6 host in brackets. A certificate error shows only as a
 *  ceremony's refusal, which `refusePasskeys` records. */
export function passkeysWork(host = globalThis.location.hostname): boolean {
  return (
    !refused &&
    globalThis.isSecureContext &&
    typeof PublicKeyCredential !== "undefined" &&
    !host.startsWith("[") &&
    !/^\d+\.\d+\.\d+\.\d+$/.test(host)
  );
}

/** Marks this page as one a browser refused a ceremony on, for its life. */
export function refusePasskeys(): void {
  refused = true;
}

// deadset:ignore DS1004 -- test seam: the page's refusal mark
export function _resetForTest(): void {
  refused = false;
}
