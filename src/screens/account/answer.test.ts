import { afterEach, describe, expect, it, vi } from "vitest";

import { failedReturn, generic, genericSignedIn, needsSecure, retryAfter } from "./answer.js";
import { plainPage, refuse } from "./test-helpers/fake.js";
import { defaultAccountWords } from "./words.js";

const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const waited = (value: string): Refusal =>
  refuse(429, "rate_limited", undefined, { "Retry-After": value });

type Refusal = ReturnType<typeof refuse>;

describe("retryAfter", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["delay-seconds", "42", 42],
    ["two minutes of delay-seconds", "120", 120],
    ["zero seconds", "0", 0],
    ["an IMF-fixdate, rounded up to the second", "Wed, 16 Dec 2026 12:00:41 GMT", 41],
    ["an RFC 850 date", "Wednesday, 16-Dec-26 12:01:00 GMT", 60],
    ["an asctime date", "Wed Dec 16 12:28:00 2026", 1680],
    ["a past date", "Wed, 16 Dec 2026 11:00:00 GMT", 0],
  ])("reads %s as the server's stated wait, uncapped", (_name, value, seconds) => {
    expect(retryAfter(waited(value), NOW)).toBe(seconds);
  });

  it("rounds a part second up, so the countdown never ends early", () => {
    expect(retryAfter(waited("Wed, 16 Dec 2026 12:00:01 GMT"), NOW - 250)).toBe(2);
  });

  it("counts a date from the page's clock when given none", () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    expect(retryAfter(waited("Wed, 16 Dec 2026 12:01:30 GMT"))).toBe(90);
  });

  it.each([
    ["an ISO date", "2026-12-16T12:05:00Z"],
    ["a date with no time", "2026-12-16"],
    ["a date in a local zone", "Wed, 16 Dec 2026 13:05:00 +0100"],
    ["a negative number", "-5"],
    ["words", "soon"],
  ])("gives no wait for %s, which RFC 9110 does not define", (_name, value) => {
    expect(retryAfter(waited(value), NOW)).toBeUndefined();
  });

  it("gives no wait without the header", () => {
    expect(retryAfter(refuse(429, "rate_limited"), NOW)).toBeUndefined();
  });
});

describe("generic", () => {
  // The answers no screen words itself, by access's code and reason.
  it.each([
    ["auth_forbidden", "owner_target", "Only an owner can change an owner."],
    [
      "auth_forbidden",
      "owner_rights",
      "An owner has every permission. Remove them as an owner first.",
    ],
    ["auth_forbidden", "admin_target", "Only an owner can change somebody who manages people."],
    ["auth_forbidden", "key_retiring", "This is not allowed."],
    ["auth_username_invalid", "not_an_address", "Use a mail address, such as ada@home."],
    ["auth_username_invalid", "too_long", "That is too long. Use a shorter one."],
    [
      "invalid_body",
      "label_disallowed_character",
      "Some characters cannot be used in a name, such as emoji made of several symbols.",
    ],
    [
      "invalid_body",
      "display_name_disallowed_character",
      "Some characters cannot be used in a name, such as emoji made of several symbols.",
    ],
    [
      "auth_cross_origin",
      undefined,
      "The app does not take requests from this address. Open it at its usual address, or ask its admin.",
    ],
    ["body_too_large", undefined, "That was too long to send. Shorten it and try again."],
    [
      "auth_passkeys_unavailable",
      undefined,
      "Passkeys are turned off in this app. Use another way.",
    ],
    ["internal_error", undefined, "The server could not do this. Try again in a moment."],
    ["constructor", undefined, "The server could not do this. Try again in a moment."],
  ])("words %s %s", (code, reason, words) => {
    expect(generic(refuse(403, code, reason), defaultAccountWords).text).toBe(words);
  });

  it("words what access's client refused itself, before it sent anything", () => {
    const here = { ...plainPage, code: "auth_cross_origin" };
    expect(generic(here, defaultAccountWords).text).toBe(
      "The app does not take requests from this address. Open it at its usual address, or ask its admin.",
    );
  });
});

describe("generic: a notice's tone", () => {
  it.each([
    "auth_breach_check_unavailable",
    "auth_passkeys_unavailable",
    "auth_registration_closed",
    "auth_second_factor_unavailable",
    "auth_totp_disabled",
    "auth_ceremony_invalid",
    "auth_unknown_credential",
    "rate_limited",
  ])("only warns of %s, which passes by itself or by another way", (code) => {
    expect(generic(refuse(403, code), defaultAccountWords).tone).toBe("warning");
  });

  it.each([
    ["auth_unknown_credential", "passkey.unknown-credential"],
    ["auth_ceremony_invalid", "passkey.ceremony-expired"],
    ["auth_assertion_failed", "passkey.verification-failed"],
    ["auth_registration_failed", "passkey.verification-failed"],
  ] as const)("words %s as the passkey step's own miss", (code, key) => {
    expect(generic(refuse(401, code), defaultAccountWords).text).toBe(defaultAccountWords[key]);
  });
});

it("tells a page whose transport sent a refused key to sign in again, before the app and in it", () => {
  const r = refuse(401, "auth_key_invalid");
  const words = "Your sign-in did not check out. Sign in again, then try once more.";
  expect(generic(r, defaultAccountWords)).toEqual({ tone: "danger", text: words });
  expect(genericSignedIn(r, defaultAccountWords)).toEqual({ tone: "danger", text: words });
});

describe("failedReturn", () => {
  it.each([
    [
      "auth_invalid_credentials",
      "danger",
      "Authelia signed in a different account from the one linked to yours. Sign out of Authelia, then try again.",
    ],
    ["auth_forbidden", "danger", "This app did not accept this sign-in. Ask an administrator."],
    [
      "auth_oidc_unavailable",
      "danger",
      "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
    ],
    [
      "auth_oidc_state_lost",
      "warning",
      "Your sign-in with Authelia expired, or it began in another browser. Start again.",
    ],
    [
      "auth_second_factor_required",
      "warning",
      "Authelia did not report a second factor for this sign-in, and this app requires one. Try again, and use your second factor at Authelia.",
    ],
    ["rate_limited", "warning", "Too many attempts. Try again in a moment."],
    [
      "person_required",
      "warning",
      "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again.",
    ],
    [
      "auth_oidc_failed",
      "danger",
      "Single sign-on did not finish. Try again, or sign in another way.",
    ],
    [undefined, "danger", "Single sign-on did not finish. Try again, or sign in another way."],
  ] as const)("words a return that failed with %s", (code, tone, text) => {
    expect(failedReturn(code, defaultAccountWords, "Authelia")).toEqual({ tone, text });
  });
});

describe("genericSignedIn", () => {
  it.each([
    ["accounts_unavailable", "The app cannot do this right now. Try again in a few seconds."],
    ["auth_invalid_credentials", defaultAccountWords["generic.signInAgain"]],
    ["auth_key_invalid", defaultAccountWords["generic.signInAgain"]],
    ["auth_busy", "The server is busy. Try again in a moment."],
  ])("words %s for a person who is signed in", (code, words) => {
    expect(genericSignedIn(refuse(401, code), defaultAccountWords).text).toBe(words);
  });
});

describe("needsSecure", () => {
  it("knows the server's refusal and the client's own, and no other", () => {
    expect(needsSecure(refuse(403, "auth_https_required"))).toBe(true);
    expect(needsSecure(plainPage)).toBe(true);
    expect(needsSecure(refuse(403, "auth_forbidden"))).toBe(false);
  });
});
