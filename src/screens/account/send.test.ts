import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type { StateResponse } from "./client.js";
import { ingest } from "./screen.js";
import { send, Withheld, type Gate, type Route } from "./send.js";
import { stepUp } from "./step-up.js";
import { everyMethod, Fake, ok, refuse } from "./test-helpers/fake.js";
import { button, dialogOf, field, useScreen } from "./test-helpers/security.js";
import { defaultAccountWords } from "./words.js";

useScreen();

let life = new AbortController();
afterEach(() => {
  life.abort();
  life = new AbortController();
});

const SECURE: StateResponse = {
  setup_required: true,
  password_login: true,
  passkeys: true,
  secure: true,
  https_required: [],
};
/** Plain HTTP where access refuses every password. */
const STRICT: StateResponse = { ...SECURE, secure: false, https_required: ["password", "setup"] };
/** Plain HTTP that lets an ordinary password cross, never a temporary one. */
const FLAGGED: StateResponse = {
  ...SECURE,
  secure: false,
  https_required: [],
  temporary_password_https_only: true,
};
/** Plain HTTP with no restriction: an invite is still refused. */
const OPEN: StateResponse = { ...SECURE, secure: false, https_required: [] };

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

const recognise = (v: string): boolean => /^[a-z]{4}(?:-[a-z]{4}){3}$/.test(v);

interface Case {
  readonly route: Route;
  readonly request: unknown;
  /** A drawn state that lets the call go from a plain page, and one that
   *  forbids it. */
  readonly allows: StateResponse | undefined;
  readonly forbids: StateResponse;
}

const ordinary = { username: "mika", password: "lantern harbour" };
const cases: readonly Case[] = [
  { route: "sign-in", request: ordinary, allows: SECURE, forbids: STRICT },
  {
    route: "sign-in",
    request: { username: "mika", password: TEMPORARY },
    allows: SECURE,
    forbids: FLAGGED,
  },
  { route: "temporary-sign-in", request: ordinary, allows: SECURE, forbids: FLAGGED },
  { route: "fresh-sign-in", request: ordinary, allows: SECURE, forbids: STRICT },
  {
    route: "fresh-sign-in",
    request: { username: "mika", password: TEMPORARY },
    allows: SECURE,
    forbids: FLAGGED,
  },
  {
    route: "step-up-password",
    request: { password: "lantern harbour" },
    allows: undefined,
    forbids: STRICT,
  },
  { route: "step-up-password", request: { password: TEMPORARY }, allows: SECURE, forbids: FLAGGED },
  {
    route: "set-password",
    request: { password: "lantern harbour" },
    allows: FLAGGED,
    forbids: STRICT,
  },
  { route: "remove-password", request: { current_password: "x" }, allows: SECURE, forbids: STRICT },
  {
    route: "set-credential",
    request: { ticket: "t", password: "p" },
    allows: SECURE,
    forbids: STRICT,
  },
  {
    route: "admin-link",
    request: { username: "mika", temporary_password: TEMPORARY },
    allows: SECURE,
    forbids: FLAGGED,
  },
  {
    route: "invite-accept",
    request: { token: "t", username: "mika", password: "p" },
    allows: SECURE,
    forbids: OPEN,
  },
  { route: "setup", request: { username: "mika", password: "p" }, allows: SECURE, forbids: STRICT },
];

/** The client method each route must call, from access's client API. */
const CALLS: Readonly<Record<Route, string>> = {
  "sign-in": "loginPassword",
  "temporary-sign-in": "loginPassword",
  "fresh-sign-in": "loginPassword",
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
  setup: "setupPassword",
  "pending-code": "loginCode",
  "pending-totp-begin": "pendingTOTPBegin",
  "pending-totp-finish": "pendingTOTPFinish",
};

/** The routes that carry no password: no state holds them, so a plain page
 *  sends them on any state. */
const CODES: readonly (readonly [Route, unknown])[] = [
  ["invite-oidc", { token: "t" }],
  ["pending-code", { ticket: "t", code: "123456" }],
  ["pending-totp-begin", { ticket: "t" }],
  ["pending-totp-finish", { ticket: "t", code: "123456" }],
];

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
    "sends $route from an HTTPS page whatever its drawn state says",
    async ({ route, request, forbids }) => {
      served(true);
      const { client, calls } = counting();
      const work = send(
        { policy: ingest(forbids), recognise },
        route,
        client as never,
        request as never,
      );
      await expect(work()).resolves.toEqual({ ok: true, data: undefined });
      expect(calls).toEqual([`${CALLS[route]}(${JSON.stringify(argsOf(route, request))})`]);
    },
  );

  it.each(cases.filter((c) => c.route !== "invite-accept"))(
    "sends $route from a plain page whose drawn state allows it",
    async ({ route, request, allows }) => {
      served(false);
      const { client, calls } = counting();
      const work = send(
        { policy: ingest(allows), recognise },
        route,
        client as never,
        request as never,
      );
      await expect(work()).resolves.toEqual({ ok: true, data: undefined });
      expect(calls).toEqual([`${CALLS[route]}(${JSON.stringify(argsOf(route, request))})`]);
    },
  );

  it.each(CODES)(
    "sends %s from a plain page as access's client takes it",
    async (route, request) => {
      served(false);
      const { client, calls } = counting();
      const work = send({ policy: ingest(STRICT) }, route, client as never, request as never);
      await expect(work()).resolves.toEqual({ ok: true, data: undefined });
      expect(calls).toEqual([`${CALLS[route]}(${JSON.stringify(argsOf(route, request))})`]);
    },
  );

  it.each(cases)(
    "sends no $route from a plain page whose drawn state forbids it",
    async ({ route, request, forbids }) => {
      served(false);
      const { client, calls } = counting();
      const told: string[] = [];
      const gate: Gate = {
        policy: ingest(forbids),
        recognise,
        withheld: (why) => {
          told.push(why);
        },
      };
      await expect(send(gate, route, client as never, request as never)()).rejects.toBeInstanceOf(
        Withheld,
      );
      expect(calls).toEqual([]);
      expect(told).toHaveLength(1);
    },
  );

  it.each(cases.filter((c) => c.forbids === STRICT || c.route === "invite-accept"))(
    "sends no $route from a plain page whose state reads its requests as secure",
    async ({ route, request, forbids }) => {
      served(false);
      const { client, calls } = counting();
      const work = send(
        { policy: ingest({ ...forbids, secure: true }), recognise },
        route,
        client as never,
        request as never,
      );
      await expect(work()).rejects.toEqual(new Withheld("https"));
      expect(calls).toEqual([]);
    },
  );

  it.each(["sign-in", "step-up-password", "fresh-sign-in"] as const)(
    "sends no %s password on flagged plain HTTP when nothing can tell a temporary one",
    async (route) => {
      served(false);
      const { client, calls } = counting();
      const work = send({ policy: ingest(FLAGGED) }, route, client as never, ordinary as never);
      await expect(work()).rejects.toEqual(new Withheld("temporary"));
      expect(calls).toEqual([]);
    },
  );

  it.each(["recovery-code", "step-up-code", "step-up-passkey", "sign-in"] as const)(
    "sends no %s once its flow ended",
    async (route) => {
      const { client, calls } = counting();
      const flow = new AbortController();
      const work = send(
        { policy: ingest(SECURE), signal: flow.signal },
        route,
        client as never,
        (route === "step-up-code"
          ? ["123456"]
          : route === "step-up-passkey"
            ? ["c", {}]
            : ordinary) as never,
      );
      flow.abort();
      await expect(work()).rejects.toEqual(new Withheld("ended"));
      expect(calls).toEqual([]);
    },
  );

  it.each([
    { recognised: true, plain: true, sent: 0 },
    { recognised: false, plain: true, sent: 1 },
    { recognised: true, plain: false, sent: 1 },
  ])(
    "with no state, a step-up password recognised $recognised on plain $plain is sent $sent times",
    async ({ recognised, plain, sent }) => {
      served(!plain);
      const { client, calls } = counting();
      const work = send(
        { policy: ingest(undefined), recognise: () => recognised },
        "step-up-password",
        client as never,
        { password: TEMPORARY },
      );
      if (sent === 0) {
        await expect(work()).rejects.toEqual(new Withheld("temporary"));
      } else {
        await expect(work()).resolves.toEqual({ ok: true, data: undefined });
      }
      expect(calls).toHaveLength(sent);
    },
  );

  it.each([
    { route: "set-password", field: "current_password", request: { password: "lantern harbour" } },
    { route: "set-password", field: "password", request: { current_password: "lantern harbour" } },
    { route: "remove-password", field: "current_password", request: {} },
    { route: "set-credential", field: "password", request: { ticket: "t" } },
    { route: "setup", field: "password", request: { username: "mika" } },
  ] as const)(
    "sends no temporary-looking $field on $route from flagged plain HTTP",
    async ({ route, field, request }) => {
      served(false);
      for (const recogniser of [recognise, undefined]) {
        const { client, calls } = counting();
        const sent = { ...request, [field]: TEMPORARY };
        const gate: Gate = {
          policy: ingest(FLAGGED),
          ...(recogniser === undefined ? {} : { recognise: recogniser }),
        };
        await expect(send(gate, route, client as never, sent as never)()).rejects.toEqual(
          new Withheld("temporary"),
        );
        expect(calls).toEqual([]);
      }
      const { client, calls } = counting();
      const plain = { ...request, [field]: "lantern harbour" };
      await send({ policy: ingest(FLAGGED), recognise }, route, client as never, plain as never)();
      expect(calls).toHaveLength(1);
    },
  );

  it("sends no password from an invalid state on a plain page", async () => {
    served(false);
    const { client, calls } = counting();
    const work = send({ policy: ingest(null), recognise }, "step-up-password", client as never, {
      password: "lantern harbour",
    });
    await expect(work()).rejects.toEqual(new Withheld("https"));
    expect(calls).toEqual([]);
  });
});

const recent = refuse(403, "auth_recent_auth_required");
/** Lets every queued continuation run before calls are counted. */
const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

describe("a step-up's password on the page's transport", () => {
  it("a step-up sends no temporary password on plain HTTP that refuses one", async () => {
    served(false);
    const fake = new Fake();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    let n = 0;
    const answer = stepUp(() => Promise.resolve(++n === 1 ? recent : ok("revoked")), {
      client: fake.client,
      access: fake.access(),
      reason: "Revoking a key needs a recent sign-in.",
      state: { ...everyMethod, ...FLAGGED, oidc_provider: "Authelia" },
      navigate: () => undefined,
      signal: life.signal,
    });
    const up = await dialogOf("Confirm it is you");
    await userEvent.fill(field(up, "password"), TEMPORARY);
    await userEvent.click(button(up, "Confirm"));
    await drain();
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(n).toBe(1);
    life.abort();
    await answer;
  });

  it("a step-up on an HTTPS page sends the password a state reading plain would hold", async () => {
    served(true);
    const fake = new Fake();
    let n = 0;
    const answer = stepUp(() => Promise.resolve(++n === 1 ? recent : ok("revoked")), {
      client: fake.client,
      access: fake.access(),
      reason: "Revoking a key needs a recent sign-in.",
      state: { ...everyMethod, ...FLAGGED, oidc_provider: "Authelia" },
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

  it("a step-up with no state sends no temporary password from a plain HTTP page", async () => {
    served(false);
    const fake = new Fake();
    let n = 0;
    const answer = stepUp(() => Promise.resolve(++n === 1 ? recent : ok("revoked")), {
      client: fake.client,
      access: fake.access(),
      reason: "Revoking a key needs a recent sign-in.",
      navigate: () => undefined,
      signal: life.signal,
    });
    const up = await dialogOf("Confirm it is you");
    await userEvent.fill(field(up, "password"), TEMPORARY);
    await userEvent.click(button(up, "Confirm"));
    await expect(answer).resolves.toEqual({
      kind: "failed",
      words: defaultAccountWords["signIn.looksTemporary"](undefined),
    });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(n).toBe(1);
  });
});
