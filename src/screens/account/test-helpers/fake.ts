/**
 * fake.ts — a fake `@cplieger/access` for the account screens' tests: its
 * client, and the functions of the package that reach the browser, which
 * access-setup.ts puts before the package's own. Each call is recorded with
 * its arguments, and answers the next of the answers queued for it, else its
 * default. The tables are typed by the package, so a call it adds, drops or
 * changes fails the type check here.
 */

import type * as access from "@cplieger/access";
import type {
  AuthClient,
  AuthErr,
  KeyView,
  MeResponse,
  MethodsView,
  PasskeyView,
  Settled,
  SessionView,
  SignedInResponse,
  StateResponse,
  StepUpOutcome,
  UserView,
} from "@cplieger/access";
import { afterEach, beforeEach } from "vitest";

type Access = typeof access;

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
}

/** A call that was refused, as the client answers one. */
export type Refused = AuthErr & Settled<never>;

export function ok<T>(data: T): Settled<T> {
  return { ok: true, status: 200, data, headers: new Headers() } as Settled<T>;
}

/** A refusal with `code`, its `reason` as access reads it from the body, and
 *  `headers`. */
export function refuse(
  status: number,
  code?: string,
  reason?: string,
  headers?: Record<string, string>,
): Refused {
  const e: AuthErr = {
    ok: false,
    status,
    error: code ?? "refused",
    ...(code === undefined ? {} : { code, body: { code, ...(reason && { reason }) } }),
    ...(reason === undefined ? {} : { reason }),
    ...(headers === undefined ? {} : { headers: new Headers(headers) }),
  };
  return e as Refused;
}

export const noAnswer = {
  ok: false,
  status: 0,
  error: "network",
  code: "network",
} as Refused;

/** access's client refusing a page over plain HTTP: nothing was sent. */
export const plainPage = {
  ok: false,
  status: 0,
  sent: false,
  code: "auth_https_required",
  error: "This needs HTTPS.",
} as Refused;

/** `state()`'s default answer: every way in on, single sign-on by Authelia,
 *  and no authenticator apps. */
export const everyMethod: StateResponse = {
  setup_required: false,
  setup_token_required: false,
  restored: false,
  owner_passwords_only: false,
  passkeys: true,
  passkey_login: true,
  oidc_provider: "Authelia",
  secure: true,
  https_required: [],
  password_length: { min: 15, max: 128 },
  sso: "alongside",
  totp: false,
  registration: "off",
};

/** `s` with single sign-on off: no provider named. */
export function noSSO<S extends StateResponse>(s: S): Omit<S, "oidc_provider"> {
  const { oidc_provider, ...rest } = s;
  return rest;
}

/** What people and keys may do in the tests' app. */
const RIGHTS = [
  { name: "view", label: "View", allows: "See the releases." },
  { name: "delete", label: "Delete releases", allows: "Delete a release for good." },
  {
    name: "commands",
    label: "Run commands",
    allows: "Have programs run on the machine.",
    warning: true,
  },
  { name: "users", label: "Manage users", allows: "Invite, change and remove people." },
  { name: "api_keys", label: "Make API keys", allows: "Create API keys." },
] as const;

/** `names` as rights that count. */
export const counting = (...names: string[]): { readonly name: string; readonly counts: true }[] =>
  names.map((name) => ({ name, counts: true }));

const EVERY_RIGHT = counting(...RIGHTS.map((r) => r.name));

/** The signed-in admin, who may do everything and is no owner. */
export const MIKA: MeResponse["user"] = {
  id: 1,
  username: "mika",
  address_confirmed: false,
  rights: EVERY_RIGHT,
  oidc_linked: true,
  owner: false,
  created_at: "2026-10-01T10:00:00Z",
};

export const signedIn: SignedInResponse = { user: MIKA, session_id: "s1" };

/** A step that holds no method a screen runs: the screen starts again and
 *  reads its state once more. */
export const NO_STEP = ok({
  pending: { ticket: "t0", next: "second_factor", methods: [] },
} as const);

/** A person holding a password and a passkey, on an app with every method
 *  on, holding no second factor. */
const holdsAll: Omit<MethodsView, "step_up"> = {
  password: true,
  passkey_count: 1,
  oidc_linked: true,
  oidc_available: true,
  passkeys_available: true,
  recovery_code: false,
  second_factor_held: false,
  step_up_with_code: false,
  totp: { enrolled: false, usable: false, removable: false },
  locks: [],
};

/** What access lets `m`'s account step up with: a password only while no
 *  second factor is held (its docs/migrating.md, "Read `step_up`"). */
const stepUpOf = (m: Omit<MethodsView, "step_up">): string[] => [
  ...(m.password && !m.second_factor_held ? ["password"] : []),
  ...(m.passkey_count > 0 && m.passkeys_available ? ["passkey"] : []),
  ...(m.oidc_linked && m.oidc_available ? ["oidc"] : []),
  ...(m.totp.usable ? ["totp"] : []),
];

/** An HTTPS session signed in with a passkey, ending in hours. */
const SESSION = {
  id: "s1",
  method: "passkey",
  auth_time: "2026-11-14T09:00:00Z",
  idle_deadline: "2099-01-01T12:00:00Z",
  trusted_device: false,
} as const;

export function meWith(
  methods: Partial<MethodsView> = {},
  rest: Partial<Omit<MeResponse, "methods">> = {},
): MeResponse {
  const held = { ...holdsAll, ...methods };
  return {
    user: { ...MIKA, owner: rest.owner ?? false },
    methods: { step_up: stepUpOf(held), ...held },
    can_link_oidc: false,
    sso_only: false,
    owner: false,
    single_user: false,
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
  current: true,
  trusted_device: false,
};

/** An active API key with no expiry. */
export const BACKUP: KeyView = {
  id: 12,
  user_id: 1,
  label: "backup script",
  prefix: "rt_exa",
  suffix: "nce",
  rights: counting("view"),
  lineage_ids: [12],
  created_at: "2026-10-01T10:00:00Z",
  last_used_at: "2026-11-13T03:00:00Z",
  paused: false,
  paused_above: false,
};

/** An enabled user with a password and an authenticator app. */
export const ALICE_USER: UserView = {
  id: 2,
  username: "alice",
  address_confirmed: false,
  rights: counting("view"),
  enabled: true,
  oidc_linked: false,
  owner: false,
  created_at: "2026-10-01T10:00:00Z",
  updated_at: "2026-10-01T10:00:00Z",
  methods: {
    password: true,
    passkey_count: 0,
    totp: true,
    waiting_approval: false,
    rights_from_provider: false,
    local_methods_dormant: false,
  },
};

export const PHONE: PasskeyView = {
  id: 7,
  name: "Phone",
  created_at: "2026-09-14T10:00:00Z",
  last_used_at: "2026-11-08T16:41:00Z",
  backup_eligible: true,
  backed_up: true,
  rp_id: "localhost",
  removable: true,
};

/** `stepUpPasskeyBegin`'s default answer. */
const STEP_UP_CEREMONY = {
  ceremony: "cer-1",
  public_key: { challenge: "c3RlcC11cA", rpId: "localhost", userVerification: "required" },
} as const;

const TOTP = {
  uri: "otpauth://totp/App:mika?secret=JBSWY3DPEHPK3PXP&issuer=App",
  text: "JBSWY3DPEHPK3PXP",
} as const;

type Calls = Omit<AuthClient, "prefix" | "oidcPrefix" | "request">;

/** The functions of the package that reach the browser, and the passkey a
 *  browser hands `withStepUp`. */
type Functions = Pick<
  Access,
  | "acceptInviteWithPasskey"
  | "loginSecondPasskey"
  | "loginSetPasskey"
  | "passkeyProof"
  | "passkeySupport"
  | "pendingPasskey"
  | "registerPasskey"
  | "sendSignals"
  | "signInWithPasskey"
  | "signUpWithPasskey"
  | "storePasswordCredential"
> & {
  passkeyAssertion(): Promise<{ readonly kind: "credential" } | StepUpOutcome>;
};

type Given<F> = F extends (...args: infer A) => Promise<infer R>
  ? R | ((...args: A) => R | Promise<unknown>)
  : never;
export type Answers = { readonly [K in keyof Calls]: Given<Calls[K]> } & {
  readonly [K in keyof Functions]: Given<Functions[K]>;
};

/** An answer for `K`, or a function of its call that makes one. */
type AnswerTo<K extends string> = string extends K
  ? unknown
  : K extends keyof Answers
    ? Answers[K]
    : never;

const done = ok(undefined);
const to = (state: string): Settled<{ readonly url: string }> =>
  ok({ url: `https://id.example/authorize?state=${state}` });
const ceremony = (): Settled<never> => refuse(500, "internal_error");

const CLIENT: { readonly [K in keyof Calls]: Given<Calls[K]> } = {
  state: ok(everyMethod),
  setupPassword: ok({ signed_in: signedIn }),
  loginPassword: ok({ signed_in: signedIn }),
  loginCode: ok({ signed_in: signedIn }),
  loginSecondPasskeyBegin: ceremony(),
  loginSecondPasskeyFinish: ceremony(),
  loginRecoveryCode: ok({
    pending: { ticket: "t2", next: "enrol", methods: ["totp"], recovered: true },
  }),
  loginSetPassword: ok({ credential_set: {} }),
  loginSetPasskeyBegin: ceremony(),
  loginSetPasskeyFinish: ceremony(),
  pendingTOTPBegin: ok(TOTP),
  pendingTOTPFinish: ok({ signed_in: signedIn }),
  pendingPasskeyBegin: ceremony(),
  pendingPasskeyFinish: ceremony(),
  loginPasskeyBegin: ceremony(),
  loginPasskeyFinish: ceremony(),
  logout: done,
  oidcStartSignIn: to("signin"),
  oidcStartLink: to("link"),
  oidcStartStepUp: to("s1"),
  oidcStartConfirm: to("confirm"),
  oidcStartRecover: to("recover"),
  inviteAcceptOIDC: to("invite"),
  oidcPending: ok({
    attempt: "attempt-1",
    issuer: "https://id.example",
    username_hint: "mika@example.com",
    can_create: false,
    fresh: true,
  }),
  oidcCreatePending: ok(signedIn),
  oidcLinkByAdmin: ok(signedIn),
  oidcLinkPending: ok(meWith()),
  oidcUnlink: done,
  inviteAcceptPassword: ok({ signed_in: signedIn }),
  inviteAcceptPasskeyBegin: ceremony(),
  inviteAcceptPasskeyFinish: ceremony(),
  registerPassword: ok({ signed_in: signedIn }),
  registerPasskeyBegin: ceremony(),
  registerPasskeyFinish: ceremony(),
  browsers: ok([]),
  forgetBrowser: done,
  forgetOtherBrowsers: done,
  activity: ok({ entries: [], failed_tries: [] }),
  me: ok(meWith()),
  reportPresence: done,
  updateProfile: (r) => ok(meWith({}, { user: { ...MIKA, display_name: r.display_name } })),
  stepUpPassword: done,
  stepUpCode: done,
  beginTOTP: ok({ ...TOTP, ticket: "t1" }),
  finishTOTP: ok({ recovery_code: "ABCD2345EFGH6789" }),
  removeTOTP: done,
  regenerateRecoveryCode: ok({ recovery_code: "WXYZ2345EFGH6789" }),
  stepUpPasskeyBegin: ok(STEP_UP_CEREMONY),
  stepUpPasskeyFinish: done,
  setPassword: ok({}),
  removePassword: done,
  passkeys: ok([PHONE]),
  passkeyRegisterBegin: ceremony(),
  passkeyRegisterFinish: ceremony(),
  renamePasskey: done,
  removePasskey: done,
  webauthnSignals: ceremony(),
  sessions: ok([HERE]),
  renameSession: done,
  revokeSession: done,
  renewSession: ok({ renewed: false, next_ms: 3_600_000 }),
  revokeOtherSessions: done,
  keys: ok([]),
  createKey: (r) =>
    ok({
      key: "rt_example_new_secret",
      details: {
        ...BACKUP,
        id: 20,
        label: r.label,
        rights: counting(...r.rights),
        prefix: "rt_new",
      },
    }),
  renameKey: done,
  setKeyRights: done,
  pauseKey: done,
  resumeKey: done,
  rotateKey: (id) =>
    ok({
      key: "rt_example_rotated",
      details: { ...BACKUP, id, previous_until: "2099-01-01T14:32:00Z" },
    }),
  revokeKey: done,
  rights: ok(RIGHTS),
  adminUsers: ok([]),
  adminCreateUser: (r) => {
    const { methods: _, ...user } = ALICE_USER;
    return ok({ ...user, id: 9, username: r.username, rights: counting(...r.rights) });
  },
  adminUpdateUser: (id) => ok({ ...ALICE_USER, id }),
  adminSetOwner: (id) => ok({ ...ALICE_USER, id }),
  adminTemporaryPassword: ok({
    temporary_password: "ABCD-2345-EFGH-6789", // gitleaks:allow
    expires_at: "2099-01-01T18:00:00Z",
  }),
  adminSSOReadiness: ok({
    locked_out: 0,
    methods_made_dormant: 0,
    methods_restored: 0,
    temporary_passwords_withdrawn: 0,
  }),
  adminApplySSO: done,
  adminDeleteUsers: (r) => ok({ users: r.users ?? [], keys: r.keys ?? [] }),
  adminUnlinkOIDC: done,
  adminInvite: ok({ token: "inv-test-token", expires_at: "2099-01-08T18:00:00Z" }),
  adminTokens: ok([]),
  adminRevokeInvite: done,
  adminKeys: ok([]),
  adminRevokeKey: done,
  adminSecurityLog: ok({ entries: [], classes: [] }),
};

const FUNCTIONS: { readonly [K in keyof Functions]: Given<Functions[K]> } = {
  loginSecondPasskey: { kind: "answered", result: { signed_in: signedIn } },
  loginSetPasskey: { kind: "answered", result: { credential_set: {} } },
  passkeyAssertion: { kind: "credential" },
  passkeyProof: {
    kind: "proof",
    proof: { ceremony: "cer-2", assertion: {} as never },
  },
  passkeySupport: { webauthn: true, conditional: false },
  pendingPasskey: { kind: "answered", result: { signed_in: signedIn } },
  registerPasskey: { kind: "registered", passkey: PHONE },
  sendSignals: undefined,
  signInWithPasskey: { kind: "signed-in", result: signedIn },
  signUpWithPasskey: { kind: "answered", result: { signed_in: signedIn } },
  acceptInviteWithPasskey: { kind: "signed-in", result: signedIn },
  storePasswordCredential: undefined,
};

const seam = globalThis as { cpAccessFake?: object };
let running: Fake | undefined;
const run = (f: Fake): void => {
  running = f;
};

beforeEach(() => {
  // The browser's step of `withStepUp`'s passkey, as `passkeyAssertion` answers it.
  Object.defineProperty(navigator, "credentials", {
    configurable: true,
    value: { get: (o: CredentialRequestOptions) => running?.assertion(o.signal ?? undefined) },
  });
});

afterEach(() => {
  delete seam.cpAccessFake;
  running = undefined;
  Reflect.deleteProperty(navigator, "credentials");
});

export class Fake {
  readonly calls: Call[] = [];
  /** What `takeFragmentToken` answers. */
  fragment: string | undefined;
  /** What the next `continuation.take` answers, spent on that read. */
  continued: unknown;
  /** Makes `continuation.put` throw, as a tab whose storage is blocked. */
  noStorage = false;
  /** Functions of the package a test puts before all others. */
  over: Partial<Access> = {};
  readonly #queued = new Map<string, unknown[]>();
  readonly #defaults = new Map<string, unknown>(Object.entries({ ...CLIENT, ...FUNCTIONS }));
  /** What `request` was asked for: who is signed in, by a step-up. */
  readonly requests: (readonly unknown[])[] = [];
  /** The calls whose default a test set with `always`. */
  readonly #chosen = new Set<string>();
  readonly #gates = new Map<string, Promise<void>>();

  /** Queues `answers` for `name`, one per call; each is a value, or a
   *  function of the call's arguments. */
  answer<K extends string>(name: K, ...answers: AnswerTo<K>[]): this {
    this.#queued.set(name, [...(this.#queued.get(name) ?? []), ...answers]);
    return this;
  }

  /** Makes `answer` the default of `name`, for every call no queued
   *  answer takes. */
  always<K extends string>(name: K, answer: AnswerTo<K>): this {
    this.#chosen.add(name);
    this.#defaults.set(name, answer);
    return this;
  }

  /** Makes `answer` the default of `name` unless a test chose one. */
  fallback<K extends string>(name: K, answer: AnswerTo<K>): this {
    if (!this.#chosen.has(name)) {
      this.#defaults.set(name, answer);
    }
    return this;
  }

  /** Every later call of `name` waits until the returned release runs. */
  hold(name: keyof Answers): () => void {
    const { promise, resolve }: PromiseWithResolvers<void> = Promise.withResolvers();
    this.#gates.set(name, promise);
    return () => {
      this.#gates.delete(name);
      resolve();
    };
  }

  named(name: string): Call[] {
    return this.calls.filter((c) => c.name === name);
  }

  async call(name: string, given: readonly unknown[]): Promise<unknown> {
    const args = given.slice(0, given.findLastIndex((a) => a !== undefined) + 1);
    this.calls.push({ name, args });
    await this.#gates.get(name);
    const queue = this.#queued.get(name);
    const next = queue !== undefined && queue.length > 0 ? queue.shift() : this.#defaults.get(name);
    return typeof next === "function"
      ? (next as (...a: readonly unknown[]) => unknown)(...args)
      : next;
  }

  /** The passkey `navigator.credentials.get` hands over, or the exception it
   *  throws, by `passkeyAssertion`'s answer. */
  async assertion(signal: AbortSignal | undefined): Promise<unknown> {
    const got = (await Promise.race([
      this.call("passkeyAssertion", []),
      new Promise((_, reject) => {
        signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
    ])) as Awaited<ReturnType<Functions["passkeyAssertion"]>>;
    switch (got.kind) {
      case "cancelled":
        throw new DOMException("dismissed", "NotAllowedError");
      case "timeout":
        throw new DOMException("too late", "TimeoutError");
      case "failed":
        throw new DOMException("refused", typeof got.error === "string" ? got.error : "Error");
      default:
        return {
          id: "cred-1",
          rawId: new ArrayBuffer(4),
          type: "public-key",
          response: {
            authenticatorData: new ArrayBuffer(4),
            clientDataJSON: new ArrayBuffer(4),
            signature: new ArrayBuffer(4),
            userHandle: null,
          },
          getClientExtensionResults: () => ({}),
        };
    }
  }

  /** The client. Reading it makes this fake's functions the package's. */
  get client(): AuthClient {
    this.#stand();
    const calls = Object.keys(CLIENT).map((name) => [
      name,
      (...args: readonly unknown[]) => this.call(name, args),
    ]);
    return {
      prefix: "/api/auth",
      oidcPrefix: "/api/auth/oidc",
      // access's step-up reads who is signed in with it, past `me()`.
      request: (...args: readonly unknown[]) => {
        this.requests.push(args);
        return this.call("me", []);
      },
      ...Object.fromEntries(calls),
    } as AuthClient;
  }

  #stand(): void {
    run(this);
    const functions = Object.keys(FUNCTIONS).map((name) => [
      name,
      (...args: readonly unknown[]) => this.call(name, args),
    ]);
    const own: Pick<Access, "takeFragmentToken" | "continuation"> = {
      takeFragmentToken: (name) => {
        this.calls.push({ name: "takeFragmentToken", args: [name] });
        return this.fragment;
      },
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
    };
    seam.cpAccessFake = { ...Object.fromEntries(functions), ...own, ...this.over };
  }
}
