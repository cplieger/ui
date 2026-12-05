// The multi-tab browser harness for a live-feed screen. Each tab is
// a same-origin iframe, its own realm on one cookie jar, as two browser tabs
// are. A service worker registered on the whole origin records and controls
// every tab's network, the feed's shared-worker stream included, which no
// in-page patch of fetch can reach.

/** One HTTP request a tab sent, with what the server answered. */
export interface TabRequest {
  readonly method: string;
  readonly path: string;
  readonly query: string;
  /** The response status, or undefined while the head has not arrived. */
  readonly status: number | undefined;
  readonly requestHeaders: Readonly<Record<string, string>>;
  readonly responseHeaders: Readonly<Record<string, string>>;
  /** The response body, or null while it has not fully arrived. */
  readonly body: string | null;
  /** True until the whole response has arrived; a held or slow answer stays true. */
  readonly inFlight: boolean;
  readonly error?: string;
}

/** A stream connection's open, a frame it delivered, or its close. */
export type TabFrame =
  | {
      readonly kind: "open";
      readonly conn: number;
      readonly headers: Readonly<Record<string, string>>;
    }
  | { readonly kind: "close"; readonly conn: number }
  | {
      readonly kind: "frame";
      readonly conn: number;
      readonly event: string;
      readonly id: string | null;
      readonly data: string;
    };

export interface Tab {
  /** The tab's index in the handle, from 0. */
  readonly index: number;
  readonly window: Window;
  readonly document: Document;
  /** The iframe hosting the tab. */
  readonly frame: HTMLIFrameElement;
  /** Every request the tab sent, in order, in-flight ones with inFlight true. */
  requests(): readonly TabRequest[];
  /** Every frame the tab's stream delivered, with its open and close, in order. */
  frames(): readonly TabFrame[];
}

/** The handle openTabs answers: its tabs, and a close that ends them all. */
export type OpenTabs = readonly Tab[] & { close(): Promise<void> };

export interface OpenTabsOptions {
  /** `false` opens the tabs with SharedWorker absent, the feed's per-tab fallback. */
  readonly sharedWorker?: boolean;
}

export interface SettleOptions {
  readonly quietMs?: number;
  readonly timeoutMs?: number;
}

/** A request path and method a held read waits for. */
export interface RequestMatch {
  readonly method: string;
  readonly path: string;
}

/** A fresh read of a collection: its rows, or the status that refused it. */
export type FreshRead = (
  fetch: typeof globalThis.fetch,
) => Promise<{ rows: readonly { key: string; value: string }[] } | { refused: number }>;

interface Entry {
  method: string;
  path: string;
  query: string;
  status: number | undefined;
  requestHeaders: Readonly<Record<string, string>>;
  responseHeaders: Readonly<Record<string, string>>;
  body: string | null;
  inFlight: boolean;
  error?: string;
}

type Down =
  | { readonly t: "ready" }
  | {
      readonly t: "req";
      readonly id: number;
      readonly tabs: readonly number[];
      readonly method: string;
      readonly url: string;
      readonly headers: Entry["requestHeaders"];
      readonly navigate: boolean;
    }
  | {
      readonly t: "res";
      readonly id: number;
      readonly status: number;
      readonly headers: Entry["responseHeaders"];
    }
  | { readonly t: "body"; readonly id: number; readonly body: string }
  | { readonly t: "stream"; readonly id: number }
  | { readonly t: "ended"; readonly gone: boolean }
  | { readonly t: "held"; readonly hold: number; readonly id: number }
  | { readonly t: "fail"; readonly id: number; readonly error: string }
  | {
      readonly t: "open";
      readonly conn: number;
      readonly tabs: readonly number[];
      readonly headers: Entry["requestHeaders"];
    }
  | { readonly t: "close"; readonly conn: number; readonly tabs: readonly number[] }
  | {
      readonly t: "frame";
      readonly conn: number;
      readonly tabs: readonly number[];
      readonly event: string;
      readonly id: string | null;
      readonly data: string;
    }
  | { readonly t: "dropped"; readonly missed: number };

interface Session {
  readonly port: MessagePort;
  readonly iframes: HTMLIFrameElement[];
  readonly records: Map<number, Entry>;
  readonly tabRecords: TabRequest[][];
  readonly tabFrames: TabFrame[][];
  /** Each tab's latest navigation, the page it shows once loaded. */
  readonly navigations: (Entry | undefined)[];
  lastActivity: number;
  readonly waiters: Set<(message: Down) => void>;
  /** Removes the tabs, then resolves once the tabs' workers are gone. */
  readonly end: () => Promise<void>;
}

const SW_URL = new URL("./network-worker.ts", import.meta.url);

let registration: ServiceWorkerRegistration | null = null;
let session: Session | null = null;
let holdCounter = 0;

async function ready(): Promise<ServiceWorkerRegistration> {
  if (registration !== null) {
    return registration;
  }
  const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  const worker = reg.installing ?? reg.waiting ?? reg.active;
  if (worker !== null && worker.state !== "activated") {
    await new Promise<void>((resolve) => {
      worker.addEventListener("statechange", () => {
        if (worker.state === "activated") {
          resolve();
        }
      });
    });
  }
  await navigator.serviceWorker.ready;
  registration = reg;
  return reg;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function record(s: Session, message: Down): void {
  s.lastActivity = performance.now();
  for (const waiter of s.waiters) {
    waiter(message);
  }
  switch (message.t) {
    case "req": {
      const url = new URL(message.url);
      const rec: Entry = {
        method: message.method,
        path: url.pathname,
        query: url.search,
        status: undefined,
        requestHeaders: message.headers,
        responseHeaders: {},
        body: null,
        inFlight: true,
      };
      s.records.set(message.id, rec);
      for (const tab of message.tabs) {
        s.tabRecords[tab]?.push(rec);
        if (message.navigate) {
          s.navigations[tab] = rec;
        }
      }
      return;
    }
    case "res": {
      const rec = s.records.get(message.id);
      if (rec !== undefined) {
        rec.status = message.status;
        rec.responseHeaders = message.headers;
      }
      return;
    }
    case "stream": {
      const rec = s.records.get(message.id);
      s.records.delete(message.id);
      for (const list of s.tabRecords) {
        const at = rec === undefined ? -1 : list.indexOf(rec);
        if (at !== -1) {
          list.splice(at, 1);
        }
      }
      return;
    }
    case "body": {
      const rec = s.records.get(message.id);
      if (rec !== undefined) {
        rec.body = message.body;
        rec.inFlight = false;
      }
      return;
    }
    case "fail": {
      const rec = s.records.get(message.id);
      if (rec !== undefined) {
        rec.inFlight = false;
        rec.error = message.error;
      }
      return;
    }
    case "open":
      for (const tab of message.tabs) {
        s.tabFrames[tab]?.push({ kind: "open", conn: message.conn, headers: message.headers });
      }
      return;
    case "close":
      for (const tab of message.tabs) {
        s.tabFrames[tab]?.push({ kind: "close", conn: message.conn });
      }
      return;
    case "frame":
      for (const tab of message.tabs) {
        s.tabFrames[tab]?.push({
          kind: "frame",
          conn: message.conn,
          event: message.event,
          id: message.id,
          data: message.data,
        });
      }
      return;
    case "ready":
    case "ended":
    case "held":
    case "dropped":
      return;
  }
}

function waitFor<T extends Down>(
  s: Session,
  want: (message: Down) => message is T,
  timeoutMs: number,
  onTimeout: () => Error,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      s.waiters.delete(listener);
      reject(onTimeout());
    }, timeoutMs);
    const listener = (message: Down): void => {
      if (want(message)) {
        clearTimeout(timer);
        s.waiters.delete(listener);
        resolve(message);
      }
    };
    s.waiters.add(listener);
  });
}

async function poll(
  predicate: () => boolean,
  timeoutMs: number,
  onTimeout: () => Error,
): Promise<void> {
  const start = performance.now();
  for (;;) {
    if (predicate()) {
      return;
    }
    if (performance.now() - start >= timeoutMs) {
      throw onTimeout();
    }
    await sleep(25);
  }
}

/** Opens `count` tabs of `url` as same-origin iframes of the test page, on
 *  its cookie jar, and closes the tabs a previous call opened. The test
 *  server must answer `Service-Worker-Allowed: /`, since the recording
 *  service worker is registered on the whole origin. Rejects, closing the
 *  tabs, when a tab's page answers an error status or fails to arrive. */
export async function openTabs(
  count: number,
  url: string,
  options: OpenTabsOptions = {},
): Promise<OpenTabs> {
  const reg = await ready();
  const active = reg.active;
  if (active === null) {
    throw new Error("openTabs: the service worker is not active");
  }
  await session?.end();
  const channel = new MessageChannel();
  const s: Session = {
    port: channel.port1,
    iframes: [],
    records: new Map(),
    tabRecords: Array.from({ length: count }, () => []),
    tabFrames: Array.from({ length: count }, () => []),
    navigations: [],
    lastActivity: performance.now(),
    waiters: new Set(),
    end: async () => {
      if (session !== s) {
        return;
      }
      session = null;
      for (const frame of s.iframes) {
        frame.remove();
      }
      const ended = waitFor(
        s,
        (m): m is Down & { t: "ended" } => m.t === "ended",
        10000,
        () => new Error("openTabs: the service worker did not end the session"),
      );
      s.port.postMessage({ t: "end" });
      const { gone } = await ended;
      s.port.close();
      if (!gone) {
        throw new Error("openTabs: a closed tab's worker is still running after 5 s");
      }
    },
  };
  session = s;
  channel.port1.onmessage = (event: MessageEvent<Down>) => {
    record(s, event.data);
  };
  // The tabs travel with the session, not on its port: a port message may
  // reach the worker after the tab's navigation does.
  active.postMessage({ tabs: count, noShared: options.sharedWorker === false }, [channel.port2]);
  await waitFor(
    s,
    (m): m is Down & { t: "ready" } => m.t === "ready",
    5000,
    () => new Error("openTabs: the service worker did not acknowledge the session"),
  );

  // An iframe fires load for an error page too and never fires error
  // (https://html.spec.whatwg.org/multipage/iframe-embed-object.html#iframe-load-event-steps),
  // so the recorded navigation tells whether the page arrived.
  for (let index = 0; index < count; index++) {
    const frame = document.createElement("iframe");
    frame.src = url;
    const loaded = new Promise<boolean>((resolve) => {
      frame.addEventListener(
        "load",
        () => {
          resolve(true);
        },
        { once: true },
      );
    });
    document.body.append(frame);
    s.iframes.push(frame);
    const arrived = await Promise.race([loaded, sleep(5000).then(() => false)]);
    const failure = arrived ? await navigationFailure(s, index) : "no page arrived within 5 s";
    if (failure !== undefined) {
      await s.end();
      throw new Error(`openTabs: tab ${String(index)} failed to load ${url}: ${failure}`);
    }
  }

  const tabs: Tab[] = s.iframes.map((frame, index) => {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (win === null || doc === null) {
      throw new Error(`openTabs: tab ${String(index)} has no document`);
    }
    return {
      index,
      window: win,
      document: doc,
      frame,
      requests: () => s.tabRecords[index] ?? [],
      frames: () => s.tabFrames[index] ?? [],
    };
  });
  const handle = tabs as Tab[] & { close(): Promise<void> };
  handle.close = s.end;
  return handle;
}

/** Why tab `index`'s page did not arrive, or undefined when it did. */
async function navigationFailure(s: Session, index: number): Promise<string | undefined> {
  const arrived = (): Entry | undefined => {
    const nav = s.navigations[index];
    return nav?.error !== undefined || (nav?.status ?? 0) >= 200 ? nav : undefined;
  };
  await poll(
    () => arrived() !== undefined,
    5000,
    () => new Error(`openTabs: tab ${String(index)} recorded no navigation`),
  );
  const nav = arrived();
  if (nav?.error !== undefined) {
    return nav.error;
  }
  return (nav?.status ?? 0) >= 400 ? String(nav?.status) : undefined;
}

function portOf(tab: Tab): Session {
  if (session?.tabRecords[tab.index] === undefined) {
    throw new Error("the tab belongs to no open session");
  }
  return session;
}

/** Resolves once none of `tabs` has a request in flight and no request or
 *  frame has arrived for `quietMs` (200). Rejects after `timeoutMs` (10000),
 *  naming each tab's in-flight requests and its last three frames. */
export async function settle(tabs: readonly Tab[], options: SettleOptions = {}): Promise<void> {
  const quietMs = options.quietMs ?? 200;
  const timeoutMs = options.timeoutMs ?? 10000;
  const [first] = tabs;
  const s = first === undefined ? session : portOf(first);
  const start = performance.now();
  for (;;) {
    const now = performance.now();
    const inFlight = tabs.some((tab) => tab.requests().some((each) => each.inFlight));
    const quietFrom = Math.max(start, s?.lastActivity ?? start);
    if (!inFlight && now - quietFrom >= quietMs) {
      return;
    }
    if (now - start >= timeoutMs) {
      throw new Error(`settle: still busy after ${String(timeoutMs)} ms\n${describe(tabs)}`);
    }
    await sleep(25);
  }
}

function describe(tabs: readonly Tab[]): string {
  return tabs
    .map((tab) => {
      const inflight = tab
        .requests()
        .filter((each) => each.inFlight)
        .map((each) => `${each.method} ${each.path}${each.query}`);
      const last = tab
        .frames()
        .filter((each): each is Extract<TabFrame, { kind: "frame" }> => each.kind === "frame")
        .slice(-3)
        .map((each) => `${each.event} #${each.id ?? ""}`);
      return `tab ${String(tab.index)}: in flight ${inflight.length === 0 ? "none" : inflight.join(", ")}; last frames ${last.length === 0 ? "none" : last.join(", ")}`;
    })
    .join("\n");
}

/** Holds the answer to `tab`'s next request matching `match`, after the
 *  server has answered it, runs `during`, then delivers it and resolves once
 *  the tab has it. Stream frames keep flowing while it is held. Rejects when
 *  no request matches within 5 s. */
export async function heldRead(
  tab: Tab,
  match: RequestMatch,
  during: () => void | Promise<void>,
): Promise<void> {
  const s = portOf(tab);
  const hold = ++holdCounter;
  s.port.postMessage({ t: "hold", hold, tab: tab.index, method: match.method, path: match.path });
  let held: Down & { t: "held" };
  try {
    held = await waitFor(
      s,
      (m): m is Down & { t: "held" } => m.t === "held" && m.hold === hold,
      5000,
      () =>
        new Error(
          `heldRead: tab ${String(tab.index)} sent no ${match.method} ${match.path} within 5 s`,
        ),
    );
  } catch (error) {
    s.port.postMessage({ t: "release", hold });
    throw error;
  }
  try {
    await during();
  } finally {
    s.port.postMessage({ t: "release", hold });
  }
  await poll(
    () => s.records.get(held.id)?.inFlight === false,
    5000,
    () =>
      new Error(
        `heldRead: the held ${match.method} ${match.path} never reached tab ${String(tab.index)}`,
      ),
  );
}

/** Stops delivering stream frames to `tabs`, runs `during`, then drops the
 *  stream at the network layer, so each tab's page sees a network error and
 *  reconnects with its own cursor. Resolves after each tab's new connection
 *  delivers `listening` and the tabs settle. Rejects when no frame was
 *  missed or no reconnect comes within 10 s. */
export async function missFrame(
  tabs: readonly Tab[],
  during: () => void | Promise<void>,
): Promise<void> {
  const [first] = tabs;
  if (first === undefined) {
    throw new Error("missFrame: no tabs");
  }
  const s = portOf(first);
  const baseOpens = tabs.map((tab) => tab.frames().filter((each) => each.kind === "open").length);
  s.port.postMessage({ t: "mute", tabs: tabs.map((tab) => tab.index) });
  await during();
  const dropped = waitFor(
    s,
    (m): m is Down & { t: "dropped" } => m.t === "dropped",
    10000,
    () => new Error("missFrame: the stream did not drop within 10 s"),
  );
  s.port.postMessage({ t: "drop" });
  const { missed } = await dropped;
  if (missed === 0) {
    throw new Error("missFrame: no frame was missed");
  }
  await poll(
    () =>
      tabs.every((tab, i) => {
        const frames = tab.frames();
        const opens = frames.filter((each) => each.kind === "open").length;
        const last = frames
          .filter((each): each is Extract<TabFrame, { kind: "frame" }> => each.kind === "frame")
          .at(-1);
        return opens > (baseOpens[i] ?? 0) && last?.event === "listening";
      }),
    10000,
    () => new Error("missFrame: no reconnect within 10 s"),
  );
  await settle(tabs);
}

/** Calls `read` with a `fetch` that carries the test page's cookies, which
 *  are the tabs', and `cache: "no-store"`, then compares its rows with the
 *  `[data-key]` rows `tab` shows under `[data-collection="<collection>"]`,
 *  each row's value its `textContent`. Rejects listing the duplicate, missing
 *  and extra keys and every value that differs; a refused read expects no
 *  rows. */
export async function expectRowsEqualFreshRead(
  tab: Tab,
  collection: string,
  read: FreshRead,
): Promise<void> {
  const list = tab.document.querySelector(`[data-collection="${collection}"]`);
  if (list === null) {
    throw new Error(
      `expectRowsEqualFreshRead: tab ${String(tab.index)} shows no [data-collection="${collection}"]`,
    );
  }
  const fresh: typeof globalThis.fetch = (input, init) =>
    globalThis.fetch(input, { credentials: "same-origin", ...init, cache: "no-store" });
  const result = await read(fresh);
  const shown = new Map<string, string>();
  const duplicate = new Set<string>();
  const rows = list.querySelectorAll("[data-key]");
  for (const row of rows) {
    const key = row.getAttribute("data-key") ?? "";
    if (shown.has(key)) {
      duplicate.add(key);
    }
    shown.set(key, row.textContent);
  }
  if ("refused" in result) {
    if (rows.length > 0) {
      throw new Error(
        `expectRowsEqualFreshRead: the read refused ${String(result.refused)}, but the tab shows ${String(rows.length)} rows`,
      );
    }
    return;
  }
  const expected = new Map(result.rows.map((row) => [row.key, row.value]));
  const missing = [...expected.keys()].filter((key) => !shown.has(key));
  const extra = [...shown.keys()].filter((key) => !expected.has(key));
  const differ = [...expected].flatMap(([key, value]) => {
    const got = shown.get(key);
    return got !== undefined && got !== value ? [`${key}: shown "${got}", read "${value}"`] : [];
  });
  if (duplicate.size > 0 || missing.length > 0 || extra.length > 0 || differ.length > 0) {
    const parts = [
      duplicate.size > 0 ? `duplicate keys: ${[...duplicate].join(", ")}` : "",
      missing.length > 0 ? `missing keys: ${missing.join(", ")}` : "",
      extra.length > 0 ? `extra keys: ${extra.join(", ")}` : "",
      ...differ,
    ].filter((part) => part !== "");
    throw new Error(
      `expectRowsEqualFreshRead: tab ${String(tab.index)} collection "${collection}" differs from a fresh read\n${parts.join("\n")}`,
    );
  }
}
