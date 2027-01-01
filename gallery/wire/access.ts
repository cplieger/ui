/**
 * access.ts — the gallery's `@cplieger/access`, which the build puts in the
 * package's place: the package itself, with what reaches the browser's
 * passkeys, storage and address made up.
 */

import type * as real from "@cplieger/access";
import { withStepUp as run, type AuthClient, type Settled } from "@cplieger/access";

export * from "@cplieger/access";

export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** What the passkeys of a card's client answer, each set where its screen
 *  asks for one. */
export interface Passkeys {
  readonly signIn?: () => real.PasskeySignInOutcome;
  readonly register?: (proof?: real.SecondFactorProof) => real.RegisterOutcome;
  readonly signUp?: () => real.PasskeyEnrolmentOutcome;
}

const PASSKEYS = new WeakMap<object, Passkeys>();

/** A client that answers `calls`, all a card's screen makes. */
export function clientOf(calls: Partial<AuthClient>, passkeys: Passkeys = {}): AuthClient {
  const client = Object.assign(calls, {
    prefix: "/api/auth",
    // The screens ask it who is signed in, past `me()`.
    request: () => client.me(),
  }) as AuthClient;
  PASSKEYS.set(client, passkeys);
  return client;
}

export const ok = <T>(data: T): Settled<T> =>
  ({ ok: true, status: 200, data, headers: new Headers() }) as Settled<T>;

/** mika's sign-in, which every step that ends one answers. */
export const SIGNED_IN: real.SignedInResponse = {
  user: {
    id: 1,
    username: "mika@home",
    address_confirmed: false,
    rights: [],
    oidc_linked: true,
    owner: false,
    created_at: "2026-10-01T10:00:00Z",
  },
  session_id: "s1",
};

/** A prompt the person closed, for a card that says nothing of passkeys. */
const CLOSED = { kind: "cancelled" } as const;

const asked = async <T>(client: object, of: (p: Passkeys) => T | undefined): Promise<T> => {
  await wait(900);
  return of(PASSKEYS.get(client) ?? {}) ?? (CLOSED as T);
};

export const passkeySupport: typeof real.passkeySupport = () =>
  Promise.resolve({ webauthn: true, conditional: false });
export const signInWithPasskey: typeof real.signInWithPasskey = (c) =>
  asked(c, (p) => p.signIn?.());
const step = async () => {
  await wait(900);
  return { kind: "answered", result: { signed_in: SIGNED_IN } } as const;
};
export const loginSecondPasskey: typeof real.loginSecondPasskey = step;
export const pendingPasskey: typeof real.pendingPasskey = step;
export const loginSetPasskey: typeof real.loginSetPasskey = async () => {
  await wait(900);
  return { kind: "answered", result: { credential_set: {} } };
};
export const registerPasskey: typeof real.registerPasskey = (c, proof) =>
  asked(c, (p) => p.register?.(proof));
export const signUpWithPasskey: typeof real.signUpWithPasskey = (c) =>
  asked(c, (p) => p.signUp?.());
export const acceptInviteWithPasskey: typeof real.acceptInviteWithPasskey = async () => {
  await wait(900);
  return { kind: "signed-in", result: SIGNED_IN };
};
export const passkeyProof: typeof real.passkeyProof = async () => {
  await wait(900);
  return { kind: "proof", proof: { ceremony: "c1", assertion: {} as never } };
};
export const sendSignals: typeof real.sendSignals = () => Promise.resolve();
export const storePasswordCredential: typeof real.storePasswordCredential = () => Promise.resolve();
export const takeFragmentToken: typeof real.takeFragmentToken = () => undefined;

/** A card holds nothing across a provider it never leaves for; the one that
 *  shows a return finds its action. */
export const continuation: typeof real.continuation = {
  put: () => "gallerygallerygallery0",
  take: () => ({ screen: "security", action: "key-revoke-14", user: 1 }),
};

let steps = 0;
/** The package's step-up, its passkey made up: the first press of two runs
 *  out of time. */
export const withStepUp: typeof real.withStepUp = async (client, action, o) => {
  let passkey = false;
  const answer = await run(client, action, {
    ...o,
    prompt: async (...asks) => {
      const choice = await o.prompt(...asks);
      passkey = choice === "passkey";
      return passkey ? "cancel" : choice;
    },
  });
  if (!passkey) {
    return answer;
  }
  await wait(900);
  steps += 1;
  return steps % 2 === 1
    ? { kind: "step-up-failed", error: { kind: "timeout" } }
    : { kind: "done", result: await action() };
};
