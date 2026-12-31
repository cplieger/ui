// A new app behind the real door: a backup or the first account, and then what the
// app cannot do without.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { accountChanged } from "@cplieger/reactive/fetch";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { trustedDevice } from "../../../src/screens/account/account.js";
import {
  everyMethod,
  Fake,
  meWith,
  noAnswer,
  noSSO,
  ok,
  refuse,
} from "../../../src/screens/account/test-helpers/fake.js";
import { bench as backupsOf } from "../../../src/screens/backups/test-helpers/server.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
import { door } from "./door.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const right = { access: { class: "scoped", right: "settings" } };
const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["settings"],
  sections: [
    {
      name: "mail",
      label: "mail",
      fields: [{ name: "host", label: "host", kind: "text", needed: true }],
    },
  ],
  first: {
    steps: ["mail"],
    why: {},
    end: "end",
    command: "docker exec reel reel admin setup-token",
    backups: {
      path: "/api/backups/setup",
      alone: true,
      mount: "-v /mnt/nas/backups:/backups/nas",
    },
  },
  data: { backups: { path: "/api/backups", can: { see: {}, settings: {} } } },
  menu: [],
  pages: [],
  calls: {
    "settings.sections": { run: "sections", reads: true, ...right },
    "settings.mail.get": { run: "get", reads: true, ...right },
    "settings.mail.save": { run: "save", reads: false, body: true, ...right },
  },
  looks: {},
  again: [],
  words: { mail: "Mail", host: "Mail server", end: "The first run begins now." },
};
const spec = (call: string, method: string, path: string): Program["endpoints"][string] => ({
  request: (args) => ({
    method,
    wire: "1.0",
    operation: call,
    route: `${method} ${path}`,
    path,
    answers: { 200: { body: "json" } },
    codes: [],
    noEffect: [],
    preLookup: [],
    ...(args["body"] !== undefined && { body: { kind: "json", value: args["body"] } }),
  }),
  decode: (value) => value,
});
const endpoints = {
  "settings.sections": spec("settings.sections", "GET", "/api/settings/sections"),
  "settings.mail.get": spec("settings.mail.get", "GET", "/api/settings/mail"),
  "settings.mail.save": spec("settings.mail.save", "PUT", "/api/settings/mail"),
};

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
let requests: Request[];
let mail: string | undefined;
/** What the app cannot do without besides the mail server. */
let lacks: readonly (readonly string[])[];
/** The server keeps its answer to that back. */
let isSlow: boolean;
let backups: ReturnType<typeof backupsOf>;
beforeEach(() => {
  sessionStorage.clear();
  host = document.createElement("div");
  host.className = "cp";
  document.body.append(host);
  life = new AbortController();
  requests = [];
  mail = undefined;
  lacks = [];
  isSlow = false;
  backups = backupsOf();
});
afterEach(() => {
  life.abort();
  host.remove();
  resetActionFramework();
});
afterAll(() => {
  history.replaceState(null, "", BEFORE);
});

const fetchFn: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  requests.push(request.clone());
  const { pathname, search } = new URL(request.url);
  const reply = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
    });
  if (pathname.startsWith("/api/backups/setup")) {
    if (request.headers.get("X-Auth-Setup-Token") !== "first") {
      const reason = "setup_token_invalid";
      return reply(403, { code: "auth_setup_refused", message: "no", reason });
    }
    const answer = await backups.options.send({
      method: request.method as "GET",
      path: pathname.slice("/api/backups/setup".length) + search,
      signal: request.signal,
      ...(request.method !== "GET" && { body: (await request.json()) as object }),
    });
    return reply(answer.status, answer.body);
  }
  if (pathname === "/api/backups/settings") {
    return reply(202, { attempt: "s1" });
  }
  if (pathname === "/api/backups/attempts/s1") {
    return reply(200, { attempt: "s1", began: "x", ended: "y", settings: {} });
  }
  if (pathname === "/api/settings/sections") {
    await vi.waitUntil(() => !isSlow, { timeout: 2500 });
    return reply(200, {
      sections: [
        { name: "mail", title: "Mail", ...(mail !== undefined && { saved: { at: "now" } }) },
      ],
      missing: [...(mail === undefined ? [["mail"]] : []), ...lacks],
    });
  }
  if (request.method === "PUT") {
    ({ host: mail } = ((await request.json()) as { value: { host: string } }).value);
  }
  return reply(200, { value: { host: mail ?? "" }, tag: "1", secrets: {} });
};

/** Whoever has made the first account. */
const owner = (more: Parameters<typeof meWith>[1] = { owner: true }) => ({
  ...ok(meWith({}, more)),
  headers: new Headers({ "Account-Hint": '"ada"' }),
});
/** Opens the app, before anybody has an account there. */
function open({
  first = plan.first,
  me = refuse(401, "auth_required") as never,
  calls = plan.calls,
  needsCode = true,
  load = vi.fn<NonNullable<Program["load"]>>(),
  /** The home at `/` is a program of its own, and a person is on the way there. */
  home = false,
  hasAccounts = true,
} = {}): Fake {
  const setup = hasAccounts ? "/setup?next=%2F" : "/settings?next=%2F";
  history.replaceState(null, "", home ? setup : "/settings/mail");
  const fake = new Fake()
    .always("me", me)
    .always("setupPassword", ok({ signed_in: true } as never))
    .always(
      "state",
      ok({ ...noSSO(everyMethod), setup_required: true, setup_token_required: needsCode }),
    );
  start(
    host,
    {
      plan: { ...plan, calls, ...(first && { first }), ...(home && { home }) },
      load,
      endpoints,
      makers: {},
      own: {
        settings: () => import("./own/settings.ts"),
        first: () => import("./own/first.ts"),
      },
      fetchFn,
      ...(hasAccounts && { door: (behind) => door(fake.client, trustedDevice(), behind) }),
    },
    life.signal,
  );
  return fake;
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const says = (text: string): Promise<void> =>
  until(() => {
    expect(host.querySelector("main.cp-gate:not([hidden])")?.textContent).toContain(text);
  });
const press = (name: string): Promise<void> =>
  page.getByRole("button", { name, exact: true }).click();
const code = (text: string): Promise<void> =>
  userEvent.fill(page.getByRole("textbox", { name: "Setup code (Required)" }), text);

const account = async (fake: Fake): Promise<void> => {
  await until(() => {
    expect(host.querySelector("input[name=username]")).not.toBeNull();
  });
  await userEvent.fill(host.querySelector("input[name=username]")!, "ada@films.example");
  await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
  fake.always("me", owner());
  await press("Create account");
};
const field = (): HTMLInputElement | null => host.querySelector('[data-field="host"] input');
const gone = (): Promise<void> =>
  until(() => {
    expect(host.querySelector("main.cp-gate")).toBeNull();
    expect(host.querySelector(".cp-app")).not.toBeNull();
  });
const to = (path: string): readonly Request[] =>
  requests.filter(({ url }) => new URL(url).pathname === path);

describe("a new app", () => {
  test("asks for the code, the account and what it needs, and opens", async () => {
    const fake = open();
    await says("How do you want to begin?");
    expect(host.textContent).toContain("docker exec reel reel admin setup-token");
    await code("first");
    await press("Go on");
    await account(fake);
    await until(() => {
      expect(field()).not.toBeNull();
    });
    await userEvent.fill(field()!, "mx.example");
    await press("Save and go on");
    await says("The first run begins now.");
    expect(mail).toBe("mx.example");
    await press("Open Reel");
    await gone();
    expect(location.pathname).toBe("/settings/mail");
    expect(document.activeElement?.id).toBe("main");
  });

  test("lists its backups to whoever has the code, and is not told who that is", async () => {
    open();
    await says("How do you want to begin?");
    await page.getByText("Bring back a backup", { exact: true }).click();
    await code("second");
    await press("Go on");
    await until(() => {
      expect(requests).not.toHaveLength(0);
    });
    await code("first");
    await press("Go on");
    await says("Choose a backup");
    expect(requests.map(({ headers }) => headers.get("X-Auth-Setup-Token"))).toContain("second");
    for (const { headers, credentials } of requests) {
      expect(headers.get("X-Auth-Setup-Token")).not.toBeNull();
      expect(headers.get("Wire-Version")).toBe("1.0");
      expect(headers.has("Account-Expect")).toBe(false);
      expect(credentials).toBe("omit");
    }
  });

  test("brings the settings of a backup back for whoever has just made the account", async () => {
    const fake = open();
    await says("How do you want to begin?");
    await page.getByText("Bring back a backup", { exact: true }).click();
    await code("first");
    await press("Go on");
    await says("Choose a backup");
    await page.getByText("The settings only", { exact: true }).click();
    await press("Next");
    await press("Bring it back");
    await account(fake);
    await until(() => {
      expect(field()).not.toBeNull();
    });
    expect(host.textContent).toMatch(/The settings of .* are back\./u);
    const [sent] = to("/api/backups/settings");
    expect(sent?.headers.get("Account-Expect")).toBe('"ada"');
    expect(sent?.headers.has("X-Auth-Setup-Token")).toBe(false);
  });

  test("needs no step to have an account", async () => {
    mail = "mx.example";
    const fake = open({ first: { steps: [], why: {}, end: "end" }, needsCode: false });
    await account(fake);
    await says("The first run begins now.");
    await press("Open Reel");
    await gone();
  });

  test("asks nothing for an account that the server does not name, and tries again", async () => {
    const fake = open({ needsCode: false });
    fake.answer("me", refuse(401, "auth_required"), noAnswer as never);
    await account(fake);
    await says("The app did not answer.");
    expect(requests).toHaveLength(0);
    await press("Try again");
    await until(() => {
      expect(field()).not.toBeNull();
    });
  });
});

describe("an app that was set up before", () => {
  const CHOICE = "cp-setup-settings";
  const chosen = JSON.stringify({ run: "28", agreed: [], title: "28 December, 02:00" });

  test.each([true, false])(
    "asks for what it lacks on the way to a home of its own (accounts: %s)",
    async (hasAccounts) => {
      const load = vi.fn<NonNullable<Program["load"]>>();
      open({ me: owner() as never, load, home: true, hasAccounts });
      await until(() => {
        expect(field()).not.toBeNull();
      });
      expect(load).not.toHaveBeenCalled();
      await userEvent.fill(field()!, "mx.example");
      await press("Save and go on");
      await press("Open Reel");
      await until(() => {
        expect(load).toHaveBeenCalledExactlyOnceWith("/", "replace");
      });
      expect(host.querySelector(".cp-app")).toBeNull();
    },
  );

  test("opens where no step can set what it lacks", async () => {
    mail = "mx.example";
    lacks = [["disks"]];
    open({ me: owner() as never });
    await gone();
    await until(() => {
      expect(field()?.value).toBe("mx.example");
    });
  });

  test("is not in sight while nobody is signed in, and asks the same person again", async () => {
    const fake = open({ me: owner() as never });
    await until(() => {
      expect(field()).not.toBeNull();
    });
    await userEvent.fill(field()!, "mx.example");
    fake.always("me", refuse(401, "auth_required")).always("state", ok(noSSO(everyMethod)));
    accountChanged();
    await until(() => {
      expect(host.querySelector("main.cp-gate:not([hidden]) h1")?.textContent).toBe("Sign in");
    });
    expect(field()!.checkVisibility()).toBe(false);
    fake.always("me", owner());
    accountChanged();
    await until(() => {
      expect(field()?.checkVisibility()).toBe(true);
    });
    expect(document.activeElement).toBe(field());
    expect(field()?.value).toBe("mx.example");
  });

  test("says that it waits, and has the focus on the steps after a sign-in", async () => {
    const fake = open();
    fake.always("state", ok(noSSO(everyMethod)));
    await until(() => {
      expect(host.querySelector("h1")?.textContent).toBe("Sign in");
    });
    isSlow = true;
    fake.always("me", owner());
    accountChanged();
    await until(() => {
      expect(host.querySelector("[role=status]")?.textContent).toBe("Loading…");
    });
    isSlow = false;
    await until(() => {
      expect(field()).not.toBeNull();
    });
    await until(() => {
      expect(document.activeElement).toBe(host.querySelector(".cp-gate h1"));
    });
  });

  test("goes on with the settings of a backup after a reload", async () => {
    mail = "mx.example";
    sessionStorage.setItem(CHOICE, chosen);
    open({ me: owner() as never });
    await says("The first run begins now.");
    expect(to("/api/backups/settings")).toHaveLength(1);
    expect(sessionStorage.getItem(CHOICE)).toBeNull();
  });

  test("forgets them where somebody has to sign in", async () => {
    mail = "mx.example";
    sessionStorage.setItem(CHOICE, chosen);
    const fake = open();
    fake.always("state", ok(noSSO(everyMethod)));
    await until(() => {
      expect(host.querySelector("h1")?.textContent).toBe("Sign in");
    });
    fake.always("me", owner());
    accountChanged();
    await gone();
    expect(to("/api/backups/settings")).toHaveLength(0);
    expect(sessionStorage.getItem(CHOICE)).toBeNull();
  });

  test("tells whoever may not set what it needs to ask its owner", async () => {
    const reads = { name: "view", counts: true } as never;
    const calls: Plan["calls"] = {
      ...plan.calls,
      "settings.mail.get": {
        run: "get",
        reads: true,
        access: { class: "scoped", right: "view" },
      },
    };
    const { user } = meWith();
    const load = vi.fn<NonNullable<Program["load"]>>();
    const fake = open({
      load,
      me: owner({ owner: false, user: { ...user, rights: [reads] } }) as never,
      calls,
    });
    await says("Ask its owner");
    expect(field()).toBeNull();
    fake.always("logout", ok(undefined));
    await press("Sign out");
    await says("You are signed out.");
    expect(load).toHaveBeenCalledExactlyOnceWith("/sign-in?arrived=signed-out", "assign");
  });
});
