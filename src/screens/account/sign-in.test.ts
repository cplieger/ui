import { defineAction } from "@cplieger/reactive/actions";
import { createAuthClient, type Settled, type StateResponse } from "@cplieger/access";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { accountRunner, type DefineAction, type Runner } from "./run.js";
import { noteRefusal } from "./passkey-page.js";
import { mountSetup } from "./setup.js";
import { leaveAndReturn } from "./test-helpers/cached.js";
import { inState, whileBusy } from "./test-helpers/busy.js";
import { everyMethod, Fake, noAnswer, noSSO, ok, refuse, signedIn } from "./test-helpers/fake.js";
import { formsOf, sendsOnSubmitCall, submitsNatively } from "./test-helpers/native.js";
import { firstNotice } from "./test-helpers/notices.js";
import { newPage } from "./test-helpers/page.js";
import { nextTask } from "./test-helpers/task.js";
import {
  button,
  drawn,
  endBeforeMount,
  endScreen,
  input,
  mount,
  noticeOf,
  said,
  settled,
  signIn,
  submit,
  useSignIn,
} from "./test-helpers/sign-in.js";

useSignIn();

const REFUSED =
  "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.";

describe("mountSignIn: the panel", () => {
  it("never submits a form natively once its signal aborts", async () => {
    const { panel } = mount();
    await drawn(panel);
    endScreen();
    for (const form of formsOf(panel)) {
      expect(await submitsNatively(form)).toBe(false);
    }
  });

  it("makes no native submission of a filled form when a host calls its submit()", async () => {
    const { panel } = mount();
    await drawn(panel);
    await userEvent.fill(input(panel, "username"), "ada");
    await userEvent.fill(input(panel, "password"), "correct horse");
    for (const form of formsOf(panel)) {
      expect(await sendsOnSubmitCall(form)).toBe(false);
    }
  });

  // A request the host's own formdata listener sends is the host's route,
  // outside the native-action claim: Firefox fires formdata for this call.
  it("makes no native submission when a host's formdata listener sees its submit()", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const { panel } = mount();
    await drawn(panel);
    await userEvent.fill(input(panel, "username"), "ada");
    await userEvent.fill(input(panel, "password"), "correct horse");
    const form = input(panel, "password").form;
    expect(form).not.toBeNull();
    form?.addEventListener("formdata", (e) => {
      kept.push(
        fetch(`/__submit-hit/side-${crypto.randomUUID()}`, { method: "POST", body: e.formData }),
      );
    });
    expect(await sendsOnSubmitCall(form as HTMLFormElement)).toBe(false);
    await Promise.all(kept);
  });

  it("sees a host's submit() on a GET form reach the network", async () => {
    const form = document.createElement("form");
    form.append(Object.assign(document.createElement("input"), { name: "q", value: "x" }));
    document.body.append(form);
    try {
      expect(await sendsOnSubmitCall(form)).toBe(true);
    } finally {
      form.remove();
    }
  });

  it("holds the heading, the password form, a rule, the passkey and single sign-on, and the hint, in order", async () => {
    const { panel } = mount(new Fake(), { search: "?next=/feed" });
    await drawn(panel);
    const title = panel.querySelector("h1");
    expect(title?.textContent).toBe("Sign in");
    expect(panel.getAttribute("aria-labelledby")).toBe(title?.id);
    const user = input(panel, "username");
    expect(user.getAttribute("autocomplete")).toBe("username");
    expect(user.getAttribute("autocapitalize")).toBe("none");
    expect(user.getAttribute("autocorrect")).toBe("off");
    expect(user.spellcheck).toBe(false);
    expect(input(panel, "password").getAttribute("autocomplete")).toBe("current-password");
    expect(input(panel, "password").type).toBe("password");
    expect(submit(panel).dataset["variant"]).toBe("primary");
    const order = [...panel.querySelectorAll("h1, form, hr, button:not([type='submit']), a, p")]
      .filter((n) => n.closest(".cp-input-wrap") === null)
      .map(
        (n) =>
          n.tagName.toLowerCase() + (n.textContent.trim() === "" ? "" : `:${n.textContent.trim()}`),
      );
    expect(order).toEqual([
      "h1:Sign in",
      expect.stringMatching(/^form/),
      "p",
      "button:Use a temporary password",
      "hr",
      "button:Sign in with a passkey",
      "button:Continue with Authelia",
      "p:Lost access? Ask the app's owner for a temporary password.",
    ]);
    expect(panel.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("offers no registration while the server reads registration off", async () => {
    const closed = { ...everyMethod, registration: "off" as const };
    const { panel } = mount(new Fake(), { state: closed });
    await drawn(panel);
    const offers = [...panel.querySelectorAll("a, button")].map((n) => n.textContent.trim());
    expect(offers.length).toBeGreaterThan(0);
    for (const name of offers) {
      expect(name).not.toMatch(/regist|sign up|create (an |your )?account/i);
    }
    expect(panel.querySelector("a[href*='/register']")).toBeNull();
  });

  it("links the registration screen in either mode that takes new accounts", async () => {
    for (const registration of ["open", "approval"] as const) {
      const { panel } = mount(new Fake(), { state: { ...everyMethod, registration } });
      await drawn(panel);
      const link = [...panel.querySelectorAll("a")].find(
        (a) => a.textContent === "Create an account",
      );
      expect(link?.getAttribute("href"), registration).toBe("/register");
      panel.remove();
    }
    const { panel } = mount(new Fake(), {
      state: { ...everyMethod, registration: "open" },
      registerPath: "/join",
    });
    await drawn(panel);
    expect(panel.querySelector("a[href='/join']")?.textContent).toBe("Create an account");
  });

  it("draws no single sign-on when the server names no provider", async () => {
    const passkeyOnly = {
      ...noSSO(everyMethod),
      setup_required: false,
      password_login: true,
      passkeys: true,
      secure: true,
    };
    const off = mount(new Fake(), { state: passkeyOnly });
    await drawn(off.panel);
    expect(off.panel.querySelector("a[href*='/oidc/']")).toBeNull();
    expect(off.panel.textContent).not.toContain("Continue with");
    expect(off.panel.querySelectorAll("hr")).toHaveLength(1);
    off.panel.remove();
    const passwordOnly = mount(new Fake(), {
      state: { ...passkeyOnly, passkeys: false, passkey_login: false },
    });
    await drawn(passwordOnly.panel);
    expect(passwordOnly.panel.querySelector("hr")).toBeNull();
  });

  it("names the provider from the state's oidc_provider", async () => {
    const offered = {
      ...noSSO(everyMethod),
      setup_required: false,
      password_login: true,
      passkeys: false,
      passkey_login: false,
      secure: true,
      oidc_provider: "Authelia",
    } as const;
    const named = mount(new Fake(), { state: offered });
    await drawn(named.panel);
    expect(button(named.panel, "Continue with").textContent.trim()).toBe("Continue with Authelia");
  });

  it("draws its glyphs from the system's icon list, with no rule of its own", async () => {
    const { panel } = mount();
    await drawn(panel);
    const image = (icon: Element): string =>
      getComputedStyle(icon).getPropertyValue("--cp-icon-image");
    const key = panel.querySelector(".cp-icon[data-cp-icon='key-round']") as Element;
    const eye = panel.querySelector(".cp-icon[data-cp-icon='eye']") as Element;
    const outside = key.cloneNode() as Element;
    document.body.append(outside);
    expect(image(key)).toMatch(/^url\(/);
    expect(image(eye)).toMatch(/^url\(/);
    expect(image(eye)).not.toBe(image(key));
    expect(image(outside)).toBe(image(key));
  });

  it("shows a method only while the state and the mounted parts both have it", async () => {
    const fake = new Fake().answer(
      "state",
      ok({
        ...noSSO(everyMethod),
        setup_required: false,
        password_login: true,
        passkeys: true,
        oidc_provider: "Authelia",
        secure: true,
      }),
    );
    const { panel } = mount(fake, { parts: ["password", "single-sign-on"] });
    await drawn(panel);
    expect(panel.querySelector("form")).not.toBeNull();
    expect(button(panel, "passkey")).toBeUndefined();
    expect(button(panel, "Continue with")).toBeDefined();
  });

  it("makes the only method the primary when password sign-in is off, and draws no rule", async () => {
    const fake = new Fake().answer("state", ok({ ...noSSO(everyMethod), password_login: false }));
    const { panel } = mount(fake, { parts: ["password", "passkeys"] });
    await drawn(panel);
    expect(panel.querySelector("form")).toBeNull();
    expect(panel.querySelector("hr")).toBeNull();
    expect(button(panel, "Sign in with a passkey").dataset["variant"]).toBe("primary");
  });

  it("makes no primary of two methods without a password", async () => {
    const fake = new Fake().answer("state", ok({ ...everyMethod, password_login: false }));
    const { panel } = mount(fake, { parts: ["password", "passkeys", "single-sign-on"] });
    await drawn(panel);
    expect(panel.querySelector("[data-variant='primary']")).toBeNull();
  });

  it("leaves the passkey out where the browser runs no ceremony", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: false, conditional: false });
    const { panel } = mount(fake);
    await drawn(panel);
    expect(button(panel, "passkey")).toBeUndefined();
  });

  it("says sign-in is off when no method is on", async () => {
    const fake = new Fake().answer(
      "state",
      ok({
        ...noSSO(everyMethod),
        setup_required: false,
        password_login: false,
        passkeys: false,
        passkey_login: false,
        secure: true,
      }),
    );
    const { panel } = mount(fake);
    await drawn(panel);
    expect(panel.querySelector("form, button, a")).toBeNull();
    expect(noticeOf(panel)?.textContent).toBe("Sign-in is turned off. Ask the app's admin.");
  });

  it("takes the host's hint as words or a node, or none, and no heading on request", async () => {
    const code = document.createElement("code");
    code.textContent = "admin reset-password";
    const { panel } = mount(new Fake(), { recoveryHint: code, heading: false });
    await drawn(panel);
    expect(panel.querySelector("h1")).toBeNull();
    expect(panel.querySelector("[data-part='hint'] > code")).toBe(code);
    const other = mount(new Fake(), { recoveryHint: false });
    await drawn(other.panel);
    expect(other.panel.querySelector("[data-part='hint']")).toBeNull();
  });

  it("uses the state the host passes, and reads none", async () => {
    const fake = new Fake();
    const { panel } = mount(fake, {
      state: {
        ...noSSO(everyMethod),
        setup_required: false,
        password_login: true,
        passkeys: false,
        passkey_login: false,
        secure: true,
      },
    });
    await drawn(panel);
    expect(fake.named("state")).toHaveLength(0);
    expect(panel.querySelector("hr")).toBeNull();
  });

  it("shows the state read failing with Retry, which reads it again", async () => {
    const fake = new Fake().answer("state", noAnswer);
    const { panel } = mount(fake);
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    expect(noticeOf(panel)?.textContent).toContain(
      "The app is not answering. Check your connection, then try again.",
    );
    await userEvent.click(button(panel, "Retry"));
    await vi.waitFor(() => {
      expect(panel.querySelector("form")).not.toBeNull();
    });
    expect(fake.named("state")).toHaveLength(2);
    expect(noticeOf(panel)).toBeNull();
  });

  it("says a refused redirect is the app's setup, not the connection", async () => {
    const fake = new Fake().answer("state", { ...noAnswer, error: "redirect", code: "redirect" });
    const { panel } = mount(fake);
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    expect(noticeOf(panel)?.textContent).toContain(
      "The app sent this request to another address, so it was not sent on. Ask the app's admin.",
    );
  });

  it("is busy with the form's shape while a slow state read runs", async () => {
    const fake = new Fake();
    const release = fake.hold("state");
    const { panel } = mount(fake);
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-skeleton")).not.toBeNull();
    });
    expect(panel.getAttribute("aria-busy")).toBe("true");
    release();
    await drawn(panel);
    expect(panel.querySelector(".cp-skeleton")).toBeNull();
  });

  it("warns when the session ended because it was used from two places", async () => {
    const { panel } = mount(new Fake(), { search: "?arrived=old-cookie" });
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
    expect(noticeOf(panel)?.textContent).toBe(
      "Your sign-in was used from two places, so it has ended. That happens once when you add this app to the Dock of a Mac. It can also happen after the browser crashed. If it was neither, sign in and change your password, if you have one.",
    );
  });

  it("offers no passkey while nobody in the app has one", async () => {
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("state", ok({ ...everyMethod, passkey_login: false }));
    const { panel } = mount(fake);
    await drawn(panel);
    expect(panel.textContent).not.toContain("passkey");
    expect(input(panel, "username").getAttribute("autocomplete")).toBe("username");
    expect(fake.named("signInWithPasskey")).toHaveLength(0);
  });

  it("opens with the notice of the step that sent the person here", async () => {
    const { panel } = mount(new Fake(), { arrived: "session-ended" });
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("neutral");
    expect(noticeOf(panel)?.textContent).toBe("Your session ended. Sign in to continue.");
    const set = mount(new Fake(), { arrived: "password-set", username: "mika" });
    await drawn(set.panel);
    expect(noticeOf(set.panel)?.dataset["tone"]).toBe("success");
    expect(noticeOf(set.panel)?.textContent).toBe("Password set. Sign in with it.");
    expect(input(set.panel, "username").value).toBe("mika");
  });

  it("reads a sign-out of this device from the address", async () => {
    const { panel } = mount(new Fake(), { search: "?arrived=signed-out" });
    await drawn(panel);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("neutral");
    expect(noticeOf(panel)?.textContent).toBe("You signed out.");
  });

  it("opens with no notice for an arrival it does not know", async () => {
    const { panel } = mount(new Fake(), { search: "?arrived=transport-changed" });
    await drawn(panel);
    expect(noticeOf(panel)).toBeNull();
  });

  it("fits a 320px phone without a sideways scroll", async () => {
    await page.viewport(320, 640);
    const { panel } = mount(new Fake());
    await drawn(panel);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });
});

describe("mountSignIn: password", () => {
  it("signs in through the runner, offers the password to the browser and goes to next", async () => {
    const navigate = vi.fn<(url: string) => void>();
    const { panel, fake } = mount(new Fake(), { navigate, search: "?next=/feed%3Fpage%3D2" });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/feed?page=2");
    });
    expect(fake.named("loginPassword")[0]?.args).toEqual([
      { username: "mika", password: "lantern harbour" },
    ]);
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual(["mika", "lantern harbour"]);
  });

  it.each([
    "//evil.example/x",
    "/\\evil.example",
    "/\t/evil.example",
    "https://evil.example/",
    "/.//evil.example",
    "/foo/..//evil.example",
    "/%2e//evil.example",
    "/.\\/evil.example",
    "//",
    "///",
    "//?x",
    "/\\",
    "/\\/",
    "/\t/",
  ])("goes home for a next of %j, which leaves the origin or does not parse", async (next) => {
    const navigate = vi.fn<(url: string) => void>();
    const { panel } = mount(new Fake(), {
      navigate,
      search: `?${new URLSearchParams({ next }).toString()}`,
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/");
    });
  });

  it.each(["//evil.example/x", "https://evil.example/", "/\\evil.example", "/\t/evil.example"])(
    "goes home for a next option of %j, as for the query's",
    async (next) => {
      const navigate = vi.fn<(url: string) => void>();
      const onSignedIn = vi.fn();
      const { panel } = mount(new Fake(), { navigate, next });
      await drawn(panel);
      await signIn(panel);
      await vi.waitFor(() => {
        expect(navigate).toHaveBeenCalledWith("/");
      });
      const other = mount(new Fake(), { onSignedIn, next });
      await drawn(other.panel);
      await signIn(other.panel);
      await vi.waitFor(() => {
        expect(onSignedIn).toHaveBeenCalledWith({ next: "/", cloneWarning: false });
      });
    },
  );

  it("keeps a next's query and fragment on this origin", async () => {
    const navigate = vi.fn<(url: string) => void>();
    const { panel } = mount(new Fake(), {
      navigate,
      search: `?${new URLSearchParams({ next: "/feed?x=1#a" }).toString()}`,
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/feed?x=1#a");
    });
  });

  it("tells the host when a passkey may have been copied", async () => {
    const onSignedIn = vi.fn();
    const fake = new Fake().answer("signInWithPasskey", {
      kind: "signed-in",
      result: { ...signedIn, clone_warning: true },
    });
    const { panel } = mount(fake, { onSignedIn, next: "/home" });
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await vi.waitFor(() => {
      expect(onSignedIn).toHaveBeenCalledWith({ next: "/home", cloneWarning: true });
    });
  });

  it("asks for an empty field on the field, sends nothing, and clears it once typed", async () => {
    const { panel, fake } = mount();
    await drawn(panel);
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.click(submit(panel));
    const pass = input(panel, "password");
    expect(pass.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(`${pass.id}-error`)?.textContent).toBe("Enter your password.");
    expect(document.activeElement).toBe(pass);
    expect(fake.named("loginPassword")).toHaveLength(0);
    await userEvent.keyboard("x");
    expect(pass.hasAttribute("aria-invalid")).toBe(false);
  });

  it("lists two empty fields in the summary and focuses it", async () => {
    const { panel } = mount();
    await drawn(panel);
    await userEvent.click(submit(panel));
    const summary = panel.querySelector<HTMLElement>("form > .cp-notice");
    expect(summary?.hidden).toBe(false);
    expect(summary?.querySelector("strong")?.textContent).toBe("2 fields need a fix");
    expect([...(summary?.querySelectorAll("a") ?? [])].map((a) => a.textContent)).toEqual([
      "Email address",
      "Password",
    ]);
    expect(document.activeElement).toBe(summary);
  });

  it("says a wrong credential without naming which, and selects the password", async () => {
    const fake = new Fake().answer("loginPassword", refuse(401, "auth_invalid_credentials"));
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("The email address or password is wrong.");
    });
    const pass = input(panel, "password");
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    expect(document.activeElement).toBe(pass);
    expect([pass.selectionStart, pass.selectionEnd]).toEqual([0, pass.value.length]);
    expect(input(panel, "username").value).toBe("mika");
    await vi.waitFor(() => {
      expect(said("assertive")).toBe("The email address or password is wrong.");
    });
  });

  it("puts an invalid username's words on the field, by reason", async () => {
    const fake = new Fake().answer(
      "loginPassword",
      refuse(400, "auth_username_invalid", "disallowed_character"),
    );
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel, "mika\u200d");
    const user = input(panel, "username");
    await vi.waitFor(() => {
      expect(user.getAttribute("aria-invalid")).toBe("true");
    });
    expect(document.getElementById(`${user.id}-error`)?.textContent).toBe(
      "This address contains a character that cannot be used.",
    );
  });

  it("counts a rate limit down from Retry-After, holds the buttons, and says only its start and end", async () => {
    // The countdown's ticks alone run on fake time.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const fake = new Fake().answer(
        "loginPassword",
        refuse(429, "rate_limited", undefined, { "Retry-After": "62" }),
      );
      const { panel } = mount(fake);
      await drawn(panel);
      await userEvent.fill(input(panel, "username"), "mika");
      await userEvent.fill(input(panel, "password"), "lantern harbour");
      // From here on, no command that waits on the browser: one moves the
      // fake clock while it waits.
      const form = submit(panel).form as HTMLFormElement;
      form.requestSubmit();
      await settled(() => noticeOf(panel)?.textContent === "Too many attempts. Try again in 1:02.");
      expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
      expect(submit(panel).getAttribute("aria-disabled")).toBe("true");
      expect(button(panel, "Sign in with a passkey").getAttribute("aria-disabled")).toBe("true");
      await settled(() => said("polite") === "Too many attempts. Try again in 1:02.");
      form.requestSubmit();
      expect(fake.named("loginPassword")).toHaveLength(1);
      vi.advanceTimersByTime(3000);
      expect(noticeOf(panel)?.textContent).toBe("Too many attempts. Try again in 0:59.");
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(said("polite")).toBe("Too many attempts. Try again in 1:02.");
      vi.advanceTimersByTime(59_000);
      expect(noticeOf(panel)).toBeNull();
      expect(submit(panel).hasAttribute("aria-disabled")).toBe(false);
      await settled(() => said("polite") === "You can sign in again.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a busy server once, silently, a second later", async () => {
    const fake = new Fake().answer(
      "loginPassword",
      refuse(503, "auth_busy"),
      ok({ signed_in: signedIn }),
    );
    const navigate = vi.fn<(url: string) => void>();
    const { panel } = mount(fake, { navigate });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(
      () => {
        expect(navigate).toHaveBeenCalledWith("/");
      },
      { timeout: 2500 },
    );
    expect(fake.named("loginPassword")).toHaveLength(2);
    expect(noticeOf(panel)).toBeNull();
  });

  it("says a server still busy after the retry", async () => {
    const fake = new Fake().answer(
      "loginPassword",
      refuse(503, "auth_busy"),
      refuse(503, "auth_busy"),
    );
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(
      () => {
        expect(noticeOf(panel)?.textContent).toBe("The server is busy. Try again in a moment.");
      },
      { timeout: 2500 },
    );
  });

  it.each([
    [
      refuse(503, "accounts_unavailable"),
      "Sign-in is unavailable right now. Try again in a few seconds.",
    ],
    [noAnswer, "The app is not answering. Check your connection, then try again."],
    [refuse(500, "something_new"), "The server could not do this. Try again in a moment."],
    [
      { ...noAnswer, status: 200, error: "decode", code: "auth_invalid_credentials" },
      "The server could not do this. Try again in a moment.",
    ],
  ] as const)("words a refusal that names no field: %j", async (answer, words) => {
    const fake = new Fake().answer("loginPassword", answer);
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    expect(input(panel, "password").value).toBe("lantern harbour");
  });

  it("words a body access could not read, sent as the field held it", async () => {
    const fake = new Fake().answer("loginPassword", refuse(400, "bad_body", "malformed_json"));
    const { panel } = mount(fake);
    await drawn(panel);
    input(panel, "username").value = "a\ud800";
    await userEvent.fill(input(panel, "password"), "lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The app could not read what was sent. Check for unusual characters, then try again.",
      );
    });
    expect(JSON.stringify(fake.named("loginPassword")[0]?.args[0])).toBe(
      String.raw`{"username":"a\ud800","password":"lantern harbour"}`,
    );
  });

  it("redraws without the form when password sign-in was turned off meanwhile", async () => {
    const fake = new Fake()
      .answer("loginPassword", refuse(403, "auth_password_login_disabled"))
      .answer("state", ok(everyMethod), ok({ ...everyMethod, password_login: false }));
    const { panel } = mount(fake, { parts: ["password", "passkeys", "single-sign-on"] });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(panel.querySelector("form")).toBeNull();
    });
    expect(noticeOf(panel)?.textContent).toBe(
      "Password sign-in is turned off. Sign in another way.",
    );
  });

  it("shows the host's words for a code", async () => {
    const fake = new Fake().answer("loginPassword", refuse(401, "auth_invalid_credentials"));
    const { panel } = mount(fake, { words: { auth_invalid_credentials: "No match." } });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("No match.");
    });
  });

  it("shows Show on the password, with its name as a tip", async () => {
    const { panel } = mount();
    await drawn(panel);
    const reveal = panel.querySelector<HTMLButtonElement>(
      ".cp-input-wrap > button",
    ) as HTMLButtonElement;
    expect(reveal.getAttribute("aria-label")).toBe("Show password");
    expect(reveal.dataset["cpTip"]).toBe("Show password");
    await userEvent.click(reveal);
    expect(input(panel, "password").type).toBe("text");
    expect(reveal.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("mountSignIn: passkey", () => {
  it("signs in with the button's passkey", async () => {
    const navigate = vi.fn<(url: string) => void>();
    const { panel, fake } = mount(new Fake(), { navigate });
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/");
    });
    expect(fake.named("signInWithPasskey")).toHaveLength(1);
  });

  it.each([
    [{ kind: "cancelled" }, null, null],
    [{ kind: "timeout" }, "warning", "The passkey request ran out of time. Try again."],
    [{ kind: "ceremony-expired" }, "warning", "The passkey request ran out of time. Try again."],
    [
      { kind: "unknown-credential" },
      "warning",
      "That passkey is not registered here. Try another one, or sign in another way.",
    ],
    [{ kind: "verification-failed" }, "danger", "That passkey could not be checked. Try again."],
    [
      { kind: "failed", error: refuse(403, "auth_origin_refused") },
      "danger",
      "Passkeys do not work at this address. Open the app at its usual address, or ask its admin to check its public URL.",
    ],
    [{ kind: "failed", error: "SecurityError" }, "danger", REFUSED],
    [
      { kind: "failed", error: "UnknownError" },
      "danger",
      "The passkey request did not finish. Try again, or sign in another way.",
    ],
  ] as const)("words the outcome %j", async (outcome, tone, words) => {
    const fake = new Fake().answer("signInWithPasskey", outcome);
    const { panel } = mount(fake);
    await drawn(panel);
    const press = button(panel, "Sign in with a passkey");
    await userEvent.click(press);
    await vi.waitFor(() => {
      expect(fake.named("signInWithPasskey")).toHaveLength(1);
      expect(press.hasAttribute("data-async-status")).toBe(false);
    });
    expect(noticeOf(panel)?.dataset["tone"] ?? null).toBe(tone);
    expect(noticeOf(panel)?.textContent ?? null).toBe(words);
  });

  it("offers passkeys in the username's autofill, and ends that request before the button's own", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: true, conditional: true });
    const pending = new Promise<never>(() => undefined);
    fake.answer("signInWithPasskey", () => pending);
    const { panel } = mount(fake);
    await drawn(panel);
    expect(input(panel, "username").getAttribute("autocomplete")).toBe("username webauthn");
    const [first] = fake.named("signInWithPasskey");
    const o = first?.args[1] as { mediation?: string; signal?: AbortSignal };
    expect(o.mediation).toBe("conditional");
    expect(o.signal?.aborted).toBe(false);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    expect(o.signal?.aborted).toBe(true);
    await vi.waitFor(() => {
      expect(fake.named("signInWithPasskey")).toHaveLength(2);
    });
    expect(fake.named("signInWithPasskey")[1]?.args[1]).toBeUndefined();
  });

  it("ends the autofill request before a password submit, and signs in from the autofill's pick", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: true, conditional: true });
    fake.answer("signInWithPasskey", () => new Promise<never>(() => undefined));
    const { panel } = mount(fake);
    await drawn(panel);
    const o = fake.named("signInWithPasskey")[0]?.args[1] as { signal?: AbortSignal };
    await signIn(panel);
    expect(o.signal?.aborted).toBe(true);

    const picked = new Fake().answer("passkeySupport", { webauthn: true, conditional: true });
    const navigate = vi.fn<(url: string) => void>();
    const other = mount(picked, { navigate });
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("/");
    });
    expect(other.panel.querySelector("form")).not.toBeNull();
  });

  it("takes the sign-in an autofill pick completed after a password submit ended its request", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .answer("signInWithPasskey", () => late.promise)
      .answer(
        "loginPassword",
        ok({ pending: { ticket: "t1", next: "second_factor", methods: ["totp"] } }),
      );
    const went: string[] = [];
    const { panel } = mount(fake, {
      navigate: (url) => {
        went.push(url);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    late.resolve({ kind: "signed-in", result: signedIn });
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });

  it.each([
    ["a next step", ok({ pending: { ticket: "t1", next: "second_factor", methods: ["totp"] } })],
    ["a refusal", refuse(401, "auth_invalid_credentials")],
  ] as const)(
    "draws nothing of %s the password answers after the autofill's pick signed in",
    async (_, answer) => {
      const late = Promise.withResolvers<unknown>();
      const password = Promise.withResolvers<unknown>();
      const fake = new Fake()
        .answer("passkeySupport", { webauthn: true, conditional: true })
        .answer("signInWithPasskey", () => late.promise)
        .answer("loginPassword", () => password.promise);
      const went: string[] = [];
      const { panel } = mount(fake, {
        onSignedIn: ({ next }) => {
          went.push(next);
        },
      });
      await drawn(panel);
      await signIn(panel);
      late.resolve({ kind: "signed-in", result: signedIn });
      await vi.waitFor(() => {
        expect(went).toEqual(["/"]);
      });
      password.resolve(answer);
      // Past the 400 ms a confirm cycle's shown busy state holds an answer.
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(panel.querySelector("input[name='code']")).toBeNull();
      expect(noticeOf(panel)).toBeNull();
      expect(fake.named("signInWithPasskey")).toHaveLength(1);
      expect(went).toEqual(["/"]);
    },
  );

  it("draws no miss of the passkey button's request after the autofill's pick signed in", async () => {
    const late = Promise.withResolvers<unknown>();
    const pressed = Promise.withResolvers<unknown>();
    const fake = new Fake().answer("passkeySupport", { webauthn: true, conditional: true }).answer(
      "signInWithPasskey",
      () => late.promise,
      () => pressed.promise,
    );
    const went: string[] = [];
    const { panel } = mount(fake, {
      navigate: (url) => {
        went.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    late.resolve({ kind: "signed-in", result: signedIn });
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    pressed.resolve({ kind: "verification-failed" });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(noticeOf(panel)).toBeNull();
    expect(fake.named("signInWithPasskey")).toHaveLength(2);
    expect(went).toEqual(["/"]);
  });

  it("sends nothing from the code step once the autofill's pick signed in", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .answer("signInWithPasskey", () => late.promise)
      .answer(
        "loginPassword",
        ok({ pending: { ticket: "t1", next: "second_factor", methods: ["totp"] } }),
      );
    const went: string[] = [];
    const { panel } = mount(fake, {
      navigate: (url) => {
        went.push(url);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    late.resolve({ kind: "signed-in", result: signedIn });
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    await userEvent.fill(input(panel, "code"), "123456");
    await userEvent.click(submit(panel));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fake.named("loginCode")).toHaveLength(0);
    expect(went).toEqual(["/"]);
  });

  it("hands on once when the password signed in before the autofill's pick", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .answer("signInWithPasskey", () => late.promise);
    const went: string[] = [];
    const { panel } = mount(fake, {
      navigate: (url) => {
        went.push(url);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    late.resolve({ kind: "signed-in", result: signedIn });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(went).toEqual(["/"]);
  });

  it.each([
    [
      "a refused begin",
      { ok: false, status: 503, error: "unavailable", code: "accounts_unavailable" },
      "Sign-in is unavailable right now. Try again in a few seconds.",
    ],
  ] as const)(
    "asks the autofill once after %s, and once more per press",
    async (_, error, words) => {
      const fake = new Fake()
        .answer("passkeySupport", { webauthn: true, conditional: true })
        .always("signInWithPasskey", { kind: "failed", error });
      const { panel } = mount(fake);
      await drawn(panel);
      const second = (): Promise<void> => new Promise((done) => setTimeout(done, 1000));
      await second();
      expect(fake.named("signInWithPasskey")).toHaveLength(1);
      expect(noticeOf(panel)?.textContent).toBe(words);
      await userEvent.click(button(panel, "Sign in with a passkey"));
      await second();
      // The press's own request, then the autofill's one restart.
      expect(fake.named("signInWithPasskey")).toHaveLength(3);
      expect(noticeOf(panel)?.textContent).toBe(words);
    },
  );

  it("keeps the notice in place when the browser cannot run the autofill, asking once, and says so on a press", async () => {
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", { kind: "failed", error: "UnknownError" });
    const { panel } = mount(fake, { arrived: "session-ended" });
    await drawn(panel);
    await vi.waitFor(() => {
      expect(fake.named("signInWithPasskey")).toHaveLength(1);
    });
    await nextTask();
    expect(noticeOf(panel)?.textContent).toBe("Your session ended. Sign in to continue.");
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The passkey request did not finish. Try again, or sign in another way.",
      );
    });
  });

  it("stops the autofill and drops the passkey once the browser refuses it for the page", async () => {
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", { kind: "failed", error: "SecurityError" });
    const { panel } = mount(fake);
    await drawn(panel);
    await new Promise((done) => setTimeout(done, 1000));
    expect(fake.named("signInWithPasskey")).toHaveLength(1);
    expect(noticeOf(panel)?.textContent).toBe(REFUSED);
    expect(input(panel, "username").getAttribute("autocomplete")).toBe("username");
    expect(button(panel, "passkey")).toBeUndefined();
  });

  it("says the server failed when the autofill's write throws, and does not ask again", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: true, conditional: true });
    let calls = 0;
    const run: Runner = (name, work) => {
      if (name !== "auth.sign_in_passkey") {
        return work();
      }
      calls += 1;
      return Promise.reject(new Error("the action log refused it"));
    };
    const { panel } = mount(fake, { run });
    await drawn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The server could not do this. Try again in a moment.",
      );
    });
    await new Promise((done) => setTimeout(done, 1000));
    expect(calls).toBe(1);
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
  });
});

describe("mountSignIn: single sign-on return", () => {
  it.each([
    ["auth_busy", "danger", "The server is busy. Try again in a moment."],
    [
      "accounts_unavailable",
      "danger",
      "Sign-in is unavailable right now. Try again in a few seconds.",
    ],
    [
      "not_found",
      "warning",
      "Your sign-in with Authelia ended: it timed out, or a newer sign-in in this browser replaced it. Sign in again.",
    ],
    [
      "auth_token_invalid",
      "danger",
      "This invite no longer works. Ask whoever sent it for a new one.",
    ],
    [
      "auth_identity_taken",
      "warning",
      "This Authelia account already signs in to an account here. Sign in with Authelia instead.",
    ],
    [
      "auth_oidc_state_lost",
      "warning",
      "Your sign-in with Authelia expired, or it began in another browser. Start again.",
    ],
  ])("words a return that failed with %s over the form", async (code, tone, text) => {
    const { panel } = mount(new Fake(), { search: `?auth_error=${code}` });
    await drawn(panel);
    expect(noticeOf(panel)?.textContent).toBe(text);
    expect(noticeOf(panel)?.dataset["tone"]).toBe(tone);
    expect(input(panel, "password")).not.toBeNull();
  });

  it("removes the outcome from the address and keeps the rest", async () => {
    const before = location.href;
    history.replaceState(null, "", "?next=/feed&auth_error=auth_oidc_failed");
    try {
      const { panel } = mount(new Fake(), { search: location.search });
      await drawn(panel);
      expect(location.search).toBe("?next=%2Ffeed");
    } finally {
      history.replaceState(null, "", before);
    }
  });
});

describe("mountSignIn: writes as actions", () => {
  it("runs each write as a sensitive action of its own name, defined once", async () => {
    const defined: { name: string; sensitive: true; error: false }[] = [];
    const define: DefineAction = (definition) => {
      defined.push(definition);
      return {
        dispatch: (work) => ({
          outcome: definition.run(work).then((value) => ({ status: "success" as const, value })),
        }),
      };
    };
    const fake = new Fake().answer("loginPassword", refuse(401, "auth_invalid_credentials"));
    const { panel } = mount(fake, { run: accountRunner(define) });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("The email address or password is wrong.");
    });
    await signIn(panel);
    await vi.waitFor(() => {
      expect(fake.named("loginPassword")).toHaveLength(2);
    });
    expect(defined.map((d) => [d.name, d.sensitive, d.error])).toEqual([
      ["auth.sign_in", true, false],
    ]);
  });

  it("runs a write as an action of reactive's own", async () => {
    const fake = new Fake().answer("loginPassword", refuse(401, "auth_invalid_credentials"));
    const { panel } = mount(fake, { run: accountRunner(defineAction) });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("The email address or password is wrong.");
    });
  });

  it("shows a write that ended in error as the server failing", async () => {
    const define: DefineAction = () => ({
      dispatch: () => ({ outcome: Promise.resolve({ status: "error" as const }) }),
    });
    const { panel } = mount(new Fake(), { run: accountRunner(define) });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The server could not do this. Try again in a moment.",
      );
    });
  });
});

describe("mountSignIn: lifetime", () => {
  it("stops the countdown and the autofill request when its signal aborts", async () => {
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", () => new Promise<never>(() => undefined))
      .answer("loginPassword", refuse(429, "rate_limited", undefined, { "Retry-After": "30" }));
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(submit(panel).getAttribute("aria-disabled")).toBe("true");
      expect(fake.named("signInWithPasskey")).toHaveLength(2);
    });
    const o = fake.named("signInWithPasskey")[1]?.args[1] as { signal?: AbortSignal };
    expect(o.signal?.aborted).toBe(false);
    endScreen();
    expect(o.signal?.aborted).toBe(true);
    expect(submit(panel).hasAttribute("aria-disabled")).toBe(false);
  });

  it("begins anew on the page Back brings back after the sign-in went on, going to the same place", async () => {
    const navigated: string[] = [];
    const { panel, fake } = mount(new Fake(), {
      search: "?next=/feed",
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigated).toEqual(["/feed"]);
    });
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(2);
      expect(panel.getAttribute("aria-busy")).toBeNull();
    });
    expect(input(panel, "password").value).toBe("");
    await signIn(panel);
    await vi.waitFor(() => {
      expect(navigated).toEqual(["/feed", "/feed"]);
    });
  });

  it("leaves a restored page alone once its signal aborts", async () => {
    const navigated: string[] = [];
    const { panel, fake } = mount(new Fake(), {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toHaveLength(1);
    });
    endScreen();
    const markup = panel.innerHTML;
    leaveAndReturn();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(navigated).toHaveLength(1);
    expect(panel.innerHTML).toBe(markup);
    expect(fake.named("state")).toHaveLength(1);
  });

  it("ends the autofill's request of the page that was left, and asks again on the one Back brings back", async () => {
    const fake = new Fake()
      .always("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", () => new Promise(() => undefined));
    const { panel } = mount(fake);
    await drawn(panel);
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("signInWithPasskey")).toHaveLength(2);
    });
    const ended = fake
      .named("signInWithPasskey")
      .map((c) => (c.args[1] as { readonly signal: AbortSignal }).signal.aborted);
    expect(ended).toEqual([true, false]);
  });

  it("says an arrival and a return once, never on the page Back brings back", async () => {
    const { panel, fake } = mount(new Fake(), {
      search: "?arrived=signed-out&auth_error=auth_oidc_failed",
      state: everyMethod,
    });
    await drawn(panel);
    expect(noticeOf(panel)).not.toBeNull();
    expect(fake.named("state")).toHaveLength(0);
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(1);
      expect(panel.getAttribute("aria-busy")).toBeNull();
    });
    expect(noticeOf(panel)).toBeNull();
  });

  it("empties the password while the browser keeps it, which gets what was typed", async () => {
    const fake = new Fake();
    const release = fake.hold("storePasswordCredential");
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(fake.named("storePasswordCredential").map((c) => c.args)).toEqual([
        ["mika", "lantern harbour"],
      ]);
    });
    expect(input(panel, "password").value).toBe("");
    expect(input(panel, "username").value).toBe("mika");
    release();
  });

  it.each([
    [
      "as the page is left",
      () => {
        dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      },
    ],
    ["as the host ends the screen", endScreen],
  ])("empties the password %s", async (_, leave) => {
    const { panel } = mount();
    await drawn(panel);
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.fill(input(panel, "password"), "lantern harbour");
    leave();
    expect(input(panel, "password").value).toBe("");
    expect(input(panel, "username").value).toBe("mika");
  });

  it("has the password out of the page while it empties it, since Chromium keeps no page whose field a script empties on the way out", async () => {
    const { panel } = mount();
    await drawn(panel);
    const field = input(panel, "password");
    const before = field.nextSibling;
    await userEvent.fill(field, "lantern harbour");
    const inPage: boolean[] = [];
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    Object.defineProperty(field, "value", {
      configurable: true,
      get: () => value.get!.call(field) as string,
      set: (v: string) => {
        inPage.push(field.isConnected);
        value.set!.call(field, v);
      },
    });
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(inPage).toEqual([false]);
    expect(field.value).toBe("");
    expect(input(panel, "password")).toBe(field);
    expect(field.nextSibling).toBe(before);
  });

  it("empties a typed password that is shown, as the person goes to the provider", async () => {
    const navigated: string[] = [];
    const { panel } = mount(new Fake(), {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.fill(input(panel, "password"), "lantern harbour");
    await userEvent.click(panel.querySelector<HTMLElement>("button[aria-label='Show password']")!);
    expect(input(panel, "password").type).toBe("text");
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toHaveLength(1);
    });
    expect(input(panel, "password").value).toBe("");
  });

  it("does nothing on an aborted signal", () => {
    endBeforeMount();
    const { panel, fake } = mount();
    expect(panel.childElementCount).toBe(0);
    expect(fake.calls).toHaveLength(0);
  });
});

/** A plain request, whose every credential route access refuses. */
const plain: StateResponse = {
  ...everyMethod,
  password_login: false,
  passkeys: false,
  passkey_login: false,
  secure: false,
  https_required: ["password", "passkeys", "oidc"],
  https_origin: "https://tracker.example",
};

describe("mountSignIn: over plain HTTP", () => {
  it("shows This app needs HTTPS, linked there, and no form or other way", async () => {
    const fake = new Fake().answer("state", ok(plain));
    const { panel } = mount(fake, { app: "Release tracker", arrived: "session-ended" });
    await drawn(panel);
    expect(panel.querySelector("form")).toBeNull();
    expect(button(panel, "passkey")).toBeUndefined();
    expect(panel.querySelector("a[href*='/oidc/']")).toBeNull();
    const empty = panel.querySelector(".cp-empty");
    expect(empty?.querySelector("p")?.textContent).toBe("This app needs HTTPS.");
    const link = empty?.querySelector("a");
    expect(link?.textContent).toBe("Open Release tracker over HTTPS");
    expect(link?.dataset["variant"]).toBe("primary");
    expect(link?.href.startsWith("https://tracker.example/")).toBe(true);
  });

  it("links an HTTPS origin, with its port, to this page there", async () => {
    const fake = new Fake().answer(
      "state",
      ok({ ...plain, https_origin: "https://tracker.example:8443" }),
    );
    const { panel } = mount(fake, { app: "Release tracker" });
    await drawn(panel);
    expect(panel.querySelector<HTMLAnchorElement>(".cp-empty a")?.href).toBe(
      `https://tracker.example:8443${location.pathname}${location.search}`,
    );
  });

  it("says the sentence alone when the app named no HTTPS address", async () => {
    const { https_origin: _gone, ...bare } = plain;
    const fake = new Fake().answer("state", ok(bare));
    const { panel } = mount(fake);
    await drawn(panel);
    expect(panel.querySelector(".cp-empty")?.textContent).toBe("This app needs HTTPS.");
    expect(panel.querySelector(".cp-empty a")).toBeNull();
  });

  it("ends the autofill and asks no more once a password answers auth_https_required", async () => {
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .answer("loginPassword", refuse(403, "auth_https_required"));
    fake.always("signInWithPasskey", () => new Promise<never>(() => undefined));
    const { panel } = mount(fake, { app: "Release tracker" });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    const asked = fake.calls.length;
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.calls.slice(asked)).toEqual([]);
    const autofill = fake
      .named("signInWithPasskey")
      .map((c) => (c.args[1] as { signal?: AbortSignal } | undefined)?.signal?.aborted);
    expect(autofill.every((aborted) => aborted === true)).toBe(true);
    expect(panel.querySelector("form, input, button")).toBeNull();
  });

  it.each([
    ["the first state read", "state"],
    ["a passkey sign-in", "signInWithPasskey"],
  ])("draws only the refusal when %s answers auth_https_required", async (_what, method) => {
    const refusal = refuse(403, "auth_https_required");
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: false })
      .answer(method, method === "state" ? refusal : { kind: "failed", error: refusal });
    const { panel } = mount(fake, { app: "Release tracker" });
    await drawn(panel);
    if (method !== "state") {
      await userEvent.click(button(panel, "Sign in with a passkey"));
    }
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(panel.querySelector("form, input, button, [data-cp-action='retry']")).toBeNull();
    expect(noticeOf(panel)).toBeNull();
  });

  it("draws only This app needs HTTPS when a step answers auth_https_required", async () => {
    const fake = new Fake().answer("loginPassword", refuse(403, "auth_https_required"));
    const { panel } = mount(fake, { app: "Release tracker" });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(panel.querySelector("form")).toBeNull();
    expect(noticeOf(panel)).toBeNull();
  });
});

/** A state from a server with temporary passwords. */
const temporaryState = {
  ...noSSO(everyMethod),
  setup_required: false,
  password_login: true,
  passkeys: true,
  oidc_provider: "Authelia",
  totp: true,
  secure: true,
} as const;

describe("mountSignIn: a temporary password", () => {
  it("switches the field to a temporary password and back, which the browser never keeps", async () => {
    const fake = new Fake()
      .answer("state", ok(temporaryState))
      .answer(
        "loginPassword",
        ok({ pending: { ticket: "t1", next: "set_credential", methods: ["password"] } }),
      );
    const { panel } = mount(fake);
    await drawn(panel);
    const pass = input(panel, "password");
    const label = (): string | null | undefined =>
      panel.querySelector(`label[for='${pass.id}']`)?.textContent;
    const toggle = button(panel, "Use a temporary password");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(pass.hasAttribute("aria-describedby")).toBe(false);
    await userEvent.click(toggle);
    expect(label()).toBe("Temporary password");
    expect(toggle.textContent).toBe("Use your own password");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(pass.getAttribute("autocomplete")).toBe("one-time-code");
    expect(document.getElementById(pass.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "The app's owner gave it to you. You choose your own password next.",
    );
    expect(document.activeElement).toBe(pass);
    await userEvent.click(toggle);
    expect(label()).toBe("Password");
    expect(pass.getAttribute("autocomplete")).toBe("current-password");
    expect(pass.hasAttribute("aria-describedby")).toBe(false);
    await userEvent.click(toggle);
    await signIn(panel, "mika", "ABCD-2345-EFGH-6789");
    await vi.waitFor(() => {
      expect(input(panel, "new_password")).not.toBeNull();
    });
    expect(fake.named("loginPassword")[0]?.args).toEqual([
      { username: "mika", password: "ABCD-2345-EFGH-6789" }, // gitleaks:allow
    ]);
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
  });

  it("keeps the password's error in its description while the field switches to a temporary password and back", async () => {
    const fake = new Fake().answer("state", ok(temporaryState));
    const { panel } = mount(fake);
    await drawn(panel);
    const pass = input(panel, "password");
    await userEvent.type(input(panel, "username"), "mika");
    pass.form?.requestSubmit();
    const described = (): string[] =>
      (pass.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "");
    await vi.waitFor(() => {
      expect(described()).toEqual(["Enter your password."]);
    });
    const toggle = button(panel, "Use a temporary password");
    await userEvent.click(toggle);
    expect(described()).toEqual([
      "Enter your password.",
      "The app's owner gave it to you. You choose your own password next.",
    ]);
    await userEvent.click(toggle);
    expect(described()).toEqual(["Enter your password."]);
  });

  it("labels the form for a temporary password only when password sign-in is off", async () => {
    const fake = new Fake().answer(
      "state",
      ok({ ...noSSO(temporaryState), password_login: false }),
    );
    const { panel } = mount(fake);
    await drawn(panel);
    const pass = input(panel, "password");
    expect(panel.querySelector(`label[for='${pass.id}']`)?.textContent).toBe("Temporary password");
    expect(button(panel, "Use a temporary password")).toBeUndefined();
    expect(button(panel, "Sign in with a passkey")).toBeDefined();
  });

  it("is left out when the host does not mount it", async () => {
    const fake = new Fake().answer(
      "state",
      ok({ ...noSSO(temporaryState), password_login: false }),
    );
    const { panel } = mount(fake, { parts: ["password", "passkeys"] });
    await drawn(panel);
    expect(panel.querySelector("form")).toBeNull();
    const again = mount(new Fake().answer("state", ok(temporaryState)), {
      parts: ["password", "passkeys"],
    });
    await drawn(again.panel);
    expect(button(again.panel, "Use a temporary password")).toBeUndefined();
  });
});

/** Creates the first account, mika with "lantern harbour quietly", on a
 *  setup screen over `fake`, then ends that screen; `went` takes where it
 *  sends the person. */
async function firstSetup(fake: Fake, went: string[]): Promise<void> {
  const region = document.createElement("section");
  region.className = "cp-panel";
  document.body.append(region);
  const life = new AbortController();
  onTestFinished(() => {
    life.abort();
    region.remove();
  });
  mountSetup(region, {
    client: fake.client,
    app: "Release tracker",
    navigate: (url) => {
      went.push(url);
    },
    signal: life.signal,
  });
  await drawn(region);
  await userEvent.fill(input(region, "username"), "mika");
  await userEvent.fill(input(region, "password"), "lantern harbour quietly");
  await userEvent.click(button(region, "Create account"));
  await vi.waitFor(() => {
    expect(went).toEqual(["/"]);
  });
  life.abort();
  region.remove();
}

describe("mountSignIn: from first setup", () => {
  it("sets up the first account, takes a temporary password to a new one, then signs in with it", async () => {
    const fake = new Fake()
      .answer(
        "state",
        ok({
          ...noSSO(temporaryState),
          passkeys: false,
          passkey_login: false,
          setup_required: true,
        }),
      )
      .always("state", ok({ ...noSSO(temporaryState), passkeys: false, passkey_login: false }))
      .answer(
        "loginPassword",
        ok({ pending: { ticket: "t1", next: "set_credential", methods: ["password"] } }),
      );
    const went: string[] = [];
    const navigate = (url: string): void => {
      went.push(url);
    };
    await firstSetup(fake, went);
    expect(fake.named("setupPassword")[0]?.args[0]).toEqual({
      username: "mika",
      password: "lantern harbour quietly",
    });

    const first = mount(fake, { app: "Release tracker", navigate });
    await drawn(first.panel);
    await userEvent.click(button(first.panel, "Use a temporary password"));
    await signIn(first.panel, "mika", "ABCD-2345-EFGH-6789");
    await vi.waitFor(() => {
      expect(input(first.panel, "new_password")).not.toBeNull();
    });
    await userEvent.fill(input(first.panel, "new_password"), "copper lantern harbour");
    await userEvent.click(submit(first.panel));
    await vi.waitFor(() => {
      expect(noticeOf(first.panel)?.textContent).toBe("Your new password is set. Sign in with it.");
    });
    expect(input(first.panel, "username").value).toBe("mika");
    expect(went).toEqual(["/"]);
    expect(fake.named("loginSetPassword")[0]?.args).toEqual(["t1", "copper lantern harbour"]);

    await signIn(first.panel, "mika", "copper lantern harbour");
    await vi.waitFor(() => {
      expect(went).toEqual(["/", "/"]);
    });
    expect(fake.named("loginPassword").map((c) => c.args[0])).toEqual([
      { username: "mika", password: "ABCD-2345-EFGH-6789" }, // gitleaks:allow
      { username: "mika", password: "copper lantern harbour" },
    ]);
    expect(fake.named("storePasswordCredential").map((c) => c.args)).toEqual([
      ["mika", "lantern harbour quietly"],
      ["mika", "copper lantern harbour"],
      ["mika", "copper lantern harbour"],
    ]);
  });
});

describe("mountSignIn: one read of the submitted credentials", () => {
  it("sends what was checked when ending the autofill request changes the fields", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: true, conditional: true });
    fake.answer("signInWithPasskey", () => new Promise<never>(() => undefined));
    const { panel } = mount(fake);
    await drawn(panel);
    const o = fake.named("signInWithPasskey")[0]?.args[1] as { signal: AbortSignal };
    o.signal.addEventListener("abort", () => {
      input(panel, "username").value = "rin";
      input(panel, "password").value = "";
    });
    await signIn(panel, "mika", "lantern harbour");
    await vi.waitFor(() => {
      expect(fake.named("loginPassword")).toHaveLength(1);
    });
    expect(o.signal.aborted).toBe(true);
    expect(fake.named("loginPassword")[0]?.args[0]).toEqual({
      username: "mika",
      password: "lantern harbour",
    });
  });
});

describe("mountSignIn: answers at the first step", () => {
  it.each([
    [
      refuse(403, "auth_second_factor_required", "enrol_needs_known_device"),
      "Set up a second factor from a device you have signed in on before, or ask the app's owner for a temporary password.",
    ],
    [
      refuse(403, "auth_forbidden", "no_usable_method"),
      "This account cannot finish signing in to this app. Ask an admin.",
    ],
  ])("words %j", async (answer, words) => {
    const fake = new Fake().answer("loginPassword", answer);
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
  });

  it("asks for a fresh sign-in when the second-factor rule applied while the password was checked", async () => {
    const fake = new Fake().answer("loginPassword", refuse(403, "auth_second_factor_required"));
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "This app now requires a second factor. Sign in again to use or set up one.",
      );
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
    expect(input(panel, "username").value).toBe("mika");
  });

  it("points a linked account to its organisation's sign-in", async () => {
    const fake = new Fake()
      .answer(
        "state",
        ok({
          ...noSSO(everyMethod),
          setup_required: false,
          password_login: true,
          passkeys: true,
          oidc_provider: "Authelia",
          sso: "for_linked",
          secure: true,
        }),
      )
      .answer("loginPassword", refuse(403, "auth_sso_only"));
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Use your organisation's sign-in.");
    });
    expect(document.activeElement).toBe(button(panel, "Continue with Authelia"));
  });
});

describe("mountSignIn: the single sign-on mode", () => {
  const sso = (
    mode: "for_linked" | "only",
    over: Partial<StateResponse> = {},
  ): Settled<StateResponse> => ok({ ...everyMethod, sso: mode, ...over });

  it("says who signs in with the provider for linked accounts", async () => {
    const { panel } = mount(new Fake().answer("state", sso("for_linked")));
    await drawn(panel);
    const link = button(panel, "Continue with Authelia");
    expect(link.nextElementSibling?.textContent).toBe(
      "Accounts linked to Authelia sign in with it.",
    );
    expect(panel.querySelector("form")).not.toBeNull();
  });

  it("leads with the provider and keeps the owners' form behind Owner sign-in", async () => {
    const { panel, fake } = mount(new Fake().answer("state", sso("only")));
    await drawn(panel);
    const first = panel.querySelector("[data-part='notice'] + .cp-stack > *");
    expect(first?.textContent).toBe("Sign in with Authelia");
    expect((first as HTMLElement).dataset["variant"]).toBe("primary");
    const details = panel.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe("Owner sign-in");
    expect(details?.textContent).toContain("For the app's owners.");
    expect(details?.querySelector("form")).not.toBeNull();
    expect(details?.querySelector("button[type='submit']")?.hasAttribute("data-variant")).toBe(
      false,
    );
    expect(panel.querySelectorAll("[data-variant='primary']")).toHaveLength(1);
    expect(button(panel, "Continue with")).toBeUndefined();
    await userEvent.click(details?.querySelector("summary") as HTMLElement);
    await vi.waitFor(() => {
      expect(details?.open).toBe(true);
    });
    await signIn(panel);
    await vi.waitFor(() => {
      expect(fake.named("loginPassword")).toHaveLength(1);
    });
  });
});

describe("mountSignIn: recovery by single sign-on", () => {
  const ONLY: StateResponse = {
    ...noSSO(everyMethod),
    setup_required: false,
    password_login: true,
    passkeys: true,
    oidc_provider: "Authelia",
    sso: "only",
    secure: true,
  };
  const { oidc_provider: _provider, ...NO_PROVIDER } = ONLY;
  const RECOVER_URL = "https://id.example/authorize?state=recover";
  const LINE =
    "With a temporary password from the app's owner, link your Authelia sign-in to your account.";
  const only = (): Fake =>
    new Fake().always("state", ok(ONLY)).answer("oidcStartRecover", ok({ url: RECOVER_URL }));
  const foot = (panel: HTMLElement): HTMLElement | null =>
    panel.querySelector<HTMLElement>("[data-part='recover']");

  it("offers Recover in the foot under single sign-on only, and goes to the answer's address", async () => {
    const defined: string[] = [];
    const define: DefineAction = (definition) => {
      defined.push(definition.name);
      return {
        dispatch: (work) => ({
          outcome: definition.run(work).then((value) => ({ status: "success" as const, value })),
        }),
      };
    };
    const navigated: string[] = [];
    const { panel, fake } = mount(only(), {
      run: accountRunner(define),
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    const recover = foot(panel);
    expect(recover?.previousElementSibling?.getAttribute("data-part")).toBe("hint");
    expect(recover?.querySelector(".cp-help")?.textContent).toBe(LINE);
    const press = button(panel, "Recover with Authelia");
    expect(press.tagName).toBe("BUTTON");
    expect(press.hasAttribute("data-variant")).toBe(false);
    expect(recover?.contains(press)).toBe(true);
    await userEvent.click(press);
    await vi.waitFor(() => {
      expect(navigated).toEqual([RECOVER_URL]);
    });
    expect(fake.named("oidcStartRecover").map((c) => c.args)).toEqual([[]]);
    expect(defined).toEqual(["auth.oidc_recover"]);
    expect(fake.named("oidcStartSignIn")).toEqual([]);
  });

  it("offers Recover again on the page Back brings back from the provider", async () => {
    const navigated: string[] = [];
    const { panel } = mount(only(), {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Recover with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([RECOVER_URL]);
    });
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(button(panel, "Recover with Authelia")).toBeDefined();
      expect(panel.getAttribute("aria-busy")).toBeNull();
    });
    await userEvent.click(button(panel, "Recover with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toEqual([RECOVER_URL, RECOVER_URL]);
    });
  });

  it.each([
    ["alongside", (f: Fake) => f.always("state", ok({ ...ONLY, sso: "alongside" })), {}],
    ["for linked accounts", (f: Fake) => f.always("state", ok({ ...ONLY, sso: "for_linked" })), {}],
    ["no provider", (f: Fake) => f.always("state", ok(NO_PROVIDER)), {}],
    [
      "no pending-link part",
      (f: Fake) => f,
      { parts: ["password", "passkeys", "single-sign-on"] as const },
    ],
    ["no single-sign-on part", (f: Fake) => f, { parts: ["password", "pending-link"] as const }],
  ] as const)("offers no recovery with %s", async (_what, setUp, options) => {
    const { panel } = mount(setUp(only()), options);
    await drawn(panel);
    expect(foot(panel)).toBeNull();
    expect(button(panel, "Recover with")).toBeUndefined();
  });

  it.each([
    [
      refuse(400, "auth_oidc_unavailable", "oidc_multi_factor_unset"),
      "danger",
      "Single sign-on is off: this app requires a second factor, and its admin has not set how the identity provider reports one. Sign in another way.",
    ],
    [
      refuse(503, "auth_oidc_unavailable"),
      "danger",
      "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
    ],
    [
      refuse(503, "accounts_unavailable"),
      "danger",
      "Sign-in is unavailable right now. Try again in a few seconds.",
    ],
  ] as const)("says why the start was refused: %o", async (refusal, tone, words) => {
    const navigated: string[] = [];
    const fake = new Fake().always("state", ok(ONLY)).answer("oidcStartRecover", refusal);
    const { panel } = mount(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Recover with Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe(tone);
    expect(navigated).toEqual([]);
  });

  it("holds Recover with the other buttons through a rate limit", async () => {
    const fake = new Fake()
      .always("state", ok(ONLY))
      .answer("oidcStartRecover", refuse(429, "rate_limited", undefined, { "Retry-After": "62" }));
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Recover with Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Too many attempts. Try again in 1:02.");
    });
    const press = button(panel, "Recover with Authelia");
    expect(press.getAttribute("aria-disabled")).toBe("true");
    expect(submit(panel).getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(press, { force: true });
    expect(fake.named("oidcStartRecover")).toHaveLength(1);
  });

  it("draws only This app needs HTTPS when the start answers auth_https_required", async () => {
    const fake = new Fake()
      .always("state", ok(ONLY))
      .answer("oidcStartRecover", refuse(403, "auth_https_required"));
    const { panel } = mount(fake, { app: "Release tracker" });
    await drawn(panel);
    await userEvent.click(button(panel, "Recover with Authelia"));
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(panel.querySelector("form")).toBeNull();
  });

  it("goes nowhere once another way signed the person in first", async () => {
    const started = Promise.withResolvers<ReturnType<typeof ok>>();
    const navigated: string[] = [];
    const went: string[] = [];
    const fake = new Fake()
      .always("state", ok(ONLY))
      .answer("oidcStartRecover", () => started.promise);
    const { panel } = mount(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Recover with Authelia"));
    await userEvent.click(panel.querySelector("summary") as HTMLElement);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    started.resolve(ok({ url: RECOVER_URL }));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(navigated).toEqual([]);
    expect(noticeOf(panel)).toBeNull();
  });

  it("draws the owner's link at once on the recovery's return, with no confirm and no new account", async () => {
    const { panel, fake } = mount(
      only().answer(
        "oidcPending",
        ok({
          attempt: "attempt-r",
          issuer: "https://id.example",
          username_hint: "mika@example.com",
          can_create: false,
          fresh: true,
        }),
      ),
      { search: "?oidc=not_linked", linkReturn: "/security" },
    );
    await drawn(panel);
    expect(panel.querySelector("h1")?.textContent).toBe("Link this identity");
    expect(input(panel, "temporary_password")).not.toBeNull();
    expect(button(panel, "Confirm with Authelia")).toBeUndefined();
    expect(button(panel, "Create account")).toBeUndefined();
    expect(foot(panel)).toBeNull();
    await userEvent.fill(input(panel, "username"), "mika");
    await userEvent.fill(input(panel, "temporary_password"), "ABCD-2345-EFGH-6789"); // gitleaks:allow
    await userEvent.click(button(panel, "Link account"));
    await vi.waitFor(() => {
      expect(fake.named("oidcLinkByAdmin")[0]?.args).toEqual([
        { attempt: "attempt-r", username: "mika", temporary_password: "ABCD-2345-EFGH-6789" }, // gitleaks:allow
      ]);
    });
    expect(fake.named("oidcStartConfirm")).toHaveLength(0);
  });
});

describe("mountSignIn: a re-read refused once the form is drawn", () => {
  it("keeps the form and its values under the notice, and Retry draws it again with why it read", async () => {
    const every = {
      ...noSSO(everyMethod),
      setup_required: false,
      password_login: true,
      passkeys: true,
      secure: true,
    };
    const fake = new Fake()
      .answer("state", ok(every), refuse(503, "accounts_unavailable"), ok(every))
      .answer("loginPassword", refuse(403, "auth_password_login_disabled"));
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.querySelector("[data-cp-action='retry']")).not.toBeNull();
    });
    expect(panel.querySelector("form")).not.toBeNull();
    expect(input(panel, "username").value).toBe("mika");
    expect(noticeOf(panel)?.querySelector("[data-part='body']")?.textContent).toBe(
      "Password sign-in is turned off. Sign in another way. Sign-in is unavailable right now. Try again in a few seconds.",
    );
    await userEvent.click(noticeOf(panel)!.querySelector<HTMLElement>("[data-cp-action='retry']")!);
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(3);
      expect(noticeOf(panel)?.textContent).toBe(
        "Password sign-in is turned off. Sign in another way.",
      );
    });
    expect(panel.querySelector("form")).not.toBeNull();
  });
});

describe("mountSignIn: once the autofill's pick signed in", () => {
  const CODE_STEP = ok({
    pending: { ticket: "t1", next: "second_factor", methods: ["totp"] },
  } as const);
  const WAIT = refuse(429, "rate_limited", undefined, { "Retry-After": "30" });
  const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 600));

  /** The screen with the autofill's request held, and what it handed on. */
  function picking(fake: Fake): {
    panel: HTMLElement;
    went: string[];
    pick: () => Promise<void>;
  } {
    const late = Promise.withResolvers<unknown>();
    fake
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", () => late.promise);
    const went: string[] = [];
    const { panel } = mount(fake, {
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    const pick = async (): Promise<void> => {
      late.resolve({ kind: "signed-in", result: signedIn });
      await vi.waitFor(() => {
        expect(went).toEqual(["/"]);
      });
    };
    return { panel, went, pick };
  }

  it("sends nothing from the password form", async () => {
    const fake = new Fake();
    const { panel, went, pick } = picking(fake);
    await drawn(panel);
    await pick();
    await signIn(panel);
    await later();
    expect(fake.named("loginPassword")).toHaveLength(0);
    expect(went).toEqual(["/"]);
  });

  it("draws no refusal of a code that was out", async () => {
    const code = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("loginPassword", CODE_STEP)
      .answer("loginCode", () => code.promise);
    const { panel, pick } = picking(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code"), "123456");
    await userEvent.click(submit(panel));
    await pick();
    code.resolve(refuse(401, "auth_code_invalid", "code_invalid"));
    await later();
    expect(noticeOf(panel)).toBeNull();
    expect(input(panel, "code").hasAttribute("aria-invalid")).toBe(false);
  });

  it("ends the password's rate-limit wait without saying sign-in is open again", async () => {
    const fake = new Fake().answer("loginPassword", WAIT);
    const { panel, pick } = picking(fake);
    await drawn(panel);
    const first = firstNotice(panel);
    await signIn(panel);
    expect(await first).toBe("Too many attempts. Try again in 0:30.");
    await pick();
    expect(noticeOf(panel)).toBeNull();
    expect(submit(panel).hasAttribute("aria-disabled")).toBe(false);
    await later();
    expect(said("polite")).not.toBe("You can sign in again.");
  });

  it("ends the code step's rate-limit wait", async () => {
    const fake = new Fake().answer("loginPassword", CODE_STEP).answer("loginCode", WAIT);
    const { panel, pick } = picking(fake);
    await drawn(panel);
    const first = firstNotice(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code"), "123456");
    await userEvent.click(submit(panel));
    expect(await first).toBe("Too many attempts. Try again in 0:30.");
    await pick();
    expect(noticeOf(panel)).toBeNull();
  });

  it("leaves the code step on Start again, reading nothing", async () => {
    const fake = new Fake().answer("loginPassword", CODE_STEP);
    const { panel, pick } = picking(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await pick();
    await userEvent.click(button(panel, "Start again"));
    await later();
    expect(input(panel, "code")).not.toBeNull();
    expect(input(panel, "password")).toBeNull();
    expect(fake.named("state")).toHaveLength(1);
  });

  /** A fake whose first password answer is busy, and the moment it was
   *  answered. The retry waits a second after it, and a press's round trip
   *  can outlast that on a loaded host, so a test acts from this moment,
   *  not from the press's return. */
  const busyOnce = (): { fake: Fake; answered: Promise<void> } => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const fake = new Fake().answer(
      "loginPassword",
      () => {
        resolve(undefined);
        return refuse(503, "auth_busy");
      },
      ok({ signed_in: signedIn }),
    );
    return { fake, answered: promise.then(nextTask) };
  };

  it("does not send the password again after a busy answer", async () => {
    const { fake, answered } = busyOnce();
    const { panel, pick } = picking(fake);
    await drawn(panel);
    const picked = answered.then(pick);
    await signIn(panel);
    await picked;
    await nextTask();
    expect(fake.named("loginPassword")).toHaveLength(1);
    expect(noticeOf(panel)).toBeNull();
  });

  it("does not send the password again after a busy answer once the screen ended", async () => {
    const { fake, answered } = busyOnce();
    const screen = new AbortController();
    const { panel } = mount(fake, { signal: screen.signal });
    await drawn(panel);
    const ended = answered.then(() => {
      screen.abort();
    });
    await signIn(panel);
    await ended;
    await nextTask();
    expect(fake.named("loginPassword")).toHaveLength(1);
  });

  it("sends no passkey while the browser keeps the password that signed in", async () => {
    const fake = new Fake();
    const releaseStore = fake.hold("storePasswordCredential");
    const went: string[] = [];
    const { panel } = mount(fake, {
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(fake.named("storePasswordCredential")).toHaveLength(1);
    });
    button(panel, "Sign in with a passkey").click();
    await later();
    expect(fake.named("signInWithPasskey")).toHaveLength(0);
    releaseStore();
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });

  it("sends no password while the signed-in passkey's busy state holds", async () => {
    const fake = new Fake();
    const release = fake.hold("signInWithPasskey");
    const went: string[] = [];
    const { panel } = mount(fake, {
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    const passkey = button(panel, "Sign in with a passkey");
    const during = whileBusy(
      passkey,
      release,
      () => [...went],
      () => {
        input(panel, "username").value = "mika";
        input(panel, "password").value = "lantern harbour";
        input(panel, "password").form?.requestSubmit();
      },
    );
    await userEvent.click(passkey);
    expect(await during).toEqual({ state: "busy", seen: [] });
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("loginPassword")).toHaveLength(0);
  });

  it("ends the autofill's request once the password signed in", async () => {
    const asks: PromiseWithResolvers<unknown>[] = [];
    const password = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", () => {
        const ask = Promise.withResolvers<unknown>();
        asks.push(ask);
        return ask.promise;
      })
      .answer("loginPassword", () => password.promise);
    const releaseStore = fake.hold("storePasswordCredential");
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    input(panel, "username").value = "mika";
    input(panel, "password").value = "lantern harbour";
    input(panel, "password").form?.requestSubmit();
    asks[1]?.resolve({ kind: "verification-failed" });
    await vi.waitFor(() => {
      expect(asks).toHaveLength(3);
    });
    const restarted = fake.named("signInWithPasskey")[2]?.args[1] as { signal?: AbortSignal };
    password.resolve(ok({ signed_in: signedIn }));
    await vi.waitFor(() => {
      expect(fake.named("storePasswordCredential")).toHaveLength(1);
    });
    expect(restarted.signal?.aborted).toBe(true);
    asks[2]?.resolve({ kind: "verification-failed" });
    await later();
    expect(fake.named("signInWithPasskey")).toHaveLength(3);
    releaseStore();
  });

  it("reads nothing and asks no autofill from a refused read's Retry", async () => {
    let reads = 0;
    const fake = new Fake()
      .always("state", () =>
        (reads += 1) === 1
          ? ok({
              ...noSSO(everyMethod),
              setup_required: false,
              password_login: true,
              passkeys: true,
              secure: true,
            })
          : refuse(503, "accounts_unavailable"),
      )
      .answer("loginPassword", refuse(403, "auth_password_login_disabled"));
    const { panel, pick } = picking(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.querySelector("[data-cp-action='retry']")).not.toBeNull();
    });
    const asked = fake.named("signInWithPasskey").length;
    await pick();
    noticeOf(panel)?.querySelector<HTMLElement>("[data-cp-action='retry']")?.click();
    await later();
    expect(fake.named("state")).toHaveLength(2);
    expect(fake.named("signInWithPasskey")).toHaveLength(asked);
  });
});

describe("mountSignIn: a page that cannot run a passkey", () => {
  it("drops the passkey for the page's life once the browser refuses it for the page, saying why once", async () => {
    const fake = new Fake().answer("signInWithPasskey", { kind: "failed", error: "SecurityError" });
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(REFUSED);
    });
    expect(button(panel, "passkey")).toBeUndefined();
    expect(input(panel, "password")).not.toBeNull();
    endScreen();
    panel.remove();
    const again = mount();
    await drawn(again.panel);
    expect(button(again.panel, "passkey")).toBeUndefined();
    expect(noticeOf(again.panel)).toBeNull();
  });

  const passkeyOnlyState = {
    ...noSSO(everyMethod),
    setup_required: false,
    password_login: false,
    passkeys: true,
    secure: true,
    https_required: [],
  };
  const passkeyOnly = ok(passkeyOnlyState);

  it("keeps saying why a passkey-only sign-in offers nothing once the browser refuses it", async () => {
    const fake = new Fake()
      .always("state", passkeyOnly)
      .answer("signInWithPasskey", { kind: "failed", error: "SecurityError" });
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(REFUSED);
    });
    expect(button(panel, "passkey")).toBeUndefined();
    expect(panel.textContent).toContain(REFUSED);
  });

  it("says why a passkey-only sign-in offers nothing on a page refused before", async () => {
    noteRefusal({ kind: "failed", error: "SecurityError" });
    const { panel } = mount(new Fake().always("state", passkeyOnly));
    await drawn(panel);
    expect(button(panel, "passkey")).toBeUndefined();
    expect(panel.textContent).toContain(REFUSED);
  });

  it("says sign-in is off for a passkey-only sign-in in a browser with no passkeys", async () => {
    const fake = new Fake()
      .always("state", passkeyOnly)
      .answer("passkeySupport", { webauthn: false, conditional: false });
    const { panel } = mount(fake);
    await drawn(panel);
    expect(noticeOf(panel)?.textContent).toBe("Sign-in is turned off. Ask the app's admin.");
  });

  it("keeps the passkey on a page that can run one", async () => {
    const { panel } = mount();
    await drawn(panel);
    expect(button(panel, "Sign in with a passkey")).toBeDefined();
  });

  it("records a refusal that answers after the screen ended, for the next screen", async () => {
    const fake = new Fake().answer("signInWithPasskey", { kind: "failed", error: "SecurityError" });
    const release = fake.hold("signInWithPasskey");
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    endScreen();
    panel.remove();
    release();
    await vi.waitFor(() => {
      expect(fake.named("signInWithPasskey")).toHaveLength(1);
    });
    await nextTask();
    const again = mount();
    await drawn(again.panel);
    expect(button(again.panel, "passkey")).toBeUndefined();
  });

  it("drops the refused passkey even when the state cannot be read again", async () => {
    const fake = new Fake()
      .answer("state", ok({ ...passkeyOnlyState, password_login: true }), noAnswer)
      .answer("signInWithPasskey", { kind: "failed", error: "SecurityError" });
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(REFUSED);
    });
    expect(button(panel, "passkey")).toBeUndefined();
    expect(input(panel, "password")).not.toBeNull();
  });

  it("spends no temporary password whose only replacement is a passkey this page cannot run", async () => {
    noteRefusal({ kind: "failed", error: "SecurityError" });
    const fake = new Fake().always("state", ok({ ...passkeyOnlyState, totp: false }));
    const { panel } = mount(fake);
    await drawn(panel);
    expect(input(panel, "password")).toBeNull();
    expect(panel.textContent).toContain(REFUSED);
    expect(fake.named("loginPassword")).toHaveLength(0);
  });

  it("keeps an arrival notice and says why a passkey-only page offers nothing", async () => {
    noteRefusal({ kind: "failed", error: "SecurityError" });
    const { panel } = mount(new Fake().always("state", passkeyOnly), { arrived: "signed-out" });
    await drawn(panel);
    expect(noticeOf(panel)?.textContent).toBe("You signed out.");
    expect(panel.textContent).toContain(REFUSED);
  });
});

describe("mountSignIn: single sign-on", () => {
  const SIGN_IN_URL = "https://id.example/authorize?state=post";

  it("starts with a POST to the sign-in start and goes to the answered address", async () => {
    const sent: { readonly method: string; readonly path: string; readonly body: unknown }[] = [];
    const real = createAuthClient({
      fetch: {
        requestRaw: (method: string, path: string, o: { readonly body?: unknown }) => {
          sent.push({ method, path, body: o.body });
          return Promise.resolve({ ok: true, status: 200, data: { url: SIGN_IN_URL } });
        },
      } as unknown as Parameters<typeof createAuthClient>[0]["fetch"],
      prefix: "/api/auth",
      oidcPrefix: "/api/auth/oidc",
    });
    const fake = new Fake();
    const navigated: string[] = [];
    fake.answer("oidcStartSignIn", (r) => real.oidcStartSignIn(r));
    const { panel } = mount(fake, {
      search: "?next=/feed",
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    const press = button(panel, "Continue with Authelia");
    expect(press.tagName).toBe("BUTTON");
    expect(press.getAttribute("href")).toBeNull();
    await userEvent.click(press);
    await vi.waitFor(() => {
      expect(navigated).toEqual([SIGN_IN_URL]);
    });
    expect(sent).toEqual([
      {
        method: "POST",
        path: `${location.origin}/api/auth/oidc/start/signin`,
        body: { redirect: "/feed" },
      },
    ]);
  });

  it("takes the start again on the page Back brings back, and leaves a page shown for the first time alone", async () => {
    const navigated: string[] = [];
    const { panel, fake } = mount(new Fake(), {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=signin"]);
    });
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.named("state")).toHaveLength(1);
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(2);
      expect(panel.getAttribute("aria-busy")).toBeNull();
    });
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toHaveLength(2);
    });
  });

  it("runs the start as auth.sign_in_oidc", async () => {
    const defined: string[] = [];
    const define: DefineAction = (definition) => {
      defined.push(definition.name);
      return {
        dispatch: (work) => ({
          outcome: definition.run(work).then((value) => ({ status: "success" as const, value })),
        }),
      };
    };
    const { panel, fake } = mount(new Fake(), { run: accountRunner(define) });
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(fake.named("oidcStartSignIn")).toHaveLength(1);
    });
    expect(defined).toEqual(["auth.sign_in_oidc"]);
  });

  it("leaves the return page's fragment out of the single sign-on start", async () => {
    const { panel, fake } = mount(new Fake(), {
      search: "?next=/invite%3Fstep%3D2%23token%3Dinv-1",
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(fake.named("oidcStartSignIn").map((c) => c.args)).toEqual([
        [{ redirect: "/invite?step=2" }],
      ]);
    });
  });

  it("starts one flow for a double click, holding the button while the start runs", async () => {
    const fake = new Fake();
    const release = fake.hold("oidcStartSignIn");
    const navigated: string[] = [];
    const { panel } = mount(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    const press = button(panel, "Continue with Authelia");
    await userEvent.dblClick(press);
    // vitest's userEvent finds an element again by role and name in the
    // driver, and the busy words rename the button, so the press waits for them
    // (https://github.com/vitest-dev/vitest/blob/v5.1.2/packages/browser-playwright/src/locators.ts).
    await inState(press, "busy");
    await userEvent.click(press);
    expect(press.getAttribute("data-async-status")).toBe("busy");
    expect(fake.named("oidcStartSignIn")).toHaveLength(1);
    release();
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=signin"]);
    });
    expect(fake.named("oidcStartSignIn")).toHaveLength(1);
  });

  it.each([
    [
      refuse(400, "auth_oidc_unavailable", "oidc_multi_factor_unset"),
      "danger",
      "Single sign-on is off: this app requires a second factor, and its admin has not set how the identity provider reports one. Sign in another way.",
    ],
    [
      refuse(503, "auth_oidc_unavailable"),
      "danger",
      "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
    ],
    [refuse(429, "rate_limited"), "warning", "Too many attempts. Try again in a moment."],
    [
      refuse(400, "invalid_body", "redirect_too_long"),
      "danger",
      "This page's address is too long for single sign-on to return to. Open the app's home page and sign in from there.",
    ],
  ] as const)("says why the start was refused: %o", async (refusal, tone, words) => {
    const navigated: string[] = [];
    const fake = new Fake().answer("oidcStartSignIn", refusal);
    const { panel } = mount(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(words);
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe(tone);
    expect(navigated).toEqual([]);
  });

  it("holds the start with the other buttons through a rate limit", async () => {
    const fake = new Fake().answer(
      "oidcStartSignIn",
      refuse(429, "rate_limited", undefined, { "Retry-After": "62" }),
    );
    const { panel } = mount(fake);
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Too many attempts. Try again in 1:02.");
    });
    const press = button(panel, "Continue with Authelia");
    expect(press.getAttribute("aria-disabled")).toBe("true");
    expect(submit(panel).getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(press, { force: true });
    expect(fake.named("oidcStartSignIn")).toHaveLength(1);
  });

  it("draws only This app needs HTTPS when the start answers auth_https_required", async () => {
    const fake = new Fake().answer("oidcStartSignIn", refuse(403, "auth_https_required"));
    const { panel } = mount(fake, { app: "Release tracker" });
    await drawn(panel);
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(panel.querySelector("form")).toBeNull();
  });

  it("hands on nothing more when the autofill's passkey signs in after the start went to the provider", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: true, conditional: true });
    const release = fake.hold("signInWithPasskey");
    const navigated: string[] = [];
    const went: string[] = [];
    const { panel } = mount(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    await vi.waitFor(() => {
      expect(fake.named("signInWithPasskey")).toHaveLength(1);
    });
    await userEvent.click(button(panel, "Continue with Authelia"));
    await vi.waitFor(() => {
      expect(navigated).toEqual(["https://id.example/authorize?state=signin"]);
    });
    release();
    await nextTask();
    expect(went).toEqual([]);
    expect(navigated).toHaveLength(1);
  });

  it("goes nowhere once another way signed the person in first", async () => {
    const started = Promise.withResolvers<ReturnType<typeof ok>>();
    const navigated: string[] = [];
    const went: string[] = [];
    const fake = new Fake().answer("oidcStartSignIn", () => started.promise);
    const { panel } = mount(fake, {
      navigate: (url) => {
        navigated.push(url);
      },
      onSignedIn: ({ next }) => {
        went.push(next);
      },
    });
    await drawn(panel);
    const press = button(panel, "Continue with Authelia");
    await userEvent.click(press);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(press.hasAttribute("data-async-status")).toBe(true);
    started.resolve(ok({ url: SIGN_IN_URL }));
    await vi.waitFor(() => {
      expect(press.hasAttribute("data-async-status")).toBe(false);
    });
    await nextTask();
    expect(navigated).toEqual([]);
    expect(noticeOf(panel)).toBeNull();
  });
});

describe("mountSignIn: opened by an IP address", () => {
  const BY_ADDRESS = "Passkeys work only when you open the app by its name, not by an IP address.";
  /** What the server answers at an address its passkeys do not belong to. */
  const noPasskeys: StateResponse = { ...everyMethod, passkeys: false, passkey_login: false };
  const passkeyOnly: StateResponse = { ...noSSO(noPasskeys), password_login: false };

  it.each(["192.168.1.20", "[fd00::20]"])(
    "says before the hint why it offers no passkey at %s",
    async (hostname) => {
      newPage(hostname);
      const { panel } = mount(new Fake(), { state: noPasskeys });
      await drawn(panel);
      const why = panel.querySelector("p.cp-meta[data-part='passkeys']");
      expect(why?.textContent).toBe(BY_ADDRESS);
      expect(why?.nextElementSibling?.getAttribute("data-part")).toBe("hint");
      expect(button(panel, "passkey")).toBeUndefined();
      expect(noticeOf(panel)).toBeNull();
    },
  );

  it("says it in place of Sign-in is turned off when no other way in is left", async () => {
    newPage("192.168.1.20");
    const { panel } = mount(new Fake(), { state: passkeyOnly });
    await drawn(panel);
    expect(noticeOf(panel)?.textContent).toBe(BY_ADDRESS);
    expect(panel.textContent).not.toContain("turned off");
    expect(panel.querySelector("form, button")).toBeNull();
  });

  it.each(["localhost", "1password.example.com", "tracker.example.com"])(
    "says nothing of passkeys at %s in an app with passkeys off",
    async (hostname) => {
      newPage(hostname);
      const { panel } = mount(new Fake(), { state: noPasskeys });
      await drawn(panel);
      expect(panel.textContent).not.toMatch(/passkey/iu);
      const only = mount(new Fake(), { state: passkeyOnly });
      await drawn(only.panel);
      expect(noticeOf(only.panel)?.textContent).toBe("Sign-in is turned off. Ask the app's admin.");
    },
  );

  it("says nothing of passkeys in an app that does not mount them", async () => {
    newPage("192.168.1.20");
    const { panel } = mount(new Fake(), {
      state: noPasskeys,
      parts: ["password", "single-sign-on"],
    });
    await drawn(panel);
    expect(panel.textContent).not.toMatch(/passkey/iu);
  });

  it("says nothing of passkeys in a browser that runs none", async () => {
    newPage("192.168.1.20");
    const fake = new Fake().answer("passkeySupport", { webauthn: false, conditional: false });
    const { panel } = mount(fake, { state: noPasskeys });
    await drawn(panel);
    expect(panel.textContent).not.toMatch(/passkey/iu);
  });
});
