import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  expectRowsEqualFreshRead,
  heldRead,
  missFrame,
  openTabs,
  settle,
  type FreshRead,
  type OpenTabs,
  type Tab,
} from "../testing.js";
import { PIXEL } from "../test-helpers/fl6-server.js";
import { RECORDS, type TabFrame } from "./record.js";

const PAGE = "/fl6/page.html";
const PAGE_SCRIPT = "/src/testing/test-helpers/fl6-page.ts";
const CONTROL = "/fl6/control/";
const ITEMS = { method: "GET", path: "/fl6/api/items" };

/** The fl6 page's fault switches. */
type Fl6Window = Window & { deaf?: string; behind?: boolean };

let tabs: OpenTabs | null = null;

const control = async (path: string): Promise<void> => {
  await fetch(`/fl6/control/${path}`, { method: "POST" });
};

interface State {
  rev: number;
  aborted: number;
  itemsCacheControl: (string | null)[];
}

const state = async (): Promise<State> =>
  (await (await fetch("/fl6/control/state")).json()) as State;

interface Connection {
  id: string;
  closed: number | null;
  lastEventId: string | null;
}

const connections = async (): Promise<Connection[]> =>
  ((await (await fetch("/fl6/control/connections")).json()) as { connections: Connection[] })
    .connections;

const streams = (tab: Tab | undefined) => tab?.requests().filter((each) => each.stream) ?? [];

const rows = (tab: Tab): string[] =>
  [...tab.document.querySelectorAll("[data-key]")].map(
    (row) => `${row.getAttribute("data-key") ?? ""}=${row.textContent}`,
  );

/** Each frame the tab's feed delivered: its type, and a change's cursor offset and revision. */
const delivered = (tab: Tab): string[] =>
  tab
    .frames()
    .map((each) =>
      each.type === "changed"
        ? `changed ${each.id?.split(":")[1] ?? "none"} rev ${String((JSON.parse(each.data) as { rev: number }).rev)}`
        : each.type,
    );

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const readItems: FreshRead = async (fetch) => {
  const answer = await fetch("/fl6/api/items");
  if (!answer.ok) {
    return { refused: answer.status };
  }
  return (await answer.json()) as { rows: { key: string; value: string }[] };
};

beforeEach(async () => {
  document.cookie = `fl6store=${crypto.randomUUID()}; path=/`;
  document.cookie = "fl6=in; path=/";
  await control("reset");
});

afterEach(async () => {
  await tabs?.close();
  tabs = null;
  document.cookie = "fl6=; path=/; max-age=0";
  document.cookie = "fl6store=; path=/; max-age=0";
});

describe("openTabs", () => {
  test("opens each tab as its own realm on one origin and one cookie jar", async () => {
    tabs = await openTabs(2, PAGE);
    const [a, b] = tabs;
    expect(tabs).toHaveLength(2);
    expect(a?.window === b?.window).toBe(false);
    expect(a?.window === window).toBe(false);
    expect(a?.document.cookie).toContain("fl6=in");
    expect(b?.document.cookie).toContain("fl6=in");
    await settle(tabs);
    expect(a && rows(a)).toEqual(["a=Alpha", "b=Bravo"]);
    expect(b && rows(b)).toEqual(["a=Alpha", "b=Bravo"]);
  });

  test("opens each tab as a top-level page with its own session storage", async () => {
    tabs = await openTabs(2, PAGE);
    const [a, b] = tabs;
    expect(a?.window.top).toBe(a?.window);
    expect(b?.window.top).toBe(b?.window);
    a?.window.sessionStorage.setItem("tab", "a");
    expect(b?.window.sessionStorage.getItem("tab")).toBeNull();
  });

  test("removes its service worker on close, so a later page of the origin runs without it", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const worker = (each: ServiceWorkerRegistration) =>
      each.active?.scriptURL.endsWith("/network-worker.js") === true;
    expect((await navigator.serviceWorker.getRegistrations()).some(worker)).toBe(true);
    await tabs.close();
    tabs = null;
    expect((await navigator.serviceWorker.getRegistrations()).some(worker)).toBe(false);
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    expect(tabs[0] && rows(tabs[0])).toEqual(["a=Alpha", "b=Bravo"]);
  });

  test("closes one tab while the other stays on the stream, then opens a fresh one", async () => {
    tabs = await openTabs(2, PAGE, { control: CONTROL });
    await settle(tabs);
    const [a, b] = tabs;
    if (a === undefined || b === undefined) {
      throw new Error("no tab");
    }
    await control("commit?key=c&value=Charlie");
    await b.close();
    expect(b.window.closed).toBe(true);
    expect(a.window.closed).toBe(false);
    await settle([a]);
    expect(rows(a)).toEqual(["a=Alpha", "b=Bravo", "c=Charlie"]);
    expect(await connections()).toMatchObject([{ id: "c1", closed: null }]);
    const fresh = await tabs.open();
    expect(fresh.index).toBe(2);
    await settle([a, fresh]);
    expect(rows(fresh)).toEqual(["a=Alpha", "b=Bravo", "c=Charlie"]);
    expect(streams(b)).toHaveLength(1);
  });

  test("misses frames on a tab and on a fresh one opened after a close", async () => {
    tabs = await openTabs(2, PAGE, { control: CONTROL });
    await settle(tabs);
    const [a, b] = tabs;
    if (a === undefined || b === undefined) {
      throw new Error("no tab");
    }
    await control("commit?key=c&value=Charlie");
    await b.close();
    const fresh = await tabs.open();
    await settle([a, fresh]);
    await missFrame([a, fresh], async () => {
      await control("commit?key=d&value=Delta");
    });
    for (const tab of [a, fresh]) {
      expect(rows(tab)).toEqual(["a=Alpha", "b=Bravo", "c=Charlie", "d=Delta"]);
    }
    expect(streams(a)).toHaveLength(2);
    expect(streams(fresh)).toHaveLength(1);
  });

  test("clears the rows when the source leaves the view, aborting the pending read, then reads again", async () => {
    tabs = await openTabs(1, PAGE, { control: CONTROL });
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    let cleared: string[] | undefined;
    let replaced: string[] | undefined;
    const pending = heldRead(a, ITEMS, async () => {
      // A reset store has a new epoch, which the replacement stream's listening frame names.
      const replacement = heldRead(a, ITEMS, () => {
        cleared = rows(a);
      });
      await control("reset");
      await replacement;
      await expect.poll(() => rows(a)).toEqual(["a=Alpha", "b=Bravo"]);
      replaced = rows(a);
    });
    await control("commit?key=c&value=Charlie");
    // The aborted read's held answer reaches no page, which each engine reports its own way.
    await pending.catch(() => undefined);
    await settle(tabs);
    expect(cleared).toEqual([]);
    expect(replaced).toEqual(["a=Alpha", "b=Bravo"]);
    expect(rows(a)).toEqual(["a=Alpha", "b=Bravo"]);
  });

  test("records each tab's requests with what was sent and answered, in order", async () => {
    tabs = await openTabs(2, `${PAGE}?from=test`);
    await settle(tabs);
    for (const tab of tabs) {
      // The shared stream may open between a later tab's page and its script.
      const [page] = tab.requests();
      const script = tab.requests().find((each) => each.path === PAGE_SCRIPT);
      expect(page).toMatchObject({ method: "GET", path: PAGE, query: "?from=test", status: 200 });
      expect(script).toMatchObject({ method: "GET", path: PAGE_SCRIPT, status: 200 });
      const read = tab.requests().find((each) => each.path === "/fl6/api/items");
      expect(read).toMatchObject({ method: "GET", query: "", status: 200, inFlight: false });
      expect(read?.responseHeaders["content-type"]).toBe("application/json");
      expect(JSON.parse(read?.body ?? "null")).toEqual({
        rows: [
          { key: "a", value: "Alpha" },
          { key: "b", value: "Bravo" },
        ],
      });
    }
  });

  test("marks a request in flight until its answer is read", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [tab] = tabs;
    void tab?.window.fetch("/fl6/api/hang?n=1").catch(() => undefined);
    await expect
      .poll(() => tab?.requests().find((each) => each.path === "/fl6/api/hang"))
      .toMatchObject({ query: "?n=1", status: 200, inFlight: true, body: null });
  });

  test("keeps the one shared stream in each tab's requests, open, with its answer", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    expect(tabs.map((tab) => (tab.window as Window & { streamMode?: string }).streamMode)).toEqual([
      "shared",
      "shared",
    ]);
    const [a, b] = tabs;
    expect(streams(a)).toHaveLength(1);
    expect(streams(a)[0]).toBe(streams(b)[0]);
    expect(streams(a)[0]).toMatchObject({ method: "GET", path: "/fl6/events", status: 200 });
    expect(streams(a)[0]?.inFlight).toBe(true);
    expect(streams(a)[0]?.responseHeaders["content-type"]).toBe("text/event-stream");
    await control("commit?key=c&value=Charlie");
    await settle(tabs);
    for (const tab of tabs) {
      expect(rows(tab)).toEqual(["a=Alpha", "b=Bravo", "c=Charlie"]);
    }
    expect(await connections()).toMatchObject([{ id: "c1", closed: null, lastEventId: null }]);
  });

  test("opens the tabs with SharedWorker absent, each on its own stream", async () => {
    tabs = await openTabs(2, PAGE, { sharedWorker: false });
    await settle(tabs);
    const [a, b] = tabs;
    for (const tab of tabs) {
      expect(typeof (tab.window as Window & { SharedWorker?: unknown }).SharedWorker).toBe(
        "undefined",
      );
      expect((tab.window as Window & { streamMode?: string }).streamMode).toBe("tab");
      expect(rows(tab)).toEqual(["a=Alpha", "b=Bravo"]);
    }
    expect(streams(a)).toHaveLength(1);
    expect(streams(b)).toHaveLength(1);
    expect(streams(a)[0]).not.toBe(streams(b)[0]);
    expect(await connections()).toHaveLength(2);
  });

  test("cancels the server's work when the tab aborts a request", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    const abort = new AbortController();
    void a?.window.fetch("/fl6/api/hang?n=3", { signal: abort.signal }).catch(() => undefined);
    await expect.poll(() => a?.requests().find((each) => each.query === "?n=3")?.status).toBe(200);
    abort.abort();
    await expect.poll(async () => (await state()).aborted, { timeout: 1500 }).toBe(1);
  });

  test("cancels the server's work for a tab's open request when the tabs close", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    void a?.window.fetch("/fl6/api/hang?n=4").catch(() => undefined);
    await expect.poll(() => a?.requests().find((each) => each.query === "?n=4")?.status).toBe(200);
    await tabs.close();
    tabs = null;
    await expect.poll(async () => (await state()).aborted, { timeout: 1500 }).toBe(1);
  });

  test("resolves its close once every stream has ended, upstream and in its record", async () => {
    // Rounds, since an engine that drops the upstream abort does so only now and then.
    for (let round = 0; round < 4; round++) {
      const sharedWorker = round % 2 === 0;
      document.cookie = `fl6store=${crypto.randomUUID()}; path=/`;
      await control("reset");
      tabs = await openTabs(2, PAGE, { sharedWorker });
      await expect.poll(async () => (await connections()).length).toBe(sharedWorker ? 1 : 2);
      const all = [...tabs];
      await tabs.close();
      tabs = null;
      expect(all.flatMap(streams).filter((each) => each.inFlight)).toEqual([]);
      // The server hears an aborted stream a few milliseconds after the
      // browser ends it; a leaked one stays open.
      await expect
        .poll(async () => (await connections()).filter((each) => each.closed === null), {
          timeout: 1000,
        })
        .toEqual([]);
    }
  }, 30_000);

  test("refuses a tab of tabs that were closed", async () => {
    const first = await openTabs(1, PAGE);
    tabs = await openTabs(1, PAGE);
    const [stale] = first;
    if (stale === undefined) {
      throw new Error("no tab");
    }
    await expect(
      heldRead(stale, { method: "GET", path: "/fl6/api/items" }, () => undefined),
    ).rejects.toThrow("tab 0 belongs to tabs that were closed");
  });

  test("fails a waiting observation when the service worker restarts", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const held = heldRead(a, { method: "GET", path: "/fl6/api/items" }, () => undefined);
    const starts = new BroadcastChannel("cp-tabs");
    starts.postMessage({ t: "started", boot: "another" });
    starts.close();
    await expect(held).rejects.toThrow("the service worker restarted");
  });

  test("hands a tab a binary body and a 204 answer as the server sent them", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const bytes = await (await a.window.fetch("/fl6/pixel.bin")).arrayBuffer();
    expect([...new Uint8Array(bytes)]).toEqual(PIXEL);
    const ping = await a.window.fetch("/fl6/api/ping", { method: "POST" });
    expect(ping.status).toBe(204);
    await settle(tabs);
    expect(a.requests().find((each) => each.path === "/fl6/api/ping")).toMatchObject({
      method: "POST",
      status: 204,
      inFlight: false,
    });
  });

  test.each([true, false])(
    "follows a redirected navigation to its page (sharedWorker %s)",
    async (sharedWorker) => {
      tabs = await openTabs(2, "/fl6/go", { sharedWorker });
      await settle(tabs);
      for (const tab of tabs) {
        expect(tab.window.location.pathname).toBe(PAGE);
        expect((tab.window as Window & { streamMode?: string }).streamMode).toBe(
          sharedWorker ? "shared" : "tab",
        );
        expect(rows(tab)).toEqual(["a=Alpha", "b=Bravo"]);
        expect(tab.requests().map((each) => each.path)).toEqual(
          expect.arrayContaining(["/fl6/go", PAGE]),
        );
      }
    },
  );

  test("fails, closing the tab, when its page answers an error", async () => {
    const open = vi.spyOn(window, "open");
    await expect(openTabs(1, "/fl6/broken")).rejects.toThrow(
      "openTabs: tab 0 failed to load /fl6/broken: 500",
    );
    expect(open).toHaveBeenCalledTimes(1);
    expect((open.mock.results[0]?.value as Window | null)?.closed).toBe(true);
  });

  test("fails, closing the tabs, when a tab's page does not arrive within 5 s", async () => {
    const open = vi.spyOn(window, "open");
    await expect(openTabs(1, "/fl6/late")).rejects.toThrow(
      "openTabs: tab 0 failed to load /fl6/late: no page arrived within 5 s",
    );
    expect(open).toHaveBeenCalledTimes(1);
    expect((open.mock.results[0]?.value as Window | null)?.closed).toBe(true);
  });

  test("closes its tabs, and a second openTabs closes the first one's", async () => {
    const first = await openTabs(2, PAGE);
    const windows = first.map((tab) => tab.window);
    expect(windows.some((each) => each.closed)).toBe(false);
    tabs = await openTabs(1, PAGE);
    expect(windows.every((each) => each.closed)).toBe(true);
    const [only] = tabs;
    await tabs.close();
    expect(only?.window.closed).toBe(true);
  });
});

describe("frames", () => {
  test.each([true, false])(
    "records the frames each tab's feed delivered, in order (sharedWorker %s)",
    async (sharedWorker) => {
      const from = Date.now();
      tabs = await openTabs(2, PAGE, { sharedWorker });
      await settle(tabs);
      await control("commit?key=c&value=Charlie");
      await settle(tabs);
      for (const tab of tabs) {
        const frames = tab.frames();
        expect(frames.map((each) => each.type)).toEqual(["listening", "changed"]);
        expect(frames[0]?.id).toBeNull();
        expect(frames[1]?.id).toMatch(/^[0-9a-f]{16}:1$/);
        expect(JSON.parse(frames[1]?.data ?? "null")).toMatchObject({ source: "items", rev: 2 });
        for (const each of frames) {
          expect(each.at).toBeGreaterThanOrEqual(from);
          expect(each.at).toBeLessThanOrEqual(Date.now());
        }
      }
    },
  );

  test("keeps a closed tab's frames and records none for it after", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    const [a, b] = tabs;
    if (a === undefined || b === undefined) {
      throw new Error("no tab");
    }
    await control("commit?key=c&value=Charlie");
    await settle(tabs);
    await b.close();
    await control("commit?key=d&value=Delta");
    await settle([a]);
    expect(delivered(a)).toEqual(["listening", "changed 1 rev 2", "changed 2 rev 3"]);
    expect(delivered(b)).toEqual(["listening", "changed 1 rev 2"]);
  });
});

describe("settle", () => {
  test("waits for quietMs after the last frame a tab's feed delivered", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    // A frame recorded as delivered 3 s from now, so no delivery timing decides
    // the wait; Firefox runs the opener's timers about once a second.
    const at = performance.timeOrigin + performance.now() + 3000;
    const frame: TabFrame = { type: "changed", data: "{}", id: null, at };
    (a.window as unknown as Record<string, TabFrame[]>)[RECORDS]?.push(frame);
    await settle(tabs, { quietMs: 300 });
    expect(performance.timeOrigin + performance.now()).toBeGreaterThanOrEqual(at + 299);
  });

  test("waits until no request is in flight and no frame came for quietMs", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs, { quietMs: 300 });
    const quietSince = performance.now();
    await settle(tabs, { quietMs: 300 });
    expect(performance.now() - quietSince).toBeGreaterThanOrEqual(290);
    for (const tab of tabs) {
      expect(tab.requests().some((each) => each.inFlight && !each.stream)).toBe(false);
    }
  });

  test("waits only on the tabs it is given", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    const [a, b] = tabs;
    if (a === undefined || b === undefined) {
      throw new Error("no tab");
    }
    const busy = b.window.setInterval(() => {
      void b.window.fetch("/fl6/api/ping", { method: "POST" });
    }, 50);
    try {
      await settle([a], { timeoutMs: 2000 });
    } finally {
      b.window.clearInterval(busy);
    }
    expect(b.requests().filter((each) => each.path === "/fl6/api/ping").length).toBeGreaterThan(1);
  });

  test("fails naming each tab's in-flight requests and its last frames", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    await control("commit?key=c&value=Charlie");
    await settle(tabs);
    const b = tabs[1];
    if (b === undefined) {
      throw new Error("no tab");
    }
    const all = tabs;
    const held = heldRead(b, { method: "GET", path: "/fl6/api/hang" }, async () => {
      const failure = settle(all, { timeoutMs: 600 });
      await expect(failure).rejects.toThrow(/tab 1: in flight GET \/fl6\/api\/hang\?n=2;/);
      await expect(failure).rejects.toThrow(
        /tab 0: in flight none; last frames listening #, changed #[0-9a-f]{16}:1$/m,
      );
    });
    void b.window.fetch("/fl6/api/hang?n=2").catch(() => undefined);
    await held;
  });
});

describe("heldRead", () => {
  test("holds the tab's next matching answer while the stream keeps delivering", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    let heldDuring = 0;
    const held = heldRead(a, { method: "GET", path: "/fl6/api/items" }, async () => {
      await control("commit?key=c&value=Charlie");
      await expect.poll(() => rows(a), { timeout: 5000 }).toContain("c=Charlie");
      heldDuring = a
        .requests()
        .filter((each) => each.path === "/fl6/api/items" && each.inFlight).length;
    });
    void a.window.fetch("/fl6/api/items?held=1");
    await held;
    expect(heldDuring).toBe(1);
    const read = a.requests().find((each) => each.query === "?held=1");
    expect(read).toMatchObject({ status: 200, inFlight: false });
  });

  test("holds the matching request sent after the call, not one sent before", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const query = (q: string) => a.requests().find((each) => each.query === q);
    void a.window.fetch("/fl6/api/slow?n=early");
    await expect.poll(() => query("?n=early")).toBeDefined();
    let late: boolean | undefined;
    const held = heldRead(a, { method: "GET", path: "/fl6/api/slow" }, async () => {
      await expect.poll(() => query("?n=early")?.inFlight, { timeout: 3000 }).toBe(false);
      late = query("?n=late")?.inFlight;
    });
    await sleep(50);
    void a.window.fetch("/fl6/api/slow?n=late");
    await held;
    expect(late).toBe(true);
    expect(query("?n=late")).toMatchObject({ status: 200, inFlight: false });
  });

  test("fails when the held request fails", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    let ran = false;
    const held = heldRead(a, { method: "GET", path: "/fl6/api/reset" }, () => {
      ran = true;
    });
    void a.window.fetch("/fl6/api/reset").catch(() => undefined);
    await expect(held).rejects.toThrow("heldRead: tab 0's GET /fl6/api/reset failed");
    expect(ran).toBe(false);
  });

  test("delivers the held answer when during throws", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const held = heldRead(a, { method: "GET", path: "/fl6/api/items" }, () => {
      throw new Error("during failed");
    });
    void a.window.fetch("/fl6/api/items?held=2");
    await expect(held).rejects.toThrow("during failed");
    await settle(tabs, { timeoutMs: 3000 });
    expect(a.requests().find((each) => each.query === "?held=2")).toMatchObject({
      status: 200,
      inFlight: false,
    });
  });

  test("fails when no request matches within 5 s", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    let ran = false;
    await expect(
      heldRead(a, { method: "POST", path: "/fl6/api/items" }, () => {
        ran = true;
      }),
    ).rejects.toThrow("heldRead: tab 0 sent no POST /fl6/api/items within 5 s");
    expect(ran).toBe(false);
  });
});

describe("missFrame", () => {
  test.each([true, false])(
    "has the server end the streams before the missed frames, and each reconnects with its cursor (sharedWorker %s)",
    async (sharedWorker) => {
      tabs = await openTabs(2, PAGE, { sharedWorker, control: CONTROL });
      await expect.poll(async () => (await connections()).length).toBe(sharedWorker ? 1 : 2);
      await control("commit?key=c&value=Charlie");
      await settle(tabs);
      for (const tab of tabs) {
        expect(rows(tab)).toEqual(["a=Alpha", "b=Bravo", "c=Charlie"]);
      }
      const before = await connections();
      await missFrame(tabs, async () => {
        await control("commit?key=d&value=Delta");
        await control("delete?key=a");
      });
      const after = await connections();
      expect(after.slice(0, before.length).every((each) => each.closed !== null)).toBe(true);
      const replacements = after.slice(before.length);
      expect(replacements).toHaveLength(sharedWorker ? 1 : 2);
      for (const each of replacements) {
        expect(each.lastEventId).toMatch(/^[0-9a-f]{16}:1$/);
      }
      for (const tab of tabs) {
        expect(rows(tab)).toEqual(["b=Bravo", "c=Charlie", "d=Delta"]);
        expect(delivered(tab)).toEqual([
          "listening",
          "changed 1 rev 2",
          "listening",
          "changed 2 rev 3",
          "changed 3 rev 4",
        ]);
      }
    },
  );

  test.each([true, false])(
    "fails when a feed resumes from another cursor than the last it delivered (sharedWorker %s)",
    async (sharedWorker) => {
      tabs = await openTabs(2, `${PAGE}?stale`, { sharedWorker, control: CONTROL });
      await expect.poll(async () => (await connections()).length).toBe(sharedWorker ? 1 : 2);
      await control("commit?key=c&value=Charlie");
      await control("commit?key=d&value=Delta");
      await settle(tabs);
      await expect(
        missFrame(tabs, async () => {
          await control("commit?key=e&value=Echo");
        }),
      ).rejects.toThrow(
        /missFrame: within 10 s the replacements carried Last-Event-ID .*:1".*, the tabs' feeds last delivered .*:2"/,
      );
    },
    20000,
  );

  test("fails when two tabs' streams resume from each other's cursors", async () => {
    tabs = await openTabs(2, PAGE, { sharedWorker: false, control: CONTROL });
    await expect.poll(async () => (await connections()).length).toBe(2);
    const [a, b] = tabs;
    if (a === undefined || b === undefined) {
      throw new Error("no tab");
    }
    await control("commit?key=c&value=Charlie");
    await settle(tabs);
    (b.window as Fl6Window).deaf = "changed";
    await control("commit?key=d&value=Delta");
    await settle(tabs);
    (a.window as Fl6Window).behind = true;
    await expect(
      missFrame(tabs, async () => {
        await control("commit?key=e&value=Echo");
      }),
    ).rejects.toThrow(
      /missFrame: within 10 s the replacements carried Last-Event-ID \["[0-9a-f]{16}:1","[0-9a-f]{16}:2"\], the tabs' feeds last delivered \["[0-9a-f]{16}:2","[0-9a-f]{16}:1"\]/,
    );
  }, 20000);

  test.each([true, false])(
    "fails when the listening frame on the replacement reaches only some tabs (sharedWorker %s)",
    async (sharedWorker) => {
      tabs = await openTabs(2, PAGE, { sharedWorker, control: CONTROL });
      await expect.poll(async () => (await connections()).length).toBe(sharedWorker ? 1 : 2);
      await control("commit?key=c&value=Charlie");
      await settle(tabs);
      const b = tabs[1];
      if (b === undefined) {
        throw new Error("no tab");
      }
      (b.window as Fl6Window).deaf = "listening";
      await expect(
        missFrame(tabs, async () => {
          await control("commit?key=d&value=Delta");
        }),
      ).rejects.toThrow("missFrame: no listening frame reached tab 1 within 10 s");
    },
    20000,
  );

  test("fails before holding when a feed's worker ended with a tab still open", async () => {
    tabs = await openTabs(1, `${PAGE}?restart`, { control: CONTROL });
    await expect.poll(async () => (await connections()).length).toBe(1);
    await control("commit?key=c&value=Charlie");
    await settle(tabs);
    new BroadcastChannel("fl6-restart").postMessage("end");
    await expect
      .poll(async () => (await connections())[0]?.closed ?? null, { timeout: 5000 })
      .not.toBeNull();
    let ran = false;
    await expect(
      missFrame(tabs, () => {
        ran = true;
      }),
    ).rejects.toThrow("missFrame: the server has no open stream to hold");
    expect(ran).toBe(false);
  });

  test("fails when every stream ended during the hold, naming none dropped", async () => {
    tabs = await openTabs(1, `${PAGE}?restart`, { control: CONTROL });
    await expect.poll(async () => (await connections()).length).toBe(1);
    await settle(tabs);
    await expect(
      missFrame(tabs, async () => {
        await control("commit?key=c&value=Charlie");
        new BroadcastChannel("fl6-restart").postMessage("end");
        await expect
          .poll(async () => (await connections())[0]?.closed ?? null, { timeout: 5000 })
          .not.toBeNull();
      }),
    ).rejects.toThrow("missFrame: every stream ended during the hold; the server dropped none");
  });

  test("fails before holding when a tab's page records no feed", async () => {
    tabs = await openTabs(1, `${PAGE}?norecord`, { control: CONTROL });
    await settle(tabs);
    const before = await connections();
    let ran = false;
    await expect(
      missFrame(tabs, () => {
        ran = true;
      }),
    ).rejects.toThrow("missFrame: tab 0 recorded no frame; its page must call recordFeed");
    expect(ran).toBe(false);
    expect(await connections()).toEqual(before);
  });

  test("ends the streams when during throws", async () => {
    tabs = await openTabs(1, PAGE, { control: CONTROL });
    await settle(tabs);
    await expect(
      missFrame(tabs, () => {
        throw new Error("during failed");
      }),
    ).rejects.toThrow("during failed");
    expect((await connections())[0]?.closed).not.toBeNull();
  });

  test("fails when no frame was missed", async () => {
    tabs = await openTabs(2, PAGE, { control: CONTROL });
    await settle(tabs);
    await expect(missFrame(tabs, () => undefined)).rejects.toThrow(
      "missFrame: no frame was missed",
    );
  });

  test("fails when openTabs was given no control URL", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    await expect(missFrame(tabs, () => undefined)).rejects.toThrow(
      "missFrame: openTabs was given no control URL",
    );
  });
});

describe("expectRowsEqualFreshRead", () => {
  test("passes when the rows shown equal a fresh read", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const before = a.requests().length;
    await expectRowsEqualFreshRead(a, "items", readItems);
    expect(a.requests()).toHaveLength(before);
  });

  test("fails listing the missing keys, the extra keys and each differing value", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const list = a.document.querySelector("[data-collection=items]");
    list?.querySelector('[data-key="a"]')?.remove();
    const extra = a.document.createElement("li");
    extra.dataset["key"] = "z";
    extra.textContent = "Zulu";
    list?.append(extra);
    const b = list?.querySelector('[data-key="b"]');
    if (b) {
      b.textContent = "Beta";
    }
    const failure = expectRowsEqualFreshRead(a, "items", readItems);
    await expect(failure).rejects.toThrow(/missing keys: a/);
    await expect(failure).rejects.toThrow(/extra keys: z/);
    await expect(failure).rejects.toThrow(/b: shown "Beta", read "Bravo"/);
  });

  test("fails on a row the tab shows twice", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const twice = a.document.createElement("li");
    twice.dataset["key"] = "a";
    twice.textContent = "Alpha";
    a.document.querySelector("[data-collection=items]")?.append(twice);
    await expect(expectRowsEqualFreshRead(a, "items", readItems)).rejects.toThrow(
      /duplicate keys: a/,
    );
  });

  test("reads with the tab's cookies, uncached, and expects no rows when refused", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const reads = (await state()).itemsCacheControl.length;
    await expectRowsEqualFreshRead(a, "items", readItems);
    expect((await state()).itemsCacheControl.slice(reads)).toEqual(["no-cache"]);
    document.cookie = "fl6=; path=/; max-age=0";
    await expect(expectRowsEqualFreshRead(a, "items", readItems)).rejects.toThrow(
      /refused 401, but the tab shows 2 rows/,
    );
    a.document.querySelector("[data-collection=items]")?.replaceChildren();
    await expectRowsEqualFreshRead(a, "items", readItems);
  });

  test("compares the list the tab shows once the read is done", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const replacing: FreshRead = async (fetch) => {
      const list = a.document.querySelector("[data-collection=items]");
      const stale = list?.cloneNode(true) as Element;
      const b = stale.querySelector('[data-key="b"]');
      if (b) {
        b.textContent = "Beta";
      }
      list?.replaceWith(stale);
      return readItems(fetch);
    };
    await expect(expectRowsEqualFreshRead(a, "items", replacing)).rejects.toThrow(
      /b: shown "Beta", read "Bravo"/,
    );
  });

  test("reads each row's rendered text and skips a row that is not rendered", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const label = a.document.createElement("span");
    label.hidden = true;
    label.textContent = "hidden";
    a.document.querySelector('[data-key="b"]')?.append(label);
    const gone = a.document.createElement("li");
    gone.dataset["key"] = "z";
    gone.hidden = true;
    gone.textContent = "Zulu";
    a.document.querySelector("[data-collection=items]")?.append(gone);
    await expect(expectRowsEqualFreshRead(a, "items", readItems)).resolves.toBeUndefined();
  });

  test("reads a relative URL from the tab's page, with its cookies and uncached whatever the init", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    const reads = (await state()).itemsCacheControl.length;
    await expectRowsEqualFreshRead(a, "items", async (fetch) => {
      const answer = await fetch("api/items", { credentials: "omit", cache: "default" });
      return answer.ok
        ? ((await answer.json()) as { rows: { key: string; value: string }[] })
        : { refused: answer.status };
    });
    expect((await state()).itemsCacheControl.slice(reads)).toEqual(["no-cache"]);
  });

  test("fails when the tab shows no such collection", async () => {
    tabs = await openTabs(1, PAGE);
    await settle(tabs);
    const [a] = tabs;
    if (a === undefined) {
      throw new Error("no tab");
    }
    await expect(expectRowsEqualFreshRead(a, "notes", readItems)).rejects.toThrow(
      'expectRowsEqualFreshRead: tab 0 shows no [data-collection="notes"]',
    );
  });
});
