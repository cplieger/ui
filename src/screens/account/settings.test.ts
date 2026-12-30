import type { Readiness, Settled, SSOMode, StateResponse } from "@cplieger/access";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import {
  counting,
  everyMethod,
  Fake,
  meWith,
  MIKA,
  noAnswer,
  noSSO,
  ok,
  refuse,
} from "./test-helpers/fake.js";
import { formsOf, submitsNatively } from "./test-helpers/native.js";
import { button, dialogOf, noticeOf, useScreen } from "./test-helpers/security.js";
import type { AccountAction, Runner } from "./run.js";
import { mountAccessSettings } from "./settings.js";
import { nextTask } from "./test-helpers/task.js";
import { defaultAccountWords } from "./words.js";

useScreen();

const NONE: Readiness = {
  locked_out: 0,
  methods_made_dormant: 0,
  methods_restored: 0,
  temporary_passwords_withdrawn: 0,
};

/** The state of an app under `sso`. */
const stateUnder = (sso: SSOMode): Settled<StateResponse> => ok({ ...everyMethod, sso });

/** An owner of a multi-user app, over HTTPS, under `sso`. */
const owned = (sso: SSOMode = "alongside"): Fake =>
  new Fake()
    .always("state", stateUnder(sso))
    .always("me", ok(meWith({}, { owner: true, single_user: false })));

/** `owned`, with a state that names no provider, under "for_linked". */
const unnamed = (): Fake =>
  owned().always("state", ok({ ...noSSO(everyMethod), sso: "for_linked" }));

const MULTI_FACTOR_UNSET =
  "Single sign-on is off: the app requires a second factor, and its settings name no multi-factor claim from the identity provider. Set that claim, or turn off Require a second factor.";

function mount(
  fake: Fake,
  signal?: AbortSignal,
  runner?: Runner,
): {
  readonly region: HTMLElement;
  readonly ran: AccountAction[];
  readonly refresh: () => Promise<void>;
} {
  const region = document.createElement("div");
  document.body.append(region);
  const ran: AccountAction[] = [];
  const screen = mountAccessSettings(region, {
    client: fake.client,
    app: "Release tracker",
    run:
      runner ??
      ((name, work) => {
        ran.push(name);
        return work();
      }),
    navigate: () => undefined,
    ...(signal === undefined ? {} : { signal }),
  });
  return { region, ran, refresh: () => screen.refresh() };
}

const radios = (region: HTMLElement): Promise<HTMLInputElement[]> =>
  vi.waitFor(() => {
    const found = [...region.querySelectorAll<HTMLInputElement>("input[type='radio']")];
    expect(found).toHaveLength(3);
    return found;
  });

/** Chooses the mode worded `text`. */
async function choose(region: HTMLElement, text: string): Promise<void> {
  const label = [...region.querySelectorAll<HTMLLabelElement>("label.cp-list-row")].find((l) =>
    l.textContent.startsWith(text),
  );
  expect(label, text).toBeDefined();
  await userEvent.click(label!.querySelector("input")!);
}

const readinessOf = (region: HTMLElement): string =>
  region.querySelector("[data-part='readiness'] .cp-notice [data-part='body']")?.textContent ?? "";

const applyOf = (region: HTMLElement): HTMLButtonElement =>
  region.querySelector<HTMLButtonElement>("button[type='submit']")!;

describe("mountAccessSettings: a permission taken away meanwhile", () => {
  const NONE_LEFT = ok(meWith({}, { user: { ...MIKA, rights: [] } }));
  const GONE = "You do not have the permission to do this. Ask an admin.";
  const why = (region: HTMLElement): string =>
    region.querySelector("[data-part='notice'] .cp-notice [data-part='body']")?.textContent ?? "";

  it.each([
    ["a check", "and the account says so", NONE_LEFT],
    ["a change", "and the account says so", NONE_LEFT],
    ["a check", "though nothing answers after it", noAnswer],
    ["a change", "though nothing answers after it", noAnswer],
  ])("takes the choices away on %s, keeping why, %s", async (what, _, after) => {
    const fake = owned();
    const { region } = mount(fake);
    await radios(region);
    if (what === "a check") {
      fake.always("adminSSOReadiness", refuse(403, "auth_right_required"));
    } else {
      fake.always("adminApplySSO", refuse(403, "auth_right_required"));
    }
    fake.always("me", after);
    await choose(region, "Single sign-on only");
    if (what === "a change") {
      await vi.waitFor(() => {
        expect(applyOf(region).hidden).toBe(false);
      });
      await userEvent.click(applyOf(region));
    }
    await vi.waitFor(() => {
      expect(region.querySelector("form")).toBeNull();
    });
    expect(why(region)).toBe(GONE);
    expect(region.querySelector("input, button")).toBeNull();
    expect(document.activeElement).toBe(region.querySelector("h2"));
  });
});

it("takes the choices away when the check of a mode that is off says the permission is gone", async () => {
  const fake = unnamed().always("adminSSOReadiness", refuse(403, "auth_right_required"));
  const { region } = mount(fake);
  await vi.waitFor(() => {
    expect(region.querySelector("[data-part='notice'] .cp-notice")).not.toBeNull();
  });
  expect(region.querySelector("form, input, button")).toBeNull();
});

describe("mountAccessSettings", () => {
  it("offers the three modes, the stored one chosen, each with its line", async () => {
    const { region } = mount(owned("for_linked"));
    const [alongside, linked, only] = await radios(region);
    expect(linked?.checked).toBe(true);
    expect(alongside?.checked).toBe(false);
    expect(only?.checked).toBe(false);
    const labels = [...region.querySelectorAll("label.cp-list-row")];
    expect(labels.map((l) => l.firstChild?.nextSibling?.firstChild?.textContent)).toEqual([
      "Alongside",
      "For linked accounts",
      "Single sign-on only",
    ]);
    expect(labels[1]?.querySelector("small")?.textContent).toContain("signs in only with it");
    expect(labels[2]?.querySelector("small")?.textContent).toBe(
      "Everyone signs in with Authelia. A person not linked yet links once, with a temporary password from the owner.",
    );
    expect(region.querySelector("fieldset")?.getAttribute("aria-label")).toBe(
      "How people sign in with Authelia",
    );
    expect(region.querySelector("legend")?.firstChild?.textContent).toBe(
      "How people sign in with Authelia",
    );
    expect(applyOf(region).hidden).toBe(true);
    expect(region.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("never submits a form natively once its signal aborts", async () => {
    const life = new AbortController();
    const { region } = mount(owned(), life.signal);
    await radios(region);
    life.abort();
    for (const form of formsOf(region)) {
      expect(await submitsNatively(form)).toBe(false);
    }
  });

  it("names the provider from the state's oidc_provider", async () => {
    const fake = new Fake()
      .always(
        "state",
        ok({
          ...noSSO(everyMethod),
          setup_required: false,
          password_login: true,
          passkeys: true,
          oidc_provider: "Okta",
          sso: "alongside",
          secure: true,
        }),
      )
      .always("me", ok(meWith({}, { owner: true, single_user: false })));
    const { region } = mount(fake);
    await radios(region);
    expect(region.querySelector("legend")?.firstChild?.textContent).toBe(
      "How people sign in with Okta",
    );
  });

  it.each([
    [
      "a person who is neither an owner nor an admin",
      meWith({}, { owner: false, user: { ...MIKA, rights: counting("view") } }),
    ],
    ["an owner of a single-user app", meWith({}, { owner: true, single_user: true })],
  ])("shows nothing to %s", async (_who, me) => {
    const fake = owned().always("me", ok(me));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(1);
      expect(region.getAttribute("aria-busy")).toBeNull();
    });
    expect(region.childElementCount).toBe(0);
  });

  it("shows what a mode would change, then applies it", async () => {
    const fake = owned().answer(
      "adminSSOReadiness",
      ok({ ...NONE, locked_out: 3, methods_made_dormant: 5, temporary_passwords_withdrawn: 2 }),
    );
    const { region, ran } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    expect(fake.named("adminSSOReadiness")[0]?.args).toEqual(["only"]);
    const items = [...region.querySelectorAll("[data-part='readiness'] li")].map(
      (li) => li.textContent,
    );
    expect(items).toEqual([
      "3 accounts are not linked yet and could not sign in",
      "5 accounts' local sign-in turns dormant",
      "2 temporary passwords are withdrawn",
    ]);
    // The lines draw no marker, so WebKit reads them as a list only by role.
    expect(region.querySelector("[data-part='readiness'] ul")?.getAttribute("role")).toBe("list");
    expect(
      region.querySelector("[data-part='readiness'] .cp-notice")?.getAttribute("data-tone"),
    ).toBe("warning");
    await userEvent.click(applyOf(region));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Single sign-on only is on.");
    });
    expect(fake.named("adminApplySSO")[0]?.args).toEqual(["only"]);
    expect(ran).toEqual(["auth.admin_sso_apply"]);
    expect(applyOf(region).hidden).toBe(true);
  });

  it("shows the mode that was applied though the answer got lost", async () => {
    const fake = owned();
    fake.answer("adminApplySSO", () => {
      fake.always("state", stateUnder("only"));
      return noAnswer;
    });
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    await userEvent.click(applyOf(region));
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(true);
    });
    expect((await radios(region)).map((r) => r.checked)).toEqual([false, false, true]);
    expect(noticeOf(region)).toContain("The app is not answering.");
  });

  it("words a loosening's restored sign-ins, one in the singular", async () => {
    const fake = owned("only").answer("adminSSOReadiness", ok({ ...NONE, methods_restored: 1 }));
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Alongside");
    await vi.waitFor(() => {
      expect(region.querySelector("[data-part='readiness'] li")?.textContent).toBe(
        "1 account gets its local sign-in back",
      );
    });
  });

  it("says nobody's sign-in changes when every count is zero, and still applies", async () => {
    const { region } = mount(owned());
    await radios(region);
    await choose(region, "For linked accounts");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe("Nobody's sign-in changes.");
    });
    expect(applyOf(region).hidden).toBe(false);
  });

  it("asks nothing when the stored mode is chosen again", async () => {
    const fake = owned();
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "For linked accounts");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    await choose(region, "Alongside");
    expect(applyOf(region).hidden).toBe(true);
    expect(readinessOf(region)).toBe("");
    expect(fake.named("adminSSOReadiness")).toHaveLength(1);
  });

  it.each([
    ["auth_oidc_unavailable", undefined, "Set up single sign-on first."],
    [
      "auth_forbidden",
      "owner_needs_break_glass",
      "Add a password to your own account first, with an authenticator app or a recovery code when the app requires a second factor.",
    ],
    [
      "auth_forbidden",
      "registration_enabled",
      "Turn off sign-ups first. Under single sign-on only, people join through the identity provider.",
    ],
  ] as const)("shows the refusal %s %s in place of the change", async (code, reason, said) => {
    const fake = owned().answer(
      "adminSSOReadiness",
      ok({
        ...NONE,
        locked_out: 2,
        refusal: { code, ...(reason === undefined ? {} : { reason }) },
      }),
    );
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(said);
    });
    expect(region.querySelector("[data-part='readiness'] li")).toBeNull();
    expect(applyOf(region).hidden).toBe(true);
  });

  it("names the provider's multi-factor claim when the second-factor rule holds single sign-on off", async () => {
    const fake = owned().answer(
      "adminSSOReadiness",
      ok({
        ...NONE,
        refusal: { code: "auth_oidc_unavailable", reason: "oidc_multi_factor_unset" },
      }),
    );
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(MULTI_FACTOR_UNSET);
    });
    expect(applyOf(region).hidden).toBe(true);
  });

  it.each([
    [
      "the rules hold it off",
      ok<Readiness>({
        ...NONE,
        refusal: { code: "auth_oidc_unavailable", reason: "oidc_multi_factor_unset" },
      }),
      MULTI_FACTOR_UNSET,
    ],
    ["it is not set up", refuse(503, "auth_oidc_unavailable"), "Set up single sign-on first."],
  ] as const)(
    "says from the start, under the current mode, that single sign-on is off when %s",
    async (_, answer, said) => {
      const fake = unnamed().always("adminSSOReadiness", answer);
      const { region } = mount(fake);
      await radios(region);
      await vi.waitFor(() => {
        expect(readinessOf(region)).toBe(said);
      });
      expect(fake.named("adminSSOReadiness").map((c) => c.args)).toEqual([["for_linked"]]);
      expect(applyOf(region).hidden).toBe(true);
      await choose(region, "Single sign-on only");
      await vi.waitFor(() => {
        expect(fake.named("adminSSOReadiness")).toHaveLength(2);
      });
      await vi.waitFor(() => {
        expect(readinessOf(region)).toBe(said);
      });
      await choose(region, "For linked accounts");
      expect(readinessOf(region)).toBe(said);
      expect(fake.named("adminSSOReadiness")).toHaveLength(2);
    },
  );

  it("says nothing from the start while the state names no provider and the mode's readiness is clear", async () => {
    const fake = unnamed().always("adminSSOReadiness", ok(NONE));
    const { region } = mount(fake);
    await radios(region);
    await vi.waitFor(() => {
      expect(fake.named("adminSSOReadiness")).toHaveLength(1);
    });
    expect(readinessOf(region)).toBe("");
  });

  it("keeps the standing condition for the current mode when another is chosen before it lands", async () => {
    let land: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      land = resolve;
    });
    const off = ok<Readiness>({
      ...NONE,
      refusal: { code: "auth_oidc_unavailable", reason: "oidc_multi_factor_unset" },
    });
    const fake = unnamed()
      .answer("adminSSOReadiness", () => held.then(() => off))
      .always("adminSSOReadiness", off);
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(MULTI_FACTOR_UNSET);
    });
    land?.();
    await choose(region, "For linked accounts");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(MULTI_FACTOR_UNSET);
    });
  });

  it("words the app's own second-factor rule: the sessions it ends and its claim's rules error", () => {
    expect(defaultAccountWords["settings.requireSecondFactorEnds"]).toBe(
      "Turning it on signs out at once everyone who signed in with a password alone, or by single sign-on without a second factor. Turning it off again signs none of them back in.",
    );
    expect(defaultAccountWords["settings.multiFactorClaim"]).toBe(
      "With a second factor required, single sign-on needs the identity provider's multi-factor claim. Set that claim first.",
    );
  });

  it("reads no readiness as it draws while the state names a provider", async () => {
    const fake = owned();
    const { region } = mount(fake);
    await radios(region);
    expect(fake.named("adminSSOReadiness")).toHaveLength(0);
  });

  it("tells an admin who is not an owner that an owner needs the break-glass sign-in", async () => {
    const fake = owned()
      .always("me", ok(meWith({}, { owner: false, single_user: false })))
      .answer(
        "adminSSOReadiness",
        ok({ ...NONE, refusal: { code: "auth_forbidden", reason: "owner_needs_break_glass" } }),
      );
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(
        "An owner needs a password, with an authenticator app or a recovery code when the app requires a second factor.",
      );
    });
    expect(applyOf(region).hidden).toBe(true);
  });

  it("previews a mode to an admin who is not an owner, with no Apply", async () => {
    const fake = owned()
      .always("me", ok(meWith({}, { owner: false, single_user: false })))
      .answer("adminSSOReadiness", ok({ ...NONE, locked_out: 3 }));
    const { region, ran } = mount(fake);
    await radios(region);
    const set = region.querySelector("fieldset")!;
    expect(document.getElementById(set.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Only an owner can change this.",
    );
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(region.querySelector("[data-part='readiness'] li")?.textContent).toBe(
        "3 accounts are not linked yet and could not sign in",
      );
    });
    expect(applyOf(region).hidden).toBe(true);
    expect(ran).toEqual([]);
  });

  it("reads a mode's changes with no step-up, whatever the read answers", async () => {
    const fake = owned().answer("adminSSOReadiness", refuse(401, "auth_recent_auth_required"));
    const { region, ran } = mount(fake);
    await radios(region);
    await choose(region, "For linked accounts");
    await vi.waitFor(() => {
      expect(readinessOf(region)).not.toBe("");
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(fake.named("adminSSOReadiness")).toHaveLength(1);
    expect(applyOf(region).hidden).toBe(true);
    expect(ran).toEqual([]);
  });

  it("asks to confirm it is you before Apply, naming the change", async () => {
    const fake = owned().answer("adminApplySSO", refuse(401, "auth_recent_auth_required"));
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    await userEvent.click(applyOf(region));
    const up = await dialogOf("Confirm it is you");
    expect(document.getElementById(up.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Changing how people sign in needs a recent sign-in.",
    );
    await userEvent.fill(up.querySelector<HTMLInputElement>("input[name='password']")!, "words");
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Single sign-on only is on.");
    });
    expect(fake.named("adminApplySSO")).toHaveLength(2);
  });

  // access sends a step-up's failure back to the page it began on.
  it.each([
    ["auth_oidc_failed", "Single sign-on did not finish. Try again, or sign in another way."],
    [
      "auth_oidc_unavailable",
      "Single sign-on is unavailable right now. Try again in a moment, or sign in another way.",
    ],
    [
      "person_required",
      "Someone signed in on this browser before single sign-on finished, so nothing changed. Try again.",
    ],
    [
      "auth_invalid_credentials",
      "Authelia signed in a different account from the one linked to yours. Sign out of Authelia, then try again.",
    ],
  ])("words a step-up return of %s", async (code, said) => {
    const before = location.href;
    history.replaceState(null, "", `?auth_error=${code}`);
    try {
      const { region } = mount(owned());
      await radios(region);
      await vi.waitFor(() => {
        expect(noticeOf(region)).toBe(said);
      });
      expect(location.search).toBe("");
    } finally {
      history.replaceState(null, "", before);
    }
  });

  it("says the identity is confirmed on a step-up's return", async () => {
    const before = location.href;
    history.replaceState(null, "", "?oidc=stepped_up");
    try {
      const { region } = mount(owned());
      await radios(region);
      await vi.waitFor(() => {
        expect(noticeOf(region)).toBe("Identity confirmed.");
      });
      expect(location.search).toBe("");
    } finally {
      history.replaceState(null, "", before);
    }
  });

  it("keeps the choice and Apply when the step-up is cancelled", async () => {
    const fake = owned().answer("adminApplySSO", refuse(401, "auth_recent_auth_required"));
    const { region } = mount(fake);
    const [, , only] = await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    await userEvent.click(applyOf(region));
    await userEvent.click(button(await dialogOf("Confirm it is you"), "Cancel"));
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open]")).toBeNull();
    });
    expect(only?.checked).toBe(true);
    expect(applyOf(region).hidden).toBe(false);
    expect(fake.named("adminApplySSO")).toHaveLength(1);
  });

  it.each([
    ["accounts_unavailable", "The app cannot do this right now. Try again in a few seconds."],
    ["auth_busy", "The server is busy. Try again in a moment."],
  ])("offers Retry when the readiness read answers %s", async (code, said) => {
    const fake = owned().answer("adminSSOReadiness", refuse(503, code));
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "For linked accounts");
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(said);
    });
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe("Nobody's sign-in changes.");
    });
  });

  it("holds Apply on a change refused for the state it meets", async () => {
    const fake = owned().answer(
      "adminApplySSO",
      refuse(403, "auth_forbidden", "registration_enabled"),
    );
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    await userEvent.click(applyOf(region));
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe(
        "Turn off sign-ups first. Under single sign-on only, people join through the identity provider.",
      );
    });
    expect(applyOf(region).hidden).toBe(true);
  });

  it("words a change refused to someone no longer an owner", async () => {
    const fake = owned().answer("adminApplySSO", refuse(403, "auth_forbidden", "not_owner"));
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "For linked accounts");
    await vi.waitFor(() => {
      expect(applyOf(region).hidden).toBe(false);
    });
    await userEvent.click(applyOf(region));
    await vi.waitFor(() => {
      expect(readinessOf(region)).toBe("Only an owner can change this.");
    });
  });

  it("draws only This app needs HTTPS when a read is refused with auth_https_required", async () => {
    const fake = owned().always("me", refuse(403, "auth_https_required"));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(region.querySelector("fieldset")).toBeNull();
    expect(region.querySelector("[data-cp-action='retry']")).toBeNull();
    expect(fake.named("adminSSOReadiness")).toHaveLength(0);
  });

  it("ends the screen when a readiness check answers auth_https_required", async () => {
    const fake = owned().answer("adminSSOReadiness", refuse(403, "auth_https_required"));
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(region.querySelector("fieldset, button, h2")).toBeNull();
  });

  it("draws the newer of two loads when the older answers last", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = owned().answer("state", () => late.promise, stateUnder("only"));
    const { region, refresh } = mount(fake);
    await vi.waitFor(() => {
      expect(fake.named("state")).toHaveLength(1);
    });
    await refresh();
    late.resolve(stateUnder("alongside"));
    // The older load settles on microtasks; a task tick lets it draw.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const checked = (await radios(region)).find((r) => r.checked);
    expect(checked?.value).toBe("only");
  });

  it("leaves a mode preview not busy when the screen ends while it reads", async () => {
    const fake = owned();
    const release = fake.hold("adminSSOReadiness");
    const life = new AbortController();
    const { region } = mount(fake, life.signal);
    await radios(region);
    await choose(region, "Single sign-on only");
    const readiness = region.querySelector("[data-part='readiness']");
    await vi.waitFor(() => {
      expect(readiness?.getAttribute("aria-busy")).toBe("true");
    });
    life.abort();
    await nextTask();
    expect(readiness?.hasAttribute("aria-busy")).toBe(false);
    release();
    await nextTask();
    expect([readinessOf(region), applyOf(region).hidden]).toEqual(["", true]);
  });

  it("leaves no preview busy when the saved mode is chosen again while another's read waits", async () => {
    const fake = owned();
    const release = fake.hold("adminSSOReadiness");
    const { region } = mount(fake);
    await radios(region);
    await choose(region, "Single sign-on only");
    const readiness = region.querySelector("[data-part='readiness']");
    await vi.waitFor(() => {
      expect(readiness?.getAttribute("aria-busy")).toBe("true");
    });
    await choose(region, "Alongside");
    expect(readiness?.hasAttribute("aria-busy")).toBe(false);
    release();
    await nextTask();
    expect([readiness?.hasAttribute("aria-busy"), applyOf(region).hidden]).toEqual([false, true]);
  });

  it("ends the screen when the session is gone", async () => {
    const fake = owned().answer("adminSSOReadiness", refuse(401, "auth_session_expired"));
    const went: string[] = [];
    const region = document.createElement("div");
    document.body.append(region);
    mountAccessSettings(region, {
      client: fake.client,
      app: "Release tracker",
      navigate: (url) => {
        went.push(url);
      },
    });
    await radios(region);
    await choose(region, "Single sign-on only");
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=session-ended"]);
    });
  });
});
