// The sign in the header over a server that is made up of one function.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Plan } from "../plan.ts";
import { addressesOf } from "./address.ts";
import type { Answer } from "./calls.ts";
import { still, type Live } from "./live.ts";
import { signOf } from "./sign.ts";
import { done, refused } from "./test-helpers/sample.ts";

useSystemSheet();

const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  own: ["settings"],
  menu: [],
  pages: [
    {
      page: "source",
      at: "/sources/:id",
      title: { words: "" },
      data: {},
      pieces: {},
      zones: "",
    },
  ],
  calls: { "status.get": { run: "statusGet", reads: true } },
  looks: {},
  again: [],
  status: { call: "status.get", args: [] },
  conditions: {
    source_down: { go: { page: "source", with: { id: { from: "field", at: "/id" } } } },
    disk_low: { go: { page: "settings", with: {} }, urgent: true },
  },
  words: {
    "conditions.source_down":
      "{name} does not answer, {tries_count, plural, one {# try} other {# tries}} so far.",
    "conditions.disk_low": "The disk is nearly full: {free_bytes} are left.",
  },
};
const down = {
  code: "source_down",
  id: "7",
  level: "problem",
  since: "2026-12-30T20:00:00Z",
  facts: { name: "Sonarr", tries_count: 3 },
};
const low = {
  code: "disk_low",
  id: "",
  level: "warning",
  since: "2026-12-29T20:00:00Z",
  facts: { free_bytes: 2_147_483_648 },
};
const noAnswer: Answer = {
  ok: false,
  failure: "network",
  status: 0,
  sent: true,
  mayHaveRun: false,
};

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  vi.useRealTimers();
  life.abort();
  host.remove();
});

function sign(
  answer: () => Answer | Promise<Answer>,
  { live = still, ...more }: { readonly live?: Live } & Partial<Plan> = {},
) {
  const own = { ...plan, ...more };
  const send = vi.fn(async () => answer());
  const isSeen = vi.fn(() => true);
  const app = { words: own.words, looks: {}, href: addressesOf(own.pages, own.own).href };
  const made = signOf({ plan: own, app, live, send, isSeen, signal: life.signal });
  host.append(...made.tools, made.banner);
  const [button, panel] = made.tools;
  return { ...made, button: button!, panel: panel!, send, isSeen };
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });

describe("the sign in the header", () => {
  test("says that it looks, and then that all is good, once the server has said so", async () => {
    let give: (answer: Answer) => void = () => undefined;
    const { button, send } = sign(() => new Promise((over) => (give = over)));
    expect(button.textContent).toBe("Looking…");
    expect(button.dataset["state"]).toBeUndefined();
    give(done({ conditions: [] }));
    await until(() => expect(button.textContent).toBe("All good"));
    // It keeps no sign-in alive.
    expect(send).toHaveBeenCalledWith("status.get", {}, expect.objectContaining({ passive: true }));
  });

  test("names each problem in the app's words, with the way to where it is put right", async () => {
    const { button, panel, banner } = sign(() => done({ conditions: [low, down] }));
    await until(() => expect(button.dataset["state"]).toBe("problem"));
    button.click();
    const rows = [...panel.querySelectorAll("a")].map((row) => [
      row.getAttribute("href"),
      row.textContent,
    ]);
    expect(rows).toEqual([
      ["/sources/7", expect.stringContaining("Sonarr does not answer, 3 tries so far.")],
      ["/settings", expect.stringMatching(/The disk is nearly full: 2\.1.GB are left\./u)],
    ]);
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain("The disk is nearly full");
    expect(banner.textContent).not.toContain("Sonarr");
  });

  test("shows a condition that came later than the page by its code", async () => {
    const { button, panel } = sign(() => done({ conditions: [{ ...down, code: "brand_new" }] }));
    await until(() => expect(button.textContent).toContain("1 problem"));
    expect(panel.textContent).toContain("brand_new");
  });

  test("says that the server is away, also before it has said anything, and that it is back", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    let answer: Answer = noAnswer;
    const { button, isSeen, send } = sign(() => answer);
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toContain("Reconnecting");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(button.textContent).toContain("Offline");
    answer = done({ conditions: [] });
    isSeen.mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send).toHaveBeenCalledOnce();
    isSeen.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(button.textContent).toBe("All good");
  });

  test("hears from every answer of the app whether the server is there", async () => {
    const { button, heard } = sign(() => done({ conditions: [] }));
    await until(() => expect(button.textContent).toBe("All good"));
    heard(false);
    expect(button.textContent).toContain("Reconnecting");
    heard(true);
    expect(button.textContent).toBe("All good");
  });

  test("keeps what it said when the server refuses to say it once", async () => {
    let answer: Answer = done({ conditions: [down] });
    const { button, now, heard } = sign(() => answer);
    await until(() => expect(button.dataset["state"]).toBe("problem"));
    answer = refused("internal_error");
    await now();
    heard(true);
    expect(button.dataset["state"]).toBe("problem");
  });

  test("says how many things wait, which is no problem by itself", async () => {
    const { button, panel, waits } = sign(() => done({ conditions: [] }));
    waits(1);
    expect(button.textContent).toBe("Looking…");
    await until(() => expect(button.textContent).toBe("All good"));
    expect(panel.querySelector('a[href="/needs"]')?.textContent).toContain("1 thing waits for you");
    waits(0);
    expect(panel.querySelector('a[href="/needs"]')).toBeNull();
  });

  test("says no more than that the server is there in an app that does not say how it is", () => {
    const { status: _status, ...rest } = plan;
    const made = signOf({
      plan: { ...rest, conditions: {} },
      app: { words: {}, looks: {}, href: () => undefined },
      live: still,
      send: () => Promise.resolve(noAnswer),
      isSeen: () => true,
      signal: life.signal,
    });
    expect(made.tools[0]?.textContent).toBe("Connected");
    made.heard(false);
    expect(made.tools[0]?.textContent).toContain("Reconnecting");
  });
});
