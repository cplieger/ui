import { afterEach, describe, expect, it } from "vitest";

import { _resetForTest, passkeysWork, refusePasskeys } from "./passkey-page.js";

afterEach(() => {
  _resetForTest();
});

describe("passkeysWork", () => {
  it("holds at a hostname", () => {
    expect(passkeysWork()).toBe(true);
    expect(passkeysWork("localhost")).toBe(true);
    expect(passkeysWork("tracker.example")).toBe(true);
    expect(passkeysWork("10x.example")).toBe(true);
  });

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
