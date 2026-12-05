/**
 * The one way out for a password, a temporary password, a setup or
 * recovery credential, a sign-in step's code, an invite, and a step-up's
 * proof. `send` hands the runner a closure that decides, as the runner
 * calls it, whether the call may go: the flow is on, and on a plain page
 * the state the form was drawn from lets the password cross. No other
 * file calls these client methods.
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
} from "./client.js";
import type { Policy } from "./screen.js";

type Login = (r: {
  readonly username: string;
  readonly password: string;
}) => Promise<Result<PasswordAnswer>>;

/** Each route's client call, the only place these methods are called. */
const ROUTES = {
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
} as const;

/** The method each route calls, for `sendable` and the step-up proxy. */
const METHOD = {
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

/** Why a call stayed home: its flow ended, the state the form was drawn
 *  from keeps its password off a plain page, or the value reads as a
 *  temporary password where one must not cross in clear. */
export type Why = "ended" | "https" | "temporary";

/** The rejection of a call `send` kept home. */
export class Withheld extends Error {
  constructor(readonly why: Why) {
    super(`withheld: ${why}`);
  }
}

/** What `send` checks a call against. */
export interface Gate {
  /** The state the form was drawn from. */
  readonly policy: Policy;
  /** Aborts once the flow the call belongs to ends. Default: never. */
  readonly signal?: AbortSignal | undefined;
  /** `@cplieger/access`'s `looksLikeTemporaryPassword`. */
  readonly recognise?: (value: string) => boolean;
  /** Told why a call stayed home, before its closure rejects, so the
   *  screen can say so rather than show a failure. */
  readonly withheld?: (why: Exclude<Why, "ended">) => void;
}

/** `gate` that remembers why it last kept a call home, until `clear`. */
export function watched(gate: Omit<Gate, "withheld">): Gate & {
  readonly why: () => Exclude<Why, "ended"> | undefined;
  readonly clear: () => void;
} {
  let why: Exclude<Why, "ended"> | undefined;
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

/** True when `client` has the method `route` calls. */
export function sendable(client: object, route: Route): boolean {
  return typeof (client as Record<string, unknown>)[METHOD[route]] === "function";
}

/** The step-up write `withStepUp` calls as `prop`, if `prop` is one. */
export function stepUpRoute(
  prop: string | symbol,
): "step-up-password" | "step-up-code" | "step-up-passkey" | undefined {
  switch (prop) {
    case METHOD["step-up-password"]:
      return "step-up-password";
    case METHOD["step-up-code"]:
      return "step-up-code";
    case METHOD["step-up-passkey"]:
      return "step-up-passkey";
    default:
      return undefined;
  }
}

/** The routes that carry a password, the only ones a plain page holds. */
const PASSWORDS: ReadonlySet<Route> = new Set<Route>([
  "sign-in",
  "temporary-sign-in",
  "fresh-sign-in",
  "step-up-password",
  "set-password",
  "remove-password",
  "set-credential",
  "admin-link",
  "invite-accept",
  "setup",
]);

/** The routes whose password may be one an admin issued, which the
 *  recogniser reads. */
const RECOGNISED: ReadonlySet<Route> = new Set<Route>([
  "sign-in",
  "fresh-sign-in",
  "step-up-password",
]);

/** Why `route` may not send `q` from this page, or undefined. The page's
 *  transport cannot change while it lives, so only a plain page holds
 *  anything, and only a password. */
function refusal<R extends Route>(
  gate: Gate,
  route: R,
  q: RequestOf<R>,
): Exclude<Why, "ended"> | undefined {
  if (globalThis.isSecureContext || !PASSWORDS.has(route)) {
    return undefined;
  }
  const p = gate.policy;
  const password = (q as { readonly password?: string }).password ?? "";
  const recognised = (): boolean => gate.recognise === undefined || gate.recognise(password);
  if (p.kind !== "valid") {
    // Only a step-up runs with no state: the server decides, except for a
    // value the recogniser reads as temporary.
    return route !== "step-up-password" || p.kind === "invalid"
      ? "https"
      : gate.recognise?.(password) === true
        ? "temporary"
        : undefined;
  }
  const s = p.state;
  if (
    route === "invite-accept" ||
    s.https_required.includes("password") ||
    (route === "setup" && s.https_required.includes("setup"))
  ) {
    return "https";
  }
  if (s.temporary_password_https_only !== true) {
    return undefined;
  }
  if (route === "temporary-sign-in" || route === "admin-link") {
    return "https";
  }
  if (route === "fresh-sign-in" && !s.password_login) {
    // Only a temporary password could sign in here.
    return "https";
  }
  return RECOGNISED.has(route) && recognised() ? "temporary" : undefined;
}

/**
 * The work to hand the runner for `route`: as the runner calls it, it
 * checks that the flow is on and, on a plain page, that the gate's state
 * lets the password cross, and sends `q` on `client` only then; otherwise
 * it rejects with `Withheld`.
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
    const why = refusal(gate, route, q);
    if (why !== undefined) {
      gate.withheld?.(why);
      return Promise.reject(new Withheld(why));
    }
    const go = ROUTES[route] as (c: ClientOf<R>, q: RequestOf<R>) => Promise<AnswerOf<R>>;
    return go(client, q);
  };
}
