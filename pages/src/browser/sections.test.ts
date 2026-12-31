// The app's own sections of the settings, over a server that keeps them in
// memory and answers as storewire's settingsapi does.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { runDirect } from "../../../src/screens/account/account.js";
import { Fake, meWith, MIKA, ok } from "../../../src/screens/account/test-helpers/fake.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan, SectionPlan } from "../plan.ts";
import type { Door } from "./door.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const label = (name: string, field: string): string => `fields.settings.${name}.save.${field}`;
const sections: readonly SectionPlan[] = [
  {
    name: "general",
    label: "pages.settings.general",
    check: true,
    fields: [{ name: "motto", label: label("general", "motto"), kind: "text", empty: "" }],
  },
  {
    name: "mail",
    label: "pages.settings.mail",
    group: "pages.settings.connections",
    check: true,
    fields: [
      { name: "host", label: label("mail", "host"), kind: "text", needed: true },
      { name: "note", label: label("mail", "note"), kind: "text", empty: "" },
      { name: "password", label: label("mail", "password"), kind: "secret" },
    ],
  },
  {
    name: "log",
    label: "pages.settings.log",
    fields: [{ name: "days", label: label("log", "days"), kind: "number", needed: true, max: 30 }],
  },
];
const access = (right: string) => ({ access: { class: "scoped", right } });
const callsOf = (name: string): Plan["calls"] => ({
  [`settings.${name}.get`]: { run: "get", reads: true, ...access("view") },
  [`settings.${name}.save`]: { run: "save", reads: false, body: true, ...access("settings") },
  [`settings.${name}.save.check`]: {
    run: "check",
    reads: false,
    body: true,
    ...access("settings"),
  },
});
const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["account", "settings"],
  sections,
  menu: [],
  pages: [],
  calls: {
    "settings.sections": { run: "sections", reads: true, ...access("view") },
    ...callsOf("general"),
    ...callsOf("mail"),
    ...callsOf("log"),
  },
  looks: {},
  again: [],
  words: {
    "pages.settings.general": "General",
    "pages.settings.mail": "Mail",
    "pages.settings.connections": "Connections",
    "pages.settings.log": "Log",
    [label("general", "motto")]: "Motto",
    [label("mail", "host")]: "Mail server",
    [label("mail", "note")]: "Note",
    [label("mail", "password")]: "Password",
    [label("log", "days")]: "Days",
    "errors.host_unknown": "Nothing answers at this address.",
    "errors.internal_error": "Something went wrong in the server.",
  },
};

interface Stored {
  value: Record<string, unknown>;
  tag: number;
  secrets: Record<string, string>;
}
/** The server's side. */
class Settings {
  stored: Record<string, Stored> = {
    general: { value: { motto: "Always" }, tag: 1, secrets: {} },
    mail: { value: { host: "mx.example", note: "ours" }, tag: 1, secrets: { password: "usable" } },
    log: { value: { days: 7 }, tag: 1, secrets: {} },
  };
  /** The names of those the person may read. */
  names: readonly string[] | undefined = ["general", "mail", "log"];
  /** What a save of a section is refused with, by the field. */
  refuses: Record<string, { path: string; code: string } | undefined> = {};
  isAway = false;
  /** What the app cannot do without, one of each group. */
  missing: readonly (readonly string[])[] = [];
  readonly saved: { name: string; tag: string | null; account: string | null; body: any }[] = [];
  readonly checked: any[] = [];
  /** What the check of a save warns of. */
  warnings: readonly object[] = [];

  readonly fetchFn: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    const reply = (status: number, body: unknown): Response =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
      });
    const failed = (status: number, code: string, fields: readonly object[] = []): Response =>
      reply(status, {
        code,
        message: "for a developer",
        remediation: "",
        request_id: "1",
        fields: fields.map((one) => ({ message: "for a developer", ...one })),
      });
    const [name = "", act] = pathname.split("/").slice(3);
    if (this.isAway) {
      return failed(500, "internal_error");
    }
    if (name === "sections") {
      return this.names === undefined
        ? failed(500, "internal_error")
        : reply(200, {
            sections: this.names.map((one) => ({ name: one, title: one })),
            missing: this.missing,
          });
    }
    const one = this.stored[name]!;
    const view = () => ({ value: one.value, tag: String(one.tag), secrets: one.secrets });
    if (act === "check") {
      this.checked.push(await request.json());
      return reply(200, { fields: {}, warnings: this.warnings });
    }
    if (request.method === "GET") {
      return reply(200, view());
    }
    const body = (await request.json()) as { value: Record<string, unknown>; secrets?: object };
    this.saved.push({
      name,
      tag: request.headers.get("If-Match"),
      account: request.headers.get("Account-Expect"),
      body,
    });
    const refused = this.refuses[name];
    if (refused !== undefined) {
      return failed(400, "invalid_body", [refused]);
    }
    one.value = body.value;
    one.tag += 1;
    return reply(200, view());
  };
}

const endpointOf = (call: string): Program["endpoints"][string] => {
  const [, name = "", save, check] = call.split(".");
  const isSave = save === "save";
  const path = `/api/settings/${name}${check === undefined ? "" : "/check"}`;
  const method = check === undefined ? (isSave ? "PUT" : "GET") : "POST";
  return {
    request: (args) => ({
      method,
      wire: "1.0",
      operation: call,
      route: `${method} ${path}`,
      path,
      answers: { 200: { body: "json" } },
      codes: ["internal_error", "invalid_body"],
      noEffect: ["invalid_body"],
      preLookup: [],
      ...(args["ifMatch"] !== undefined && { headers: { "If-Match": String(args["ifMatch"]) } }),
      ...(args["body"] !== undefined && { body: { kind: "json", value: args["body"] } }),
    }),
    decode: (value) => value,
  };
};
const endpoints = Object.fromEntries(Object.keys(plan.calls).map((one) => [one, endpointOf(one)]));

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
let server: Settings;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  server = new Settings();
});
afterEach(() => {
  life.abort();
  host.remove();
  resetActionFramework();
  for (const one of document.querySelectorAll(".cp-toasts, .cp-toast")) {
    one.remove();
  }
});
afterAll(() => {
  history.replaceState(null, "", BEFORE);
});

const right = (name: string, counts = true) => ({ name, counts }) as never;
const OWNER = meWith({}, { owner: true });
const doorOf = (me = OWNER, more: Partial<Door> = {}): Program["door"] => {
  const door: Door = {
    lost: ["auth_required"],
    admit: () => Promise.resolve(),
    ask: () => undefined,
    account: () => "ada",
    other: () => undefined,
    confirm: (send) => send(life.signal),
    confirmed: (send) => send,
    client: new Fake().always("me", ok(meWith())).client,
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
  start(
    host,
    {
      plan,
      endpoints,
      makers: {},
      own: { settings: () => import("./own/settings.ts") },
      fetchFn: server.fetchFn,
      ...more,
    },
    life.signal,
  );
};
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const names = (): string[] =>
  [...host.querySelectorAll(".cp-settings-nav a")].map((one) => one.textContent);
const shown = (): HTMLElement =>
  host.querySelector<HTMLElement>("main section[aria-labelledby]:not([hidden])")!;
const input = (name: string): HTMLInputElement =>
  shown().querySelector<HTMLInputElement>(`[data-field="${name}"] input`)!;
const button = (name: string): HTMLButtonElement | undefined =>
  [...shown().querySelectorAll("button")].find((one) => one.textContent.trim() === name);
const ready = (name: string): Promise<void> =>
  until(() => {
    expect(input(name)).not.toBeNull();
  });

describe("the app's own settings", () => {
  test("stand between General and About, in the order of the plan and under their heading", async () => {
    open("/settings/mail");
    await ready("host");
    expect(names()).toEqual(["General", "Mail", "Log", "About"]);
    expect(host.querySelector(".cp-settings-nav .cp-list-heading")?.textContent).toBe(
      "Connections",
    );
    expect(document.title).toBe("Mail · Settings · Reel");
    expect(input("host").value).toBe("mx.example");
    // What is stored of a secret never comes, only that there is one.
    expect(shown().textContent).toContain("Password");
    expect(input("password")).toBeNull();
  });

  test("stand under the look in General, and an address leads to a field there", async () => {
    open("/settings/general?item=motto");
    await ready("motto");
    expect(shown().querySelector('input[type="radio"]')).not.toBeNull();
    await until(() => {
      expect(document.activeElement).toBe(input("motto"));
    });
  });

  test("are marked in the list, also where the address names a field or no section", async () => {
    const marked = (): readonly string[] =>
      [...host.querySelectorAll('.cp-settings-nav a[aria-current="page"]')].map(
        (one) => one.textContent,
      );
    open("/settings");
    await ready("motto");
    await until(() => {
      expect(marked()).toEqual(["General"]);
    });
    expect(location.pathname).toBe("/settings/general");
    life.abort();
    resetActionFramework();
    life = new AbortController();
    open("/settings/mail?item=host");
    await ready("host");
    await until(() => {
      expect(marked()).toEqual(["Mail"]);
    });
  });

  test("leave out what the person may not read", async () => {
    server.names = ["general", "log"];
    open("/settings");
    await ready("motto");
    expect(names()).toEqual(["General", "Log", "About"]);
  });

  test("are saved whole under the tag they were read with, for the person who was let in", async () => {
    open("/settings/mail", { door: doorOf() });
    await ready("host");
    await userEvent.fill(input("host"), "mail.example");
    await userEvent.clear(input("note"));
    await until(() => {
      expect(server.checked.at(-1)?.value).toEqual({ host: "mail.example", note: "" });
    });
    await userEvent.click(button("Save")!);
    await until(() => {
      expect(server.saved).toEqual([
        {
          name: "mail",
          tag: "1",
          account: '"ada"',
          body: { value: { host: "mail.example", note: "" } },
        },
      ]);
    });
    await until(() => {
      expect(button("Save")).toBeUndefined();
    });
    // The next one goes by the new tag.
    await userEvent.fill(input("note"), "theirs");
    await userEvent.click(button("Save")!);
    await until(() => {
      expect(server.saved.at(-1)?.tag).toBe("2");
    });
  });

  test("say how much a save deletes where the server counts it", async () => {
    const warning = { code: "save_deletes", field: "value.note" };
    const words = {
      ...plan.words,
      "errors.save_deletes": "This deletes what is older.",
      "errors.save_deletes_count": "This deletes {count} of them, the oldest from {oldest_at}.",
    };
    const told = (): string | undefined =>
      shown().querySelector('.cp-notice[data-tone="warning"]')?.textContent;
    server.warnings = [{ ...warning, count: 1212, oldest_at: "2026-03-03T08:00:00Z" }];
    open("/settings/mail", { plan: { ...plan, words } });
    await until(() => {
      expect(told()).toMatch(/^.*This deletes 1,212 of them, the oldest from .*3.*\.$/u);
    });
    server.warnings = [warning];
    await userEvent.fill(input("note"), "theirs");
    await until(() => {
      expect(told()).toContain("This deletes what is older.");
    });
  });

  test("say at the field why it was refused, in the words of the app", async () => {
    server.refuses["mail"] = { path: "value.host", code: "host_unknown" };
    open("/settings/mail");
    await ready("host");
    await userEvent.fill(input("host"), "nowhere.example");
    await userEvent.click(button("Save")!);
    await until(() => {
      expect(shown().querySelector('[data-field="host"] .cp-field-error')?.textContent).toBe(
        "Nothing answers at this address.",
      );
    });
    expect(input("host").value).toBe("nowhere.example");
  });

  test("leave out what the person may not read, also where the server does not say which", async () => {
    server.names = undefined;
    const plain = { ...MIKA, rights: [right("view", false)] };
    open("/settings", { door: doorOf(meWith({}, { owner: false, user: plain })) });
    await until(() => {
      expect(names()).toEqual(["General", "About"]);
    });
    expect(shown().querySelector('[role="alert"]')).toBeNull();
  });

  test("keep what is typed when the person gets another right, and are made anew once it is saved", async () => {
    let me = OWNER;
    let renewed: Promise<void> | undefined;
    open("/settings/mail", {
      door: doorOf(OWNER, { person: () => me, renew: () => (renewed = Promise.resolve()) }),
    });
    await ready("note");
    await userEvent.fill(input("note"), "typed");
    const before = shown();
    me = meWith({}, { owner: true, user: { ...MIKA, rights: [right("more")] } });
    const menu = async (): Promise<void> => {
      renewed = undefined;
      host.querySelector<HTMLElement>(".cp-account")!.click();
      await until(() => {
        expect(renewed).toBeDefined();
      });
      await new Promise((over) => setTimeout(over, 100));
      document.querySelector<HTMLElement>("#app-person")!.hidePopover();
    };
    await menu();
    expect(shown()).toBe(before);
    expect(input("note").value).toBe("typed");
    await userEvent.click(button("Save")!);
    await until(() => {
      expect(button("Save")).toBeUndefined();
    });
    await menu();
    await until(() => {
      expect(before.isConnected).toBe(false);
    });
  });

  test("ask nothing when the cog leads from one with something typed to General", async () => {
    open("/settings/mail");
    await ready("note");
    await userEvent.fill(input("note"), "typed");
    host.querySelector<HTMLElement>('.cp-header a[aria-label="Settings"]')!.click();
    await ready("motto");
    const link = document.createElement("a");
    link.href = "/settings/about?key=12";
    host.append(link);
    link.click();
    await until(() => {
      expect(location.pathname).toBe("/settings/about");
    });
    expect(document.querySelector("dialog[open]")).toBeNull();
    host.querySelector<HTMLElement>('.cp-settings-nav a[href="/settings/mail"]')!.click();
    await ready("note");
    expect(input("note").value).toBe("typed");
  });

  test("can be looked at by whoever may not change them", async () => {
    const plain = { ...MIKA, rights: [right("view"), right("settings", false)] };
    open("/settings/mail", { door: doorOf(meWith({}, { owner: false, user: plain })) });
    await ready("host");
    expect(shown().textContent).toContain("You may look at this, and you may not change it.");
    expect(input("host").disabled).toBe(true);
    expect(
      [...shown().querySelectorAll("button:not(.cp-info)")].every(
        (one) => (one as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
    // What cannot be saved needs no check.
    await new Promise((over) => setTimeout(over, 600));
    expect(server.checked).toEqual([]);
  });

  test("keep what was typed where the person does not say again who they are", async () => {
    open("/settings/log", {
      door: doorOf(OWNER, { confirm: () => Promise.resolve("This needs a recent sign-in.") }),
    });
    await ready("days");
    await userEvent.fill(input("days"), "9");
    await userEvent.click(button("Save")!);
    await until(() => {
      expect(document.querySelector(".cp-toast")?.textContent).toContain(
        "This needs a recent sign-in.",
      );
    });
    expect(server.saved).toEqual([]);
    expect(input("days").value).toBe("9");
    await until(() => {
      expect(button("Save")?.disabled).toBe(false);
    });
  });

  test("each say that they could not be read, and are there once the server is", async () => {
    server.isAway = true;
    open("/settings/log");
    await until(() => {
      expect(shown().querySelector('[role="alert"]')?.textContent).toContain("Log");
    });
    // Nobody knows which the person may read, so all are there.
    expect(names()).toEqual(["General", "Mail", "Log", "About"]);
    server.isAway = false;
    await userEvent.click(button("Try again")!);
    await ready("days");
    expect(input("days").value).toBe("7");
  });
});

describe("the first start", () => {
  const first: Plan = {
    ...plan,
    menu: [{ page: "films", icon: "film", label: "films" }],
    pages: [
      {
        page: "films",
        at: "/films",
        title: { words: "films" },
        data: {},
        pieces: {},
        zones: { zone: "stack", of: [] },
      },
    ],
    first: { steps: ["log", "mail"], why: { mail: "why.mail" }, end: "end" },
    words: {
      ...plan.words,
      films: "Films",
      "why.mail": "Without it nobody hears of anything.",
      end: "The first run begins now.",
    },
  };
  const own = {
    settings: () => import("./own/settings.ts"),
    first: () => import("./own/first.ts"),
  };
  const gate = (): HTMLElement | null => host.querySelector<HTMLElement>("main.cp-gate");
  const field = (name: string): HTMLInputElement =>
    gate()!.querySelector<HTMLInputElement>(`[data-field="${name}"] input`)!;
  const press = async (name: RegExp): Promise<void> => {
    const one = [...gate()!.querySelectorAll("button")].find(({ textContent }) =>
      name.test(textContent),
    );
    await userEvent.click(one!);
  };

  test("stands in place of the page until the app has what it cannot do without", async () => {
    server.missing = [["mail"]];
    open("/films", { plan: first, own });
    await until(() => {
      expect(field("host")).not.toBeNull();
    });
    // Only what is needed is asked for, since the account is not new.
    expect(gate()!.textContent).toContain("Mail");
    expect(gate()!.textContent).toContain("Without it nobody hears of anything.");
    expect(gate()!.textContent).not.toContain("Days");
    // Nothing of the page is there, so nothing of it is read or said.
    expect(host.querySelector(".cp-app")).toBeNull();
    server.missing = [];
    await userEvent.fill(field("host"), "mail.example");
    await press(/^Save/u);
    await until(() => {
      expect(gate()!.textContent).toContain("The first run begins now.");
    });
    expect(server.saved.map(({ name }) => name)).toEqual(["mail"]);
    await press(/./u);
    await until(() => {
      expect(gate()).toBeNull();
      expect(host.querySelector(".cp-app")).not.toBeNull();
    });
    expect(document.activeElement?.id).toBe("main");
    expect(host.querySelector("main h1")?.textContent).toBe("Films");
  });

  test("does not stand in the way of an app that lacks nothing", async () => {
    open("/films", { plan: first, own });
    await until(() => {
      expect(host.querySelector("main h1")?.textContent).toBe("Films");
    });
    await new Promise((over) => setTimeout(over, 200));
    expect(gate()).toBeNull();
  });

  test("tells somebody who may not change the settings to ask the owner", async () => {
    server.missing = [["mail"]];
    const plain = { ...MIKA, rights: [right("view")] };
    const door = doorOf(meWith({}, { owner: false, user: plain }));
    open("/films", { plan: first, own, door });
    await until(() => {
      expect(gate()?.textContent).toContain("Ask its owner");
    });
    expect(field("host")).toBeNull();
  });
});
