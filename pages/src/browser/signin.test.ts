// The settings of the sign-in under "Security", over access's calls for them.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
import type { Door } from "./door.ts";
import { signInIn } from "./own/signin.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const HOME = "https://home.example.org";
const NOTES = "https://notes.example.org";
const label = (section: string, name: string) => `fields.signin.${section}.save.${name}`;
const access = { access: { class: "scoped", right: "view" } };
const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["settings"],
  signin: [
    {
      name: "address",
      of: "signin",
      label: "pages.signin.address",
      check: true,
      fields: [
        { name: "address", label: label("address", "address"), kind: "text" },
        { name: "aliases", label: label("address", "aliases"), kind: "tokens" },
      ],
    },
    {
      name: "stay",
      of: "signin",
      label: "pages.signin.stay",
      fields: [{ name: "trusted_days", label: label("stay", "trusted_days"), kind: "number" }],
    },
  ],
  menu: [],
  pages: [],
  calls: Object.fromEntries(
    ["address.get", "address.save", "address.save.check", "stay.get", "stay.save"].map((name) => [
      `signin.${name}`,
      { run: name, reads: name.endsWith("get"), ...access },
    ]),
  ),
  looks: {},
  again: [],
  words: {
    "pages.signin.address": "Address",
    "pages.signin.stay": "How long somebody stays signed in",
    [label("address", "address")]: "The app's address",
    [label("address", "aliases")]: "Its other names",
    [label("stay", "trusted_days")]: "Days on a trusted device",
    "errors.address_passkeys_stop_count": "{count} passkeys stop working.",
  },
};
const endpointOf = (call: string): Program["endpoints"][string] => {
  const method = /\.(?:check|test)$/u.test(call) ? "POST" : call.endsWith("save") ? "PUT" : "GET";
  const path = `/api/${call.replace(/\.(?:get|save)(?=$|\.)/u, "").replaceAll(".", "/")}`;
  return {
    request: ({ body, ifMatch }) => ({
      ...{ method, wire: "1.0", operation: call, route: `${method} ${path}`, codes: [] },
      ...{ noEffect: [], preLookup: [], answers: { 200: { body: "json" } } },
      path,
      ...(body !== undefined && { body: { kind: "json" as const, value: body } }),
      ...(ifMatch !== undefined && { headers: { "If-Match": String(ifMatch) } }),
    }),
    decode: (value: unknown) => value,
  };
};
const endpointsOf = ({ calls }: Plan): Program["endpoints"] =>
  Object.fromEntries(Object.keys(calls).map((call) => [call, endpointOf(call)]));

let stored: Record<string, Record<string, unknown>>;
/** How many passkeys the check says a save costs. */
let count = 0;
/** What was asked to be tried out, and what comes of it. */
let tested: unknown[];
let secrets: Readonly<Record<string, string>>;
let outcome: object;
const fetchFn: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const [name = "", act] = new URL(request.url).pathname.split("/").slice(3);
  if (act === "test") {
    tested.push(await request.json());
    return new Response(JSON.stringify(outcome), {
      headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
    });
  }
  if (request.method === "POST") {
    const warnings = count === 0 ? [] : [{ code: "address_passkeys_stop", count }];
    return new Response(JSON.stringify({ fields: {}, warnings }), {
      headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
    });
  }
  if (request.method === "PUT") {
    stored[name] = ((await request.json()) as { value: Record<string, unknown> }).value;
  }
  return new Response(JSON.stringify({ value: stored[name], tag: "1", secrets }), {
    headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
  });
};

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  stored = { address: { address: HOME, aliases: [] }, stay: { trusted_days: 7 } };
  count = 0;
  tested = [];
  secrets = {};
  outcome = { help: "" };
});
afterEach(() => {
  life.abort();
  host.remove();
  resetActionFramework();
});
afterAll(() => {
  history.replaceState(null, "", BEFORE);
});

const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const LABELS = {
  address: "The app's address",
  trusted_days: "Days on a trusted device",
};
const field = (name: keyof typeof LABELS): HTMLInputElement => {
  const all = [...host.querySelectorAll<HTMLInputElement>("main input")];
  return all.find(({ labels }) => labels?.[0]?.textContent.startsWith(LABELS[name]))!;
};
const button = (text: string): HTMLElement | undefined =>
  [...host.querySelectorAll("button")].find((one) => one.textContent === text);

describe("the settings of the sign-in", () => {
  const open = async (address: string): Promise<void> => {
    history.replaceState(null, "", address);
    const own = {
      settings: () => import("./own/settings.ts"),
      signin: () => import("./own/signin.ts"),
    };
    start(host, { plan, endpoints: endpointsOf(plan), makers: {}, own, fetchFn }, life.signal);
    await until(() => {
      expect(field("trusted_days").value).toBe("7");
    });
  };

  test("stand under Security also where nobody manages people, a form for each", async () => {
    await open("/settings/security");
    const shown = host.querySelector("main section[aria-labelledby]:not([hidden])")!;
    expect([...shown.querySelectorAll("h3")].map((one) => one.textContent)).toEqual([
      "Address",
      "How long somebody stays signed in",
    ]);
    // The page is open at a number, which is no address: nothing is offered.
    expect(shown.querySelector(".cp-notice")).toBeNull();
    const mark = (): string | undefined =>
      host.querySelector(".cp-settings-nav a[aria-current]")?.textContent;
    await userEvent.fill(field("address"), "https://other.example.org");
    await userEvent.fill(field("trusted_days"), "3");
    await until(() => {
      expect(mark()).toBe("Security, unsaved changes");
    });
    const [, stay] = shown.querySelectorAll("form");
    const save = [...stay!.querySelectorAll("button")].find((one) => one.textContent === "Save");
    await userEvent.click(save!);
    await until(() => {
      expect(stored["stay"]).toEqual({ trusted_days: 3 });
      expect(stay?.textContent).not.toContain("1 unsaved change");
    });
    // What waits in the form above it stays there, and is counted.
    expect(field("address").value).toBe("https://other.example.org");
    expect(mark()).toBe("Security, unsaved changes");
    expect(stored["address"]).toEqual({ address: HOME, aliases: [] });
  });

  test("are led to by the name of a field, in whichever form it stands", async () => {
    await open("/settings/security?item=trusted_days");
    await until(() => {
      expect(document.activeElement).toBe(field("trusted_days"));
    });
  });
});

describe("the mail server", () => {
  const mail: Plan = {
    ...plan,
    signin: [
      {
        name: "mail",
        of: "signin",
        label: "pages.signin.mail",
        test: "to",
        fields: [
          { name: "enabled", label: label("mail", "enabled"), kind: "yes", empty: false },
          { name: "host", label: label("mail", "host"), kind: "text", empty: "" },
          { name: "password", label: label("mail", "password"), kind: "secret" },
        ],
      },
    ],
    calls: Object.fromEntries(
      ["get", "save", "test"].map((call) => [
        `signin.mail.${call}`,
        {
          run: call,
          reads: call === "get",
          ...(call !== "get" && { body: true as const }),
          ...access,
        },
      ]),
    ),
    words: {
      "pages.signin.mail": "Mail server",
      [label("mail", "enabled")]: "The app sends mail",
      [label("mail", "host")]: "Server",
      [label("mail", "password")]: "Password",
    },
  };
  const dialog = (): HTMLDialogElement | null => document.querySelector("dialog[open]");
  const to = (): HTMLInputElement => dialog()!.querySelector("input")!;
  const press = async (text: string): Promise<void> => {
    const all = [...dialog()!.querySelectorAll("button")];
    await userEvent.click(all.find((one) => one.textContent === text)!);
    await until(() => {
      expect(dialog()).toBeNull();
    });
  };
  const shown = (): string | undefined => host.querySelector("main form")?.textContent;
  const ask = async (): Promise<void> => {
    await until(() => {
      button("Test")?.click();
      expect(dialog()).not.toBeNull();
    });
  };
  const open = async (username: string): Promise<void> => {
    history.replaceState(null, "", "/settings/security");
    stored["mail"] = { enabled: true, host: "mx.example" };
    const own = {
      settings: () => import("./own/settings.ts"),
      signin: () => import("./own/signin.ts"),
    };
    const door = {
      lost: [],
      admit: () => Promise.resolve(),
      ask: () => undefined,
      account: () => "mika",
      other: () => undefined,
      confirm: (send: (signal: AbortSignal) => unknown) => send(life.signal),
      confirmed: (send: unknown) => send,
      person: () => ({ owner: true, user: { username, rights: [] } }),
      renew: () => Promise.resolve(),
      gone: () => undefined,
    } as unknown as Door;
    const program = { plan: mail, endpoints: endpointsOf(mail), makers: {}, own, fetchFn };
    start(host, { ...program, door: () => door }, life.signal);
    await until(() => {
      expect(button("Test")).toBeDefined();
    });
  };

  test("sends a test to the address that the person names, their own at first", async () => {
    await open("mika@example.org");
    await ask();
    expect(to().value).toBe("mika@example.org");
    await userEvent.fill(to(), " ada@example.org ");
    await press("Send");
    await until(() => {
      expect(shown()).toContain("The server took the mail. Look whether it has arrived.");
    });
    expect(tested).toEqual([
      { value: { enabled: true, host: "mx.example" }, to: "ada@example.org" },
    ]);
    outcome = { help: "The server does not take it.", said: "no such person" };
    await ask();
    await press("Send");
    await until(() => {
      expect(shown()).toContain("The server does not take it. “no such person”");
    });
    expect(shown()).not.toContain("The server took the mail.");
  });

  test("tries nothing out with a password that is removed and still stored", async () => {
    secrets = { password: "usable" };
    await open("mika");
    button("Remove")?.click();
    await until(() => {
      expect(shown()).toContain("Removed when you save");
    });
    button("Test")?.click();
    await until(() => {
      expect(shown()).toContain("Save first.");
    });
    expect(dialog()).toBeNull();
    expect(tested).toEqual([]);
  });

  test("sends nothing where the person calls it off, and has no test while it is off", async () => {
    await open("mika");
    const before = shown();
    await ask();
    expect(to().value).toBe("");
    await press("Cancel");
    expect(tested).toEqual([]);
    expect(shown()).toBe(before);
    host.querySelector<HTMLInputElement>("main form input[type=checkbox]")?.click();
    await until(() => {
      expect(button("Test")).toBeUndefined();
    });
  });
});

describe("the way into the app", () => {
  test("stands there alone too, and an address of it leads to its field", async () => {
    const name = "trusted_proxies";
    const reach: Plan = {
      ...plan,
      signin: [
        {
          name: "reach",
          label: "pages.settings.reach",
          fields: [{ name, label: "fields.settings.reach.save.trusted_proxies", kind: "tokens" }],
        },
      ],
      calls: Object.fromEntries(
        ["get", "save"].map((call) => [
          `settings.reach.${call}`,
          { run: call, reads: call === "get", ...access },
        ]),
      ),
      words: {
        "pages.settings.reach": "Proxies",
        "fields.settings.reach.save.trusted_proxies": "Trusted proxies",
      },
    };
    stored["reach"] = { [name]: ["172.20.0.5"] };
    const path = "/api/settings/reach";
    const read = {
      request: () => ({
        ...{ method: "GET", wire: "1.0", operation: "settings.reach.get", codes: [], path },
        ...{ noEffect: [], preLookup: [], answers: { 200: { body: "json" } } },
        route: `GET ${path}`,
      }),
      decode: (value: unknown) => value,
    } satisfies Program["endpoints"][string];
    history.replaceState(null, "", `/settings/security?item=${name}`);
    const own = {
      settings: () => import("./own/settings.ts"),
      signin: () => import("./own/signin.ts"),
    };
    const ends = { "settings.reach.get": read };
    start(host, { plan: reach, endpoints: ends, makers: {}, own, fetchFn }, life.signal);
    await until(() => {
      expect(host.querySelector("main h3")?.textContent).toBe("Proxies");
      expect(document.activeElement?.closest(`[data-field="${name}"]`)).not.toBeNull();
    });
    expect(host.querySelector(`[data-field="${name}"]`)?.textContent).toContain("172.20.0.5");
  });
});

describe("the login service", () => {
  const provider: Plan = {
    ...plan,
    accounts: "/api/auth",
    signin: [
      plan.signin![0]!,
      {
        name: "provider",
        of: "signin",
        label: "pages.signin.provider",
        fields: [
          {
            name: "rights",
            label: label("provider", "rights"),
            kind: "choices",
            read: { call: "auth.rights", args: [], value: "/name", text: "/label" },
          },
          { name: "note", label: label("provider", "note"), kind: "text", empty: "" },
        ],
      },
    ],
    calls: Object.fromEntries(
      ["address.get", "address.save", "provider.get", "provider.save"].map((name) => [
        `signin.${name}`,
        { run: name, reads: name.endsWith("get"), ...access },
      ]),
    ),
    words: {
      ...plan.words,
      "pages.signin.provider": "Login service",
      [label("provider", "rights")]: "Permissions for everybody",
      [label("provider", "note")]: "Note",
    },
  };
  let saved: unknown[];
  const open = async (address: string, isRead = true) => {
    saved = [];
    stored["address"] = { address, aliases: [] };
    // One of them is from before an update that took it away.
    stored["provider"] = { rights: ["read", "sweep"], note: "" };
    const box = document.createElement("main");
    host.append(box);
    const all = [
      { name: "read", label: "See all films", allows: "See what there is." },
      { name: "users", label: "Manage people", allows: "Add people.", warning: true },
    ];
    const door = {
      person: () => ({ owner: true, user: { username: "mika", rights: [] } }),
      client: { rights: () => Promise.resolve(isRead ? { ok: true, data: all } : { ok: false }) },
    } as unknown as Door;
    const send = async (call: string, args: { readonly body?: { readonly value: unknown } }) => {
      const [, name = "", act, look] = call.split(".");
      if (act === "save" && look === undefined) {
        saved.push(args.body?.value);
        stored[name] = args.body?.value as Record<string, unknown>;
      }
      return Promise.resolve({
        ok: true as const,
        status: 200,
        data: look === "check" ? { fields: {} } : { value: stored[name], tag: "1", secrets: {} },
        headers: new Headers(),
      });
    };
    const site = {
      plan: provider,
      words: provider.words,
      send,
      choices: () => Promise.reject(new Error("none of the app's own")),
      account: () => undefined,
      plain: () => () => Promise.reject(new Error("none")),
    } as unknown as Parameters<typeof signInIn>[0]["site"];
    const at = { signal: life.signal, waits: () => undefined, within: () => true };
    const part = signInIn({ site, door, here: NOTES }, box, at);
    await until(() => {
      expect(box.querySelector('[data-field="note"]')).not.toBeNull();
    });
    return { box, part };
  };
  const tick = (box: HTMLElement, text: string): HTMLInputElement =>
    [...box.querySelectorAll<HTMLInputElement>('[data-field="rights"] input')].find(({ labels }) =>
      labels?.[0]?.textContent.includes(text),
    )!;
  const save = async (box: HTMLElement): Promise<void> => {
    const all = [...box.querySelectorAll("button")];
    await userEvent.click(all.find((one) => one.textContent === "Save")!);
    await until(() => {
      expect(saved).toHaveLength(1);
    });
  };

  test("has the return address of the stored name to copy, whatever name the page is open at", async () => {
    const { box, part } = await open(HOME);
    const line = box.querySelector(".cp-code");
    expect(line?.querySelector("code")?.textContent).toBe(`${HOME}/api/auth/oidc/callback`);
    const button = line?.querySelector("button");
    expect(button?.textContent).toBe("Copy");
    // Read again, it is the same one, so whoever is at the button stays there.
    button?.focus();
    part.changed?.();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).toBe(button);
    stored["address"] = { address: NOTES, aliases: [] };
    part.changed?.();
    await until(() => {
      expect(box.querySelector(".cp-code code")?.textContent).toContain(NOTES);
    });
  });

  test("says that the app needs an address first", async () => {
    const { box } = await open("");
    expect(box.querySelector(".cp-code")).toBeNull();
    expect(box.textContent).toContain("Enter it above first.");
  });

  test("offers the app's permissions with what each allows, and one that is gone to be taken out", async () => {
    const { box } = await open(HOME);
    await until(() => {
      expect(tick(box, "See all films").checked).toBe(true);
    });
    expect(tick(box, "Manage people").checked).toBe(false);
    const all = box.querySelector('[data-field="rights"]')?.textContent;
    expect(all).toContain("See what there is.");
    expect(all).toContain("Add people. Whoever has this can in effect do everything this app can.");
    expect(tick(box, "sweep").checked).toBe(true);
    await userEvent.click(tick(box, "sweep"));
    await save(box);
    expect(saved).toEqual([{ rights: ["read"], note: "" }]);
  });

  test("keeps the permissions that are stored while nobody can read which there are", async () => {
    const quiet = (event: ErrorEvent): void => {
      event.preventDefault();
    };
    window.addEventListener("error", quiet);
    const { box } = await open(HOME, false);
    await until(() => {
      expect(box.textContent).toContain("The choices could not be read.");
    });
    window.removeEventListener("error", quiet);
    expect(box.textContent).not.toMatch(/No longer there|nothing to choose/iu);
    await userEvent.fill(box.querySelector('[data-field="note"] input')!, "ours");
    await save(box);
    expect(saved).toEqual([{ rights: ["read", "sweep"], note: "ours" }]);
  });
});

describe("the search", () => {
  test("leads to the right one of two forms with a field of the same name", async () => {
    const form = (name: string) => ({
      name,
      of: "signin" as const,
      label: `pages.signin.${name}`,
      fields: [{ name: "enabled", label: label(name, "enabled"), kind: "yes" as const }],
    });
    const both: Plan = {
      ...plan,
      signin: [form("provider"), form("mail")],
      calls: Object.fromEntries(
        ["provider", "mail"].flatMap((name) =>
          ["get", "save"].map((call) => [
            `signin.${name}.${call}`,
            { run: call, reads: call === "get", ...access },
          ]),
        ),
      ),
      words: {
        "pages.signin.provider": "Login service",
        "pages.signin.mail": "Mail server",
        [label("provider", "enabled")]: "People can sign in through it",
        [label("mail", "enabled")]: "The app sends mail",
      },
    };
    stored["provider"] = { enabled: false };
    stored["mail"] = { enabled: false };
    history.replaceState(null, "", "/settings/general");
    const own = {
      settings: () => import("./own/settings.ts"),
      signin: () => import("./own/signin.ts"),
    };
    const program = { plan: both, endpoints: endpointsOf(both), makers: {}, own, fetchFn };
    start(host, program, life.signal);
    const search = await vi.waitFor(() => {
      const one = host.querySelector<HTMLInputElement>("main input[type=search]");
      expect(one).not.toBeNull();
      return one!;
    });
    await userEvent.fill(search, "sends mail");
    await until(() => {
      expect(host.querySelector(".cp-settings-nav a")?.textContent).toContain("The app sends mail");
    });
    await userEvent.click(host.querySelector(".cp-settings-nav a")!);
    await until(() => {
      const at = document.activeElement?.closest("form")?.textContent;
      expect(at).toContain("The app sends mail");
    });
  });

  test("finds a form by its heading and a field by what explains it", async () => {
    const help = `help.signin.stay.save.trusted_days`;
    const explained: Plan = {
      ...plan,
      words: { ...plan.words, [help]: "Counted from the last use." },
      signin: plan.signin!.map((one) => ({
        ...one,
        fields: one.fields.map((part) =>
          "name" in part && part.name === "trusted_days" ? { ...part, help } : part,
        ),
      })),
    };
    history.replaceState(null, "", "/settings/general");
    const own = {
      settings: () => import("./own/settings.ts"),
      signin: () => import("./own/signin.ts"),
    };
    start(
      host,
      { plan: explained, endpoints: endpointsOf(plan), makers: {}, own, fetchFn },
      life.signal,
    );
    const search = await vi.waitFor(() => {
      const one = host.querySelector<HTMLInputElement>("main input[type=search]");
      expect(one).not.toBeNull();
      return one!;
    });
    const found = (): (string | null)[] =>
      [...host.querySelectorAll(".cp-settings-nav a")].map((one) => one.textContent);
    await userEvent.fill(search, "somebody stays");
    await until(() => {
      expect(found().join()).toContain("How long somebody stays signed in");
    });
    await userEvent.fill(search, "last use");
    await until(() => {
      expect(found().join()).toContain("Days on a trusted device");
    });
    await userEvent.click(host.querySelector(".cp-settings-nav a")!);
    await until(() => {
      expect(document.activeElement).toBe(field("trusted_days"));
    });
  });
});

describe("the address of the app", () => {
  const at = (here: string, closed = false): void => {
    const main = document.createElement("main");
    const part = document.createElement("section");
    main.append(part);
    host.append(main);
    const site = {
      plan: closed
        ? {
            ...plan,
            calls: {
              ...plan.calls,
              "signin.address.save": { run: "x", access: { class: "scoped", right: "owner" } },
            },
          }
        : plan,
      words: plan.words,
      account: () => undefined,
      send: async (call: string, { ifMatch, body }: { ifMatch?: string; body?: unknown }) => {
        const isCheck = call.endsWith("check");
        const path = `/api/signin/${call.split(".")[1]!}${isCheck ? "/check" : ""}`;
        const answer = await fetchFn(new URL(path, location.origin), {
          method: body === undefined ? "GET" : isCheck ? "POST" : "PUT",
          ...(body !== undefined && { body: JSON.stringify(body) }),
          ...(ifMatch !== undefined && { headers: { "If-Match": ifMatch } }),
        });
        return { ok: true, status: 200, headers: new Headers(), data: await answer.json() };
      },
    } as unknown as Parameters<typeof signInIn>[0]["site"];
    const door = {
      person: () => ({ owner: false, user: { rights: [{ name: "view", counts: true }] } }),
    } as unknown as Parameters<typeof signInIn>[0]["door"];
    signInIn({ site, door: closed ? door : undefined, here }, part, {
      signal: life.signal,
      waits: () => undefined,
      within: () => false,
    });
  };
  const notice = (): Element | null => host.querySelector(".cp-notice");
  const read = (): Promise<void> =>
    until(() => {
      expect(field("address").value).toBe(HOME);
    });

  test("is offered to be the one of the page, and the old one stays a name of the app", async () => {
    stored["address"] = { address: HOME, aliases: ["https://old.example.org", NOTES] };
    at(NOTES);
    await read();
    expect(notice()?.textContent).toBe(
      `This page is open at ${NOTES}, and that is not the app's address.Make it the app's address`,
    );
    // What somebody has typed into the other names meanwhile stays there.
    const names = host.querySelector<HTMLInputElement>('[data-field="aliases"] input')!;
    await userEvent.fill(names, "https://new.example.org");
    await userEvent.keyboard("{Enter}");
    await userEvent.click(button("Make it the app's address")!);
    expect(field("address").value).toBe(NOTES);
    // What it costs has changed since the last check, and is said first.
    count = 3;
    button("Save")!.click();
    await until(() => {
      expect(host.textContent).toContain("3 passkeys stop working.");
      expect(host.textContent).toContain("Nothing is saved yet.");
    });
    expect(stored["address"]["address"]).toBe(HOME);
    await userEvent.click(button("Save")!);
    await until(() => {
      expect(stored["address"]).toEqual({
        address: NOTES,
        aliases: ["https://old.example.org", "https://new.example.org", HOME],
      });
      expect(button("Make it the app's address")).toBeUndefined();
    });
  });

  test.each([
    HOME,
    "http://notes.example.org",
    "https://192.168.1.20:8443",
    "https://[fd00::20]:8443",
    "https://notes:8443",
    "https://localhost",
  ])("is offered nothing for a page at %s", async (here) => {
    at(here);
    await read();
    expect(notice()).toBeNull();
  });

  test("is offered nothing to whoever may not change it", async () => {
    at(NOTES, true);
    await read();
    expect(button("Make it the app's address")).toBeUndefined();
  });
});
