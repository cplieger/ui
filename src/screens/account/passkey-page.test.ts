import { afterEach, describe, expect, it } from "vitest";

import {
  _resetForTest,
  isIPHostname,
  noteRefusal,
  passkeysWork,
  whenRefused,
  type PolicyView,
} from "./passkey-page.js";

const REFUSED = { kind: "failed", error: "SecurityError" } as const;

afterEach(() => {
  _resetForTest();
});

const policy = (denied: readonly string[]): PolicyView => ({
  features: () => ["publickey-credentials-get", "publickey-credentials-create"],
  allowsFeature: (f) => !denied.includes(f),
});

describe("passkeysWork", () => {
  it.each([
    "https://localhost/",
    "https://tracker.example/",
    "https://10x.example:8443/",
    "https://app.localhost/",
    "https://xn--bcher-kva.example/",
    "https://B%C3%BCcher.example/",
  ])("holds at %s", (url) => {
    _resetForTest(url);
    expect(passkeysWork("get")).toBe(true);
    expect(passkeysWork("create")).toBe(true);
  });

  it.each([
    "http://localhost/",
    "http://localhost:8080/",
    "http://tracker.example/",
    "https://192.168.1.10:8443/",
    "https://127.1/",
    "https://3232235786/",
    "https://192.168.1.10./",
    "https://[::1]/",
    "https://[::ffff:1.2.3.4]/",
    "https://nas/",
    "https://nas.example./",
  ])("fails at %s", (url) => {
    _resetForTest(url);
    expect(passkeysWork("get")).toBe(false);
    expect(passkeysWork("create")).toBe(false);
  });

  it("fails on the test page itself, served over plain HTTP", () => {
    _resetForTest(null);
    expect(globalThis.location.protocol).toBe("http:");
    expect(passkeysWork("get")).toBe(false);
  });

  it("fails only the operation the page's policy denies", () => {
    _resetForTest("https://tracker.example/", policy(["publickey-credentials-create"]));
    expect(passkeysWork("get")).toBe(true);
    expect(passkeysWork("create")).toBe(false);
  });

  it("holds when the policy does not know the feature", () => {
    _resetForTest("https://tracker.example/", {
      features: () => [],
      allowsFeature: () => false,
    });
    expect(passkeysWork("get")).toBe(true);
  });

  it("fails for the page's life once a ceremony is refused for the page", () => {
    expect(noteRefusal(REFUSED)).toBe(REFUSED);
    expect(passkeysWork("get")).toBe(false);
    expect(passkeysWork("create")).toBe(false);
  });

  it.each([
    { kind: "failed", error: "NotAllowedError" },
    { kind: "cancelled" },
    { kind: "failed", error: { ok: false, status: 403, error: "SecurityError" } },
    null,
  ])("holds after %j", (outcome) => {
    noteRefusal(outcome);
    expect(passkeysWork("get")).toBe(true);
  });
});

describe("whenRefused", () => {
  it("retires each held control once, on the refusal", () => {
    let runs = 0;
    whenRefused(() => {
      runs += 1;
    });
    noteRefusal({ kind: "cancelled" });
    expect(runs).toBe(0);
    noteRefusal(REFUSED);
    noteRefusal(REFUSED);
    expect(runs).toBe(1);
  });

  it("drops a control whose signal ended", () => {
    let runs = 0;
    const life = new AbortController();
    whenRefused(() => {
      runs += 1;
    }, life.signal);
    life.abort();
    noteRefusal(REFUSED);
    expect(runs).toBe(0);
  });
});

describe("isIPHostname", () => {
  it.each(["https://192.168.1.10/", "https://0x7f.1/", "https://[fd00::5]/"])(
    "is true for %s",
    (url) => {
      expect(isIPHostname(new URL(url).hostname)).toBe(true);
    },
  );

  it.each(["https://10x.example/", "https://localhost/", "https://1.2.3.4.example/"])(
    "is false for %s",
    (url) => {
      expect(isIPHostname(new URL(url).hostname)).toBe(false);
    },
  );
});
