import type { BrowserView, SessionView } from "@cplieger/access";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { deviceName } from "./device.js";
import { leaveAndReturn } from "./test-helpers/cached.js";
import { HERE, Fake, noAnswer, ok, refuse } from "./test-helpers/fake.js";
import {
  actions,
  answerQuestion,
  button,
  dialogOf,
  errorOf,
  mount,
  noticeOf,
  press,
  useScreen,
} from "./test-helpers/security.js";
import { defaultAccountWords } from "./words.js";

useScreen();

const PHONE_SESSION: SessionView = {
  ...HERE,
  id: "s2",
  label: "Mika's phone",
  user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Safari/604.1",
  last_ip: "198.51.100.23",
  last_activity: "2026-11-14T08:00:00Z",
  current: false,
};

const LAN: SessionView = {
  ...HERE,
  id: "s3",
  user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
  last_ip: "192.0.2.14",
  method: "password",
  last_activity: "2026-11-13T08:00:00Z",
  current: false,
};

/** The sessions table's rows, once it is drawn. */
const sessionRows = (region: HTMLElement): Promise<HTMLTableRowElement[]> =>
  vi.waitFor(() => {
    const rows = [
      ...region.querySelectorAll<HTMLTableRowElement>("[data-part='sessions'] tbody tr"),
    ];
    expect(rows.length).toBeGreaterThan(0);
    return rows;
  });

const sessionsSection = (region: HTMLElement): HTMLElement =>
  region.querySelector("[data-part='sessions']")?.closest("section") as HTMLElement;

const three = (): Fake => new Fake().answer("sessions", ok([LAN, PHONE_SESSION, HERE]));

describe("mountSecurity: sessions", () => {
  it("takes a session away that was signed out though the answer got lost", async () => {
    const fake = new Fake()
      .answer("sessions", ok([PHONE_SESSION, HERE]), ok([HERE]))
      .answer("revokeSession", noAnswer);
    const { region } = mount(fake, { parts: ["sessions"] });
    const [, phone] = await sessionRows(region);
    await press(phone as HTMLTableRowElement, "Sign out Mika's phone");
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(1);
    });
    expect(noticeOf(sessionsSection(region))).toContain("The app is not answering.");
  });

  it("lists this device first, then the others by their last activity", async () => {
    const { region } = mount(three(), { parts: ["sessions", "session-rename"] });
    const rows = await sessionRows(region);
    expect(rows.map((r) => r.cells[0]?.querySelector("span")?.textContent)).toEqual([
      "Firefox on Linux",
      "Mika's phone",
      "Chrome on Windows",
    ]);
    expect(rows[0]?.cells[0]?.textContent).toContain("This device");
    expect(rows[0]?.cells[1]?.textContent).toBe("a passkey");
    expect(rows[0]?.cells[4]?.querySelector(".cp-mono")?.textContent).toBe("192.0.2.10");
    expect(rows[0]?.cells[3]?.querySelector("time")?.dateTime).toBe("2026-11-14T09:30:00.000Z");
    expect(rows[2]?.cells[0]?.querySelector(".cp-state")).toBeNull();
    expect(actions(rows[1] as HTMLElement)).toEqual(["Rename…", "Sign out"]);
    expect(region.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("marks a session signed in on a trusted device, beside This device where it is both", async () => {
    const list = [
      { ...HERE, trusted_device: true },
      { ...PHONE_SESSION, trusted_device: true },
      LAN,
    ];
    const { region } = mount(new Fake().answer("sessions", ok(list)), { parts: ["sessions"] });
    const lines = (await sessionRows(region)).map((r) =>
      [...(r.cells[0]?.querySelectorAll("small") ?? [])].map((s) => s.textContent),
    );
    expect(lines).toEqual([["This device", "Trusted device"], ["Trusted device"], []]);
  });

  it("keeps the offset of a last activity whose UTC year HTML cannot spell", async () => {
    const fake = new Fake().answer(
      "sessions",
      ok([
        { ...LAN, last_activity: "0001-01-01T00:00:00+01:00" },
        { ...PHONE_SESSION, last_activity: "0000-06-01T00:00:00Z" },
        { ...HERE, last_activity: "9999-12-31T23:00:00-05:00" },
      ]),
    );
    const { region } = mount(fake, { parts: ["sessions"] });
    const rows = await sessionRows(region);
    expect(rows.map((r) => r.cells[3]?.querySelector("time")?.dateTime)).toEqual([
      "9999-12-31T23:00:00.000-05:00",
      "0001-01-01T00:00:00.000+01:00",
      undefined,
    ]);
    expect(rows[2]?.cells[3]?.textContent).not.toBe("");
  });

  it("shows when each session signed in, and an unknown time when the provider stated none", async () => {
    const { auth_time: _, ...sso } = { ...PHONE_SESSION, method: "oidc" };
    const { region } = mount(new Fake().answer("sessions", ok([sso, HERE])), {
      parts: ["sessions"],
    });
    const rows = await sessionRows(region);
    const head = region.querySelectorAll("[data-part='sessions'] thead th");
    expect(head[2]?.textContent).toBe("Signed in");
    expect(rows[0]?.cells[2]?.querySelector("time")?.dateTime).toBe("2026-11-14T09:00:00.000Z");
    expect(rows[1]?.cells[2]?.textContent).toBe("Unknown");
    expect(rows[1]?.cells[2]?.querySelector("time")).toBeNull();
  });

  it("shows when a session last confirmed it is you, under its sign-in, only when that is later", async () => {
    const { auth_time: _, ...sso } = {
      ...PHONE_SESSION,
      method: "oidc",
      step_up_time: "2026-11-14T08:30:00Z",
    };
    const fake = new Fake().answer(
      "sessions",
      ok([
        { ...HERE, step_up_time: "2026-11-14T09:20:00Z" },
        sso,
        { ...LAN, step_up_time: "2026-11-14T09:00:00Z" },
        { ...LAN, id: "s4", step_up_time: "2026-11-14T08:00:00Z" },
      ]),
    );
    const { region } = mount(fake, { parts: ["sessions"] });
    const rows = await sessionRows(region);
    /** Each line under a row's sign-in time, as its lead words and its instant. */
    const lines = (row: HTMLTableRowElement | undefined) =>
      [...(row?.cells[2]?.querySelectorAll("small") ?? [])].map((line) => ({
        confirmed: line.textContent.startsWith("Last confirmed "),
        at: line.querySelector("time")?.dateTime,
      }));
    expect(rows[0]?.cells[2]?.querySelector("time")?.dateTime).toBe("2026-11-14T09:00:00.000Z");
    expect(lines(rows[0])).toEqual([{ confirmed: true, at: "2026-11-14T09:20:00.000Z" }]);
    expect(rows[1]?.cells[2]?.textContent).toMatch(/^UnknownLast confirmed /);
    expect(lines(rows[1])).toEqual([{ confirmed: true, at: "2026-11-14T08:30:00.000Z" }]);
    expect(lines(rows[2])).toEqual([]);
    expect(lines(rows[3])).toEqual([]);
  });

  it("offers no Rename without its route", async () => {
    const { region } = mount(three(), { parts: ["sessions"] });
    const rows = await sessionRows(region);
    expect(actions(rows[1] as HTMLElement)).toEqual(["Sign out Mika's phone"]);
  });

  it("renames a session in its cell, and an empty name puts back the browser's", async () => {
    const fake = new Fake().answer(
      "sessions",
      ok([LAN, PHONE_SESSION, HERE]),
      ok([LAN, PHONE_SESSION, { ...HERE, label: "Desk" }]),
    );
    const { region, ran } = mount(fake, { parts: ["sessions", "session-rename"] });
    const rows = await sessionRows(region);
    await press(rows[0] as HTMLElement, "Rename…");
    const input = region.querySelector<HTMLInputElement>("[data-part='sessions'] input");
    expect(input?.getAttribute("aria-label")).toBe("Rename Firefox on Linux");
    expect(input?.placeholder).toBe("Firefox on Linux");
    await userEvent.keyboard("Desk{Enter}");
    await vi.waitFor(() => {
      expect(fake.named("renameSession")[0]?.args).toEqual(["s1", { name: "Desk" }]);
    });
    expect(ran).toContain("auth.session_rename");
    await vi.waitFor(async () => {
      const [first] = await sessionRows(region);
      expect(first?.cells[0]?.querySelector("span")?.textContent).toBe("Desk");
    });

    await press((await sessionRows(region))[1] as HTMLElement, "Rename…");
    await userEvent.keyboard("{Control>}a{/Control}{Backspace}{Enter}");
    await vi.waitFor(() => {
      expect(fake.named("renameSession")[1]?.args).toEqual(["s2", { name: "" }]);
    });
  });

  it("puts a refused name on its field", async () => {
    const fake = three().answer("renameSession", refuse(400, "invalid_body", "label_too_long"));
    const { region } = mount(fake, { parts: ["sessions", "session-rename"] });
    await press((await sessionRows(region))[1] as HTMLElement, "Rename…");
    await userEvent.keyboard("{Control>}a{/Control}Phone{Enter}");
    await vi.waitFor(() => {
      const input = region.querySelector<HTMLInputElement>("[data-part='sessions'] input");
      expect(errorOf(input as HTMLInputElement)).toBe("Use at most 128 characters.");
    });
  });

  it("says a refused label may hold characters a name cannot use", async () => {
    const fake = three().answer(
      "renameSession",
      refuse(400, "invalid_body", "label_disallowed_character"),
    );
    const { region } = mount(fake, { parts: ["sessions", "session-rename"] });
    await press((await sessionRows(region))[1] as HTMLElement, "Rename…");
    await userEvent.keyboard("{Control>}a{/Control}Phone{Enter}");
    await vi.waitFor(() => {
      const input = region.querySelector<HTMLInputElement>("[data-part='sessions'] input");
      expect(errorOf(input as HTMLInputElement)).toMatch(/emoji made of several symbols/);
    });
  });

  it("signs out another session and reads the list again", async () => {
    const fake = new Fake().answer("sessions", ok([LAN, PHONE_SESSION, HERE]), ok([LAN, HERE]));
    const { region, ran } = mount(fake, { parts: ["sessions"] });
    await press((await sessionRows(region))[1] as HTMLElement, "Sign out Mika's phone");
    await vi.waitFor(() => {
      expect(fake.named("revokeSession")[0]?.args).toEqual(["s2"]);
      expect(noticeOf(sessionsSection(region))).toBe("Mika's phone is signed out.");
    });
    expect(ran).toEqual(["auth.session_revoke"]);
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(2);
    });
  });

  it("keeps a signed-out session gone when an earlier read answers after a later one", async () => {
    const late = Promise.withResolvers<unknown>();
    const fake = new Fake().answer(
      "sessions",
      ok([LAN, PHONE_SESSION, HERE]),
      () => late.promise,
      ok([HERE]),
    );
    const { region } = mount(fake, { parts: ["sessions"] });
    const [, phone, lan] = await sessionRows(region);
    await press(phone as HTMLElement, "Sign out Mika's phone");
    await vi.waitFor(() => {
      expect(fake.named("sessions")).toHaveLength(2);
    });
    await press(lan as HTMLElement, `Sign out ${deviceName(LAN, defaultAccountWords)}`);
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(1);
    });
    late.resolve(ok([LAN, HERE]));
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("sessions")).toHaveLength(3);
    expect(await sessionRows(region)).toHaveLength(1);
  });

  it("reads the list again when the session is already gone", async () => {
    const fake = new Fake()
      .answer("sessions", ok([LAN, PHONE_SESSION, HERE]), ok([LAN, HERE]))
      .answer("revokeSession", refuse(404, "not_found"));
    const { region } = mount(fake, { parts: ["sessions"] });
    await press((await sessionRows(region))[1] as HTMLElement, "Sign out Mika's phone");
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(2);
    });
    expect(fake.named("sessions")).toHaveLength(2);
  });

  it("ends the screen when the person signs this device out", async () => {
    const reasons: string[] = [];
    const { region } = mount(three(), {
      parts: ["sessions"],
      onSignedOut: ({ reason }) => {
        reasons.push(reason);
      },
    });
    await press((await sessionRows(region))[0] as HTMLElement, "Sign out Firefox on Linux");
    await vi.waitFor(() => {
      expect(reasons).toEqual(["signed-out"]);
    });
  });

  it("signs out everywhere else after a danger question counting them", async () => {
    const fake = new Fake().answer("sessions", ok([LAN, PHONE_SESSION, HERE]), ok([HERE]));
    const { region, ran } = mount(fake, { parts: ["sessions"] });
    await sessionRows(region);
    await userEvent.click(button(region, "Sign out everywhere else…"));
    await answerQuestion("Sign out everywhere else?", "Sign out 2 other sessions");
    await vi.waitFor(() => {
      expect(fake.named("revokeOtherSessions")).toHaveLength(1);
      expect(noticeOf(sessionsSection(region))).toBe("Every other session is signed out.");
    });
    expect(ran).toEqual(["auth.sessions_revoke_others"]);
    await vi.waitFor(() => {
      expect(region.textContent).not.toContain("Sign out everywhere else");
    });
  });

  it("sends one sign-out for this device however often it is pressed, and tells the host once", async () => {
    const why: string[] = [];
    const fake = new Fake().always("sessions", ok([HERE]));
    const release = fake.hold("revokeSession");
    const { region } = mount(fake, {
      parts: ["sessions"],
      onSignedOut: ({ reason }) => {
        why.push(reason);
      },
    });
    const [row] = await sessionRows(region);
    const out = button(row!, "Sign out");
    out.click();
    out.click();
    release();
    await vi.waitFor(() => {
      expect(why).toEqual(["signed-out"]);
    });
    fake.always("revokeSession", refuse(401, "auth_session_expired"));
    out.click();
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("revokeSession")).toHaveLength(1);
    expect(why).toEqual(["signed-out"]);
    leaveAndReturn();
    out.click();
    await vi.waitFor(() => {
      expect(why).toEqual(["signed-out", "session-ended"]);
    });
  });

  it("sends no second sign-out for another device while its row still stands", async () => {
    const fake = new Fake().always("sessions", ok([PHONE_SESSION, HERE]));
    const { region } = mount(fake, { parts: ["sessions"] });
    const rows = await sessionRows(region);
    const release = fake.hold("sessions");
    const out = button(rows[1]!, "Sign out");
    out.click();
    await vi.waitFor(() => {
      expect(noticeOf(sessionsSection(region))).toBe("Mika's phone is signed out.");
    });
    out.click();
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("revokeSession")).toHaveLength(1);
    expect(noticeOf(sessionsSection(region))).toBe("Mika's phone is signed out.");
    fake.always("sessions", ok([HERE]));
    release();
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(1);
    });
  });

  it("signs a device out on Retry after a sign-out the app could not do", async () => {
    const fake = new Fake()
      .always("sessions", ok([PHONE_SESSION, HERE]))
      .answer("revokeSession", refuse(503, "accounts_unavailable"));
    const { region } = mount(fake, { parts: ["sessions"] });
    const rows = await sessionRows(region);
    await userEvent.click(button(rows[1]!, "Sign out"));
    await userEvent.click(await vi.waitFor(() => button(sessionsSection(region), "Retry")));
    await vi.waitFor(() => {
      expect(noticeOf(sessionsSection(region))).toBe("Mika's phone is signed out.");
    });
    expect(fake.named("revokeSession")).toHaveLength(2);
  });

  it("reopens the held sign-out question on Continue after a step-up's return, and signs out nothing by itself", async () => {
    const fake = new Fake().answer("sessions", ok([LAN, PHONE_SESSION, HERE]), ok([HERE]));
    fake.continued = { screen: "security", action: "sessions-others", user: 1 };
    const { region } = mount(fake, {
      parts: ["sessions"],
      search: `?oidc=stepped_up&continue=${"n".repeat(22)}`,
    });
    await vi.waitFor(() => {
      expect(button(region, "Continue: Sign out everywhere else")).toBeDefined();
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(document.querySelector("dialog[open]")).toBeNull();
    await userEvent.click(button(region, "Continue: Sign out everywhere else"));
    await dialogOf("Sign out everywhere else?");
    expect(fake.named("revokeOtherSessions")).toHaveLength(0);
    await answerQuestion("Sign out everywhere else?", "Sign out 2 other sessions");
    await vi.waitFor(() => {
      expect(noticeOf(sessionsSection(region))).toBe("Every other session is signed out.");
    });
    expect(fake.named("revokeOtherSessions")).toHaveLength(1);
  });

  it("holds the row whose rename was submitted, not the last Rename pressed", async () => {
    const fake = three().answer("renameSession", refuse(403, "auth_recent_auth_required"));
    const { region, went } = mount(fake, {
      parts: ["sessions", "session-rename", "single-sign-on"],
      redirect: "/settings/account",
    });
    const rows = await sessionRows(region);
    await press(rows[0] as HTMLElement, "Rename…");
    const first = region.querySelector<HTMLInputElement>("[data-part='sessions'] input");
    await press(rows[1] as HTMLElement, "Rename…");
    const inputs = region.querySelectorAll<HTMLInputElement>("[data-part='sessions'] input");
    const target =
      inputs.length > 1 ? (first as HTMLInputElement) : (inputs[0] as HTMLInputElement);
    const id = inputs.length > 1 ? "s1" : "s2";
    target.focus();
    await userEvent.keyboard("Desk{Enter}");
    await userEvent.click(button(await dialogOf("Confirm it is you"), "Use Authelia"));
    await vi.waitFor(() => {
      expect(went).toHaveLength(1);
    });
    expect(fake.named("continuation.put")[0]?.args[0]).toEqual({
      screen: "security",
      action: `session-rename-${id}`,
      user: 1,
    });
  });

  it("holds Sign out everywhere else across its Retry, for the single sign-on return", async () => {
    const fake = three().answer(
      "revokeOtherSessions",
      refuse(503, "accounts_unavailable"),
      refuse(403, "auth_recent_auth_required"),
    );
    const { region, went } = mount(fake, {
      parts: ["sessions", "single-sign-on"],
      redirect: "/settings/account",
    });
    await sessionRows(region);
    await userEvent.click(button(sessionsSection(region), "Sign out everywhere else"));
    await answerQuestion("Sign out everywhere else?", "Sign out 2 other sessions");
    await vi.waitFor(() => {
      expect(button(sessionsSection(region), "Retry")).toBeDefined();
    });
    await userEvent.click(button(sessionsSection(region), "Retry"));
    await userEvent.click(button(await dialogOf("Confirm it is you"), "Use Authelia"));
    await vi.waitFor(() => {
      expect(went).toHaveLength(1);
    });
    expect(fake.named("continuation.put")[0]?.args[0]).toEqual({
      screen: "security",
      action: "sessions-others",
      user: 1,
    });
  });

  it("reopens a held rename empty on Continue, and saves nothing by itself", async () => {
    const fake = three();
    fake.continued = { screen: "security", action: "session-rename-s2", user: 1 };
    const { region } = mount(fake, {
      parts: ["sessions", "session-rename"],
      search: `?oidc=stepped_up&continue=${"n".repeat(22)}`,
    });
    await vi.waitFor(() => {
      expect(button(region, "Continue: Rename")).toBeDefined();
    });
    expect(region.querySelector("[data-part='sessions'] input")).toBeNull();
    await userEvent.click(button(region, "Continue: Rename"));
    await vi.waitFor(() => {
      expect(region.querySelector<HTMLInputElement>("[data-part='sessions'] input")?.value).toBe(
        "",
      );
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(fake.named("renameSession")).toHaveLength(0);
  });

  it("offers Retry when the sessions cannot be read, which reads them again", async () => {
    const fake = new Fake().answer("sessions", refuse(503, "accounts_unavailable"));
    const { region } = mount(fake, { parts: ["sessions"] });
    await vi.waitFor(() => {
      expect(noticeOf(region)).toBe(defaultAccountWords["generic.unavailable"]);
    });
    await userEvent.click(button(region, "Retry"));
    expect((await sessionRows(region)).length).toBe(1);
  });
});

describe("deviceName", () => {
  const w = defaultAccountWords;
  it.each([
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0",
      "Edge on Windows",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) Version/18.1 Safari/605.1.15",
      "Safari on macOS",
    ],
    [
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131.0 Mobile Safari/537.36",
      "Chrome on Android",
    ],
    ["Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) Version/18.1 Safari/604.1", "Safari on iPadOS"],
    ["Mozilla/5.0 (X11; Linux x86_64) OPR/114.0 Chrome/130.0 Safari/537.36", "Opera on Linux"],
    ["curl/8.10", "A browser"],
  ])("names %s as %s", (ua, name) => {
    expect(deviceName({ user_agent: ua }, w)).toBe(name);
  });

  it("prefers the session's own label", () => {
    expect(deviceName({ label: "Desk", user_agent: "Firefox/140.0" }, w)).toBe("Desk");
  });
});

describe("mountSecurity: the browsers the account knows", () => {
  const LAPTOP: BrowserView = {
    id: "b9",
    user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.1 Safari/605.1.15",
    last_ip: "192.0.2.77",
    first_used: "2026-03-01T08:00:00Z",
    last_used: "2026-09-01T08:00:00Z",
    signed_in: false,
    current: false,
  };
  const on = (id: string, more: Partial<BrowserView> = {}): BrowserView => ({
    ...LAPTOP,
    id,
    signed_in: true,
    ...more,
  });
  const fake = (): Fake =>
    new Fake()
      .always(
        "sessions",
        ok([
          { ...LAN, browser_id: "b3" },
          { ...HERE, browser_id: "b1" },
        ]),
      )
      .always("browsers", ok([on("b1", { current: true }), on("b3"), LAPTOP]));
  const parts = ["sessions", "browsers"] as const;

  it("stand below the sessions once nobody is signed in there, and one can be forgotten", async () => {
    const client = fake();
    const { region } = mount(client, { parts });
    const rows = await sessionRows(region);
    expect(rows.map((r) => r.cells[0]?.textContent)).toEqual([
      expect.stringContaining("Firefox on Linux"),
      expect.stringContaining("Chrome on Windows"),
      "Safari on macOSSigned out",
    ]);
    client.always("browsers", ok([on("b1", { current: true }), on("b3")]));
    await press(rows[2] as HTMLTableRowElement, "Forget Safari on macOS");
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(2);
    });
    expect(client.named("forgetBrowser").map(({ args }) => args)).toEqual([["b9"]]);
    expect(noticeOf(sessionsSection(region))).toBe(
      "Safari on macOS is forgotten. A sign-in there counts as one in a new browser.",
    );
  });

  it("is forgotten with its session, and this one signs the person out", async () => {
    const client = fake();
    const { region, went } = mount(client, { parts });
    const rows = await sessionRows(region);
    await press(rows[0] as HTMLTableRowElement, "Sign out and forget");
    await vi.waitFor(() => {
      expect(went).toEqual(["/sign-in?arrived=signed-out"]);
    });
    expect(client.named("forgetBrowser").map(({ args }) => args)).toEqual([["b1"]]);
  });

  it("are not forgotten from an older session on this very browser, which would end this one", async () => {
    const older = { ...HERE, id: "s8", current: false, browser_id: "b1" };
    const client = fake().always("sessions", ok([{ ...HERE, browser_id: "b1" }, older]));
    const { region } = mount(client, { parts });
    const [here, old] = await sessionRows(region);
    expect(actions(here as HTMLTableRowElement).join()).toContain("Sign out and forget");
    expect(actions(old as HTMLTableRowElement).join()).not.toContain("forget");
  });

  it("are all forgotten but this one, after a question that says what it does", async () => {
    const client = fake();
    const { region } = mount(client, { parts });
    await sessionRows(region);
    client
      .always("sessions", ok([{ ...HERE, browser_id: "b1" }]))
      .always("browsers", ok([on("b1", { current: true })]));
    await userEvent.click(button(region, "Forget all others…"));
    const d = await dialogOf("Forget every other browser?");
    expect(d.textContent).toContain("Every other session ends");
    await answerQuestion("Forget every other browser?", "Forget 2 browsers");
    await vi.waitFor(() => {
      expect(noticeOf(sessionsSection(region))).toBe("Every other browser is forgotten.");
    });
    expect(client.named("forgetOtherBrowsers")).toHaveLength(1);
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(1);
    });
  });

  it("are no matter where the app has no list of them", async () => {
    const client = three().always("browsers", refuse(404, "not_found"));
    const { region } = mount(client, { parts });
    expect(await sessionRows(region)).toHaveLength(3);
    expect(sessionsSection(region).textContent).not.toContain("Forget");
  });

  it("say that their list cannot be read, beside the sessions, which can be ended", async () => {
    const client = fake().always("browsers", refuse(503, "accounts_unavailable"));
    const { region } = mount(client, { parts });
    await vi.waitFor(() => {
      expect(noticeOf(sessionsSection(region))).not.toBe("");
    });
    const [, lan] = await sessionRows(region);
    expect(actions(lan as HTMLTableRowElement)).toEqual(["Sign out Chrome on Windows"]);
    client.always("browsers", ok([on("b1", { current: true }), on("b3"), LAPTOP]));
    await userEvent.click(button(sessionsSection(region), "Retry"));
    await vi.waitFor(async () => {
      expect(await sessionRows(region)).toHaveLength(3);
    });
    expect(noticeOf(sessionsSection(region))).toBe("");
  });
});
