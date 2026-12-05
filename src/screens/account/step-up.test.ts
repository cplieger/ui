import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type { Refusal, Result, StateResponse, StepUpResult } from "./client.js";
import type { AccountAction } from "./run.js";
import { stepUp, type StepUpAnswer, type StepUpOptions } from "./step-up.js";
import {
  everyMethod,
  Fake,
  meWith,
  noSSO,
  ok,
  refuse,
  signedIn,
  type FakeClient,
} from "./test-helpers/fake.js";
import { reduceMotion } from "./test-helpers/motion.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

beforeEach(async () => {
  reduceMotion();
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  sheet.remove();
  document.documentElement.classList.remove("cp");
  document.body.replaceChildren();
});

const REASON = "Revoking a key needs a recent sign-in.";
const recent = refuse(403, "auth_recent_auth_required");

type Options = Partial<Omit<StepUpOptions<FakeClient>, "client">>;

/** Starts a step-up from a focused "Revoke…" button, for an action that
 *  answers `answers` in turn, then "revoked". */
function start(
  fake = new Fake(),
  answers: readonly (Result<string> | Promise<Result<string>>)[] = [recent],
  options: Options = {},
): {
  fake: Fake;
  opener: HTMLButtonElement;
  sent: () => number;
  went: string[];
  answer: Promise<StepUpAnswer<string>>;
} {
  const opener = document.createElement("button");
  opener.textContent = "Revoke…";
  document.body.append(opener);
  opener.focus();
  let n = 0;
  const went: string[] = [];
  const answer = stepUp(
    () => {
      n += 1;
      return Promise.resolve(answers[n - 1] ?? ok("revoked"));
    },
    {
      client: fake.client,
      access: fake.access(),
      reason: REASON,
      state: everyMethod,
      navigate: (url) => {
        went.push(url);
      },
      signal: life.signal,
      ...options,
    },
  );
  return { fake, opener, sent: () => n, went, answer };
}

const dialogOf = (): Promise<HTMLDialogElement> =>
  vi.waitFor(() => {
    const d = document.querySelector<HTMLDialogElement>("dialog.cp-dialog");
    expect(d?.open).toBe(true);
    return d as HTMLDialogElement;
  });

const gone = (): Promise<void> =>
  vi.waitFor(() => {
    expect(document.querySelector("dialog")).toBeNull();
  });

const field = (d: HTMLElement, name: string): HTMLInputElement =>
  d.querySelector<HTMLInputElement>(`input[name='${name}']`) as HTMLInputElement;

const shown = (el: Element): boolean => el.closest("[hidden]") === null;

/** The dialog's buttons a person sees, by their words. */
const buttons = (d: HTMLElement): string[] =>
  [...d.querySelectorAll<HTMLButtonElement>("button")]
    .filter((b) => shown(b) && b.closest(".cp-input-wrap") === null)
    .map((b) => b.textContent.trim());

const button = (d: HTMLElement, text: string): HTMLButtonElement =>
  [...d.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => shown(b) && b.textContent.includes(text),
  ) as HTMLButtonElement;

const errorOf = (input: HTMLInputElement): string => {
  expect(input.getAttribute("aria-invalid")).toBe("true");
  return input.closest(".cp-field")?.querySelector(".cp-field-error")?.textContent ?? "";
};

const noticeOf = (d: HTMLElement): string =>
  d.querySelector("[data-part='notice'] .cp-notice [data-part='body']")?.textContent ?? "";

describe("stepUp: no step-up needed", () => {
  it("answers the action's own result and opens nothing when the server does not ask", async () => {
    const { fake, answer } = start(new Fake(), [ok("revoked")]);
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(document.querySelector("dialog")).toBeNull();
    expect(fake.named("me")).toHaveLength(0);
  });

  it("passes a refusal that carries a reason through, since a step-up cannot cure it", async () => {
    const other = refuse(403, "auth_recent_auth_required", "reenable_needs_other_method");
    const { answer } = start(new Fake(), [other]);
    expect(await answer).toEqual({ kind: "done", result: other });
    expect(document.querySelector("dialog")).toBeNull();
  });
});

describe("stepUp: the dialog", () => {
  it("is titled, names the action, and offers only the methods held, the password first and focused", async () => {
    start();
    const d = await dialogOf();
    const title = d.querySelector("h2");
    expect(title?.textContent).toBe("Confirm it is you");
    expect(d.getAttribute("aria-labelledby")).toBe(title?.id);
    expect(document.getElementById(d.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      REASON,
    );
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel", "Confirm"]);
    expect(document.activeElement).toBe(field(d, "password"));
    expect(field(d, "password").getAttribute("autocomplete")).toBe("current-password");
    expect(button(d, "Confirm").dataset["variant"]).toBe("primary");
    expect(button(d, "Use a passkey").dataset["variant"]).toBeUndefined();
    expect(d.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("leaves out each method the account lacks, the browser lacks or the host does not mount", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith({ passkey_count: 0, oidc_linked: true })))
      .answer("passkeySupport", { webauthn: true, conditional: false });
    start(fake, [recent], { parts: ["password", "passkeys"] });
    const d = await dialogOf();
    expect(buttons(d)).toEqual(["Cancel", "Confirm"]);
    expect(d.querySelector("hr")?.hidden).toBe(true);
  });

  it("makes the first method the primary and focuses it when there is no password", async () => {
    const fake = new Fake().answer("me", ok(meWith({ password: false })));
    start(fake);
    const d = await dialogOf();
    expect(field(d, "password").closest<HTMLElement>(".cp-field")?.hidden).toBe(true);
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel"]);
    expect(button(d, "Use a passkey").dataset["variant"]).toBe("primary");
    expect(document.activeElement).toBe(button(d, "Use a passkey"));
  });

  it("offers no password while the server withholds it from step-up", async () => {
    const fake = new Fake().answer("me", ok(meWith({ password_step_up: false })));
    start(fake);
    const d = await dialogOf();
    expect(shown(field(d, "password"))).toBe(false);
    expect(buttons(d)).not.toContain("Use your password");
  });

  it("answers failed with its words, and opens nothing, when no method can confirm the person", async () => {
    const fake = new Fake().answer(
      "me",
      ok(meWith({ password: false, passkey_count: 0, oidc_linked: false })),
    );
    const { answer } = start(fake);
    expect(await answer).toEqual({
      kind: "failed",
      words: "Nothing on this account can confirm it is you here. Sign out, then sign in again.",
    });
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("answers failed with the refusal when the methods cannot be read", async () => {
    const down = refuse(503, "auth_unavailable");
    const { answer } = start(new Fake().answer("me", down));
    expect(await answer).toEqual({
      kind: "failed",
      words: "Sign-in is unavailable right now. Try again in a few seconds.",
      refusal: down,
    });
  });
});

describe("stepUp: the password", () => {
  it("confirms, runs the action once more, closes and gives focus back to the opener", async () => {
    const { fake, opener, sent, answer } = start();
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword")[0]?.args).toEqual([{ password: "lantern harbour" }]);
    expect(sent()).toBe(2);
    await gone();
    expect(document.activeElement).toBe(opener);
  });

  it("keeps the dialog on a wrong password with its field error, and sends the action again only after the step-up", async () => {
    const fake = new Fake().answer("stepUpPassword", refuse(401, "auth_invalid_credentials"));
    const { sent, answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "wrong one");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "password"))).toBe("The password is wrong.");
    });
    expect(d.open).toBe(true);
    expect(document.activeElement).toBe(field(d, "password"));
    expect(sent()).toBe(1);
    await userEvent.fill(field(d, "password"), "lantern harbour");
    expect(field(d, "password").hasAttribute("aria-invalid")).toBe(false);
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword")).toHaveLength(2);
    expect(fake.named("me")).toHaveLength(2);
    expect(sent()).toBe(2);
  });

  it("asks for the password before sending anything when the field is empty", async () => {
    const { fake } = start();
    const d = await dialogOf();
    await userEvent.click(button(d, "Confirm"));
    expect(errorOf(field(d, "password"))).toBe("Enter your password.");
    expect(fake.named("stepUpPassword")).toHaveLength(0);
  });

  it("holds Confirm for a rate limit's wait, then lets the person try again", async () => {
    const fake = new Fake().answer(
      "stepUpPassword",
      refuse(429, "auth_rate_limited", undefined, { "Retry-After": "30" }),
    );
    start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Too many attempts. Try again in 0:30.");
    });
    expect(button(d, "Confirm").getAttribute("aria-disabled")).toBe("true");
    d.querySelector("form")?.requestSubmit();
    expect(fake.named("stepUpPassword")).toHaveLength(1);
  });

  it("sends the password it accepted when the host resets the form in the same task", async () => {
    const { fake, answer } = start();
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    const form = d.querySelector("form") as HTMLFormElement;
    form.requestSubmit();
    form.reset();
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword")[0]?.args).toEqual([{ password: "lantern harbour" }]);
  });

  it("runs the step-up write through the host's runner under its action name", async () => {
    const names: AccountAction[] = [];
    const { answer } = start(new Fake(), [recent], {
      run: (name, work) => {
        names.push(name);
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await answer;
    expect(names).toEqual(["auth.step_up"]);
  });
});

describe("stepUp: a code from an authenticator app", () => {
  const withApp = meWith({
    totp: { enrolled: true, usable: true, removable: true, since: "2026-11-03T10:00:00Z" },
  });

  it("offers the code beside the password, and takes six digits with numeric keys", async () => {
    const fake = new Fake().answer("me", ok(withApp));
    start(fake);
    const d = await dialogOf();
    expect(buttons(d)).toEqual([
      "Use your authenticator app",
      "Use a passkey",
      "Use Authelia",
      "Cancel",
      "Confirm",
    ]);
    await userEvent.click(button(d, "Use your authenticator app"));
    const code = field(d, "code");
    expect(shown(code)).toBe(true);
    expect(shown(field(d, "password"))).toBe(false);
    expect(document.activeElement).toBe(code);
    expect(code.inputMode).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    expect(buttons(d)[0]).toBe("Use your password");
  });

  it("starts on the code when the password is not offered, and confirms with it", async () => {
    const fake = new Fake().answer(
      "me",
      ok({ ...withApp, methods: { ...withApp.methods, password_step_up: false } }),
    );
    const names: AccountAction[] = [];
    const { answer } = start(fake, [recent], {
      run: (name, work) => {
        names.push(name);
        return work();
      },
    });
    const d = await dialogOf();
    expect(document.activeElement).toBe(field(d, "code"));
    await userEvent.fill(field(d, "code"), "123 456");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpCode")[0]?.args).toEqual(["123456"]);
    expect(names).toEqual(["auth.step_up_code"]);
  });

  it("sends the code it accepted when the host resets the form in the same task", async () => {
    const fake = new Fake().answer(
      "me",
      ok({ ...withApp, methods: { ...withApp.methods, password_step_up: false } }),
    );
    const { answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "code"), "123 456");
    const form = d.querySelector("form") as HTMLFormElement;
    form.requestSubmit();
    form.reset();
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpCode")[0]?.args).toEqual(["123456"]);
  });

  it("refuses anything but six digits before sending", async () => {
    const fake = new Fake().answer(
      "me",
      ok({ ...withApp, methods: { ...withApp.methods, password_step_up: false } }),
    );
    start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "code"), "12345");
    await userEvent.click(button(d, "Confirm"));
    expect(errorOf(field(d, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    expect(fake.named("stepUpCode")).toHaveLength(0);
  });

  it.each([
    ["code_invalid", "That code is not right."],
    [
      "code_reused",
      "That code was already used. Wait for the next one. If you did not just sign in elsewhere, someone else may have, and you should change your password.",
    ],
  ])("words a %s refusal on the code's field and keeps the dialog", async (reason, words) => {
    const fake = new Fake()
      .answer("me", ok(withApp))
      .answer("stepUpCode", refuse(401, "auth_code_invalid", reason));
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use your authenticator app"));
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe(words);
    });
    expect(d.open).toBe(true);
  });

  it("drops the code once it is locked, says so with the passkey way out, and keeps the other methods", async () => {
    const fake = new Fake()
      .answer("me", ok(withApp))
      .answer("stepUpCode", refuse(401, "auth_code_invalid", "method_locked"));
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use your authenticator app"));
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "Too many wrong codes. Sign in with a passkey to unlock it, or ask an admin to reset your authenticator app.",
      );
    });
    expect(shown(field(d, "code"))).toBe(false);
    expect(shown(field(d, "password"))).toBe(true);
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel", "Confirm"]);
  });

  it("drops the code when the app turned authenticator apps off", async () => {
    const fake = new Fake()
      .answer("me", ok(withApp))
      .answer("stepUpCode", refuse(403, "auth_totp_disabled"));
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use your authenticator app"));
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Authenticator apps were just turned off in this app.");
    });
    expect(buttons(d)).not.toContain("Use your authenticator app");
  });

  it("offers no code while the host does not mount the second factor", async () => {
    const fake = new Fake().answer("me", ok(withApp));
    start(fake, [recent], { parts: ["password", "passkeys", "single-sign-on"] });
    const d = await dialogOf();
    expect(buttons(d)).not.toContain("Use your authenticator app");
  });
});

describe("stepUp: a way the server turns away after the methods were read", () => {
  const held = meWith({
    password_step_up: false,
    second_factor_held: true,
    totp: { enrolled: true, usable: true, removable: true },
  });

  it("offers only the code and passkey once a password step-up meets a second factor held", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith()))
      .always("me", ok(held))
      .answer("stepUpPassword", refuse(403, "auth_second_factor_required", "second_factor_held"));
    const { sent, answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Step up with your code or passkey.");
    });
    expect(fake.named("me")).toHaveLength(2);
    expect(shown(field(d, "password"))).toBe(false);
    expect(shown(field(d, "code"))).toBe(true);
    expect(buttons(d)).toEqual(["Use a passkey", "Cancel", "Confirm"]);
    expect(document.activeElement).toBe(field(d, "code"));
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword")).toHaveLength(1);
    expect(fake.named("stepUpCode")[0]?.args).toEqual(["123456"]);
    expect(sent()).toBe(2);
  });

  it("answers failed with its words when the fresh methods leave nothing to confirm with", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith()))
      .always("me", ok(meWith({ password_step_up: false, passkey_count: 0 })))
      .answer("stepUpPassword", refuse(403, "auth_second_factor_required", "second_factor_held"));
    const { answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({
      kind: "failed",
      words: "Nothing on this account can confirm it is you here. Sign out, then sign in again.",
    });
    await gone();
  });

  it("keeps the other ways when another second-factor refusal comes", async () => {
    const fake = new Fake().answer(
      "stepUpPassword",
      refuse(403, "auth_second_factor_required", "enrol_needs_known_device"),
    );
    start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).not.toBe("");
    });
    expect(shown(field(d, "password"))).toBe(true);
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel", "Confirm"]);
  });

  it("drops the password, keeping the other ways, once password sign-in was turned off", async () => {
    const fake = new Fake().answer("stepUpPassword", refuse(403, "auth_password_login_disabled"));
    start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Password sign-in is turned off. Confirm it is you another way.");
    });
    expect(shown(field(d, "password"))).toBe(false);
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel"]);
  });
});

describe("stepUp: a passkey and single sign-on", () => {
  it("confirms with a passkey and runs the action again", async () => {
    const { fake, answer } = start();
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPasskeyFinish")).toHaveLength(1);
  });

  it("keeps the dialog for another way when the passkey prompt is closed", async () => {
    const fake = new Fake().answer("passkeyAssertion", { kind: "cancelled" });
    const { answer } = start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(button(d, "Use a passkey").hasAttribute("data-cp-state")).toBe(false);
    });
    expect(d.open).toBe(true);
    expect(noticeOf(d)).toBe("");
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
  });

  it("words a passkey that ran out of time and keeps the dialog", async () => {
    const fake = new Fake().answer("passkeyAssertion", { kind: "timeout" });
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("The passkey request ran out of time. Try again.");
    });
    expect(d.open).toBe(true);
  });

  it("says how long to wait when the server is too busy to start a passkey", async () => {
    const fake = new Fake().answer(
      "stepUpPasskeyBegin",
      refuse(429, "auth_rate_limited", undefined, { "Retry-After": "30" }),
    );
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Too many attempts. Try again in 0:30.");
    });
    expect(d.open).toBe(true);
    expect(fake.named("passkeyAssertion")).toHaveLength(0);
    expect(fake.named("stepUpPasskeyFinish")).toHaveLength(0);
  });

  it("leaves for the provider with the host's return path, and never runs the action again", async () => {
    const { fake, sent, went, answer } = start(new Fake(), [recent], {
      redirect: "/settings/account?confirm=revoke-key-12",
    });
    const d = await dialogOf();
    await userEvent.click(button(d, "Use Authelia"));
    expect(await answer).toEqual({ kind: "redirecting" });
    expect(fake.named("oidcStartStepUp")[0]?.args).toEqual([
      { redirect: "/settings/account?confirm=revoke-key-12" },
    ]);
    expect(went).toEqual(["https://id.example/authorize?state=s1"]);
    expect(sent()).toBe(1);
  });
  it("names the provider from the state it is given, and says single sign-on with none", async () => {
    const named = start(new Fake(), [recent], { state: { ...everyMethod, oidc_provider: "Okta" } });
    expect(buttons(await dialogOf())).toContain("Use Okta");
    await userEvent.click(button(await dialogOf(), "Cancel"));
    expect(await named.answer).toEqual({ kind: "cancelled" });
    await gone();
    const unnamed = start(new Fake(), [recent], { state: noSSO(everyMethod) });
    expect(buttons(await dialogOf())).toContain("Use single sign-on");
    await userEvent.click(button(await dialogOf(), "Cancel"));
    expect(await unnamed.answer).toEqual({ kind: "cancelled" });
  });
});

describe("stepUp: cancelling", () => {
  it("answers cancelled with no error, sends nothing more, and gives focus back", async () => {
    const { fake, opener, sent, answer } = start();
    const d = await dialogOf();
    await userEvent.click(button(d, "Cancel"));
    expect(await answer).toEqual({ kind: "cancelled" });
    await gone();
    expect(document.activeElement).toBe(opener);
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("answers cancelled on Escape", async () => {
    const { answer } = start();
    await dialogOf();
    await userEvent.keyboard("{Escape}");
    expect(await answer).toEqual({ kind: "cancelled" });
  });

  it("closes when the host's signal ends it", async () => {
    const { answer } = start();
    await dialogOf();
    life.abort();
    expect(await answer).toEqual({ kind: "cancelled" });
  });

  it("sends no step-up and runs the action no more when the host ends it before its runner starts the write", async () => {
    const { promise: started, resolve: release } = Promise.withResolvers<undefined>();
    const { fake, sent, answer } = start(new Fake(), [recent], {
      run: async (_name, work) => {
        await started;
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    life.abort();
    release(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("runs the action no more when the host ends it while the step-up is in flight", async () => {
    const fake = new Fake();
    const release = fake.hold("stepUpPassword");
    const { sent, answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(fake.named("stepUpPassword")).toHaveLength(1);
    });
    life.abort();
    release();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("does not leave for the provider when the host ends it while single sign-on starts", async () => {
    const fake = new Fake();
    const release = fake.hold("oidcStartStepUp");
    const { went, sent, answer } = start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use Authelia"));
    await vi.waitFor(() => {
      expect(fake.named("oidcStartStepUp")).toHaveLength(1);
    });
    life.abort();
    release();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(went).toEqual([]);
    expect(sent()).toBe(1);
  });

  it("runs nothing and answers cancelled when the host ended it before it started", async () => {
    life.abort();
    const { fake, sent, answer } = start();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(0);
    expect(fake.named("me")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("sends no step-up and runs the action no more when the host closes the dialog before its runner starts the write", async () => {
    const { promise: started, resolve: release } = Promise.withResolvers<undefined>();
    const { fake, sent, answer } = start(new Fake(), [recent], {
      run: async (_name, work) => {
        await started;
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    d.close();
    release(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("runs the action no more when the host closes the dialog while the step-up is in flight", async () => {
    const fake = new Fake();
    const release = fake.hold("stepUpPassword");
    const { sent, answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(fake.named("stepUpPassword")).toHaveLength(1);
    });
    d.close();
    release();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("keeps the action's second answer when the host closes the dialog while it is in flight", async () => {
    const second = Promise.withResolvers<Result<string>>();
    const { fake, sent, answer } = start(new Fake(), [recent, second.promise]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(sent()).toBe(2);
    });
    d.close();
    second.resolve(ok("revoked"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword")).toHaveLength(1);
    expect(sent()).toBe(2);
  });

  it("answers cancelled when the host closes the dialog and the action's second answer is a refusal", async () => {
    const second = Promise.withResolvers<Result<string>>();
    const { sent, answer } = start(new Fake(), [recent, second.promise]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(sent()).toBe(2);
    });
    d.close();
    second.resolve(refuse(409, "auth_key_label_taken"));
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(2);
  });

  it("takes no press once Cancel closed the dialog, before its close event", async () => {
    const { fake, sent, answer } = start();
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    button(d, "Cancel").click();
    d.querySelector("form")?.requestSubmit();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("takes no press while Cancel's exit plays", async () => {
    vi.unstubAllGlobals();
    const { fake, sent, answer } = start();
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    button(d, "Cancel").click();
    d.querySelector("form")?.requestSubmit();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("takes no press once the host's native close() closed the dialog, before its close event", async () => {
    const { fake, sent, answer } = start();
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    d.close();
    d.querySelector("form")?.requestSubmit();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("opens nothing and answers cancelled when the host ended it while the action ran", async () => {
    const { fake, answer } = start();
    life.abort();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("me")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });
});

describe("stepUp: no wait outlives the host's end", () => {
  const orders = ["the host ends it first", "the answer comes first"] as const;
  /** Ends the screen and lets a held answer come, in `order`. */
  const end = (order: (typeof orders)[number], release: () => void): void => {
    if (order === orders[0]) {
      life.abort();
      release();
    } else {
      release();
      life.abort();
    }
  };
  const later = <T>(value: T): { promise: Promise<T>; release: () => void } => {
    const { promise, resolve } = Promise.withResolvers<T>();
    return {
      promise,
      release: () => {
        resolve(value);
      },
    };
  };
  const still = "still pending";
  /** `answer`, or `still` when it has not settled within two seconds. */
  const within = <T>(answer: Promise<T>): Promise<T | typeof still> =>
    Promise.race([
      answer,
      new Promise<typeof still>((resolve) => setTimeout(resolve, 2000, still)),
    ]);
  const again = refuse(403, "auth_recent_auth_required", "sign_in_again");

  describe.each(orders)("when %s", (order) => {
    it("reads no methods once the action's refusal comes", async () => {
      const first = later(recent);
      const { fake, sent, answer } = start(new Fake(), [first.promise]);
      await vi.waitFor(() => {
        expect(sent()).toBe(1);
      });
      end(order, first.release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(fake.named("me")).toHaveLength(0);
      expect(document.querySelector("dialog")).toBeNull();
    });

    it("reads nothing for a fresh sign-in once the action's refusal comes", async () => {
      const first = later(again);
      const { fake, sent, answer } = start(new Fake(), [first.promise]);
      await vi.waitFor(() => {
        expect(sent()).toBe(1);
      });
      end(order, first.release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(fake.named("me")).toHaveLength(0);
      expect(fake.named("loginPassword")).toHaveLength(0);
      expect(document.querySelector("dialog")).toBeNull();
    });

    it("checks no passkey support once the methods come", async () => {
      const fake = new Fake();
      const release = fake.hold("me");
      const { answer } = start(fake);
      await vi.waitFor(() => {
        expect(fake.named("me")).toHaveLength(1);
      });
      end(order, release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(fake.named("passkeySupport")).toHaveLength(0);
      expect(document.querySelector("dialog")).toBeNull();
    });

    it("answers cancelled, not failed, once an empty offer's support check comes", async () => {
      const fake = new Fake().answer(
        "me",
        ok(meWith({ password: false, passkey_count: 0, oidc_linked: false })),
      );
      const release = fake.hold("passkeySupport");
      const { answer } = start(fake);
      await vi.waitFor(() => {
        expect(fake.named("passkeySupport")).toHaveLength(1);
      });
      end(order, release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(document.querySelector("dialog")).toBeNull();
    });

    it("opens no browser prompt once the passkey's start comes", async () => {
      const fake = new Fake();
      const release = fake.hold("stepUpPasskeyBegin");
      const { sent, answer } = start(fake);
      const d = await dialogOf();
      await userEvent.click(button(d, "Use a passkey"));
      await vi.waitFor(() => {
        expect(fake.named("stepUpPasskeyBegin")).toHaveLength(1);
      });
      end(order, release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(fake.named("passkeyAssertion")).toHaveLength(0);
      expect(fake.named("stepUpPasskeyFinish")).toHaveLength(0);
      expect(sent()).toBe(1);
    });

    it("answers cancelled, not failed, once a stale refusal's fresh methods come", async () => {
      const fake = new Fake()
        .answer("me", ok(meWith()))
        .always("me", ok(meWith({ password_step_up: false, passkey_count: 0 })))
        .answer("stepUpPassword", refuse(403, "auth_second_factor_required", "second_factor_held"));
      const { sent, answer } = start(fake);
      const d = await dialogOf();
      const release = fake.hold("me");
      await userEvent.fill(field(d, "password"), "lantern harbour");
      await userEvent.click(button(d, "Confirm"));
      await vi.waitFor(() => {
        expect(fake.named("me")).toHaveLength(2);
      });
      end(order, release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(sent()).toBe(1);
    });

    it("answers cancelled, not done, once the action's second answer comes", async () => {
      const second = later(ok("revoked"));
      const { fake, sent, answer } = start(new Fake(), [recent, second.promise]);
      const d = await dialogOf();
      await userEvent.fill(field(d, "password"), "lantern harbour");
      await userEvent.click(button(d, "Confirm"));
      await vi.waitFor(() => {
        expect(sent()).toBe(2);
      });
      end(order, second.release);
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(fake.named("stepUpPassword")).toHaveLength(1);
    });
  });

  it("reads nothing more once a press after a refusal is taken", async () => {
    const fake = new Fake().answer("stepUpPassword", refuse(401, "auth_invalid_credentials"));
    const { sent, answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(field(d, "password").getAttribute("aria-invalid")).toBe("true");
    });
    await userEvent.fill(field(d, "password"), "lantern harbour 2");
    d.querySelector("form")?.requestSubmit();
    life.abort();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("me")).toHaveLength(1);
    expect(fake.named("stepUpPassword")).toHaveLength(1);
    expect(sent()).toBe(1);
  });

  it("starts no passkey once its press is taken", async () => {
    const { fake, sent, answer } = start();
    const d = await dialogOf();
    button(d, "Use a passkey").click();
    life.abort();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("stepUpPasskeyBegin")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("starts no single sign-on once its press is taken", async () => {
    const { fake, went, answer } = start();
    const d = await dialogOf();
    button(d, "Use Authelia").click();
    life.abort();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("oidcStartStepUp")).toHaveLength(0);
    expect(went).toEqual([]);
  });

  it("answers cancelled while the action never answers", async () => {
    const { sent, answer } = start(new Fake(), [new Promise<Result<string>>(() => undefined)]);
    await vi.waitFor(() => {
      expect(sent()).toBe(1);
    });
    life.abort();
    expect(await within(answer)).toEqual({ kind: "cancelled" });
  });

  it("answers cancelled while the methods never come", async () => {
    const fake = new Fake();
    fake.hold("me");
    const { answer } = start(fake);
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(1);
    });
    life.abort();
    expect(await within(answer)).toEqual({ kind: "cancelled" });
  });

  it("answers cancelled while a fresh sign-in's account read never comes", async () => {
    const fake = new Fake();
    fake.hold("me");
    const { answer } = start(fake, [again]);
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(1);
    });
    life.abort();
    expect(await within(answer)).toEqual({ kind: "cancelled" });
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("answers cancelled while the step-up's runner never runs", async () => {
    const { sent, answer } = start(new Fake(), [recent], {
      run: () => new Promise<never>(() => undefined),
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    life.abort();
    expect(await within(answer)).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("answers cancelled while the passkey's start never comes", async () => {
    const fake = new Fake();
    fake.hold("stepUpPasskeyBegin");
    const { answer } = start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(fake.named("stepUpPasskeyBegin")).toHaveLength(1);
    });
    life.abort();
    expect(await within(answer)).toEqual({ kind: "cancelled" });
  });

  it("answers cancelled while the passkey support check never comes", async () => {
    const fake = new Fake();
    fake.hold("passkeySupport");
    const { answer } = start(fake);
    await vi.waitFor(() => {
      expect(fake.named("passkeySupport")).toHaveLength(1);
    });
    life.abort();
    expect(await within(answer)).toEqual({ kind: "cancelled" });
    expect(document.querySelector("dialog")).toBeNull();
  });
});

describe("stepUp: a plain session signs in again", () => {
  const again = refuse(403, "auth_recent_auth_required", "sign_in_again");

  it("opens the sign-in form with the username fixed in place of the step-up, then runs the action again", async () => {
    const { fake, sent, answer } = start(new Fake(), [again]);
    const d = await dialogOf();
    expect(d.querySelector("h2")?.textContent).toBe("Sign in again to continue");
    const name = field(d, "username");
    expect(name.value).toBe("mika");
    expect(name.readOnly).toBe(true);
    expect(document.activeElement).toBe(field(d, "password"));
    expect(buttons(d)).toEqual(["Cancel", "Sign in"]);
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("loginPassword")[0]?.args).toEqual([
      { username: "mika", password: "lantern harbour" },
    ]);
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    expect(sent()).toBe(2);
  });

  it("keeps the form on a wrong password, and answers cancelled on Cancel", async () => {
    const fake = new Fake().answer("loginPassword", refuse(401, "auth_invalid_credentials"));
    const { sent, answer } = start(fake, [again]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "wrong one");
    await userEvent.click(button(d, "Sign in"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "password"))).toBe("The password is wrong.");
    });
    await userEvent.click(button(d, "Cancel"));
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("stops, with words, when the sign-in needs a step the dialog does not hold", async () => {
    const fake = new Fake().answer(
      "loginPassword",
      ok({ pending: { ticket: "t", next: "second_factor", methods: ["totp"] } }),
    );
    const { answer } = start(fake, [again]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    expect(await answer).toEqual({
      kind: "failed",
      words: "This sign-in needs another step. Sign out, then sign in on the sign-in page.",
    });
  });

  const flagged = {
    ...everyMethod,
    secure: false,
    https_required: ["passkeys", "oidc"],
    https_origin: "https://tracker.example",
    temporary_password_https_only: true,
  } as const;

  it("refuses to send what reads as a temporary password, sending nothing", async () => {
    const { fake, answer } = start(new Fake(), [again], { state: flagged });
    const d = await dialogOf();
    const password = field(d, "password");
    await userEvent.fill(password, "abcd 2345 efgh 6789");
    await userEvent.click(button(d, "Sign in"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "This looks like a temporary password, which works only on https://tracker.example. If this is your password, sign in there.",
      );
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.activeElement).toBe(password);
    await userEvent.fill(password, "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("loginPassword")).toHaveLength(1);
  });

  it("sends the password it checked, whatever the field holds once the host's runner starts the work", async () => {
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { answer } = start(fake, [again], {
      state: flagged,
      run: async (_name, work) => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        field(await dialogOf(), "password").value = "abcd 2345 efgh 6789";
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("loginPassword")[0]?.args).toEqual([
      { username: "mika", password: "lantern harbour" },
    ]);
  });

  it("says to use HTTPS, naming no address, when the HTTPS origin it is given is plain HTTP", async () => {
    const { fake } = start(new Fake(), [again], {
      state: { ...flagged, https_origin: "http://tracker.example" },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "abcd 2345 efgh 6789");
    await userEvent.click(button(d, "Sign in"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "This looks like a temporary password, which works only over HTTPS. If this is your password, open the app over HTTPS and sign in there.",
      );
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
  });

  it("sends the password it accepted when the host resets the form in the same task", async () => {
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { answer } = start(fake, [again], { state: flagged });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    const form = d.querySelector("form") as HTMLFormElement;
    form.requestSubmit();
    form.reset();
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("loginPassword")[0]?.args).toEqual([
      { username: "mika", password: "lantern harbour" },
    ]);
  });

  it("sends the first password when a second press comes while the host's runner waits", async () => {
    const { promise: started, resolve: release } = Promise.withResolvers<undefined>();
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { answer } = start(fake, [again], {
      state: flagged,
      run: async (_name, work) => {
        await started;
        return work();
      },
    });
    const d = await dialogOf();
    const password = field(d, "password");
    await userEvent.fill(password, "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    password.value = "abcd 2345 efgh 6789";
    d.querySelector("form")?.requestSubmit();
    release(undefined);
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("loginPassword").map((c) => c.args)).toEqual([
      [{ username: "mika", password: "lantern harbour" }],
    ]);
  });

  it("signs in no more and runs the action no more when the host ends it before its runner starts the sign-in", async () => {
    const { promise: started, resolve: release } = Promise.withResolvers<undefined>();
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { sent, answer } = start(fake, [again], {
      run: async (_name, work) => {
        await started;
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    life.abort();
    release(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("runs the action no more when the host ends it while the sign-in is in flight", async () => {
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const release = fake.hold("loginPassword");
    const { sent, answer } = start(fake, [again]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    await vi.waitFor(() => {
      expect(fake.named("loginPassword")).toHaveLength(1);
    });
    life.abort();
    release();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("signs in no more and runs the action no more when the host closes the dialog before its runner starts the sign-in", async () => {
    const { promise: started, resolve: release } = Promise.withResolvers<undefined>();
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { sent, answer } = start(fake, [again], {
      run: async (_name, work) => {
        await started;
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    d.close();
    release(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("runs the action no more when the host closes the dialog while the sign-in is in flight", async () => {
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const release = fake.hold("loginPassword");
    const { sent, answer } = start(fake, [again]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    await vi.waitFor(() => {
      expect(fake.named("loginPassword")).toHaveLength(1);
    });
    d.close();
    release();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("takes no sign-in once Cancel closed the dialog, before its close event", async () => {
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { sent, answer } = start(fake, [again]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    button(d, "Cancel").click();
    d.querySelector("form")?.requestSubmit();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(sent()).toBe(1);
  });

  it("sends the person to the sign-in page when no state says whether a temporary password may cross", async () => {
    const fake = new Fake();
    const answer = stepUp(() => Promise.resolve(again), {
      client: fake.client,
      access: fake.access(),
      reason: REASON,
      signal: life.signal,
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Sign out, then sign in again on the sign-in page to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("sends the person to the sign-in page when an untyped host passes a null state", async () => {
    const fake = new Fake();
    const { answer } = start(fake, [again], {
      state: null as unknown as StateResponse,
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Sign out, then sign in again on the sign-in page to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("opens no password form on a plain request whose password sign-in needs HTTPS", async () => {
    const fake = new Fake();
    const { answer } = start(fake, [again], {
      state: { ...flagged, https_required: ["password"], temporary_password_https_only: false },
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Confirming it is you needs HTTPS. Open the app over HTTPS to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("opens no password form on a plain request where only a temporary password could cross", async () => {
    const fake = new Fake();
    const { answer } = start(fake, [again], {
      state: { ...flagged, password_login: false },
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Confirming it is you needs HTTPS. Open the app over HTTPS to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("sends the person to the sign-in page from an access module with no recogniser", async () => {
    const fake = new Fake();
    const { looksLikeTemporaryPassword: _gone, ...bare } = fake.access();
    const { answer } = start(fake, [again], {
      state: flagged,
      access: bare as unknown as StepUpOptions<FakeClient>["access"],
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Sign out, then sign in again on the sign-in page to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("signs in through the host's runner as a sign-in", async () => {
    const names: AccountAction[] = [];
    const fake = new Fake().answer("loginPassword", ok(signedIn));
    const { answer } = start(fake, [again], {
      run: (name, work) => {
        names.push(name);
        return work();
      },
    });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Sign in"));
    await answer;
    expect(names).toEqual(["auth.sign_in"]);
  });
});

describe("stepUp: each password route's transport policy", () => {
  const plainPassword = {
    ...everyMethod,
    secure: false,
    https_required: ["password", "passkeys", "oidc"],
    https_origin: "https://tracker.example",
  } as const;
  const again = refuse(403, "auth_recent_auth_required", "sign_in_again");

  it("offers no password on a plain request whose password sign-in needs HTTPS", async () => {
    const { fake } = start(new Fake(), [recent], { state: plainPassword });
    const d = await dialogOf();
    expect(shown(field(d, "password"))).toBe(false);
    expect(buttons(d)).not.toContain("Confirm");
    expect(fake.named("stepUpPassword")).toHaveLength(0);
  });

  it("offers no password from a state that does not hold the policy's fields", async () => {
    const { fake } = start(new Fake(), [recent], {
      state: { secure: true } as unknown as StateResponse,
    });
    const d = await dialogOf();
    expect(shown(field(d, "password"))).toBe(false);
    expect(fake.named("stepUpPassword")).toHaveLength(0);
  });

  it("sends no password an access module asks for where the policy withholds it", async () => {
    vi.stubGlobal("isSecureContext", false);
    const fake = new Fake();
    const access = {
      ...fake.access(),
      withStepUp: async <T>(
        c: FakeClient,
        action: () => Promise<Result<T>>,
      ): Promise<StepUpResult<T>> => {
        await action();
        const res = await c.stepUpPassword({ password: "lantern harbour" });
        return { kind: "step-up-failed", error: res as Refusal };
      },
    } as unknown as StepUpOptions<FakeClient>["access"];
    const { answer } = start(fake, [recent], { state: plainPassword, access });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Confirming it is you needs HTTPS. Open the app over HTTPS to do this.",
    });
    expect(fake.named("stepUpPassword")).toHaveLength(0);
  });

  it("opens no fresh sign-in form when the host mounts no password", async () => {
    const fake = new Fake();
    const { answer } = start(fake, [again], {
      state: { ...everyMethod, secure: false, https_required: ["passkeys", "oidc"] },
      parts: ["passkeys", "single-sign-on"],
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Sign out, then sign in again on the sign-in page to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("opens no fresh sign-in form while password sign-in is off", async () => {
    const fake = new Fake();
    const { answer } = start(fake, [again], {
      state: { ...everyMethod, secure: false, password_login: false, https_required: [] },
    });
    expect(await answer).toEqual({
      kind: "failed",
      words: "Sign out, then sign in again on the sign-in page to do this.",
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(document.querySelector("dialog")).toBeNull();
  });
});

describe("stepUp: a dialog close and the write's own answer", () => {
  const confirmOf = (d: HTMLElement): HTMLButtonElement =>
    [...d.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent.trim() === "Confirm",
    )!;

  it("keeps an ok answer the action returned when the dialog closes before the helper hands it back", async () => {
    const fake = new Fake();
    const base = fake.access();
    const after = Promise.withResolvers<undefined>();
    const withStepUp: typeof base.withStepUp = async (c, act, o) => {
      const r = await base.withStepUp(c, act, o);
      await after.promise;
      return r;
    };
    const { answer, sent } = start(fake, [recent], { access: { ...base, withStepUp } });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(confirmOf(d));
    await vi.waitFor(() => {
      expect(sent()).toBe(2);
    });
    d.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    after.resolve(undefined);
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
  });

  it("answers cancelled at a dialog close while the runner has not started the write again", async () => {
    type Guard = <R>(work: () => Promise<R>) => () => Promise<R>;
    const fake = new Fake();
    let n = 0;
    let ran = 0;
    const answer = stepUp(
      (_cancelled, guard?: Guard) => {
        n += 1;
        if (n === 1) {
          return Promise.resolve(recent);
        }
        const g: Guard = guard ?? ((w) => w);
        g(() => {
          ran += 1;
          return Promise.resolve(ok("revoked"));
        });
        return new Promise<never>(() => undefined);
      },
      {
        client: fake.client,
        access: fake.access(),
        reason: REASON,
        state: everyMethod,
        navigate: () => undefined,
        signal: life.signal,
      },
    );
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(confirmOf(d));
    await vi.waitFor(() => {
      expect(n).toBe(2);
    });
    d.close();
    const hung = new Promise((resolve) => setTimeout(() => resolve("hung"), 1000));
    expect(await Promise.race([answer, hung])).toEqual({ kind: "cancelled" });
    expect(ran).toBe(0);
  });
});

describe("stepUp: no work outlives its dialog", () => {
  /** An access module whose helper resumes after `barrier` once the
   *  proxied `name` read answers, the way a slower helper would. */
  const paused = (fake: Fake, name: "me" | "stepUpPasskeyBegin") => {
    const base = fake.access();
    const barrier = Promise.withResolvers<undefined>();
    const reached = Promise.withResolvers<undefined>();
    const withStepUp: typeof base.withStepUp = (c, act, o) =>
      base.withStepUp(
        new Proxy(c, {
          get(target, prop) {
            const value: unknown = Reflect.get(target, prop);
            if (prop !== name || typeof value !== "function") {
              return value;
            }
            return async (...args: unknown[]) => {
              const got: unknown = await (value as (...a: unknown[]) => unknown).apply(
                target,
                args,
              );
              reached.resolve(undefined);
              await barrier.promise;
              return got;
            };
          },
        }),
        act,
        o,
      );
    return { access: { ...base, withStepUp }, barrier, reached };
  };
  const drain = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 100));

  it("checks no passkey support once it ends between the methods' answer and the helper's next step", async () => {
    const fake = new Fake();
    const { access, barrier, reached } = paused(fake, "me");
    const { answer } = start(fake, [recent], { access });
    await reached.promise;
    life.abort();
    barrier.resolve(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    await drain();
    expect(fake.named("passkeySupport")).toHaveLength(0);
  });

  it("opens no browser prompt once it ends between the passkey's start and the helper's next step", async () => {
    const fake = new Fake();
    const { access, barrier, reached } = paused(fake, "stepUpPasskeyBegin");
    const { answer } = start(fake, [recent], { access });
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await reached.promise;
    life.abort();
    barrier.resolve(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    await drain();
    expect(fake.named("passkeyAssertion")).toHaveLength(0);
  });

  it("checks nothing and sends no sign-in once the dialog closes in the task its press came", async () => {
    const again = refuse(403, "auth_recent_auth_required", "sign_in_again");
    const flagged = {
      ...everyMethod,
      secure: false,
      https_required: ["passkeys", "oidc"],
      https_origin: "https://tracker.example",
      temporary_password_https_only: true,
    } as const;
    const { fake, answer } = start(new Fake(), [again], { state: flagged });
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "abcd 2345 efgh 6789");
    d.querySelector("form")?.requestSubmit();
    d.close();
    expect(await answer).toEqual({ kind: "cancelled" });
    await drain();
    expect(fake.named("looksLikeTemporaryPassword")).toHaveLength(0);
    expect(fake.named("loginPassword")).toHaveLength(0);
  });

  it("shows no error and moves no focus on an empty submit while Cancel's exit plays", async () => {
    vi.unstubAllGlobals();
    const { answer } = start();
    const d = await dialogOf();
    const password = field(d, "password");
    const cancel = button(d, "Cancel");
    cancel.focus();
    cancel.click();
    const at = document.activeElement;
    d.querySelector("form")?.requestSubmit();
    expect(password.hasAttribute("aria-invalid")).toBe(false);
    expect(document.activeElement).toBe(at);
    expect(await answer).toEqual({ kind: "cancelled" });
  });

  it("says nothing of trying again once the dialog closed during a rate limit's wait", async () => {
    const fake = new Fake().answer(
      "stepUpPassword",
      refuse(429, "auth_rate_limited", undefined, { "Retry-After": "1" }),
    );
    const { answer } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Too many attempts. Try again in 0:01.");
    });
    d.close();
    expect(await answer).toEqual({ kind: "cancelled" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(document.body.textContent).not.toContain("You can try again.");
  });

  it("leaves focus where the host moved it as the dialog closes", async () => {
    const { answer } = start();
    const d = await dialogOf();
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Elsewhere";
    document.body.append(elsewhere);
    d.close();
    elsewhere.focus();
    expect(await answer).toEqual({ kind: "cancelled" });
    await gone();
    expect(document.activeElement).toBe(elsewhere);
  });
});

describe("stepUp: the client the access helper gets", () => {
  it("hands every method outside the step-up its own answer and receiver", async () => {
    const fake = new Fake();
    const listed = { items: [] };
    class Adapter {
      readonly #canUse = false;
      canUsePassword(): boolean {
        return this.#canUse;
      }
      list(): Promise<typeof listed> {
        return Promise.resolve(this.#canUse ? { items: [] } : listed);
      }
    }
    const client = Object.assign(new Adapter(), fake.client);
    const base = fake.access();
    let sync: unknown;
    let async: unknown;
    const withStepUp: typeof base.withStepUp = async (c, act, o) => {
      const a = c as unknown as Adapter;
      sync = a.canUsePassword();
      async = await a.list();
      return base.withStepUp(c, act, o);
    };
    const answer = await stepUp(() => Promise.resolve(ok("revoked")), {
      client: client as FakeClient,
      access: { ...base, withStepUp },
      reason: REASON,
      state: everyMethod,
      navigate: () => undefined,
      signal: life.signal,
    });
    expect(answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(sync).toBe(false);
    expect(async).toBe(listed);
  });
});
