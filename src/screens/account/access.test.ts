import * as access from "@cplieger/access";
import type { ApiResult } from "@cplieger/reactive/fetch";
import { expect, it, vi } from "vitest";

import type {
  AccessSettingsClient,
  InviteAccess,
  InviteClient,
  LogClient,
  RegisterAccess,
  RegisterClient,
  Result,
  SecurityAccess,
  SecurityClient,
  SetupAccess,
  SetupClient,
  SignInAccess,
  SignInClient,
  StepUpAccess,
  StepUpClient,
  UsersClient,
} from "./client.js";
import { Fake, STEP_UP_CEREMONY } from "./test-helpers/fake.js";

// typecheck:tests compiles these against the pinned @cplieger/access, so a
// structural type that drifts from the release fails there.
const fits = <T>(value: T): T => value;

export function hostPasses(client: access.AuthClient, answer: ApiResult<number>): unknown[] {
  return [
    fits<Result<number>>(answer),
    fits<SignInClient>(client),
    fits<SetupClient>(client),
    fits<StepUpClient>(client),
    fits<SecurityClient>(client),
    fits<LogClient>(client),
    fits<InviteClient>(client),
    fits<RegisterClient>(client),
    fits<UsersClient>(client),
    fits<AccessSettingsClient>(client),
    fits<SignInAccess<access.AuthClient>>(access),
    fits<SetupAccess<access.AuthClient>>(access),
    fits<StepUpAccess<access.AuthClient>>(access),
    fits<SecurityAccess<access.AuthClient>>(access),
    fits<InviteAccess<access.AuthClient>>(access),
    fits<RegisterAccess<access.AuthClient>>(access),
    // The fake's step-up begin answers the dictionary its route answers.
    fits<access.CeremonyResponse<PublicKeyCredentialRequestOptionsJSON>>(STEP_UP_CEREMONY),
  ];
}

it("finds every function the screens call in the access module", () => {
  const called = [
    "loginSecondPasskey",
    "loginSetPasskey",
    "passkeyProof",
    "passkeySupport",
    "pendingPasskey",
    "readOIDCReturn",
    "oidcSignInURL",
    "registerPasskey",
    "sendSignals",
    "signInWithPasskey",
    "signUpWithPasskey",
    "storePasswordCredential",
    "takeFragmentToken",
    "withStepUp",
  ] as const;
  for (const name of called) {
    expect(typeof access[name], name).toBe("function");
  }
  expect(typeof access.continuation.put).toBe("function");
  expect(typeof access.continuation.take).toBe("function");
});

it("reads a single sign-on return in the fake as the pinned access does", () => {
  const search = "?auth_error=auth_session_required";
  expect(new Fake().access().readOIDCReturn(search)).toEqual(access.readOIDCReturn(search));
  expect(access.readOIDCReturn(search)).toEqual({ kind: "error", code: undefined });
});

// passkeysWork runs only once passkeySupport answers webauthn; a page that is
// not a secure context has no PublicKeyCredential
// (https://www.w3.org/TR/webauthn-3/#sctn-api), so it never gets that far.
it("answers no passkey on a page with no WebAuthn API", async () => {
  vi.stubGlobal("PublicKeyCredential", undefined);
  await expect(access.passkeySupport()).resolves.toEqual({ webauthn: false, conditional: false });
});
