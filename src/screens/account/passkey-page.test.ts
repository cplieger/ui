import { afterEach, describe, expect, it, vi } from "vitest";

import { _resetForTest, passkeysWork, refusePasskeys } from "./passkey-page.js";

afterEach(() => {
  _resetForTest();
});

describe("passkeysWork", () => {
  it("holds on a secure page with PublicKeyCredential at a hostname", () => {
    expect(globalThis.isSecureContext).toBe(true);
    expect(typeof PublicKeyCredential).toBe("function");
    expect(passkeysWork()).toBe(true);
    expect(passkeysWork("localhost")).toBe(true);
    expect(passkeysWork("tracker.example")).toBe(true);
    expect(passkeysWork("10x.example")).toBe(true);
  });

  it("fails on a plain page", () => {
    vi.stubGlobal("isSecureContext", false);
    expect(passkeysWork("tracker.example")).toBe(false);
  });

  it("fails on a page with no PublicKeyCredential", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(passkeysWork("tracker.example")).toBe(false);
  });

  // WebAuthn Level 3 refuses an effective domain that is not a valid
  // domain: https://www.w3.org/TR/webauthn-3/#sctn-createCredential
  it.each(["192.168.1.10", "127.0.0.1", "[::1]", "[fd00::5]"])(
    "fails at the IP address %s",
    (host) => {
      expect(passkeysWork(host)).toBe(false);
    },
  );

  it("fails for the page's life once a ceremony is refused for the page", () => {
    refusePasskeys();
    expect(passkeysWork("tracker.example")).toBe(false);
    expect(passkeysWork()).toBe(false);
  });
});
