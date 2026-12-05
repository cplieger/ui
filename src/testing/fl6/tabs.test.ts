import { afterEach, beforeEach, describe, expect, test } from "vitest";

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

const PAGE = "/fl6/page.html";

let tabs: OpenTabs | null = null;

const control = async (path: string): Promise<void> => {
  await fetch(`/fl6/control/${path}`, { method: "POST" });
};

interface State {
  rev: number;
  lastEventIds: (string | null)[];
  itemsCacheControl: (string | null)[];
}

const state = async (): Promise<State> =>
  (await (await fetch("/fl6/control/state")).json()) as State;

const rows = (tab: Tab): string[] =>
  [...tab.document.querySelectorAll("[data-key]")].map(
    (row) => `${row.getAttribute("data-key") ?? ""}=${row.textContent}`,
  );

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
    expect(a?.window).not.toBe(b?.window);
    expect(a?.window).not.toBe(window);
    expect(a?.document.cookie).toContain("fl6=in");
    expect(b?.document.cookie).toContain("fl6=in");
    await settle(tabs);
    expect(a && rows(a)).toEqual(["a=Alpha", "b=Bravo"]);
    expect(b && rows(b)).toEqual(["a=Alpha", "b=Bravo"]);
  });

  test("records each tab's requests with what was sent and answered, in order", async () => {
    tabs = await openTabs(2, `${PAGE}?from=test`);
    await settle(tabs);
    for (const tab of tabs) {
      const [page, script] = tab.requests();
      expect(page).toMatchObject({ method: "GET", path: PAGE, query: "?from=test", status: 200 });
      expect(script).toMatchObject({ method: "GET", path: "/fl6/page.js", status: 200 });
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

  test("lists the one shared stream's open and the frames it delivered on every tab", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    expect(tabs.map((tab) => (tab.window as Window & { streamMode?: string }).streamMode)).toEqual([
      "shared",
      "shared",
    ]);
    const [a, b] = tabs;
    const opens = (tab: Tab | undefined) => tab?.frames().filter((each) => each.kind === "open");
    expect(opens(a)).toHaveLength(1);
    expect(opens(a)).toEqual(opens(b));
    await control("commit?key=c&value=Charlie");
    await settle(tabs);
    for (const tab of tabs) {
      const events = tab.frames().flatMap((each) => (each.kind === "frame" ? [each.event] : []));
      expect(events).toEqual(["listening", "changed"]);
      expect(rows(tab)).toEqual(["a=Alpha", "b=Bravo", "c=Charlie"]);
    }
    expect((await state()).lastEventIds).toEqual([null]);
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
    const conn = (tab: Tab | undefined) =>
      tab?.frames().flatMap((each) => (each.kind === "open" ? [each.conn] : []));
    expect(conn(a)).toHaveLength(1);
    expect(conn(b)).toHaveLength(1);
    expect(conn(a)).not.toEqual(conn(b));
    expect((await state()).lastEventIds).toEqual([null, null]);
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

  test("fails when a tab's page answers an error", async () => {
    await expect(openTabs(1, "/fl6/broken")).rejects.toThrow(
      "openTabs: tab 0 failed to load /fl6/broken: 500",
    );
    expect(document.querySelectorAll("iframe[src='/fl6/broken']")).toHaveLength(0);
  });

  test("fails, closing the tabs, when a tab's page does not arrive within 5 s", async () => {
    await expect(openTabs(1, "/fl6/late")).rejects.toThrow(
      "openTabs: tab 0 failed to load /fl6/late: no page arrived within 5 s",
    );
    expect(document.querySelectorAll("iframe[src='/fl6/late']")).toHaveLength(0);
  });

  test("closes its tabs, and a second openTabs closes the first one's", async () => {
    const first = await openTabs(2, PAGE);
    const frames = first.map((tab) => tab.frame);
    expect(frames.every((frame) => frame.isConnected)).toBe(true);
    tabs = await openTabs(1, PAGE);
    expect(frames.some((frame) => frame.isConnected)).toBe(false);
    const [only] = tabs;
    await tabs.close();
    expect(only?.frame.isConnected).toBe(false);
  });
});

describe("settle", () => {
  test("waits until no request is in flight and no frame came for quietMs", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs, { quietMs: 300 });
    const quietSince = performance.now();
    await settle(tabs, { quietMs: 300 });
    expect(performance.now() - quietSince).toBeGreaterThanOrEqual(290);
    for (const tab of tabs) {
      expect(tab.requests().some((each) => each.inFlight)).toBe(false);
    }
  });

  test("fails naming each tab's in-flight requests and its last three frames", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    for (let n = 0; n < 3; n++) {
      await control(`commit?key=k${String(n)}&value=v`);
    }
    await settle(tabs);
    void tabs[1]?.window.fetch("/fl6/api/hang?n=2").catch(() => undefined);
    const failure = settle(tabs, { timeoutMs: 600 });
    await expect(failure).rejects.toThrow(/tab 1: in flight GET \/fl6\/api\/hang\?n=2/);
    await expect(failure).rejects.toThrow(/tab 0: in flight none/);
    await expect(failure).rejects.toThrow(/changed #2.*changed #3.*changed #4/s);
    await expect(failure).rejects.not.toThrow(/listening #1/);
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
    expect(
      a
        .frames()
        .filter((each) => each.kind === "frame")
        .map((each) => each.kind === "frame" && each.event),
    ).toEqual(["listening", "changed"]);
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
    "drops the stream before the missed frames, and the page reconnects with its cursor (sharedWorker %s)",
    async (sharedWorker) => {
      tabs = await openTabs(2, PAGE, { sharedWorker });
      await settle(tabs);
      const before = (await state()).rev;
      await missFrame(tabs, async () => {
        await control("commit?key=c&value=Charlie");
        await control("delete?key=a");
      });
      for (const tab of tabs) {
        const frames = tab.frames();
        const events = frames.flatMap((each) =>
          each.kind === "frame" ? [`${each.event}#${each.id ?? ""}`] : [each.kind],
        );
        expect(events).toEqual([
          "open",
          `listening#${String(before)}`,
          "close",
          "open",
          `listening#${String(before + 2)}`,
        ]);
        expect(frames.at(-2)).toMatchObject({
          kind: "open",
          headers: { "last-event-id": String(before) },
        });
        expect(rows(tab)).toEqual(["b=Bravo", "c=Charlie"]);
      }
      const ids = (await state()).lastEventIds;
      expect(ids).toEqual(
        sharedWorker ? [null, String(before)] : [null, null, String(before), String(before)],
      );
    },
  );

  test("fails when no frame was missed", async () => {
    tabs = await openTabs(2, PAGE);
    await settle(tabs);
    await expect(missFrame(tabs, () => undefined)).rejects.toThrow(
      "missFrame: no frame was missed",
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
