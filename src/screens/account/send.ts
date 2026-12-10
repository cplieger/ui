/**
 * The one way out for a password, a temporary password, a setup or recovery
 * credential, a sign-in step's code, an invite, a registration and a step-up's
 * proof. `send` hands the runner a closure that decides, as the runner calls
 * it, whether the call may go: the flow is on, and the page is HTTPS
 * (`secureTransport`). No other file calls these client methods.
 * @module
 */

import type {
  InviteClient,
  RegisterClient,
  Refusal,
  PasswordAnswer,
  PendingClient,
  Result,
  SetupClient,
  SignInOutcome,
  SignedIn,
} from "./client.js";

type Login = (r: {
  readonly username: string;
  readonly password: string;
}) => Promise<Result<PasswordAnswer>>;

/** Each route's client call, the only place these methods are called. */
const ROUTES = {
  "sign-in": (c: { loginPassword: Login }, q: Parameters<Login>[0]) => c.loginPassword(q),
  "temporary-sign-in": (c: { loginPassword: Login }, q: Parameters<Login>[0]) => c.loginPassword(q),
  "step-up-password": (
    c: { stepUpPassword(r: { readonly password: string }): Promise<unknown> },
    q: { readonly password: string },
  ) => c.stepUpPassword(q),
  "step-up-code": (c: { stepUpCode(code: string): Promise<unknown> }, q: readonly [string]) =>
    c.stepUpCode(q[0]),
  "step-up-passkey": (
    c: { stepUpPasskeyFinish(ceremony: string, credential: unknown): Promise<unknown> },
    q: readonly [string, unknown],
  ) => c.stepUpPasskeyFinish(q[0], q[1]),
  "set-password": (
    c: {
      setPassword(r: {
        readonly current_password?: string;
        readonly password: string;
      }): Promise<Result<unknown>>;
    },
    q: { readonly current_password?: string; readonly password: string },
  ) => c.setPassword(q),
  "remove-password": (
    c: { removePassword(r: { readonly current_password: string }): Promise<Result<void>> },
    q: { readonly current_password: string },
  ) => c.removePassword(q),
  "set-credential": (
    c: { loginSetPassword?(ticket: string, password: string): Promise<Result<SignInOutcome>> },
    q: { readonly ticket: string; readonly password: string },
  ) => call(c.loginSetPassword?.bind(c), q.ticket, q.password),
  "recovery-code": (
    c: { loginRecoveryCode?(ticket: string, code: string): Promise<Result<SignInOutcome>> },
    q: { readonly ticket: string; readonly code: string },
  ) => call(c.loginRecoveryCode?.bind(c), q.ticket, q.code),
  "admin-link": (
    c: {
      oidcLinkByAdmin?(r: {
        readonly attempt: string;
        readonly username: string;
        readonly temporary_password: string;
      }): Promise<Result<SignedIn>>;
    },
    q: { readonly attempt: string; readonly username: string; readonly temporary_password: string },
  ) => call(c.oidcLinkByAdmin?.bind(c), q),
  "invite-accept": (
    c: Pick<InviteClient, "inviteAcceptPassword">,
    q: Parameters<InviteClient["inviteAcceptPassword"]>[0],
  ) => c.inviteAcceptPassword(q),
  "invite-oidc": (c: Pick<InviteClient, "inviteAcceptOIDC">, q: { readonly token: string }) =>
    call(c.inviteAcceptOIDC?.bind(c), q),
  register: (
    c: Pick<RegisterClient, "registerPassword">,
    q: Parameters<RegisterClient["registerPassword"]>[0],
  ) => c.registerPassword(q),
  setup: (c: Pick<SetupClient, "setupPassword">, q: Parameters<SetupClient["setupPassword"]>[0]) =>
    c.setupPassword(q),
  "pending-code": (
    c: Pick<PendingClient, "loginCode">,
    q: { readonly ticket: string; readonly code: string },
  ) => call(c.loginCode?.bind(c), q.ticket, q.code),
  "pending-totp-begin": (
    c: Pick<PendingClient, "pendingTOTPBegin">,
    q: { readonly ticket: string },
  ) => call(c.pendingTOTPBegin?.bind(c), q),
  "pending-totp-finish": (
    c: Pick<PendingClient, "pendingTOTPFinish">,
    q: { readonly ticket: string; readonly code: string },
  ) => call(c.pendingTOTPFinish?.bind(c), q.ticket, q.code),
} as const;

/** The method each route calls, for `sendable`. */
const METHOD = {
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
} as const satisfies Record<keyof typeof ROUTES, string>;

function call<A extends readonly unknown[], T>(
  f: ((...a: A) => Promise<T>) | undefined,
  ...args: A
): Promise<T> {
  return f === undefined ? Promise.reject(new Error("no call")) : f(...args);
}

export type Route = keyof typeof ROUTES;
type ClientOf<R extends Route> = Parameters<(typeof ROUTES)[R]>[0];
type RequestOf<R extends Route> = Parameters<(typeof ROUTES)[R]>[1];
type AnswerOf<R extends Route> = Awaited<ReturnType<(typeof ROUTES)[R]>>;

/** Why a call stayed home: its flow ended, or the page is not HTTPS,
 *  where access refuses every credential route. */
type Why = "ended" | "https";

/** The rejection of a call `send` kept home. */
export class Withheld extends Error {
  constructor(readonly why: Why) {
    super(`withheld: ${why}`);
  }
}

/** What `send` checks a call against. */
export interface Gate {
  /** Aborts once the flow the call belongs to ends. Default: never. */
  readonly signal?: AbortSignal | undefined;
  /** Told that a call stayed home for want of HTTPS, before its closure
   *  rejects, so the screen can say so rather than show a failure. */
  readonly withheld?: (why: "https") => void;
}

/** `gate` that remembers whether it last kept a call home, until `clear`. */
export function watched(gate: Omit<Gate, "withheld">): Gate & {
  readonly why: () => "https" | undefined;
  readonly clear: () => void;
} {
  let why: "https" | undefined;
  return {
    ...gate,
    withheld: (w) => {
      why = w;
    },
    why: () => why,
    clear: () => {
      why = undefined;
    },
  };
}

/**
 * True when the page's own address is `https:` and the browser reads it as
 * a secure context. An `http://localhost` port is a secure context too, and
 * a framed HTTPS page under a plain parent is not one; access refuses
 * either a credential, so the screens send and draw none there.
 */
export function secureTransport(): boolean {
  return globalThis.isSecureContext && globalThis.origin.startsWith("https:");
}

/** The answer access gives a credential call over plain HTTP, for a screen
 *  that decides before sending one. */
export const PLAIN: Refusal = {
  ok: false,
  status: 403,
  error: "auth_https_required",
  code: "auth_https_required",
};

/** True when `client` has the method `route` calls. */
export function sendable(client: object, route: Route): boolean {
  return typeof (client as Record<string, unknown>)[METHOD[route]] === "function";
}

/**
 * The work to hand the runner for `route`: as the runner calls it, it
 * checks that the flow is on and the page is HTTPS, and sends `q` on
 * `client` only then; otherwise it rejects with `Withheld`.
 */
export function send<R extends Route>(
  gate: Gate,
  route: R,
  client: ClientOf<R>,
  q: RequestOf<R>,
): () => Promise<AnswerOf<R>> {
  return () => {
    if (gate.signal?.aborted === true) {
      return Promise.reject(new Withheld("ended"));
    }
    if (!secureTransport()) {
      gate.withheld?.("https");
      return Promise.reject(new Withheld("https"));
    }
    const go = ROUTES[route] as (c: ClientOf<R>, q: RequestOf<R>) => Promise<AnswerOf<R>>;
    return go(client, q);
  };
}
