import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { send, Withheld, type Gate, type Route } from "./send.js";
import { stepUp } from "./step-up.js";
import { everyMethod, Fake, ok, plainLocalhost, refuse } from "./test-helpers/fake.js";
import { button, dialogOf, field, useScreen } from "./test-helpers/security.js";
import { defaultAccountWords } from "./words.js";

useScreen();

let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
});

const TEMPORARY = "abcd-efgh-ijkl-mnop";

/** Serves this test's page over HTTPS or plain HTTP, as `isSecureContext`
 *  reads it: vitest's own page, on localhost, reads as secure. */
const served = (secure: boolean): void => {
  vi.stubGlobal("isSecureContext", secure);
};

/** A client whose every method answers ok and counts its calls. */
function counting(): { readonly client: Record<string, unknown>; readonly calls: string[] } {
  const calls: string[] = [];
  const client = new Proxy(
    {},
    {
      get:
        (_t, prop) =>
        (...args: unknown[]) => {
          calls.push(`${String(prop)}(${JSON.stringify(args)})`);
          return Promise.resolve({ ok: true, data: undefined });
        },
    },
  );
  return { client, calls };
}

const ordinary = { username: "mika", password: "lantern harbour" };
/** Every route with a request access's client takes. */
const cases: readonly (readonly [Route, unknown])[] = [
  ["sign-in", ordinary],
  ["temporary-sign-in", { username: "mika", password: TEMPORARY }],
  ["step-up-password", { password: "lantern harbour" }],
  ["step-up-code", ["123456"]],
  ["step-up-passkey", ["c", {}]],
  ["set-password", { current_password: "x", password: "lantern harbour" }],
  ["remove-password", { current_password: "x" }],
  ["set-credential", { ticket: "t", password: "p" }],
  ["recovery-code", { ticket: "t", code: "ABCD-EFGH-IJKL-MNOP" }],
  ["admin-link", { attempt: "a1", username: "mika", temporary_password: TEMPORARY }],
  ["invite-accept", { token: "t", username: "mika", password: "p" }],
  ["invite-oidc", { token: "t" }],
  ["register", ordinary],
  ["setup", { username: "mika", password: "p" }],
  ["pending-code", { ticket: "t", code: "123456" }],
  ["pending-totp-begin", { ticket: "t" }],
  ["pending-totp-finish", { ticket: "t", code: "123456" }],
];

/** The client method each route must call, from access's client API. */
const CALLS: Readonly<Record<Route, string>> = {
  "sign-in": "loginPassword",
  "temporary-sign-in": "loginPassword",
  "step-up-password": "stepUpPassword",
  "step-up-code": "stepUpCode",
  "step-up-passkey": "stepUpPasskeyFinish",
  "set-password": "setPassword",
  "remove-password": "removePassword",
  "set-credential": "loginSetPassword",
  "recovery-code": "loginRecoveryCode",
  "admin-link": "oidcLinkByAdmin",
  "invite-accept": "inviteAcceptPassword",
  "invite-oidc": "inviteAcceptOIDC",
  register: "registerPassword",
  setup: "setupPassword",
  "pending-code": "loginCode",
  "pending-totp-begin": "pendingTOTPBegin",
  "pending-totp-finish": "pendingTOTPFinish",
};

/** The arguments access's client takes for `route`'s request. */
function argsOf(route: Route, request: unknown): readonly unknown[] {
  const q = request as Readonly<Record<string, unknown>>;
  switch (route) {
    case "set-credential":
      return [q["ticket"], q["password"]];
    case "recovery-code":
    case "pending-code":
    case "pending-totp-finish":
      return [q["ticket"], q["code"]];
    case "step-up-code":
    case "step-up-passkey":
      return request as readonly unknown[];
    default:
      return [request];
  }
}

describe("send", () => {
  it.each(cases)(
    "sends %s from an HTTPS page as access's client takes it",
    async (route, request) => {
      served(true);
      const { client, calls } = counting();
      const work = send({}, route, client as never, request as never);
      await expect(work()).resolves.toEqual({ ok: true, data: undefined });
      expect(calls).toEqual([`${CALLS[route]}(${JSON.stringify(argsOf(route, request))})`]);
    },
  );

  it.each(cases)(
    "sends no %s from a plain HTTP page, and says why once",
    async (route, request) => {
      served(false);
      const { client, calls } = counting();
      const told: string[] = [];
      const gate: Gate = {
        withheld: (why) => {
          told.push(why);
        },
      };
      await expect(send(gate, route, client as never, request as never)()).rejects.toEqual(
        new Withheld("https"),
      );
      expect(calls).toEqual([]);
      expect(told).toEqual(["https"]);
    },
  );

  it.each(cases)(
    "sends no %s from an http://localhost page, a secure context on plain HTTP",
    async (route, request) => {
      plainLocalhost();
      const { client, calls } = counting();
      await expect(send({}, route, client as never, request as never)()).rejects.toEqual(
        new Withheld("https"),
      );
      expect(calls).toEqual([]);
    },
  );

  it.each(cases)("sends no %s once its flow ended", async (route, request) => {
    served(true);
    const { client, calls } = counting();
    const flow = new AbortController();
    const work = send({ signal: flow.signal }, route, client as never, request as never);
    flow.abort();
    await expect(work()).rejects.toEqual(new Withheld("ended"));
    expect(calls).toEqual([]);
  });
});

const recent = refuse(403, "auth_recent_auth_required");
describe("a step-up on the page's transport", () => {
  it("runs nothing from a plain HTTP page, and says HTTPS is needed", async () => {
    served(false);
    const fake = new Fake();
    let n = 0;
    const answer = stepUp(() => Promise.resolve(++n === 1 ? recent : ok("revoked")), {
      client: fake.client,
      access: fake.access(),
      reason: "Revoking a key needs a recent sign-in.",
      state: everyMethod,
      navigate: () => undefined,
      signal: life.signal,
    });
    const got = await answer;
    expect(got.kind === "failed" ? [got.words, got.refusal?.code] : got).toEqual([
      defaultAccountWords["stepUp.https"],
      "auth_https_required",
    ]);
    expect([fake.named("me"), fake.named("stepUpPassword"), n]).toEqual([[], [], 0]);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("sends the password from an HTTPS page", async () => {
    served(true);
    const fake = new Fake();
    let n = 0;
    const answer = stepUp(() => Promise.resolve(++n === 1 ? recent : ok("revoked")), {
      client: fake.client,
      access: fake.access(),
      reason: "Revoking a key needs a recent sign-in.",
      state: everyMethod,
      navigate: () => undefined,
      signal: life.signal,
    });
    const up = await dialogOf("Confirm it is you");
    await userEvent.fill(field(up, "password"), TEMPORARY);
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(fake.named("stepUpPassword")).toHaveLength(1);
    });
    life.abort();
    await answer;
  });
});
