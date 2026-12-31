import type { PendingLinkResponse, StateResponse } from "@cplieger/access";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { noteRefusal } from "./passkey-page.js";
import { whileBusy } from "./test-helpers/busy.js";
import { leaveAndReturn } from "./test-helpers/cached.js";
import {
  everyMethod,
  Fake,
  meWith,
  MIKA,
  noSSO,
  ok,
  refuse,
  signedIn,
} from "./test-helpers/fake.js";
import { formsOf, submitsNatively } from "./test-helpers/native.js";
import { firstNotice } from "./test-helpers/notices.js";
import {
  button,
  drawn,
  endScreen,
  input,
  mount,
  noticeOf,
  signIn,
  useSignIn,
  type Options,
} from "./test-helpers/sign-in.js";

useSignIn();

const RETURN = "?oidc=not_linked";
const ONLY: StateResponse = {
  ...noSSO(everyMethod),
  setup_required: false,
  passkeys: true,
  oidc_provider: "Authelia",
  secure: true,
  totp: true,
  sso: "only",
};
const EXPIRED =
  "Your sign-in with Authelia ended: it timed out, or a newer sign-in in this browser replaced it. Sign in again.";
const NOT_ADMITTED = "This app does not admit this account. Ask an administrator.";
const REPLACED = "This sign-in was replaced by a newer one.";
/** A pending read once the identity ended. */
const GONE = refuse(404, "not_found");
/** Every single sign-on call but the pending read: none may follow an
 *  ended attempt. */
const sent = (fake: Fake): string[] =>
  fake.calls.map((c) => c.name).filter((n) => n.startsWith("oidc") && n !== "oidcPending");
const CAN_CREATE = ok<PendingLinkResponse>({
  attempt: "attempt-1",
  issuer: "https://id.example",
  username_hint: "mika@example.com",
  can_create: true,
  suggested_username: "mika",
  fresh: true,
});
/** The fake's own pending identity. */
const PENDING = ok<PendingLinkResponse>({
  attempt: "attempt-1",
  issuer: "https://id.example",
  username_hint: "mika@example.com",
  can_create: false,
  fresh: true,
});

function linkScreen(
  fake = new Fake(),
  options: Options = {},
): { panel: HTMLElement; fake: Fake; went: string[] } {
  const went: string[] = [];
  const { panel } = mount(fake, {
    search: RETURN,
    linkReturn: "/security",
    onSignedIn: ({ next }) => {
      went.push(next);
    },
    ...options,
  });
  return { panel, fake, went };
}

const errorOf = (panel: HTMLElement, name: string): string => {
  const field = input(panel, name);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  return field.closest(".cp-field")?.querySelector(".cp-field-error")?.textContent ?? "";
};

const headings = (panel: HTMLElement): string[] =>
  [...panel.querySelectorAll("h1, h2")].map((h) => h.textContent);

describe("mountSignIn: link this identity", () => {
  it("never submits a form natively once its signal aborts", async () => {
    const fake = new Fake().always("state", ok(ONLY)).answer("oidcPending", CAN_CREATE);
    const { panel } = linkScreen(fake);
    await drawn(panel);
    const admin = input(panel, "temporary_password").form;
    const create = input(panel, "new_username").form;
    expect(admin).not.toBeNull();
    expect(create).not.toBeNull();
    expect(admin).not.toBe(create);
    endScreen();
    for (const form of formsOf(panel)) {
      expect(await submitsNatively(form)).toBe(false);
    }
    expect(formsOf(panel)).toEqual(expect.arrayContaining([admin, create]));
  });

  it("warns when the session here ended because it was used from two places", async () => {
    const fake = new Fake()
      .answer("me", refuse(401, "auth_session_expired", "old_cookie"))
      .answer("oidcPending", GONE);
    const { panel } = linkScreen(fake);
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
    expect(noticeOf(panel)?.textContent).toContain("Your sign-in was used from two places");
  });

  it("names the identity and offers the account's own ways in, never single sign-on", async () => {
    const { panel, fake } = linkScreen();
    await drawn(panel);
    expect(headings(panel)).toEqual(["Link this identity", "Link to an existing account"]);
    expect(panel.textContent).toContain("You signed in with Authelia as mika@example.com.");
    expect(panel.textContent).toContain(
      "Sign in to that account here, then sign in with Authelia once more to link it.",
    );
    expect(input(panel, "password")).not.toBeNull();
    expect(button(panel, "Sign in with a passkey")).toBeDefined();
    expect(button(panel, "Continue with Authelia")).toBeUndefined();
    expect(panel.textContent).not.toContain("Create a new account");
    expect(noticeOf(panel)).toBeNull();
    expect(fake.named("oidcPending")).toHaveLength(1);
  });

  it("says why no passkey is offered when the browser refused the account's only way in", async () => {
    noteRefusal({ kind: "failed", error: "SecurityError" });
    const fake = new Fake().always("state", ok({ ...ONLY, sso: "alongside" }));
    const { panel } = linkScreen(fake, {
      parts: ["passkeys", "single-sign-on", "pending-link"],
    });
    await drawn(panel);
    expect(button(panel, "passkey")).toBeUndefined();
    expect(panel.textContent).toContain(
      "The browser refused passkeys on this page, so it no longer offers them.",
    );
    expect(panel.textContent).not.toContain("Sign-in is turned off");
    expect(button(panel, "Continue with Authelia")).toBeDefined();
  });

  it("names the identity without a name when the provider sent none", async () => {
    const fake = new Fake().answer(
      "oidcPending",
      ok<PendingLinkResponse>({
        attempt: "attempt-1",
        issuer: "https://id.example",
        can_create: false,
        fresh: true,
      }),
    );
    const { panel } = linkScreen(fake);
    await drawn(panel);
    expect(panel.textContent).toContain("You signed in with Authelia.");
  });

  it("offers no new account while the app provisions none for this identity", async () => {
    const fake = new Fake().answer(
      "oidcPending",
      ok<PendingLinkResponse>({
        attempt: "attempt-1",
        issuer: "https://id.example",
        can_create: false,
        fresh: true,
      }),
    );
    const { panel } = linkScreen(fake);
    await drawn(panel);
    expect(panel.textContent).toContain("You signed in with Authelia.");
    expect(headings(panel)).not.toContain("Create a new account");
    expect(fake.named("oidcCreatePending")).toHaveLength(0);
  });

  it("starts the link flow once the person signs in, reading nothing more", async () => {
    const navigated: string[] = [];
    const { panel, fake, went } = linkScreen(new Fake(), {
      linkReturn: "/settings/account",
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=link"]);
    });
    expect(fake.named("loginPassword")).toHaveLength(1);
    expect(fake.named("oidcStartLink").map((c) => c.args)).toEqual([
      [{ redirect: "/settings/account" }],
    ]);
    expect(fake.named("oidcPending")).toHaveLength(1);
    expect(went).toEqual([]);
  });

  it("draws the ordinary sign-in on the page Back brings back after the link flow started", async () => {
    const navigated: string[] = [];
    const { panel, fake } = linkScreen(new Fake(), {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=link"]);
    });
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(headings(panel)).toEqual(["Sign in"]);
      expect(panel.getAttribute("aria-busy")).toBeNull();
    });
    expect(fake.named("oidcPending")).toHaveLength(1);
  });

  it("offers a plain sign-in that says where to link after it, while the host names no page for the link to return to", async () => {
    const fake = new Fake().answer("oidcPending", CAN_CREATE);
    const went: string[] = [];
    const { panel } = mount(fake, {
      search: RETURN,
      place: "Account",
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    expect(headings(panel)).toEqual([
      "Link this identity",
      "Link to an existing account",
      "Create a new account",
    ]);
    expect(panel.textContent).toContain(
      "Sign in to that account here, then link this identity in Account.",
    );
    expect(button(panel, "Sign in with a passkey")).toBeDefined();
    await signIn(panel);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(sent(fake)).toEqual([]);
  });

  it("keeps the ordinary sign-in, saying the identity is not linked, on a page with no way to link it", async () => {
    const state = { ...everyMethod, passkeys: false, passkey_login: false };
    const fake = new Fake().always("state", ok(state));
    const { panel } = mount(fake, { search: RETURN, parts: ["single-sign-on", "pending-link"] });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(noticeOf(panel)?.textContent).toBe(
      "This Authelia identity is not linked to an account here. Sign in another way, then link it in Security.",
    );
    expect(button(panel, "Continue with Authelia")).toBeDefined();
  });

  it("refuses a link return off this origin before drawing", () => {
    expect(() => linkScreen(new Fake(), { linkReturn: "https://other.example/" })).toThrow(
      RangeError,
    );
  });

  it.each([
    ["auth_oidc_unavailable", 503, "Single sign-on is unavailable right now."],
    ["accounts_unavailable", 503, "Sign-in is unavailable right now."],
  ] as const)(
    "signs in but says why %s stopped the link flow, with Continue",
    async (code, status, words) => {
      const navigated: string[] = [];
      const fake = new Fake().answer("oidcStartLink", refuse(status, code));
      const { panel, went } = linkScreen(fake, {
        navigate: (url) => {
          navigated.push(url);
        },
      });
      await drawn(panel);
      await signIn(panel);
      await vi.waitFor(() => {
        expect(noticeOf(panel)?.textContent).toContain(words);
      });
      expect(went).toEqual([]);
      expect(navigated).toEqual([]);
      const go = button(panel, "Continue");
      expect(document.activeElement).toBe(go);
      await userEvent.click(go);
      expect(went).toEqual(["/"]);
    },
  );

  it("ends the attempt on a pending read's auth_not_found, sending nothing", async () => {
    const fake = new Fake().answer("oidcPending", refuse(404, "not_found"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
    expect(noticeOf(panel)?.textContent).toBe(EXPIRED);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(button(panel, "Continue with Authelia")).toBeDefined();
    expect(fake.named("oidcPending")).toHaveLength(1);
    expect(sent(fake)).toEqual([]);
  });

  it("ends the attempt on a return's auth_error=not_found, reading nothing", async () => {
    const { panel, fake } = linkScreen(new Fake(), { search: "?auth_error=not_found" });
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
    expect(noticeOf(panel)?.textContent).toBe(EXPIRED);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(fake.named("oidcPending")).toHaveLength(0);
    expect(sent(fake)).toEqual([]);
  });

  it("words the identity as before when the host mounts no pending link", async () => {
    const { panel, fake } = linkScreen(new Fake(), {
      parts: ["password", "passkeys", "single-sign-on"],
      place: "Security",
    });
    await drawn(panel);
    expect(noticeOf(panel)?.textContent).toBe(
      "This Authelia identity is not linked to an account here. Sign in another way, then link it in Security.",
    );
    expect(fake.named("oidcPending")).toHaveLength(0);
  });
});

describe("mountSignIn: create a new account for the identity", () => {
  it("fills the provider's username and creates the account", async () => {
    const fake = new Fake().answer("oidcPending", CAN_CREATE);
    const { panel, went } = linkScreen(fake);
    await drawn(panel);
    expect(headings(panel)).toEqual([
      "Link this identity",
      "Link to an existing account",
      "Create a new account",
    ]);
    expect(input(panel, "new_username").value).toBe("mika");
    await userEvent.fill(input(panel, "new_username"), "mika-k");
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("oidcCreatePending")[0]?.args).toEqual([
      { attempt: "attempt-1", username: "mika-k" },
    ]);
    expect(fake.named("oidcStartLink")).toHaveLength(0);
  });

  it("asks for a username before sending", async () => {
    const fake = new Fake().answer("oidcPending", CAN_CREATE);
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.clear(input(panel, "new_username"));
    await userEvent.click(button(panel, "Create account"));
    expect(errorOf(panel, "new_username")).toBe("Enter an email address.");
    expect(fake.named("oidcCreatePending")).toHaveLength(0);
  });

  it.each([
    ["auth_username_taken", undefined, "That address is taken. Choose another."],
    [
      "auth_username_invalid",
      "disallowed_character",
      "This address contains a character that cannot be used.",
    ],
  ] as const)("shows %s on the username", async (code, reason, words) => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(409, code, reason));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(errorOf(panel, "new_username")).toBe(words);
    });
  });

  it("ends the attempt on the submit's auth_not_found, sending nothing more", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE, GONE)
      .answer("oidcCreatePending", refuse(404, "not_found"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(EXPIRED);
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(button(panel, "Continue with Authelia")).toBeDefined();
    expect(fake.named("oidcPending")).toHaveLength(2);
    expect(sent(fake)).toEqual(["oidcCreatePending"]);
  });

  it("sends nothing more from the ended attempt's form when the read after it fails", async () => {
    const fake = new Fake()
      .answer("state", ok(everyMethod), refuse(503, "accounts_unavailable"))
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(404, "not_found"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    const create = button(panel, "Create account") as HTMLButtonElement;
    await userEvent.click(create);
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(2);
    });
    await drawn(panel);
    create.form?.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent(fake)).toEqual(["oidcCreatePending"]);
  });

  it("ends the attempt when the admission rule refuses the identity", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(403, "auth_forbidden", "not_admitted"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(NOT_ADMITTED);
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(fake.named("oidcPending")).toHaveLength(1);
    expect(sent(fake)).toEqual(["oidcCreatePending"]);
  });

  it("says single sign-on is unavailable when Create answers so", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(503, "auth_oidc_unavailable"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
      );
    });
  });

  it("drops Create when new accounts by single sign-on were turned off", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(403, "auth_forbidden", "provisioning_disabled"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "New accounts by single sign-on are turned off. Ask an administrator.",
      );
    });
    expect(headings(panel)).not.toContain("Create a new account");
  });

  it("holds Create through a rate limit's wait", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(429, "rate_limited", undefined, { "Retry-After": "42" }));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    const first = firstNotice(panel);
    await userEvent.click(button(panel, "Create account"));
    expect(await first).toBe("Too many attempts. Try again in 0:42.");
    expect(button(panel, "Create account").getAttribute("aria-disabled")).toBe("true");
  });

  it("hands on once when the autofill's pick signs in after the account was created", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .answer("signInWithPasskey", () => late.promise);
    const { panel, went } = linkScreen(fake);
    await drawn(panel);
    expect(fake.named("signInWithPasskey")).toHaveLength(1);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    late.resolve({ kind: "signed-in", result: signedIn });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(went).toEqual(["/"]);
    expect(fake.named("oidcStartLink")).toHaveLength(0);
  });

  it("draws no refusal of Create that answers after the autofill's pick signed in", async () => {
    const late = Promise.withResolvers<unknown>();
    const created = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .answer("signInWithPasskey", () => late.promise)
      .answer("oidcCreatePending", () => created.promise);
    const navigated: string[] = [];
    const { panel, went } = linkScreen(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    late.resolve({ kind: "signed-in", result: signedIn });
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=link"]);
    });
    created.resolve(refuse(409, "auth_username_taken"));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(input(panel, "new_username").getAttribute("aria-invalid")).toBeNull();
    expect(fake.named("oidcCreatePending")).toHaveLength(1);
    expect(fake.named("oidcStartLink")).toHaveLength(1);
    expect(navigated).toHaveLength(1);
    expect(went).toEqual([]);
  });
});

describe("mountSignIn: link with the owner's temporary password", () => {
  const onlyFake = (): Fake => new Fake().always("state", ok(ONLY));

  it("asks for the account's username and temporary password under single sign-on only", async () => {
    const { panel, fake, went } = linkScreen(onlyFake());
    await drawn(panel);
    expect(panel.textContent).toContain(
      "Enter the account's email address and the temporary password the app's owner gave you.",
    );
    expect(input(panel, "password")).toBeNull();
    const secret = input(panel, "temporary_password");
    expect(secret.type).toBe("password");
    expect(secret.getAttribute("autocomplete")).toBe("one-time-code");
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.fill(secret, "ABCD-2345-EFGH-6789"); // gitleaks:allow
    await userEvent.click(button(panel, "Link account"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("oidcLinkByAdmin")[0]?.args).toEqual([
      { attempt: "attempt-1", username: "mika", temporary_password: "ABCD-2345-EFGH-6789" }, // gitleaks:allow
    ]);
    expect(fake.named("oidcStartLink")).toHaveLength(0);
  });

  it("marks empty fields and sends nothing", async () => {
    const { panel, fake } = linkScreen(onlyFake());
    await drawn(panel);
    await userEvent.click(button(panel, "Link account"));
    expect(errorOf(panel, "username")).toBe("Enter an email address.");
    expect(errorOf(panel, "temporary_password")).toBe("Enter the temporary password.");
    expect(fake.named("oidcLinkByAdmin")).toHaveLength(0);
  });

  const send = async (panel: HTMLElement): Promise<void> => {
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.fill(input(panel, "temporary_password"), "ABCD-2345-EFGH-6789");
    await userEvent.click(button(panel, "Link account"));
  };

  it("says the pair is wrong while the mode is still single sign-on only", async () => {
    const fake = onlyFake().answer("oidcLinkByAdmin", refuse(401, "auth_invalid_credentials"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The email address or temporary password is wrong.",
      );
    });
    expect(document.activeElement).toBe(input(panel, "temporary_password"));
  });

  it.each([
    ["auth_identity_taken", 409, "That identity is linked to another account."],
    [
      "auth_already_linked",
      409,
      "Your account already has a single sign-on identity. Unlink it first.",
    ],
    [
      "auth_oidc_unavailable",
      503,
      "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
    ],
  ] as const)("words the admin link's %s and keeps the form", async (code, status, words) => {
    const fake = onlyFake().answer("oidcLinkByAdmin", refuse(status, code));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    expect(button(panel, "Link account")).toBeDefined();
  });

  it("offers signing in to the account once the mode is no longer single sign-on only", async () => {
    const fake = new Fake()
      .answer("state", ok(ONLY))
      .answer("oidcLinkByAdmin", refuse(401, "auth_invalid_credentials"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "This way of linking is not available now. Sign in to the account and link from it.",
      );
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Link this identity", "Link to an existing account"]);
    expect(input(panel, "password")).not.toBeNull();
    expect(input(panel, "temporary_password")).toBeNull();
  });

  it("ends the attempt on the submit's auth_not_found, sending nothing more", async () => {
    const fake = onlyFake()
      .answer("oidcPending", PENDING, GONE)
      .answer("oidcLinkByAdmin", refuse(404, "not_found"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(EXPIRED);
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(button(panel, "Sign in with Authelia")).toBeDefined();
    expect(fake.named("oidcPending")).toHaveLength(2);
    expect(sent(fake)).toEqual(["oidcLinkByAdmin"]);
  });

  it("keeps the form and its values when the read after a refusal is refused, and Retry draws it again with why it read", async () => {
    const NOT_NOW =
      "This way of linking is not available now. Sign in to the account and link from it.";
    const fake = new Fake()
      .answer("state", ok(ONLY), ok(everyMethod), refuse(503, "accounts_unavailable"))
      .answer("oidcLinkByAdmin", refuse(401, "auth_invalid_credentials"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    const retry = await vi.waitFor(() => {
      const b = noticeOf(panel)?.querySelector<HTMLElement>("[data-cp-action='retry']");
      expect(b).toBeInstanceOf(HTMLElement);
      return b!;
    });
    expect(input(panel, "username").value).toBe("mika");
    expect(input(panel, "temporary_password")).not.toBeNull();
    expect(noticeOf(panel)?.querySelector("[data-part='body']")?.textContent).toBe(
      `${NOT_NOW} Sign-in is unavailable right now. Try again in a few seconds.`,
    );
    await userEvent.click(retry);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(NOT_NOW);
    });
    expect(fake.named("state")).toHaveLength(4);
    expect(input(panel, "password")).not.toBeNull();
  });

  it("ends the attempt when the admission rule refuses the identity", async () => {
    const fake = onlyFake().answer(
      "oidcLinkByAdmin",
      refuse(403, "auth_forbidden", "not_admitted"),
    );
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(NOT_ADMITTED);
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(fake.named("oidcPending")).toHaveLength(1);
    expect(sent(fake)).toEqual(["oidcLinkByAdmin"]);
  });

  it("holds Link account through a rate limit's wait", async () => {
    const fake = onlyFake().answer(
      "oidcLinkByAdmin",
      refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
    );
    const { panel } = linkScreen(fake);
    await drawn(panel);
    const first = firstNotice(panel);
    await send(panel);
    expect(await first).toBe("Too many attempts. Try again in 0:30.");
    expect(button(panel, "Link account").getAttribute("aria-disabled")).toBe("true");
  });

  it("reads nothing after a wrong pair answers once Create signed in", async () => {
    const pair = Promise.withResolvers<unknown>();
    const fake = onlyFake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcLinkByAdmin", () => pair.promise);
    const { panel, went } = linkScreen(fake);
    await drawn(panel);
    await send(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    const reads = fake.named("state").length;
    pair.resolve(refuse(401, "auth_invalid_credentials"));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fake.named("state")).toHaveLength(reads);
    expect(noticeOf(panel)).toBeNull();
    expect(went).toEqual(["/"]);
  });

  it("sends no new account while the signed-in link's busy state holds", async () => {
    const fake = onlyFake().answer("oidcPending", CAN_CREATE);
    const release = fake.hold("oidcLinkByAdmin");
    const { panel, went } = linkScreen(fake);
    await drawn(panel);
    const during = whileBusy(
      button(panel, "Link account"),
      release,
      () => [...went],
      () => input(panel, "new_username").form?.requestSubmit(),
    );
    await send(panel);
    expect(await during).toEqual({ state: "busy", seen: [] });
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("oidcLinkByAdmin")).toHaveLength(1);
    expect(fake.named("oidcCreatePending")).toHaveLength(0);
  });

  it("signs in as linked, with no second link call", async () => {
    const { panel, fake } = linkScreen(onlyFake().answer("oidcLinkByAdmin", ok(signedIn)));
    await drawn(panel);
    await send(panel);
    await vi.waitFor(() => {
      expect(fake.named("oidcLinkByAdmin")).toHaveLength(1);
    });
    expect(fake.named("oidcStartLink")).toHaveLength(0);
  });
});

describe("mountSignIn: confirm the identity before linking it", () => {
  const STALE = ok<PendingLinkResponse>({
    attempt: "attempt-1",
    issuer: "https://id.example",
    username_hint: "mika@example.com",
    can_create: true,
    suggested_username: "mika",
    fresh: false,
  });
  const CONFIRM_URL = "https://id.example/authorize?state=confirm";
  const only = (): Fake =>
    new Fake().always("state", ok(ONLY)).answer("oidcStartConfirm", ok({ url: CONFIRM_URL }));
  const screen = (
    fake: Fake,
    search = RETURN,
  ): { panel: HTMLElement; fake: Fake; navigated: string[] } => {
    const navigated: string[] = [];
    const { panel } = linkScreen(fake, {
      search,
      navigate: (url) => {
        navigated.push(url);
      },
    });
    return { panel, fake, navigated };
  };

  it("offers Confirm in place of the admin link while the proof is not fresh", async () => {
    const { panel, fake, navigated } = screen(only().answer("oidcPending", STALE));
    await drawn(panel);
    expect(input(panel, "temporary_password")).toBeNull();
    expect(button(panel, "Link account")).toBeUndefined();
    expect(panel.textContent).toContain(
      "Linking needs a new sign-in with Authelia first, to confirm this identity is yours.",
    );
    expect(input(panel, "new_username").value).toBe("mika");
    await userEvent.click(button(panel, "Confirm with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([CONFIRM_URL]);
    });
    expect(fake.named("oidcStartConfirm").map((c) => c.args)).toEqual([[{ attempt: "attempt-1" }]]);
    expect(fake.named("oidcLinkByAdmin")).toHaveLength(0);
  });

  it("draws the admin link at once while the proof is fresh", async () => {
    const { panel, fake } = screen(only());
    await drawn(panel);
    expect(input(panel, "temporary_password")).not.toBeNull();
    expect(button(panel, "Confirm with Authelia")).toBeUndefined();
    expect(fake.named("oidcStartConfirm")).toHaveLength(0);
  });

  it("confirms when the admin link answers confirm_required", async () => {
    const fake = only().answer(
      "oidcLinkByAdmin",
      refuse(401, "auth_oidc_failed", "confirm_required"),
    );
    const { panel, navigated } = screen(fake);
    await drawn(panel);
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.fill(input(panel, "temporary_password"), "ABCD-2345-EFGH-6789");
    await userEvent.click(button(panel, "Link account"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([CONFIRM_URL]);
    });
    expect(fake.named("oidcLinkByAdmin")).toHaveLength(1);
    expect(fake.named("oidcStartConfirm")).toHaveLength(1);
  });

  it("empties the temporary password before it goes to the provider to confirm", async () => {
    const fake = only().answer(
      "oidcLinkByAdmin",
      refuse(401, "auth_oidc_failed", "confirm_required"),
    );
    const secrets: string[] = [];
    const { panel } = linkScreen(fake, {
      navigate: () => {
        secrets.push(input(panel, "temporary_password").value);
      },
    });
    await drawn(panel);
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.fill(input(panel, "temporary_password"), "ABCD-2345-EFGH-6789");
    await userEvent.click(button(panel, "Link account"));
    await vi.waitFor(() => {
      expect(secrets).toEqual([""]);
    });
  });

  it("confirms when Create answers confirm_required", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(401, "auth_oidc_failed", "confirm_required"))
      .answer("oidcStartConfirm", ok({ url: CONFIRM_URL }));
    const { panel, navigated } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([CONFIRM_URL]);
    });
    expect(fake.named("oidcCreatePending")).toHaveLength(1);
    expect(fake.named("oidcStartConfirm")).toHaveLength(1);
  });

  it("ends the attempt when the confirm's start answers auth_not_found", async () => {
    const fake = new Fake()
      .always("state", ok(ONLY))
      .answer("oidcPending", STALE, GONE)
      .answer("oidcStartConfirm", refuse(404, "not_found"));
    const { panel, navigated } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Confirm with Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(EXPIRED);
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(navigated).toEqual([]);
    expect(sent(fake)).toEqual(["oidcStartConfirm"]);
  });

  it("says single sign-on is unavailable when the confirm's start answers so", async () => {
    const fake = new Fake()
      .always("state", ok(ONLY))
      .answer("oidcPending", STALE)
      .answer("oidcStartConfirm", refuse(503, "auth_oidc_unavailable"));
    const { panel, navigated } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Confirm with Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
      );
    });
    expect(navigated).toEqual([]);
  });

  it("reads the identity again on ?oidc=confirmed and asks for the form once more", async () => {
    const { panel, fake, navigated } = screen(only(), "?oidc=confirmed");
    await drawn(panel);
    expect(fake.named("oidcPending")).toHaveLength(1);
    expect(headings(panel)).toEqual(["Link this identity", "Link to an existing account"]);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("success");
    expect(noticeOf(panel)?.textContent).toBe(
      "Authelia confirmed this identity. Fill in the form again and send it.",
    );
    expect(input(panel, "username").value).toBe("");
    expect(input(panel, "temporary_password").value).toBe("");
    expect(fake.named("oidcLinkByAdmin")).toHaveLength(0);
    expect(navigated).toEqual([]);
  });

  it("says the provider signed in another account after a confirm", async () => {
    const { panel, fake } = screen(only(), "?auth_error=auth_invalid_credentials");
    await drawn(panel);
    expect(fake.named("oidcPending")).toHaveLength(1);
    expect(headings(panel)).toEqual(["Link this identity", "Link to an existing account"]);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    expect(noticeOf(panel)?.textContent).toBe(
      "Authelia signed in a different account from the one waiting to be linked.",
    );
  });

  it("words a failed sign-in as before when no identity waits", async () => {
    const fake = new Fake().answer("oidcPending", refuse(404, "not_found"));
    const { panel } = screen(fake, "?auth_error=auth_invalid_credentials");
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(noticeOf(panel)?.textContent).toBe(
      "Single sign-on did not finish. Try again, or sign in another way.",
    );
  });
});

describe("mountSignIn: link to the account this browser is signed in to", () => {
  const ALICE = ok(meWith({}, { user: { ...MIKA, id: 2, username: "alice" } }));
  const STALE = ok<PendingLinkResponse>({
    attempt: "attempt-1",
    issuer: "https://id.example",
    username_hint: "mika@example.com",
    can_create: false,
    fresh: false,
  });
  const CONFIRM_URL = "https://id.example/authorize?state=confirm";
  const signedInAs = (): Fake => new Fake().always("me", ALICE);
  const screen = (
    fake: Fake,
  ): { panel: HTMLElement; fake: Fake; went: string[]; navigated: string[]; ran: string[] } => {
    const navigated: string[] = [];
    const ran: string[] = [];
    const { panel, went } = linkScreen(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
      run: (name, work) => {
        ran.push(name);
        return work();
      },
    });
    return { panel, fake, went, navigated, ran };
  };

  it("offers Retry, never the sign-in form, when the account read fails", async () => {
    const fake = new Fake().answer("me", refuse(503, "accounts_unavailable"), ALICE);
    const { panel } = screen(fake);
    await vi.waitFor(() => {
      expect(button(panel, "Retry")).toBeDefined();
    });
    expect(input(panel, "password")).toBeNull();
    await userEvent.click(button(panel, "Retry") as HTMLElement);
    await vi.waitFor(() => {
      expect(button(panel, "Link to alice")).toBeDefined();
    });
  });

  it("offers the signed-in account in place of a sign-in, and goes on once linked", async () => {
    const { panel, fake, went, ran } = screen(signedInAs());
    await drawn(panel);
    expect(headings(panel)).toEqual(["Link this identity", "Link to an existing account"]);
    expect(panel.textContent).toContain("You are signed in here as alice.");
    expect(input(panel, "password")).toBeNull();
    expect(button(panel, "Sign in with a passkey")).toBeUndefined();
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(sent(fake)).toEqual(["oidcLinkPending"]);
    expect(ran).toEqual(["auth.pending_link"]);
    expect(fake.named("me")).toHaveLength(1);
  });

  it("offers the signed-in account in place of the admin link under single sign-on only", async () => {
    const { panel, went } = screen(signedInAs().always("state", ok(ONLY)));
    await drawn(panel);
    expect(input(panel, "temporary_password")).toBeNull();
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });

  it("confirms the identity first while its proof is not fresh", async () => {
    const fake = signedInAs()
      .answer("oidcPending", STALE)
      .answer("oidcStartConfirm", ok({ url: CONFIRM_URL }));
    const { panel, navigated } = screen(fake);
    await drawn(panel);
    expect(panel.textContent).toContain("You are signed in here as alice.");
    expect(button(panel, "Link to alice")).toBeUndefined();
    await userEvent.click(button(panel, "Confirm with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([CONFIRM_URL]);
    });
    expect(sent(fake)).toEqual(["oidcStartConfirm"]);
  });

  it("confirms when the link answers confirm_required", async () => {
    const fake = signedInAs()
      .answer("oidcLinkPending", refuse(401, "auth_oidc_failed", "confirm_required"))
      .answer("oidcStartConfirm", ok({ url: CONFIRM_URL }));
    const { panel, navigated, went } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([CONFIRM_URL]);
    });
    expect(sent(fake)).toEqual(["oidcLinkPending", "oidcStartConfirm"]);
    expect(went).toEqual([]);
  });

  it.each([
    [refuse(403, "auth_forbidden", "not_admitted"), NOT_ADMITTED],
    [refuse(404, "not_found"), EXPIRED],
  ])("ends the attempt when the link answers %j", async (answer, words) => {
    const fake = signedInAs().answer("oidcLinkPending", answer);
    const { panel, went } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(sent(fake)).toEqual(["oidcLinkPending"]);
    expect(went).toEqual([]);
  });

  it.each([
    ["auth_identity_taken", "That identity is linked to another account."],
    ["auth_already_linked", "Your account already has a single sign-on identity. Unlink it first."],
  ])("words the link's %s and keeps the offer", async (code, words) => {
    const fake = signedInAs().answer("oidcLinkPending", refuse(409, code));
    const { panel, went } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    expect(button(panel, "Link to alice")).toBeDefined();
    expect(went).toEqual([]);
  });

  it.each([
    [
      refuse(403, "auth_recent_auth_required"),
      "Your sign-in as alice is too old to link this identity directly.",
    ],
    [
      refuse(401, "auth_session_expired", "session_gone"),
      "Your session ended. Sign in to continue.",
    ],
    [refuse(401, "auth_required"), "Your session ended. Sign in to continue."],
  ])("offers the sign-in that links when the link answers %j", async (answer, words) => {
    const fake = signedInAs().answer("oidcLinkPending", answer);
    const { panel, navigated } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    await drawn(panel);
    expect(panel.textContent).toContain(
      "Sign in to that account here, then sign in with Authelia once more to link it.",
    );
    expect(button(panel, "Link to alice")).toBeUndefined();
    expect(fake.named("me")).toHaveLength(1);
    expect(fake.named("oidcPending")).toHaveLength(2);
    await signIn(panel, "alice");
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=link"]);
    });
  });
});

describe("mountSignIn: a browser whose sign-in is too old to link with", () => {
  const ALICE = ok(meWith({}, { user: { ...MIKA, id: 2, username: "alice" } }));
  const OLD = "Your sign-in as alice is too old to link this identity directly.";
  const LATER = "Sign in to that account here, then link this identity in Security.";
  const old = (): Fake =>
    new Fake()
      .always("me", ALICE)
      .answer("oidcLinkPending", refuse(403, "auth_recent_auth_required"));

  it("keeps why, and signs in the ordinary way where the host names no return and no account can be made", async () => {
    const went: string[] = [];
    const { panel, fake } = mount(old(), {
      search: RETURN,
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(OLD);
    });
    await drawn(panel);
    expect(panel.textContent).toContain(LATER);
    await signIn(panel, "alice");
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("oidcStartLink")).toEqual([]);
  });

  it("keeps why, and offers the owner's own sign-in under single sign-on only", async () => {
    const { panel } = linkScreen(old().always("state", ok(ONLY)));
    await drawn(panel);
    await userEvent.click(button(panel, "Link to alice"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(`${OLD} ${LATER}`);
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(panel.querySelector("summary")?.textContent).toBe("Owner sign-in");
    expect(input(panel, "password")).not.toBeNull();
    expect(input(panel, "temporary_password")).toBeNull();
  });
});

describe("mountSignIn: an identity whose provider reported no second factor", () => {
  const CONFIRM_URL = "https://id.example/authorize?state=confirm";
  const NO_SECOND_FACTOR =
    "Authelia did not report a second factor for this sign-in, and this app requires one. Confirm with Authelia, and use your second factor there.";
  const MULTI_FACTOR_UNSET =
    "Single sign-on is off: this app requires a second factor, and its admin has not set how the identity provider reports one. Sign in another way.";
  const assurance = refuse(403, "auth_second_factor_required", "oidc_assurance");
  const bodyOf = (panel: HTMLElement): string =>
    noticeOf(panel)?.querySelector("[data-part='body']")?.textContent ?? "";
  const cases: readonly (readonly [
    string,
    string,
    () => Fake,
    (panel: HTMLElement) => Promise<void>,
  ])[] = [
    [
      "Create",
      "oidcCreatePending",
      () => new Fake().answer("oidcPending", CAN_CREATE),
      async (panel) => {
        await userEvent.click(button(panel, "Create account"));
      },
    ],
    [
      "the admin link",
      "oidcLinkByAdmin",
      () => new Fake().always("state", ok(ONLY)),
      async (panel) => {
        await userEvent.fill(input(panel, "username"), "mika");
        await userEvent.fill(input(panel, "temporary_password"), "ABCD-2345-EFGH-6789");
        await userEvent.click(button(panel, "Link account"));
      },
    ],
    [
      "the signed-in link",
      "oidcLinkPending",
      () =>
        new Fake().always("me", ok(meWith({}, { user: { ...MIKA, id: 2, username: "alice" } }))),
      async (panel) => {
        await userEvent.click(button(panel, "Link to alice"));
      },
    ],
  ];

  it.each(cases)(
    "keeps the identity when %s answers oidc_assurance, and confirms with the provider",
    async (_, call, base, submitOn) => {
      const navigated: string[] = [];
      const fake = base()
        .answer(call, assurance)
        .answer("oidcStartConfirm", ok({ url: CONFIRM_URL }));
      const { panel, went } = linkScreen(fake, {
        navigate: (url) => {
          navigated.push(url);
        },
      });
      await drawn(panel);
      const before = headings(panel);
      await submitOn(panel);
      await vi.waitFor(() => {
        expect(bodyOf(panel)).toBe(NO_SECOND_FACTOR);
      });
      expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
      expect(headings(panel)).toEqual(before);
      expect(sent(fake)).toEqual([call]);
      const confirm = noticeOf(panel)?.querySelector("button");
      expect(confirm?.textContent).toBe("Confirm with Authelia");
      await userEvent.click(confirm!);
      await vi.waitFor(() => {
        expect(navigated).toEqual([CONFIRM_URL]);
      });
      expect(sent(fake)).toEqual([call, "oidcStartConfirm"]);
      expect(went).toEqual([]);
    },
  );

  it("says to confirm with a second factor when the rule was turned on while a link ran", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(403, "auth_second_factor_required"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(bodyOf(panel)).toBe(
        "This app now requires a second factor. Confirm with Authelia, and use your second factor there.",
      );
    });
    expect(noticeOf(panel)?.querySelector("button")?.textContent).toBe("Confirm with Authelia");
  });

  it("says single sign-on is held off when the pending read answers oidc_multi_factor_unset", async () => {
    const fake = new Fake().answer(
      "oidcPending",
      refuse(400, "auth_oidc_unavailable", "oidc_multi_factor_unset"),
    );
    const { panel } = linkScreen(fake);
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(bodyOf(panel)).toBe(MULTI_FACTOR_UNSET);
  });

  it("says single sign-on is held off when Create answers oidc_multi_factor_unset", async () => {
    const fake = new Fake()
      .answer("oidcPending", CAN_CREATE)
      .answer("oidcCreatePending", refuse(400, "auth_oidc_unavailable", "oidc_multi_factor_unset"));
    const { panel } = linkScreen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(bodyOf(panel)).toBe(MULTI_FACTOR_UNSET);
    });
  });

  it("signs in but says single sign-on is held off when the link flow's start answers so", async () => {
    const fake = new Fake().answer(
      "oidcStartLink",
      refuse(400, "auth_oidc_unavailable", "oidc_multi_factor_unset"),
    );
    const { panel, went } = linkScreen(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(bodyOf(panel)).toBe(MULTI_FACTOR_UNSET);
    });
    expect(button(panel, "Continue")).toBeDefined();
    expect(went).toEqual([]);
  });
});

describe("mountSignIn: the attempt each write names", () => {
  const SHOWN = "attempt-7";
  const NEWER = "attempt-8";
  const pendingAs = (attempt: string, fresh = true): ReturnType<typeof ok<PendingLinkResponse>> =>
    ok<PendingLinkResponse>({
      attempt,
      issuer: "https://id.example",
      username_hint: "mika@example.com",
      can_create: true,
      suggested_username: "mika",
      fresh,
    });
  const ME = ok(meWith({}, { user: { ...MIKA, id: 2, username: "alice" } }));
  /** Each write on the identity: how the page is set up, how the person
   *  sends it, and what it sends besides the attempt. */
  const WRITES = [
    {
      write: "oidcCreatePending",
      fake: (): Fake => new Fake(),
      fresh: true,
      act: (panel: HTMLElement) => userEvent.click(button(panel, "Create account")),
      body: { username: "mika" },
    },
    {
      write: "oidcLinkByAdmin",
      fake: (): Fake => new Fake().always("state", ok(ONLY)),
      fresh: true,
      act: async (panel: HTMLElement) => {
        await userEvent.fill(input(panel, "username"), "mika");
        await userEvent.fill(input(panel, "temporary_password"), "ABCD-2345-EFGH-6789"); // gitleaks:allow
        await userEvent.click(button(panel, "Link account"));
      },
      body: { username: "mika", temporary_password: "ABCD-2345-EFGH-6789" }, // gitleaks:allow
    },
    {
      write: "oidcLinkPending",
      fake: (): Fake => new Fake().always("me", ME),
      fresh: true,
      act: (panel: HTMLElement) => userEvent.click(button(panel, "Link to alice")),
      body: {},
    },
    {
      write: "oidcStartConfirm",
      fake: (): Fake => new Fake().always("state", ok(ONLY)),
      fresh: false,
      act: (panel: HTMLElement) => userEvent.click(button(panel, "Confirm with Authelia")),
      body: {},
    },
  ] as const;
  const screen = (fake: Fake): { panel: HTMLElement; navigated: string[]; went: string[] } => {
    const navigated: string[] = [];
    const { panel, went } = linkScreen(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    return { panel, navigated, went };
  };

  it.each(WRITES)("$write sends the attempt of the identity it shows", async (c) => {
    const fake = c.fake().answer("oidcPending", pendingAs(SHOWN, c.fresh));
    const { panel } = screen(fake);
    await drawn(panel);
    await c.act(panel);
    await vi.waitFor(() => {
      expect(fake.named(c.write)).toHaveLength(1);
    });
    expect(fake.named(c.write)[0]?.args).toEqual([{ attempt: SHOWN, ...c.body }]);
  });

  it.each(WRITES)(
    "$write's auth_not_found shows the newer sign-in that replaced it, and the next write names it",
    async (c) => {
      const fake = c
        .fake()
        .answer("oidcPending", pendingAs(SHOWN, c.fresh), pendingAs(NEWER, c.fresh))
        .always("oidcPending", pendingAs(NEWER, c.fresh))
        .answer(c.write, refuse(404, "not_found"));
      const { panel } = screen(fake);
      await drawn(panel);
      await c.act(panel);
      await vi.waitFor(() => {
        expect(noticeOf(panel)?.textContent).toBe(REPLACED);
      });
      expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
      await drawn(panel);
      expect(headings(panel)[0]).toBe("Link this identity");
      expect(noticeOf(panel)?.textContent).toBe(REPLACED);
      await c.act(panel);
      await vi.waitFor(() => {
        expect(fake.named(c.write)).toHaveLength(2);
      });
      expect(fake.named(c.write).map((call) => call.args)).toEqual([
        [{ attempt: SHOWN, ...c.body }],
        [{ attempt: NEWER, ...c.body }],
      ]);
    },
  );

  it.each([
    ["the identity ended", GONE],
    ["the same identity still waits", pendingAs(SHOWN)],
    ["the read fails", refuse(503, "accounts_unavailable")],
  ])("ends the attempt on a write's auth_not_found when %s", async (_, reread) => {
    const fake = new Fake()
      .answer("oidcPending", pendingAs(SHOWN), reread)
      .answer("oidcCreatePending", refuse(404, "not_found"));
    const { panel, went } = screen(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Create account"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(EXPIRED);
    });
    await drawn(panel);
    expect(headings(panel)).toEqual(["Sign in"]);
    expect(fake.named("oidcPending")).toHaveLength(2);
    expect(sent(fake)).toEqual(["oidcCreatePending"]);
    expect(went).toEqual([]);
  });
});
