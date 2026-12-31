import type { StateResponse } from "@cplieger/access";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { mountRegister, type RegisterOptions } from "./register.js";
import { leaveAndReturn } from "./test-helpers/cached.js";
import { keepCode } from "./test-helpers/code.js";
import { everyMethod, Fake, noSSO, ok, plainPage, refuse, signedIn } from "./test-helpers/fake.js";
import { formsOf, submitsNatively } from "./test-helpers/native.js";
import { newPage } from "./test-helpers/page.js";
import { dialogOf } from "./test-helpers/security.js";
import { said } from "./test-helpers/sign-in.js";

let life = new AbortController();
let sheet: HTMLLinkElement;

beforeEach(async () => {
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
  newPage();
  sheet.remove();
  document.documentElement.classList.remove("cp");
  document.body.replaceChildren();
});

const OPEN: StateResponse = {
  ...noSSO(everyMethod),
  setup_required: false,
  passkeys: true,
  secure: true,
  registration: "open",
};

const WAITING = "Your account is waiting for an administrator's approval.";
const CLOSED = "This app is not taking new accounts. Ask an administrator for an invite.";

type Options = Partial<Omit<RegisterOptions, "client" | "access">>;

function mount(
  fake = new Fake().always("state", ok(OPEN)),
  options: Options = {},
): { panel: HTMLElement; fake: Fake; joined: string[] } {
  const panel = document.createElement("section");
  panel.className = "cp-panel";
  document.body.append(panel);
  const joined: string[] = [];
  mountRegister(panel, {
    client: fake.client,
    app: "Release tracker",
    onSignedIn: (s) => {
      joined.push(s.user.username);
    },
    signal: life.signal,
    ...options,
  });
  return { panel, fake, joined };
}

const drawn = (panel: HTMLElement): Promise<void> =>
  vi.waitFor(() => {
    expect(panel.querySelector("h1")).not.toBeNull();
    expect(panel.getAttribute("aria-busy")).toBeNull();
  });

const input = (panel: HTMLElement, name: string): HTMLInputElement | null =>
  panel.querySelector<HTMLInputElement>(`input[name='${name}']`);

const button = (panel: HTMLElement, text: string): HTMLElement | undefined =>
  [...panel.querySelectorAll<HTMLElement>("button, a")].find((b) => b.textContent.includes(text));

const noticeOf = (panel: HTMLElement): string =>
  panel.querySelector("[data-part='notice'] > .cp-notice")?.textContent ?? "";

const errorOf = (panel: HTMLElement, name: string): string => {
  const field = input(panel, name);
  expect(field?.getAttribute("aria-invalid")).toBe("true");
  return field?.closest(".cp-field")?.querySelector(".cp-field-error")?.textContent ?? "";
};

const emptyOf = (panel: HTMLElement): string => panel.querySelector(".cp-empty")?.textContent ?? "";

/** The link back to sign-in every settled state keeps. */
const signInLink = (panel: HTMLElement): string | null | undefined =>
  [...panel.querySelectorAll("a")]
    .find((a) => a.textContent === "Back to sign-in")
    ?.getAttribute("href");

async function register(panel: HTMLElement, password = "lantern harbour quietly"): Promise<void> {
  const username = input(panel, "username");
  const secret = input(panel, "password");
  if (username === null || secret === null) {
    throw new Error("no registration form");
  }
  await userEvent.fill(username, "noor");
  await userEvent.fill(secret, password);
  const submit = button(panel, "Create account");
  if (submit === undefined) {
    throw new Error("no Create account");
  }
  await userEvent.click(submit);
}

async function withPasskey(panel: HTMLElement): Promise<void> {
  const username = input(panel, "username");
  const passkey = button(panel, "Create with a passkey");
  if (username === null || passkey === undefined) {
    throw new Error("no passkey registration");
  }
  await userEvent.fill(username, "noor");
  await userEvent.click(passkey);
}

describe("mountRegister: each registration mode", () => {
  it("offers a password and a passkey while registration is open", async () => {
    const { panel } = mount();
    await drawn(panel);
    const title = panel.querySelector("h1");
    expect(title?.textContent).toBe("Create your Release tracker account");
    expect(panel.getAttribute("aria-labelledby")).toBe(title?.id);
    expect(input(panel, "username")?.getAttribute("autocomplete")).toBe("username");
    expect(input(panel, "password")?.getAttribute("autocomplete")).toBe("new-password");
    expect(button(panel, "Create account")?.dataset["variant"]).toBe("primary");
    expect(panel.querySelector("form + hr + button")?.textContent).toContain(
      "Create with a passkey",
    );
    expect(panel.textContent).not.toContain("An administrator approves");
    expect(signInLink(panel)).toBe("/sign-in");
  });

  it("says an administrator approves each account under the approval mode", async () => {
    const { panel } = mount(new Fake().always("state", ok({ ...OPEN, registration: "approval" })));
    await drawn(panel);
    expect(panel.textContent).toContain(
      "An administrator approves each new account. You can sign in once yours is approved.",
    );
    expect(input(panel, "password")).not.toBeNull();
  });

  it("draws no form and sends nothing while registration is off", async () => {
    const fake = new Fake().always("state", ok({ ...OPEN, registration: "off" }));
    const { panel } = mount(fake, { signInPath: "/login" });
    await drawn(panel);
    expect(emptyOf(panel)).toContain(CLOSED);
    expect(panel.querySelector("form")).toBeNull();
    expect(signInLink(panel)).toBe("/login");
    expect(fake.named("registerPassword")).toEqual([]);
  });

  it("offers the passkey alone, as the primary way, when the host mounts no password", async () => {
    const { panel } = mount(new Fake().always("state", ok(OPEN)), {
      parts: ["passkeys"],
    });
    await drawn(panel);
    expect(input(panel, "password")).toBeNull();
    expect(button(panel, "Create with a passkey")?.dataset["variant"]).toBe("primary");
  });

  it("asks for no password where only an owner has one", async () => {
    const fake = new Fake().answer("state", ok({ ...OPEN, owner_passwords_only: true }));
    const { panel } = mount(fake);
    await drawn(panel);
    expect(panel.querySelector("input[type=password]")).toBeNull();
    expect(button(panel, "Create with a passkey")?.dataset["variant"]).toBe("primary");
  });

  it("says this page cannot create an account when it has no way to offer", async () => {
    const { panel } = mount(
      new Fake().always("state", ok({ ...OPEN, passkeys: false, passkey_login: false })),
      { parts: ["passkeys"] },
    );
    await drawn(panel);
    expect(emptyOf(panel)).toContain("This page cannot create an account. Ask an administrator.");
    expect(signInLink(panel)).toBe("/sign-in");
  });

  it("says that a passkey needs the app's name when it was the one way and the page is at an IP address", async () => {
    newPage("192.168.1.20");
    const { panel } = mount(
      new Fake().always("state", ok({ ...OPEN, passkeys: false, passkey_login: false })),
      { parts: ["passkeys"] },
    );
    await drawn(panel);
    expect(emptyOf(panel)).toContain(
      "Passkeys work only when you open the app by its name, not by an IP address.",
    );
    expect(emptyOf(panel)).not.toContain("cannot create an account");
    expect(signInLink(panel)).toBe("/sign-in");
  });

  it.each([
    ["a page access sends nothing from", plainPage, ""],
    [
      "a state that says the request came over plain HTTP",
      ok({ ...OPEN, secure: false, https_origin: "https://tracker.example" }),
      "Open Release tracker over HTTPS",
    ],
  ])("draws only the HTTPS refusal for %s", async (_, state, link) => {
    const { panel } = mount(new Fake().always("state", state));
    await vi.waitFor(() => {
      expect(panel.textContent).toContain(`This app needs HTTPS.${link}`);
    });
    expect(panel.querySelector("form")).toBeNull();
  });

  it("never submits a form natively once its signal aborts", async () => {
    const { panel } = mount();
    await drawn(panel);
    life.abort();
    for (const form of formsOf(panel)) {
      expect(await submitsNatively(form)).toBe(false);
    }
  });
});

describe("mountRegister: each outcome", () => {
  it("signs the new account in with its password, keeping it with the browser", async () => {
    const { panel, fake, joined } = mount();
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(joined).toEqual(["mika"]);
    });
    expect(fake.named("registerPassword").map((c) => c.args)).toEqual([
      [{ username: "noor", password: "lantern harbour quietly" }],
    ]);
    expect(fake.named("storePasswordCredential").map((c) => c.args)).toEqual([
      ["noor", "lantern harbour quietly"],
    ]);
  });

  it("shows the recovery code a registration issued after the screen ended, and hands the host none", async () => {
    const fake = new Fake()
      .always("state", ok(OPEN))
      .answer(
        "registerPassword",
        ok({ signed_in: { ...signedIn, recovery_code: "M9XRTB4HNW6P7KQ2" } }),
      );
    const release = fake.hold("registerPassword");
    const events: object[] = [];
    const { panel } = mount(fake, { onSignedIn: (s) => events.push(s) });
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(fake.named("registerPassword")).toHaveLength(1);
    });
    life.abort();
    release();
    const shown = await dialogOf("Your recovery code");
    expect(shown.querySelector(".cp-code code")?.textContent).toBe("M9XR-TB4H-NW6P-7KQ2");
    await keepCode(shown);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toEqual([]);
  });

  it("hands the host the sign-in without the recovery code it showed", async () => {
    const fake = new Fake()
      .always("state", ok(OPEN))
      .answer(
        "registerPassword",
        ok({ signed_in: { ...signedIn, recovery_code: "M9XRTB4HNW6P7KQ2" } }),
      );
    const events: object[] = [];
    const { panel } = mount(fake, { onSignedIn: (s) => events.push(s) });
    await drawn(panel);
    await register(panel);
    await keepCode(await dialogOf("Your recovery code"));
    await vi.waitFor(() => {
      expect(events).toEqual([signedIn]);
    });
  });

  it("settles on the wait for approval, with the way back to sign-in", async () => {
    const fake = new Fake()
      .always("state", ok({ ...OPEN, registration: "approval" }))
      .answer("registerPassword", ok({ waiting_approval: true }));
    const { panel, joined } = mount(fake);
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(emptyOf(panel)).toContain(WAITING);
    });
    expect(panel.querySelector("form")).toBeNull();
    expect(signInLink(panel)).toBe("/sign-in");
    expect(joined).toEqual([]);
    expect(fake.named("storePasswordCredential")).toHaveLength(1);
    expect(document.activeElement).toBe(panel.querySelector("h1"));
    await vi.waitFor(() => {
      expect(said("polite")).toContain(WAITING);
    });
  });

  it("begins anew on the page Back brings back after the account was made", async () => {
    const fake = new Fake().always("state", ok(OPEN));
    const { panel, joined } = mount(fake);
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(joined).toHaveLength(1);
    });
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(2);
      expect(panel.getAttribute("aria-busy")).toBeNull();
    });
    await register(panel);
    await vi.waitFor(() => {
      expect(joined).toHaveLength(2);
    });
  });

  it("continues into the second factor a rule asks for, then signs in", async () => {
    const fake = new Fake().answer(
      "registerPassword",
      ok({ pending: { ticket: "t1", next: "enrol", methods: ["totp"] } }),
    );
    const { panel, joined } = mount(fake.always("state", ok(OPEN)));
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code") as HTMLInputElement, "123456");
    await userEvent.click(button(panel, "Turn on") as HTMLElement);
    await vi.waitFor(() => {
      expect(joined).toEqual(["mika"]);
    });
    expect(fake.named("pendingTOTPFinish").map((c) => c.args)).toEqual([["t1", "123456"]]);
  });

  it("settles on the wait for approval when the second factor's finish answers it", async () => {
    const fake = new Fake()
      .always("state", ok({ ...OPEN, registration: "approval" }))
      .answer(
        "registerPassword",
        ok({ pending: { ticket: "t1", next: "enrol", methods: ["totp"] } }),
      )
      .answer(
        "pendingTOTPFinish",
        ok({ waiting_approval: true, recovery_code: "WXYZ2345EFGH6789" }),
      );
    const { panel, joined } = mount(fake);
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(input(panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(panel, "code") as HTMLInputElement, "123456");
    await userEvent.click(button(panel, "Turn on") as HTMLElement);
    await keepCode(await dialogOf("Your recovery code"));
    await vi.waitFor(() => {
      expect(emptyOf(panel)).toContain(WAITING);
    });
    expect(signInLink(panel)).toBe("/sign-in");
    expect(joined).toEqual([]);
  });

  /** Registers with a password into an enrolment whose code's finish
   *  answers `refusal`. */
  async function enrolRefused(
    refusal: ReturnType<typeof refuse>,
  ): Promise<{ panel: HTMLElement; fake: Fake; joined: string[] }> {
    const fake = new Fake()
      .always("state", ok(OPEN))
      .answer(
        "registerPassword",
        ok({ pending: { ticket: "t1", next: "enrol", methods: ["totp"] } }),
      )
      .answer("pendingTOTPFinish", refusal);
    const mounted = mount(fake);
    await drawn(mounted.panel);
    await register(mounted.panel);
    await vi.waitFor(() => {
      expect(input(mounted.panel, "code")).not.toBeNull();
    });
    await userEvent.fill(input(mounted.panel, "code") as HTMLInputElement, "123456");
    await userEvent.click(button(mounted.panel, "Turn on") as HTMLElement);
    return mounted;
  }

  it("goes back to the form and marks the name when another person took it during the enrolment", async () => {
    const { panel, fake, joined } = await enrolRefused(refuse(409, "auth_username_taken"));
    await vi.waitFor(() => {
      expect(errorOf(panel, "username")).toBe("That address is taken. Choose another.");
    });
    expect(input(panel, "code")).toBeNull();
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
    expect(joined).toEqual([]);
  });

  it("goes back to the form and says so when the waiting accounts filled up during the enrolment", async () => {
    const { panel, joined } = await enrolRefused(refuse(403, "auth_registration_closed", "full"));
    await vi.waitFor(() => {
      expect(noticeOf(panel)).toBe(
        "Too many new accounts are waiting for approval. Try again later.",
      );
    });
    expect(input(panel, "code")).toBeNull();
    expect(input(panel, "username")).not.toBeNull();
    expect(joined).toEqual([]);
  });

  it("settles on the closed words when registration closed during the enrolment", async () => {
    const { panel, joined } = await enrolRefused(refuse(403, "auth_registration_closed"));
    await vi.waitFor(() => {
      expect(emptyOf(panel)).toContain(CLOSED);
    });
    expect(panel.querySelector("form")).toBeNull();
    expect(signInLink(panel)).toBe("/sign-in");
    expect(joined).toEqual([]);
  });

  it("signs the new account in with a passkey", async () => {
    const { panel, fake, joined } = mount();
    await drawn(panel);
    await withPasskey(panel);
    await vi.waitFor(() => {
      expect(joined).toEqual(["mika"]);
    });
    expect(fake.named("signUpWithPasskey").map((c) => c.args[1])).toEqual([{ username: "noor" }]);
    expect(fake.named("registerPassword")).toEqual([]);
  });

  it("shows a passkey registration's recovery code once, then the wait for approval", async () => {
    const fake = new Fake()
      .always("state", ok({ ...OPEN, registration: "approval" }))
      .answer("signUpWithPasskey", {
        kind: "answered",
        result: { waiting_approval: true, recovery_code: "M9XRTB4HNW6P7KQ2" },
      });
    const { panel, joined } = mount(fake);
    await drawn(panel);
    await withPasskey(panel);
    const shown = await dialogOf("Your recovery code");
    expect(shown.querySelector(".cp-code code")?.textContent).toBe("M9XR-TB4H-NW6P-7KQ2");
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(emptyOf(panel)).toContain(WAITING);
    });
    expect(joined).toEqual([]);
  });

  it("says nothing for a passkey prompt the person closed, and why for one that failed", async () => {
    const fake = new Fake()
      .always("state", ok(OPEN))
      .answer("signUpWithPasskey", { kind: "cancelled" }, { kind: "not-discoverable" });
    const { panel } = mount(fake);
    await drawn(panel);
    await withPasskey(panel);
    await vi.waitFor(() => {
      expect(fake.named("signUpWithPasskey")).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(noticeOf(panel)).toBe("");
    await userEvent.click(button(panel, "Create with a passkey") as HTMLElement);
    await vi.waitFor(() => {
      expect(noticeOf(panel)).toContain("That authenticator cannot keep a passkey for this app.");
    });
  });
});

describe("mountRegister: each refusal", () => {
  it("marks a taken, invalid or refused name or password on its field", async () => {
    const fake = new Fake()
      .always("state", ok(OPEN))
      .answer(
        "registerPassword",
        refuse(409, "auth_username_taken"),
        refuse(400, "auth_username_invalid", "not_an_address"),
        refuse(400, "auth_password_rejected", "common"),
      );
    const { panel } = mount(fake);
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(errorOf(panel, "username")).toBe("That address is taken. Choose another.");
    });
    await register(panel);
    await vi.waitFor(() => {
      expect(errorOf(panel, "username")).toBe("Use a mail address, such as ada@home.");
    });
    await register(panel);
    await vi.waitFor(() => {
      expect(errorOf(panel, "password")).toContain("common");
    });
  });

  it("settles on the closed words when the server refuses registration as closed", async () => {
    const fake = new Fake()
      .always("state", ok(OPEN))
      .answer("registerPassword", refuse(403, "auth_registration_closed"));
    const { panel } = mount(fake);
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(emptyOf(panel)).toContain(CLOSED);
    });
    expect(panel.querySelector("form")).toBeNull();
    expect(signInLink(panel)).toBe("/sign-in");
    expect(document.activeElement).toBe(panel.querySelector("h1"));
    await vi.waitFor(() => {
      expect(said("assertive")).toBe(CLOSED);
    });
  });

  it.each([
    [
      refuse(403, "auth_registration_closed", "full"),
      "Too many new accounts are waiting for approval. Try again later.",
    ],
    [refuse(403, "auth_sso_only"), "Use your organisation's sign-in."],
    [refuse(403, "auth_forbidden", "no_usable_method"), "no second factor this account can set up"],
    [refuse(503, "auth_breach_check_unavailable"), "The password check is not answering."],
  ])("words the refusal %o in a notice", async (refusal, words) => {
    const fake = new Fake().always("state", ok(OPEN)).answer("registerPassword", refusal);
    const { panel } = mount(fake);
    await drawn(panel);
    await register(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel).toLowerCase()).toContain(words.toLowerCase());
    });
  });

  it("words a passkey registration the server refused", async () => {
    const fake = new Fake().always("state", ok(OPEN)).answer("signUpWithPasskey", {
      kind: "failed",
      error: refuse(403, "auth_registration_closed", "full"),
    });
    const { panel } = mount(fake);
    await drawn(panel);
    await withPasskey(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)).toContain("Too many new accounts are waiting for approval.");
    });
  });

  it("words a passkey response the server could not verify", async () => {
    const fake = new Fake().always("state", ok(OPEN)).answer("signUpWithPasskey", {
      kind: "failed",
      error: refuse(400, "auth_registration_failed"),
    });
    const { panel } = mount(fake);
    await drawn(panel);
    await withPasskey(panel);
    await vi.waitFor(() => {
      expect(noticeOf(panel)).toContain("That passkey could not be checked. Try again.");
    });
  });

  it("holds the form through a rate limit's wait, then sends again", async () => {
    // The countdown's ticks alone run on fake time.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const fake = new Fake()
        .always("state", ok(OPEN))
        .answer(
          "registerPassword",
          refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
        );
      const { panel } = mount(fake);
      await drawn(panel);
      await register(panel);
      await vi.waitFor(() => {
        expect(noticeOf(panel)).toBe("Too many attempts. Try again in 0:30.");
      });
      const form = (button(panel, "Create account") as HTMLButtonElement).form as HTMLFormElement;
      form.requestSubmit();
      expect(fake.named("registerPassword")).toHaveLength(1);
      vi.advanceTimersByTime(30_000);
      expect(button(panel, "Create account")?.hasAttribute("aria-disabled")).toBe(false);
      form.requestSubmit();
      await vi.waitFor(() => {
        expect(fake.named("registerPassword")).toHaveLength(2);
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
