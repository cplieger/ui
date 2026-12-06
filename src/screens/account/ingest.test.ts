import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StateResponse } from "./client.js";
import { mountInvite } from "./invite.js";
import { mountSecurity } from "./security.js";
import { mountAccessSettings } from "./settings.js";
import { mountSetup } from "./setup.js";
import { mountSignIn } from "./sign-in.js";
import { stepUp } from "./step-up.js";
import { everyMethod, Fake, meWith, ok, refuse } from "./test-helpers/fake.js";
import { reduceMotion } from "./test-helpers/motion.js";
import { mountUsers } from "./users.js";

let life = new AbortController();

beforeEach(() => {
  reduceMotion();
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const { https_required: _, ...withoutRequired } = everyMethod;

/** State answers a structural adapter may hand over, none of them valid:
 *  each must draw as a refused read and send nothing. */
const invalid: readonly (readonly [string, unknown])[] = [
  ["an explicit null", null],
  ['secure as the string "false"', { ...everyMethod, secure: "false" }],
  ["no https_required", withoutRequired],
  ["an unknown https_required name", { ...everyMethod, https_required: ["everything"] }],
  ["a numeric provider", { ...everyMethod, oidc_provider: 7 }],
  ["an unknown sso mode", { ...everyMethod, sso: "sometimes" }],
];

const SERVER = "The server could not do this. Try again in a moment.";

const PASSWORD_ROUTES = [
  "loginPassword",
  "inviteAcceptPassword",
  "setupPassword",
  "setPassword",
  "stepUpPassword",
] as const;

const region = (): HTMLElement => {
  const r = document.createElement("section");
  r.className = "cp-panel";
  document.body.append(r);
  return r;
};

/** The region shows the generic server words with Retry, offers no
 *  password field, and nothing sent a password. */
async function refusedRead(r: HTMLElement, fake: Fake): Promise<void> {
  await vi.waitFor(() => {
    expect(r.textContent).toContain(SERVER);
  });
  const retry = [...r.querySelectorAll("button")].some((b) => b.textContent === "Retry");
  expect(retry).toBe(true);
  expect(r.querySelector("input[type='password']")).toBeNull();
  for (const name of PASSWORD_ROUTES) {
    expect(fake.named(name)).toHaveLength(0);
  }
}

const answering = (state: unknown): Fake =>
  new Fake()
    .always("state", ok(state as StateResponse))
    .always("me", ok(meWith({}, { owner: true, single_user: false })))
    .always("adminUsers", ok([]));

describe.each(invalid)("state validated at ingestion: %s", (_name, state) => {
  it("mountSignIn draws a refused read from client.state()", async () => {
    const fake = answering(state);
    const r = region();
    mountSignIn(r, {
      client: fake.client,
      access: fake.access(),
      navigate: () => undefined,
      search: "",
      signal: life.signal,
    });
    await refusedRead(r, fake);
  });

  it("mountSignIn draws a refused read from options.state", async () => {
    const fake = new Fake();
    const r = region();
    mountSignIn(r, {
      client: fake.client,
      access: fake.access(),
      navigate: () => undefined,
      search: "",
      signal: life.signal,
      state: state as StateResponse,
    });
    await refusedRead(r, fake);
    expect(fake.named("state")).toHaveLength(0);
  });

  it("mountInvite draws a refused read", async () => {
    const fake = answering(state);
    const r = region();
    mountInvite(r, {
      client: fake.client,
      access: fake.access(),
      app: "Release tracker",
      token: "inv-1",
      navigate: () => undefined,
      signal: life.signal,
    });
    await refusedRead(r, fake);
  });

  it("mountSetup draws a refused read", async () => {
    const fake = answering(state === null ? null : { ...(state as object), setup_required: true });
    const r = region();
    mountSetup(r, {
      client: fake.client,
      access: fake.access(),
      app: "Release tracker",
      navigate: () => undefined,
      signal: life.signal,
    });
    await refusedRead(r, fake);
  });

  it("mountSecurity draws a refused read", async () => {
    const fake = answering(state);
    const r = region();
    mountSecurity(r, {
      client: fake.client,
      access: fake.access(),
      app: "Release tracker",
      search: "",
      navigate: () => undefined,
      signal: life.signal,
    });
    await refusedRead(r, fake);
  });

  it("mountUsers draws a refused read", async () => {
    const fake = answering(state);
    const r = region();
    mountUsers(r, {
      client: fake.client,
      access: fake.access(),
      app: "Release tracker",
      navigate: () => undefined,
      signal: life.signal,
    });
    await refusedRead(r, fake);
  });

  it("mountAccessSettings draws a refused read", async () => {
    const fake = answering(state);
    const r = region();
    mountAccessSettings(r, {
      client: fake.client,
      access: fake.access(),
      app: "Release tracker",
      navigate: () => undefined,
      signal: life.signal,
    });
    await refusedRead(r, fake);
  });

  it("stepUp offers no password for a passed state", async () => {
    const fake = new Fake();
    void stepUp(() => Promise.resolve(refuse(403, "auth_recent_auth_required")), {
      client: fake.client,
      access: fake.access(),
      reason: "Revoking a key needs a recent sign-in.",
      signal: life.signal,
      state: state as StateResponse,
    });
    const d = await vi.waitFor(() => {
      const found = document.querySelector<HTMLDialogElement>("dialog.cp-dialog");
      expect(found?.open).toBe(true);
      return found as HTMLDialogElement;
    });
    const password = d.querySelector("input[name='password']");
    expect(password === null || password.closest("[hidden]") !== null).toBe(true);
    expect(fake.named("stepUpPassword")).toHaveLength(0);
  });
});
