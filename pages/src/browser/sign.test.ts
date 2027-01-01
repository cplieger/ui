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
  own: ["needs", "settings"],
  needs: { path: "/api/needs", page: "needs" },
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
      "{name} ({id}) does not answer, {tries_count, plural, one {# try} other {# tries}} so far.",
    "conditions.disk_low": "The disk is nearly full: {free_bytes} are left.",
    "conditions.disk_low.quota": "The quota is nearly used up: {free_bytes} are left.",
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
const good = done({ conditions: [] });
const noAnswer: Answer = {
  ok: false,
  failure: "network",
  status: 0,
  sent: true,
  mayHaveRun: false,
};
/** What a proxy says whose app is away. */
const badGateway: Answer = {
  ok: false,
  failure: "unexpected",
  status: 502,
  headers: new Headers({ "Content-Type": "text/html" }),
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
  life.abort();
  vi.useRealTimers();
  host.remove();
});

function sign(
  answer: () => Answer | Promise<Answer>,
  { live = still, ...more }: { readonly live?: Live } & Partial<Plan> = {},
) {
  const own: Plan = { ...plan, ...more };
  const send = vi.fn(async () => answer());
  const reach = vi.fn(async () => (await answer()).ok);
  const again = vi.fn(() => Promise.resolve());
  const isSeen = vi.fn(() => true);
  const app = { words: own.words, looks: {}, href: addressesOf(own.pages, own.own).href };
  const made = signOf({
    plan: own,
    app,
    live,
    send,
    reach,
    again,
    isSeen,
    signal: life.signal,
  });
  host.append(...made.tools, made.banner);
  const [button, panel] = made.tools;
  return { ...made, button: button!, panel: panel!, send, reach, again, isSeen };
}
/** An app that does not say how it is, and may not say its version either. */
const silent = (answer: () => Answer | Promise<Answer>, hasVersion = true) => {
  const { status: _, ...rest } = plan;
  const reach = vi.fn(async () => (await answer()).ok);
  const again = vi.fn(() => Promise.resolve());
  const made = signOf({
    plan: { ...rest, conditions: {} },
    app: { words: {}, looks: {}, href: () => undefined },
    live: still,
    send: () => Promise.resolve(noAnswer),
    reach: hasVersion ? reach : undefined,
    again,
    isSeen: () => true,
    signal: life.signal,
  });
  host.append(...made.tools);
  const [button, panel] = made.tools;
  return { ...made, button: button!, panel: panel!, reach, again };
};
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });
const pass = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const useClock = (): void => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
};
const retry = (panel: HTMLElement): HTMLElement | null => panel.querySelector("[data-cp-retry]");

describe("the sign in the header", () => {
  test("says that it looks, and then that all is good, once the server has said so", async () => {
    let give: (answer: Answer) => void = () => undefined;
    const { button, panel, send } = sign(() => new Promise((over) => (give = over)));
    expect(button.textContent).toBe("Looking…");
    // The panel can be opened before that, and says the same.
    button.click();
    expect(panel.querySelector("h2")?.textContent).toBe("Looking…");
    give(good);
    await until(() => expect(button.textContent).toBe("All good"));
    // It keeps no sign-in alive, and waits for less time than live lists do.
    expect(send).toHaveBeenCalledWith(
      "status.get",
      {},
      expect.objectContaining({ passive: true, timeoutMs: 8000 }),
    );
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
      ["/sources/7", expect.stringContaining("Sonarr (7) does not answer, 3 tries so far.")],
      ["/settings/general", expect.stringMatching(/The disk is nearly full: 2\.1.GB are left\./u)],
    ]);
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain("The disk is nearly full");
    expect(banner.textContent).not.toContain("Sonarr");
  });

  test("says why, where the app has a sentence for the reason", async () => {
    const facts = { ...low.facts, reason: "quota" };
    const { panel } = sign(() => done({ conditions: [{ ...low, facts }] }));
    await vi.waitFor(() => {
      expect(panel.textContent).toMatch(/The quota is nearly used up: 2(?:\.\d+)?.GB are left\./u);
    });
  });

  test("shows a condition that came later than the page by its code", async () => {
    const { button, panel } = sign(() => done({ conditions: [{ ...down, code: "brand_new" }] }));
    await until(() => expect(button.textContent).toContain("1 problem"));
    expect(panel.textContent).toContain("brand_new");
  });

  test("says how many things wait, which is no problem by itself", async () => {
    const { button, panel, waits } = sign(() => good);
    waits(1);
    expect(button.textContent).toBe("Looking…");
    await until(() => expect(button.textContent).toBe("All good"));
    const row = (): Element | null => panel.querySelector('a[href="/needs"]');
    expect(row()?.textContent).toContain("1 thing waits for you");
    waits(0);
    expect(row()).toBeNull();
  });

  test("leads to the app's own page of what waits", async () => {
    const queue = { page: "queue", at: "/", title: { words: "" }, data: {}, pieces: {}, zones: "" };
    const { panel, waits } = sign(() => good, {
      own: ["settings"],
      pages: [...plan.pages, queue],
      needs: { path: "/api/needs", page: "queue" },
    });
    waits(3);
    expect(panel.querySelector('a[href="/"]')?.textContent).toContain("3 things wait for you");
  });
});

describe("an answer that says nothing of how the app is", () => {
  test("is never taken for one that all is good", async () => {
    let answer: Answer = refused("auth_forbidden");
    const { button, panel } = sign(() => answer);
    await until(() => expect(button.textContent).toBe("Connected"));
    expect(button.dataset["state"]).toBe("unsaid");
    expect(panel.textContent).toContain("How the app is could not be read just now.");
    answer = good;
    retry(panel)?.click();
    await until(() => expect(button.textContent).toBe("All good"));
    expect(panel.textContent).not.toContain("could not be read");
    expect(retry(panel)).toBeNull();
  });

  test("leaves standing what was wrong before, and not that all was good", async () => {
    let answer: Answer = done({ conditions: [down] });
    const { button, panel, now } = sign(() => answer);
    await until(() => expect(button.dataset["state"]).toBe("problem"));
    answer = refused("internal_error");
    await now();
    expect(button.textContent).toBe("1 problem");
    expect(panel.textContent).toContain("could not be read just now");
    answer = good;
    await now();
    expect(button.textContent).toBe("All good");
    answer = refused("internal_error");
    await now();
    expect(button.textContent).toBe("Connected");
  });

  test("is that of a proxy whose app is away, too", async () => {
    const { button } = sign(() => badGateway);
    await until(() => expect(button.textContent).toBe("Reconnecting…"));
  });
});

describe("a server that is away", () => {
  test("is named also before it has said anything, and asked every 30 seconds while somebody looks", async () => {
    useClock();
    let answer: Answer = noAnswer;
    const { button, isSeen, send, again } = sign(() => answer);
    await pass();
    expect(button.textContent).toBe("Reconnecting…");
    await pass(10_000);
    expect(button.textContent).toBe("Offline");
    isSeen.mockReturnValue(false);
    await pass(60_000);
    expect(send).toHaveBeenCalledOnce();
    isSeen.mockReturnValue(true);
    await pass(30_000);
    expect(send).toHaveBeenCalledTimes(2);
    answer = good;
    expect(again).not.toHaveBeenCalled();
    await pass(30_000);
    expect(button.textContent).toBe("All good");
    // What the page shows was not read meanwhile.
    expect(again).toHaveBeenCalledOnce();
  });

  test("is asked at once by a press, and when somebody comes back to the window", async () => {
    useClock();
    let answer: Answer = noAnswer;
    const { button, panel, send } = sign(() => answer);
    await pass(10_000);
    retry(panel)?.click();
    await pass();
    expect(send).toHaveBeenCalledTimes(2);
    expect(button.textContent).toBe("Offline");
    await pass(16_000);
    answer = good;
    document.dispatchEvent(new Event("visibilitychange"));
    await pass();
    expect(button.textContent).toBe("All good");
  });

  test("is not one that only left one call without an answer", async () => {
    const { button, heard, send } = sign(() => good);
    await until(() => expect(button.textContent).toBe("All good"));
    heard(false);
    await until(() => expect(send).toHaveBeenCalledTimes(2));
    expect(button.textContent).toBe("All good");
    heard(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  test("is heard of from every other call, and that it is back", async () => {
    let answer: Answer = good;
    const { button, heard } = sign(() => answer);
    await until(() => expect(button.textContent).toBe("All good"));
    answer = noAnswer;
    heard(false);
    await until(() => expect(button.textContent).toContain("Reconnecting"));
    answer = done({ conditions: [down] });
    heard(true);
    await until(() => expect(button.textContent).toBe("1 problem"));
  });

  test("is asked for how it is every minute, where it does not say by itself that it has changed", async () => {
    useClock();
    const { send, isSeen } = sign(() => good);
    await pass(59_000);
    expect(send).toHaveBeenCalledOnce();
    await pass(1000);
    expect(send).toHaveBeenCalledTimes(2);
    isSeen.mockReturnValue(false);
    await pass(3_600_000);
    expect(send).toHaveBeenCalledTimes(2);
    isSeen.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await pass();
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe("live lists under the sign", () => {
  const calls = { "status.get": { run: "statusGet", reads: true, live: true } } as const;
  type Options = Parameters<Live["show"]>[0];
  /** Lists that the test tells what to do. */
  const lists = () => {
    let options: Options | undefined;
    const read = async (): Promise<{ ok: boolean }> => {
      const answer = await options!.read({ signal: life.signal });
      if (answer.ok) {
        options!.draw(answer.data);
      }
      return { ok: answer.ok };
    };
    const live: Live = {
      show: (own) => {
        options = own;
        read().catch(reportError);
        return { now: read, stop: () => undefined };
      },
    };
    return {
      live,
      state: (is: "current" | "behind") => options!.onState({ is, since: Date.now() }),
      clear: () => options!.clear(),
    };
  };

  test("are not asked by a timer, but for one that no news reach", async () => {
    useClock();
    const { live, state } = lists();
    const { button, send } = sign(() => good, { live, calls });
    await pass(300_000);
    expect(send).toHaveBeenCalledOnce();
    // A proxy lets no news through, and the server answers.
    state("behind");
    await pass();
    state("behind");
    await pass();
    expect(send).toHaveBeenCalledTimes(2);
    expect(button.textContent).toBe("All good");
    await pass(60_000);
    expect(send).toHaveBeenCalledTimes(3);
  });

  test("say that the server is away when it does not answer either", async () => {
    let answer: Answer = good;
    const { live, state } = lists();
    const { button } = sign(() => answer, { live, calls });
    await until(() => expect(button.textContent).toBe("All good"));
    answer = noAnswer;
    state("behind");
    await until(() => expect(button.textContent).toContain("Reconnecting"));
  });

  test("take back what was said for whoever was there", async () => {
    const { live, clear } = lists();
    const { button } = sign(() => done({ conditions: [down] }), { live, calls });
    await until(() => expect(button.textContent).toBe("1 problem"));
    clear();
    expect(button.textContent).toBe("Looking…");
  });
});

describe("an app that does not say how it is", () => {
  test("has no more in its sign than that it is there, once it is known", async () => {
    let answer: Answer = good;
    const { button, panel, heard, again, reach } = silent(() => answer);
    expect(button.textContent).toBe("Looking…");
    await until(() => expect(button.textContent).toBe("Connected"));
    expect(retry(panel)).toBeNull();
    answer = noAnswer;
    heard(false);
    await until(() => expect(button.textContent).toBe("Reconnecting…"));
    answer = good;
    retry(panel)?.click();
    await until(() => expect(button.textContent).toBe("Connected"));
    expect(again).toHaveBeenCalledOnce();
    expect(reach).toHaveBeenCalledTimes(3);
  });

  test("goes by every other call where it does not say its version either", () => {
    const { button, heard } = silent(() => good, false);
    expect(button.textContent).toBe("Looking…");
    heard(true);
    expect(button.textContent).toBe("Connected");
    heard(false);
    expect(button.textContent).toBe("Reconnecting…");
    heard(true);
    expect(button.textContent).toBe("Connected");
  });
});
