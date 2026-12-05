import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type { StateResponse, UserView } from "./client.js";
import { ingest, type Policy } from "./screen.js";
import { send, Withheld, type Gate, type Route } from "./credential/index.js";
import { stepUp } from "./step-up.js";
import { ALICE_USER, everyMethod, Fake, meWith, ok, refuse, SESSION } from "./test-helpers/fake.js";
import {
  button,
  dialogOf,
  field,
  heldRunner,
  mount as mountAccount,
  press,
  ready,
  rowOf,
  useScreen,
} from "./test-helpers/security.js";
import { mountUsers } from "./users.js";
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
  /** A state that lets the call go, and one that forbids it. */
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
    route: "fresh-sign-in",
    request: ordinary,
    allows: SECURE,
    forbids: { ...SECURE, password_login: false },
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
  {
    route: "invite-oidc",
    request: { token: "t" },
    allows: { ...SECURE, oidc_provider: "Authelia" },
    forbids: { ...SECURE, oidc_provider: "Authelia", https_required: ["oidc"] },
  },
  { route: "setup", request: { username: "mika", password: "p" }, allows: SECURE, forbids: STRICT },
  {
    route: "setup",
    request: { username: "mika", password: "p" },
    allows: SECURE,
    forbids: { ...SECURE, setup_required: false },
  },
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
  "second-passkey-begin": "loginSecondPasskeyBegin",
  "second-passkey-finish": "loginSecondPasskeyFinish",
  "set-passkey-begin": "loginSetPasskeyBegin",
  "set-passkey-finish": "loginSetPasskeyFinish",
  "enrol-passkey-begin": "pendingPasskeyBegin",
  "enrol-passkey-finish": "pendingPasskeyFinish",
};

/** A pending step's routes: the ticket alone gates them, so any state
 *  sends them. */
const TICKETED: readonly (readonly [Route, unknown])[] = [
  ["pending-code", { ticket: "t", code: "123456" }],
  ["pending-totp-begin", { ticket: "t" }],
  ["pending-totp-finish", { ticket: "t", code: "123456" }],
  ["second-passkey-begin", { ticket: "t" }],
  ["second-passkey-finish", ["c", {}]],
  ["set-passkey-begin", { ticket: "t" }],
  ["set-passkey-finish", ["c", {}]],
  ["enrol-passkey-begin", { ticket: "t" }],
  ["enrol-passkey-finish", ["c", {}]],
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
    case "second-passkey-finish":
    case "set-passkey-finish":
    case "enrol-passkey-finish":
      return request as readonly unknown[];
    default:
      return [request];
  }
}

describe("send", () => {
  it.each(cases)(
    "sends $route when the state the runner sees allows it",
    async ({ route, request, allows }) => {
      const { client, calls } = counting();
      const policy = ingest(allows);
      const work = send(
        { policy: () => policy, recognise },
        route,
        client as never,
        request as never,
      );
      await expect(work()).resolves.toEqual({ ok: true, data: undefined });
      expect(calls).toEqual([`${CALLS[route]}(${JSON.stringify(argsOf(route, request))})`]);
    },
  );

  it.each(TICKETED)("sends %s as access's client takes it", async (route, request) => {
    const { client, calls } = counting();
    const policy = ingest(STRICT);
    const work = send({ policy: () => policy }, route, client as never, request as never);
    await expect(work()).resolves.toEqual({ ok: true, data: undefined });
    expect(calls).toEqual([`${CALLS[route]}(${JSON.stringify(argsOf(route, request))})`]);
  });

  it.each(cases)(
    "sends no $route the state forbids by the time the runner calls it",
    async ({ route, request, allows, forbids }) => {
      const { client, calls } = counting();
      let policy: Policy = ingest(allows);
      const told: string[] = [];
      const gate: Gate = {
        policy: () => policy,
        recognise,
        withheld: (why) => {
          told.push(why);
        },
      };
      const work = send(gate, route, client as never, request as never);
      policy = ingest(forbids);
      await expect(work()).rejects.toBeInstanceOf(Withheld);
      expect(calls).toEqual([]);
      expect(told).toHaveLength(1);
    },
  );

  it.each(["sign-in", "step-up-password", "fresh-sign-in"] as const)(
    "sends no %s password on flagged plain HTTP when nothing can tell a temporary one",
    async (route) => {
      const { client, calls } = counting();
      const policy = ingest(FLAGGED);
      const work = send({ policy: () => policy }, route, client as never, ordinary as never);
      await expect(work()).rejects.toEqual(new Withheld("temporary"));
      expect(calls).toEqual([]);
    },
  );

  it.each(["recovery-code", "step-up-code", "step-up-passkey", "sign-in"] as const)(
    "sends no %s once its flow ended",
    async (route) => {
      const { client, calls } = counting();
      let on = true;
      const policy = ingest(SECURE);
      const work = send(
        { policy: () => policy, alive: () => on },
        route,
        client as never,
        (route === "step-up-code"
          ? ["123456"]
          : route === "step-up-passkey"
            ? ["c", {}]
            : ordinary) as never,
      );
      on = false;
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
      const { client, calls } = counting();
      const policy = ingest(undefined);
      const work = send(
        { policy: () => policy, recognise: () => recognised, plain: () => plain },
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

  it("sends no password from an invalid state", async () => {
    const { client, calls } = counting();
    const policy = ingest(null);
    const work = send({ policy: () => policy, recognise }, "step-up-password", client as never, {
      password: "lantern harbour",
    });
    await expect(work()).rejects.toEqual(new Withheld("https"));
    expect(calls).toEqual([]);
  });
});

const recent = refuse(403, "auth_recent_auth_required");
/** Lets every queued continuation run before calls are counted. */
const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

// Each test here makes up to seven driver round trips, which a loaded host
// stretches past vitest's 15 s default.
describe("a credential the state forbids once the runner starts it", { timeout: 60_000 }, () => {
  it("Users sends no step-up password after a refresh reads a stricter state", async () => {
    const owner = meWith({}, { owner: true, single_user: false });
    const me: UserView = { ...ALICE_USER, id: 1, username: "mika", role: "admin", owner: true };
    const fake = new Fake()
      .always("me", ok(owner))
      .always("adminUsers", ok([me, ALICE_USER]))
      .always("state", ok(SECURE))
      .answer("adminTemporaryPassword", recent);
    const held = heldRunner("auth.step_up");
    const region = document.createElement("div");
    document.body.append(region);
    const screen = mountUsers(region, {
      client: fake.client,
      access: fake.access(),
      app: "Release tracker",
      run: held.run,
      navigate: () => undefined,
      signal: life.signal,
    });
    const row = await vi.waitFor(() => {
      const r = [...region.querySelectorAll<HTMLTableRowElement>("tbody tr")].find(
        (x) => x.cells[0]?.querySelector("span span")?.textContent === "alice",
      );
      expect(r).toBeDefined();
      return r!;
    });
    await press(row, "Issue a temporary password…");
    await userEvent.click(button(await dialogOf("Issue a temporary password for alice"), "Issue"));
    const up = await dialogOf("Confirm it is you");
    await userEvent.fill(field(up, "password"), "lantern harbour");
    await userEvent.click(button(up, "Confirm"));
    await held.reached;
    fake.always("state", ok(STRICT));
    await screen.refresh();
    held.release();
    await held.done.catch(() => undefined);
    await drain();
    expect(fake.named("stepUpPassword")).toHaveLength(0);
  });

  it("Account and security sends no new password after a refresh reads a stricter state", async () => {
    const plainMe = ok(meWith({}, { session: { ...SESSION, secure: false } }));
    const fake = new Fake().always("state", ok(OPEN)).always("me", plainMe);
    const held = heldRunner("auth.password_set");
    const { region, screen } = mountAccount(fake, { run: held.run });
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await held.reached;
    fake.always("state", ok(STRICT));
    await screen.refresh();
    held.release();
    await held.done.catch(() => undefined);
    await drain();
    expect(fake.named("setPassword")).toHaveLength(0);
  });

  it("a step-up sends no temporary password on plain HTTP that refuses one", async () => {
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

  it("a step-up with no state sends no temporary password from a plain HTTP page", async () => {
    expect(location.protocol).toBe("http:");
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
