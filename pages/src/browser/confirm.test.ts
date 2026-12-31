// "What it does by itself" in the settings, over a server that waits until somebody
// has said that its settings are right.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";

import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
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
        { name: "limits.keep_days", label: label("log", "limits.keep_days"), kind: "number" },
        { name: "level", label: label("log", "level"), kind: "text" },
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
    ? reply(200, { value: { limits: { keep_days: keep }, level: "info" }, tag: "1", secrets: {} })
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
  state = {
    sections: [
      { name: "log", effects: [{ effect: "deletes", fields: ["limits.keep_days"] }] },
      { name: "people", effects: [{ effect: "shares", fields: ["shared"] }] },
      { name: "of_a_later_version", effects: [{ effect: "deletes", fields: ["x"] }] },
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
const open = async (): Promise<void> => {
  history.replaceState(null, "", "/settings/by-itself");
  const own = {
    settings: () => import("./own/settings.ts"),
    confirm: () => import("./own/confirm.ts"),
  };
  start(host, { plan, endpoints, makers: {}, own, fetchFn }, life.signal);
  await until(() => {
    expect(shown().textContent).toContain("Days kept");
  });
};
const press = (): Promise<void> =>
  page.getByRole("button", { name: "These are right", exact: true }).click();

describe("what the app does by itself", () => {
  test("stands there with the values of now, and what waits until somebody has looked", async () => {
    await open();
    expect(shown().querySelector(".cp-notice")?.textContent).toBe(
      "Nobody has looked at this yet. Until then the app deletes nothing by age or number and shares nothing.",
    );
    const rows = [...shown().querySelectorAll(".cp-setting")].map((one) => [
      one.closest("section")?.querySelector("h3")?.textContent,
      one.querySelector(".cp-label")?.textContent,
      one.querySelector("strong")?.textContent,
      one.querySelector("a")?.getAttribute("href"),
    ]);
    expect(rows).toEqual([
      ["It deletes by", "Days kept", "7", "/settings/log?item=limits.keep_days"],
      ["It shares", "Open to others", "No", "/settings/people?item=shared"],
    ]);
    expect(shown().textContent).not.toContain("Level");
  });

  test("goes on once somebody has said that these are right, by the values they saw", async () => {
    await open();
    await press();
    await until(() => {
      expect(shown().querySelector(".cp-notice")).toBeNull();
    });
    expect(tags).toEqual(["t1"]);
    expect(shown().querySelector("[role=status]")?.textContent).toBe(
      "From now on the app goes by these settings.",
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
      expect(shown().querySelector("strong")?.textContent).toBe("400");
    });
    expect(shown().querySelector("[role=status]")?.textContent).toContain("Look at them again.");
    refuses = undefined;
    await press();
    await until(() => {
      expect(tags).toEqual(["t1", "t2"]);
    });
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
