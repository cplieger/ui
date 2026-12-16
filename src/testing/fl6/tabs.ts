// The multi-tab browser harness for a live-feed screen. Each tab is a
// top-level page the test page opens, its own realm and session storage on one
// cookie jar, as two browser tabs are. A service worker registered on the whole origin records and controls
// every tab's network, the feed's shared-worker stream included, which no
// in-page patch of fetch can reach.

import { RECORDS, type TabFrame } from "./record.js";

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
  /** True for an event stream, in flight while it is open; settle does not wait for it. */
  readonly stream: boolean;
  readonly error?: string;
}

export interface Tab {
  /** The tab's index in the handle, from 0. */
  readonly index: number;
  readonly window: Window;
  /** The document the tab shows now. */
  readonly document: Document;
  /** Every request the tab sent, in order, in-flight ones with inFlight true. */
  requests(): readonly TabRequest[];
  /** Every frame the tab's feed delivered, in order, as its page's recordFeed
   *  recorded them; a closed tab keeps what it had. */
  frames(): readonly TabFrame[];
  /** Closes this tab alone; the others stay open. */
  close(): Promise<void>;
}

/** The handle openTabs answers: its tabs, a close that ends them all and
 *  removes the service worker that recorded them, and an
 *  open that adds one more tab of the same url, which it answers and does not
 *  add to the handle. */
export type OpenTabs = readonly Tab[] & {
  close(): Promise<void>;
  open(): Promise<Tab>;
};

export interface OpenTabsOptions {
  /** `false` opens the tabs with SharedWorker absent, the feed's per-tab fallback. */
  readonly sharedWorker?: boolean;
  /** The test server's stream control base URL, which missFrame drives. */
  readonly control?: string;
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
  stream: boolean;
  error?: string;
}

type Down =
  | { readonly t: "ready"; readonly boot: string }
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
  | {
      readonly t: "stream";
      readonly id: number;
      readonly status: number;
      readonly headers: Entry["responseHeaders"];
    }
  | { readonly t: "closed"; readonly id: number }
  | { readonly t: "ended"; readonly gone: boolean }
  | { readonly t: "expecting"; readonly tab: number }
  | { readonly t: "closing"; readonly tab: number }
  | { readonly t: "armed"; readonly hold: number }
  | { readonly t: "reserved"; readonly hold: number; readonly id: number }
  | { readonly t: "held"; readonly hold: number; readonly id: number }
  | { readonly t: "sync"; readonly sync: number }
  | { readonly t: "fail"; readonly id: number; readonly error: string };

interface Session {
  readonly port: MessagePort;
  readonly options: OpenTabsOptions;
  readonly url: string;
  /** Hears a service worker's start: one other than the session's own boot lost its records. */
  readonly starts: BroadcastChannel;
  boot: string;
  /** Why the session's records stopped, once they have. */
  lost?: string;
  /** Each tab's window, null once the tab is closed. */
  readonly windows: (Window | null)[];
  readonly records: Map<number, Entry>;
  /** The tabs each request is recorded for, by request id. */
  readonly recordTabs: Map<number, readonly number[]>;
  readonly tabRecords: TabRequest[][];
  /** A closed tab's frames, kept from just before it closed. */
  readonly keptFrames: (readonly TabFrame[] | undefined)[];
  /** Each tab's latest navigation, the page it shows once loaded. */
  readonly navigations: (Entry | undefined)[];
  /** When each tab last sent, received or was delivered anything. */
  readonly activity: number[];
  /** Each pending wait; null tells it the session's records were lost. */
  readonly waiters: Set<(message: Down | null) => void>;
  /** Removes the tabs, then resolves once the tabs' workers are gone. */
  readonly end: () => Promise<void>;
}

const SW_URL = new URL("./network-worker.js", import.meta.url);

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

function check(s: Session): void {
  if (s.lost !== undefined) {
    throw new Error(s.lost);
  }
}

function record(s: Session, message: Down): void {
  for (const waiter of s.waiters) {
    waiter(message);
  }
  const now = performance.now();
  const touched =
    message.t === "req" ? message.tabs : "id" in message ? s.recordTabs.get(message.id) : [];
  for (const tab of touched ?? []) {
    s.activity[tab] = now;
  }
  switch (message.t) {
    case "sync": {
      s.port.postMessage({ t: "synced", sync: message.sync });
      return;
    }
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
        stream: false,
      };
      s.records.set(message.id, rec);
      s.recordTabs.set(message.id, message.tabs);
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
      if (rec !== undefined) {
        rec.status = message.status;
        rec.responseHeaders = message.headers;
        rec.stream = true;
      }
      return;
    }
    case "closed": {
      const rec = s.records.get(message.id);
      if (rec !== undefined) {
        rec.inFlight = false;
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
    case "ready":
    case "ended":
    case "expecting":
    case "closing":
    case "armed":
    case "reserved":
    case "held":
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
    const listener = (message: Down | null): void => {
      if (message === null) {
        clearTimeout(timer);
        s.waiters.delete(listener);
        reject(new Error(s.lost));
      } else if (want(message)) {
        clearTimeout(timer);
        s.waiters.delete(listener);
        resolve(message);
      }
    };
    s.waiters.add(listener);
  });
}

async function poll(
  s: Session,
  predicate: () => boolean,
  timeoutMs: number,
  onTimeout: () => Error,
): Promise<void> {
  const start = performance.now();
  for (;;) {
    check(s);
    if (predicate()) {
      return;
    }
    if (performance.now() - start >= timeoutMs) {
      throw onTimeout();
    }
    await sleep(25);
  }
}

/** Opens `count` tabs of `url` as top-level pages of the test page's origin,
 *  on its cookie jar, and closes the tabs a previous call opened. The test
 *  server must answer `Service-Worker-Allowed: /`, since the recording
 *  service worker is registered on the whole origin. Rejects, closing the
 *  tabs, when a tab's page answers an error status or is not answered
 *  within 5 s; an answered page is awaited until it has loaded. */
export async function openTabs(
  count: number,
  url: string,
  options: OpenTabsOptions = {},
): Promise<OpenTabs> {
  await session?.end();
  const reg = await ready();
  const active = reg.active;
  if (active === null) {
    throw new Error("openTabs: the service worker is not active");
  }
  const channel = new MessageChannel();
  const s: Session = {
    port: channel.port1,
    options,
    url,
    starts: new BroadcastChannel("cp-tabs"),
    boot: "",
    windows: [],
    records: new Map(),
    recordTabs: new Map(),
    tabRecords: [],
    keptFrames: [],
    navigations: [],
    activity: [],
    waiters: new Set(),
    end: async () => {
      if (session !== s) {
        return;
      }
      session = null;
      s.windows.forEach((win, index) => {
        s.keptFrames[index] = framesOf(s, index);
        win?.close();
      });
      s.windows.fill(null);
      try {
        if (s.lost !== undefined) {
          return;
        }
        const ended = waitFor(
          s,
          (m): m is Down & { t: "ended" } => m.t === "ended",
          10000,
          () => new Error("openTabs: the service worker did not end the session"),
        );
        s.port.postMessage({ t: "end" });
        const { gone } = await ended;
        if (!gone) {
          throw new Error("openTabs: a closed tab's worker or its stream is still open after 5 s");
        }
      } finally {
        s.port.close();
        s.starts.close();
        s.lost ??= "openTabs: the tabs were closed";
        for (const waiter of s.waiters) {
          waiter(null);
        }
        // Registered on the whole origin, it would control every page the
        // browser opens next, another test file's included.
        const reg = registration;
        registration = null;
        await reg?.unregister();
      }
    },
  };
  session = s;
  channel.port1.onmessage = (event: MessageEvent<Down>) => {
    record(s, event.data);
  };
  s.starts.onmessage = (event: MessageEvent<{ boot?: unknown }>) => {
    if (s.boot !== "" && event.data.boot !== s.boot && s.lost === undefined) {
      s.lost =
        "openTabs: the service worker restarted, so the tabs' requests are no longer recorded";
      for (const waiter of s.waiters) {
        waiter(null);
      }
    }
  };
  // The tabs travel with the session, not on its port: a port message may
  // reach the worker after the tab's navigation does.
  active.postMessage({ tabs: count, noShared: options.sharedWorker === false }, [channel.port2]);
  const { boot } = await waitFor(
    s,
    (m): m is Down & { t: "ready" } => m.t === "ready",
    5000,
    () => new Error("openTabs: the service worker did not acknowledge the session"),
  );
  s.boot = boot;

  const tabs: Tab[] = [];
  try {
    for (let index = 0; index < count; index++) {
      tabs.push(await openTab(s, index));
    }
  } catch (error) {
    await s.end();
    throw error;
  }
  const handle = tabs as Tab[] & { close(): Promise<void>; open(): Promise<Tab> };
  handle.close = s.end;
  handle.open = async () => {
    if (session !== s) {
      throw new Error("openTabs: open on tabs that were closed");
    }
    check(s);
    const index = s.windows.length;
    const expecting = waitFor(
      s,
      (m): m is Down & { t: "expecting" } => m.t === "expecting" && m.tab === index,
      5000,
      () => new Error("openTabs: the service worker did not expect the new tab"),
    );
    s.port.postMessage({ t: "expect", tab: index, noShared: options.sharedWorker === false });
    await expecting;
    try {
      return await openTab(s, index);
    } catch (error) {
      await closeTab(s, index);
      throw error;
    }
  };
  return handle;
}

/** Opens tab `index` once the service worker expects its navigation. */
async function openTab(s: Session, index: number): Promise<Tab> {
  s.tabRecords[index] = [];
  s.keptFrames[index] = undefined;
  s.activity[index] = performance.now();
  const win = window.open(s.url, "_blank");
  s.windows[index] = win;
  if (win === null) {
    throw new Error(`openTabs: the browser opened no window for tab ${String(index)}`);
  }
  const failure = await arrival(s, index, win);
  if (failure !== undefined) {
    throw new Error(`openTabs: tab ${String(index)} failed to load ${s.url}: ${failure}`);
  }
  const tab: Tab = {
    index,
    window: win,
    get document() {
      return win.document;
    },
    requests: () => s.tabRecords[index] ?? [],
    frames: () => framesOf(s, index),
    close: () => closeTab(s, index),
  };
  owner.set(tab, s);
  return tab;
}

/** Why tab `index`'s page did not arrive, or undefined once it has loaded:
 *  no answer within 5 s, or an error status. A window shows an error page
 *  for an error status too, so the recorded navigation tells whether the
 *  page arrived. */
async function arrival(s: Session, index: number, win: Window): Promise<string | undefined> {
  const start = performance.now();
  for (;;) {
    check(s);
    const nav = s.navigations[index];
    if (nav?.error !== undefined) {
      return nav.error;
    }
    const status = nav?.status ?? 0;
    if (status >= 400) {
      return String(status);
    }
    if (status >= 200) {
      // Once answered, the page's load waits on its scripts, which a slow
      // host can stretch past any fixed bound, so this waits for the load
      // with no bound of its own.
      if (loaded(win)) {
        return undefined;
      }
    } else if (performance.now() - start >= 5000) {
      return "no page arrived within 5 s";
    }
    await sleep(25);
  }
}

/** Whether open tab `index`'s page called recordFeed. */
function recording(s: Session, index: number): boolean {
  try {
    return Array.isArray(
      (s.windows[index] as unknown as Record<string, unknown> | null)?.[RECORDS],
    );
  } catch {
    return false;
  }
}

/** Tab `index`'s frames: what its page recorded while it is open, what it
 *  kept once closed. */
function framesOf(s: Session, index: number): readonly TabFrame[] {
  const win = s.windows[index];
  if (win === null || win === undefined) {
    return s.keptFrames[index] ?? [];
  }
  try {
    // A copy, kept at close: Firefox makes a closed window's objects dead
    // (https://blog.mozilla.org/addons/2012/09/12/what-does-cant-access-dead-object-mean/).
    const frames = (win as unknown as Record<string, unknown>)[RECORDS];
    return Array.isArray(frames) ? [...(frames as TabFrame[])] : [];
  } catch {
    return [];
  }
}

function loaded(win: Window): boolean {
  try {
    return win.location.href !== "about:blank" && win.document.readyState === "complete";
  } catch {
    // A browser error page is of another origin until the page arrives.
    return false;
  }
}

/** Closes tab `index`, telling the service worker first, so a worker's
 *  request from then on is no longer recorded as the tab's. */
async function closeTab(s: Session, index: number): Promise<void> {
  const win = s.windows[index];
  if (session !== s || win === null || win === undefined) {
    return;
  }
  s.keptFrames[index] = framesOf(s, index);
  s.windows[index] = null;
  if (s.lost === undefined) {
    const closing = waitFor(
      s,
      (m): m is Down & { t: "closing" } => m.t === "closing" && m.tab === index,
      5000,
      () => new Error(`openTabs: the service worker did not hear tab ${String(index)} close`),
    );
    s.port.postMessage({ t: "close", tab: index });
    await closing;
  }
  win.close();
  await poll(
    s,
    () => win.closed,
    5000,
    () => new Error(`openTabs: tab ${String(index)} did not close within 5 s`),
  );
}

const owner = new WeakMap<Tab, Session>();

/** The open session `tab` belongs to; a handle from a closed one is refused. */
function sessionOf(tab: Tab): Session {
  const s = owner.get(tab);
  if (s === undefined || s !== session) {
    throw new Error(`tab ${String(tab.index)} belongs to tabs that were closed`);
  }
  check(s);
  return s;
}

/** Resolves once none of `tabs` has a request in flight, each whose page
 *  calls recordFeed has recorded a frame, and none of them has sent,
 *  received or been delivered anything for `quietMs` (200). Rejects after
 *  `timeoutMs` (10000), naming each tab's in-flight requests and its last
 *  three frames. */
export async function settle(tabs: readonly Tab[], options: SettleOptions = {}): Promise<void> {
  const quietMs = options.quietMs ?? 200;
  const timeoutMs = options.timeoutMs ?? 10000;
  const owned = tabs.map((tab) => ({ tab, s: sessionOf(tab) }));
  const start = performance.now();
  for (;;) {
    const now = performance.now();
    // A feed opens its stream on its own once its page has loaded, which can
    // be after a quiet spell, so a recording tab is busy until its first frame.
    const busy = owned.some(
      ({ tab, s }) =>
        tab.requests().some((each) => each.inFlight && !each.stream) ||
        (recording(s, tab.index) && tab.frames().length === 0),
    );
    const quietFrom = Math.max(
      start,
      ...owned.map(({ tab, s }) => s.activity[tab.index] ?? start),
      ...tabs.map((tab) => (tab.frames().at(-1)?.at ?? 0) - performance.timeOrigin),
    );
    if (!busy && now - quietFrom >= quietMs) {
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
        .filter((each) => each.inFlight && !each.stream)
        .map((each) => `${each.method} ${each.path}${each.query}`);
      const last = tab
        .frames()
        .slice(-3)
        .map((each) => `${each.type} #${each.id ?? ""}`);
      return `tab ${String(tab.index)}: in flight ${inflight.length === 0 ? "none" : inflight.join(", ")}; last frames ${last.length === 0 ? "none" : last.join(", ")}`;
    })
    .join("\n");
}

/** Holds the answer to the first request matching `match` that `tab` sends
 *  after the call, once the server has answered it, runs `during`, then
 *  delivers it and resolves once the tab has it. Stream frames keep flowing
 *  while it is held. Rejects when no request matches within 5 s, or when the
 *  held request fails. */
export async function heldRead(
  tab: Tab,
  match: RequestMatch,
  during: () => void | Promise<void>,
): Promise<void> {
  const s = sessionOf(tab);
  const hold = ++holdCounter;
  const what = `${match.method} ${match.path}`;
  const armed = waitFor(
    s,
    (m): m is Down & { t: "armed" } => m.t === "armed" && m.hold === hold,
    5000,
    () => new Error("heldRead: the service worker did not arm the hold"),
  );
  s.port.postMessage({
    t: "hold",
    hold,
    tab: tab.index,
    method: match.method,
    path: match.path,
    after: Math.max(0, ...s.records.keys()),
  });
  let id: number | undefined;
  let held: Down & { t: "held" | "fail" };
  try {
    await armed;
    held = await waitFor(
      s,
      (m): m is Down & { t: "held" | "fail" } => {
        if (m.t === "reserved" && m.hold === hold) {
          id = m.id;
        }
        return (m.t === "held" && m.hold === hold) || (m.t === "fail" && m.id === id);
      },
      5000,
      () =>
        new Error(
          id === undefined
            ? `heldRead: tab ${String(tab.index)} sent no ${what} within 5 s`
            : `heldRead: the server did not answer tab ${String(tab.index)}'s ${what} within 5 s`,
        ),
    );
  } catch (error) {
    s.port.postMessage({ t: "release", hold });
    throw error;
  }
  if (held.t === "fail") {
    s.port.postMessage({ t: "release", hold });
    throw new Error(`heldRead: tab ${String(tab.index)}'s ${what} failed: ${held.error}`);
  }
  try {
    await during();
  } finally {
    s.port.postMessage({ t: "release", hold });
  }
  const rec = s.records.get(held.id);
  await poll(
    s,
    () => rec?.inFlight === false,
    5000,
    () => new Error(`heldRead: the held ${what} never reached tab ${String(tab.index)}`),
  );
  if (rec?.error !== undefined) {
    throw new Error(`heldRead: the held ${what} failed: ${rec.error}`);
  }
}

interface Connection {
  readonly id: string;
  readonly opened: number;
  readonly closed: number | null;
  readonly lastEventId: string | null;
}

async function control(base: URL, path: string, method: "GET" | "POST"): Promise<Response> {
  const url = new URL(path, base);
  const answer = await fetch(url, { method, cache: "no-store" });
  if (!answer.ok) {
    throw new Error(`missFrame: ${method} ${url.href} answered ${String(answer.status)}`);
  }
  return answer;
}

/** Holds the test server's stream writes, runs `during`, then has the server
 *  end every stream response, so each feed reconnects on its own. Within 10 s
 *  each open tab's next stream, a shared one counted once, must carry as
 *  Last-Event-ID the last cursor that tab's feed delivered, and a listening
 *  frame must reach each of `tabs`; then it waits for the tabs to settle.
 *  It first waits up to 10 s for a logged stream and each recordFeed tab's
 *  first frame, rejecting without them; after the hold it rejects when the
 *  server dropped no stream or withheld no event, or a cursor differs. */
export async function missFrame(
  tabs: readonly Tab[],
  during: () => void | Promise<void>,
): Promise<void> {
  const [first] = tabs;
  if (first === undefined) {
    throw new Error("missFrame: no tabs");
  }
  const s = sessionOf(first);
  if (s.options.control === undefined) {
    throw new Error("missFrame: openTabs was given no control URL");
  }
  const base = new URL(s.options.control, location.href);
  for (const tab of tabs) {
    sessionOf(tab);
  }
  // A feed opens its stream on its own after its page loads, so missFrame
  // may run before it; a page that records frames has one once its stream is open.
  const waiting = performance.now();
  while (
    performance.now() - waiting < 10000 &&
    ((await log(base)).length === 0 ||
      tabs.some((tab) => recording(s, tab.index) && tab.frames().length === 0))
  ) {
    check(s);
    await sleep(50);
  }
  if ((await log(base)).every((each) => each.closed !== null)) {
    throw new Error("missFrame: the server has no open stream to hold");
  }
  for (const tab of tabs) {
    if (tab.frames().length === 0) {
      throw new Error(
        `missFrame: tab ${String(tab.index)} recorded no frame; its page must call recordFeed`,
      );
    }
  }
  await control(base, "hold", "POST");
  let seen: readonly number[];
  let open: readonly { index: number; streams: number; cursor: string | null }[];
  let drop: { withheld: number; dropped: readonly string[] };
  try {
    await during();
  } finally {
    seen = tabs.map((tab) => tab.frames().length);
    open = s.windows.flatMap((win, index) =>
      win === null
        ? []
        : [
            {
              index,
              streams: streamsOf(s, index).length,
              cursor: framesOf(s, index).findLast((each) => each.id !== null)?.id ?? null,
            },
          ],
    );
    drop = (await (await control(base, "drop", "POST")).json()) as typeof drop;
  }
  if (drop.dropped.length === 0) {
    throw new Error("missFrame: every stream ended during the hold; the server dropped none");
  }
  if (drop.withheld === 0) {
    throw new Error("missFrame: no frame was missed");
  }
  const start = performance.now();
  for (;;) {
    // A tab's first stream since the drop; a shared one is the same record on each of its tabs.
    const replacements = open.map((each) => streamsOf(s, each.index)[each.streams]);
    const carried = replacements.map((each) => each?.requestHeaders["last-event-id"] ?? null);
    // A tab with no cursor yet, one that joined a shared stream after its last
    // change, decides its stream's only when no other tab on it has one.
    const resumed =
      replacements.every((each) => each !== undefined) &&
      new Set(replacements).size === drop.dropped.length &&
      open.every((each, i) =>
        each.cursor === null
          ? carried[i] === null ||
            open.some((other, j) => other.cursor !== null && replacements[j] === replacements[i])
          : carried[i] === each.cursor,
      );
    const deaf = tabs.filter(
      (tab, i) =>
        !tab
          .frames()
          .slice(seen[i])
          .some((each) => each.type === "listening"),
    );
    if (resumed && deaf.length === 0) {
      break;
    }
    // Each tab's first stream since the drop is the one judged, so once every
    // one has arrived a wrong cursor stays wrong.
    const judged = replacements.every((each) => each !== undefined) && !resumed;
    if (judged || performance.now() - start >= 10000) {
      throw new Error(
        resumed
          ? `missFrame: no listening frame reached ${deaf.map((tab) => `tab ${String(tab.index)}`).join(", ")} within 10 s`
          : `missFrame: within 10 s the replacements carried Last-Event-ID ${JSON.stringify(carried)}, the tabs' feeds last delivered ${JSON.stringify(open.map((each) => each.cursor))}; connections ${JSON.stringify(await log(base))}`,
      );
    }
    check(s);
    await sleep(50);
  }
  await settle(tabs);
}

function streamsOf(s: Session, index: number): readonly TabRequest[] {
  return (s.tabRecords[index] ?? []).filter((each) => each.stream);
}

async function log(base: URL): Promise<readonly Connection[]> {
  const answer = (await (await control(base, "connections", "GET")).json()) as {
    connections: Connection[];
  };
  return answer.connections;
}

/** Calls `read` with a `fetch` that carries the test page's cookies, which
 *  are the tabs', and `cache: "no-store"`, whatever init `read` passes, a
 *  relative URL resolving against the tab's page. Then compares its rows with
 *  the rendered `[data-key]` rows `tab` shows under
 *  `[data-collection="<collection>"]` once the read is done, each row's value
 *  its rendered text. Rejects listing the duplicate, missing and extra keys
 *  and every value that differs; a refused read expects no rows. */
export async function expectRowsEqualFreshRead(
  tab: Tab,
  collection: string,
  read: FreshRead,
): Promise<void> {
  const fresh: typeof globalThis.fetch = (input, init) =>
    globalThis.fetch(typeof input === "string" ? new URL(input, tab.document.baseURI) : input, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
    });
  const result = await read(fresh);
  // Read after the read: the page may have replaced its list meanwhile.
  const list = tab.document.querySelector(`[data-collection="${collection}"]`);
  if (list === null) {
    throw new Error(
      `expectRowsEqualFreshRead: tab ${String(tab.index)} shows no [data-collection="${collection}"]`,
    );
  }
  const shown = new Map<string, string>();
  const duplicate = new Set<string>();
  const rows = [...list.querySelectorAll<HTMLElement>("[data-key]")].filter((row) =>
    row.checkVisibility(),
  );
  for (const row of rows) {
    const key = row.getAttribute("data-key") ?? "";
    if (shown.has(key)) {
      duplicate.add(key);
    }
    shown.set(key, row.innerText);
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
