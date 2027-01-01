import type * as access from "@cplieger/access";
import type { AuthClient, Settled } from "@cplieger/access";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { noteRefusal } from "./passkey-page.js";
import type { AccountAction } from "./run.js";
import { stepUp, type StepUpAnswer, type StepUpOptions } from "./step-up.js";
import { everyMethod, Fake, meWith, noSSO, ok, plainPage, refuse } from "./test-helpers/fake.js";
import { reduceMotion } from "./test-helpers/motion.js";
import { firstNotice } from "./test-helpers/notices.js";
import { newPage } from "./test-helpers/page.js";
import { defaultAccountWords } from "./words.js";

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
  newPage();
  life.abort();
  life = new AbortController();
  sheet.remove();
  document.documentElement.classList.remove("cp");
  document.body.replaceChildren();
});

const { withStepUp: real } = await vi.importActual<typeof access>("@cplieger/access");

const REASON = "Revoking an API key needs a recent sign-in.";
const recent = refuse(403, "auth_recent_auth_required");

type Options = Partial<Omit<StepUpOptions, "client">>;

/** Starts a step-up from a focused "Revoke…" button, for an action that
 *  answers `answers` in turn, then "revoked". */
function start(
  fake = new Fake(),
  answers: readonly (Settled<string> | Promise<Settled<string>>)[] = [recent],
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

  it("hands back access's own refusal of a page over plain HTTP, reading no account", async () => {
    const { fake, answer } = start(new Fake(), [plainPage]);
    expect(await answer).toEqual({ kind: "done", result: plainPage });
    expect([fake.named("me"), document.querySelector("dialog")]).toEqual([[], null]);
  });

  it("passes a refusal that carries a reason through, since a step-up cannot cure it", async () => {
    const other = refuse(403, "auth_recent_auth_required", "another_reason");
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

  it("empties what was typed as the page is left, as for the provider", async () => {
    start();
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(field(d, "password").value).toBe("");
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
    const fake = new Fake().answer("me", ok(meWith({ step_up: ["passkey", "oidc"] })));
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
    const down = refuse(503, "accounts_unavailable");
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

  it("words a body access could not read in a notice, sent as the field held it", async () => {
    const fake = new Fake().answer("stepUpPassword", refuse(400, "bad_body", "malformed_json"));
    const { sent } = start(fake);
    const d = await dialogOf();
    field(d, "password").value = "lantern harbour\ud800";
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "The app could not read what was sent. Check for unusual characters, then try again.",
      );
    });
    expect(field(d, "code").hasAttribute("aria-invalid")).toBe(false);
    expect(JSON.stringify(fake.named("stepUpPassword")[0]?.args[0])).toBe(
      String.raw`{"password":"lantern harbour\ud800"}`,
    );
    expect(sent()).toBe(1);
  });

  it("says in a notice that a key went along with the cookie, marking no field", async () => {
    const fake = new Fake().answer("stepUpPassword", refuse(400, "auth_mixed_credentials"));
    const { sent } = start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin.",
      );
    });
    expect(field(d, "code").hasAttribute("aria-invalid")).toBe(false);
    expect(field(d, "password").hasAttribute("aria-invalid")).toBe(false);
    expect(sent()).toBe(1);
  });

  it.each(["auth_required", "auth_session_expired"])(
    "closes and hands the refusal back when the step-up answers %s",
    async (code) => {
      const gone = refuse(401, code);
      const { sent, answer } = start(new Fake().answer("stepUpPassword", gone));
      const d = await dialogOf();
      await userEvent.fill(field(d, "password"), "lantern harbour");
      await userEvent.click(button(d, "Confirm"));
      expect(await answer).toMatchObject({ kind: "failed", refusal: gone });
      expect(sent()).toBe(1);
      await vi.waitFor(() => {
        expect(d.isConnected).toBe(false);
      });
    },
  );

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
      refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
    );
    start(fake);
    const d = await dialogOf();
    const first = firstNotice(d);
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    expect(await first).toBe("Too many attempts. Try again in 0:30.");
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
  const totp = {
    enrolled: true,
    usable: true,
    removable: true,
    since: "2026-11-03T10:00:00Z",
  } as const;
  const withApp = meWith({ totp });
  const codeFirst = meWith({ totp, second_factor_held: true });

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
    const fake = new Fake().answer("me", ok(codeFirst));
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
    const fake = new Fake().answer("me", ok(codeFirst));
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
    const fake = new Fake().answer("me", ok(codeFirst));
    start(fake);
    const d = await dialogOf();
    await userEvent.fill(field(d, "code"), "12345");
    await userEvent.click(button(d, "Confirm"));
    expect(errorOf(field(d, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    expect(fake.named("stepUpCode")).toHaveLength(0);
  });

  it("suspects no one when a second action takes the code the first one was confirmed with", async () => {
    const confirm = async (d: HTMLDialogElement): Promise<void> => {
      await userEvent.click(button(d, "Use your authenticator app"));
      await userEvent.fill(field(d, "code"), "264575");
      await userEvent.click(button(d, "Confirm"));
    };
    const fake = new Fake()
      .always("me", ok(withApp))
      .answer("stepUpCode", ok(undefined), refuse(401, "auth_code_invalid", "code_reused"));
    const first = start(fake);
    await confirm(await dialogOf());
    await first.answer;
    await vi.waitFor(() => {
      expect(document.querySelector("dialog")).toBeNull();
    });
    start(fake);
    const d = await dialogOf();
    await confirm(d);
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe("That code was already used. Wait for the next one.");
    });
  });

  it.each([
    ["code_invalid", "482913", "That code is not right."],
    [
      "code_reused",
      "593024",
      "That code was already used. Wait for the next one. If you did not just sign in elsewhere, someone else may have, and you should change your password.",
    ],
  ])("words a %s refusal on the code's field and keeps the dialog", async (reason, code, words) => {
    const fake = new Fake()
      .answer("me", ok(withApp))
      .answer("stepUpCode", refuse(401, "auth_code_invalid", reason));
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use your authenticator app"));
    await userEvent.fill(field(d, "code"), code);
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
        "Too many wrong codes. Sign in with a passkey, or ask the app's owner to reset your authenticator app.",
      );
    });
    expect(shown(field(d, "code"))).toBe(false);
    expect(shown(field(d, "password"))).toBe(true);
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel", "Confirm"]);
  });

  it("says the format on the field when the server could not read the code", async () => {
    start(new Fake().answer("me", ok(codeFirst)).answer("stepUpCode", refuse(400, "invalid_body")));
    const d = await dialogOf();
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    });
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
    expect(shown(field(d, "code"))).toBe(false);
    expect(buttons(d)).not.toContain("Use your authenticator app");
  });

  it("offers no code while the host does not mount the second factor", async () => {
    const fake = new Fake().answer("me", ok(withApp));
    start(fake, [recent], { parts: ["password", "passkeys", "single-sign-on"] });
    const d = await dialogOf();
    expect(buttons(d)).not.toContain("Use your authenticator app");
  });
});

describe("stepUp: a write that needs a full sign-in", () => {
  const full = refuse(403, "auth_recent_auth_required", "full_sign_in");
  const withApp = meWith({
    second_factor_held: true,
    totp: { enrolled: true, usable: true, removable: true },
  });
  const LINE =
    "A code from your authenticator app is not enough for this. Confirm it is you another way.";
  const lineOf = (d: HTMLElement): HTMLElement | undefined =>
    [...d.querySelectorAll<HTMLElement>("p")].find((p) => p.textContent === LINE);
  const described = (d: HTMLElement): string[] =>
    (d.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "");

  it("offers no code, says why, and confirms another way before running the action once more", async () => {
    const fake = new Fake().always("me", ok(withApp));
    const { sent, answer } = start(fake, [full]);
    const d = await dialogOf();
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel"]);
    expect(shown(field(d, "code"))).toBe(false);
    expect(lineOf(d)?.hidden).toBe(false);
    expect(described(d)).toEqual([REASON, LINE]);
    await userEvent.click(button(d, "Use a passkey"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpCode")).toHaveLength(0);
    expect(sent()).toBe(2);
  });

  it("takes the password and a code together where nothing else would be enough", async () => {
    const both = meWith({
      second_factor_held: true,
      step_up_with_code: true,
      totp: { enrolled: true, usable: true, removable: true },
      passkey_count: 0,
      oidc_linked: false,
    });
    const fake = new Fake()
      .always("me", ok(both))
      .answer(
        "stepUpPassword",
        refuse(401, "auth_invalid_credentials"),
        refuse(401, "auth_code_invalid", "code_invalid"),
      );
    const { sent, answer } = start(fake, [full]);
    const d = await dialogOf();
    expect(described(d)).toEqual([
      REASON,
      "Confirm with your password and a code from your authenticator app.",
    ]);
    expect([shown(field(d, "password")), shown(field(d, "code"))]).toEqual([true, true]);
    expect(buttons(d)).toEqual(["Cancel", "Confirm"]);
    expect(document.activeElement).toBe(field(d, "password"));
    await userEvent.click(button(d, "Confirm"));
    expect(errorOf(field(d, "password"))).toBe("Enter your password.");
    expect(errorOf(field(d, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    expect(fake.named("stepUpPassword")).toHaveLength(0);
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "password"))).toBe("The password is wrong.");
    });
    await userEvent.fill(field(d, "password"), "copper harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(field(d, "code").getAttribute("aria-invalid")).toBe("true");
    });
    await userEvent.fill(field(d, "code"), "654321");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword").at(-1)?.args).toEqual([
      { password: "copper harbour", code: "654321" },
    ]);
    expect(fake.named("stepUpCode")).toHaveLength(0);
    expect(sent()).toBe(2);
  });

  it("offers the password alone once the app has turned authenticator apps off", async () => {
    const only = { passkey_count: 0, oidc_linked: false };
    const both = meWith({
      ...only,
      second_factor_held: true,
      step_up_with_code: true,
      totp: { enrolled: true, usable: true, removable: true },
    });
    const fake = new Fake()
      .answer("me", ok(both))
      .always("me", ok(meWith(only)))
      .answer("stepUpPassword", refuse(403, "auth_totp_disabled"));
    const { answer } = start(fake, [full]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect([shown(field(d, "password")), shown(field(d, "code"))]).toEqual([true, false]);
    });
    expect(noticeOf(d)).not.toBe("");
    expect(described(d)).toEqual([REASON]);
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(fake.named("stepUpPassword").at(-1)?.args).toEqual([{ password: "lantern harbour" }]);
  });

  it("asks for no code any more when the ways cannot be read then", async () => {
    const only = { passkey_count: 0, oidc_linked: false };
    const both = meWith({
      ...only,
      second_factor_held: true,
      step_up_with_code: true,
      totp: { enrolled: true, usable: true, removable: true },
    });
    const fake = new Fake()
      .answer("me", ok(both), refuse(503, "accounts_unavailable"))
      .always("me", ok(meWith(only)))
      .answer("stepUpPassword", refuse(403, "auth_totp_disabled"));
    const { answer } = start(fake, [full]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect([shown(field(d, "password")), shown(field(d, "code"))]).toEqual([true, false]);
    });
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
  });

  it("keeps the code out after a way fails and the dialog asks again", async () => {
    const fake = new Fake()
      .always("me", ok(withApp))
      .answer("passkeyAssertion", { kind: "timeout" });
    const { sent, answer } = start(fake, [full]);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).not.toBe("");
    });
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel"]);
    expect(lineOf(d)?.hidden).toBe(false);
    await userEvent.click(button(d, "Use a passkey"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(sent()).toBe(2);
  });

  it("keeps the code out when fresh methods hold one after a second factor held", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith()))
      .always("me", ok(withApp))
      .answer("stepUpPassword", refuse(403, "auth_second_factor_required", "second_factor_held"));
    start(fake, [full]);
    const d = await dialogOf();
    expect(lineOf(d)?.hidden).toBe(true);
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(2);
      expect(buttons(d)).toEqual(["Use a passkey", "Cancel"]);
    });
    expect(shown(field(d, "code"))).toBe(false);
    expect(lineOf(d)?.hidden).toBe(false);
  });

  it("offers the password beside the passkey for an account without a code, with no line", async () => {
    const { sent, answer } = start(new Fake(), [full]);
    const d = await dialogOf();
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel", "Confirm"]);
    expect(lineOf(d)?.hidden).toBe(true);
    expect(described(d)).toEqual([REASON]);
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    expect(await answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(sent()).toBe(2);
  });

  it("draws no line while the code is offered for a plain refusal", async () => {
    start(new Fake().always("me", ok(withApp)));
    const d = await dialogOf();
    expect(buttons(d)).toEqual(["Use a passkey", "Use Authelia", "Cancel", "Confirm"]);
    expect(shown(field(d, "code"))).toBe(true);
    expect(lineOf(d)?.hidden).toBe(true);
  });

  it("answers failed, opening nothing, when the code is the account's only way here", async () => {
    const fake = new Fake().always(
      "me",
      ok(
        meWith({
          second_factor_held: true,
          totp: { enrolled: true, usable: true, removable: true },
          passkey_count: 0,
          oidc_linked: false,
        }),
      ),
    );
    const { answer } = start(fake, [full]);
    expect(await answer).toEqual({
      kind: "failed",
      words:
        "A code from your authenticator app is not enough for this. Sign out, then sign in again to do it.",
    });
    expect(document.querySelector("dialog")).toBeNull();
  });
});

describe("stepUp: a way the server turns away after the methods were read", () => {
  const held = meWith({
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
      .always("me", ok(meWith({ second_factor_held: true, passkey_count: 0 })))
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
      expect(button(d, "Use a passkey").hasAttribute("data-async-status")).toBe(false);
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

  it.each([
    [
      "auth_unknown_credential",
      "That passkey is not registered here. Try another one, or sign in another way.",
    ],
    ["auth_ceremony_invalid", "The passkey request ran out of time. Try again."],
  ])("words a passkey refused with %s, and keeps the dialog", async (code, said) => {
    start(new Fake().answer("stepUpPasskeyFinish", refuse(401, code)));
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(said);
    });
    expect(d.open).toBe(true);
    expect(button(d, "Use a passkey")).toBeDefined();
  });

  it("says how long to wait when the server is too busy to start a passkey", async () => {
    const fake = new Fake().answer(
      "stepUpPasskeyBegin",
      refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
    );
    start(fake);
    const d = await dialogOf();
    const first = firstNotice(d);
    await userEvent.click(button(d, "Use a passkey"));
    expect(await first).toBe("Too many attempts. Try again in 0:30.");
    expect(d.open).toBe(true);
    expect(fake.named("passkeyAssertion")).toHaveLength(0);
    expect(fake.named("stepUpPasskeyFinish")).toHaveLength(0);
  });

  it("leaves for the provider's answered address, the action held in the continuation, never in the return path", async () => {
    const { fake, sent, went, answer } = start(new Fake(), [recent], {
      redirect: "/settings/account",
      resume: { action: "key-revoke-12" },
    });
    const d = await dialogOf();
    await userEvent.click(button(d, "Use Authelia"));
    expect(await answer).toEqual({ kind: "redirecting" });
    expect(fake.named("continuation.put")[0]?.args).toEqual([{ action: "key-revoke-12" }, 600_000]);
    expect(fake.named("oidcStartStepUp")[0]?.args).toEqual([
      { redirect: `/settings/account?continue=${"n".repeat(22)}` },
    ]);
    expect(went).toEqual(["https://id.example/authorize?state=s1"]);
    expect(sent()).toBe(1);
  });

  it("takes a return path that fits access's 512 bytes with its nonce", () => {
    expect(() =>
      stepUp(() => Promise.resolve(ok("x")), {
        client: new Fake().client,
        reason: REASON,
        redirect: `/${"a".repeat(479)}`,
        signal: life.signal,
      }),
    ).not.toThrow();
  });

  it("says why and leaves nowhere when the tab cannot hold the action for the return", async () => {
    const fake = new Fake();
    fake.noStorage = true;
    const { answer } = start(fake, [recent, ok("revoked")], {
      redirect: "/settings/account",
      resume: { action: "key-revoke-12" },
    });
    const d = await dialogOf();
    await userEvent.click(button(d, "Use Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(defaultAccountWords["stepUp.noStorage"]);
    });
    expect(fake.named("oidcStartStepUp")).toEqual([]);
    await userEvent.click(button(d, "Cancel"));
    expect(await answer).toEqual({ kind: "cancelled" });
  });

  it("says the provider is down when the single sign-on start answers so", async () => {
    const fake = new Fake().answer("oidcStartStepUp", refuse(503, "auth_oidc_unavailable"));
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(defaultAccountWords.auth_oidc_unavailable);
    });
  });

  it("closes and hands the refusal back when the session ended before the passkey's start", async () => {
    const over = refuse(401, "auth_session_expired");
    const { answer } = start(new Fake().answer("stepUpPasskeyBegin", over));
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    expect(await answer).toMatchObject({ kind: "failed", refusal: over });
  });

  it("drops the passkey once the app turned passkeys off", async () => {
    start(new Fake().answer("stepUpPasskeyBegin", refuse(503, "auth_passkeys_unavailable")));
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Passkeys are turned off in this app. Use another way.");
    });
    expect(buttons(d)).toEqual(["Use Authelia", "Cancel", "Confirm"]);
  });

  it("drops single sign-on once the account's identity is no longer linked there", async () => {
    start(new Fake().answer("oidcStartStepUp", refuse(404, "not_found")));
    const d = await dialogOf();
    await userEvent.click(button(d, "Use Authelia"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(defaultAccountWords.auth_oidc_unavailable);
    });
    expect(buttons(d)).toEqual(["Use a passkey", "Cancel", "Confirm"]);
  });

  it("returns by default to this page's path alone, holding nothing with no action to resume", async () => {
    const { fake, answer } = start(new Fake());
    await userEvent.click(button(await dialogOf(), "Use Authelia"));
    expect(await answer).toEqual({ kind: "redirecting" });
    expect(fake.named("oidcStartStepUp")[0]?.args).toEqual([{ redirect: location.pathname }]);
    expect(fake.named("continuation.put")).toHaveLength(0);
  });

  it("refuses a return path that carries a query, a fragment, a control byte or another origin", () => {
    for (const redirect of [
      "/a?confirm=revoke-key-12",
      "/a#x",
      "//evil.example/a",
      "a",
      "",
      "/\t/evil.example/a",
      "/a\n",
      "/a\u007f",
      "/a/%2f/evil.example",
      "/a%5Cb",
      "/a/%2e%2e/b",
      "/a/../b",
      "/a/./b",
      "/a/..",
      `/${"a".repeat(480)}`,
    ]) {
      expect(
        () =>
          stepUp(() => Promise.resolve(ok("x")), {
            client: new Fake().client,
            reason: REASON,
            redirect,
          }),
        redirect,
      ).toThrow(RangeError);
    }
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

  it.each(["me", "passkeySupport"] as const)(
    "answers cancelled at once when the host ends it while its %s read waits",
    async (held) => {
      const fake = new Fake();
      fake.hold(held);
      const { sent, answer } = start(fake);
      await vi.waitFor(() => {
        expect(fake.named(held)).toHaveLength(1);
      });
      life.abort();
      expect(await answer).toEqual({ kind: "cancelled" });
      expect(sent()).toBe(1);
    },
  );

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
    await new Promise((r) => {
      d.addEventListener("close", r, { once: true });
    });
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
    await new Promise((r) => {
      d.addEventListener("close", r, { once: true });
    });
    release();
    expect(await answer).toEqual({ kind: "cancelled" });
    expect(sent()).toBe(1);
  });

  it("keeps the action's second answer when the host closes the dialog while it is in flight", async () => {
    const second = Promise.withResolvers<Settled<string>>();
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
    const second = Promise.withResolvers<Settled<string>>();
    const { sent, answer } = start(new Fake(), [recent, second.promise]);
    const d = await dialogOf();
    await userEvent.fill(field(d, "password"), "lantern harbour");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(sent()).toBe(2);
    });
    d.close();
    await new Promise((r) => {
      d.addEventListener("close", r, { once: true });
    });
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

describe("stepUp: a dialog close and the write's own answer", () => {
  const confirmOf = (d: HTMLElement): HTMLButtonElement =>
    [...d.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent.trim() === "Confirm",
    )!;

  it("keeps an ok answer the action returned when the dialog closes before the helper hands it back", async () => {
    const fake = new Fake();
    const after = Promise.withResolvers<undefined>();
    fake.over = {
      withStepUp: async (c, act, o) => {
        const r = await real(c, act, o);
        await after.promise;
        return r;
      },
    };
    const { answer, sent } = start(fake, [recent]);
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
});

describe("stepUp: no work outlives its dialog", () => {
  /** Makes access's helper resume after `barrier` once the read of the
   *  account answers, the way a slower helper would. */
  const paused = (fake: Fake) => {
    const barrier = Promise.withResolvers<undefined>();
    const reached = Promise.withResolvers<undefined>();
    const withStepUp: typeof real = (c, act, o) =>
      real(
        new Proxy(c, {
          get(target, prop) {
            const value: unknown = Reflect.get(target, prop);
            if (prop !== "request" || typeof value !== "function") {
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
    fake.over = { withStepUp };
    return { barrier, reached };
  };
  const drain = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 100));

  it("checks no passkey support once it ends between the methods' answer and the helper's next step", async () => {
    const fake = new Fake();
    const { barrier, reached } = paused(fake);
    const { answer } = start(fake);
    await reached.promise;
    life.abort();
    barrier.resolve(undefined);
    expect(await answer).toEqual({ kind: "cancelled" });
    await drain();
    expect(fake.named("passkeySupport")).toHaveLength(0);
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
      refuse(429, "rate_limited", undefined, { "Retry-After": "1" }),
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
  it("calls each step-up method on the host's client as its receiver", async () => {
    const fake = new Fake();
    const { request: _request, ...rest } = fake.client;
    class Adapter {
      readonly #client = fake.client;
      constructor() {
        Object.assign(this, rest);
      }
      request(...call: Parameters<AuthClient["request"]>) {
        return this.#client.request(...call);
      }
    }
    let read: unknown;
    fake.over = {
      withStepUp: async (c, act, o) => {
        read = await c.request("GET", "/api/auth/me");
        return real(c, act, o);
      },
    };
    const { client } = fake;
    const answer = await stepUp(() => Promise.resolve(ok("revoked")), {
      client: new Adapter() as unknown as AuthClient,
      reason: REASON,
      state: everyMethod,
      navigate: () => undefined,
      signal: life.signal,
    });
    expect(answer).toEqual({ kind: "done", result: ok("revoked") });
    expect(read).toEqual(await client.me());
  });
});

describe("stepUp: a page that cannot run a passkey", () => {
  const REFUSED =
    "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.";

  it("offers no passkey in a browser with no passkeys", async () => {
    start(new Fake().answer("passkeySupport", { webauthn: false, conditional: false }));
    const d = await dialogOf();
    expect(buttons(d)).toEqual(["Use Authelia", "Cancel", "Confirm"]);
  });

  it("drops the passkey for the page's life once the browser refuses it for the page", async () => {
    const fake = new Fake().answer("passkeyAssertion", { kind: "failed", error: "SecurityError" });
    const { answer } = start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(REFUSED);
    });
    expect(buttons(d)).toEqual(["Use Authelia", "Cancel", "Confirm"]);
    await userEvent.click(button(d, "Cancel"));
    expect(await answer).toEqual({ kind: "cancelled" });
    await gone();
    start();
    const again = await dialogOf();
    expect(buttons(again)).toEqual(["Use Authelia", "Cancel", "Confirm"]);
    expect(noticeOf(again)).toBe("");
  });

  it("keeps the passkey on a page that can run one", async () => {
    start();
    const d = await dialogOf();
    expect(buttons(d)).toContain("Use a passkey");
  });

  it("says why, opening nothing, when the browser refused the only way here", async () => {
    noteRefusal({ kind: "failed", error: "SecurityError" });
    const fake = new Fake().answer("me", ok(meWith({ password: false, oidc_linked: false })));
    const { answer } = start(fake);
    expect(await answer).toEqual({ kind: "failed", words: REFUSED });
  });

  it("moves focus to Cancel once the browser refuses a passkey-only step-up", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith({ password: false, oidc_linked: false })))
      .answer("passkeyAssertion", { kind: "failed", error: "SecurityError" });
    start(fake);
    const d = await dialogOf();
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(REFUSED);
    });
    expect(buttons(d)).toEqual(["Cancel"]);
    expect(document.activeElement).toBe(button(d, "Cancel"));
  });
});
