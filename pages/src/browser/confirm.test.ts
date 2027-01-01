// "What it does by itself" in the settings, over a server that waits until somebody
// has said that its settings are right.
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
import { page } from "vitest/browser";

import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
import { confirmIn } from "./own/confirm.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const access = { access: { class: "scoped", right: "view" } };
const label = (section: string, name: string) => `fields.settings.${section}.save.${name}`;
const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["settings"],
  confirms: true,
  sections: [
    {
      name: "log",
      label: "pages.settings.log",
      fields: [
        {
          name: "limits.keep_days",
          label: label("log", "limits.keep_days"),
          kind: "number",
          unit: "days",
        },
        { name: "level", label: label("log", "level"), kind: "text" },
        {
          name: "hosts",
          label: label("log", "hosts"),
          kind: "rows",
          one: "words.host",
          add: "words.add",
          fields: [
            { name: "host", label: label("log", "host"), kind: "text" },
            { name: "on", label: label("log", "on"), kind: "yes" },
          ],
        },
      ],
    },
    {
      name: "people",
      label: "pages.settings.folders",
      fields: [{ name: "shared", label: label("people", "shared"), kind: "yes" }],
    },
  ],
  menu: [],
  pages: [],
  calls: Object.fromEntries(
    [
      "settings.sections",
      "settings.confirm",
      "settings.log.get",
      "settings.log.save",
      "settings.people.get",
      "settings.people.save",
    ].map((name) => [name, { run: name, reads: !/confirm|save/u.test(name), ...access }]),
  ),
  looks: {},
  again: [],
  words: {
    "pages.settings.log": "Log",
    "pages.settings.folders": "Folders",
    [label("log", "limits.keep_days")]: "Days kept",
    [label("log", "level")]: "Level",
    [label("log", "hosts")]: "Hosts",
    [label("log", "host")]: "Host",
    [label("log", "on")]: "On",
    [label("people", "shared")]: "Open to others",
    "errors.store_full": "The disk is full. Nothing was saved.",
  },
};
const endpoints: Program["endpoints"] = Object.fromEntries(
  Object.keys(plan.calls).map((call) => {
    const method = call === "settings.confirm" ? "POST" : "GET";
    const path = `/api/${call.replace(/\.(?:get|save)$/u, "").replace(".", "/")}`;
    return [
      call,
      {
        request: ({ ifMatch }) => ({
          ...{ method, wire: "1.0", operation: call, route: `${method} ${path}`, codes: [] },
          ...{ noEffect: [], preLookup: [], answers: { 200: { body: "json" } } },
          path,
          ...(ifMatch !== undefined && { headers: { "If-Match": String(ifMatch) } }),
        }),
        decode: (value: unknown) => value,
      } satisfies Program["endpoints"][string],
    ];
  }),
);

let state: Record<string, unknown>;
let keep: number;
let refuses: string | undefined;
/** Holds the answer of a yes until the test lets it go. */
let held: Promise<void> | undefined;
const tags: (string | null)[] = [];
const fetchFn: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const { pathname } = new URL(request.url);
  const reply = (status: number, body: unknown) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json", "Wire-Version": "1.0" },
      }),
    );
  if (pathname === "/api/settings/confirm") {
    tags.push(request.headers.get("If-Match"));
    await held;
    if (refuses !== undefined) {
      return reply(412, { code: refuses, message: "no", remediation: "", request_id: "1" });
    }
    state = { ...state, confirmed: true, waits: [] };
    return reply(200, {});
  }
  if (pathname === "/api/settings/sections") {
    return reply(200, state);
  }
  return pathname === "/api/settings/log"
    ? reply(200, {
        value: {
          limits: { keep_days: keep },
          level: "info",
          hosts: [
            { host: "nas", on: true },
            { host: "pi", on: false },
          ],
        },
        tag: "1",
        secrets: {},
      })
    : reply(200, { value: { shared: false }, tag: "1", secrets: {} });
};

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  tags.length = 0;
  keep = 7;
  refuses = undefined;
  held = undefined;
  state = {
    sections: [
      { name: "log", effects: [{ effect: "deletes", fields: ["limits.keep_days"] }] },
      { name: "people", effects: [{ effect: "shares", fields: ["shared"] }] },
    ],
    confirmed: false,
    waits: ["deletes", "shares"],
    tag: "t1",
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

const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const shown = (): HTMLElement =>
  host.querySelector<HTMLElement>("main section[aria-labelledby]:not([hidden])")!;
const open = async (what = "Days kept"): Promise<void> => {
  history.replaceState(null, "", "/settings/by-itself");
  const own = {
    settings: () => import("./own/settings.ts"),
    confirm: () => import("./own/confirm.ts"),
  };
  start(host, { plan, endpoints, makers: {}, own, fetchFn }, life.signal);
  await until(() => {
    expect(shown().textContent).toContain(what);
  });
};
const press = (): Promise<void> =>
  page.getByRole("button", { name: "These are right", exact: true }).click();

describe("what the app does by itself", () => {
  test("stands there with the values of now, and what waits until somebody has looked", async () => {
    await open();
    expect(shown().querySelector(".cp-notice")?.textContent).toBe(
      "Somebody has to look at this first. Until then the app deletes nothing by age or number and shares nothing.",
    );
    const rows = [...shown().querySelectorAll(".cp-setting")].map((one) => [
      one.closest("section")?.querySelector("h3")?.textContent,
      one.querySelector(".cp-label")?.textContent,
      one.querySelector("strong")?.textContent,
      one.querySelector("a")?.getAttribute("href"),
    ]);
    expect(rows).toEqual([
      ["It deletes by", "Days kept", "7 days", "/settings/log?item=limits.keep_days"],
      ["It shares", "Open to others", "No", "/settings/people?item=shared"],
    ]);
    expect(shown().textContent).not.toContain("Level");
  });

  test("goes on once somebody has said that these are right, by the values they saw", async () => {
    await open();
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(new Date(2026, 11, 31, 19, 50));
    const { promise, resolve } = Promise.withResolvers<undefined>();
    held = promise;
    await press();
    // An answer that takes long gives nobody more time than the server does.
    vi.setSystemTime(new Date(2026, 11, 31, 19, 58));
    resolve(undefined);
    await until(() => {
      expect(shown().querySelector(".cp-notice")).toBeNull();
    });
    expect(tags).toEqual(["t1"]);
    expect(shown().querySelector("[role=status]")?.textContent).toMatch(
      /^From now on the app goes by these settings\. Nothing is deleted before tomorrow, (?:19|7):50(?:\sPM)?\.$/u,
    );
    expect(document.activeElement).toBe(shown().querySelector("[role=status]"));
    // The list stays, to be looked at whenever somebody wants to know it.
    expect(shown().textContent).toContain("Days kept");
    expect(shown().querySelector("button")).toBeNull();
  });

  test("shows them anew when one was changed meanwhile, and has said yes to nothing", async () => {
    await open();
    refuses = "stale_version";
    keep = 400;
    state = { ...state, tag: "t2" };
    await press();
    await until(() => {
      expect(shown().querySelector("strong")?.textContent).toBe("400 days");
    });
    expect(shown().querySelector("[role=status]")?.textContent).toContain("Look at them again.");
    refuses = undefined;
    await press();
    await until(() => {
      expect(tags).toEqual(["t1", "t2"]);
    });
  });

  test("says how much a yes deletes, and which values wait for another one", async () => {
    state = {
      ...state,
      sections: [
        {
          name: "log",
          invalid: true,
          effects: [{ effect: "deletes", fields: ["limits.keep_days"] }],
          deletes: [{ field: "limits.keep_days", count: 1212, oldest_at: "2026-03-03T08:00:00Z" }],
        },
        { name: "people", effects: [{ effect: "deletes", fields: ["shared"] }], deletes: [] },
      ],
    };
    await open();
    const [days, people] = [...shown().querySelectorAll(".cp-setting")];
    expect(days?.textContent).toMatch(
      /A day after your yes this deletes 1,212, the oldest from .*3/u,
    );
    expect(days?.textContent).toContain("does not take the stored value");
    expect(people?.textContent).not.toContain("deletes");
  });

  test("leads to the proxies where they stand, under Security", async () => {
    const box = document.createElement("div");
    host.append(box);
    const name = "trusted_proxies";
    const secured = {
      ...plan,
      sections: [],
      signin: [
        {
          name: "reach",
          label: "pages.settings.reach",
          fields: [{ name, label: label("reach", name), kind: "tokens" }],
        },
      ],
      calls: {
        ...plan.calls,
        "settings.reach.save": {
          run: "x",
          reads: false,
          access: { class: "scoped", right: "owner" },
        },
      },
      words: { ...plan.words, [label("reach", name)]: "Trusted proxies" },
    } as Plan;
    const answers: Readonly<Record<string, unknown>> = {
      "settings.sections": {
        sections: [{ name: "reach", effects: [{ effect: "trusts", fields: [name] }] }],
        confirmed: false,
        waits: ["trusts"],
        tag: "t1",
      },
      "settings.reach.get": { value: { [name]: ["172.20.0.5"] }, tag: "1", secrets: {} },
    };
    const site = {
      plan: secured,
      words: secured.words,
      account: () => undefined,
      send: (call: string) => Promise.resolve({ ok: true, data: answers[call] }),
    } as unknown as Parameters<typeof confirmIn>[0]["site"];
    const door = {
      person: () => ({ owner: false, user: { rights: [{ name: "view", counts: true }] } }),
    } as unknown as Parameters<typeof confirmIn>[0]["door"];
    confirmIn({ site, door, settled: () => undefined }, box, {
      signal: life.signal,
    } as Parameters<typeof confirmIn>[2]);
    await until(() => {
      expect(box.querySelector("strong")?.textContent).toBe("172.20.0.5");
    });
    expect(box.querySelector("a")?.getAttribute("href")).toBe(
      "/settings/security?item=trusted_proxies",
    );
    // Only an owner saves them, so only an owner says yes to them.
    expect(box.querySelector("button")).toBeNull();
    expect(box.textContent).toContain("Ask the owner of the app to look at it.");
  });

  test("names every effect that waits, also one it has no field for", async () => {
    state = {
      ...state,
      sections: [
        { name: "log", effects: [{ effect: "trusts", fields: ["hosts.host", "z"] }] },
        { name: "people", effects: [{ effect: "shares", fields: [] }] },
        {
          name: "rules",
          title: "Rules",
          effects: [{ effect: "deletes", fields: ["x", "y"] }],
          deletes: [{ field: "y", count: 3 }],
        },
      ],
    };
    await open("Hosts");
    const rows = [...shown().querySelectorAll(".cp-setting")].map((one) => [
      one.querySelector(".cp-label")?.textContent,
      [...one.querySelectorAll("strong")].map((value) => value.textContent),
    ]);
    expect(rows).toEqual([
      ["x, y", ["Its value is not shown here."]],
      ["Hosts", ["nas, Yes", "pi, No"]],
      ["z", ["Its value is not shown here."]],
      ["Open to others", ["No"]],
    ]);
    expect(shown().textContent).toContain("A day after your yes this deletes 3.");
  });

  test("sends one yes, however often it is pressed", async () => {
    await open();
    const { promise, resolve } = Promise.withResolvers<undefined>();
    held = promise;
    const button = shown().querySelector<HTMLButtonElement>("button")!;
    button.click();
    button.click();
    await until(() => {
      expect(tags).toEqual(["t1"]);
    });
    resolve(undefined);
    await until(() => {
      expect(shown().querySelector("button")).toBeNull();
    });
    expect(tags).toEqual(["t1"]);
  });

  test("draws what has changed meanwhile, and keeps the press and the focus", async () => {
    const box = document.createElement("div");
    host.append(box);
    const part = confirmIn(
      {
        site: {
          plan,
          words: plan.words,
          account: () => undefined,
          send: async (call: string, args: { readonly ifMatch?: string }) => {
            const path = `/api/${call.replace(/\.(?:get|save)$/u, "").replace(".", "/")}`;
            const answer = await fetchFn(new URL(path, location.origin), {
              method: call === "settings.confirm" ? "POST" : "GET",
              ...(args.ifMatch !== undefined && { headers: { "If-Match": args.ifMatch } }),
            });
            return { ok: answer.ok, data: await answer.json() };
          },
        } as unknown as Parameters<typeof confirmIn>[0]["site"],
        door: undefined,
        settled: () => undefined,
      },
      box,
      { signal: life.signal } as Parameters<typeof confirmIn>[2],
    );
    const status = (): string | null | undefined => box.querySelector("[role=status]")?.textContent;
    await until(() => {
      expect(box.querySelector("button")).not.toBeNull();
    });
    const button = box.querySelector("button")!;
    button.focus();
    // More is old enough now, and nobody has changed a thing.
    state = {
      ...state,
      sections: [
        {
          name: "log",
          effects: [{ effect: "deletes", fields: ["limits.keep_days"] }],
          deletes: [{ field: "limits.keep_days", count: 5 }],
        },
        { name: "people", effects: [{ effect: "shares", fields: ["shared"] }] },
      ],
    };
    part.changed?.();
    await until(() => {
      expect(box.textContent).toContain("deletes 5.");
    });
    expect(status()).toBe("");
    expect(document.activeElement).toBe(button);
    keep = 1;
    state = { ...state, tag: "t2" };
    part.changed?.();
    await until(() => {
      expect(box.textContent).toContain("1 days");
    });
    expect(status()).toContain("Look at them again.");
    expect(document.activeElement).toBe(box.querySelector("[role=status]"));
    button.click();
    await until(() => {
      expect(tags).toEqual(["t2"]);
    });
  });

  test("asks for the owner once the server says that a right is missing", async () => {
    await open();
    refuses = "right_missing";
    await press();
    await until(() => {
      expect(shown().querySelector(".cp-notice")?.textContent).toContain("Ask the owner");
    });
    expect(shown().querySelector("button")).toBeNull();
  });

  test("says why it was not taken", async () => {
    await open();
    refuses = "store_full";
    await press();
    await until(() => {
      expect(shown().querySelector("[role=status]")?.textContent).toBe(
        "The disk is full. Nothing was saved.",
      );
    });
    expect(shown().querySelector(".cp-notice")).not.toBeNull();
  });

  test("leads whoever may not see all of it to the owner", async () => {
    delete state["tag"];
    await open();
    expect(shown().querySelector(".cp-notice")?.textContent).toContain("Ask the owner");
    expect(shown().querySelector("button")).toBeNull();
  });
});
