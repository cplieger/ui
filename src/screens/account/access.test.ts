import * as access from "@cplieger/access";
import { expect, it } from "vitest";

import { Fake } from "./test-helpers/fake.js";

it("puts the running test's fake before the package's functions, and leaves the others", async () => {
  const fake = new Fake().answer("passkeySupport", { webauthn: false, conditional: true });
  void fake.client;
  await expect(access.passkeySupport()).resolves.toEqual({ webauthn: false, conditional: true });
  expect(fake.named("passkeySupport")).toHaveLength(1);
  expect(access.readOIDCReturn("?auth_error=auth_oidc_state_lost")).toEqual({
    kind: "error",
    code: "auth_oidc_state_lost",
  });
});
