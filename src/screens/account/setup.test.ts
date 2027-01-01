import type { RegisterOutcome, StateResponse } from "@cplieger/access";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type { AccountAction } from "./run.js";
import { mountSetup, type SetupOptions } from "./setup.js";
import { leaveAndReturn } from "./test-helpers/cached.js";
import { keepCode } from "./test-helpers/code.js";
import {
  everyMethod,
  Fake,
  NO_STEP,
  noAnswer,
  noSSO,
  ok,
  PHONE,
  plainPage,
  refuse,
  type Refused,
  signedIn,
} from "./test-helpers/fake.js";
import { formsOf, submitsNatively } from "./test-helpers/native.js";
import { reduceMotion } from "./test-helpers/motion.js";
import { firstNotice } from "./test-helpers/notices.js";
import { newPage } from "./test-helpers/page.js";
import { dialogOf } from "./test-helpers/security.js";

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
  vi.unstubAllGlobals();
  newPage();
  life.abort();
  life = new AbortController();
  sheet.remove();
  document.documentElement.classList.remove("cp");
  document.body.replaceChildren();
});

const REFUSED =
  "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.";

const SETUP: StateResponse = { ...noSSO(everyMethod), setup_required: true };
/** The same from a visitor who needs the setup token. */
const ASKS: StateResponse = { ...SETUP, setup_token_required: true };

type Options = Partial<Omit<SetupOptions, "client">>;

function mount(
  given?: Fake,
  options: Options = {},
): { region: HTMLElement; fake: Fake; went: string[] } {
  const fake = given ?? new Fake().answer("state", ok(options.token === undefined ? SETUP : ASKS));
  const region = document.createElement("section");
  region.className = "cp-panel";
  document.body.append(region);
  const went: string[] = [];
  mountSetup(region, {
    client: fake.client,
    app: "Release tracker",
    navigate: (url) => {
      went.push(url);
    },
    signal: life.signal,
    ...options,
  });
  return { region, fake, went };
}

const drawn = (region: HTMLElement): Promise<void> =>
  vi.waitFor(() => {
    expect(region.getAttribute("aria-busy")).toBeNull();
  });

const input = (region: HTMLElement, name: string): HTMLInputElement =>
  region.querySelector<HTMLInputElement>(`input[name='${name}']`) as HTMLInputElement;

const button = (region: HTMLElement, text: string): HTMLElement =>
  [...region.querySelectorAll<HTMLElement>("button, a")].find((b) =>
    b.textContent.includes(text),
  ) as HTMLElement;

const noticeOf = (region: HTMLElement): HTMLElement | null =>
  region.querySelector<HTMLElement>("[data-part='notice'] > .cp-notice");

/** The error message under the field named `name`. */
const errorOf = (region: HTMLElement, name: string): string => {
  const field = input(region, name);
  expect(field.getAttribute("aria-invalid")).toBe("true");
  return field.closest(".cp-field")?.querySelector(".cp-field-error")?.textContent ?? "";
};

async function fillIn(region: HTMLElement, password = "lantern harbour quietly"): Promise<void> {
  await userEvent.fill(input(region, "username"), "mika");
  await userEvent.fill(input(region, "password"), password);
}

async function create(region: HTMLElement): Promise<void> {
  await fillIn(region);
  await userEvent.click(button(region, "Create account"));
}

const COMMAND = "docker exec release-tracker release-tracker admin setup-token";

const withToken = { token: { command: COMMAND } };

describe("mountSetup: the form", () => {
  it("says that a backup is back and whose things are whose then", async () => {
    const fake = new Fake().answer("state", ok({ ...SETUP, restored: true }));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(region.textContent).toContain("Set up your sign-in again, with the address you had");
    });
  });

  it("never submits a form natively once its signal aborts", async () => {
    const { region } = mount(undefined, withToken);
    await drawn(region);
    life.abort();
    for (const form of formsOf(region)) {
      expect(await submitsNatively(form)).toBe(false);
    }
  });

  it("holds the heading, the token, username and password with their help, and Create account", async () => {
    const { region } = mount(undefined, withToken);
    await drawn(region);
    const title = region.querySelector("h1");
    expect(title?.textContent).toBe("Set up Release tracker");
    expect(region.getAttribute("aria-labelledby")).toBe(title?.id);
    const order = [...region.querySelectorAll("h1, label, .cp-help, hr, button")]
      .filter((n) => n.closest(".cp-input-wrap") === null)
      .map((n) => n.textContent.trim());
    expect(order).toEqual([
      "Set up Release tracker",
      "Setup token",
      `Run this on the app's host to print it: ${COMMAND}`,
      "Email address",
      "About Email address",
      "Password",
      "15 to 128 characters. A few unrelated words make a strong one.",
      "Create account",
    ]);
    expect(input(region, "token").getAttribute("aria-describedby")).toBe(
      region.querySelector(".cp-help")?.id,
    );
    expect(region.querySelector(".cp-help code")?.textContent).toBe(COMMAND);
    const says = "You sign in with it. An address such as ada@home works too.";
    expect(region.querySelector<HTMLElement>(".cp-info")?.dataset["cpTip"]).toBe(says);
    const described = input(region, "username").getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(says);
    expect(input(region, "password").getAttribute("autocomplete")).toBe("new-password");
    expect(input(region, "password").hasAttribute("minlength")).toBe(false);
    expect(input(region, "password").hasAttribute("maxlength")).toBe(false);
    expect(button(region, "Create account").dataset["variant"]).toBe("primary");
    expect(region.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("hides the token until the person shows it", async () => {
    const { region } = mount(undefined, { token: { command: COMMAND, value: "tok-1" } });
    await drawn(region);
    expect(input(region, "token").type).toBe("password");
    const reveal = region.querySelector<HTMLElement>("button[aria-label='Show setup token']");
    expect(reveal).not.toBeNull();
    await userEvent.click(reveal as HTMLElement);
    expect(input(region, "token").type).toBe("text");
    expect(input(region, "token").value).toBe("tok-1");
  });

  it("fills the token from the link's fragment, taken before the state is read", async () => {
    const fake = new Fake().answer("state", ok(ASKS));
    fake.fragment = "tok-9f2";
    const { region } = mount(fake, withToken);
    expect(fake.calls[0]?.name).toBe("takeFragmentToken");
    await drawn(region);
    expect(input(region, "token").value).toBe("tok-9f2");
  });

  it("asks for no token when the server needs none, though the app names a command and a link brought one", async () => {
    const fake = new Fake().answer("state", ok(SETUP));
    fake.fragment = "tok-9f2";
    const { region, went } = mount(fake, withToken);
    await drawn(region);
    expect(input(region, "token")).toBeNull();
    expect(region.textContent).not.toContain(COMMAND);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("setupPassword")[0]?.args[0]).toEqual({
      username: "mika",
      password: "lantern harbour quietly",
    });
  });

  it("fills a link's token on a page whose app names no command", async () => {
    const fake = new Fake().answer("state", ok(ASKS));
    fake.fragment = "tok-9f2";
    const { region } = mount(fake);
    await drawn(region);
    expect(input(region, "token").value).toBe("tok-9f2");
    expect(region.textContent).toContain(
      "The app's setup-token command, run on its host, prints it.",
    );
  });

  it("sits inside a host's step with no heading of its own", async () => {
    const { region } = mount(undefined, { heading: false });
    await drawn(region);
    expect(region.querySelector("h1, h2")).toBeNull();
    expect(region.hasAttribute("aria-labelledby")).toBe(false);
  });

  it("creates the account by password alone, and offers the passkey only after it", async () => {
    const { region, fake } = mount(undefined, { offerPasskey: () => true });
    await drawn(region);
    expect(button(region, "passkey")).toBeUndefined();
    expect(region.querySelector("hr")).toBeNull();
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    expect(fake.named("setupPassword")).toHaveLength(1);
    expect(fake.named("registerPasskey")).toHaveLength(0);
  });

  it("sends the person to sign-in once setup is done", async () => {
    const { region, went } = mount(new Fake());
    await drawn(region);
    expect(went).toEqual(["/sign-in?arrived=setup-complete"]);
    const done = vi.fn();
    const other = mount(new Fake(), { onSetupComplete: done });
    await drawn(other.region);
    expect(done).toHaveBeenCalledOnce();
  });

  it("says the app is not answering, and reads the state again on Retry", async () => {
    const fake = new Fake().answer("state", noAnswer, ok(SETUP));
    const { region } = mount(fake);
    await drawn(region);
    expect(noticeOf(region)?.textContent).toContain("The app is not answering.");
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(input(region, "username")).not.toBeNull();
    });
  });
});

describe("mountSetup: a page left and brought back", () => {
  it("begins anew with the link's token, which stood only in memory", async () => {
    const fake = new Fake().always("state", ok(ASKS));
    fake.fragment = "tok-9f2";
    const { region, went } = mount(fake, withToken);
    fake.fragment = undefined;
    await drawn(region);
    await fillIn(region);
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(2);
      expect(region.getAttribute("aria-busy")).toBeNull();
    });
    expect(input(region, "token").value).toBe("tok-9f2");
    expect(input(region, "password").value).toBe("");
    expect(location.href).not.toContain("tok-9f2");
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("setupPassword")[0]?.args[0]).toMatchObject({ token: "tok-9f2" });
  });

  it("holds the link's token no longer than it is of use", async () => {
    const fake = new Fake().always("state", ok(ASKS));
    fake.fragment = "tok-9f2";
    const { region, went } = mount(fake, withToken);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(2);
      expect(region.getAttribute("aria-busy")).toBeNull();
    });
    expect(input(region, "token").value).toBe("");
  });

  it("empties the token and the password as the page is left", async () => {
    const { region } = mount(undefined, { token: { command: COMMAND, value: "tok-1" } });
    await drawn(region);
    await fillIn(region);
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(input(region, "token").value).toBe("");
    expect(input(region, "password").value).toBe("");
    expect(input(region, "username").value).toBe("mika");
  });

  it("holds it until a second factor finished the setup, and no longer", async () => {
    const fake = new Fake().always("state", ok(ASKS)).always(
      "setupPassword",
      ok({
        pending: { ticket: "t1", next: "enrol", methods: ["passkey"] },
      }),
    );
    fake.fragment = "tok-9f2";
    const { region, went } = mount(fake, withToken);
    await drawn(region);
    await create(region);
    const step = async (text: string): Promise<HTMLElement> =>
      await vi.waitFor(() => {
        expect(button(region, text)).toBeDefined();
        return button(region, text);
      });
    await userEvent.click(await step("Start again"));
    await vi.waitFor(() => {
      expect(input(region, "token").value).toBe("tok-9f2");
    });
    await userEvent.fill(input(region, "password"), "lantern harbour quietly");
    await userEvent.click(button(region, "Create account"));
    await userEvent.click(await step("Register a passkey"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    leaveAndReturn();
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(3);
      expect(region.getAttribute("aria-busy")).toBeNull();
    });
    expect(input(region, "token").value).toBe("");
  });

  it("takes the token of a link followed on the open page", async () => {
    const fake = new Fake().always("state", ok(ASKS));
    const { region } = mount(fake, withToken);
    await drawn(region);
    fake.fragment = "tok-late";
    dispatchEvent(new HashChangeEvent("hashchange"));
    await vi.waitFor(() => {
      expect(input(region, "token").value).toBe("tok-late");
    });
  });
});

describe("mountSetup: over plain HTTP", () => {
  it("shows no form, only the way to HTTPS", async () => {
    const fake = new Fake().answer(
      "state",
      ok({ ...SETUP, secure: false, https_origin: "https://tracker.example" }),
    );
    const { region } = mount(fake);
    await drawn(region);
    expect(region.querySelector("form, input")).toBeNull();
    const empty = region.querySelector(".cp-empty");
    expect(empty?.textContent).toContain("This app needs HTTPS.");
    const link = empty?.querySelector("a") as HTMLAnchorElement;
    expect(link.textContent).toBe("Open Release tracker over HTTPS");
    expect(link.dataset["variant"]).toBe("primary");
    expect(new URL(link.href).origin).toBe("https://tracker.example");
  });

  it.each([
    ["the app named no HTTPS address", ok({ ...SETUP, secure: false })],
    ["access sends nothing from the page", plainPage],
  ])("says the sentence alone, with no Retry, when %s", async (_, state) => {
    const fake = new Fake().answer("state", state);
    const { region } = mount(fake);
    await drawn(region);
    expect(region.querySelector(".cp-empty")?.textContent).toBe("This app needs HTTPS.");
    expect(region.querySelector("a, form, input, button")).toBeNull();
  });
});

describe("mountSetup: creating the account", () => {
  it("creates it with the token, stores the password, and opens the app", async () => {
    const { region, fake, went } = mount(undefined, {
      token: { command: COMMAND, value: "tok-1" },
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("setupPassword")[0]?.args[0]).toEqual({
      token: "tok-1",
      username: "mika",
      password: "lantern harbour quietly",
    });
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual([
      "mika",
      "lantern harbour quietly",
    ]);
  });

  it("names each empty field and sends nothing", async () => {
    const { region, fake } = mount(new Fake().always("state", ok(ASKS)), withToken);
    await drawn(region);
    await userEvent.click(button(region, "Create account"));
    await vi.waitFor(() => {
      expect(errorOf(region, "token")).toBe("Enter the setup token.");
    });
    expect(errorOf(region, "username")).toBe("Enter an email address.");
    expect(errorOf(region, "password")).toBe("Enter a password.");
    expect(fake.named("setupPassword")).toHaveLength(0);
  });

  it("asks for no token once the server stopped asking while the form stood, keeping what was typed", async () => {
    const fake = new Fake().answer("state", ok(ASKS), ok(SETUP));
    const { region, went } = mount(fake, withToken);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("setupPassword").map((c) => c.args[0])).toEqual([
      { username: "mika", password: "lantern harbour quietly" },
    ]);
    expect(input(region, "token")).toBeNull();
  });

  it("hands the focus of the token's field on as the field goes", async () => {
    const fake = new Fake().answer("state", ok(ASKS), ok(SETUP));
    const release = fake.hold("setupPassword");
    const { region } = mount(fake, withToken);
    await drawn(region);
    await fillIn(region);
    input(region, "token").focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(fake.named("setupPassword")).toHaveLength(1);
    });
    expect(document.activeElement).toBe(input(region, "username"));
    release();
  });

  it("names only what is missing beside a token no longer asked for", async () => {
    const fake = new Fake().answer("state", ok(ASKS), ok(SETUP));
    const { region } = mount(fake, withToken);
    await drawn(region);
    await userEvent.fill(input(region, "username"), "mika");
    input(region, "token").focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(errorOf(region, "password")).toBe("Enter a password.");
    });
    expect(input(region, "token")).toBeNull();
    expect(input(region, "username").value).toBe("mika");
    expect(region.contains(document.activeElement)).toBe(true);
    expect(fake.named("setupPassword")).toHaveLength(0);
  });

  it("says the app is not answering when it cannot ask whether the token is still needed, and tries again on Retry", async () => {
    const fake = new Fake().answer("state", ok(ASKS), noAnswer, ok(SETUP));
    const { region, went } = mount(fake, withToken);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)?.textContent).toContain("The app is not answering.");
    });
    expect(fake.named("setupPassword")).toHaveLength(0);
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });

  it("goes to sign-in when an empty token finds the app set up meanwhile", async () => {
    const fake = new Fake().answer("state", ok(ASKS), ok(everyMethod));
    const { region, went } = mount(fake, withToken);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=setup-complete"]);
    });
    expect(fake.named("setupPassword")).toHaveLength(0);
  });

  it("brings no token field for a refusal that asks for none", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer("setupPassword", refuse(401, "auth_token_invalid"));
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).not.toBeNull();
    });
    expect(input(region, "token")).toBeNull();
    expect(input(region, "password").value).toBe("lantern harbour quietly");
  });

  it("runs each write under its action name", async () => {
    const names: AccountAction[] = [];
    const { region } = mount(undefined, {
      run: (name, work) => {
        names.push(name);
        return work();
      },
      onDone: () => undefined,
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(names).toEqual(["auth.setup"]);
    });
  });

  const fieldCases: readonly [string, Refused, string, string][] = [
    [
      "a missing token",
      refuse(400, "auth_setup_token_required"),
      "token",
      "Enter the setup token.",
    ],
    [
      "a token that does not work",
      refuse(401, "auth_token_invalid"),
      "token",
      "That setup token does not work. Make a new one with the setup-token command.",
    ],
    [
      "a username with a character that cannot be used",
      refuse(400, "auth_username_invalid", "disallowed_character"),
      "username",
      "This address contains a character that cannot be used.",
    ],
    [
      "a common password",
      refuse(400, "auth_password_rejected", "common"),
      "password",
      "That password is too common. Choose another.",
    ],
    [
      "a breached password",
      refuse(400, "auth_password_rejected", "breached"),
      "password",
      "That password has appeared in a data breach. Choose another.",
    ],
    [
      "a password holding the username",
      refuse(400, "auth_password_rejected", "contains_username"),
      "password",
      "Leave your email address out of the password.",
    ],
    [
      "a short password, with access's own bounds before the state sends them",
      refuse(400, "auth_password_rejected", "too_short"),
      "password",
      "Use 15 to 128 characters.",
    ],
  ];
  for (const [what, answer, name, words] of fieldCases) {
    it(`shows ${what} on its field and keeps every value`, async () => {
      const fake = new Fake().answer("state", ok(ASKS)).answer("setupPassword", answer);
      const { region } = mount(fake, { token: { command: COMMAND, value: "tok-1" } });
      await drawn(region);
      await create(region);
      await vi.waitFor(() => {
        expect(errorOf(region, name)).toBe(words);
      });
      expect(input(region, "token").value).toBe("tok-1");
      expect(input(region, "username").value).toBe("mika");
      expect(input(region, "password").value).toBe("lantern harbour quietly");
    });
  }

  it("asks for the token once the server does, as when it found a copy of the app meanwhile, keeping what was typed", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP), ok(ASKS))
      .answer("setupPassword", refuse(401, "auth_setup_token_required"));
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(errorOf(region, "token")).toBe("Enter the setup token.");
    });
    expect([...region.querySelectorAll("form input")].map((i) => i.getAttribute("name"))).toEqual([
      "token",
      "username",
      "password",
    ]);
    expect(fake.named("state")).toHaveLength(2);
    expect(input(region, "username").value).toBe("mika");
    expect(input(region, "password").value).toBe("lantern harbour quietly");
    await userEvent.fill(input(region, "token"), " tok-1 ");
    expect(input(region, "token").hasAttribute("aria-invalid")).toBe(false);
    await userEvent.click(button(region, "Create account"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("setupPassword")[1]?.args[0]).toEqual({
      token: "tok-1",
      username: "mika",
      password: "lantern harbour quietly",
    });
  });

  it("goes to sign-in when the state read for the token says somebody set the app up", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP), ok(everyMethod))
      .answer("setupPassword", refuse(401, "auth_setup_token_required"));
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=setup-complete"]);
    });
    expect(input(region, "token")).toBeNull();
  });

  it("asks for the token when the state cannot be read again", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP), noAnswer)
      .answer("setupPassword", refuse(401, "auth_setup_token_required"));
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(errorOf(region, "token")).toBe("Enter the setup token.");
    });
  });

  it("names the whole command at every address, and says a missing token the same way", async () => {
    const fake = new Fake()
      .answer("state", ok(ASKS))
      .answer("setupPassword", refuse(400, "auth_setup_token_required"));
    const { region } = mount(fake, withToken);
    await drawn(region);
    const help = region.querySelector(".cp-help");
    expect(help?.textContent).toBe(`Run this on the app's host to print it: ${COMMAND}`);
    expect(help?.querySelector("code")?.textContent).toBe(COMMAND);
    expect(help?.textContent).not.toContain(location.hostname);
    await userEvent.fill(input(region, "token"), "tok-1");
    await create(region);
    await vi.waitFor(() => {
      expect(errorOf(region, "token")).toBe("Enter the setup token.");
    });
  });

  const noticeCases: readonly [string, Refused, string, string][] = [
    [
      "the breach check not answering",
      refuse(503, "auth_breach_check_unavailable"),
      "warning",
      "The password check is not answering. Try again in a moment. Your password can stay as it is.",
    ],
    [
      "no second factor the account could set up",
      refuse(403, "auth_forbidden", "no_usable_method"),
      "danger",
      "This app allows no second factor this account can set up. Ask an administrator.",
    ],
  ];
  for (const [what, answer, tone, words] of noticeCases) {
    it(`says ${what}`, async () => {
      const fake = new Fake().answer("state", ok(SETUP)).answer("setupPassword", answer);
      const { region } = mount(fake);
      await drawn(region);
      await create(region);
      await vi.waitFor(() => {
        expect(noticeOf(region)?.querySelector("[data-part='body']")?.textContent).toBe(words);
      });
      expect(noticeOf(region)?.dataset["tone"]).toBe(tone);
    });
  }

  it("goes to sign-in when another tab finished setup meanwhile", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP))
      .answer("setupPassword", refuse(409, "auth_setup_complete"));
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=setup-complete"]);
    });
  });

  it("offers Retry on a failure with no field, which sends the same values again", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("setupPassword", noAnswer);
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)?.textContent).toContain("The app is not answering.");
    });
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("setupPassword")).toHaveLength(2);
  });

  it("words a body access could not read, sent as the field held it", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP))
      .answer("setupPassword", refuse(400, "bad_body", "malformed_json"));
    const { region } = mount(fake);
    await drawn(region);
    await userEvent.fill(input(region, "username"), "mika");
    input(region, "password").value = "lantern harbour quietly\udc00";
    await userEvent.click(button(region, "Create account"));
    await vi.waitFor(() => {
      expect(noticeOf(region)?.textContent).toContain(
        "The app could not read what was sent. Check for unusual characters, then try again.",
      );
    });
    expect(JSON.stringify(fake.named("setupPassword")[0]?.args[0])).toContain(
      String.raw`"password":"lantern harbour quietly\udc00"`,
    );
  });

  it("holds the buttons through a rate limit's wait", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP))
      .answer("setupPassword", refuse(429, "rate_limited", undefined, { "Retry-After": "42" }));
    const { region } = mount(fake);
    await drawn(region);
    const first = firstNotice(region);
    await create(region);
    expect(await first).toBe("Too many attempts. Try again in 0:42.");
    expect(button(region, "Create account").getAttribute("aria-disabled")).toBe("true");
    // A held button stays pressable, so the press goes past the browser's
    // own disabled checks to the screen's.
    (region.querySelector("form") as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.named("setupPassword")).toHaveLength(1);
  });

  it("draws the HTTPS state when the transport changed under the form", async () => {
    const fake = new Fake()
      .answer(
        "state",
        ok(SETUP),
        ok({
          ...SETUP,
          secure: false,
        }),
      )
      .answer("setupPassword", refuse(403, "auth_https_required"));
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty")?.textContent).toContain("This app needs HTTPS.");
    });
  });

  it("draws the newest state when two re-reads answer out of order", async () => {
    const late = Promise.withResolvers<unknown>();
    let readsAtResend = 0;
    const fake = new Fake()
      .answer(
        "state",
        ok(SETUP),
        () => late.promise,
        ok({
          ...SETUP,
          secure: false,
        }),
      )
      .answer(
        "setupPassword",
        () => {
          // The re-read's skeleton replaces the form 150 ms in, so the second
          // submit goes in a timer queued before that one, which waits for it
          // (https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers),
          // and in a task: a submit made while the first one's event fires is dropped.
          setTimeout(() => {
            readsAtResend = fake.named("state").length;
            input(region, "password").value = "lantern harbour quietly";
            (region.querySelector("form") as HTMLFormElement).requestSubmit();
          }, 0);
          return NO_STEP;
        },
        NO_STEP,
      );
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty")?.textContent).toContain("This app needs HTTPS.");
    });
    expect([readsAtResend, fake.named("state").length]).toEqual([2, 3]);
    late.resolve(ok(SETUP));
    // The older read settles on microtasks; a task tick lets it draw.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(region.querySelector(".cp-empty")?.textContent).toContain("This app needs HTTPS.");
    expect(region.querySelector("form")).toBeNull();
  });
});

describe("mountSetup: the passkey offer", () => {
  const offering = { offerPasskey: () => true };

  it("asks the host's gate once, then offers Add a passkey and Skip in the same region", async () => {
    const gate = vi.fn(() => true);
    const { region, went } = mount(undefined, { offerPasskey: gate });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    expect(gate).toHaveBeenCalledOnce();
    expect(region.querySelector("form")).toBeNull();
    expect(region.querySelector("h1")?.textContent).toBe("Set up Release tracker");
    expect(noticeOf(region)?.textContent).toBe("Your account is ready.");
    expect(button(region, "Add a passkey").dataset["variant"]).toBe("primary");
    expect(document.activeElement).toBe(button(region, "Add a passkey"));
    expect(went).toEqual([]);
    await userEvent.click(button(region, "Skip"));
    expect(went).toEqual(["/"]);
  });

  it.each([
    ["rejects", () => Promise.reject(new Error("gate down"))],
    [
      "throws",
      (): boolean => {
        throw new Error("gate down");
      },
    ],
  ])("goes straight on when the gate %s", async (_, offerPasskey) => {
    const { region, went } = mount(undefined, { offerPasskey });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });

  it("goes straight on when the gate says no", async () => {
    const { region, went } = mount(undefined, { offerPasskey: () => Promise.resolve(false) });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });

  it("registers the passkey under its action name, then goes on", async () => {
    const names: AccountAction[] = [];
    const { region, fake, went } = mount(undefined, {
      ...offering,
      run: (name, work) => {
        names.push(name);
        return work();
      },
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    await userEvent.click(button(region, "Add a passkey"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("registerPasskey")).toHaveLength(1);
    expect(names).toEqual(["auth.setup", "auth.passkey_add"]);
  });

  it("registers no second passkey when Add a passkey is pressed again as the screen goes on", async () => {
    const { region, fake, went } = mount(undefined, offering);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    const add = button(region, "Add a passkey");
    await userEvent.click(add);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    add.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.named("registerPasskey")).toHaveLength(1);
    expect(went).toEqual(["/"]);
  });

  const outcomes: readonly [string, RegisterOutcome, string][] = [
    [
      "a refused origin, keeping Skip",
      { kind: "failed", error: refuse(403, "auth_origin_refused") },
      "Passkeys do not work at this address. Open the app at its usual address, or ask its admin to check its public URL.",
    ],
    ["a passkey already there", { kind: "duplicate" }, "That passkey is already on your account."],
    [
      "an authenticator that keeps no passkey",
      { kind: "not-discoverable" },
      "That authenticator cannot keep a passkey for this app. Try another one.",
    ],
    [
      "a server failure",
      { kind: "failed", error: refuse(503, "accounts_unavailable") },
      "Sign-in is unavailable right now. Try again in a few seconds.",
    ],
  ];
  for (const [what, outcome, words] of outcomes) {
    it(`shows ${what}`, async () => {
      const fake = new Fake().answer("state", ok(SETUP)).answer("registerPasskey", outcome);
      const { region, went } = mount(fake, offering);
      await drawn(region);
      await create(region);
      await vi.waitFor(() => {
        expect(button(region, "Add a passkey")).toBeDefined();
      });
      await userEvent.click(button(region, "Add a passkey"));
      await vi.waitFor(() => {
        expect(noticeOf(region)?.textContent).toBe(words);
      });
      expect(went).toEqual([]);
      expect(button(region, "Skip")).toBeDefined();
    });
  }
});

/** Checks "I saved my recovery code" in the open recovery-code dialog and
 *  presses Continue, answering the code it showed. */
async function savedCode(): Promise<string | null | undefined> {
  const shown = await dialogOf("Your recovery code");
  const code = shown.querySelector(".cp-code code")?.textContent;
  await keepCode(shown);
  return code;
}

describe("mountSetup: the recovery code after the passkey offer", () => {
  it("says to skip a passkey whose offer stood open too long, and offers it no more", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("registerPasskey", {
      kind: "failed",
      error: refuse(403, "auth_recent_auth_required"),
    });
    const { region } = mount(fake, { offerPasskey: () => true });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    await userEvent.click(button(region, "Add a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(region)?.textContent).toBe(
        "Too much time has passed to add it here. Choose Skip, then add a passkey in your account.",
      );
    });
    expect(button(region, "Add a passkey")).toBeUndefined();
    expect(document.activeElement).toBe(button(region, "Skip"));
  });

  it("shows the code the passkey issued once, then goes on", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("registerPasskey", {
      kind: "registered",
      passkey: PHONE,
      recovery_code: "M9XRTB4HNW6P7KQ2",
    });
    const { region, went } = mount(fake, { offerPasskey: () => true });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    await userEvent.click(button(region, "Add a passkey"));
    await dialogOf("Your recovery code");
    expect(went).toEqual([]);
    expect(await savedCode()).toBe("M9XR-TB4H-NW6P-7KQ2");
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
  });
});

describe("mountSetup: the passkey offer, skipped", () => {
  it("goes on once when a passkey answers after Skip, still showing its recovery code", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("registerPasskey", {
      kind: "registered",
      passkey: PHONE,
      recovery_code: "M9XRTB4HNW6P7KQ2",
    });
    const release = fake.hold("registerPasskey");
    let done = 0;
    const { region } = mount(fake, {
      offerPasskey: () => true,
      onDone: () => {
        done += 1;
      },
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    await userEvent.click(button(region, "Add a passkey"));
    // Pressed at once: Add a passkey's busy words move Skip under a pointer.
    button(region, "Skip").click();
    expect(done).toBe(1);
    release();
    expect(await savedCode()).toBe("M9XR-TB4H-NW6P-7KQ2");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(done).toBe(1);
  });

  it("says nothing of a passkey that failed after Skip", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("registerPasskey", {
      kind: "failed",
      error: refuse(400, "auth_registration_failed"),
    });
    const release = fake.hold("registerPasskey");
    let done = 0;
    const { region } = mount(fake, {
      offerPasskey: () => true,
      onDone: () => {
        done += 1;
      },
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    await userEvent.click(button(region, "Add a passkey"));
    // Pressed at once: Add a passkey's busy words move Skip under a pointer.
    button(region, "Skip").click();
    expect(done).toBe(1);
    release();
    // Past the 400 ms a confirm cycle's shown busy state holds an answer.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(noticeOf(region)?.textContent ?? "").not.toContain("passkey");
    expect(done).toBe(1);
  });
});

describe("mountSetup: a second factor first", () => {
  const enrol = ok({
    pending: { ticket: "t1", next: "enrol", methods: ["totp", "passkey"] },
  } as const);

  it("continues into the sign-in's own enrolment, and keeps the password once it finishes", async () => {
    const names: AccountAction[] = [];
    const fake = new Fake()
      .answer("state", ok(SETUP))
      .answer("setupPassword", enrol)
      .answer("pendingTOTPBegin", ok({ uri: "otpauth://totp/x?secret=JBSWY3DP", text: "JBSWY3DP" }))
      .answer(
        "pendingTOTPFinish",
        ok({ signed_in: { ...signedIn, recovery_code: "WXYZ2345EFGH6789" } }),
      );
    const { region, went } = mount(fake, {
      offerPasskey: () => true,
      run: (name, work) => {
        names.push(name);
        return work();
      },
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(region.querySelector("h2")?.textContent).toBe("Set up a second factor");
    });
    expect(region.querySelector("h1")?.textContent).toBe("Set up Release tracker");
    expect(button(region, "Register a passkey")).toBeDefined();
    await vi.waitFor(() => {
      expect(region.querySelector("svg.cp-qr")).not.toBeNull();
    });
    expect(fake.named("pendingTOTPBegin")[0]?.args).toEqual([{ ticket: "t1" }]);
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
    await userEvent.fill(input(region, "code"), "123456");
    await userEvent.click(button(region, "Turn on"));
    expect(await savedCode()).toBe("WXYZ-2345-EFGH-6789");
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("pendingTOTPFinish")[0]?.args).toEqual(["t1", "123456"]);
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual([
      "mika",
      "lantern harbour quietly",
    ]);
    expect(button(region, "Add a passkey")).toBeUndefined();
    expect(names).toEqual(["auth.setup", "auth.enrol_totp", "auth.enrol_totp"]);
  });

  it("sends nothing from the code once a passkey finished the enrolment", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("setupPassword", enrol);
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(input(region, "code")).not.toBeNull();
    });
    await userEvent.click(button(region, "Register a passkey"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    await userEvent.fill(input(region, "code"), "123456");
    await userEvent.click(button(region, "Turn on"));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fake.named("pendingTOTPFinish")).toHaveLength(0);
    expect(went).toEqual(["/"]);
  });

  it("hands on once when the code answers after a passkey finished the enrolment", async () => {
    const fake = new Fake().answer("state", ok(SETUP)).answer("setupPassword", enrol);
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(input(region, "code")).not.toBeNull();
    });
    const release = fake.hold("pendingTOTPFinish");
    await userEvent.fill(input(region, "code"), "123456");
    await userEvent.click(button(region, "Turn on"));
    // Pressed at once: Turn on's busy words can move it under a pointer.
    button(region, "Register a passkey").click();
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    release();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fake.named("pendingTOTPFinish")).toHaveLength(1);
    expect(went).toEqual(["/"]);
  });

  it("goes back to the form with the token when the person starts again", async () => {
    const fake = new Fake().always("state", ok(ASKS)).answer("setupPassword", enrol);
    const { region } = mount(fake, { token: { command: COMMAND, value: "tok-1" } });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Start again")).toBeDefined();
    });
    await userEvent.click(button(region, "Start again"));
    await vi.waitFor(() => {
      expect(input(region, "token").value).toBe("tok-1");
    });
    expect(input(region, "username").value).toBe("mika");
    expect(input(region, "password")).not.toBeNull();
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
  });

  it("takes the sign-in an enrolment completed after the person started again", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer(
        "setupPassword",
        ok({ pending: { ticket: "t1", next: "enrol", methods: ["passkey"] } }),
      )
      .answer("pendingPasskey", { kind: "answered", result: { signed_in: signedIn } });
    const release = fake.hold("pendingPasskey");
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    const register = await vi.waitFor(() => {
      const b = button(region, "Register a passkey");
      expect(b).toBeDefined();
      return b;
    });
    await userEvent.click(register);
    await userEvent.click(button(region, "Start again"));
    await vi.waitFor(() => {
      expect(input(region, "password")).not.toBeNull();
    });
    expect(went).toEqual([]);
    release();
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual([
      "mika",
      "lantern harbour quietly",
    ]);
    // Handed on once: the form drawn again sends nothing.
    await create(region);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fake.named("setupPassword")).toHaveLength(1);
    expect(went).toEqual(["/"]);
  });

  it("shows no failure of the authenticator key's read once the person started again", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer("setupPassword", enrol)
      .answer("pendingTOTPBegin", refuse(503, "accounts_unavailable"));
    const release = fake.hold("pendingTOTPBegin");
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Start again")).toBeDefined();
    });
    await userEvent.click(button(region, "Start again"));
    await vi.waitFor(() => {
      expect(input(region, "password")).not.toBeNull();
    });
    const password = input(region, "password");
    release();
    // Past the 400 ms a confirm cycle's shown busy state holds an answer.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(noticeOf(region)).toBeNull();
    expect(input(region, "password")).toBe(password);
  });

  it("says over the form that the setup timed out when the ticket lapsed", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer("setupPassword", enrol)
      .answer("pendingTOTPBegin", refuse(401, "auth_token_invalid"));
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)?.textContent).toBe("This sign-in timed out. Start again.");
    });
    expect(input(region, "password")).not.toBeNull();
  });

  const tokenFinishes: readonly [
    string,
    (fake: Fake) => Fake,
    (region: HTMLElement) => Promise<void>,
  ][] = [
    [
      "the authenticator code's finish",
      (fake) =>
        fake
          .answer(
            "pendingTOTPBegin",
            ok({ uri: "otpauth://totp/x?secret=JBSWY3DP", text: "JBSWY3DP" }),
          )
          .answer("pendingTOTPFinish", refuse(401, "auth_setup_token_required")),
      async (region) => {
        await vi.waitFor(() => {
          expect(input(region, "code")).not.toBeNull();
        });
        await userEvent.fill(input(region, "code"), "123456");
        await userEvent.click(button(region, "Turn on"));
      },
    ],
    [
      "the passkey's finish",
      (fake) =>
        fake.answer("pendingPasskey", {
          kind: "failed",
          error: refuse(401, "auth_setup_token_required"),
        }),
      async (region) => {
        const register = await vi.waitFor(() => {
          const b = button(region, "Register a passkey");
          expect(b).toBeDefined();
          return b;
        });
        await userEvent.click(register);
      },
    ],
  ];
  for (const [what, answers, finish] of tokenFinishes) {
    it(`goes back to the form and asks for the token when ${what} needs one`, async () => {
      const fake = answers(new Fake().always("state", ok(SETUP)).answer("setupPassword", enrol));
      const { region, went } = mount(fake, { token: { command: COMMAND, value: "tok-1" } });
      await drawn(region);
      await create(region);
      await finish(region);
      await vi.waitFor(() => {
        expect(errorOf(region, "token")).toBe("Enter the setup token.");
      });
      expect(input(region, "token").value).toBe("tok-1");
      expect(input(region, "password")).not.toBeNull();
      expect(input(region, "code")).toBeNull();
      expect(button(region, "Register a passkey")).toBeUndefined();
      expect(fake.named("storePasswordCredential")).toHaveLength(0);
      expect(went).toEqual([]);
    });

    it(`keeps the token the person typed when ${what} needs one`, async () => {
      const fake = answers(new Fake().always("state", ok(ASKS)).answer("setupPassword", enrol));
      const { region } = mount(fake, { token: { command: COMMAND, value: "tok-1" } });
      await drawn(region);
      await userEvent.fill(input(region, "token"), "tok-typed");
      await create(region);
      await finish(region);
      await vi.waitFor(() => {
        expect(errorOf(region, "token")).toBe("Enter the setup token.");
      });
      expect(input(region, "token").value).toBe("tok-typed");
    });

    it(`asks for the token when ${what} needs one and the app named no command`, async () => {
      const fake = answers(new Fake().always("state", ok(SETUP)).answer("setupPassword", enrol));
      const { region, went } = mount(fake);
      await drawn(region);
      await create(region);
      await finish(region);
      await vi.waitFor(() => {
        expect(errorOf(region, "token")).toBe("Enter the setup token.");
      });
      expect(input(region, "password")).not.toBeNull();
      expect(input(region, "code")).toBeNull();
      expect(went).toEqual([]);
    });
  }

  it("goes to sign-in when another tab finished setup during the enrolment", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer("setupPassword", enrol)
      .answer("pendingTOTPBegin", ok({ uri: "otpauth://totp/x?secret=JBSWY3DP", text: "JBSWY3DP" }))
      .answer("pendingTOTPFinish", refuse(409, "auth_setup_complete"));
    const { region, went } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(input(region, "code")).not.toBeNull();
    });
    await userEvent.fill(input(region, "code"), "123456");
    await userEvent.click(button(region, "Turn on"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=setup-complete"]);
    });
    expect(fake.named("storePasswordCredential")).toHaveLength(0);
  });

  it("leaves no step behind when the read after a lapsed ticket is refused, and Retry says why", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer("setupPassword", enrol)
      .answer("pendingTOTPBegin", ok({ uri: "otpauth://totp/x?secret=JBSWY3DP", text: "JBSWY3DP" }))
      .answer("pendingTOTPFinish", refuse(401, "auth_token_invalid"));
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(input(region, "code")).not.toBeNull();
    });
    fake.answer("state", refuse(503, "accounts_unavailable"));
    await userEvent.fill(input(region, "code"), "123456");
    await userEvent.click(button(region, "Turn on"));
    await vi.waitFor(() => {
      expect(button(region, "Retry")).toBeDefined();
    });
    expect(input(region, "code")).toBeNull();
    expect(button(region, "Register a passkey")).toBeUndefined();
    expect(button(region, "Start again")).toBeUndefined();
    expect(noticeOf(region)?.querySelector("[data-part='body']")?.textContent).toBe(
      "This sign-in timed out. Start again. Sign-in is unavailable right now. Try again in a few seconds.",
    );
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(input(region, "password")).not.toBeNull();
    });
    expect(noticeOf(region)?.textContent).toBe("This sign-in timed out. Start again.");
  });
});

describe("mountSetup: the password's bounds", () => {
  const bounded = ok({ ...SETUP, password_length: { min: 12, max: 64 } });

  it("words the limit from the app's state, and sends only a password inside it", async () => {
    const fake = new Fake().answer("state", bounded);
    const { region } = mount(fake);
    await drawn(region);
    const help = document.getElementById(
      input(region, "password").getAttribute("aria-describedby") ?? "",
    );
    expect(help?.textContent).toBe("12 to 64 characters. A few unrelated words make a strong one.");
    // Eleven characters, 22 code units: access counts characters.
    await fillIn(region, "🔑".repeat(11));
    await userEvent.click(button(region, "Create account"));
    expect(errorOf(region, "password")).toBe("Use 12 to 64 characters.");
    await fillIn(region, "x".repeat(65));
    await userEvent.click(button(region, "Create account"));
    expect(errorOf(region, "password")).toBe("Use 12 to 64 characters.");
    expect(fake.named("setupPassword")).toHaveLength(0);
    // Twelve characters once composed, as access normalises it.
    const composed = "e\u0301".repeat(12);
    await fillIn(region, composed);
    await userEvent.click(button(region, "Create account"));
    await vi.waitFor(() => {
      expect(fake.named("setupPassword")).toHaveLength(1);
    });
    expect(fake.named("setupPassword")[0]?.args[0]).toMatchObject({ password: composed });
  });

  it("words the server's length refusal with the state's bounds", async () => {
    const fake = new Fake()
      .answer("state", bounded)
      .answer("setupPassword", refuse(400, "auth_password_rejected", "too_short"));
    const { region } = mount(fake);
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(errorOf(region, "password")).toBe("Use 12 to 64 characters.");
    });
  });

  it("marks a password outside the bounds once the person leaves the field", async () => {
    const { region } = mount();
    await drawn(region);
    await userEvent.fill(input(region, "password"), "short");
    await userEvent.tab();
    expect(errorOf(region, "password")).toBe("Use 15 to 128 characters.");
    await userEvent.type(input(region, "password"), " and longer now");
    expect(input(region, "password").getAttribute("aria-invalid")).not.toBe("true");
  });
});

describe("mountSetup: once one way made the account", () => {
  const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 600));
  const counted = (): { done: number[]; options: Options } => {
    const done = [0, 0];
    return {
      done,
      options: {
        onDone: () => {
          done[0] = (done[0] ?? 0) + 1;
        },
        onSetupComplete: () => {
          done[1] = (done[1] ?? 0) + 1;
        },
      },
    };
  };

  it("adds no passkey once Skip handed on", async () => {
    const { done, options } = counted();
    const { region, fake } = mount(undefined, { ...options, offerPasskey: () => true });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(button(region, "Add a passkey")).toBeDefined();
    });
    const add = button(region, "Add a passkey");
    button(region, "Skip").click();
    expect(done).toEqual([1, 0]);
    add.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.named("registerPasskey")).toHaveLength(0);
    expect(done).toEqual([1, 0]);
  });

  it("sends nothing from the form drawn again while the browser keeps the password", async () => {
    const fake = new Fake()
      .always("state", ok(SETUP))
      .answer(
        "setupPassword",
        ok({ pending: { ticket: "t1", next: "enrol", methods: ["passkey"] } }),
      );
    const releaseEnrol = fake.hold("pendingPasskey");
    const { done, options } = counted();
    const { region } = mount(fake, options);
    await drawn(region);
    await create(region);
    await userEvent.click(button(region, "Register a passkey"));
    await userEvent.click(button(region, "Start again"));
    await vi.waitFor(() => {
      expect(input(region, "password")).not.toBeNull();
    });
    const releaseStore = fake.hold("storePasswordCredential");
    releaseEnrol();
    await later();
    expect(done).toEqual([0, 0]);
    await create(region);
    await later();
    expect(fake.named("setupPassword")).toHaveLength(1);
    releaseStore();
    await vi.waitFor(() => {
      expect(done).toEqual([1, 0]);
    });
  });
});

describe("mountSetup: the mounted parts", () => {
  it("draws no form and says so without the password part, whatever passkeys allow", async () => {
    for (const parts of [["profile"], ["passkeys"]] as const) {
      const { region } = mount(undefined, { parts });
      await drawn(region);
      expect(region.querySelector("form")).toBeNull();
      expect(button(region, "passkey")).toBeUndefined();
      expect(noticeOf(region)?.textContent).toBe(
        "This page cannot create the first account. Ask the app's admin.",
      );
      region.remove();
    }
  });

  it("offers no passkey after a password setup without the passkeys part", async () => {
    const { region, went } = mount(undefined, {
      parts: ["password"],
      offerPasskey: () => true,
    });
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(button(region, "Add a passkey")).toBeUndefined();
  });
});

describe("mountSetup: a page that cannot run a passkey", () => {
  it("goes straight on past the offer in a browser with no passkeys", async () => {
    const offer = vi.fn(() => true);
    const { region, went } = mount(
      new Fake()
        .answer("state", ok(SETUP))
        .answer("passkeySupport", { webauthn: false, conditional: false }),
      { offerPasskey: offer },
    );
    await drawn(region);
    await create(region);
    await vi.waitFor(() => {
      expect(went).toEqual(["/"]);
    });
    expect(button(region, "Add a passkey")).toBeUndefined();
    expect(offer).not.toHaveBeenCalled();
  });

  it("drops Add a passkey from the offer once the browser refuses it, keeping Skip", async () => {
    const fake = new Fake()
      .answer("state", ok(SETUP))
      .answer("registerPasskey", { kind: "failed", error: "SecurityError" });
    const { region, went } = mount(fake, { offerPasskey: () => true });
    await drawn(region);
    await create(region);
    await userEvent.click(await vi.waitFor(() => button(region, "Add a passkey")));
    await vi.waitFor(() => {
      expect(noticeOf(region)?.textContent).toBe(REFUSED);
    });
    expect(button(region, "Add a passkey")).toBeUndefined();
    expect(region.textContent).not.toContain("Add a passkey to sign in");
    expect(document.activeElement).toBe(button(region, "Skip"));
    await userEvent.click(button(region, "Skip"));
    expect(went).toEqual(["/"]);
  });
});
