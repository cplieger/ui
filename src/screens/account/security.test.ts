import { createAuthClient, type MeResponse, type Settled } from "@cplieger/access";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { attributeWrites } from "../../core/test-helpers/writes.js";

import { mountAccessSettings } from "./settings.js";
import { whileBusy } from "./test-helpers/busy.js";
import { continueIn, keepCode } from "./test-helpers/code.js";
import {
  BACKUP,
  counting,
  everyMethod,
  Fake,
  meWith,
  MIKA,
  noAnswer,
  noSSO,
  ok,
  PHONE,
  plainPage,
  refuse,
} from "./test-helpers/fake.js";
import { formsOf, submitsNatively } from "./test-helpers/native.js";
import { newPage } from "./test-helpers/page.js";
import { nextTask } from "./test-helpers/task.js";
import {
  actions,
  answerQuestion,
  button,
  clockFrom,
  dialogOf,
  endScreen,
  englishAt,
  errorOf,
  field,
  mount,
  named,
  noticeOf,
  passkeyRows,
  press,
  ready,
  rowOf,
  useScreen,
  words,
} from "./test-helpers/security.js";

useScreen();

// The session's sign-in, at 09:00, and its step-up, at 09:40, are today's.
beforeEach(() => {
  clockFrom("2026-11-14T09:45:00Z");
});

const TODAY = { timeStyle: "short" } as const;
const SIGNED_IN = `Signed in as mika with a passkey at ${englishAt("2026-11-14T09:00:00Z", TODAY)}.`;

/** The labels and values a question shows. */
const factsOf = (d: HTMLElement): (string | null)[][] =>
  [...d.querySelectorAll("dt")].map((dt) => [
    dt.textContent,
    dt.nextElementSibling?.textContent ?? null,
  ]);

const SOMEBODY_ELSE = "Somebody else is signed in now. Reload the page.";
/** What access's client answers to `me()` once another tab has signed in
 *  somebody else than the page was made for. */
const SOMEBODY = { ...refuse(409, "account_mismatch"), status: 200 };

describe("mountSecurity: somebody else signed in", () => {
  const SAM = { ...MIKA, id: 2, username: "sam" };

  it("ends the screen at the next read, and Reload opens the page anew", async () => {
    const fake = new Fake().answer("me", ok(meWith()), SOMEBODY);
    const { region, screen, went } = mount(fake);
    await ready(region);
    await screen.refresh();
    expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    expect(words(region)).toEqual(["Reload"]);
    expect(region.querySelector("table")).toBeNull();
    await userEvent.click(button(region, "Reload"));
    expect(went).toEqual([location.pathname + location.search]);
  });

  it("ends the screen of the last person after a sign-in through the same client", async () => {
    // Such a sign-in has the client write for whoever came, so it finds nobody else.
    const fake = new Fake().answer("me", ok(meWith()), ok(meWith({}, { user: SAM })));
    const { region, screen } = mount(fake);
    await ready(region);
    await screen.refresh();
    expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    expect(region.querySelector("form")).toBeNull();
  });

  it("asks nobody else to confirm what the last person had begun", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith()), ok(meWith({}, { user: SAM })))
      .always("oidcUnlink", refuse(403, "auth_recent_auth_required"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Single sign-on"), "Unlink Authelia…");
    await answerQuestion("Unlink Authelia?", "Unlink");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(fake.named("oidcUnlink")).toHaveLength(1);
  });

  it("ends the screen at a write or a step-up that is refused for it", async () => {
    const mismatch = refuse(409, "account_mismatch");
    const write = mount(new Fake().answer("updateProfile", mismatch));
    await ready(write.region);
    await userEvent.fill(field(write.region, "display_name"), "Mika Laine");
    await userEvent.click(button(write.region, "Save profile"));
    await vi.waitFor(() => {
      expect(noticeOf(write.region)).toBe(SOMEBODY_ELSE);
    });
    document.body.replaceChildren();
    const fake = new Fake()
      .answer("oidcUnlink", refuse(403, "auth_recent_auth_required"))
      .answer("stepUpPassword", mismatch);
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Single sign-on"), "Unlink Authelia…");
    await answerQuestion("Unlink Authelia?", "Unlink");
    const asked = await dialogOf("Confirm it is you");
    await userEvent.fill(field(asked, "password"), "lantern harbour quietly");
    await userEvent.click(button(asked, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  // The real client: it is the one that says whose a write is.
  const shared = () => {
    let who = { user: MIKA, hint: "mika" };
    let isAway = false;
    const writes: (readonly unknown[])[] = [];
    const answer = (method: string, address: string, expected: unknown): Settled<unknown> => {
      const path = new URL(address).pathname;
      if (method !== "GET") {
        writes.push([path, expected]);
        return expected === who.hint ? ok(meWith()) : refuse(409, "account_mismatch");
      }
      switch (path) {
        case "/api/auth/me":
          return {
            ...ok(meWith({}, { user: who.user })),
            headers: new Headers({ "Account-Hint": `"${who.hint}"` }),
          };
        case "/api/auth/state":
          return isAway ? refuse(503, "accounts_unavailable") : ok(everyMethod);
        default:
          return ok([]);
      }
    };
    const client = createAuthClient({
      prefix: "/api/auth",
      oidcPrefix: "/api/auth/oidc",
      fetch: {
        requestRaw: (method: string, address: string, o: { readonly expect?: string }) =>
          Promise.resolve(answer(method, address, o.expect)),
      } as unknown as Parameters<typeof createAuthClient>[0]["fetch"],
    });
    return {
      ...mount(new Fake(), { client, parts: ["profile", "password"] }),
      writes,
      /** Sam signs in on another tab. */
      come: () => {
        who = { user: SAM, hint: "sam" };
      },
      /** The accounts can be read no more, but for who is there. */
      away: () => {
        isAway = true;
      },
    };
  };

  it("never sends an open form in the name of whoever came since", async () => {
    const { region, writes, come } = shared();
    await ready(region);
    await userEvent.fill(field(region, "display_name"), "Mika Laine");
    come();
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    });
    // The session is kept alive in Mika's name too.
    expect([...new Set(writes.map(([, expected]) => expected))]).toEqual(["mika"]);
  });

  it("leaves no form of the last person while the rest cannot be read", async () => {
    const { region, screen, come, away } = shared();
    await ready(region);
    come();
    away();
    await screen.refresh();
    expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    expect(region.querySelector("form")).toBeNull();
  });
});

describe("mountSecurity: the screen", () => {
  it("says the sign-in time is unknown when the provider stated none", async () => {
    const { auth_time: _, ...session } = meWith().session;
    const { region } = mount(new Fake().answer("me", ok(meWith({}, { session }))));
    await ready(region);
    expect(region.querySelector("[data-part='session']")?.textContent).toBe(
      "Signed in as mika with a passkey. Sign-in time unknown.",
    );
  });

  it("says when the session last confirmed it is you, only when that is after the sign-in", async () => {
    const later = { ...meWith().session, step_up_time: "2026-11-14T09:40:00Z" };
    const { region } = mount(new Fake().answer("me", ok(meWith({}, { session: later }))));
    await ready(region);
    expect(region.querySelector("[data-part='session']")?.textContent).toBe(
      `${SIGNED_IN} Last confirmed at ${englishAt("2026-11-14T09:40:00Z", TODAY)}.`,
    );
  });

  it.each([
    ["at", "2026-11-14T09:00:00Z"],
    ["before", "2026-11-14T08:00:00Z"],
  ])("says nothing more when the last step-up is %s the sign-in", async (_, at) => {
    const session = { ...meWith().session, step_up_time: at };
    const { region } = mount(new Fake().answer("me", ok(meWith({}, { session }))));
    await ready(region);
    expect(region.querySelector("[data-part='session']")?.textContent).toBe(SIGNED_IN);
  });

  it("says who is signed in and heads its sections at the level the host gives", async () => {
    const { region } = mount(new Fake(), { level: 3 });
    await ready(region);
    expect(region.querySelector("[data-part='session']")?.textContent).toBe(SIGNED_IN);
    expect([...region.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
      "Profile",
      "Sign-in methods",
      "Sessions",
      "API keys",
      "Security log",
    ]);
    expect(region.querySelector("h4")?.textContent).toBe("Passkeys");
    expect(region.querySelectorAll("h2")).toHaveLength(0);
    // The log's order pill sets its place through the CSSOM.
    expect(region.querySelectorAll("[style]:not(.cp-pill)")).toHaveLength(0);
  });

  it("shows each method's state as a .cp-state, Set in the success tone and Not set muted", async () => {
    const fake = new Fake().answer(
      "me",
      ok(
        meWith({ password: false, passkey_count: 2, oidc_linked: false }, { can_link_oidc: true }),
      ),
    );
    const { region } = mount(fake);
    await ready(region);
    const state = (name: string): HTMLElement =>
      rowOf(region, name).cells[1]?.querySelector(".cp-state") as HTMLElement;
    expect(state("Password").textContent).toBe("Not set");
    expect(state("Password").dataset["tone"]).toBe("neutral");
    expect(state("Passkeys").textContent).toBe("2 passkeys");
    expect(state("Passkeys").dataset["tone"]).toBe("success");
    expect(state("Single sign-on").textContent).toBe("Not linked");
    expect(actions(rowOf(region, "Password"))).toEqual(["Set a password…"]);
    expect(actions(rowOf(region, "Single sign-on"))).toEqual(["Link Authelia"]);
    const link = named(rowOf(region, "Single sign-on"), "Link Authelia");
    for (const part of link.querySelectorAll("[data-part]")) {
      expect(getComputedStyle(part).display).toBe("none");
    }
  });

  it("draws no methods section when the host mounts no method", async () => {
    const { region } = mount(new Fake(), { parts: ["sessions"] });
    await vi.waitFor(() => {
      expect([...region.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Sessions"]);
    });
  });

  it("leaves out each method the host does not mount", async () => {
    const { region } = mount(new Fake(), { parts: ["password"] });
    await ready(region);
    expect([...region.querySelectorAll("tbody tr")].map((r) => r.firstChild?.textContent)).toEqual([
      "Password",
    ]);
    expect(region.textContent).not.toContain("Profile");
  });

  it("shows a refusal to read the account with Retry, which reads it again", async () => {
    const fake = new Fake().answer("me", refuse(503, "accounts_unavailable"));
    const { region } = mount(fake);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "The app cannot do this right now. Try again in a few seconds.",
      );
    });
    await userEvent.click(button(region, "Retry"));
    await ready(region);
    expect(fake.named("me")).toHaveLength(2);
  });

  it("draws the account its host's refresh read, when the refresh came during the first read", async () => {
    const fake = new Fake().answer(
      "me",
      ok(meWith({}, { user: { ...MIKA, id: 1, username: "old" } })),
      ok(meWith()),
    );
    const release = fake.hold("me");
    const { region, screen } = mount(fake);
    const refreshed = screen.refresh();
    release();
    await refreshed;
    expect(region.querySelector("[data-part='session']")?.textContent).toBe(SIGNED_IN);
    expect(region.querySelectorAll("table.cp-table").length).toBeGreaterThan(1);
  });

  it("retries a failed refresh by reading the account again, mounting nothing twice", async () => {
    const fake = new Fake().answer("me", ok(meWith()), refuse(503, "accounts_unavailable"));
    const { region, screen } = mount(fake);
    await ready(region);
    await vi.waitFor(() => {
      expect(fake.named("keys")).toHaveLength(1);
    });
    await screen.refresh();
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(3);
      expect(noticeOf(region)).toBe("");
    });
    const before = fake.named("keys").length;
    window.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(fake.named("keys")).toHaveLength(before + 1);
    });
  });

  it("ends the screen when the session is gone, whatever the reason", async () => {
    const reasons: string[] = [];
    const fake = new Fake().answer("me", refuse(401, "auth_session_expired", "session_gone"));
    mount(fake, {
      onSignedOut: ({ reason }) => {
        reasons.push(reason);
      },
    });
    await vi.waitFor(() => {
      expect(reasons).toEqual(["session-ended"]);
    });
  });

  it("says at the sign-in that a session ended because it was used from two places", async () => {
    const fake = new Fake().answer("me", refuse(401, "auth_session_expired", "old_cookie"));
    const { went } = mount(fake);
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=old-cookie"]);
    });
  });

  it("goes to sign-in with arrived=session-ended by default", async () => {
    const fake = new Fake().answer("me", refuse(401, "auth_required"));
    const { went } = mount(fake, { signInPath: "/login" });
    await vi.waitFor(() => {
      expect(went).toEqual(["/login?arrived=session-ended"]);
    });
  });
});

describe("mountSecurity: over plain HTTP", () => {
  const plainState = ok({
    ...noSSO(everyMethod),
    setup_required: false,
    passkeys: false,
    secure: false,
    https_origin: "https://tracker.example",
  });

  it("draws only This app needs HTTPS, linked there, with no section", async () => {
    const fake = new Fake().always("state", plainState);
    const { region } = mount(fake, { app: "Release tracker" });
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    const link = region.querySelector<HTMLAnchorElement>(".cp-empty a");
    expect(link?.textContent).toBe("Open Release tracker over HTTPS");
    expect(link?.href.startsWith("https://tracker.example/")).toBe(true);
    expect(region.querySelector("table")).toBeNull();
    expect(region.querySelector("[data-part='plain-session']")).toBeNull();
  });

  it("ends the screen when a write answers auth_https_required: its dialog closes and nothing more is read", async () => {
    const fake = new Fake().answer("setPassword", refuse(403, "auth_https_required"));
    const { region } = mount(fake, { app: "Release tracker" });
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    const asked = fake.calls.length;
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.calls.slice(asked)).toEqual([]);
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(region.querySelector("table, form, button, section")).toBeNull();
  });

  it("draws the same when a read is refused with auth_https_required", async () => {
    const fake = new Fake().always("me", plainPage);
    const { region } = mount(fake, { app: "Release tracker" });
    await vi.waitFor(() => {
      expect(region.querySelector(".cp-empty p")?.textContent).toBe("This app needs HTTPS.");
    });
    expect(region.querySelector("table")).toBeNull();
    expect(noticeOf(region)).toBe("");
  });
});

describe("mountSecurity: the profile", () => {
  const namedMe = (display_name?: string): MeResponse =>
    display_name === undefined
      ? meWith()
      : meWith({}, { user: { ...MIKA, id: 1, username: "mika", display_name } });

  /** A server whose me() answers the name stored: `first`, then `saved`
   *  once a save is taken. */
  const storing = (first: string | undefined, saved: string | undefined): Fake => {
    let stored = first;
    return new Fake()
      .always("me", () => ok(namedMe(stored)))
      .answer("updateProfile", () => {
        stored = saved;
        return ok(namedMe(stored));
      });
  };

  it("never submits a form natively once its signal aborts", async () => {
    const { region } = mount();
    await ready(region);
    endScreen();
    for (const form of formsOf(region)) {
      expect(await submitsNatively(form)).toBe(false);
    }
  });

  it("rewrites no field default when a save and the read after it store the name it held", async () => {
    const fake = storing("Mika", "Mika");
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    const reads = fake.named("me").length;
    const writes = await attributeWrites(input, async () => {
      await userEvent.click(button(region, "Save profile"));
      await vi.waitFor(() => {
        expect(fake.named("me").length).toBeGreaterThan(reads);
      });
    }, ["value"]);
    expect([writes, input.value]).toEqual([[], "Mika"]);
  });

  it("saves the display name as typed through the runner, then shows the one stored", async () => {
    const fake = storing(undefined, "Mika Laine");
    const { region, ran } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, "  Mika Laine ");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(fake.named("updateProfile")[0]?.args).toEqual([{ display_name: "  Mika Laine " }]);
    });
    expect(ran).toContain("auth.profile_save");
    await vi.waitFor(() => {
      expect(input.value).toBe("Mika Laine");
    });
    // The load's signal, then the new display name for the passkey provider.
    expect(fake.named("sendSignals")).toHaveLength(2);
  });

  it("keeps a name typed while the save was pending, taking the saved one as the field's default", async () => {
    const fake = storing(undefined, "Mika");
    const release = fake.hold("updateProfile");
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, " Mika ");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(fake.named("updateProfile")).toHaveLength(1);
    });
    await userEvent.fill(input, "Mika Laine");
    release();
    await vi.waitFor(() => {
      expect(input.defaultValue).toBe("Mika");
    });
    expect(input.value).toBe("Mika Laine");
  });

  it("redraws an untouched display name from a refresh after a rename made elsewhere", async () => {
    let stored = "Mika Laine";
    const fake = new Fake().always("me", () => ok(namedMe(stored)));
    const { region, screen } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    expect(input.value).toBe("Mika Laine");
    stored = "Mika L.";
    await screen.refresh();
    expect([input.value, input.defaultValue]).toEqual(["Mika L.", "Mika L."]);
  });

  it("keeps an edit of the display name across a refresh, taking the stored name as its default", async () => {
    let stored = "Mika Laine";
    const fake = new Fake().always("me", () => ok(namedMe(stored)));
    const { region, screen } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, "Mika typed");
    stored = "Mika L.";
    await screen.refresh();
    expect([input.value, input.defaultValue]).toEqual(["Mika typed", "Mika L."]);
  });

  it("lets no read begun before a save draw over the saved name", async () => {
    let stored = "Mika Laine";
    const fake = new Fake()
      .always("me", () => ok(namedMe(stored)))
      .answer("updateProfile", (r: { readonly display_name: string }) => {
        stored = r.display_name;
        return ok(namedMe(stored));
      });
    const { region, screen } = mount(fake);
    await ready(region);
    const early = Promise.withResolvers<Settled<MeResponse>>();
    fake.answer("me", () => early.promise);
    const reading = screen.refresh();
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(2);
    });
    const input = field(region, "display_name");
    await userEvent.fill(input, "Mika L.");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(input.defaultValue).toBe("Mika L.");
    });
    early.resolve(ok(namedMe("Mika Laine")));
    await reading;
    expect([input.value, input.defaultValue]).toEqual(["Mika L.", "Mika L."]);
  });

  it("tells the passkey provider the accepted passkeys when it loads", async () => {
    const { fake, region } = mount();
    await ready(region);
    expect(fake.named("sendSignals")).toHaveLength(1);
  });

  it("lets a keyboard scroll each table wider than its panel, the region named by its heading", async () => {
    const { region } = mount();
    region.style.inlineSize = "200px";
    await ready(region);
    const panels = [...region.querySelectorAll<HTMLElement>(".cp-panel[data-flush]")];
    expect(panels.length).toBeGreaterThanOrEqual(3);
    for (const p of panels) {
      const by = p.querySelector("table")?.getAttribute("aria-labelledby") ?? "";
      const title = document.getElementById(by);
      expect(title?.tagName).toMatch(/^H[2-4]$/);
      await vi.waitFor(() => {
        expect(p.getAttribute("role")).toBe("region");
      });
      expect(p.tabIndex).toBe(0);
      expect(p.getAttribute("aria-label")).toBe(`${title?.textContent ?? ""}, table`);
    }
  });

  it("names each table's region by its heading from its first draw, before any size report", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = (): undefined => undefined;
        disconnect = (): undefined => undefined;
      },
    );
    // A row added is a size change too, read on the next frame.
    vi.stubGlobal(
      "MutationObserver",
      class {
        observe = (): undefined => undefined;
        disconnect = (): undefined => undefined;
      },
    );
    const { region } = mount();
    await ready(region);
    const panels = [...region.querySelectorAll<HTMLElement>(".cp-panel[data-flush]")];
    expect(panels.length).toBeGreaterThanOrEqual(3);
    for (const p of panels) {
      const by = p.querySelector("table")?.getAttribute("aria-labelledby") ?? "";
      const title = document.getElementById(by)?.textContent ?? "";
      expect(title).not.toBe("");
      expect(p.getAttribute("aria-label")).toBe(`${title}, table`);
    }
  });

  it("sends no signal from a browser without WebAuthn", async () => {
    const fake = new Fake().answer("passkeySupport", { webauthn: false, conditional: false });
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    // The saved answer sets the field's default in the callback that sends
    // the signal, so once it reads the saved name the signal was decided.
    const saved = new Promise<void>((resolve) => {
      const seen = new MutationObserver(() => {
        if (input.defaultValue === "Mika") {
          seen.disconnect();
          resolve();
        }
      });
      seen.observe(input, { attributeFilter: ["value"] });
    });
    await userEvent.fill(input, "Mika");
    await userEvent.click(button(region, "Save profile"));
    await saved;
    expect(fake.named("updateProfile")).toHaveLength(1);
    expect(fake.named("sendSignals")).toHaveLength(0);
  });

  it("puts a refused display name on its field, saying some characters cannot be in a name", async () => {
    const fake = new Fake().answer(
      "updateProfile",
      refuse(400, "invalid_body", "display_name_disallowed_character"),
    );
    const { region } = mount(fake);
    await ready(region);
    await userEvent.fill(field(region, "display_name"), "Mika");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(errorOf(field(region, "display_name"))).toMatch(/emoji made of several symbols/);
    });
  });

  it("takes a name that was saved though the answer got lost as the stored one", async () => {
    let stored: string | undefined;
    const fake = new Fake()
      .always("me", () => ok(namedMe(stored)))
      .answer("updateProfile", () => {
        stored = "Mika";
        return noAnswer;
      });
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, "Mika");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(input.defaultValue).toBe("Mika");
    });
    expect(region.textContent).toContain("The app is not answering.");
  });

  it("clears the field when the server maps the display name to empty", async () => {
    const fake = storing("Mika", undefined);
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    expect(input.value).toBe("Mika");
    await userEvent.fill(input, "   ");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(input.value).toBe("");
      expect(input.defaultValue).toBe("");
    });
    expect(fake.named("updateProfile").map((c) => c.args)).toEqual([[{ display_name: "   " }]]);
  });

  it.each([
    ["a lone zero-width joiner", "\u200d"],
    ["a lone byte order mark", "\ufeff"],
  ])("sends %s as typed and puts the refusal on the field", async (_, typed) => {
    const fake = new Fake().answer(
      "updateProfile",
      refuse(400, "invalid_body", "display_name_disallowed_character"),
    );
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, typed);
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(errorOf(input)).toMatch(/emoji made of several symbols/);
    });
    expect(fake.named("updateProfile").map((c) => c.args)).toEqual([[{ display_name: typed }]]);
  });

  it("sends a name longer than 128 characters that maps within them, setting no maxlength", async () => {
    const { fake, region } = mount();
    await ready(region);
    const input = field(region, "display_name");
    expect(input.maxLength).toBe(-1);
    const typed = `A${" ".repeat(127)}B`;
    await userEvent.fill(input, typed);
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(fake.named("updateProfile").map((c) => c.args)).toEqual([[{ display_name: typed }]]);
    });
  });

  it("puts the server's too-long refusal on the field", async () => {
    const fake = new Fake().answer(
      "updateProfile",
      refuse(400, "invalid_body", "display_name_too_long"),
    );
    const { region } = mount(fake);
    await ready(region);
    await userEvent.fill(field(region, "display_name"), "é".repeat(129));
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(errorOf(field(region, "display_name"))).toBe("Use at most 128 characters.");
    });
    expect(fake.named("updateProfile")).toHaveLength(1);
  });

  /** Waits until Save profile is back at rest and its answer's callback ran. */
  const atRest = async (region: HTMLElement): Promise<void> => {
    await vi.waitFor(() => {
      expect(button(region, "Save profile").hasAttribute("data-async-status")).toBe(false);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
  };

  it("puts a refusal on no edit typed after the refused one, leaving focus where it is", async () => {
    const fake = new Fake().answer(
      "updateProfile",
      refuse(400, "invalid_body", "display_name_disallowed_character"),
    );
    const release = fake.hold("updateProfile");
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, "\u200d");
    await userEvent.click(button(region, "Save profile"));
    await vi.waitFor(() => {
      expect(fake.named("updateProfile")).toHaveLength(1);
    });
    await userEvent.fill(input, "Mika");
    input.blur();
    release();
    await atRest(region);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe("Mika");
  });

  it("leaves the field, the signals and the reads alone when the screen ends as a save's done state waits", async () => {
    const fake = storing(undefined, "Mika");
    const release = fake.hold("updateProfile");
    const { region } = mount(fake);
    await ready(region);
    const input = field(region, "display_name");
    await userEvent.fill(input, " Mika ");
    const save = button(region, "Save profile");
    let reads = 0;
    let signals = 0;
    // Released once the busy state shows, so its minimum hold still waits.
    const during = whileBusy(
      save,
      () => {
        reads = fake.named("me").length;
        signals = fake.named("sendSignals").length;
        release();
      },
      () => null,
      endScreen,
    );
    await userEvent.click(save);
    expect(await during).toEqual({ state: "busy", seen: null });
    await atRest(region);
    expect([input.value, input.defaultValue]).toEqual([" Mika ", ""]);
    expect(fake.named("me")).toHaveLength(reads);
    expect(fake.named("sendSignals")).toHaveLength(signals);
  });
});

describe("mountSecurity: the password", () => {
  it("changes it with the current one, keeping the dialog on a wrong current password", async () => {
    const fake = new Fake().answer("setPassword", refuse(401, "auth_invalid_credentials"));
    const { region, ran } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    expect(document.activeElement).toBe(field(d, "current_password"));
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "current_password"))).toBe("The current password is wrong.");
    });
    expect(d.open).toBe(true);
    await userEvent.fill(field(d, "current_password"), "right words here");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Password saved.");
    });
    expect(fake.named("setPassword")[1]?.args).toEqual([
      { current_password: "right words here", password: "lantern harbour quietly" },
    ]);
    expect(fake.named("storePasswordCredential")[0]?.args).toEqual([
      "mika",
      "lantern harbour quietly",
    ]);
    expect(ran.filter((n) => n === "auth.password_set")).toHaveLength(2);
  });

  it.each([
    ["with API keys", [BACKUP], [], "End my API keys too"],
    [
      "with API keys and invitations",
      [BACKUP],
      counting("users"),
      "End my API keys and open invitations too",
    ],
    ["who may invite", [], counting("users"), "End my open invitations too"],
  ])(
    "ends what a person %s has made, unless they take the tick out",
    async (_, keys, rights, text) => {
      const me = ok(meWith({}, { user: { ...MIKA, rights } }));
      const fake = new Fake().always("me", me).always("keys", ok(keys));
      const { region } = mount(fake);
      await ready(region);
      for (const isKept of [false, true]) {
        await press(rowOf(region, "Password"), "Change password…");
        const d = await dialogOf("Change password");
        const box = await vi.waitFor(() => {
          const one = d.querySelector<HTMLInputElement>("input[type=checkbox]");
          expect(one).not.toBeNull();
          return one!;
        });
        expect(box.checked).toBe(true);
        expect(box.labels?.[0]?.textContent).toBe(text);
        if (isKept) {
          await userEvent.click(box);
        }
        await userEvent.fill(field(d, "current_password"), "right words here");
        await userEvent.fill(field(d, "password"), "lantern harbour quietly");
        await userEvent.click(button(d, "Save password"));
        await vi.waitFor(() => {
          expect(d.isConnected).toBe(false);
        });
      }
      const sent = { current_password: "right words here", password: "lantern harbour quietly" };
      expect(fake.named("setPassword").map(({ args }) => args)).toEqual([
        [sent],
        [{ ...sent, keep_keys: true }],
      ]);
    },
  );

  it("opens the form for a new password once it is known what it would end", async () => {
    const fake = new Fake().always("keys", ok([BACKUP]));
    const { region } = mount(fake, { parts: ["password", "keys"] });
    await ready(region);
    const release = fake.hold("keys");
    await press(rowOf(region, "Password"), "Change password…");
    await nextTask();
    expect(document.querySelector("dialog[open]")).toBeNull();
    release();
    const d = await dialogOf("Change password");
    expect(d.querySelector<HTMLInputElement>("input[type=checkbox]")?.checked).toBe(true);
    await userEvent.fill(field(d, "current_password"), "right words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    const reads = fake.named("keys").length;
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Password saved.");
    });
    expect(fake.named("setPassword")[0]?.args).toEqual([
      { current_password: "right words here", password: "lantern harbour quietly" },
    ]);
    // The list shows what is left of them.
    await vi.waitFor(() => {
      expect(fake.named("keys").length).toBeGreaterThan(reads);
    });
  });

  it("keeps the API key made since the form for a new password opened", async () => {
    const fake = new Fake();
    const { region } = mount(fake, { parts: ["password", "keys"] });
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    expect(d.querySelector("input[type=checkbox]")).toBeNull();
    await userEvent.fill(field(d, "current_password"), "right words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(fake.named("setPassword")[0]?.args[0]).toMatchObject({ keep_keys: true });
    });
  });

  it.each([
    ["takes a password that rests away, and changes none", true, ["Remove password…"]],
    ["asks for none", false, []],
  ])("where only an owner may use a password, %s", async (_, password, offered) => {
    const state = ok({ ...everyMethod, owner_passwords_only: true });
    const fake = new Fake().always("state", state).always("me", ok(meWith({ password })));
    const { region } = mount(fake, { state: state.data });
    await ready(region);
    const names = [...region.querySelectorAll("tr > th[scope=row]")].map((th) => th.textContent);
    expect(names.includes("Password")).toBe(password);
    if (password) {
      const row = rowOf(region, "Password");
      expect(row.textContent).toContain("Only an owner may use a password here.");
      expect(words(row)).toEqual(offered);
    }
  });

  it("puts a rejected new password's reason on the new field", async () => {
    const fake = new Fake().answer(
      "setPassword",
      refuse(400, "auth_password_rejected", "breached"),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.fill(field(d, "password"), "password123456789");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "password"))).toBe(
        "That password has appeared in a data breach. Choose another.",
      );
    });
  });

  it("removes it after the current password, the last method's refusal kept in the dialog", async () => {
    const fake = new Fake().answer("removePassword", refuse(409, "auth_last_method"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Remove password…");
    const d = await dialogOf("Remove your password?");
    expect(button(d, "Remove password").dataset["tone"]).toBe("danger");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.click(button(d, "Remove password"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Set up another way to sign in here before you remove this.");
    });
    expect(fake.named("removePassword")[0]?.args).toEqual([{ current_password: "old words here" }]);
  });

  it("says an owner's password stays for the break-glass sign-in when its removal is refused", async () => {
    const fake = new Fake().answer(
      "removePassword",
      refuse(409, "auth_last_method", "owner_needs_break_glass"),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Remove password…");
    const d = await dialogOf("Remove your password?");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.click(button(d, "Remove password"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "As an owner, you sign in with your password while the app's proxy is down, so it stays.",
      );
    });
  });

  it("asks to confirm it is you when the server wants a recent sign-in, naming the action", async () => {
    const fake = new Fake().answer("removePassword", refuse(403, "auth_recent_auth_required"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Remove password…");
    const d = await dialogOf("Remove your password?");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.click(button(d, "Remove password"));
    const up = await dialogOf("Confirm it is you");
    expect(document.getElementById(up.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Removing your password needs a recent sign-in.",
    );
    await userEvent.fill(field(up, "password"), "old words here");
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Password removed.");
    });
    expect(fake.named("removePassword")).toHaveLength(2);
  });

  it("keeps the dialog while the password check does not answer", async () => {
    const fake = new Fake().answer("setPassword", refuse(503, "auth_breach_check_unavailable"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "The password check is not answering. Try again in a moment. Your password can stay as it is.",
      );
    });
    expect(d.open).toBe(true);
    expect(field(d, "password").value).toBe("lantern harbour quietly");
  });

  it("says so when a password was set elsewhere since the page was read", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith({ password: false })))
      .answer("setPassword", refuse(400, "invalid_body", "current_password_required"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Set a password…");
    const d = await dialogOf("Set a password");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "This account has a password by now. Reload the page, then change it.",
      );
    });
  });

  it("shows the recovery code a new password issued once, before saying it is saved", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith({ password: false, recovery_code: false })))
      .answer("setPassword", ok({ recovery_code: "H4NW6PTB7KQ2M9XR" }));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Set a password…");
    const d = await dialogOf("Set a password");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    const shown = await dialogOf("Your recovery code");
    expect(shown.querySelector(".cp-code code")?.textContent).toBe("H4NW-6PTB-7KQ2-M9XR");
    expect(noticeOf(region)).toBe("");
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Password saved.");
    });
  });

  it("words the new password's limit from the app's state, and refuses one outside it unsent", async () => {
    const fake = new Fake().answer(
      "state",
      ok({
        ...noSSO(everyMethod),
        setup_required: false,
        passkeys: true,
        oidc_provider: "Authelia",
        password_length: { min: 30, max: 64 },
        secure: true,
      }),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    const fresh = field(d, "password");
    expect(document.getElementById(fresh.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "30 to 64 characters. A few unrelated words make a strong one.",
    );
    await userEvent.fill(field(d, "current_password"), "old words here");
    await userEvent.fill(fresh, "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    expect(errorOf(fresh)).toBe("Use 30 to 64 characters.");
    expect(fake.named("setPassword")).toHaveLength(0);
  });

  it("offers no Remove password when it is the only way in", async () => {
    const fake = new Fake().answer("me", ok(meWith({ passkey_count: 0, oidc_linked: false })));
    const { region } = mount(fake);
    await ready(region);
    expect(actions(rowOf(region, "Password"))).toEqual(["Change password…"]);
  });
});

describe("mountSecurity: passkeys", () => {
  it("says why it offers no passkey when the page was opened by an IP address, and nothing at a name", async () => {
    const why = "Passkeys work only when you open the app by its name, not by an IP address.";
    for (const [hostname, said] of [
      ["192.168.1.20", true],
      ["tracker.example.com", false],
    ] as const) {
      newPage(hostname);
      const fake = new Fake()
        .answer("state", ok({ ...everyMethod, passkeys: false, passkey_login: false }))
        .answer("me", ok(meWith({ passkey_count: 0, passkeys_available: false })))
        .answer("passkeys", ok([]));
      const { region } = mount(fake);
      await ready(region);
      const line = region.querySelector("[data-part='methods'] > p.cp-meta");
      expect(line?.textContent, hostname).toBe(said ? why : undefined);
      expect(region.textContent.includes("Add a passkey"), hostname).toBe(false);
      region.remove();
    }
  });

  it("lists each passkey with its dates and where it lives", async () => {
    const fake = new Fake().answer(
      "passkeys",
      ok([
        PHONE,
        {
          ...PHONE,
          id: 8,
          name: "Key",
          backed_up: false,
          clone_warning: true,
          rp_id: "other.example",
        },
      ]),
    );
    const { region } = mount(fake);
    await ready(region);
    const rows = passkeyRows(region);
    expect(rows[0]?.cells[3]?.textContent).toBe("Synced");
    expect(rows[1]?.cells[3]?.textContent).toBe("This device onlyMay be copiedNot usable here");
    expect(rows[0]?.cells[1]?.querySelector("time")?.dateTime).toBe("2026-09-14T10:00:00.000Z");
    expect(actions(rows[0] as HTMLElement)).toEqual(["Rename…", "Remove…"]);
    expect(rows[0]?.querySelector("[popovertarget]")?.getAttribute("aria-label")).toBe(
      "Actions for Phone",
    );
  });

  it("keeps focus and the scroll on a focused passkeys panel the refresh draws again", async () => {
    await userEvent.click(document.body);
    const fake = new Fake().always("passkeys", ok([PHONE, { ...PHONE, id: 8, name: "Key" }]));
    const { region, screen } = mount(fake);
    region.style.inlineSize = "200px";
    const panelOf = (): HTMLElement | undefined =>
      [...region.querySelectorAll("table")][1]?.closest<HTMLElement>(".cp-panel") ?? undefined;
    const panel = await vi.waitFor(() => {
      const p = panelOf();
      expect(p?.tabIndex).toBe(0);
      return p as HTMLElement;
    });
    panel.focus();
    panel.scrollLeft = 40;
    const left = panel.scrollLeft;
    expect(left).toBeGreaterThan(0);
    await screen.refresh();
    const again = await vi.waitFor(() => {
      const next = panelOf();
      expect(next).toBeDefined();
      expect(next).not.toBe(panel);
      return next as HTMLElement;
    });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    expect(document.activeElement).toBe(again);
    expect(again.getAttribute("role")).toBe("region");
    expect(again.getAttribute("aria-label")).toBe("Passkeys, table");
    expect(again.scrollLeft).toBe(left);
  });

  it("adds one with no proof while no second factor is held", async () => {
    const { fake, region } = mount();
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Passkey added.");
    });
    expect(fake.named("registerPasskey")[0]?.args).toHaveLength(1);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("shows the recovery code a first second factor issued once, before saying it is added", async () => {
    const fake = new Fake().answer("registerPasskey", {
      kind: "registered",
      passkey: PHONE,
      recovery_code: "M9XRTB4HNW6P7KQ2",
    });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    const shown = await dialogOf("Your recovery code");
    expect(shown.querySelector(".cp-code code")?.textContent).toBe("M9XR-TB4H-NW6P-7KQ2");
    expect(noticeOf(region)).toBe("");
    await keepCode(shown);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Passkey added.");
    });
  });

  it("asks for a code first while a second factor is held, keeping the dialog on a wrong one", async () => {
    const fake = new Fake()
      .answer(
        "me",
        ok(
          meWith({
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer("registerPasskey", {
        kind: "failed",
        error: refuse(401, "auth_code_invalid", "code_invalid"),
      });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    const d = await dialogOf("Confirm with your second factor");
    expect(words(d)).toEqual(["Use a passkey", "Cancel", "Confirm"]);
    await userEvent.fill(field(d, "code"), "123 456");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe("That code is not right.");
    });
    await userEvent.fill(field(d, "code"), "654321");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Passkey added.");
    });
    const calls = fake.named("registerPasskey");
    expect(calls[0]?.args[1]).toEqual({ code: "123456" });
    expect(calls[1]?.args[1]).toEqual({ code: "654321" });
  });

  it("sends a code once: a sign-in confirmed in the middle asks for the next one, and no one is suspected", async () => {
    const recent = { kind: "failed", error: refuse(403, "auth_recent_auth_required") } as const;
    const reused = {
      kind: "failed",
      error: refuse(401, "auth_code_invalid", "code_reused"),
    } as const;
    const fake = new Fake()
      .always(
        "me",
        ok(
          meWith({
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer("registerPasskey", recent, reused);
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.fill(field(d, "code"), "314159");
    await userEvent.click(button(d, "Confirm"));
    const up = await dialogOf("Confirm it is you");
    await userEvent.fill(field(up, "code"), "314159");
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "You confirmed it is you. Now enter the next code your authenticator app shows.",
      );
    });
    expect(fake.named("stepUpCode")).toHaveLength(1);
    expect(fake.named("registerPasskey")).toHaveLength(1);
    expect(d.open).toBe(true);
    expect(field(d, "code").value).toBe("");
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(field(d, "code"));
    });
    // The same digits again, too early for the next code.
    await userEvent.fill(field(d, "code"), "314159");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe("That code was already used. Wait for the next one.");
    });
    await userEvent.fill(field(d, "code"), "271828");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Passkey added.");
    });
    expect(fake.named("registerPasskey").map((c) => c.args[1])).toEqual([
      { code: "314159" },
      { code: "314159" },
      { code: "271828" },
    ]);
  });

  it("suspects no one when a second action takes the code the first one used", async () => {
    const fake = new Fake()
      .always(
        "me",
        ok(
          meWith({
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer(
        "registerPasskey",
        { kind: "registered", passkey: PHONE },
        { kind: "failed", error: refuse(401, "auth_code_invalid", "code_reused") },
      );
    const { region } = mount(fake);
    await ready(region);
    const prove = async (): Promise<HTMLDialogElement> => {
      await press(rowOf(region, "Passkeys"), "Add a passkey");
      const d = await dialogOf("Confirm with your second factor");
      await userEvent.fill(field(d, "code"), "141421");
      await userEvent.click(button(d, "Confirm"));
      return d;
    };
    await prove();
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Passkey added.");
      expect(document.querySelector("dialog[open]")).toBeNull();
    });
    const d = await prove();
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe("That code was already used. Wait for the next one.");
    });
  });

  it("asks for the passkey again after a sign-in confirmed in the middle, which ended the session its answer was for", async () => {
    const fake = new Fake()
      .always(
        "me",
        ok(
          meWith({
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .always("passkeys", ok([PHONE]))
      .answer("removePasskey", refuse(403, "auth_recent_auth_required"));
    const { region } = mount(fake);
    await ready(region);
    await press(passkeyRows(region)[0] as HTMLElement, "Remove…");
    await answerQuestion("Remove Phone?", "Remove passkey");
    const d = await dialogOf("Confirm with your second factor");
    // Typed, then thought better of: what was sent is the passkey.
    await userEvent.fill(field(d, "code"), "1618");
    await userEvent.click(button(d, "Use a passkey"));
    const up = await dialogOf("Confirm it is you");
    await userEvent.fill(field(up, "code"), "161803");
    await userEvent.click(button(up, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("You confirmed it is you. Now use your passkey once more.");
    });
    expect(fake.named("removePasskey")).toHaveLength(1);
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Phone removed.");
    });
    expect(fake.named("passkeyProof")).toHaveLength(2);
    expect(fake.named("removePasskey")).toHaveLength(2);
  });

  it("renames one in its cell: Enter saves, and Escape puts the name back", async () => {
    const { fake, region, ran } = mount();
    await ready(region);
    const rename = await press(passkeyRows(region)[0] as HTMLElement, "Rename…");
    const input = region.querySelector<HTMLInputElement>(
      "tbody input.cp-input",
    ) as HTMLInputElement;
    expect(input.value).toBe("Phone");
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard("{Escape}");
    expect(region.querySelector("tbody input.cp-input")).toBeNull();
    expect(document.activeElement).toBe(rename);
    await press(passkeyRows(region)[0] as HTMLElement, "Rename…");
    await userEvent.fill(
      region.querySelector("tbody input.cp-input") as HTMLInputElement,
      "Laptop",
    );
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(fake.named("renamePasskey")[0]?.args).toEqual([7, { name: "Laptop" }]);
    });
    expect(ran).toContain("auth.passkey_rename");
    // A passkey's name lives only on the server: the load's signal is the one sent.
    expect(fake.named("sendSignals")).toHaveLength(1);
  });

  it("clears a passkey's name, as the server does for one that maps to empty", async () => {
    const fake = new Fake().answer("passkeys", ok([PHONE]), ok([{ ...PHONE, name: "" }]));
    const { region } = mount(fake);
    await ready(region);
    await press(passkeyRows(region)[0] as HTMLElement, "Rename…");
    const input = region.querySelector("tbody input.cp-input") as HTMLInputElement;
    expect(input.placeholder).toBe("Unnamed passkey");
    await userEvent.fill(input, "  ");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(fake.named("renamePasskey")[0]?.args).toEqual([7, { name: "  " }]);
    });
    await vi.waitFor(() => {
      expect(passkeyRows(region)[0]?.querySelector("th")?.textContent).toBe("Unnamed passkey");
    });
    await press(passkeyRows(region)[0] as HTMLElement, "Rename…");
    expect(region.querySelector("tbody input.cp-input")?.getAttribute("aria-label")).toBe(
      "Rename Unnamed passkey",
    );
  });

  it("sends a lone byte order mark as typed, never as a cleared name", async () => {
    const fake = new Fake().answer(
      "renamePasskey",
      refuse(400, "invalid_body", "label_disallowed_character"),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(passkeyRows(region)[0] as HTMLElement, "Rename…");
    const input = region.querySelector("tbody input.cp-input") as HTMLInputElement;
    await userEvent.fill(input, "\ufeff");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => {
      expect(errorOf(input)).toMatch(/emoji made of several symbols/);
    });
    expect(fake.named("renamePasskey").map((c) => c.args)).toEqual([[7, { name: "\ufeff" }]]);
  });

  it("keeps the edit while an input method composes, Enter and Escape alike", async () => {
    const { fake, region } = mount();
    await ready(region);
    await press(passkeyRows(region)[0] as HTMLElement, "Rename…");
    const input = region.querySelector("tbody input.cp-input") as HTMLInputElement;
    await userEvent.fill(input, "Laptop");
    for (const key of ["Enter", "Escape"]) {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key, isComposing: true, bubbles: true, cancelable: true }),
      );
      // WebKit's order: the composition ends, then its confirming key.
      input.dispatchEvent(new CompositionEvent("compositionend", { data: "ラ" }));
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key, keyCode: 229, bubbles: true, cancelable: true }),
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(region.querySelector("tbody input.cp-input")).toBe(input);
    expect(fake.named("renamePasskey")).toHaveLength(0);
  });

  it("lists a passkey that was added though the answer got lost", async () => {
    const fake = new Fake()
      .answer("passkeys", ok([]), ok([PHONE]))
      .answer("registerPasskey", { kind: "failed", error: noAnswer });
    const { region } = mount(fake, { parts: ["passkeys"] });
    await vi.waitFor(() => {
      expect(region.querySelector("[data-cp-action='passkey-add']")).not.toBeNull();
    });
    await userEvent.click(region.querySelector("[data-cp-action='passkey-add']") as HTMLElement);
    await vi.waitFor(() => {
      expect(region.textContent).toContain(PHONE.name);
    });
    expect(region.textContent).toContain("The app is not answering.");
  });

  it("removes one after a danger question, and tells the password manager", async () => {
    const { fake, region } = mount();
    await ready(region);
    await press(passkeyRows(region)[0] as HTMLElement, "Remove…");
    const q = await dialogOf("Remove Phone?");
    expect(button(q, "Remove passkey").dataset["tone"]).toBe("danger");
    expect(document.activeElement).toBe(button(q, "Cancel"));
    await userEvent.click(button(q, "Remove passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Phone removed.");
    });
    expect(fake.named("removePasskey")[0]?.args).toEqual([7]);
    expect(fake.named("sendSignals")).toHaveLength(2);
  });

  it("ends the screen when a passkey's removal finds the session gone", async () => {
    const reasons: string[] = [];
    const fake = new Fake().answer(
      "removePasskey",
      refuse(401, "auth_session_expired", "session_gone"),
    );
    const { region } = mount(fake, {
      onSignedOut: ({ reason }) => {
        reasons.push(reason);
      },
    });
    await ready(region);
    await press(passkeyRows(region)[0] as HTMLElement, "Remove…");
    await userEvent.click(button(await dialogOf("Remove Phone?"), "Remove passkey"));
    await vi.waitFor(() => {
      expect(reasons).toEqual(["session-ended"]);
    });
  });

  it("says a passkey request that expired at the server ran out of time", async () => {
    const fake = new Fake().answer("registerPasskey", {
      kind: "failed",
      error: refuse(401, "auth_ceremony_invalid"),
    });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("The passkey request ran out of time. Try again.");
    });
  });

  it("reads the account again when adding a passkey asks for a second factor it did not know of", async () => {
    const fake = new Fake()
      .answer(
        "me",
        ok(meWith()),
        ok(
          meWith({
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer("registerPasskey", {
        kind: "failed",
        error: refuse(400, "invalid_body", "second_factor_proof_required"),
      });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "Adding a passkey needs a code from your authenticator app or one of your passkeys.",
      );
    });
    await vi.waitFor(() => {
      expect(fake.named("me").length).toBeGreaterThanOrEqual(2);
    });
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    await dialogOf("Confirm with your second factor");
    expect(fake.named("registerPasskey")).toHaveLength(1);
  });

  it("offers no Remove on a passkey the server would refuse", async () => {
    const fake = new Fake().answer("passkeys", ok([{ ...PHONE, removable: false }]));
    const { region } = mount(fake);
    await ready(region);
    expect(actions(passkeyRows(region)[0] as HTMLElement)).toEqual(["Rename Phone"]);
  });

  it("shows only the count to a person whose one way in is a passkey", async () => {
    const fake = new Fake().answer(
      "me",
      ok(meWith({ password: false, passkey_count: 1, oidc_linked: false })),
    );
    const { region } = mount(fake);
    await ready(region);
    expect(rowOf(region, "Passkeys").cells[1]?.textContent).toBe("1 passkey");
    expect(actions(rowOf(region, "Passkeys"))).toContain("Add a passkey");
  });
});

describe("mountSecurity: the authenticator app", () => {
  const offered = (methods = {}): Fake =>
    new Fake()
      .answer(
        "state",
        ok({
          ...noSSO(everyMethod),
          setup_required: false,
          passkeys: true,
          oidc_provider: "Authelia",
          totp: true,
          secure: true,
        }),
      )
      .answer("me", ok(meWith(methods)));

  it("sets one up from its QR code and key, then shows the recovery code until it is saved", async () => {
    const fake = offered({ totp: { enrolled: false, usable: false, removable: false } });
    const { region, ran } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    expect(d.querySelector("svg.cp-qr")).not.toBeNull();
    expect(d.querySelector(".cp-code code")?.textContent).toBe("JBSW Y3DP EHPK 3PXP");
    expect(document.activeElement).toBe(field(d, "code"));
    expect(field(d, "code").getAttribute("autocomplete")).toBe("one-time-code");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Turn on"));
    const shownCode = await dialogOf("Your recovery code");
    expect(shownCode.querySelector(".cp-code code")?.textContent).toBe("ABCD-2345-EFGH-6789");
    expect(fake.named("finishTOTP")[0]?.args).toEqual([{ ticket: "t1", code: "123456" }]);
    const go = button(shownCode, "Continue");
    expect(go.getAttribute("aria-disabled")).toBe("true");
    await userEvent.keyboard("{Escape}");
    expect(shownCode.open).toBe(true);
    await userEvent.click(shownCode.querySelector("input[type='checkbox']") as HTMLInputElement);
    expect(go.hasAttribute("aria-disabled")).toBe(false);
    await userEvent.click(continueIn(shownCode));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Authenticator app set up. Sign-in now asks for its code.");
    });
    expect(ran.filter((n) => n === "auth.totp_set_up")).toHaveLength(2);
    expect(shownCode.querySelector(".cp-code code")?.textContent).toBe("");
  });

  it("takes the key and its setup off a hidden page, and a second press begins again", async () => {
    const fake = offered({ totp: { enrolled: false, usable: false, removable: false } });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(d.querySelector("svg.cp-qr")).toBeNull();
    expect(d.querySelector(".cp-code code")).toBeNull();
    await vi.waitFor(() => {
      expect(d.isConnected).toBe(false);
    });
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    await dialogOf("Set up an authenticator app");
    expect(fake.named("beginTOTP")).toHaveLength(2);
    expect(fake.named("finishTOTP")).toHaveLength(0);
  });

  it("closes a setup the page hid while its finish ran, once the finish is refused", async () => {
    const fake = offered({ totp: { enrolled: false, usable: false, removable: false } }).answer(
      "finishTOTP",
      refuse(401, "auth_code_invalid", "code_invalid"),
    );
    const release = fake.hold("finishTOTP");
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(fake.named("finishTOTP")).toHaveLength(1);
    });
    dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(d.querySelector("svg.cp-qr")).toBeNull();
    expect(d.open).toBe(true);
    release();
    await vi.waitFor(() => {
      expect(d.isConnected).toBe(false);
    });
  });

  it("marks the old app's code when the replacement's current code is wrong", async () => {
    const fake = offered({
      totp: { enrolled: true, since: "2026-11-03T10:00:00Z", usable: true, removable: true },
    }).answer("finishTOTP", refuse(401, "auth_code_invalid", "current_code_invalid"), ok({}));
    const { region } = mount(fake);
    await ready(region);
    expect(rowOf(region, "Authenticator app").cells[1]?.textContent).toMatch(/^SetSet up /);
    await press(rowOf(region, "Authenticator app"), "Replace authenticator app");
    const d = await dialogOf("Replace authenticator app");
    await userEvent.fill(field(d, "code"), "111111");
    await userEvent.fill(field(d, "current_code"), "222222");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "current_code"))).toBe(
        "That code is not right for your current app.",
      );
    });
    await userEvent.fill(field(d, "current_code"), "333333");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Authenticator app replaced. The old one no longer works.");
    });
    expect(fake.named("finishTOTP")[1]?.args).toEqual([
      { ticket: "t1", code: "111111", current_code: "333333" },
    ]);
  });

  it("says in the dialog that a key went along with the cookie, marking no code", async () => {
    const fake = offered({
      totp: { enrolled: true, since: "2026-11-03T10:00:00Z", usable: true, removable: true },
    }).answer("finishTOTP", refuse(400, "auth_mixed_credentials"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Replace authenticator app");
    const d = await dialogOf("Replace authenticator app");
    await userEvent.fill(field(d, "code"), "111111");
    await userEvent.fill(field(d, "current_code"), "222222");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin.",
      );
    });
    expect(field(d, "code").hasAttribute("aria-invalid")).toBe(false);
    expect(field(d, "current_code").hasAttribute("aria-invalid")).toBe(false);
  });

  const unset = { totp: { enrolled: false, usable: false, removable: false } };
  const noPassword = meWith({ ...unset, password: false });

  /** The setup ended for want of a password: the sentence above the
   *  methods, which are read again, with Set a password… focused. */
  const needsPassword = async (region: HTMLElement, fake: Fake): Promise<void> => {
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "Set a password first: an authenticator app protects password sign-in.",
      );
      expect(document.activeElement?.getAttribute("data-cp-action")).toBe("password-set");
    });
    expect(fake.named("me")).toHaveLength(2);
    expect(rowOf(region, "Password").contains(document.activeElement)).toBe(true);
    expect(region.textContent).not.toContain("Set up an authenticator app");
  };

  it("sends a person whose password went to Set a password… when the setup is refused at its start", async () => {
    const fake = offered(unset)
      .always("me", ok(noPassword))
      .answer("beginTOTP", refuse(403, "auth_forbidden", "totp_needs_password"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    await needsPassword(region, fake);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("says how long to wait when the server is too busy to start the setup", async () => {
    const fake = offered(unset).answer(
      "beginTOTP",
      refuse(429, "rate_limited", undefined, { "Retry-After": "30" }),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Too many attempts. Try again in 0:30.");
    });
    expect(document.querySelector("dialog")).toBeNull();
    expect(fake.named("finishTOTP")).toHaveLength(0);
  });

  it("closes the setup on a password removed in another tab meanwhile, with Set a password… in reach", async () => {
    const fake = offered(unset)
      .always("me", ok(noPassword))
      .answer("finishTOTP", refuse(403, "auth_forbidden", "totp_needs_password"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Turn on"));
    await needsPassword(region, fake);
    await vi.waitFor(() => {
      expect(d.isConnected).toBe(false);
    });
    expect(fake.named("finishTOTP")).toHaveLength(1);
  });

  it.each([
    ["the new app's", "code", "code"],
    ["the old app's", "current_code", "current_code"],
  ])("marks %s code when the server could not read it", async (_, path, name) => {
    const refusal = refuse(400, "invalid_body");
    const fake = offered({
      totp: { enrolled: true, since: "2026-11-03T10:00:00Z", usable: true, removable: true },
    }).answer("finishTOTP", {
      ...refusal,
      body: { code: "invalid_body", fields: [{ path, code: "pattern", message: "6 digits" }] },
    });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Replace authenticator app");
    const d = await dialogOf("Replace authenticator app");
    await userEvent.fill(field(d, "code"), "111111");
    await userEvent.fill(field(d, "current_code"), "222222");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, name))).toBe("Enter the 6 digits from your authenticator app.");
    });
    expect(d.querySelectorAll("[aria-invalid='true']")).toHaveLength(1);
  });

  it("closes the setup when authenticator apps were turned off meanwhile, says so and reads the account again", async () => {
    const fake = offered(unset).answer("finishTOTP", refuse(403, "auth_totp_disabled"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    const reads = fake.named("me").length;
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(d.isConnected).toBe(false);
      expect(noticeOf(region)).toBe("Authenticator apps were just turned off in this app.");
      expect(fake.named("me").length).toBeGreaterThan(reads);
    });
  });

  it.each(["auth_required", "auth_session_expired"])(
    "ends the screen when the setup's finish answers %s",
    async (code) => {
      const fake = offered(unset).answer("finishTOTP", refuse(401, code));
      const { region, went } = mount(fake);
      await ready(region);
      await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
      const d = await dialogOf("Set up an authenticator app");
      await userEvent.fill(field(d, "code"), "123456");
      await userEvent.click(button(d, "Turn on"));
      await vi.waitFor(() => {
        expect(went).toEqual(["/sign-in?arrived=session-ended"]);
      });
      expect(document.querySelector("dialog[open]")).toBeNull();
    },
  );

  it("closes the setup once its time ran out, and says so", async () => {
    const fake = offered(unset).answer("finishTOTP", refuse(401, "auth_token_invalid"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(d.isConnected).toBe(false);
      expect(noticeOf(region)).toBe("This setup timed out. Start again.");
    });
  });

  it("keeps the setup open with the generic failure on a refusal it does not know", async () => {
    const fake = offered(unset).answer("finishTOTP", refuse(500, "internal_error"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Set up an authenticator app");
    const d = await dialogOf("Set up an authenticator app");
    await userEvent.fill(field(d, "code"), "123456");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(d.querySelector("[data-part='notice']")?.textContent).toContain(
        "The server could not do this. Try again in a moment.",
      );
    });
    expect(d.open).toBe(true);
  });

  it("says when the app turned authenticator apps off, and offers no setup to a passkey-only person", async () => {
    const off = offered({ totp: { enrolled: true, usable: false, removable: true } });
    const { region } = mount(off);
    await ready(region);
    expect(rowOf(region, "Authenticator app").cells[1]?.textContent).toBe(
      "Off in this appAuthenticator apps are turned off in this app. Yours is kept.",
    );
    expect(actions(rowOf(region, "Authenticator app"))).toEqual(["Remove authenticator app…"]);
    document.body.replaceChildren();
    const passkeyOnly = mount(offered({ password: false }));
    await ready(passkeyOnly.region);
    const methods = [...passkeyOnly.region.querySelectorAll("tbody tr")].map(
      (r) => (r as HTMLTableRowElement).cells[0]?.textContent,
    );
    expect(methods).not.toContain("Authenticator app");
    expect(passkeyOnly.region.textContent).not.toContain("Set up an authenticator app");
  });

  it("suspects no one when a replacement that failed late had used the old app's code", async () => {
    const fake = offered({ totp: { enrolled: true, usable: true, removable: true } }).answer(
      "finishTOTP",
      refuse(503, "auth_busy"),
      refuse(401, "auth_code_invalid", "code_reused"),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Replace authenticator app");
    const d = await dialogOf("Replace authenticator app");
    await userEvent.fill(field(d, "code"), "173205");
    await userEvent.fill(field(d, "current_code"), "223606");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("The server is busy. Try again in a moment.");
    });
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "current_code"))).toBe(
        "That code was already used. Wait for the next one.",
      );
    });
  });

  it("removes it with a code from it while it is usable", async () => {
    const fake = offered({ totp: { enrolled: true, usable: true, removable: true } });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Remove authenticator app…");
    await answerQuestion("Remove your authenticator app?", "Remove app");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.fill(field(d, "code"), "246810");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Authenticator app removed.");
    });
    expect(fake.named("removeTOTP")[0]?.args).toEqual([{ code: "246810" }]);
  });

  it.each([
    [
      "owner_needs_break_glass",
      "As an owner, you sign in with your password and authenticator app while the app's proxy is down. Get a new recovery code before you remove it.",
    ],
    [
      "last_second_factor",
      "This app requires a second factor. Set up another one before you remove this.",
    ],
  ])("words the authenticator app's removal refused with %s", async (reason, said) => {
    const fake = offered({ totp: { enrolled: true, usable: true, removable: true } }).answer(
      "removeTOTP",
      refuse(409, "auth_last_method", reason),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Remove authenticator app…");
    await answerQuestion("Remove your authenticator app?", "Remove app");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.fill(field(d, "code"), "246810");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(said);
    });
  });

  it("words a removal refused for a key sent with the cookie, not as the code's format", async () => {
    const fake = offered({ totp: { enrolled: true, usable: true, removable: true } }).answer(
      "removeTOTP",
      refuse(400, "auth_mixed_credentials"),
    );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Remove authenticator app…");
    await answerQuestion("Remove your authenticator app?", "Remove app");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.fill(field(d, "code"), "246810");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "A script on this page sent an API key along with your sign-in, so the app refused it. Ask the app's admin.",
      );
    });
    expect(field(d, "code").hasAttribute("aria-invalid")).toBe(false);
  });

  it("replaces the recovery code with a passkey as the proof, then shows the new one", async () => {
    const fake = offered({
      recovery_code: true,
      totp: { enrolled: true, usable: false, removable: true },
    });
    const { region } = mount(fake);
    await ready(region);
    expect(rowOf(region, "Recovery code").cells[1]?.textContent).toBe("Set");
    await press(rowOf(region, "Recovery code"), "Replace recovery code…");
    await answerQuestion("Replace your recovery code?", "Replace code");
    const d = await dialogOf("Confirm with your second factor");
    expect(words(d)).toEqual(["Use a passkey", "Cancel"]);
    await userEvent.click(button(d, "Use a passkey"));
    const code = await dialogOf("Your recovery code");
    expect(code.querySelector(".cp-code code")?.textContent).toBe("WXYZ-2345-EFGH-6789");
    expect(fake.named("regenerateRecoveryCode")[0]?.args).toEqual([
      { ceremony: "cer-2", assertion: {} },
    ]);
  });
  it("shows a replaced recovery code once when the screen ends while the replace is in flight", async () => {
    const fake = offered({
      recovery_code: true,
      totp: { enrolled: true, usable: false, removable: true },
    });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Recovery code"), "Replace recovery code…");
    await answerQuestion("Replace your recovery code?", "Replace code");
    const d = await dialogOf("Confirm with your second factor");
    const release = fake.hold("regenerateRecoveryCode");
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(fake.named("regenerateRecoveryCode")).toHaveLength(1);
    });
    endScreen();
    release();
    const code = await dialogOf("Your recovery code");
    expect(code.querySelector(".cp-code code")?.textContent).toBe("WXYZ-2345-EFGH-6789");
  });
});

describe("mountSecurity: locks and single sign-on", () => {
  const TOTP_ON = ok({
    ...noSSO(everyMethod),
    setup_required: false,
    passkeys: true,
    oidc_provider: "Authelia",
    totp: true,
    secure: true,
  });
  const lockedMe = (locks: MeResponse["methods"]["locks"], more = {}, rest = {}): MeResponse =>
    meWith(
      {
        recovery_code: true,
        second_factor_held: true,
        totp: { enrolled: true, usable: true, removable: true },
        locks,
        ...more,
      },
      rest,
    );
  const stateOf = (region: HTMLElement, row: string): string | undefined =>
    rowOf(region, row).cells[1]?.textContent;

  it("says where a locked method is turned off, and offers its own binding", async () => {
    const fake = new Fake()
      .answer("state", TOTP_ON)
      .answer("me", ok(lockedMe(["password", "totp", "recovery_code", "passkey", "oidc"])));
    const { region } = mount(fake);
    await ready(region);
    expect(stateOf(region, "Password")).toBe(
      "Turned off in new browsersPassword was turned off in browsers you have not signed in on, after many failed attempts there. Change it here to turn it back on everywhere. If this browser refuses it too, ask the owner to reset it on the server.",
    );
    expect(actions(rowOf(region, "Password"))).toEqual(["Change password…", "Remove password…"]);
    expect(stateOf(region, "Authenticator app")).toBe(
      "Turned off in new browsersAuthenticator app was turned off in browsers you have not signed in on, after many failed attempts there. Replace it here to turn it back on everywhere. If this browser refuses it too, ask the owner to reset it on the server.",
    );
    expect(actions(rowOf(region, "Authenticator app"))).toEqual([
      "Replace authenticator app",
      "Remove authenticator app…",
    ]);
    expect(stateOf(region, "Recovery code")).toBe(
      "Turned off in new browsersRecovery code was turned off in browsers you have not signed in on, after many failed attempts there. Replace it here to turn it back on everywhere. If this browser refuses it too, ask the owner to reset it on the server.",
    );
    expect(actions(rowOf(region, "Recovery code"))).toEqual(["Replace recovery code…"]);
    expect(stateOf(region, "Passkeys")).toBe("1 passkey");
    expect(stateOf(region, "Single sign-on")).toBe("Linked to Authelia");
    expect(words(region).filter((b) => /unlock|turn it back on/i.test(b))).toEqual([]);
  });

  it("ends a password's lock by changing it, and reads the account again", async () => {
    const lock = ["password"] as const;
    const fake = new Fake().answer("me", ok(lockedMe(lock)), ok(lockedMe([])));
    const { region, ran } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "right words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(stateOf(region, "Password")).toBe("Set");
    });
    expect(ran).toContain("auth.password_set");
  });

  const LOCKED_HERE =
    "The current password is wrong, or it was turned off in this browser after many failed attempts.";

  it("words a refused current password as wrong or locked while the password is locked", async () => {
    const lock = ["password"] as const;
    const fake = new Fake()
      .answer("me", ok(lockedMe(lock)))
      .answer("setPassword", refuse(401, "auth_invalid_credentials"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "right words here");
    await userEvent.fill(field(d, "password"), "lantern harbour quietly");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "current_password"))).toBe(LOCKED_HERE);
    });
    expect(d.open).toBe(true);
  });

  it("words a refused password removal as wrong or locked while the password is locked", async () => {
    const lock = ["password"] as const;
    const fake = new Fake()
      .answer("me", ok(lockedMe(lock)))
      .answer("removePassword", refuse(401, "auth_invalid_credentials"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Password"), "Remove password…");
    const d = await dialogOf("Remove your password?");
    await userEvent.fill(field(d, "current_password"), "right words here");
    await userEvent.click(button(d, "Remove password"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "current_password"))).toBe(LOCKED_HERE);
    });
  });

  it("says a replacement refused for the current app's lock works in another browser", async () => {
    const lock = ["totp"] as const;
    const fake = new Fake()
      .answer("state", TOTP_ON)
      .answer("me", ok(lockedMe(lock)))
      .answer("finishTOTP", refuse(401, "auth_code_invalid", "method_locked"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Authenticator app"), "Replace authenticator app");
    const d = await dialogOf("Replace authenticator app");
    await userEvent.fill(field(d, "code"), "111111");
    await userEvent.fill(field(d, "current_code"), "222222");
    await userEvent.click(button(d, "Turn on"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(
        "Too many wrong codes in this browser. Replace your authenticator app in a browser where it still works, or ask the app's owner to reset it.",
      );
    });
    expect(field(d, "current_code").hasAttribute("aria-invalid")).toBe(false);
  });

  it("sends an app that is locked and that this app has turned off to the owner", async () => {
    const totp = { enrolled: true, usable: false, removable: true };
    const { region } = mount(
      new Fake().answer("state", TOTP_ON).answer("me", ok(lockedMe(["totp"], { totp }))),
    );
    await ready(region);
    expect(stateOf(region, "Authenticator app")).toBe(
      "Turned off in new browsersAuthenticator app was turned off in browsers you have not signed in on, after many failed attempts there. Ask the owner to reset it on the server.",
    );
    expect(actions(rowOf(region, "Authenticator app"))).toEqual(["Remove authenticator app…"]);
  });

  it("offers a first password to an account whose password lock outlived it", async () => {
    const me = meWith({ password: false, locks: ["password"] });
    const { region } = mount(new Fake().answer("me", ok(me)));
    await ready(region);
    expect(stateOf(region, "Password")).toBe(
      "Turned off in new browsersPassword was turned off in browsers you have not signed in on, after many failed attempts there. Set a new password to turn it back on.",
    );
    expect(actions(rowOf(region, "Password"))).toEqual(["Set a password…"]);
  });

  it("names no way back to a person whose sign-in single sign-on manages", async () => {
    const me = meWith({ locks: ["password"] }, { sso_only: true });
    const { region } = mount(new Fake().answer("me", ok(me)));
    await ready(region);
    expect(stateOf(region, "Password")).toBe(
      "Turned off in new browsersPassword was turned off in browsers you have not signed in on, after many failed attempts there.",
    );
    expect(actions(rowOf(region, "Password"))).toEqual([]);
  });

  it("names the provider from the state's oidc_provider", async () => {
    const fake = new Fake().answer("me", ok(meWith({}, { sso_only: true }))).always(
      "state",
      ok({
        ...noSSO(everyMethod),
        setup_required: false,
        passkeys: true,
        oidc_provider: "Okta",
        secure: true,
      }),
    );
    const { region } = mount(fake);
    await ready(region);
    expect(region.textContent).toContain("Okta manages how you sign in.");
  });

  it("hides every local-method form while the provider manages sign-in, except for an owner", async () => {
    const fake = new Fake().answer("me", ok(meWith({}, { sso_only: true })));
    const { region } = mount(fake);
    await ready(region);
    expect(actions(rowOf(region, "Password"))).toEqual([]);
    expect(actions(rowOf(region, "Passkeys"))).toEqual([]);
    expect(region.textContent).toContain("Authelia manages how you sign in.");
    document.body.replaceChildren();
    // Nothing they do not have is named, since they cannot set it up.
    const none = { password: false, passkey_count: 0, recovery_code: false };
    const bare = mount(
      new Fake().answer("me", ok(meWith(none, { sso_only: true }))).answer("passkeys", ok([])),
    );
    await ready(bare.region);
    expect(
      [...bare.region.querySelectorAll("[data-part='methods'] tbody th")].map(
        (th) => th.textContent,
      ),
    ).toEqual(["Single sign-on"]);
    document.body.replaceChildren();
    const owner = mount(new Fake().answer("me", ok(meWith({}, { sso_only: true, owner: true }))));
    await ready(owner.region);
    expect(actions(rowOf(owner.region, "Password"))).toContain("Change password…");
  });

  it("links the provider by opening its address, and asks on the way back before it does", async () => {
    const fake = new Fake().answer(
      "me",
      ok(meWith({ oidc_linked: false }, { can_link_oidc: true })),
    );
    const { region, went } = mount(fake, { redirect: "/settings/account" });
    await ready(region);
    await press(rowOf(region, "Single sign-on"), "Link Authelia");
    await vi.waitFor(() => {
      expect(went).toEqual(["https://id.example/authorize?state=link"]);
    });
    expect(fake.named("oidcStartLink")[0]?.args).toEqual([{ redirect: "/settings/account" }]);
    document.body.replaceChildren();
    const returned = new Fake();
    const back = mount(returned, { search: "?oidc=link" });
    await ready(back.region);
    const asked = await dialogOf("Link Authelia to your account?");
    expect(asked.textContent).toContain(
      "Once linked, this account at Authelia can sign in here as you.",
    );
    expect(factsOf(asked)).toEqual([
      ["Account at Authelia", "mika@example.com"],
      ["Account here", "mika"],
    ]);
    expect(returned.named("oidcLinkPending")).toHaveLength(0);
    const reads = returned.named("me").length;
    await userEvent.click(button(asked, "Link"));
    await vi.waitFor(() => {
      expect(noticeOf(back.region)).toBe("Authelia is linked. You can sign in with it.");
    });
    expect(returned.named("oidcLinkPending").map(({ args }) => args)).toEqual([
      [{ attempt: "attempt-1" }],
    ]);
    await vi.waitFor(() => {
      expect(returned.named("me").length).toBeGreaterThan(reads);
    });
  });

  it("asks nobody to link who came since the page was drawn", async () => {
    const fake = new Fake().answer("oidcPending", noAnswer);
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    fake.always("me", SOMEBODY);
    await userEvent.click(button(region, "Retry"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it.each([
    [
      "without an answer",
      noAnswer,
      "The app is not answering. Check your connection, then try again.",
    ],
    [
      "for one that is linked already",
      refuse(409, "auth_already_linked"),
      "Your account already has a single sign-on identity. Unlink it first.",
    ],
  ])("reads the account again after a link %s", async (_, answer, said) => {
    const fake = new Fake().answer("oidcLinkPending", answer);
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    const asked = await dialogOf("Link Authelia to your account?");
    const reads = fake.named("me").length;
    await userEvent.click(button(asked, "Link"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(said);
    });
    await vi.waitFor(() => {
      expect(fake.named("me").length).toBeGreaterThan(reads);
    });
  });

  it("says so when the provider gave no name for the account to link", async () => {
    const fake = new Fake().answer(
      "oidcPending",
      ok({ attempt: "attempt-1", issuer: "https://id.example", can_create: false, fresh: true }),
    );
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    const asked = await dialogOf("Link Authelia to your account?");
    expect(factsOf(asked)[0]).toEqual(["Account at Authelia", "Authelia gave no name"]);
  });

  it("links nothing on Not now", async () => {
    const fake = new Fake();
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    const asked = await dialogOf("Link Authelia to your account?");
    await userEvent.click(button(asked, "Not now"));
    await vi.waitFor(() => {
      expect(asked.isConnected).toBe(false);
    });
    expect(fake.named("oidcLinkPending")).toHaveLength(0);
    expect(noticeOf(region)).toBe("");
  });

  // No answer asks for the password here: a confirmation renews the session, which ends the link.
  it.each([
    [
      refuse(403, "auth_recent_auth_required"),
      "Linking Authelia needs a recent sign-in. Choose Link Authelia again to confirm it is you.",
    ],
    [
      refuse(400, "auth_oidc_failed", "confirm_required"),
      "Your sign-in with Authelia ended before it was linked. Choose Link Authelia again.",
    ],
    [
      refuse(404, "not_found"),
      "Your sign-in with Authelia ended before it was linked. Choose Link Authelia again.",
    ],
    [refuse(409, "auth_identity_taken"), "That identity is linked to another account."],
  ])("says why a link was refused, and asks for no password: %o", async (answer, said) => {
    const fake = new Fake().answer("oidcLinkPending", answer);
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    await userEvent.click(button(await dialogOf("Link Authelia to your account?"), "Link"));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(said);
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(fake.named("oidcLinkPending")).toHaveLength(1);
  });

  it("asks nothing once the sign-in at the provider has ended", async () => {
    const fake = new Fake().answer("oidcPending", refuse(404, "not_found"));
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "Your sign-in with Authelia ended before it was linked. Choose Link Authelia again.",
      );
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("reads the waiting link again after no answer, and asks then", async () => {
    const fake = new Fake().answer("oidcPending", noAnswer);
    const { region } = mount(fake, { search: "?oidc=link" });
    await ready(region);
    await userEvent.click(button(region, "Retry"));
    await dialogOf("Link Authelia to your account?");
    expect(noticeOf(region)).toBe("");
  });

  it("names the account that is linked at the provider", async () => {
    const me = meWith({ oidc_linked: true });
    const named = { ...me, user: { ...me.user, oidc_name: "kim@example.org" } };
    const { region } = mount(new Fake().answer("me", ok(named)));
    await ready(region);
    expect(stateOf(region, "Single sign-on")).toBe("Linked to Authelia as kim@example.org");
  });

  it("holds a pressed action that writes at once in the continuation for a single sign-on step-up", async () => {
    const fake = new Fake().answer("registerPasskey", {
      kind: "failed",
      error: refuse(403, "auth_recent_auth_required"),
    });
    const { region, went } = mount(fake, { redirect: "/settings/account" });
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    await userEvent.click(button(await dialogOf("Confirm it is you"), "Use Authelia"));
    await vi.waitFor(() => {
      expect(went).toHaveLength(1);
    });
    expect(fake.named("continuation.put")[0]?.args[0]).toEqual({
      screen: "security",
      action: "passkey-add",
      user: 1,
    });
  });

  it("only focuses a held action that writes at once on Continue, and sends nothing", async () => {
    const fake = new Fake();
    fake.continued = { screen: "security", action: "passkey-add", user: 1 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(document.activeElement?.getAttribute("data-cp-action")).not.toBe("passkey-add");
    await userEvent.click(button(region, "Continue: Add a passkey"));
    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute("data-cp-action")).toBe("passkey-add");
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("registerPasskey")).toHaveLength(0);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("offers no held action another account began", async () => {
    const fake = new Fake();
    fake.continued = { screen: "security", action: "passkey-add", user: 2 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(region.textContent).not.toContain("Continue:");
  });

  it("ends on Continue once another account signed in", async () => {
    const held = meWith({
      second_factor_held: true,
      totp: { enrolled: true, usable: true, removable: true },
    });
    const fake = new Fake().always("me", ok(held));
    fake.continued = { screen: "security", action: "passkey-add", user: 1 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await ready(region);
    const go = await vi.waitFor(() => button(region, "Continue: Add a passkey"));
    fake.always("me", SOMEBODY);
    await userEvent.click(go);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(SOMEBODY_ELSE);
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(region.textContent).not.toContain("Continue:");
  });

  it("offers a held action once a first read of the account that failed is tried again", async () => {
    const fake = new Fake().answer("me", refuse(503, "accounts_unavailable"));
    fake.continued = { screen: "security", action: "passkey-add", user: 1 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await userEvent.click(await vi.waitFor(() => button(region, "Retry")));
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    expect(button(region, "Continue: Add a passkey")).toBeDefined();
  });

  it("says the identity is confirmed for a held action another account began, after Access settings took the return", async () => {
    const fake = new Fake();
    fake.continued = { screen: "security", action: "passkey-add", user: 2 };
    const before = location.href;
    const settings = new AbortController();
    history.replaceState(null, "", `?oidc=stepped_up&continue=${"n".repeat(22)}`);
    try {
      const box = document.createElement("div");
      document.body.append(box);
      mountAccessSettings(box, {
        client: fake.client,
        app: "Release tracker",
        navigate: () => undefined,
        signal: settings.signal,
      });
      const { region } = mount(fake);
      await ready(region);
      await vi.waitFor(() => {
        expect(noticeOf(region)).toBe("Identity confirmed.");
      });
      await new Promise((done) => setTimeout(done, 50));
      expect(region.textContent).not.toContain("Continue:");
      expect(noticeOf(box)).toBe("");
    } finally {
      settings.abort();
      history.replaceState(null, "", before);
    }
  });

  it("reopens a held Add a passkey's proof form on Continue, empty, and registers nothing by itself", async () => {
    const fake = new Fake().always(
      "me",
      ok(
        meWith({
          second_factor_held: true,
          totp: { enrolled: true, usable: true, removable: true },
        }),
      ),
    );
    fake.continued = { screen: "security", action: "passkey-add", user: 1 };
    const { region } = mount(fake, { search: `?oidc=stepped_up&continue=${"n".repeat(22)}` });
    await ready(region);
    await new Promise((done) => setTimeout(done, 50));
    expect(document.querySelector("dialog[open]")).toBeNull();
    await userEvent.click(button(region, "Continue: Add a passkey"));
    const d = await dialogOf("Confirm with your second factor");
    expect(field(d, "code").value).toBe("");
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("registerPasskey")).toHaveLength(0);
  });

  it("says the identity is confirmed on a step-up's return that holds no action", async () => {
    const { region } = mount(new Fake(), { search: "?oidc=stepped_up" });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Identity confirmed.");
    });
    expect(region.textContent).not.toContain("Continue:");
  });

  it("reads no continuation from a page that is no step-up's return", async () => {
    const fake = new Fake();
    fake.continued = { screen: "security", action: "oidc-unlink", user: 1 };
    const { region } = mount(fake, { search: `?continue=${"n".repeat(22)}` });
    await ready(region);
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("continuation.take")).toHaveLength(0);
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("offers no held action on a return that also failed", async () => {
    const fake = new Fake();
    fake.continued = { screen: "security", action: "passkey-add", user: 1 };
    const { region } = mount(fake, {
      search: `?oidc=stepped_up&auth_error=auth_oidc_failed&continue=${"n".repeat(22)}`,
    });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "Single sign-on did not finish. Try again, or sign in another way.",
      );
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(region.textContent).not.toContain("Continue:");
  });

  it.each([
    ["auth_identity_taken", "That identity is linked to another account."],
    ["auth_already_linked", "Your account already has a single sign-on identity. Unlink it first."],
  ])("words a link that comes back failed with %s", async (code, said) => {
    const { region } = mount(new Fake(), { search: `?auth_error=${code}` });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(said);
    });
  });

  // access sends a link's or step-up's failure back to the page it began on.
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
  ])("words a link or step-up return of %s", async (code, said) => {
    const { region } = mount(new Fake(), { search: `?auth_error=${code}` });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(said);
    });
    expect(location.search).not.toContain("auth_error");
  });

  it("says the app did not accept the account a link or step-up signed in", async () => {
    const { region } = mount(new Fake(), { search: "?auth_error=auth_forbidden" });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("This app did not accept this sign-in. Ask an administrator.");
    });
  });

  it("asks for the link again when its return needs a recent sign-in", async () => {
    const { region } = mount(new Fake(), { search: "?auth_error=auth_recent_auth_required" });
    await ready(region);
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(
        "Linking Authelia needs a recent sign-in. Choose Link Authelia again to confirm it is you.",
      );
    });
  });

  it.each([
    ["under single sign-on only", { sso_only: true }, {}, "only", false],
    ["an owner under single sign-on only", { owner: true }, {}, "only", true],
    [
      "with no password and no passkey",
      {},
      { password: false, passkey_count: 0 },
      "alongside",
      false,
    ],
    ["with a password alone", {}, { passkey_count: 0 }, "alongside", true],
    ["with a passkey alone", {}, { password: false }, "alongside", true],
    ["whose own ways sleep while linked", { sso_only: true }, {}, "for_linked", true],
  ] as const)("offers Unlink where access takes it: %s", async (_, me, methods, sso, offered) => {
    const fake = new Fake()
      .always("state", ok({ ...everyMethod, sso }))
      .always("me", ok(meWith(methods, me)));
    const { region } = mount(fake);
    await ready(region);
    const row = rowOf(region, "Single sign-on");
    expect(row.cells[1]?.textContent).toBe("Linked to Authelia");
    expect(actions(row)).toEqual(offered ? ["Unlink Authelia…"] : []);
  });

  it("unlinks after a danger question", async () => {
    const { fake, region } = mount();
    await ready(region);
    await press(rowOf(region, "Single sign-on"), "Unlink Authelia…");
    await answerQuestion("Unlink Authelia?", "Unlink");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe("Authelia is unlinked.");
    });
    expect(fake.named("oidcUnlink")).toHaveLength(1);
  });
});

describe("mountSecurity: a page left with a form open", () => {
  it("empties the typed passwords and codes, and the browser keeps a saved one all the same", async () => {
    const { region, fake } = mount();
    await ready(region);
    await press(rowOf(region, "Password"), "Change password…");
    const d = await dialogOf("Change password");
    await userEvent.fill(field(d, "current_password"), "lantern harbour");
    await userEvent.fill(field(d, "password"), "a quiet copper kettle");
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect([field(d, "current_password").value, field(d, "password").value]).toEqual(["", ""]);
    await userEvent.fill(field(d, "current_password"), "lantern harbour");
    await userEvent.fill(field(d, "password"), "a quiet copper kettle");
    await userEvent.click(button(d, "Save password"));
    await vi.waitFor(() => {
      expect(fake.named("storePasswordCredential").map((c) => c.args)).toEqual([
        ["mika", "a quiet copper kettle"],
      ]);
    });
    expect([field(d, "current_password").value, field(d, "password").value]).toEqual(["", ""]);
  });
});

describe("mountSecurity: a page that cannot run a passkey", () => {
  const REFUSED =
    "The browser refused passkeys on this page, so it no longer offers them. Open the app at its HTTPS hostname, or if this is it, ask its admin to check its public URL and certificate.";

  it("drops Add a passkey for the page's life once the browser refuses it for the page", async () => {
    const fake = new Fake().answer("registerPasskey", { kind: "failed", error: "SecurityError" });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(REFUSED);
    });
    expect(actions(rowOf(region, "Passkeys"))).not.toContain("Add a passkey");
    endScreen();
    region.remove();
    const again = mount();
    await ready(again.region);
    expect(actions(rowOf(again.region, "Passkeys"))).not.toContain("Add a passkey");
    expect(noticeOf(again.region)).toBe("");
  });

  it("drops Use a passkey from the proof dialog once the browser refuses it, keeping the code", async () => {
    const fake = new Fake()
      .answer(
        "me",
        ok(
          meWith({
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer("passkeyProof", { kind: "failed", error: "SecurityError" });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(REFUSED);
    });
    expect(words(d)).toEqual(["Cancel", "Confirm"]);
    expect(field(d, "code")).toHaveFocus();
  });

  it("moves focus to Cancel once the browser refuses a passkey-only proof", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith({ second_factor_held: true })))
      .answer("passkeyProof", { kind: "failed", error: "SecurityError" });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(REFUSED);
    });
    expect(words(d)).toEqual(["Cancel"]);
    expect(button(d, "Cancel")).toHaveFocus();
  });

  it("keeps Add a passkey on a page that can run one", async () => {
    const { region } = mount();
    await ready(region);
    expect(actions(rowOf(region, "Passkeys"))).toContain("Add a passkey");
  });

  it("offers no refused passkey when Add's proof opens again after Cancel", async () => {
    const fake = new Fake()
      .always(
        "me",
        ok(
          meWith({
            recovery_code: true,
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer("passkeyProof", { kind: "failed", error: "SecurityError" });
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Passkeys"), "Add a passkey");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(REFUSED);
    });
    await userEvent.click(button(d, "Cancel"));
    await vi.waitFor(() => {
      expect(actions(rowOf(region, "Passkeys"))).not.toContain("Add a passkey");
    });
    await press(rowOf(region, "Recovery code"), "Replace recovery code…");
    await answerQuestion("Replace your recovery code?", "Replace code");
    const again = await dialogOf("Confirm with your second factor");
    expect(words(again)).toEqual(["Cancel", "Confirm"]);
    expect(fake.named("passkeyProof")).toHaveLength(1);
  });

  it("marks a proof's code the server could not read, then drops the code once apps are turned off, keeping the passkey", async () => {
    const fake = new Fake()
      .always(
        "me",
        ok(
          meWith({
            recovery_code: true,
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer(
        "regenerateRecoveryCode",
        refuse(400, "invalid_body"),
        refuse(403, "auth_totp_disabled"),
      );
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Recovery code"), "Replace recovery code…");
    await answerQuestion("Replace your recovery code?", "Replace code");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.fill(field(d, "code"), "246810");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(errorOf(field(d, "code"))).toBe("Enter the 6 digits from your authenticator app.");
    });
    await userEvent.fill(field(d, "code"), "246811");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe("Authenticator apps were just turned off in this app.");
    });
    expect(words(d)).toEqual(["Use a passkey", "Cancel"]);
  });

  it("ends the screen when the session ended before a proof's passkey", async () => {
    const fake = new Fake()
      .always("me", ok(meWith({ recovery_code: true, second_factor_held: true })))
      .answer("passkeyProof", { kind: "failed", error: refuse(401, "auth_session_expired") });
    const { region, went } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Recovery code"), "Replace recovery code…");
    await answerQuestion("Replace your recovery code?", "Replace code");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=session-ended"]);
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
  });

  it("closes the proof on a locked code once the refused passkey is gone, recommending no passkey", async () => {
    const fake = new Fake()
      .always(
        "me",
        ok(
          meWith({
            recovery_code: true,
            second_factor_held: true,
            totp: { enrolled: true, usable: true, removable: true },
          }),
        ),
      )
      .answer("passkeyProof", { kind: "failed", error: "SecurityError" })
      .answer("regenerateRecoveryCode", refuse(401, "auth_code_invalid", "method_locked"));
    const { region } = mount(fake);
    await ready(region);
    await press(rowOf(region, "Recovery code"), "Replace recovery code…");
    await answerQuestion("Replace your recovery code?", "Replace code");
    const d = await dialogOf("Confirm with your second factor");
    await userEvent.click(button(d, "Use a passkey"));
    await vi.waitFor(() => {
      expect(noticeOf(d)).toBe(REFUSED);
    });
    await userEvent.fill(field(d, "code"), "246810");
    await userEvent.click(button(d, "Confirm"));
    await vi.waitFor(() => {
      expect(d.isConnected).toBe(false);
    });
    expect(document.body.textContent).not.toContain("Sign in with a passkey");
  });

  it("offers no Remove password when the only passkey belongs to another address", async () => {
    const fake = new Fake()
      .answer("me", ok(meWith({ oidc_linked: false })))
      .answer("passkeys", ok([{ ...PHONE, rp_id: "tracker.example" }]));
    const { region } = mount(fake);
    await ready(region);
    expect(actions(rowOf(region, "Password"))).toEqual(["Change password…"]);
  });

  it("keeps Remove password with a passkey this page can run", async () => {
    const fake = new Fake().answer("me", ok(meWith({ oidc_linked: false })));
    const { region } = mount(fake);
    await ready(region);
    expect(actions(rowOf(region, "Password"))).toContain("Remove password…");
  });
});

describe("mountSecurity: once it ends", () => {
  it.each([
    ["me", [1, 0]],
    ["passkeys", [1, 1]],
  ] as const)(
    "reads nothing more when it ends while its first load waits for %s, and its refresh settles",
    async (held, calls) => {
      const fake = new Fake().always("me", ok(meWith()));
      const release = fake.hold(held);
      const life = new AbortController();
      const { screen, region } = mount(fake, { parts: ["passkeys"], signal: life.signal });
      await vi.waitFor(() => {
        expect(fake.named(held)).toHaveLength(1);
      });
      const refreshed = screen.refresh();
      life.abort();
      await refreshed;
      expect(region.hasAttribute("aria-busy")).toBe(false);
      release();
      await nextTask();
      expect([fake.named("me").length, fake.named("passkeys").length]).toEqual(calls);
    },
  );

  it("settles its refresh at its end even when a host listener stops the abort event first", async () => {
    const fake = new Fake();
    fake.hold("me");
    const life = new AbortController();
    life.signal.addEventListener("abort", (e) => {
      e.stopImmediatePropagation();
    });
    const { screen } = mount(fake, { signal: life.signal });
    await vi.waitFor(() => {
      expect(fake.named("me")).toHaveLength(1);
    });
    const refreshed = screen.refresh();
    life.abort();
    await expect(refreshed).resolves.toBeUndefined();
  });
});

class Reentrant extends Fake {
  reenter: (() => void) | undefined;

  override call(name: string, args: readonly unknown[]): Promise<unknown> {
    const answer = super.call(name, args);
    if (name === "me" && this.named("me").length === 2) {
      this.reenter?.();
    }
    return answer;
  }
}

describe("mountSecurity: a refresh from inside its own read", () => {
  it("reads the passkeys once when its host refreshes inside Retry's account read", async () => {
    const fake = new Reentrant().answer("me", refuse(503, "accounts_unavailable"));
    const { region, screen } = mount(fake);
    let again: Promise<void> | undefined;
    fake.reenter = () => {
      again = screen.refresh();
    };
    await vi.waitFor(() => {
      expect(button(region, "Retry")).toBeDefined();
    });
    await userEvent.click(button(region, "Retry"));
    await ready(region);
    await expect(again).resolves.toBeUndefined();
    expect([fake.named("me").length, fake.named("passkeys").length]).toEqual([3, 1]);
  });
});
