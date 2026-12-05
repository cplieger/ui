// The service worker behind openTabs. A classic script with no import or
// export, because Firefox and WebKit register a module service worker only in
// recent releases, and the worker must parse in every engine the tests run in.
// It sees each tab's requests and the requests of any worker a tab starts,
// SharedWorker included, which no patch of a tab's own fetch can reach.
(() => {
  interface Port {
    postMessage(message: unknown): void;
    onmessage: ((event: { data: Command }) => void) | null;
  }
  interface FetchEvent {
    readonly request: Request;
    readonly clientId: string;
    readonly resultingClientId: string;
    respondWith(answer: Promise<Response>): void;
  }
  interface Client {
    readonly type: string;
  }
  interface Scope {
    skipWaiting(): Promise<void>;
    readonly clients: {
      get(id: string): Promise<Client | undefined>;
      matchAll(options: { type: "all"; includeUncontrolled: boolean }): Promise<readonly Client[]>;
    };
    addEventListener(type: "install", listener: () => void): void;
    addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
    addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
  }

  type Command =
    | {
        readonly t: "hold";
        readonly hold: number;
        readonly tab: number;
        readonly method: string;
        readonly path: string;
      }
    | { readonly t: "release"; readonly hold: number }
    | { readonly t: "mute"; readonly tabs: readonly number[] }
    | { readonly t: "drop" }
    | { readonly t: "end" };

  /** A stream connection: the tabs it serves, and how its bytes go on. */
  interface Conn {
    readonly id: number;
    readonly tabs: readonly number[];
    muted: boolean;
    missed: number;
    readonly enqueue: (bytes: Uint8Array) => void;
    readonly drop: () => void;
  }

  interface Hold {
    readonly tab: number;
    readonly method: string;
    readonly path: string;
    /** Set once a response is held: the hold stays until its release. */
    release?: () => void;
  }

  const scope = globalThis as unknown as Scope;
  /** The script a tab without SharedWorker runs before its own scripts. */
  const NO_SHARED = "/__cp-tabs/no-shared-worker.js";
  /** The statuses whose response has no body: https://fetch.spec.whatwg.org/#null-body-status */
  const NULL_BODY = new Set([101, 103, 204, 205, 304]);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let port: Port | null = null;
  const pending: { tab: number; noShared: boolean }[] = [];
  const tabOf = new Map<string, number>();
  const open = new Set<number>();
  const noShared = new Set<number>();
  const holds = new Map<number, Hold>();
  const conns = new Set<Conn>();
  let next = 0;
  /** Worker requests wait here until every tab of the session has navigated. */
  let allOpen: (() => void)[] = [];

  const post = (message: Record<string, unknown>): void => {
    port?.postMessage(message);
  };

  scope.addEventListener("install", () => {
    void scope.skipWaiting();
  });

  /** Resolves when the session ends. */
  let ended: (() => void) | null = null;

  scope.addEventListener("message", (event) => {
    const [given] = event.ports;
    if (given === undefined) {
      return;
    }
    reset();
    ended?.();
    // An engine stops an idle service worker and drops its state, the
    // session's port with it; WebKit 27.2 did so within a tabs.test.ts test.
    // The session's message keeps the worker alive until the session ends.
    (event as unknown as { waitUntil(p: Promise<void>): void }).waitUntil(
      new Promise<void>((resolve) => {
        ended = resolve;
      }),
    );
    port = given as unknown as Port;
    const data = event.data as { tabs?: unknown; noShared?: unknown };
    const count = typeof data.tabs === "number" ? data.tabs : 0;
    for (let tab = 0; tab < count; tab++) {
      pending.push({ tab, noShared: data.noShared === true });
    }
    port.onmessage = (message) => {
      command(message.data);
    };
    post({ t: "ready" });
  });

  function reset(): void {
    for (const hold of holds.values()) {
      hold.release?.();
    }
    for (const conn of conns) {
      conn.drop();
    }
    pending.length = 0;
    for (const resolve of allOpen) {
      resolve();
    }
    allOpen = [];
    tabOf.clear();
    open.clear();
    noShared.clear();
    holds.clear();
    conns.clear();
  }

  function command(c: Command): void {
    switch (c.t) {
      case "hold":
        holds.set(c.hold, { tab: c.tab, method: c.method, path: c.path });
        return;
      case "release": {
        const hold = holds.get(c.hold);
        holds.delete(c.hold);
        hold?.release?.();
        return;
      }
      case "mute":
        for (const conn of conns) {
          if (conn.tabs.some((tab) => c.tabs.includes(tab))) {
            conn.muted = true;
          }
        }
        return;
      case "drop": {
        let missed = 0;
        for (const conn of [...conns].filter((each) => each.muted)) {
          missed += conn.missed;
          conn.drop();
        }
        post({ t: "dropped", missed });
        return;
      }
      case "end": {
        reset();
        const ending = port;
        const release = ended;
        port = null;
        ended = null;
        void workersGone().then((gone) => {
          ending?.postMessage({ t: "ended", gone });
          release?.();
        });
        return;
      }
    }
  }

  // A tab's SharedWorker outlives the tab for a time each engine picks, and a
  // next session's tabs would attach to it and its open stream.
  async function workersGone(): Promise<boolean> {
    for (let wait = 0; wait < 100; wait++) {
      const all = await scope.clients.matchAll({ type: "all", includeUncontrolled: true });
      if (!all.some((client) => client.type === "sharedworker" || client.type === "worker")) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  scope.addEventListener("fetch", (event) => {
    const url = new URL(event.request.url);
    // Answered outside a session too: an engine may restart an idle service
    // worker between a tab's page and its scripts.
    if (url.pathname === NO_SHARED) {
      event.respondWith(
        Promise.resolve(
          // WebKit 27.2 kept SharedWorker after the delete (tabs.test.ts, the
          // SharedWorker-absent case), so it is shadowed too; the feed tests
          // presence with typeof.
          new Response(
            'delete globalThis.SharedWorker; if (typeof SharedWorker !== "undefined") Object.defineProperty(globalThis, "SharedWorker", { value: undefined, configurable: true, writable: true });',
            {
              headers: { "content-type": "text/javascript" },
            },
          ),
        ),
      );
      return;
    }
    if (port === null) {
      return;
    }
    if (event.request.mode === "navigate") {
      const tab = pending.shift();
      if (tab === undefined || event.resultingClientId === "") {
        return;
      }
      tabOf.set(event.resultingClientId, tab.tab);
      open.add(tab.tab);
      if (tab.noShared) {
        noShared.add(tab.tab);
      }
      if (pending.length === 0) {
        for (const resolve of allOpen) {
          resolve();
        }
        allOpen = [];
      }
      const client = event.resultingClientId;
      event.respondWith(
        answer(event.request, [tab.tab]).then((response) => {
          // The browser follows a navigation's redirect as a new navigation,
          // which then opens the tab.
          if (response.type === "opaqueredirect") {
            tabOf.delete(client);
            pending.unshift(tab);
          }
          return response;
        }),
      );
      return;
    }
    const tab = tabOf.get(event.clientId);
    if (tab !== undefined) {
      event.respondWith(answer(event.request, [tab]));
      return;
    }
    // A request from no tab is a worker's when tabs are open: its client is
    // the worker, whose creator the service worker cannot see, so it is every
    // tab's. It waits for the last tab, so a shared stream serves them all.
    event.respondWith(
      scope.clients.get(event.clientId).then(async (client) => {
        if (client === undefined || client.type === "window" || open.size === 0) {
          return fetch(event.request);
        }
        if (pending.length > 0) {
          await new Promise<void>((resolve) => allOpen.push(resolve));
        }
        return answer(event.request, [...open]);
      }),
    );
  });

  async function answer(request: Request, tabs: readonly number[]): Promise<Response> {
    const id = ++next;
    const url = new URL(request.url);
    const sent = Object.fromEntries(request.headers);
    // Firefox 159 kept a service worker's upstream connection open after its
    // reader was cancelled (tabs.test.ts, the missFrame cases), and six of
    // them exhaust the origin's pool.
    const abort = new AbortController();
    let response: Response;
    post({
      t: "req",
      id,
      tabs,
      method: request.method,
      url: url.href,
      headers: sent,
      navigate: request.mode === "navigate",
    });
    try {
      response = await fetch(request, { signal: abort.signal });
    } catch (error) {
      post({ t: "fail", id, error: String(error) });
      throw error;
    }
    const headers = Object.fromEntries(response.headers);
    if ((response.headers.get("content-type") ?? "").startsWith("text/event-stream")) {
      post({ t: "stream", id });
      return stream(response, tabs, sent, abort);
    }
    post({ t: "res", id, status: response.status, headers });
    const hold = [...holds.entries()].find(
      ([, each]) =>
        each.release === undefined &&
        tabs.includes(each.tab) &&
        each.method === request.method &&
        each.path === url.pathname,
    );
    if (hold !== undefined) {
      const [key, held] = hold;
      const released = new Promise<void>((resolve) => {
        held.release = resolve;
      });
      post({ t: "held", hold: key, id });
      await released;
    }
    if (
      response.body === null ||
      response.type.startsWith("opaque") ||
      NULL_BODY.has(response.status)
    ) {
      post({ t: "body", id, body: "" });
      return response;
    }
    const rewrite =
      request.mode === "navigate" &&
      tabs.some((tab) => noShared.has(tab)) &&
      (response.headers.get("content-type") ?? "").startsWith("text/html");
    if (!rewrite) {
      return passThrough(response, id);
    }
    const body = await response.text();
    post({ t: "body", id, body });
    // The body is decoded and has grown, so its length and encoding headers
    // no longer describe it.
    const headersOut = new Headers(response.headers);
    headersOut.delete("content-length");
    headersOut.delete("content-encoding");
    return new Response(withoutSharedWorker(body), {
      status: response.status,
      statusText: response.statusText,
      headers: headersOut,
    });
  }

  // The tab reads the server's bytes unchanged, and the request stays in
  // flight until the tab has read the last of them, so settle waits for it.
  function passThrough(response: Response, id: number): Response {
    const text = new TextDecoder();
    let body = "";
    const relay = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        body += text.decode(chunk, { stream: true });
        controller.enqueue(chunk);
      },
      flush() {
        post({ t: "body", id, body: body + text.decode() });
      },
    });
    response.body?.pipeTo(relay.writable).catch((error: unknown) => {
      post({ t: "fail", id, error: String(error) });
    });
    // The fetch decoded the body, so its encoding header no longer describes it.
    const headers = new Headers(response.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    return new Response(relay.readable, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  function withoutSharedWorker(page: string): string {
    const script = `<script src="${NO_SHARED}"></script>`;
    const head = /<head(\s[^>]*)?>/i.exec(page);
    if (head !== null) {
      const at = head.index + head[0].length;
      return page.slice(0, at) + script + page.slice(at);
    }
    const doctype = /^\s*<!doctype[^>]*>/i.exec(page);
    const at = doctype === null ? 0 : doctype[0].length;
    return page.slice(0, at) + script + page.slice(at);
  }

  // Forwards whole frames only, so a muted connection never hands the page
  // half a frame, and a drop looks like a network failure to the reader.
  function stream(
    response: Response,
    tabs: readonly number[],
    sent: object,
    abort: AbortController,
  ): Response {
    const upstream = response.body?.getReader();
    const id = ++next;
    let buffer = "";
    let out: ReadableStreamDefaultController<Uint8Array> | null = null;
    const conn: Conn = {
      id,
      tabs,
      muted: false,
      missed: 0,
      enqueue: (bytes) => {
        out?.enqueue(bytes);
      },
      drop: () => {
        if (!conns.delete(conn)) {
          return;
        }
        abort.abort();
        out?.error(new TypeError("network connection lost"));
        post({ t: "close", conn: id, tabs });
      },
    };
    conns.add(conn);
    post({ t: "open", conn: id, tabs, headers: sent });
    const pump = async (): Promise<void> => {
      for (;;) {
        const chunk = await upstream?.read();
        if (chunk === undefined || chunk.done) {
          if (conns.delete(conn)) {
            out?.close();
            post({ t: "close", conn: id, tabs });
          }
          return;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
        for (;;) {
          const end = /\r\n\r\n|\n\n|\r\r/.exec(buffer);
          if (end === null) {
            break;
          }
          const raw = buffer.slice(0, end.index + end[0].length);
          buffer = buffer.slice(raw.length);
          deliver(conn, raw);
        }
      }
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        out = controller;
        pump().catch(() => {
          conn.drop();
        });
      },
      cancel() {
        if (conns.delete(conn)) {
          abort.abort();
          post({ t: "close", conn: id, tabs });
        }
      },
    });
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  function deliver(conn: Conn, raw: string): void {
    const frame = parse(raw);
    if (conn.muted) {
      if (frame !== null) {
        conn.missed++;
      }
      return;
    }
    if (!conns.has(conn)) {
      return;
    }
    if (frame !== null) {
      post({ t: "frame", conn: conn.id, tabs: conn.tabs, ...frame });
    }
    try {
      conn.enqueue(encoder.encode(raw));
    } catch {
      conn.drop();
    }
  }

  /** The frame's event, id and data, or null for a comment-only frame. */
  function parse(raw: string): { event: string; id: string | null; data: string } | null {
    let event = "message";
    let id: string | null = null;
    const data: string[] = [];
    let any = false;
    for (const line of raw.split(/\r\n|\n|\r/)) {
      if (line === "" || line.startsWith(":")) {
        continue;
      }
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") {
        event = value;
        any = true;
      } else if (field === "id") {
        id = value;
        any = true;
      } else if (field === "data") {
        data.push(value);
        any = true;
      }
    }
    return any ? { event, id, data: data.join("\n") } : null;
  }
})();
