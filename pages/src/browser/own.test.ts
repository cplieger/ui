// What every app has beside its own pages: the right end of the header, the
// settings and the account.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { userEvent } from "vitest/browser";

import { guardChanges } from "../../../src/forms/form/form.js";
import { runDirect, type SignedOutReason } from "../../../src/screens/account/account.js";
import { Fake, meWith, MIKA, ok } from "../../../src/screens/account/test-helpers/fake.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
import type { Door } from "./door.ts";
import type { Own } from "./own.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["account", "settings"],
  version: "/api/version",
  menu: [{ page: "films", icon: "film", label: "pages.films.title" }],
  pages: [
    {
      page: "films",
      at: "/films",
      title: { words: "pages.films.title" },
      data: {},
      pieces: {},
      zones: { zone: "stack", of: [] },
    },
  ],
  calls: {},
  looks: {},
  again: [],
  words: { "pages.films.title": "Films" },
};
const own: Own = {
  settings: () => import("./own/settings.ts"),
  account: () => import("./own/account.ts"),
};

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
let fake: Fake;
beforeEach(() => {
  localStorage.removeItem("cp-theme");
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  fake = new Fake().always("me", ok(meWith()));
});
// WebKit takes 100 changes of the address in ten seconds, and the next file
// needs its share of them.
afterAll(async () => {
  history.replaceState(null, "", BEFORE);
  if (navigator.vendor.startsWith("Apple")) {
    await new Promise((over) => setTimeout(over, 10_000));
  }
}, 20_000);
afterEach(() => {
  life.abort();
  host.remove();
  localStorage.removeItem("cp-theme");
  delete document.documentElement.dataset["theme"];
  resetActionFramework();
  for (const one of document.querySelectorAll(".cp-toasts, .cp-toast")) {
    one.remove();
  }
});

const doorOf = (me = meWith(), more: Partial<Door> = {}): Program["door"] => {
  const door: Door = {
    lost: ["auth_required"],
    admit: () => Promise.resolve(),
    ask: () => undefined,
    account: () => undefined,
    other: () => undefined,
    confirm: (send) => send(life.signal),
    client: fake.client,
    run: runDirect,
    person: () => me,
    renew: () => Promise.resolve(),
    signOut: () => Promise.resolve(undefined),
    gone: () => undefined,
    ...more,
  };
  return () => door;
};
const open = (address: string, more: Partial<Program> = {}): void => {
  history.replaceState(null, "", address);
  start(host, { plan, endpoints: {}, makers: {}, own, ...more }, life.signal);
};
/** The window is closed, and another can open. */
const leave = (): void => {
  life.abort();
  resetActionFramework();
  life = new AbortController();
};
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const heading = (): string | undefined => host.querySelector("main h1")?.textContent;
/** The section of the settings that is open. */
const section = (): HTMLElement | null =>
  host.querySelector<HTMLElement>("main section[aria-labelledby]:not([hidden])");
const named = (name: string): HTMLElement | undefined =>
  [...host.querySelectorAll<HTMLElement>("a, button")].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent) === name,
  );
const sections = (): string[] =>
  [...host.querySelectorAll(".cp-settings-nav a")].map((one) => one.textContent);

describe("the right end of the header", () => {
  test("has the look, the settings and the person, in this order", async () => {
    open("/films", {
      door: doorOf(meWith({}, { user: { ...MIKA, username: "ada.lovelace@x.example" } })),
    });
    await until(() => expect(heading()).toBe("Films"));
    const tools = [...host.querySelectorAll(".cp-toolbar > :not([popover])")];
    expect(tools.map((one) => one.getAttribute("aria-label") ?? one.textContent)).toEqual([
      "Connected",
      "Dark theme",
      "Settings",
      "ada.lovelace@x.example, account",
    ]);
    expect(host.querySelector(".cp-avatar")?.textContent).toBe("AL");
  });

  test("has no person where nobody signs in", async () => {
    open("/films", { plan: { ...plan, own: ["settings"] }, own: { settings: own.settings } });
    await until(() => expect(heading()).toBe("Films"));
    expect(host.querySelector(".cp-account")).toBeNull();
    named("Settings")?.click();
    await until(() => expect(sections()).toEqual(["General", "About"]));
  });

  test("changes the look with one press, and the settings show the same", async () => {
    open("/settings");
    await until(() => expect(section()?.querySelector("h2")?.textContent).toBe("General"));
    const root = document.documentElement;
    const checked = (): string | undefined =>
      host.querySelector<HTMLInputElement>("main input[type=radio]:checked")?.value;
    expect(checked()).toBe("system");
    expect(host.querySelector("main .cp-segmented")?.textContent).toMatch(/^System \(now \w+\)/u);
    const button = named("Dark theme")!;
    const isDark = root.dataset["theme"] === "dark";
    expect(button.getAttribute("aria-pressed")).toBe(String(isDark));
    button.click();
    await until(() => expect(root.dataset["theme"]).toBe(isDark ? "light" : "dark"));
    expect(checked()).toBe(isDark ? "light" : "dark");
    host.querySelector<HTMLElement>(`main input[value=${isDark ? "dark" : "light"}]`)?.click();
    await until(() => expect(root.dataset["theme"]).toBe(isDark ? "dark" : "light"));
    expect(button.getAttribute("aria-pressed")).toBe(String(isDark));
    host.querySelector<HTMLElement>("main input[value=system]")?.click();
    await until(() => expect(localStorage.getItem("cp-theme")).toBe("system"));
  });
});

describe("the menu of the person", () => {
  const menu = async (): Promise<void> => {
    await until(() => expect(host.querySelector(".cp-account")).not.toBeNull());
    host.querySelector<HTMLElement>(".cp-account")?.click();
    await until(() => expect(host.querySelector("[popover]:popover-open")).not.toBeNull());
  };
  const signOut = (): void =>
    [...host.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find((one) => one.textContent === "Sign out")
      ?.click();

  test("leads to the account, and says who is signed in", async () => {
    open("/films", { door: doorOf() });
    await menu();
    expect(host.querySelector(".cp-menu .cp-list-heading")?.textContent).toBe("Signed in as mika");
    host.querySelector<HTMLElement>(".cp-menu a")?.click();
    await until(() => expect(heading()).toBe("Account and security"));
    expect(location.pathname).toBe("/account");
    expect(document.title).toBe("Account and security · Reel");
    await until(() =>
      expect(host.querySelector("main")?.textContent).toContain("Signed in as mika"),
    );
  });

  test("signs out, and says why when it did not", async () => {
    const leave = vi
      .fn<Door["signOut"]>()
      .mockResolvedValue(undefined)
      .mockResolvedValueOnce("You are still signed in.");
    const gone = vi.fn();
    open("/films", { door: doorOf(meWith(), { signOut: leave, gone }) });
    await menu();
    signOut();
    await until(() => expect(document.body.textContent).toContain("You are still signed in."));
    expect(gone).not.toHaveBeenCalled();
    await menu();
    signOut();
    await until(() => expect(gone).toHaveBeenCalledExactlyOnceWith({ reason: "signed-out" }));
    expect(leave).toHaveBeenCalledTimes(2);
  });

  test("keeps what is typed when the server does not sign out", async () => {
    let answer: (why: string | undefined) => void = () => undefined;
    const gone = vi.fn();
    const leaving = (): Promise<string | undefined> =>
      new Promise((over) => {
        answer = over;
      });
    open("/films", { door: doorOf(meWith(), { signOut: leaving, gone }) });
    await menu();
    const form = document.createElement("form");
    const field = document.createElement("input");
    field.name = "name";
    form.append(field);
    host.querySelector("main")?.append(form);
    guardChanges(form, { signal: life.signal });
    await userEvent.fill(field, "typed");
    signOut();
    const discard = (): HTMLElement | undefined =>
      [...document.querySelectorAll<HTMLElement>("dialog[open] button")].find((one) =>
        one.textContent.startsWith("Discard"),
      );
    await until(() => expect(discard()).toBeDefined());
    discard()?.click();
    // Longer than an answer takes as a rule, so the person sees that it waits.
    const messages = (): string =>
      [...document.querySelectorAll(".cp-toast")].map((one) => one.textContent).join();
    await until(() => expect(messages()).toContain("Waiting for the server"));
    // What is typed now would be asked about by nobody.
    expect(field.matches("[inert] *")).toBe(true);
    answer("You are still signed in.");
    await until(() => expect(messages()).toContain("You are still signed in."));
    await until(() => expect(messages()).not.toContain("Waiting for the server"));
    expect(field.value).toBe("typed");
    expect(field.matches("[inert] *")).toBe(false);
    expect(gone).not.toHaveBeenCalled();
  });
});

describe("the settings", () => {
  test("have an address for each section, and stay one page", async () => {
    open("/settings", { door: doorOf() });
    await until(() => expect(sections()).toEqual(["General", "People", "Security", "About"]));
    expect(heading()).toBe("Settings");
    const page = host.querySelector(".cp-settings-page");
    named("About")?.click();
    await until(() => expect(section()?.querySelector("h2")?.textContent).toBe("About"));
    expect(location.pathname).toBe("/settings/about");
    expect(document.title).toBe("About · Settings · Reel");
    expect(host.querySelector(".cp-settings-page")).toBe(page);
    expect(document.activeElement?.textContent).toBe("About");
    history.back();
    await until(() => expect(section()?.querySelector("h2")?.textContent).toBe("General"));
  });

  test("open at the section of the address, and say when it is not there", async () => {
    open("/settings/about");
    await until(() => expect(section()?.querySelector("h2")?.textContent).toBe("About"));
    leave();
    open("/settings/media-servers");
    await until(() =>
      expect(host.querySelector("main")?.textContent).toContain("There is no such page"),
    );
  });

  test("say what the app is", async () => {
    const fetching = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ api: "3.1", app: "1.4.0" })));
    onTestFinished(() => {
      fetching.mockRestore();
    });
    open("/settings/about");
    await until(() => expect(section()?.textContent).toContain("Reel, version 1.4.0"));
    expect(section()?.querySelector("a")?.getAttribute("href")).toBe(
      "/licenses/THIRD_PARTY_NOTICES.txt",
    );
  });

  test("have people and security only for whoever manages people, and not where there is one", async () => {
    const plain = { ...MIKA, rights: [{ name: "users", counts: false }] };
    open("/settings", { door: doorOf(meWith({}, { user: plain })) });
    await until(() => expect(sections()).toEqual(["General", "About"]));
    leave();
    open("/settings", { door: doorOf(meWith({}, { owner: true, single_user: true })) });
    await until(() => expect(sections()).toEqual(["General", "About"]));
  });

  test("show the people the address names, and all of them after a press on their own link", async () => {
    open("/settings/people?key=12", { door: doorOf() });
    const asked = (): unknown => fake.named("adminUsers").at(-1)?.args[0];
    await until(() => expect(asked()).toEqual({ key: 12 }));
    expect(location.search).toBe("?key=12");
    expect(section()?.querySelector("h2")?.textContent).toBe("People");
    host.querySelector<HTMLElement>('a[href="/settings/people"]')?.click();
    await until(() => expect(location.search).toBe(""));
    await until(() => expect(asked()).not.toEqual({ key: 12 }));
    expect(location.search).toBe("");
  });

  test("have the sections of what the person may do by now", async () => {
    let me = meWith({}, { user: { ...MIKA, rights: [] } });
    const door = doorOf(me, { person: () => me });
    open("/settings", { door });
    await until(() => expect(sections()).toEqual(["General", "About"]));
    me = meWith();
    host.querySelector<HTMLElement>(".cp-account")?.click();
    await until(() => expect(sections()).toEqual(["General", "People", "Security", "About"]));
    named("People")?.click();
    await until(() => expect(section()?.querySelector("h2")?.textContent).toBe("People"));
    me = meWith({}, { user: { ...MIKA, rights: [] } });
    host.querySelector<HTMLElement>(".cp-account")?.click();
    await until(() => expect(sections()).toEqual(["General", "About"]));
    expect(host.querySelector("main")?.textContent).toContain("or you may not see it");
  });

  test("lead from the search to the theme", async () => {
    open("/settings/general?item=theme");
    await until(() => expect(document.activeElement?.getAttribute("name")).toBe("app-theme"));
  });

  test("offer to load the window anew when the file of a section does not come", async () => {
    const reported = vi.fn((event: ErrorEvent) => {
      event.preventDefault();
    });
    window.addEventListener("error", reported);
    onTestFinished(() => {
      window.removeEventListener("error", reported);
    });
    open("/settings/people", {
      door: doorOf(),
      own: { ...own, account: () => Promise.reject(new Error("no such file")) },
    });
    await until(() => expect(section()?.querySelector("button")?.textContent).toBe("Reload"));
    expect(reported).toHaveBeenCalledOnce();
  });
});

describe("what waits for the person", () => {
  const need = (code: string, id: string, facts: unknown, level = "broken") => ({
    code,
    id,
    mark: "1",
    level,
    new: true,
    facts,
  });
  const waiting: Plan = {
    ...plan,
    own: ["account", "needs", "settings"],
    needs: { path: "/api/needs", mute: { right: "operate" } },
    menu: [...plan.menu, { page: "needs", icon: "inbox", label: "pages.needs.title" }],
    conditions: { key_refused: { go: { page: "settings", with: {} } } },
    words: {
      ...plan.words,
      "pages.needs.title": "What waits for you",
      "conditions.key_refused": "{name} refuses the API key.",
      "needs.review": "Your review is asked for.",
    },
  };
  let sent: Request[];
  const fetchFn: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    sent.push(request.clone());
    const items = [
      need("key_refused", "7", { name: "Sonarr" }),
      need("review", "12", undefined, "decide"),
    ];
    const data =
      request.method === "GET"
        ? { at: "2026-12-31T00:00:00Z", total: 2, counts: { new: { true: 2 } }, items }
        : { refused: [] };
    return Promise.resolve(
      new Response(JSON.stringify(data), {
        headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
      }),
    );
  };
  const opened = (address: string, rights: string[]): void => {
    sent = [];
    const me = meWith(
      {},
      { user: { ...MIKA, rights: rights.map((name) => ({ name, counts: true })) } },
    );
    open(address, {
      plan: waiting,
      own: { ...own, needs: () => import("./own/needs.ts") },
      door: doorOf(me),
      fetchFn,
    });
  };
  const entry = (): Element | null => host.querySelector('.cp-nav a[href="/needs"]');

  test("has its number in the menu and in the sign, with the way to its page", async () => {
    opened("/films", ["operate"]);
    await until(() => expect(entry()?.querySelector(".cp-badge")?.textContent).toBe("2"));
    expect(host.querySelector('.cp-status-panel a[href="/needs"]')?.textContent).toContain(
      "2 things wait for you",
    );
    host.querySelector<HTMLElement>('.cp-nav a[href="/needs"]')?.click();
    await until(() => expect(heading()).toBe("What waits for you"));
    const rows = (): string[] =>
      [...host.querySelectorAll("main .cp-list > li")].map((one) => one.textContent);
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain("Sonarr refuses the API key.");
    expect(rows()[1]).toContain("Your review is asked for.");
    expect(host.querySelector('main .cp-list a[href="/settings"]')).not.toBeNull();
  });

  test("can be muted only by whoever has the right for it", async () => {
    opened("/needs", []);
    await until(() => expect(host.querySelectorAll("main .cp-list > li")).toHaveLength(2));
    expect(host.querySelector("main .cp-list [aria-label^='More']")).toBeNull();
    leave();
    opened("/needs", ["operate"]);
    await until(() => expect(host.querySelectorAll("main .cp-list > li")).toHaveLength(2));
    expect(host.querySelector("main .cp-list [aria-label^='More']")).not.toBeNull();
  });
});

describe("a page that ui draws", () => {
  test("gets what the login service has put into the address, once", async () => {
    const gone = vi.fn<(why: { readonly reason: SignedOutReason }) => void>();
    open("/account?auth_error=auth_oidc_conflict", { door: doorOf(meWith(), { gone }) });
    await until(() => expect(host.querySelector("main .cp-notice")).not.toBeNull());
    expect(location.search).toBe("");
  });

  test.each([
    ["/account/password", "password-change"],
    ["/account/passkeys/new", "passkey-add"],
  ])("opens at %s, where a password manager sends a person", async (address, action) => {
    open(address, { door: doorOf() });
    await until(() =>
      expect(
        host
          .querySelector(`main tr:has([data-cp-action="${action}"])`)
          ?.contains(document.activeElement),
      ).toBe(true),
    );
    expect(location.pathname).toBe(address);
  });

  test("asks for no list of people in an app of one person", async () => {
    open("/account", { door: doorOf(meWith({}, { owner: true, single_user: true })) });
    fake.always("me", ok(meWith({}, { owner: true, single_user: true })));
    await until(() => expect(fake.named("adminSecurityLog").length).toBeGreaterThan(0));
    expect(fake.named("adminUsers")).toHaveLength(0);
  });

  test("gets nothing of what came with another page", async () => {
    open("/films?oidc=stepped_up", { door: doorOf() });
    await until(() => expect(heading()).toBe("Films"));
    host.querySelector<HTMLElement>(".cp-account")?.click();
    host.querySelector<HTMLElement>(".cp-menu a")?.click();
    await until(() =>
      expect(host.querySelector("main")?.textContent).toContain("Signed in as mika"),
    );
    expect(host.querySelector("main")?.textContent).not.toContain("confirmed");
  });

  test("offers to load the window anew when its file does not come", async () => {
    const reported = vi.fn((event: ErrorEvent) => {
      event.preventDefault();
    });
    window.addEventListener("error", reported);
    onTestFinished(() => {
      window.removeEventListener("error", reported);
    });
    open("/settings", { own: { settings: () => Promise.reject(new Error("no such file")) } });
    await until(() => expect(host.querySelector("main [role=alert]")).not.toBeNull());
    expect(host.querySelector("main button")?.textContent).toBe("Reload");
    expect(heading()).toBe("Settings");
    await userEvent.keyboard("{Escape}");
    expect(reported).toHaveBeenCalledOnce();
  });
});
