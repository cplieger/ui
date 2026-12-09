/**
 * fake.ts — a fake `@cplieger/access` client and module for the account
 * screens' tests: each call is recorded with its arguments, and answers the
 * next of the answers queued for it, else its default.
 */

import { beforeEach, vi } from "vitest";

import { codeOf, reasonOf } from "../answer.js";
import { _resetForTest } from "../passkey-page.js";
import type {
  AccessSettingsClient,
  AccountView,
  InviteAccess,
  InviteClient,
  KeyCreated,
  KeyView,
  MethodsView,
  OIDCReturn,
  PasskeyMiss,
  PasskeyView,
  PasswordAnswer,
  Readiness,
  PendingLinkView,
  PendingPasskeyOutcome,
  ProofOutcome,
  Refusal,
  RegisterAccess,
  RegisterClient,
  RegisterOutcome,
  Result,
  SecondFactorProof,
  SecurityAccess,
  SecurityClient,
  SecurityLogView,
  SessionView,
  SetupAccess,
  SetupClient,
  SignInAccess,
  SignInClient,
  SignInOutcome,
  PasskeySignInOutcome,
  SSOMode,
  SignedIn,
  StateResponse,
  StepUpAccess,
  StepUpChoice,
  StepUpClient,
  StepUpResult,
  TemporaryPasswordResponse,
  TokenResponse,
  TokenView,
  TotpBegin,
  UserView,
  UsersClient,
  WaitingApproval,
} from "../client.js";

// The account tests run on an HTTP page; the screens see an HTTPS one.
_resetForTest();

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
}

// vitest serves the page from http://localhost, a secure context the screens
// read as plain HTTP; a test of plain HTTP stubs `origin` back.
beforeEach(() => {
  httpsPage();
});

/** Serves the test from an `https:` origin, as every test starts. */
export function httpsPage(): void {
  vi.stubGlobal("origin", location.origin.replace(/^http:/, "https:"));
}

/** Serves the test from vitest's real `http://localhost` page: a secure
 *  context on plain HTTP. */
export function plainLocalhost(): void {
  vi.stubGlobal("origin", location.origin);
}

/** `state()`'s default answer: every method on, single sign-on by Authelia. */
export const everyMethod: StateResponse = {
  setup_required: false,
  password_login: true,
  passkeys: true,
  oidc_provider: "Authelia",
  secure: true,
};

/** `s` with single sign-on off: no provider named. */
export function noSSO<S extends StateResponse>(s: S): Omit<S, "oidc_provider"> {
  const { oidc_provider, ...rest } = s;
  return rest;
}

export const signedIn: SignedIn = { user: { username: "mika" } };

/** A step that holds no method a screen runs: the screen starts again and
 *  reads its state once more. */
export const NO_STEP = ok({ pending: { ticket: "t0", next: "second_factor", methods: [] } });

/** A person holding a password and a passkey, on an app with every method
 *  on, holding no second factor. */
const holdsAll: MethodsView = {
  password: true,
  passkey_count: 1,
  oidc_linked: true,
  oidc_available: true,
  passkeys_available: true,
  password_login: true,
  locks: [],
};

/** An HTTPS session signed in with a passkey, ending in hours. */
const SESSION = {
  id: "s1",
  method: "passkey",
  auth_time: "2026-11-14T09:00:00Z",
  idle_deadline: "2099-01-01T12:00:00Z",
  absolute_deadline: "2099-01-01T18:00:00Z",
} as const;

export function meWith(
  methods: Partial<MethodsView> = {},
  rest: Partial<Omit<AccountView, "methods">> = {},
): AccountView {
  return {
    user: { id: 1, username: "mika", role: "admin" },
    methods: { ...holdsAll, ...methods },
    can_link_oidc: false,
    sso_only: false,
    session: SESSION,
    ...rest,
  };
}

/** This device's session in the Sessions list. */
export const HERE: SessionView = {
  id: "s1",
  user_agent: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
  last_ip: "192.0.2.10",
  method: "passkey",
  created_at: "2026-11-14T09:00:00Z",
  last_activity: "2026-11-14T09:30:00Z",
  auth_time: "2026-11-14T09:00:00Z",
  idle_deadline: "2099-01-01T12:00:00Z",
  absolute_deadline: "2099-01-01T18:00:00Z",
  current: true,
};

/** An active API key with no expiry. */
export const BACKUP: KeyView = {
  id: 12,
  label: "backup script",
  prefix: "rt_exa",
  suffix: "nce",
  scopes: ["read"],
  created_at: "2026-10-01T10:00:00Z",
  last_used_at: "2026-11-13T03:00:00Z",
};

/** An enabled user with a password and an authenticator app. */
export const ALICE_USER: UserView = {
  id: 2,
  username: "alice",
  role: "user",
  enabled: true,
  oidc_linked: false,
  owner: false,
  created_at: "2026-10-01T10:00:00Z",
  methods: {
    password: true,
    passkey_count: 0,
    totp: true,
    waiting_approval: false,
    role_from_provider: false,
    local_methods_dormant: false,
  },
};

/** A temporary password issued over HTTPS, valid for 24 hours. */
export const TEMPORARY: TemporaryPasswordResponse = {
  password: "K7QM-2XRA-PL9D-4HVT", // gitleaks:allow
  expires_at: "2099-01-01T18:00:00Z",
  dormant: false,
  password_kept: false,
};

export const PHONE: PasskeyView = {
  id: 7,
  name: "Phone",
  created_at: "2026-09-14T10:00:00Z",
  last_used_at: "2026-11-08T16:41:00Z",
  backed_up: true,
  rp_id: "localhost",
};

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

/** A refusal with `code`, its `reason` in the body, and `headers`. */
export function refuse(
  status: number,
  code?: string,
  reason?: string,
  headers?: Record<string, string>,
): Refusal {
  return {
    ok: false,
    status,
    error: code ?? "refused",
    ...(code === undefined ? {} : { code }),
    ...(reason === undefined ? {} : { body: { code, reason } }),
    ...(headers === undefined ? {} : { headers: new Headers(headers) }),
  };
}

export const noAnswer: Refusal = { ok: false, status: 0, error: "network", code: "network" };

type Answer = unknown;

interface RequestCeremony {
  readonly ceremony: string;
  readonly public_key: PublicKeyCredentialRequestOptionsJSON;
}

/** `stepUpPasskeyBegin`'s default answer: the bare request dictionary its
 *  route answers. */
export const STEP_UP_CEREMONY: RequestCeremony = {
  ceremony: "cer-1",
  public_key: { challenge: "c3RlcC11cA", rpId: "localhost", userVerification: "required" },
};

/** The step-up calls `withStepUp` makes on the client it is given. */
interface StepUpCalls {
  stepUpPassword(r: { readonly password: string }): Promise<Result<void>>;
  stepUpCode(code: string): Promise<Result<void>>;
  stepUpPasskeyBegin(): Promise<Result<RequestCeremony>>;
  stepUpPasskeyFinish(ceremony: string, credential: unknown): Promise<Result<void>>;
  oidcStartStepUp(r: { readonly redirect?: string }): Promise<Result<{ readonly url: string }>>;
}

export type FakeClient = SignInClient &
  SetupClient &
  InviteClient &
  RegisterClient &
  StepUpClient &
  SecurityClient &
  UsersClient &
  AccessSettingsClient &
  StepUpCalls & { readonly prefix: string; readonly oidcPrefix: string };

export class Fake {
  readonly calls: Call[] = [];
  readonly prefix = "/api/auth";
  readonly oidcPrefix = "/api/auth/oidc";
  /** What `takeFragmentToken` answers. */
  fragment: string | undefined;
  /** What the next `continuation.take` answers, spent on that read. */
  continued: unknown;
  /** Makes `continuation.put` throw, as a tab whose storage is blocked. */
  noStorage = false;
  readonly #queued = new Map<string, Answer[]>();
  readonly #defaults = new Map<string, Answer>([
    ["state", ok(everyMethod)],
    ["loginPassword", ok(signedIn)],
    ["setupPassword", ok(signedIn)],
    ["setupWithPasskey", { kind: "signed-in", result: signedIn }],
    ["registerPasskey", { kind: "registered" }],
    ["signInWithPasskey", { kind: "signed-in", result: signedIn }],
    ["passkeySupport", { webauthn: true, conditional: false }],
    ["me", ok(meWith())],
    ["stepUpPassword", ok(undefined)],
    ["stepUpCode", ok(undefined)],
    ["stepUpPasskeyBegin", ok(STEP_UP_CEREMONY)],
    ["passkeyAssertion", { kind: "credential" }],
    ["stepUpPasskeyFinish", ok(undefined)],
    ["oidcStartStepUp", ok({ url: "https://id.example/authorize?state=s1" })],
    [
      "updateProfile",
      (r: { readonly display_name: string }) =>
        ok(
          meWith(
            {},
            { user: { id: 1, username: "mika", role: "admin", display_name: r.display_name } },
          ),
        ),
    ],
    ["setPassword", ok(undefined)],
    ["removePassword", ok(undefined)],
    ["passkeys", ok([PHONE])],
    ["renamePasskey", ok(undefined)],
    ["removePasskey", ok(undefined)],
    ["reenableMethod", ok(undefined)],
    ["oidcStartLink", ok({ url: "https://id.example/authorize?state=link" })],
    ["oidcUnlink", ok(undefined)],
    [
      "beginTOTP",
      ok({
        uri: "otpauth://totp/App:mika?secret=JBSWY3DPEHPK3PXP&issuer=App",
        text: "JBSWY3DPEHPK3PXP",
        ticket: "t1",
      }),
    ],
    ["finishTOTP", ok({ recovery_code: "ABCD2345EFGH6789" })],
    ["removeTOTP", ok(undefined)],
    ["regenerateRecoveryCode", ok({ recovery_code: "WXYZ2345EFGH6789" })],
    ["sendSignals", undefined],
    ["passkeyProof", { kind: "proof", proof: { ceremony: "cer-2", assertion: {} } }],
    ["sessions", ok([HERE])],
    ["renameSession", ok(undefined)],
    ["revokeSession", ok(undefined)],
    ["revokeOtherSessions", ok(undefined)],
    ["keys", ok([])],
    [
      "createKey",
      (r: { readonly label: string; readonly scopes: readonly string[] }) =>
        ok({
          key: "rt_example_new_secret",
          details: { ...BACKUP, id: 20, label: r.label, scopes: r.scopes, prefix: "rt_new" },
        }),
    ],
    ["renameKey", ok(undefined)],
    [
      "rotateKey",
      (id: number) =>
        ok({
          key: "rt_example_rotated",
          details: { ...BACKUP, id, previous_until: "2099-01-01T14:32:00Z" },
        }),
    ],
    ["revokeKey", ok(undefined)],
    ["adminSecurityLog", ok({ entries: [], classes: [] })],
    ["loginCode", ok({ signed_in: signedIn })],
    ["loginRecoveryCode", ok({ signed_in: signedIn })],
    ["loginSetPassword", ok({ signed_in: signedIn })],
    [
      "pendingTOTPBegin",
      ok({
        uri: "otpauth://totp/App:mika?secret=JBSWY3DPEHPK3PXP&issuer=App",
        text: "JBSWY3DPEHPK3PXP",
      }),
    ],
    ["pendingTOTPFinish", ok({ signed_in: signedIn })],
    ["loginSecondPasskey", { kind: "answered", result: { signed_in: signedIn } }],
    ["loginSetPasskey", { kind: "answered", result: { signed_in: signedIn } }],
    ["pendingPasskey", { kind: "answered", result: { signed_in: signedIn } }],
    ["adminUsers", ok([])],
    ["adminUpdateUser", (id: number) => ok({ ...ALICE_USER, id })],
    ["adminDeleteUser", ok(undefined)],
    ["adminTemporaryPassword", ok(TEMPORARY)],
    ["adminResetSecondFactor", ok(undefined)],
    ["adminSetOwner", (id: number) => ok({ ...ALICE_USER, id })],
    ["adminUnlinkOIDC", ok(undefined)],
    ["adminRelinkOIDC", ok(TEMPORARY)],
    [
      "adminCreateUser",
      (r: { readonly username: string; readonly role: string }) =>
        ok({ ...ALICE_USER, id: 9, username: r.username, role: r.role, methods: undefined }),
    ],
    ["adminInvite", ok({ token: "inv-test-token", expires_at: "2099-01-08T18:00:00Z" })],
    ["adminTokens", ok([])],
    ["adminKeys", ok([])],
    ["adminRevokeKey", ok(undefined)],
    [
      "adminSSOReadiness",
      ok({
        locked_out: 0,
        methods_made_dormant: 0,
        methods_restored: 0,
        temporary_passwords_withdrawn: 0,
      }),
    ],
    ["adminApplySSO", ok(undefined)],
    [
      "oidcPending",
      ok<PendingLinkView>({
        issuer: "https://id.example",
        username_hint: "mika@example.com",
        can_create: false,
        fresh: true,
      }),
    ],
    ["oidcStartConfirm", ok({ url: "https://id.example/authorize?state=confirm" })],
    ["oidcCreatePending", ok(signedIn)],
    ["oidcLinkByAdmin", ok(signedIn)],
    ["oidcLinkPending", ok(meWith())],
    ["inviteAcceptPassword", ok(signedIn)],
    ["inviteAcceptOIDC", ok({ url: "https://id.example/authorize?state=invite" })],
    ["registerPassword", ok({ signed_in: signedIn })],
    ["signUpWithPasskey", { kind: "answered", result: { signed_in: signedIn } }],
  ]);
  /** The calls whose default a test set with `always`. */
  readonly #chosen = new Set<string>();
  /** Calls the client leaves out, as an app that does not wire them. */
  readonly #without = new Set<string>();
  readonly #gates = new Map<string, Promise<void>>();

  /** Queues `answers` for `name`, one per call; each is a value, or a
   *  function of the call's arguments. */
  answer(name: string, ...answers: Answer[]): this {
    this.#queued.set(name, [...(this.#queued.get(name) ?? []), ...answers]);
    return this;
  }

  /** Makes `answer` the default of `name`, for every call no queued
   *  answer takes. */
  always(name: string, answer: Answer): this {
    this.#chosen.add(name);
    this.#defaults.set(name, answer);
    return this;
  }

  /** Makes `answer` the default of `name` unless a test chose one. */
  fallback(name: string, answer: Answer): this {
    if (!this.#chosen.has(name)) {
      this.#defaults.set(name, answer);
    }
    return this;
  }

  /** Every later call of `name` waits until the returned release runs. */
  hold(name: string): () => void {
    const { promise, resolve }: PromiseWithResolvers<void> = Promise.withResolvers();
    this.#gates.set(name, promise);
    return () => {
      this.#gates.delete(name);
      resolve();
    };
  }

  /** Leaves `names` out of the client and the access module. */
  without(...names: string[]): this {
    for (const n of names) {
      this.#without.add(n);
    }
    return this;
  }

  named(name: string): Call[] {
    return this.calls.filter((c) => c.name === name);
  }

  async call(name: string, args: readonly unknown[]): Promise<Answer> {
    this.calls.push({ name, args });
    await this.#gates.get(name);
    const queue = this.#queued.get(name);
    const next = queue !== undefined && queue.length > 0 ? queue.shift() : this.#defaults.get(name);
    return typeof next === "function"
      ? (next as (...a: readonly unknown[]) => Answer)(...args)
      : next;
  }

  /** `@cplieger/access`'s `withStepUp` as the pinned release runs it; the
   *  passkey's browser step answers `passkeyAssertion`. */
  async #withStepUp<T>(
    c: FakeClient,
    action: () => Promise<Result<T>>,
    o: Parameters<StepUpAccess<FakeClient>["withStepUp"]>[2],
  ): Promise<StepUpResult<T>> {
    this.calls.push({ name: "withStepUp", args: [] });
    const first = await action();
    if (first.ok || codeOf(first) !== "auth_recent_auth_required") {
      return { kind: "done", result: first };
    }
    const retry = async (): Promise<StepUpResult<T>> => ({ kind: "done", result: await action() });
    if (reasonOf(first) !== undefined) {
      return { kind: "done", result: first };
    }
    const me = await c.me();
    if (!me.ok) {
      return { kind: "step-up-failed", error: me };
    }
    const { methods } = me.data;
    const offered: StepUpChoice[] = ["passkey", "oidc"];
    if (methods.password_step_up !== false) {
      offered.unshift("password");
    }
    if (methods.totp?.usable === true) {
      offered.push("totp");
    }
    const choice = await o.prompt(methods);
    if (choice !== "cancel" && !offered.includes(choice)) {
      return { kind: "cancelled" };
    }
    switch (choice) {
      case "cancel":
        return { kind: "cancelled" };
      case "password": {
        const password = await o.password();
        if (password === null) {
          return { kind: "cancelled" };
        }
        const res = await c.stepUpPassword({ password });
        return res.ok ? retry() : { kind: "step-up-failed", error: res };
      }
      case "totp": {
        const code = await o.code();
        if (code === null) {
          return { kind: "cancelled" };
        }
        const res = await c.stepUpCode(code);
        return res.ok ? retry() : { kind: "step-up-failed", error: res };
      }
      case "passkey": {
        const begin = await c.stepUpPasskeyBegin();
        if (!begin.ok) {
          return { kind: "step-up-failed", error: { kind: "failed", error: begin } };
        }
        const got = (await this.call("passkeyAssertion", [])) as
          { readonly kind: "credential" } | PasskeyMiss;
        if (got.kind === "cancelled") {
          return { kind: "cancelled" };
        }
        if (got.kind !== "credential") {
          return { kind: "step-up-failed", error: got };
        }
        const res = await c.stepUpPasskeyFinish(begin.data.ceremony, {});
        return res.ok ? retry() : { kind: "step-up-failed", error: { kind: "failed", error: res } };
      }
      case "oidc": {
        const res = await c.oidcStartStepUp(
          o.redirect === undefined ? {} : { redirect: o.redirect },
        );
        if (!res.ok) {
          return { kind: "step-up-failed", error: res };
        }
        o.navigate?.(res.data.url);
        return { kind: "redirecting" };
      }
    }
  }

  /** The client, as the screens type it. */
  get client(): FakeClient {
    const call = <T>(name: string, args: readonly unknown[]): Promise<T> =>
      this.call(name, args) as Promise<T>;
    const client: FakeClient = {
      prefix: this.prefix,
      oidcPrefix: this.oidcPrefix,
      state: () => call<Result<StateResponse>>("state", []),
      loginPassword: (r) => call<Result<PasswordAnswer>>("loginPassword", [r]),
      loginCode: (ticket, code) => call<Result<SignInOutcome>>("loginCode", [ticket, code]),
      loginRecoveryCode: (ticket, code) =>
        call<Result<SignInOutcome>>("loginRecoveryCode", [ticket, code]),
      loginSetPassword: (ticket, password) =>
        call<Result<SignInOutcome>>("loginSetPassword", [ticket, password]),
      pendingTOTPBegin: (r) =>
        call<Result<{ readonly uri: string; readonly text: string }>>("pendingTOTPBegin", [r]),
      pendingTOTPFinish: (ticket, code) =>
        call<Result<{ readonly signed_in: SignedIn }>>("pendingTOTPFinish", [ticket, code]),
      setupPassword: (r) => call<Result<PasswordAnswer>>("setupPassword", [r]),
      me: () => call<Result<AccountView>>("me", []),
      updateProfile: (r) => call<Result<AccountView>>("updateProfile", [r]),
      setPassword: (r) => call<Result<void>>("setPassword", [r]),
      removePassword: (r) => call<Result<void>>("removePassword", [r]),
      passkeys: () => call<Result<readonly PasskeyView[]>>("passkeys", []),
      renamePasskey: (id, r) => call<Result<void>>("renamePasskey", [id, r]),
      removePasskey: (id, proof?: SecondFactorProof) =>
        call<Result<void>>("removePasskey", proof === undefined ? [id] : [id, proof]),
      reenableMethod: (method) => call<Result<void>>("reenableMethod", [method]),
      oidcStartLink: (r) => call<Result<{ readonly url: string }>>("oidcStartLink", [r]),
      oidcUnlink: () => call<Result<void>>("oidcUnlink", []),
      beginTOTP: () => call<Result<TotpBegin>>("beginTOTP", []),
      finishTOTP: (r) => call<Result<{ readonly recovery_code?: string }>>("finishTOTP", [r]),
      removeTOTP: (proof?: SecondFactorProof) =>
        call<Result<void>>("removeTOTP", proof === undefined ? [] : [proof]),
      regenerateRecoveryCode: (proof) =>
        call<Result<{ readonly recovery_code: string }>>("regenerateRecoveryCode", [proof]),
      stepUpPassword: (r) => call<Result<void>>("stepUpPassword", [r]),
      stepUpCode: (code) => call<Result<void>>("stepUpCode", [code]),
      stepUpPasskeyBegin: () => call<Result<RequestCeremony>>("stepUpPasskeyBegin", []),
      stepUpPasskeyFinish: (ceremony, credential) =>
        call<Result<void>>("stepUpPasskeyFinish", [ceremony, credential]),
      oidcStartStepUp: (r) => call<Result<{ readonly url: string }>>("oidcStartStepUp", [r]),
      sessions: () => call<Result<readonly SessionView[]>>("sessions", []),
      renameSession: (id, r) => call<Result<void>>("renameSession", [id, r]),
      revokeSession: (id) => call<Result<void>>("revokeSession", [id]),
      revokeOtherSessions: () => call<Result<void>>("revokeOtherSessions", []),
      keys: () => call<Result<readonly KeyView[]>>("keys", []),
      createKey: (r) => call<Result<KeyCreated>>("createKey", [r]),
      renameKey: (id, r) => call<Result<void>>("renameKey", [id, r]),
      rotateKey: (id) => call<Result<KeyCreated>>("rotateKey", [id]),
      revokeKey: (id) => call<Result<void>>("revokeKey", [id]),
      adminSecurityLog: (q) => call<Result<SecurityLogView>>("adminSecurityLog", [q]),
      adminUsers: (o?: { readonly key?: number }) =>
        call<Result<readonly UserView[]>>("adminUsers", o === undefined ? [] : [o]),
      adminUpdateUser: (id, r) => call<Result<UserView>>("adminUpdateUser", [id, r]),
      adminDeleteUser: (id) => call<Result<void>>("adminDeleteUser", [id]),
      adminTemporaryPassword: (id, o) =>
        call<Result<TemporaryPasswordResponse>>("adminTemporaryPassword", [id, o]),
      adminResetSecondFactor: (id) => call<Result<void>>("adminResetSecondFactor", [id]),
      adminSetOwner: (id, r) => call<Result<UserView>>("adminSetOwner", [id, r]),
      adminUnlinkOIDC: (id) => call<Result<void>>("adminUnlinkOIDC", [id]),
      adminRelinkOIDC: (id, o) =>
        call<Result<TemporaryPasswordResponse>>("adminRelinkOIDC", [id, o]),
      adminCreateUser: (r) => call<Result<UserView>>("adminCreateUser", [r]),
      adminInvite: (r) => call<Result<TokenResponse>>("adminInvite", [r]),
      adminTokens: () => call<Result<readonly TokenView[]>>("adminTokens", []),
      adminKeys: () => call<Result<readonly KeyView[]>>("adminKeys", []),
      adminRevokeKey: (id) => call<Result<void>>("adminRevokeKey", [id]),
      adminSSOReadiness: (mode: SSOMode) => call<Result<Readiness>>("adminSSOReadiness", [mode]),
      adminApplySSO: (mode: SSOMode) => call<Result<void>>("adminApplySSO", [mode]),
      oidcPending: () => call<Result<PendingLinkView>>("oidcPending", []),
      oidcStartConfirm: () => call<Result<{ readonly url: string }>>("oidcStartConfirm", []),
      oidcCreatePending: (r) => call<Result<SignedIn>>("oidcCreatePending", [r]),
      oidcLinkByAdmin: (r) => call<Result<SignedIn>>("oidcLinkByAdmin", [r]),
      oidcLinkPending: () => call<Result<AccountView>>("oidcLinkPending", []),
      inviteAcceptPassword: (r) => call<Result<PasswordAnswer>>("inviteAcceptPassword", [r]),
      inviteAcceptOIDC: (r) => call<Result<{ readonly url: string }>>("inviteAcceptOIDC", [r]),
      registerPassword: (r) =>
        call<Result<SignInOutcome | WaitingApproval>>("registerPassword", [r]),
    };
    for (const n of this.#without) {
      Reflect.deleteProperty(client, n);
    }
    return client;
  }

  /** The access module, as the screens type it. */
  access(): SignInAccess<FakeClient> &
    InviteAccess<FakeClient> &
    RegisterAccess<FakeClient> &
    SetupAccess<FakeClient> &
    StepUpAccess<FakeClient> &
    SecurityAccess<FakeClient> {
    const call = <T>(name: string, args: readonly unknown[]): Promise<T> =>
      this.call(name, args) as Promise<T>;
    const module = {
      signInWithPasskey: (c, o) => call<PasskeySignInOutcome>("signInWithPasskey", [c, o]),
      passkeySupport: () =>
        call<{ readonly webauthn: boolean; readonly conditional: boolean }>("passkeySupport", []),
      storePasswordCredential: async (username, password) => {
        await call("storePasswordCredential", [username, password]);
      },
      setupWithPasskey: (c, r) => call<PasskeySignInOutcome>("setupWithPasskey", [c, r]),
      registerPasskey: (c, proof?: SecondFactorProof) =>
        call<RegisterOutcome>("registerPasskey", proof === undefined ? [c] : [c, proof]),
      sendSignals: async (c) => {
        await call("sendSignals", [c]);
      },
      passkeyProof: (c) => call<ProofOutcome>("passkeyProof", [c]),
      loginSecondPasskey: (c, ticket) =>
        call<PendingPasskeyOutcome>("loginSecondPasskey", [c, ticket]),
      loginSetPasskey: (c, ticket) => call<PendingPasskeyOutcome>("loginSetPasskey", [c, ticket]),
      pendingPasskey: (c, ticket) => call<PendingPasskeyOutcome>("pendingPasskey", [c, ticket]),
      signUpWithPasskey: (c, r) => call<PendingPasskeyOutcome>("signUpWithPasskey", [c, r]),
      takeFragmentToken: (name) => {
        this.calls.push({ name: "takeFragmentToken", args: [name] });
        return this.fragment;
      },
      readOIDCReturn: readReturn,
      continuation: {
        put: (value, maxAgeMs) => {
          this.calls.push({ name: "continuation.put", args: [value, maxAgeMs] });
          if (this.noStorage) {
            throw new Error("continuation.put: sessionStorage is unavailable");
          }
          return "n".repeat(22);
        },
        take: (search) => {
          this.calls.push({ name: "continuation.take", args: [search] });
          const held: unknown = this.continued;
          this.continued = undefined;
          return held;
        },
      },
      withStepUp: (c, action, o) => this.#withStepUp(c, action, o),
      oidcSignInURL: (c, redirect) =>
        `${c.oidcPrefix}/start/signin${redirect === undefined ? "" : `?${new URLSearchParams({ redirect }).toString()}`}`,
    } satisfies SignInAccess<FakeClient> &
      InviteAccess<FakeClient> &
      RegisterAccess<FakeClient> &
      SetupAccess<FakeClient> &
      StepUpAccess<FakeClient> &
      SecurityAccess<FakeClient>;
    for (const n of this.#without) {
      Reflect.deleteProperty(module, n);
    }
    return module;
  }
}

/** `@cplieger/access`'s `readOIDCReturn`, as it reads the address. */
function readReturn(search: string): OIDCReturn {
  const q = new URLSearchParams(search);
  const errors = q.getAll("auth_error");
  if (errors.length > 0) {
    return { kind: "error", code: errors.length === 1 ? errors[0] : undefined };
  }
  const marker = q.getAll("oidc");
  switch (marker.length === 1 ? marker[0] : undefined) {
    case "not_linked":
      return { kind: "not_linked" };
    case "linked":
      return { kind: "linked" };
    case "stepped_up":
      return { kind: "stepped_up" };
    case "confirmed":
      return { kind: "confirmed" };
    default:
      return { kind: "none" };
  }
}
