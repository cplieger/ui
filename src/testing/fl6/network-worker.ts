// The service worker behind openTabs. A classic script with no import or
// export, because Firefox and WebKit register a module service worker only in
// recent releases, and the worker must parse in every engine the tests run in.
// It sees each tab's requests and the requests of any worker a tab starts,
// SharedWorker included, which no patch of a tab's own fetch can reach.
(() => {
  interface Port {
    postMessage(message: unknown): void;
    close(): void;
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
      get(id: string): Promise<(Client & { readonly id: string }) | undefined>;
      matchAll(options: {
        readonly type: "window" | "all";
        readonly includeUncontrolled: true;
      }): Promise<readonly { readonly id: string }[]>;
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
        /** The last request id the tab side had seen when it asked. */
        readonly after: number;
      }
    | { readonly t: "release"; readonly hold: number }
    /** A tab the session opens after its first ones. */
    | { readonly t: "expect"; readonly tab: number; readonly noShared: boolean }
    /** A tab about to close: a worker's request is no longer its. */
    | { readonly t: "close"; readonly tab: number }
    | { readonly t: "end" };

  interface Hold {
    readonly tab: number;
    readonly method: string;
    readonly path: string;
    /** The request the hold reserved at its arrival. */
    id?: number;
    /** Set once the reserved response is held: the hold stays until its release. */
    release?: () => void;
  }

  const scope = globalThis as unknown as Scope;
  /** The script a tab without SharedWorker runs before its own scripts. */
  const NO_SHARED = "/__cp-tabs/no-shared-worker.js";
  /** The statuses whose response has no body: https://fetch.spec.whatwg.org/#null-body-status */
  const NULL_BODY = new Set([101, 103, 204, 205, 304]);

  // A session's tabs compare it with the boot a later start announces: an
  // engine that restarts the worker drops the session's port and its records.
  const boot = crypto.randomUUID();
  new BroadcastChannel("cp-tabs").postMessage({ t: "started", boot });

  let port: Port | null = null;
  /** Aborted when the session ends, so no upstream request outlives its tabs. */
  let sessionAbort = new AbortController();
  /** The workers this session's tabs started, which its end waits out. */
  const owned = new Set<string>();
  const pending: { tab: number; noShared: boolean }[] = [];
  const tabOf = new Map<string, number>();
  const open = new Set<number>();
  const noShared = new Set<number>();
  const holds = new Map<number, Hold>();
  /** The event streams open upstream, which a session's end waits out. */
  const streams = new Set<number>();
  /** The requests sent upstream whose response head has not arrived. */
  const waiting = new Map<number, { tabs: readonly number[]; method: string; path: string }>();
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
    if (port !== null) {
      port.onmessage = null;
      port.close();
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
    post({ t: "ready", boot });
  });

  function reset(): void {
    for (const hold of holds.values()) {
      hold.release?.();
    }
    sessionAbort.abort();
    sessionAbort = new AbortController();
    owned.clear();
    pending.length = 0;
    for (const resolve of allOpen) {
      resolve();
    }
    allOpen = [];
    tabOf.clear();
    open.clear();
    noShared.clear();
    holds.clear();
    waiting.clear();
  }

  function command(c: Command): void {
    switch (c.t) {
      case "hold": {
        // An engine may dispatch a tab's fetch before this message, so a
        // request sent after the call can already be on its way upstream.
        const hold: Hold = { tab: c.tab, method: c.method, path: c.path };
        const sent = [...waiting].find(
          ([id, each]) =>
            id > c.after &&
            each.tabs.includes(c.tab) &&
            each.method === c.method &&
            each.path === c.path &&
            ![...holds.values()].some((other) => other.id === id),
        );
        holds.set(c.hold, hold);
        post({ t: "armed", hold: c.hold });
        if (sent !== undefined) {
          hold.id = sent[0];
          post({ t: "reserved", hold: c.hold, id: sent[0] });
        }
        return;
      }
      case "release": {
        const hold = holds.get(c.hold);
        holds.delete(c.hold);
        hold?.release?.();
        return;
      }
      case "expect": {
        pending.push({ tab: c.tab, noShared: c.noShared });
        post({ t: "expecting", tab: c.tab });
        return;
      }
      case "close": {
        open.delete(c.tab);
        post({ t: "closing", tab: c.tab });
        return;
      }
      case "end": {
        const mine = [...owned];
        reset();
        const ending = port;
        const release = ended;
        ended = null;
        // The port stays until the streams are gone, so each one's end reaches
        // its record before "ended" does.
        void gone(mine).then((gone) => {
          ending?.postMessage({ t: "ended", gone });
          ending?.close();
          if (port === ending) {
            port = null;
          }
          release?.();
        });
        return;
      }
    }
  }

  // A tab's SharedWorker outlives the tab for a time each engine picks, and a
  // next session's tabs would attach to it and its open stream; a stream left
  // open holds one of the origin's few connections.
  async function gone(ids: readonly string[]): Promise<boolean> {
    for (let wait = 0; wait < 100; wait++) {
      const alive = await Promise.all(ids.map((id) => scope.clients.get(id)));
      if (streams.size === 0 && alive.every((client) => client === undefined)) {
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
    // matchAll, since clients.get waits until the client is execution-ready
    // (https://w3c.github.io/ServiceWorker/#clients-get), which a module
    // worker is not until its imports load: Firefox 159 never answered.
    event.respondWith(
      scope.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then(async (windows) => {
          const client = event.clientId;
          if (client === "" || windows.some((each) => each.id === client) || open.size === 0) {
            return fetch(event.request);
          }
          owned.add(client);
          if (pending.length > 0) {
            await new Promise<void>((resolve) => allOpen.push(resolve));
          }
          return answer(event.request, [...open], client);
        }),
    );
  });

  async function answer(
    request: Request,
    tabs: readonly number[],
    worker?: string,
  ): Promise<Response> {
    const id = ++next;
    const url = new URL(request.url);
    const sent = Object.fromEntries(request.headers);
    // Firefox 159 kept a service worker's upstream connection open after its
    // reader was cancelled, and six of them exhaust the origin's pool. The
    // sources abort it by listener: through AbortSignal.any, WebKit 27.2 now
    // and then left a stream open upstream after the session's abort.
    const abort = new AbortController();
    const stop = (): void => {
      abort.abort();
    };
    request.signal.addEventListener("abort", stop, { once: true });
    sessionAbort.signal.addEventListener("abort", stop, { once: true });
    const { signal } = abort;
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
    const reserved = [...holds.entries()].find(
      ([, each]) =>
        each.id === undefined &&
        tabs.includes(each.tab) &&
        each.method === request.method &&
        each.path === url.pathname,
    );
    if (reserved !== undefined) {
      reserved[1].id = id;
      post({ t: "reserved", hold: reserved[0], id });
    }
    waiting.set(id, { tabs, method: request.method, path: url.pathname });
    try {
      response = await fetch(request, { signal });
    } catch (error) {
      post({ t: "fail", id, error: String(error) });
      throw error;
    } finally {
      waiting.delete(id);
    }
    const headers = Object.fromEntries(response.headers);
    if ((response.headers.get("content-type") ?? "").startsWith("text/event-stream")) {
      post({ t: "stream", id, status: response.status, headers });
      if (worker !== undefined) {
        endWithWorker(worker, id, abort);
      }
      return passThrough(response, id, abort, true);
    }
    post({ t: "res", id, status: response.status, headers });
    const hold = [...holds.entries()].find(([, each]) => each.id === id);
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
      return passThrough(response, id, abort, false);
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

  // Firefox 159 neither aborts the request's signal nor cancels the response
  // when a worker that holds a stream closes, so the stream would stay open
  // upstream; it ends once the worker is no longer a client.
  function endWithWorker(worker: string, id: number, abort: AbortController): void {
    const watch = setInterval(() => {
      if (abort.signal.aborted || !streams.has(id)) {
        clearInterval(watch);
        return;
      }
      void scope.clients.matchAll({ type: "all", includeUncontrolled: true }).then((all) => {
        if (!all.some((each) => each.id === worker)) {
          abort.abort();
        }
      });
    }, 250);
  }

  // The tab reads the server's bytes unchanged, and the request stays in
  // flight until the tab has read the last of them, so settle waits for it.
  // An event stream's bytes are not kept: it is open until either side ends it.
  function passThrough(
    response: Response,
    id: number,
    abort: AbortController,
    stream: boolean,
  ): Response {
    const text = new TextDecoder();
    let body = "";
    if (stream) {
      streams.add(id);
    }
    const relay = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (!stream) {
          body += text.decode(chunk, { stream: true });
        }
        controller.enqueue(chunk);
      },
      flush() {
        streams.delete(id);
        post(stream ? { t: "closed", id } : { t: "body", id, body: body + text.decode() });
      },
    });
    // A tab that cancels its reader errors the pipe; the abort then ends the
    // upstream request too.
    response.body?.pipeTo(relay.writable).catch((error: unknown) => {
      streams.delete(id);
      abort.abort();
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
})();
