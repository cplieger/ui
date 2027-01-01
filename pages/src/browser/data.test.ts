// "Data" in the settings: the backups, their form and the history, over a server
// that keeps them in memory.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const access = { access: { class: "scoped", right: "view" } };
const field = (section: string, name: string) => `fields.settings.${section}.save.${name}`;
const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["settings"],
  sections: [
    {
      name: "mail",
      label: "pages.settings.mail",
      fields: [
        { name: "host", label: field("mail", "host"), kind: "text", empty: "" },
        { name: "password", label: field("mail", "password"), kind: "secret" },
      ],
    },
  ],
  data: {
    backups: {
      path: "/api/backups",
      can: { see: {}, make: {}, restore: {}, settings: {} },
      kept: {
        name: "backups",
        label: "pages.settings.backups",
        fields: [{ name: "hour", label: field("backups", "hour"), kind: "number", needed: true }],
      },
    },
    changes: true,
  },
  menu: [],
  pages: [],
  calls: Object.fromEntries(
    [
      "settings.sections",
      "settings.changes",
      "settings.mail.get",
      "settings.mail.save",
      "settings.backups.get",
      "settings.backups.save",
    ].map((name) => [name, { run: name, reads: !name.endsWith(".save"), ...access }]),
  ),
  looks: {},
  again: [],
  words: {
    "pages.settings.mail": "Mail",
    "pages.settings.backups": "When, and how many are kept",
    [field("mail", "host")]: "Mail server",
    [field("mail", "password")]: "Password",
    [field("backups", "hour")]: "Hour",
    "backups.notes": "small notes",
  },
};
const FILE_CALLS = ["settings.import", "settings.import.check"];
const endpoints: Program["endpoints"] = Object.fromEntries(
  [...Object.keys(plan.calls), ...FILE_CALLS].map((call) => {
    const isFile = call.startsWith("settings.import");
    const path = `/api/${call.replace(/\.(?:get|save)$/u, "").replaceAll(".", "/")}`;
    const method = isFile ? "POST" : call.endsWith(".save") ? "PUT" : "GET";
    return [
      call,
      {
        request: ({ cursor, body, ifMatch, tag }) => ({
          ...{ method, wire: "1.0", operation: call, route: `${method} ${path}` },
          codes: isFile ? ["stale_version", "settings_file_newer", "invalid_body"] : [],
          ...{ noEffect: [], preLookup: [], answers: { 200: { body: "json" } } },
          path:
            cursor !== undefined
              ? `${path}?cursor=${String(cursor)}`
              : tag !== undefined
                ? `${path}?tag=${String(tag)}`
                : path,
          ...(ifMatch !== undefined && { headers: { "If-Match": String(ifMatch) } }),
          ...(body instanceof Blob
            ? { body: { kind: "bytes", value: body, type: "application/json" } }
            : body !== undefined && { body: { kind: "json", value: body } }),
        }),
        decode: (value: unknown) => value,
      } satisfies Program["endpoints"][string],
    ];
  }),
);

const change = (id: number, more: object = {}) => ({
  id: String(id),
  at: "2026-12-30T10:00:00Z",
  by: "ada",
  section: "mail",
  fields: ["host", "secrets.password (kept)"],
  ...more,
});
const run = {
  ...{ run: "28", made: "2026-12-28T02:00:00Z", unchanged_since: "2026-12-28T02:00:00Z" },
  ...{ why: "nightly", by: "", version: "1.4.0", counts: { notes: 214 }, files: [] },
};
let answers: Record<string, unknown>;
/** The code of a refusal, by what was asked. */
let refusals: Record<string, string>;
let asked: string[];
const fetchFn: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const { pathname, search } = new URL(request.url);
  const line = `${request.method} ${pathname}${search}`;
  asked.push(line);
  const refused = refusals[line];
  const body = refused === undefined ? answers[line] : undefined;
  const code = refused ?? "not_found";
  return Promise.resolve(
    new Response(JSON.stringify(body ?? { code, message: "", remediation: "", request_id: "1" }), {
      status: body === undefined ? (refused === undefined ? 404 : 422) : 200,
      headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
    }),
  );
};

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  asked = [];
  refusals = {};
  answers = {
    "GET /api/settings/sections": {
      sections: [{ name: "mail", secret_missing: true }, { name: "backups" }],
    },
    "GET /api/settings/mail": { value: { host: "mx" }, tag: "1", secrets: { password: "again" } },
    "GET /api/settings/backups": { value: { hour: 2 }, tag: "1", secrets: {} },
    "GET /api/settings/changes": {
      items: [change(3), change(2, { section: "backups", fields: ["hour"] })],
      next_cursor: "n",
      total: 3,
    },
    "GET /api/settings/changes?cursor=n": {
      items: [change(1, { section: "old_one", fields: null, by: "script" })],
      total: 3,
    },
    "GET /api/backups/state": { counts: { notes: 230 }, conditions: [], time_zone: "Europe/Paris" },
    "GET /api/backups/runs": { runs: [run], same_disk: false },
    "GET /api/backups/replaced": { states: [], unread: false },
    "GET /api/backups/folders": { folders: [], gone: false },
  };
});
afterEach(() => {
  life.abort();
  host.remove();
  resetActionFramework();
});
afterAll(() => {
  history.replaceState(null, "", BEFORE);
});
const open = (address: string, more: Partial<Program> = {}): void => {
  history.replaceState(null, "", address);
  const own = {
    settings: () => import("./own/settings.ts"),
    data: () => import("./own/data.ts"),
  };
  start(host, { plan, endpoints, makers: {}, own, fetchFn, ...more }, life.signal);
};
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const shown = (): HTMLElement =>
  host.querySelector<HTMLElement>("main section[aria-labelledby]:not([hidden])")!;
describe("data", () => {
  test("has the backups in the app's words, their form and who has changed what, in this order", async () => {
    open("/settings/data");
    await until(() => {
      expect(shown().querySelector('[data-field="hour"] input')).not.toBeNull();
      expect(shown().textContent).toContain("214 small notes");
    });
    expect(
      [...shown().querySelectorAll(":is(h2, h3):not(dialog *)")].map((one) => one.textContent),
    ).toEqual(["Data", "When, and how many are kept", "Changes to the settings"]);
    expect(shown().textContent).toContain("Time zone: Europe/Paris");
    expect(host.querySelector('.cp-settings-nav a[href="/settings/data"]')?.textContent).toBe(
      "Data",
    );
    expect(document.title).toBe("Data · Settings · Reel");
  });

  test("names what was changed as the settings do, and shows more on a press", async () => {
    open("/settings/data");
    await until(() => {
      expect(shown().textContent).toContain("Mail server, Password (kept)");
    });
    const text = shown().textContent;
    expect(text).toContain("When, and how many are kept");
    expect(text).not.toContain("old_one");
    const more = [...shown().querySelectorAll("button")].find((one) =>
      one.textContent.startsWith("Show"),
    );
    await userEvent.click(more!);
    await until(() => {
      expect(shown().textContent).toContain("old_one");
      expect(shown().textContent).toContain("script");
    });
    // What was there stays.
    expect(shown().textContent).toContain("Mail server, Password");
  });

  test("names a change of the way into the app, whose form stands under Security", async () => {
    const label = field("reach", "trusted_proxies");
    answers["GET /api/settings/changes"] = {
      items: [change(4, { section: "reach", fields: ["trusted_proxies"] })],
      total: 1,
    };
    open("/settings/data", {
      plan: {
        ...plan,
        signin: [
          {
            name: "reach",
            label: "pages.settings.reach",
            fields: [{ name: "trusted_proxies", label, kind: "tokens" }],
          },
        ],
        words: { ...plan.words, "pages.settings.reach": "The way in", [label]: "Trusted proxies" },
      },
    });
    await until(() => {
      expect(shown().textContent).toContain("Trusted proxies");
      expect(shown().textContent).toContain("The way in");
    });
  });

  test("leads to the hour, from the backups and from an address", async () => {
    open("/settings/data?item=hour");
    await until(() => {
      expect(document.activeElement).toBe(shown().querySelector('[data-field="hour"] input'));
    });
    expect(shown().querySelector('a[href="/settings/data?item=hour"]')).not.toBeNull();
  });

  test("says when the changes cannot be read, and shows them on another try", async () => {
    const { "GET /api/settings/changes": came, ...rest } = answers;
    answers = rest;
    open("/settings/data");
    await until(() => {
      expect(shown().textContent).toContain("The changes cannot be read right now.");
    });
    answers = { ...answers, "GET /api/settings/changes": came };
    const again = [...shown().querySelectorAll("button")].filter((one) =>
      /again/iu.test(one.textContent),
    );
    await userEvent.click(again.at(-1)!);
    await until(() => {
      expect(shown().textContent).toContain("Mail server, Password");
    });
  });

  test("begins the changes anew where some came while more were read, so none is missing", async () => {
    let more: ((answer: Response) => void) | undefined;
    const slow: typeof fetch = (input, init) =>
      new URL(new Request(input, init).url).search === "?cursor=n"
        ? new Promise((over) => {
            more = over;
          })
        : fetchFn(input, init);
    open("/settings/data", { fetchFn: slow });
    await until(() => {
      expect(shown().textContent).toContain("Mail server, Password");
    });
    const button = [...shown().querySelectorAll("button")].find((one) =>
      one.textContent.startsWith("Show"),
    );
    await userEvent.click(button!);
    await until(() => {
      expect(more).toBeDefined();
    });
    answers = {
      ...answers,
      "GET /api/settings/changes": {
        items: [change(4, { by: "newest" }), change(3), change(2, { by: "between" })],
        total: 4,
        next_cursor: "m",
      },
    };
    // Whoever comes back to it reads what was changed elsewhere.
    host.querySelector<HTMLElement>('.cp-settings-nav a[href="/settings/mail"]')!.click();
    await until(() => {
      expect(location.pathname).toBe("/settings/mail");
    });
    host.querySelector<HTMLElement>('.cp-settings-nav a[href="/settings/data"]')!.click();
    await until(() => {
      expect(shown().textContent).toContain("newest");
    });
    more!(
      new Response(JSON.stringify({ items: [change(1, { by: "too_old" })], total: 3 }), {
        headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
      }),
    );
    await new Promise((over) => setTimeout(over, 100));
    expect(shown().textContent).toContain("between");
    expect(shown().textContent).not.toContain("too_old");
  });

  test("has no form for the hour where the person may not read it", async () => {
    const calls = {
      ...plan.calls,
      "settings.backups.get": { run: "", reads: true, access: { class: "scoped", right: "no" } },
    };
    const door = {
      ...{ lost: [], admit: () => Promise.resolve(), ask: () => undefined },
      ...{ account: () => undefined, person: () => ({ owner: false, user: { rights: [] } }) },
      ...{ renew: () => Promise.resolve(), confirmed: (send: unknown) => send },
    };
    const own = Object.fromEntries(
      Object.entries(calls).map(([k, v]) => [
        k,
        { ...v, ...(k !== "settings.backups.get" && { access: { class: "session" } }) },
      ]),
    );
    open("/settings/data", {
      plan: { ...plan, calls: own },
      door: () => door as never,
    });
    await until(() => {
      expect(shown().textContent).toContain("214 small notes");
    });
    expect(shown().querySelector('[data-field="hour"]')).toBeNull();
    expect(shown().querySelector('a[href="/settings/data?item=hour"]')).toBeNull();
  });

  test("is left out where the person may see nothing of it", async () => {
    open("/settings", { plan: { ...plan, data: {} } });
    await until(() => {
      expect(host.querySelector(".cp-settings-nav a")).not.toBeNull();
    });
    expect(host.querySelector('.cp-settings-nav a[href="/settings/data"]')).toBeNull();
  });
});

describe("a file of settings", () => {
  const filed: Plan = {
    ...plan,
    data: { ...plan.data, file: true },
    calls: {
      ...plan.calls,
      ...Object.fromEntries(
        FILE_CALLS.map((name) => [name, { run: name, reads: false, body: true, ...access }]),
      ),
    },
    words: {
      ...plan.words,
      "errors.right_missing": "You may not do this.",
      "errors.range": "This does not fit.",
      "errors.save_deletes": "A day from now this deletes what is older.",
      "errors.settings_file_newer": "This file is of a newer version of the app.",
    },
  };
  const checked = (more: object = {}): object => ({
    ...{ changed: { mail: ["host"], backups: ["hour"] }, sections: ["mail", "backups"] },
    ...{ after: { mail: { host: "post" }, backups: { hour: 4 } }, unknown: {} },
    ...{ tables: [], warnings: [], fields: {}, kept: [], absent: [], secrets_missing: [] },
    ...{ tag: "t1" },
    ...more,
  });
  const CHECK = "POST /api/settings/import/check";
  const button = (name: string): HTMLButtonElement | undefined =>
    [...shown().querySelectorAll("button")].find((one) => one.textContent === name);
  /** Opens "Data" and chooses a file there. */
  const choose = async (): Promise<void> => {
    open("/settings/data", { plan: filed });
    await until(() => {
      expect(button("Choose a file")).toBeDefined();
    });
    const field = shown().querySelector<HTMLInputElement>("input[type=file]")!;
    const files = new DataTransfer();
    files.items.add(new File(['{"settings":{}}'], "settings.json"));
    field.files = files.files;
    field.dispatchEvent(new Event("change"));
  };
  const text = (): string => shown().textContent;

  test("says what it changes, in the words of the forms, before anything is saved", async () => {
    answers[CHECK] = checked({
      tables: [{ name: "notes", removed: 3, added: 4 }],
      warnings: [{ code: "save_deletes", field: "backups.hour" }],
      secrets_missing: ["mail.password"],
      kept: ["address"],
      unknown: { mail: 2 },
    });
    await choose();
    await until(() => {
      expect(text()).toContain("This file changes 3 things:");
    });
    expect(text()).toContain("Mail serverMailNow: mxThen: post");
    expect(text()).toContain("HourWhen, and how many are keptNow: 2Then: 4");
    expect(text()).toContain("small notes3 go, 4 come");
    expect(text()).toContain("When, and how many are kept, Hour: A day from now this deletes");
    expect(text()).toContain("Type these in again afterwards: Mail, Password.");
    expect(text()).toContain("stay as they are: address.");
    expect(text()).toContain("does not know 2 values in it");
    expect(document.activeElement?.textContent).toBe("This file changes 3 things:");
    expect(asked.filter((line) => line.startsWith("POST"))).toEqual([CHECK]);
    button("Leave it as it is")?.click();
    await until(() => {
      expect(text()).not.toContain("This file changes");
    });
    expect(document.activeElement).toBe(button("Choose a file"));
  });

  test("brings in just what was shown, and says what has to be typed in again", async () => {
    answers[CHECK] = checked();
    answers["POST /api/settings/import?tag=t1"] = checked();
    await choose();
    await until(() => {
      expect(button("Change all 2")).toBeDefined();
    });
    button("Change all 2")?.click();
    await until(() => {
      expect(text()).toContain("The settings of the file are here now.");
      expect(shown().querySelector('a[href="/settings/mail"]')?.textContent).toBe("Mail");
    });
    expect(button("Change all 2")).toBeUndefined();
  });

  test("asks once more where somebody has saved meanwhile", async () => {
    answers[CHECK] = checked();
    refusals["POST /api/settings/import?tag=t1"] = "stale_version";
    await choose();
    await until(() => {
      expect(button("Change all 2")).toBeDefined();
    });
    answers[CHECK] = checked({ changed: { mail: ["host"] }, tag: "t2" });
    button("Change all 2")?.click();
    await until(() => {
      expect(text()).toContain("Somebody has saved settings meanwhile.");
      expect(button("Change it")).toBeDefined();
    });
  });

  test.each([
    ["a file of a newer version", "settings_file_newer", "This file is of a newer version"],
    ["one that is no file of settings", "invalid_body", "This is no file of settings."],
  ])("says why %s is not taken", async (_, code, words) => {
    refusals[CHECK] = code;
    await choose();
    await until(() => {
      expect(text()).toContain(words);
    });
    expect(button("Choose a file")).toBeDefined();
  });

  test("names what in it does not fit, and offers nothing then", async () => {
    answers[CHECK] = checked({ fields: { "backups.hour": { code: "range" } } });
    await choose();
    await until(() => {
      expect(text()).toContain("When, and how many are kept, Hour: This does not fit.");
    });
    expect(text()).toContain("This file cannot be brought in.");
    expect(button("Change all 2")).toBeUndefined();
  });

  test("says when it changes nothing", async () => {
    answers[CHECK] = checked({ changed: {} });
    await choose();
    await until(() => {
      expect(text()).toContain("This file changes nothing here.");
    });
  });
});
