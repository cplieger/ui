// A new app behind the real door: a backup or the first account, and then what the
// app cannot do without.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { trustedDevice } from "../../../src/screens/account/account.js";
import {
  everyMethod,
  Fake,
  meWith,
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
    backups: { path: "/api/backups/setup", mount: "-v /mnt/nas/backups:/backups/nas" },
  },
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
let backups: ReturnType<typeof backupsOf>;
beforeEach(() => {
  sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  requests = [];
  mail = undefined;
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
  if (pathname === "/api/settings/sections") {
    return reply(200, {
      sections: [{ name: "mail", title: "Mail" }],
      missing: mail === undefined ? [["mail"]] : [],
    });
  }
  if (request.method === "PUT") {
    ({ host: mail } = ((await request.json()) as { value: { host: string } }).value);
  }
  return reply(200, { value: { host: mail ?? "" }, tag: "1", secrets: {} });
};

/** Opens the app before anybody has an account there. */
function open(): Fake {
  history.replaceState(null, "", "/settings/mail");
  const fake = new Fake()
    .always("me", refuse(401, "auth_required"))
    .always("setupPassword", ok({ signed_in: true } as never))
    .always(
      "state",
      ok({ ...noSSO(everyMethod), setup_required: true, setup_token_required: true }),
    );
  start(
    host,
    {
      plan,
      endpoints,
      makers: {},
      own: {
        settings: () => import("./own/settings.ts"),
        first: () => import("./own/first.ts"),
      },
      fetchFn,
      door: (behind) => door(fake.client, trustedDevice(), behind),
    },
    life.signal,
  );
  return fake;
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const says = (text: string): Promise<void> =>
  until(() => {
    expect(host.querySelector("main.cp-gate")?.textContent).toContain(text);
  });
const press = (name: string): Promise<void> =>
  page.getByRole("button", { name, exact: true }).click();
const code = (text: string): Promise<void> =>
  userEvent.fill(page.getByRole("textbox", { name: "Setup code (Required)" }), text);

test("a new app asks for the code, the account and what it needs, and opens", async () => {
  const fake = open();
  await says("How do you want to begin?");
  expect(host.textContent).toContain("docker exec reel reel admin setup-token");
  await code("first");
  await press("Go on");
  await until(() => {
    expect(host.querySelector("input[name=username]")).not.toBeNull();
  });
  await userEvent.fill(host.querySelector("input[name=username]")!, "ada@films.example");
  await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
  fake.always("me", ok(meWith({}, { owner: true })));
  await press("Create account");
  await until(() => {
    expect(host.querySelector('[data-field="host"] input')).not.toBeNull();
  });
  await userEvent.fill(host.querySelector('[data-field="host"] input')!, "mx.example");
  await press("Save and go on");
  await says("The first run begins now.");
  expect(mail).toBe("mx.example");
  await press("Open Reel");
  await until(() => {
    expect(host.querySelector("main.cp-gate")).toBeNull();
  });
  expect(location.pathname).toBe("/settings/mail");
});

test("a new app lists its backups to whoever has the code, and is not told who that is", async () => {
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
