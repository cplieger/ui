/**
 * The route table: the one file that names a client method carrying a
 * credential. Only the credential module imports it (eslint.config.mjs).
 * @module
 */

import type {
  InviteClient,
  PasswordAnswer,
  PendingClient,
  Result,
  SetupClient,
  SignInOutcome,
  SignedIn,
} from "../client.js";

interface Ticket {
  readonly ticket: string;
}
type Finished = readonly [ceremony: string, credential: unknown];
/** A ceremony half the host's client has and the screens' types omit:
 *  `@cplieger/access` calls it on the client it is given. */
type Ceremony<M extends string> = Readonly<Partial<Record<M, (r: Ticket) => Promise<unknown>>>>;
type Finish<M extends string> = Readonly<
  Partial<Record<M, (ceremony: string, credential: unknown) => Promise<unknown>>>
>;

type Login = (r: {
  readonly username: string;
  readonly password: string;
}) => Promise<Result<PasswordAnswer>>;

/** Each route's client call, the only place these methods are called. */
export const ROUTES = {
  "sign-in": (c: { loginPassword: Login }, q: Parameters<Login>[0]) => c.loginPassword(q),
  "temporary-sign-in": (c: { loginPassword: Login }, q: Parameters<Login>[0]) => c.loginPassword(q),
  "fresh-sign-in": (c: { loginPassword: Login }, q: Parameters<Login>[0]) => c.loginPassword(q),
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
        readonly username: string;
        readonly temporary_password: string;
      }): Promise<Result<SignedIn>>;
    },
    q: { readonly username: string; readonly temporary_password: string },
  ) => call(c.oidcLinkByAdmin?.bind(c), q),
  "invite-accept": (
    c: Pick<InviteClient, "inviteAcceptPassword">,
    q: Parameters<InviteClient["inviteAcceptPassword"]>[0],
  ) => c.inviteAcceptPassword(q),
  "invite-oidc": (c: Pick<InviteClient, "inviteAcceptOIDC">, q: { readonly token: string }) =>
    call(c.inviteAcceptOIDC?.bind(c), q),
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
  "second-passkey-begin": (c: Ceremony<"loginSecondPasskeyBegin">, q: Ticket) =>
    call(c.loginSecondPasskeyBegin?.bind(c), q),
  "second-passkey-finish": (c: Finish<"loginSecondPasskeyFinish">, q: Finished) =>
    call(c.loginSecondPasskeyFinish?.bind(c), q[0], q[1]),
  "set-passkey-begin": (c: Ceremony<"loginSetPasskeyBegin">, q: Ticket) =>
    call(c.loginSetPasskeyBegin?.bind(c), q),
  "set-passkey-finish": (c: Finish<"loginSetPasskeyFinish">, q: Finished) =>
    call(c.loginSetPasskeyFinish?.bind(c), q[0], q[1]),
  "enrol-passkey-begin": (c: Ceremony<"pendingPasskeyBegin">, q: Ticket) =>
    call(c.pendingPasskeyBegin?.bind(c), q),
  "enrol-passkey-finish": (c: Finish<"pendingPasskeyFinish">, q: Finished) =>
    call(c.pendingPasskeyFinish?.bind(c), q[0], q[1]),
} as const;

/** The halves of each pending passkey ceremony `@cplieger/access` runs,
 *  begin first. */
export const CEREMONY = {
  second: ["second-passkey-begin", "second-passkey-finish"],
  set: ["set-passkey-begin", "set-passkey-finish"],
  enrol: ["enrol-passkey-begin", "enrol-passkey-finish"],
} as const;

/** The method each route calls, for `sendable` and the step-up proxy. */
export const METHOD = {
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
} as const satisfies Record<keyof typeof ROUTES, string>;

function call<A extends readonly unknown[], T>(
  f: ((...a: A) => Promise<T>) | undefined,
  ...args: A
): Promise<T> {
  return f === undefined ? Promise.reject(new Error("no call")) : f(...args);
}

export type Route = keyof typeof ROUTES;
export type ClientOf<R extends Route> = Parameters<(typeof ROUTES)[R]>[0];
export type RequestOf<R extends Route> = Parameters<(typeof ROUTES)[R]>[1];
export type AnswerOf<R extends Route> = Awaited<ReturnType<(typeof ROUTES)[R]>>;
