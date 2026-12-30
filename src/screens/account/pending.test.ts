import type { Pending, Settled, SignInOutcome } from "@cplieger/access";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { noteRefusal } from "./passkey-page.js";
import type { AccountAction } from "./run.js";
import { whileBusy } from "./test-helpers/busy.js";
import { leaveAndReturn } from "./test-helpers/cached.js";
import { keepCode } from "./test-helpers/code.js";
import {
  everyMethod,
  Fake,
  noAnswer,
  ok,
  plainPage,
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
  settled,
  signIn,
  submit,
  useSignIn,
  type Options,
} from "./test-helpers/sign-in.js";

useSignIn();

const pending = (p: Partial<Pending> = {}): Settled<{ readonly pending: Pending }> =>
  ok({
    pending: {
      ticket: "t1",
      next: "second_factor",
      methods: ["totp", "passkey", "recovery_code"],
      ...p,
    },
  });

/** Signs in with a password the server answers with `first`, and waits for
 *  the step it draws. */
async function stepped(
  fake: Fake,
  first: Settled<SignInOutcome> = pending(),
  options: Options = {},
  wait = true,
): Promise<{ panel: HTMLElement; ran: AccountAction[]; went: string[] }> {
  fake.answer("loginPassword", first);
  const ran: AccountAction[] = [];
  const went: string[] = [];
  const { panel } = mount(fake, {
    run: (name, work) => {
      ran.push(name);
      return work();
    },
    navigate: (url) => {
      went.push(url);
    },
    next: "/feed",
    ...options,
  });
  await drawn(panel);
  await signIn(panel);
  if (wait) {
    await vi.waitFor(() => {
      expect(input(panel, "username")).toBeNull();
    });
  }
  return { panel, ran, went };
}

/** A sign-in at the setup of an authenticator app, whose finish signs in and
 *  answers a recovery code. */
async function enrolling(): Promise<Awaited<ReturnType<typeof stepped>> & { fake: Fake }> {
  const fake = new Fake().answer(
    "pendingTOTPFinish",
    ok({ signed_in: { ...signedIn, recovery_code: "WXYZ2345EFGH6789" } }),
  );
  const at = await stepped(fake, pending({ next: "enrol", methods: ["totp", "passkey"] }));
  await vi.waitFor(() => {
    expect(input(at.panel, "code")).not.toBeNull();
  });
  return { ...at, fake };
}

const errorOf = (field: HTMLInputElement): string | undefined =>
  document.getElementById(`${field.id}-error`)?.textContent;

const dialogOf = (title: string): Promise<HTMLDialogElement> =>
  vi.waitFor(() => {
    const d = [...document.querySelectorAll("dialog")].find(
      (x) => x.open && x.querySelector("h2")?.textContent === title,
    );
    expect(d).toBeDefined();
    return d as HTMLDialogElement;
  });

describe("mountSignIn: the second factor", () => {
  it("never submits a form natively once its signal aborts", async () => {
    const { panel } = await stepped(new Fake());
    endScreen();
    for (const form of formsOf(panel)) {
      expect(await submitsNatively(form)).toBe(false);
    }
  });

  it("asks for the code in place of the form, keeping the heading, and signs in with it", async () => {
    const fake = new Fake();
    const { panel, ran, went } = await stepped(fake);
    expect(panel.querySelector("h1")?.textContent).toBe("Sign in");
    const code = input(panel, "code");
    expect(document.activeElement).toBe(code);
    expect(code.inputMode).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    expect(code.enterKeyHint).toBe("done");
    expect(button(panel, "Use a passkey")).toBeDefined();
    expect(button(panel, "Use your recovery code")).toBeDefined();
    expect(button(panel, "Start again")).toBeDefined();
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
    expect(panel.querySelectorAll("[style]")).toHaveLength(0);
    await userEvent.fill(code, "123 456");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("loginCode")[0]?.args).toEqual(["t1", "123456"]);
    expect(ran).toEqual(["auth.sign_in", "auth.sign_in_code"]);
  });

  it("refuses a code that is not six digits on the field and sends nothing", async () => {
    const fake = new Fake();
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "12345");
    await userEvent.click(submit(panel));
    expect(errorOf(input(panel, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    expect(fake.named("loginCode")).toHaveLength(0);
  });

  it("marks a wrong and a reused code on the field, keeping the ticket", async () => {
    const fake = new Fake().answer(
      "loginCode",
      refuse(401, "auth_code_invalid", "code_invalid"),
      refuse(401, "auth_code_invalid", "code_reused"),
    );
    const { panel } = await stepped(fake);
    const code = input(panel, "code");
    await userEvent.fill(code, "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(errorOf(code)).toBe("That code is not right.");
    });
    await userEvent.fill(code, "222222");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(errorOf(code)).toBe(
        "That code was already used. Wait for the next one. If you did not just sign in elsewhere, someone else may have, and you should change your password.",
      );
    });
    expect(fake.named("loginCode").map((c) => c.args[0])).toEqual(["t1", "t1"]);
  });

  it("says the format on the field when the server could not read the code", async () => {
    const fake = new Fake().answer("loginCode", refuse(400, "invalid_body"));
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(errorOf(input(panel, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    });
  });

  it("drops the passkey once the app turned passkeys off, keeping the code", async () => {
    const fake = new Fake().answer("loginSecondPasskey", {
      kind: "failed",
      error: refuse(503, "auth_passkeys_unavailable"),
    });
    const { panel } = await stepped(fake);
    await userEvent.click(button(panel, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "Passkeys are turned off in this app. Use another way.",
      );
    });
    expect(button(panel, "Use a passkey")).toBeUndefined();
    expect(input(panel, "code")).not.toBeNull();
  });

  it("goes back to the form when the account has no second factor this app takes", async () => {
    const fake = new Fake().answer("loginCode", refuse(403, "auth_forbidden", "no_usable_method"));
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "This account cannot finish signing in to this app. Ask an admin.",
      );
    });
    expect(input(panel, "code")).toBeNull();
    expect(input(panel, "username").value).toBe("mika");
  });

  it("continues with the newest ticket each answer carries", async () => {
    const fake = new Fake().answer(
      "loginCode",
      pending({ ticket: "t2", methods: ["totp"] }),
      ok({ signed_in: signedIn }),
    );
    const { panel, went } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(button(panel, "Use a passkey")).toBeUndefined();
    });
    await userEvent.fill(input(panel, "code"), "222222");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("loginCode").map((c) => c.args[0])).toEqual(["t1", "t2"]);
  });

  it("drops a locked authenticator app for the passkey, saying so", async () => {
    const fake = new Fake().answer("loginCode", refuse(401, "auth_code_invalid", "method_locked"));
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "code")).toBeNull();
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe("danger");
    expect(noticeOf(panel)?.textContent).toBe(
      "Too many wrong codes. Sign in with a passkey, or ask the app's owner to reset your authenticator app.",
    );
    expect(document.activeElement).toBe(button(panel, "Use a passkey"));
    expect(button(panel, "Use a passkey").dataset["variant"]).toBe("primary");
  });

  it("goes back to the form, the username kept, when the locked app was the only way", async () => {
    const fake = new Fake().answer("loginCode", refuse(401, "auth_code_invalid", "method_locked"));
    const { panel } = await stepped(fake, pending({ methods: ["totp"] }));
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "username").value).toBe("mika");
    });
    expect(noticeOf(panel)?.textContent).toBe(
      "Too many wrong codes. Ask the app's owner to reset your authenticator app.",
    );
  });

  it("starts again on a ticket that timed out, with the username kept", async () => {
    const fake = new Fake().answer("loginCode", refuse(401, "auth_token_invalid"));
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "username").value).toBe("mika");
    });
    expect(noticeOf(panel)?.dataset["tone"]).toBe("warning");
    expect(noticeOf(panel)?.textContent).toBe("This sign-in timed out. Start again.");
    expect(input(panel, "password").value).toBe("");
  });

  it("leaves no step behind when the read after a timed-out ticket is refused, and Retry says why", async () => {
    const fake = new Fake().answer("loginCode", refuse(401, "auth_token_invalid"));
    const { panel } = await stepped(fake);
    fake.answer("state", refuse(503, "accounts_unavailable"));
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(button(panel, "Retry")).toBeDefined();
    });
    expect(input(panel, "code")).toBeNull();
    expect(button(panel, "Start again")).toBeUndefined();
    expect(button(panel, "Use a passkey")).toBeUndefined();
    expect(noticeOf(panel)?.querySelector("[data-part='body']")?.textContent).toBe(
      "This sign-in timed out. Start again. Sign-in is unavailable right now. Try again in a few seconds.",
    );
    await userEvent.click(button(panel, "Retry"));
    await vi.waitFor(() => {
      expect(input(panel, "password")).not.toBeNull();
    });
    expect(noticeOf(panel)?.textContent).toBe("This sign-in timed out. Start again.");
  });

  it("holds Continue through a rate limit's wait", async () => {
    const fake = new Fake().answer(
      "loginCode",
      refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
    );
    const { panel } = await stepped(fake);
    const first = firstNotice(panel);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(submit(panel).getAttribute("aria-disabled")).toBe("true");
    });
    expect(await first).toBe("Too many attempts. Try again in 0:30.");
    submit(panel).click();
    expect(fake.named("loginCode")).toHaveLength(1);
  });

  it("hides the code field once authenticator apps were turned off, and keeps the other ways", async () => {
    const fake = new Fake().answer("loginCode", refuse(403, "auth_totp_disabled"));
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "code")).toBeNull();
    });
    expect(noticeOf(panel)?.textContent).toBe(
      "Authenticator apps were just turned off in this app.",
    );
    expect(button(panel, "Use your recovery code")).toBeDefined();
  });

  it("keeps the field when codes cannot be checked right now", async () => {
    const fake = new Fake().answer("loginCode", refuse(503, "auth_second_factor_unavailable"));
    const { panel } = await stepped(fake);
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "Sign-in with an authenticator app is unavailable right now. Try again later, or use a passkey or your recovery code.",
      );
    });
    expect(input(panel, "code")).not.toBeNull();
  });

  it("confirms with a passkey first when no authenticator app is listed", async () => {
    const fake = new Fake().answer("loginSecondPasskey", { kind: "timeout" });
    const { panel, ran, went } = await stepped(
      fake,
      pending({ methods: ["passkey", "recovery_code"] }),
    );
    expect(input(panel, "code")).toBeNull();
    expect(panel.textContent).toContain("Confirm with one of your passkeys to finish signing in.");
    const use = button(panel, "Use a passkey");
    expect(use.dataset["variant"]).toBe("primary");
    expect(document.activeElement).toBe(use);
    await userEvent.click(use);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("The passkey request ran out of time. Try again.");
    });
    await userEvent.click(use);
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("loginSecondPasskey")[1]?.args[1]).toBe("t1");
    expect(ran.slice(1)).toEqual(["auth.sign_in_second_passkey", "auth.sign_in_second_passkey"]);
  });

  it("says the page's origin was refused when the second step's passkey answers so", async () => {
    const fake = new Fake().answer("loginSecondPasskey", {
      kind: "failed",
      error: refuse(403, "auth_origin_refused"),
    });
    const { panel } = await stepped(fake, pending({ methods: ["passkey", "recovery_code"] }));
    await userEvent.click(button(panel, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "Passkeys do not work at this address. Open the app at its usual address, or ask its admin to check its public URL.",
      );
    });
  });

  it("tells the host when the second step's passkey may have been copied", async () => {
    const onSignedIn = vi.fn();
    const fake = new Fake().answer("loginSecondPasskey", {
      kind: "answered",
      result: { signed_in: { ...signedIn, clone_warning: true } },
    });
    const { panel } = await stepped(fake, pending({ methods: ["passkey"] }), { onSignedIn });
    await userEvent.click(button(panel, "Use a passkey"));
    await vi.waitFor(() => {
      expect(onSignedIn).toHaveBeenCalledWith({ next: "/feed", cloneWarning: true });
    });
  });

  it("goes back to the form on Start again", async () => {
    const fake = new Fake();
    const { panel } = await stepped(fake);
    await userEvent.click(button(panel, "Start again"));
    await vi.waitFor(() => {
      expect(input(panel, "username").value).toBe("mika");
    });
    expect(noticeOf(panel)).toBeNull();
  });
});

/** Long enough for an answer released now to reach the screen: a confirm
 *  cycle whose busy state showed holds it 400 ms. */
const handedOn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 600));

/** Presses Start again and waits for the form, typing into its password. */
async function startAgain(panel: HTMLElement): Promise<HTMLInputElement> {
  await userEvent.click(button(panel, "Start again"));
  await vi.waitFor(() => {
    expect(input(panel, "password")).not.toBeNull();
  });
  const password = input(panel, "password");
  await userEvent.fill(password, "typing");
  return password;
}

describe("mountSignIn: the form's passkey answering after its password led to a step", () => {
  it("says no miss over the step", async () => {
    // No autofill request, so the button's is the only passkey call.
    const fake = new Fake()
      .always("passkeySupport", { webauthn: true, conditional: false })
      .answer("signInWithPasskey", { kind: "timeout" });
    const release = fake.hold("signInWithPasskey");
    fake.answer("loginPassword", pending());
    const { panel } = mount(fake, {
      run: (_n, work) => work(),
      navigate: () => undefined,
      next: "/feed",
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    release();
    await handedOn();
    expect(noticeOf(panel)).toBeNull();
    expect(input(panel, "code")).not.toBeNull();
  });

  it("still signs in with the passkey", async () => {
    const fake = new Fake().always("passkeySupport", { webauthn: true, conditional: false });
    const release = fake.hold("signInWithPasskey");
    fake.answer("loginPassword", pending());
    const went: string[] = [];
    const { panel } = mount(fake, {
      run: (_n, work) => work(),
      navigate: (url) => {
        went.push(url);
      },
      next: "/feed",
    });
    await drawn(panel);
    await userEvent.click(button(panel, "Sign in with a passkey"));
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    release();
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
  });
});

describe("mountSignIn: a step's answer that lands after Start again", () => {
  it("shows no rate limit's wait over the form", async () => {
    const fake = new Fake().answer(
      "loginCode",
      refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
    );
    const { panel } = await stepped(fake);
    const release = fake.hold("loginCode");
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    const password = await startAgain(panel);
    release();
    await handedOn();
    expect(noticeOf(panel)).toBeNull();
    expect(input(panel, "password")).toBe(password);
    expect(submit(panel).getAttribute("aria-disabled")).toBeNull();
  });

  it("draws no next step over the form being typed in", async () => {
    const fake = new Fake().answer(
      "loginCode",
      pending({ ticket: "t2", next: "enrol", methods: ["passkey"] }),
    );
    const { panel } = await stepped(fake);
    const release = fake.hold("loginCode");
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    const password = await startAgain(panel);
    release();
    await handedOn();
    expect(input(panel, "password")).toBe(password);
    expect(password.value).toBe("typing");
    expect(panel.querySelector("h2")).toBeNull();
  });

  it("shows no failure of the authenticator key's read over the form", async () => {
    const fake = new Fake().answer("pendingTOTPBegin", refuse(503, "accounts_unavailable"));
    const release = fake.hold("pendingTOTPBegin");
    const { panel } = await stepped(fake, pending({ next: "enrol", methods: ["totp", "passkey"] }));
    const password = await startAgain(panel);
    release();
    await handedOn();
    expect(noticeOf(panel)).toBeNull();
    expect(input(panel, "password")).toBe(password);
  });

  it("takes no passkey's answer once the person started again", async () => {
    const fake = new Fake().answer("loginSecondPasskey", {
      kind: "answered",
      result: { pending: { ticket: "t2", next: "enrol", methods: ["passkey"] } },
    });
    const { panel } = await stepped(fake);
    const release = fake.hold("loginSecondPasskey");
    const passkey = button(panel, "Use a passkey");
    await userEvent.click(passkey);
    // Its busy words widen it and push Start again along their row, and a
    // press sent as that happens can land beside the button.
    await vi.waitFor(() => {
      expect(passkey.getAttribute("data-async-status")).toBe("busy");
    });
    const password = await startAgain(panel);
    release();
    await handedOn();
    expect(input(panel, "password")).toBe(password);
    expect(panel.querySelector("h2")).toBeNull();
    expect(noticeOf(panel)).toBeNull();
  });

  it("still shows the recovery code a late answer carries, its only showing, then takes its sign-in", async () => {
    const { fake, panel, went } = await enrolling();
    const release = fake.hold("pendingTOTPFinish");
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await startAgain(panel);
    release();
    const shown = await dialogOf("Your recovery code");
    expect(shown.querySelector(".cp-code code")?.textContent).toBe("WXYZ-2345-EFGH-6789");
    expect(went).toEqual([]);
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
  });

  it("takes a sign-in the step completed, since the server already made its session", async () => {
    const fake = new Fake().answer("loginCode", ok({ signed_in: signedIn }));
    const { panel, went } = await stepped(fake);
    const release = fake.hold("loginCode");
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    await startAgain(panel);
    expect(went).toEqual([]);
    release();
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
  });
});

describe("mountSignIn: the recovery code", () => {
  it("asks for the recovery code at once when it is the step's only method, then the enrolment it leads to", async () => {
    const fake = new Fake().answer(
      "loginRecoveryCode",
      pending({ ticket: "t2", next: "enrol", methods: ["totp"], recovered: true }),
    );
    const { panel, ran } = await stepped(fake, pending({ methods: ["recovery_code"] }));
    const code = input(panel, "recovery_code");
    expect(code).not.toBeNull();
    expect(document.activeElement).toBe(code);
    expect(input(panel, "code")).toBeNull();
    expect(button(panel, "Use your authenticator app")).toBeUndefined();
    expect(button(panel, "Use a passkey")).toBeUndefined();
    expect(button(panel, "Use your recovery code")).toBeUndefined();
    await userEvent.fill(code, "ABCD-2345-EFGH-6789");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(panel.querySelector("h2")?.textContent).toBe(
        "You used your recovery code. Set up a new authenticator",
      );
    });
    expect(panel.textContent).toContain("Finishing this signs you out on every other device.");
    expect(fake.named("loginRecoveryCode")[0]?.args).toEqual(["t1", "ABCD2345EFGH6789"]);
    expect(ran).toContain("auth.sign_in_recovery_code");
  });

  it("groups the code in fours as typed and sends it normalised", async () => {
    const fake = new Fake();
    const { panel, ran } = await stepped(fake);
    await userEvent.click(button(panel, "Use your recovery code"));
    const code = input(panel, "recovery_code");
    expect(document.activeElement).toBe(code);
    await userEvent.type(code, "abcd2345efgh67lo");
    expect(code.value).toBe("abcd-2345-efgh-67lo");
    expect(button(panel, "Use your authenticator app")).toBeDefined();
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(fake.named("loginRecoveryCode")[0]?.args).toEqual(["t1", "ABCD2345EFGH6710"]);
    });
    expect(ran).toContain("auth.sign_in_recovery_code");
  });

  it("refuses a code that is not 16 characters and sends nothing", async () => {
    const fake = new Fake();
    const { panel } = await stepped(fake);
    await userEvent.click(button(panel, "Use your recovery code"));
    await userEvent.fill(input(panel, "recovery_code"), "abcd-2345");
    await userEvent.click(submit(panel));
    expect(errorOf(input(panel, "recovery_code"))).toBe(
      "Enter the 16 characters of your recovery code.",
    );
    expect(fake.named("loginRecoveryCode")).toHaveLength(0);
  });

  it.each(["ßßßß-ßßßß", "ıııı ıııı ıııı ıııı", "ﬀﬀﬀﬀ-ﬀﬀﬀﬀ", "abcdefghijkmnpß"])(
    "refuses %s, which only upper-casing makes 16 characters",
    async (typed) => {
      const fake = new Fake();
      const { panel } = await stepped(fake);
      await userEvent.click(button(panel, "Use your recovery code"));
      await userEvent.fill(input(panel, "recovery_code"), typed);
      await userEvent.click(submit(panel));
      expect(errorOf(input(panel, "recovery_code"))).toBe(
        "Enter the 16 characters of your recovery code.",
      );
      expect(fake.named("loginRecoveryCode")).toHaveLength(0);
    },
  );

  // Ten driver round trips outlast the 15 s browser default on a loaded
  // host.
  it(
    "then sets up a new authenticator, and shows the new recovery code before going on",
    { timeout: 30_000 },
    async () => {
      const fake = new Fake()
        .answer(
          "loginRecoveryCode",
          pending({ ticket: "t2", next: "enrol", methods: ["totp", "passkey"], recovered: true }),
        )
        .answer(
          "pendingTOTPFinish",
          ok({ signed_in: { ...signedIn, recovery_code: "WXYZ2345EFGH6789" } }),
        );
      const { panel, ran, went } = await stepped(fake);
      await userEvent.click(button(panel, "Use your recovery code"));
      await userEvent.fill(input(panel, "recovery_code"), "ABCD-2345-EFGH-6789");
      await userEvent.click(submit(panel));
      await vi.waitFor(() => {
        expect(panel.querySelector("h2")?.textContent).toBe(
          "You used your recovery code. Set up a new authenticator",
        );
      });
      expect([...panel.querySelectorAll("h2 ~ p")].map((p) => p.textContent)).toEqual([
        "This app asks for a second factor after your password.",
        "Finishing this signs you out on every other device.",
      ]);
      await vi.waitFor(() => {
        expect(panel.querySelector("svg.cp-qr")).not.toBeNull();
      });
      expect(panel.querySelector(".cp-code code")?.textContent).toBe("JBSW Y3DP EHPK 3PXP");
      expect(fake.named("pendingTOTPBegin")[0]?.args).toEqual([{ ticket: "t2" }]);
      expect(document.activeElement).toBe(input(panel, "code"));
      expect(button(panel, "Register a passkey")).toBeDefined();
      await userEvent.fill(input(panel, "code"), "123456");
      await userEvent.click(button(panel, "Turn on"));
      const shown = await dialogOf("Your recovery code");
      expect(shown.querySelector(".cp-code code")?.textContent).toBe("WXYZ-2345-EFGH-6789");
      expect(went).toEqual([]);
      await keepCode(shown);
      await vi.waitFor(() => {
        expect(went).toEqual(["/feed"]);
      });
      expect(fake.named("pendingTOTPFinish")[0]?.args).toEqual(["t2", "123456"]);
      expect(ran.filter((n) => n === "auth.enrol_totp")).toHaveLength(2);
    },
  );

  it("says a locked recovery code in its own words", async () => {
    const fake = new Fake().answer(
      "loginRecoveryCode",
      refuse(401, "auth_code_invalid", "method_locked"),
    );
    const { panel } = await stepped(fake, pending({ methods: ["totp", "recovery_code"] }));
    await userEvent.click(button(panel, "Use your recovery code"));
    await userEvent.fill(input(panel, "recovery_code"), "ABCD-2345-EFGH-6789");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "recovery_code")).toBeNull();
    });
    expect(noticeOf(panel)?.textContent).toBe(
      "Too many wrong recovery codes. Ask the app's owner to reset your second factor.",
    );
    expect(input(panel, "code")).not.toBeNull();
  });

  it("names the passkey as the way in beside a locked recovery code", async () => {
    const fake = new Fake().answer(
      "loginRecoveryCode",
      refuse(401, "auth_code_invalid", "method_locked"),
    );
    const { panel } = await stepped(
      fake,
      pending({ methods: ["totp", "recovery_code", "passkey"] }),
    );
    await userEvent.click(button(panel, "Use your recovery code"));
    await userEvent.fill(input(panel, "recovery_code"), "ABCD-2345-EFGH-6789");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "recovery_code")).toBeNull();
    });
    expect(noticeOf(panel)?.textContent).toBe(
      "Too many wrong recovery codes. Sign in with a passkey, or ask the app's owner to reset your second factor.",
    );
  });
});

describe("mountSignIn: choosing a credential after a temporary password", () => {
  const choose = pending({ next: "set_credential", methods: ["password", "passkey"] });

  it("asks for a new password, keeps it with the browser, and sends the person to sign in with it", async () => {
    const fake = new Fake();
    const { panel, ran, went } = await stepped(fake, choose);
    expect(panel.querySelector("h2")?.textContent).toBe("Choose your password");
    expect(panel.textContent).toContain(
      "Your temporary password worked. Choose your own, then sign in with it.",
    );
    expect(submit(panel).textContent).toContain("Save password");
    const field = input(panel, "new_password");
    expect(field.type).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("new-password");
    expect(document.activeElement).toBe(field);
    expect(button(panel, "Register a passkey instead")).toBeDefined();
    await userEvent.click(submit(panel));
    expect(errorOf(field)).toBe("Enter a password.");
    await userEvent.fill(field, "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "username").value).toBe("mika");
    });
    expect(noticeOf(panel)?.textContent).toBe("Your new password is set. Sign in with it.");
    expect(input(panel, "password").value).toBe("");
    expect(went).toEqual([]);
    expect(fake.named("loginSetPassword")[0]?.args).toEqual(["t1", "copper lantern harbour"]);
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual([
      "mika",
      "copper lantern harbour",
    ]);
    expect(ran).toEqual(["auth.sign_in", "auth.sign_in_set_password"]);
  });

  it("signs in with the new password from the form it comes back to", async () => {
    const fake = new Fake();
    const { panel, went } = await stepped(fake, choose);
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "username").value).toBe("mika");
    });
    fake.answer("loginPassword", ok({ signed_in: signedIn }));
    await userEvent.fill(input(panel, "password"), "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("loginPassword")[1]?.args).toEqual([
      { username: "mika", password: "copper lantern harbour" },
    ]);
  });

  it("offers no passkey on a step whose ticket lists only the password", async () => {
    const fake = new Fake();
    const { panel } = await stepped(
      fake,
      pending({ next: "set_credential", methods: ["password"] }),
    );
    expect(input(panel, "new_password")).not.toBeNull();
    expect(
      [...panel.querySelectorAll("button")].filter((b) => b.textContent.includes("passkey")),
    ).toEqual([]);
    expect(panel.querySelector("hr")).toBeNull();
  });

  it("sends the person to sign in with the passkey that replaced the temporary password", async () => {
    const fake = new Fake();
    const { panel, ran, went } = await stepped(fake, choose);
    await userEvent.click(button(panel, "Register a passkey instead"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Your passkey is registered. Sign in with it.");
    });
    expect(input(panel, "username").value).toBe("mika");
    expect(went).toEqual([]);
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
    expect(ran).toEqual(["auth.sign_in", "auth.sign_in_set_passkey"]);
  });

  it("shows the recovery code of the enrolment that finished the replacement, then the form", async () => {
    const fake = new Fake()
      .answer("loginSetPassword", pending({ ticket: "t2", next: "enrol", methods: ["totp"] }))
      .answer("pendingTOTPFinish", ok({ credential_set: { recovery_code: "WXYZ2345EFGH6789" } }));
    const { panel, went } = await stepped(fake, choose);
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code"), "123456");
    await userEvent.click(submit(panel));
    const shown = await dialogOf("Your recovery code");
    expect(shown.querySelector(".cp-code code")?.textContent).toBe("WXYZ-2345-EFGH-6789");
    expect(input(panel, "username")).toBeNull();
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Your new password is set. Sign in with it.");
    });
    expect(input(panel, "username").value).toBe("mika");
    expect(fake.named("pendingTOTPFinish")[0]?.args).toEqual(["t2", "123456"]);
    expect(went).toEqual([]);
  });

  it("words the new password's bounds from the app's state, and refuses one outside them unsent", async () => {
    const fake = new Fake().answer(
      "state",
      ok({ ...everyMethod, password_length: { min: 12, max: 64 } }),
    );
    const { panel } = await stepped(fake, choose);
    const field = input(panel, "new_password");
    expect(document.getElementById(field.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "12 to 64 characters. A few unrelated words make a strong one.",
    );
    await userEvent.fill(field, "copper lamp");
    await userEvent.click(submit(panel));
    expect(errorOf(field)).toBe("Use 12 to 64 characters.");
    await userEvent.fill(field, "x".repeat(65));
    await userEvent.click(submit(panel));
    expect(errorOf(field)).toBe("Use 12 to 64 characters.");
    expect(fake.named("loginSetPassword")).toHaveLength(0);
  });

  it("refuses the temporary password itself as the new one", async () => {
    const fake = new Fake().answer(
      "loginSetPassword",
      refuse(400, "auth_password_rejected", "is_temporary_password"),
    );
    const { panel } = await stepped(fake, choose);
    await userEvent.fill(input(panel, "new_password"), "ABCD-2345-EFGH-6789");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(errorOf(input(panel, "new_password"))).toBe(
        "This is the temporary password you were given. Choose your own.",
      );
    });
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
  });

  it("words a body access could not read on the new password, sent as the field held it", async () => {
    const fake = new Fake().answer("loginSetPassword", refuse(400, "bad_body", "malformed_json"));
    const { panel } = await stepped(fake, choose);
    const field = input(panel, "new_password");
    field.value = "copper lantern harbour\udc00";
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(errorOf(field)).toBe(
        "The app could not read what was sent. Check for unusual characters, then try again.",
      );
    });
    expect(JSON.stringify(fake.named("loginSetPassword")[0]?.args[1])).toBe(
      String.raw`"copper lantern harbour\udc00"`,
    );
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
  });

  it("offers only the passkey once password sign-in is off", async () => {
    const fake = new Fake().answer("loginSetPassword", refuse(403, "auth_password_login_disabled"));
    const { panel, went } = await stepped(fake, choose);
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(input(panel, "new_password")).toBeNull();
    });
    expect(noticeOf(panel)?.textContent).toBe(
      "Password sign-in is off in this app. Register a passkey instead.",
    );
    const register = button(panel, "Register a passkey");
    expect(register.dataset["variant"]).toBe("primary");
    await userEvent.click(register);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Your passkey is registered. Sign in with it.");
    });
    expect(went).toEqual([]);
    expect(fake.named("loginSetPasskey")[0]?.args[1]).toBe("t1");
  });

  it("goes on to set up a second factor when the app requires one, then back to the form", async () => {
    const fake = new Fake()
      .answer("loginSetPassword", pending({ ticket: "t2", next: "enrol", methods: ["passkey"] }))
      .answer("pendingPasskey", { kind: "answered", result: { credential_set: {} } });
    const { panel, went } = await stepped(fake, choose);
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(panel.querySelector("h2")?.textContent).toBe("Set up a second factor");
    });
    expect([...panel.querySelectorAll("h2 ~ p")].map((p) => p.textContent)).toEqual([
      "This app asks for a second factor after your password.",
    ]);
    expect(panel.querySelector("svg.cp-qr")).toBeNull();
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
    const register = button(panel, "Register a passkey");
    expect(document.activeElement).toBe(register);
    await userEvent.click(register);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Your new password is set. Sign in with it.");
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(input(panel, "username").value).toBe("mika");
    expect(went).toEqual([]);
    expect(fake.named("pendingPasskey")[0]?.args[1]).toBe("t2");
  });

  it("words a passkey the authenticator already holds and keeps the enrolment", async () => {
    const fake = new Fake().answer("pendingPasskey", { kind: "duplicate" });
    const { panel, went } = await stepped(
      fake,
      pending({ ticket: "t2", next: "enrol", methods: ["passkey"] }),
    );
    await userEvent.click(button(panel, "Register a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("That passkey is already on your account.");
    });
    expect(panel.querySelector("h2")?.textContent).toBe("Set up a second factor");
    expect(went).toEqual([]);
  });
});

describe("mountSignIn: the end of a pending sign-in", () => {
  it("signs in from the step's answer as well as the session alone", async () => {
    const fake = new Fake();
    const { went } = await stepped(fake, ok({ signed_in: signedIn }), {}, false);
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("storePasswordCredential")).toHaveLength(1);
  });

  it("says an account waits for approval, after its recovery code", async () => {
    const fake = new Fake().answer(
      "pendingTOTPFinish",
      ok({ waiting_approval: true, recovery_code: "WXYZ2345EFGH6789" }),
    );
    const { panel, went } = await stepped(fake, pending({ next: "enrol", methods: ["totp"] }));
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code"), "123456");
    await userEvent.click(submit(panel));
    const shown = await dialogOf("Your recovery code");
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "Your account is waiting for an administrator's approval. You can sign in once it is approved.",
      );
    });
    expect(went).toEqual([]);
  });

  it("fits a 320px phone at the setup step", async () => {
    await page.viewport(320, 640);
    const fake = new Fake();
    const { panel } = await stepped(fake, pending({ next: "enrol", methods: ["totp", "passkey"] }));
    await vi.waitFor(() => {
      expect(panel.querySelector("svg.cp-qr")).not.toBeNull();
    });
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  });
});

describe("continueSignIn: an authenticator key on a page the browser hides", () => {
  const setup = pending({ next: "enrol", methods: ["totp", "passkey"] });

  it("goes with the page, and a page brought back begins the sign-in anew", async () => {
    const fake = new Fake();
    const { panel } = await stepped(fake, setup);
    await vi.waitFor(() => {
      expect(panel.querySelector("svg.cp-qr")).not.toBeNull();
    });
    dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(panel.querySelector("svg.cp-qr")).toBeNull();
    expect(panel.querySelector(".cp-code code")).toBeNull();
    expect(input(panel, "code")).toBeNull();
    expect(button(panel, "Register a passkey")).toBeDefined();
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await vi.waitFor(() => {
      expect(input(panel, "password")).not.toBeNull();
    });
    expect(button(panel, "Register a passkey")).toBeUndefined();
    expect(fake.named("pendingTOTPBegin")).toHaveLength(1);
  });

  it("draws no key that arrives after the page was hidden", async () => {
    const fake = new Fake();
    const release = fake.hold("pendingTOTPBegin");
    const { panel } = await stepped(fake, setup);
    await vi.waitFor(() => {
      expect(fake.named("pendingTOTPBegin")).toHaveLength(1);
    });
    dispatchEvent(new PageTransitionEvent("pagehide"));
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(panel.querySelector("svg.cp-qr")).toBeNull();
    expect(input(panel, "code")).toBeNull();
  });

  it("leaves nothing of the key once a passkey finished the setup, nor on the page Back brings back", async () => {
    const { panel, went } = await stepped(new Fake(), setup);
    const key = await vi.waitFor(() => {
      const code = panel.querySelector(".cp-code code");
      expect(code).not.toBeNull();
      return code!.textContent;
    });
    const gone = (): void => {
      expect(panel.querySelector("svg.cp-qr")).toBeNull();
      expect(panel.textContent).not.toContain(key);
    };
    await userEvent.click(button(panel, "Register a passkey"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    gone();
    leaveAndReturn();
    gone();
    await drawn(panel);
    gone();
  });
});

describe("continueSignIn: what was typed", () => {
  it("leaves no password in the form the step replaces", async () => {
    const fake = new Fake().answer("loginPassword", pending({ methods: ["totp"] }));
    const { panel } = mount(fake);
    await drawn(panel);
    const password = input(panel, "password");
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    expect(password.value).toBe("");
  });

  it.each([
    ["code", "totp", "123456"],
    ["recovery_code", "recovery_code", "ABCD-2345-EFGH-6789"],
  ] as const)("empties the %s as the page is left", async (name, method, typed) => {
    const { panel } = await stepped(
      new Fake(),
      pending({ next: "second_factor", methods: [method] }),
    );
    await vi.waitFor(() => {
      expect(input(panel, name)).not.toBeNull();
    });
    await userEvent.fill(input(panel, name), typed);
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(input(panel, name).value).toBe("");
  });

  it("warns of nobody else over a code this page sent itself", async () => {
    const reused = refuse(401, "auth_code_invalid", "code_reused");
    const fake = new Fake().answer(
      "loginCode",
      refuse(503, "auth_second_factor_unavailable"),
      reused,
      noAnswer,
      reused,
    );
    const { panel } = await stepped(fake, pending({ next: "second_factor", methods: ["totp"] }));
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    const send = async (code: string): Promise<string> => {
      await userEvent.fill(input(panel, "code"), code);
      await userEvent.click(submit(panel));
      await settled(() => submit(panel).getAttribute("aria-busy") === null);
      return (
        input(panel, "code").closest(".cp-field")?.querySelector(".cp-field-error")?.textContent ??
        ""
      );
    };
    await send("771204");
    expect(await send("771204")).toBe("That code was already used. Wait for the next one.");
    // No answer came for this one, so who used it is not known.
    await send("660317");
    expect(await send("660317")).toContain("someone else may have");
  });
});

describe("continueSignIn: a step that is over, still drawn", () => {
  it("holds no code while the state is read after Start again", async () => {
    const fake = new Fake();
    const { panel } = await stepped(fake, pending({ methods: ["totp"] }));
    await userEvent.fill(input(panel, "code"), "118273");
    const code = input(panel, "code");
    const release = fake.hold("state");
    button(panel, "Start again").click();
    expect(code.value).toBe("");
    release();
  });

  it("holds no authenticator key while the state is read after Start again", async () => {
    const { panel, fake } = await enrolling();
    const release = fake.hold("state");
    button(panel, "Start again").click();
    expect(panel.querySelector("svg.cp-qr, .cp-code")).toBeNull();
    release();
  });

  it.each([
    ["signed in", { signed_in: { ...signedIn, recovery_code: "WXYZ2345EFGH6789" } }],
    ["left waiting", { waiting_approval: true as const, recovery_code: "WXYZ2345EFGH6789" }],
  ])("holds neither key nor code behind the recovery code of who is %s", async (_, answer) => {
    const fake = new Fake().answer("pendingTOTPFinish", ok(answer));
    const { panel } = await stepped(fake, pending({ next: "enrol", methods: ["totp"] }));
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code"), "118274");
    await userEvent.click(submit(panel));
    await dialogOf("Your recovery code");
    expect(panel.querySelector("svg.cp-qr, .cp-code")).toBeNull();
    expect(input(panel, "code").value).toBe("");
  });

  it("keeps its code in the page while the form is read again after Start again", async () => {
    const fake = new Fake().answer("loginPassword", pending({ methods: ["totp"] }));
    const { panel } = mount(fake);
    await drawn(panel);
    await signIn(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    const release = fake.hold("state");
    // Before the read's sketch replaces the ended step.
    button(panel, "Start again").click();
    const code = input(panel, "code");
    expect(code).not.toBeNull();
    let left = false;
    const stay = (e: SubmitEvent): void => {
      left = !e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener("submit", stay);
    try {
      code.value = "123456";
      code.form?.requestSubmit();
    } finally {
      window.removeEventListener("submit", stay);
    }
    expect(left).toBe(false);
    expect(fake.named("loginCode")).toHaveLength(0);
    release();
    await vi.waitFor(() => {
      expect(input(panel, "password")).not.toBeNull();
    });
  });
});

describe("continueSignIn: once the step signed in", () => {
  it("sends nothing from the step while its recovery code is shown", async () => {
    const { fake, panel, went } = await enrolling();
    await userEvent.fill(input(panel, "code"), "111111");
    await userEvent.click(submit(panel));
    const shown = await dialogOf("Your recovery code");
    button(panel, "Register a passkey").click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.named("pendingPasskey")).toHaveLength(0);
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
  });

  it("sends no authenticator code while the recovery code a passkey's setup issued is shown", async () => {
    const fake = new Fake().answer("pendingPasskey", {
      kind: "answered",
      result: { signed_in: { ...signedIn, recovery_code: "WXYZ2345EFGH6789" } },
    });
    const { panel, went } = await stepped(
      fake,
      pending({ next: "enrol", methods: ["totp", "passkey"] }),
    );
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.click(button(panel, "Register a passkey"));
    const shown = await dialogOf("Your recovery code");
    input(panel, "code").value = "111111";
    input(panel, "code").form?.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.named("pendingTOTPFinish")).toHaveLength(0);
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
  });

  it("sends no passkey while the signed-in code's busy state holds", async () => {
    const fake = new Fake();
    const { panel, went } = await stepped(fake, pending({ methods: ["totp", "passkey"] }));
    const release = fake.hold("loginCode");
    await userEvent.fill(input(panel, "code"), "111111");
    const during = whileBusy(
      submit(panel),
      release,
      () => [...went],
      () => button(panel, "Use a passkey").click(),
    );
    await userEvent.click(submit(panel));
    expect(await during).toEqual({ state: "busy", seen: [] });
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("loginSecondPasskey")).toHaveLength(0);
  });

  it("says the new password is set when its answer comes after Start again drew the form", async () => {
    const fake = new Fake();
    const { panel, went } = await stepped(
      fake,
      pending({ next: "set_credential", methods: ["password"] }),
    );
    const releaseSet = fake.hold("loginSetPassword");
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    input(panel, "new_password").form?.requestSubmit();
    await vi.waitFor(() => {
      expect(fake.named("loginSetPassword")).toHaveLength(1);
    });
    button(panel, "Start again").click();
    await vi.waitFor(() => {
      expect(input(panel, "username")).not.toBeNull();
    });
    await drawn(panel);
    expect(noticeOf(panel)).toBeNull();
    releaseSet();
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe("Your new password is set. Sign in with it.");
    });
    expect(input(panel, "username").value).toBe("mika");
    expect(input(panel, "new_password")).toBeNull();
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual([
      "mika",
      "copper lantern harbour",
    ]);
    expect(went).toEqual([]);
  });

  it("draws no form for a replaced password once another way signed in", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", () => late.promise);
    const { panel, went } = await stepped(
      fake,
      pending({ next: "set_credential", methods: ["password"] }),
    );
    const releaseSet = fake.hold("loginSetPassword");
    await userEvent.fill(input(panel, "new_password"), "copper lantern harbour");
    input(panel, "new_password").form?.requestSubmit();
    await vi.waitFor(() => {
      expect(fake.named("loginSetPassword")).toHaveLength(1);
    });
    late.resolve({ kind: "signed-in", result: signedIn });
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    const reads = fake.named("state").length;
    releaseSet();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.named("state")).toHaveLength(reads);
    expect(noticeOf(panel)?.textContent).not.toBe("Your new password is set. Sign in with it.");
  });

  it("sends no sign-in from the form Start again drew while the recovery code is shown", async () => {
    const { fake, panel, went } = await enrolling();
    const releaseCode = fake.hold("pendingTOTPFinish");
    await userEvent.fill(input(panel, "code"), "111111");
    input(panel, "code").form?.requestSubmit();
    await vi.waitFor(() => {
      expect(fake.named("pendingTOTPFinish")).toHaveLength(1);
    });
    button(panel, "Start again").click();
    await vi.waitFor(() => {
      expect(input(panel, "username")).not.toBeNull();
    });
    await drawn(panel);
    releaseCode();
    const shown = await dialogOf("Your recovery code");
    input(panel, "username").value = "mika";
    input(panel, "password").value = "lantern harbour";
    input(panel, "password").form?.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.named("loginPassword")).toHaveLength(1);
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    expect(fake.named("loginPassword")).toHaveLength(1);
  });

  it("draws no other way in once another way signed in", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake()
      .answer("passkeySupport", { webauthn: true, conditional: true })
      .always("signInWithPasskey", () => late.promise);
    const { panel, went } = await stepped(fake);
    late.resolve({ kind: "signed-in", result: signedIn });
    await vi.waitFor(() => {
      expect(went).toEqual(["/feed"]);
    });
    button(panel, "Use your recovery code").click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(input(panel, "recovery_code")).toBeNull();
    expect(input(panel, "code")).not.toBeNull();
  });
});

describe("continueSignIn: a page that is not HTTPS", () => {
  it("leaves only This app needs HTTPS", async () => {
    const fake = new Fake().answer("loginSetPassword", plainPage);
    const { panel } = await stepped(
      fake,
      pending({ next: "set_credential", methods: ["password"] }),
    );
    await userEvent.fill(input(panel, "new_password"), "lantern harbour quietly");
    await userEvent.click(submit(panel));
    await vi.waitFor(() => {
      expect(panel.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(panel.querySelector("form")).toBeNull();
  });
});

describe("continueSignIn: the mounted parts", () => {
  it("offers no credential of a part the host left out in place of a temporary password", async () => {
    const { panel } = await stepped(
      new Fake(),
      pending({ next: "set_credential", methods: ["password", "passkey"] }),
      { parts: ["password", "temporary-password"] },
    );
    expect(input(panel, "new_password")).not.toBeNull();
    expect(panel.textContent).not.toContain("passkey");
  });

  it("starts again when the host mounts nothing that replaces a temporary password", async () => {
    const fake = new Fake().always("state", ok({ ...everyMethod, password_login: false }));
    const { panel } = await stepped(
      fake,
      pending({ next: "set_credential", methods: ["password"] }),
      { parts: ["passkeys", "temporary-password"] },
      false,
    );
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "This account cannot finish signing in to this app. Ask an admin.",
      );
    });
    expect(input(panel, "new_password")).toBeNull();
    expect(button(panel, "Register a passkey")).toBeUndefined();
    expect(input(panel, "username").value).toBe("mika");
  });

  it("starts again, the name kept, when the host mounts none of the step's second factors", async () => {
    const fake = new Fake();
    const { panel } = await stepped(
      fake,
      pending({ methods: ["totp"] }),
      { parts: ["password", "passkeys"] },
      false,
    );
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "This account cannot finish signing in to this app. Ask an admin.",
      );
    });
    expect(input(panel, "username").value).toBe("mika");
    expect(input(panel, "code")).toBeNull();
    expect(fake.named("loginCode")).toHaveLength(0);
  });

  it("offers only the second factors of the mounted parts", async () => {
    const { panel } = await stepped(new Fake(), pending(), { parts: ["password", "passkeys"] });
    expect(input(panel, "code")).toBeNull();
    expect(panel.textContent).not.toContain("recovery code");
    expect(button(panel, "Use a passkey")).toBeDefined();
  });

  it("enrols only through the mounted parts, and starts again with none", async () => {
    const step = pending({ next: "enrol", methods: ["totp", "passkey"] });
    const fake = new Fake();
    const { panel } = await stepped(fake, step, { parts: ["password", "second-factor"] });
    await vi.waitFor(() => {
      expect(fake.named("pendingTOTPBegin")).toHaveLength(1);
    });
    expect(panel.textContent).not.toContain("passkey");
    const none = new Fake();
    const again = await stepped(none, step, { parts: ["password"] }, false);
    await vi.waitFor(() => {
      expect(none.named("state")).toHaveLength(2);
      expect(input(again.panel, "password")).not.toBeNull();
    });
    expect(none.named("pendingTOTPBegin")).toHaveLength(0);
  });
});

describe("continueSignIn: a page that cannot run a passkey", () => {
  it("drops the passkey step once the browser refuses it for the page, keeping the code", async () => {
    const fake = new Fake().answer("loginSecondPasskey", {
      kind: "failed",
      error: "SecurityError",
    });
    const { panel } = await stepped(fake);
    await userEvent.click(button(panel, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.",
      );
    });
    expect(button(panel, "Use a passkey")).toBeUndefined();
    expect(input(panel, "code")).not.toBeNull();
  });

  it("keeps the passkey step on a page that can run one", async () => {
    const { panel } = await stepped(new Fake());
    expect(button(panel, "Use a passkey")).toBeDefined();
  });

  it("keeps the authenticator key it began once the browser refuses the passkey", async () => {
    const fake = new Fake().answer("pendingPasskey", { kind: "failed", error: "SecurityError" });
    const { panel } = await stepped(fake, pending({ next: "enrol", methods: ["totp", "passkey"] }));
    await vi.waitFor(() => {
      expect(panel.querySelector("svg.cp-qr")).not.toBeNull();
    });
    const qr = panel.querySelector("svg.cp-qr");
    await userEvent.click(button(panel, "Register a passkey"));
    await vi.waitFor(() => {
      expect(button(panel, "Register a passkey")).toBeUndefined();
    });
    expect(panel.querySelector("svg.cp-qr")).toBe(qr);
    expect(fake.named("pendingTOTPBegin")).toHaveLength(1);
    await userEvent.fill(input(panel, "code"), "246810");
    await userEvent.click(button(panel, "Turn on"));
    await vi.waitFor(() => {
      expect(fake.named("pendingTOTPFinish")).toHaveLength(1);
    });
  });

  it("says why it starts again when the browser refused the step's only way", async () => {
    noteRefusal({ kind: "failed", error: "SecurityError" });
    const { panel } = await stepped(new Fake(), pending({ methods: ["passkey"] }), {}, false);
    await vi.waitFor(() => {
      expect(noticeOf(panel)?.textContent).toBe(
        "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.",
      );
    });
    expect(input(panel, "username")).not.toBeNull();
  });
});
