import type { IncomingMessage, ServerResponse } from "node:http";

import type { Plugin } from "vite";

// A live app in miniature under /fl6/: a page that lists the store's items,
// re-reads them when its @cplieger/sse/feed marks them stale, and records the
// feed's deliveries with recordFeed. Its query breaks it on purpose: stale
// sends an older cursor, restart's feed worker ends on a "fl6-restart"
// broadcast, norecord records nothing, noread never reads; window.deaf loses
// the listening deliveries. The items read needs the fl6 cookie; each fl6store
// cookie has its own store, as engines share one server.

// Steps each Last-Event-ID the realm's fetch sends one offset back.
const STALE_JS = `const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  const id = headers.get("last-event-id");
  if (id !== null) {
    const at = id.lastIndexOf(":");
    headers.set("last-event-id", id.slice(0, at + 1) + String(Number(id.slice(at + 1)) - 1));
  }
  return real(input, { ...init, headers });
};
`;

const staleWorkerJs = (sse: string): string => `import "/fl6/stale.js";
import "${sse}/feed/worker.ts";
`;

// Aborts its fetches before closing: Firefox keeps a closed worker's fetch
// open. Imported ahead of the feed's worker, which must set onconnect in the
// script's first evaluation or the tab's connect event is lost.
const RESTART_JS = `const open = new Set();
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const own = new AbortController();
  open.add(own);
  const signal = init?.signal ? AbortSignal.any([init.signal, own.signal]) : own.signal;
  return real(input, { ...init, signal });
};
new BroadcastChannel("fl6-restart").onmessage = () => {
  for (const each of open) each.abort();
  self.close();
};
`;

const restartWorkerJs = (sse: string): string => `import "/fl6/restart.js";
import "${sse}/feed/worker.ts";
`;

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>fl6</title></head>
<body><ul data-collection="items"></ul><script type="module" src="/fl6/page.js"></script></body></html>`;

// `sse` is the package's source as the dev server serves it.
const pageJs = (sse: string): string => `import { recordFeed } from "/src/testing/fl6/record.ts";
import { createFeed, FEED_VERSION } from "${sse}/feed/index.ts";
const params = new URLSearchParams(location.search);
if (params.has("stale")) await import("/fl6/stale.js");
const list = document.querySelector("[data-collection=items]");
async function read() {
  const answer = await fetch("/fl6/api/items", { cache: "no-store" });
  if (!answer.ok) {
    list.replaceChildren();
    return answer.headers;
  }
  const { rows } = await answer.json();
  list.replaceChildren(...rows.map(({ key, value }) => {
    const row = document.createElement("li");
    row.dataset.key = key;
    row.textContent = value;
    return row;
  }));
  return answer.headers;
}
const feed = createFeed({
  feedVersion: FEED_VERSION,
  kinds: { items: "items" },
  logged: [],
  catchUp: () => Promise.resolve({ ok: false, failure: "refused" }),
  stream: {
    path: "/fl6/events",
    worker: params.has("stale")
      ? "/fl6/stale-worker.js"
      : params.has("restart")
        ? "/fl6/restart-worker.js"
        : "${sse}/feed/worker.ts",
    type: "module",
  },
});
window.streamMode = feed.attachment?.mode() === "worker" ? "shared" : "tab";
if (!params.has("noread")) {
  void read().then((seed) => {
    const subscription = feed.watch("items", {
      stale: () => read().then((headers) => subscription.seed(headers)),
    }, seed);
  });
}
if (!params.has("norecord")) {
  recordFeed({
    onDelivered: (listener, signal) =>
      feed.onDelivered((frame) => {
        if (!(window.deaf === true && frame.type === "listening")) listener(frame);
      }, signal),
  });
}
`;

/** The body of /fl6/pixel.bin: bytes that are no UTF-8. */
export const PIXEL: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80];

const SEED: readonly (readonly [string, string])[] = [
  ["a", "Alpha"],
  ["b", "Bravo"],
];

/** One /fl6/events response, as the connection log lists it. */
interface Connection {
  readonly id: string;
  readonly opened: number;
  closed: number | null;
  readonly lastEventId: string | null;
}

interface Wired {
  readonly connection: Connection;
  readonly res: ServerResponse;
  withheld: number;
}

interface Store {
  rev: number;
  items: Map<string, string>;
  /** The hub's epoch: 16 lowercase hex, the cursor's first half. */
  hub: string;
  /** The items source's epoch: 32 lowercase hex. */
  epoch: string;
  /** Every published event, the event at offset n at index n - 1. */
  log: { readonly event: string; readonly data: string }[];
  wired: Set<Wired>;
  connections: Connection[];
  held: boolean;
  /** The /api/hang requests whose client went away before the answer ended. */
  aborted: number;
  /** The cache-control header of each items read. */
  itemsCacheControl: (string | null)[];
}

const KEEPALIVE_MS = 15_000;

const hex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

const event = (name: string, data: string, id?: string): string =>
  `event: ${name}\n${id === undefined ? "" : `id: ${id}\n`}data: ${data}\n\n`;

const cookie = (req: IncomingMessage, name: string): string | undefined =>
  new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(req.headers.cookie ?? "")?.[1];

/** The /fl6/ app; POST /fl6/control/reset puts the store back to its two seed items. */
export function fl6Server(): Plugin {
  const stores = new Map<string, Store>();
  let sse = "";
  let store: Store = fresh();
  function fresh(): Store {
    return {
      rev: 1,
      items: new Map(SEED),
      itemsCacheControl: [],
      hub: hex(8),
      epoch: hex(16),
      log: [],
      wired: new Set(),
      connections: [],
      held: false,
      aborted: 0,
    };
  }
  const changed = (own: Store): void => {
    own.rev++;
    const data = JSON.stringify({
      source: "items",
      epoch: own.epoch,
      rev: own.rev,
      kinds: ["items"],
    });
    own.log.push({ event: "changed", data });
    const id = `${own.hub}:${String(own.log.length)}`;
    for (const wired of own.wired) {
      if (own.held) {
        wired.withheld++;
      } else {
        wired.res.write(event("changed", data, id));
      }
    }
  };
  const listening = (): string =>
    JSON.stringify({
      feed: 1,
      sources: [{ source: "items", epoch: store.epoch, floors: { items: 1 } }],
    });
  const json = (res: ServerResponse, body: unknown): void => {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  type Route = (req: IncomingMessage, res: ServerResponse, q: URLSearchParams) => void;
  const routes = new Map<string, Route>(
    Object.entries({
      "GET /page.html": (_req, res) => {
        res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
      },
      "GET /page.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(pageJs(sse));
      },
      "GET /stale.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(STALE_JS);
      },
      "GET /stale-worker.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(staleWorkerJs(sse));
      },
      "GET /restart.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(RESTART_JS);
      },
      "GET /restart-worker.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(restartWorkerJs(sse));
      },
      "GET /go": (_req, res) => {
        res.writeHead(302, { location: "/fl6/page.html" }).end();
      },
      "GET /broken": (_req, res) => {
        res.writeHead(500, { "content-type": "text/html" }).end("<!doctype html><p>broken</p>");
      },
      "GET /late": (_req, res) => {
        // Answers after openTabs's 5 s bound for a page.
        setTimeout(() => res.writeHead(200, { "content-type": "text/html" }).end(PAGE), 6000);
      },
      "GET /pixel.bin": (_req, res) => {
        res.writeHead(200, { "content-type": "image/png" }).end(Buffer.from(PIXEL));
      },
      "POST /api/ping": (_req, res) => {
        res.writeHead(204).end();
      },
      "GET /api/items": (req, res) => {
        store.itemsCacheControl.push(req.headers["cache-control"] ?? null);
        if (cookie(req, "fl6") !== "in") {
          res.writeHead(401, { "content-type": "application/json" }).end('{"error":"signed out"}');
          return;
        }
        const rows = [...store.items].map(([key, value]) => ({ key, value }));
        res
          .writeHead(200, {
            "content-type": "application/json",
            "feed-position": `items=${String(store.rev)};epoch="${store.epoch}"`,
          })
          .end(JSON.stringify({ rows }));
      },
      "GET /api/hang": (_req, res) => {
        // Answers its head at once and its body after 2 s: a slow endpoint.
        const own = store;
        res.writeHead(200, { "content-type": "application/json" }).write(" ");
        const end = setTimeout(() => res.end("{}"), 2000);
        res.on("close", () => {
          if (!res.writableFinished) {
            clearTimeout(end);
            own.aborted++;
          }
        });
      },
      "GET /api/reset": (req) => {
        req.socket.destroy();
      },
      "GET /api/slow": (_req, res) => {
        setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end("{}"), 500);
      },
      "GET /events": (req, res) => {
        const own = store;
        const last = req.headers["last-event-id"];
        const lastEventId = typeof last === "string" ? last : null;
        const at = lastEventId === null ? -1 : lastEventId.indexOf(":");
        const offset = Number(lastEventId?.slice(at + 1));
        const resumed =
          lastEventId?.slice(0, at) === own.hub &&
          Number.isInteger(offset) &&
          offset <= own.log.length;
        const connection: Connection = {
          id: `c${String(own.connections.length + 1)}`,
          opened: Date.now(),
          closed: null,
          lastEventId,
        };
        own.connections.push(connection);
        const wired: Wired = { connection, res, withheld: 0 };
        own.wired.add(wired);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        const hello = {
          wire: 1,
          epoch: own.hub,
          floor: "0",
          head: String(own.log.length),
          resumed,
          verdict: "",
          keepalive_ms: KEEPALIVE_MS,
          keepalive_event: "sse:keepalive",
        };
        res.write(event("sse:hello", JSON.stringify(hello)));
        res.write(event("listening", listening()));
        if (resumed) {
          own.log.slice(offset).forEach((each, i) => {
            res.write(event(each.event, each.data, `${own.hub}:${String(offset + i + 1)}`));
          });
        }
        const beat = setInterval(() => {
          if (!own.held) {
            res.write(event("sse:keepalive", ""));
          }
        }, KEEPALIVE_MS);
        res.on("close", () => {
          clearInterval(beat);
          connection.closed = Date.now();
          own.wired.delete(wired);
        });
      },
      "POST /control/hold": (_req, res) => {
        store.held = true;
        res.writeHead(204).end();
      },
      "POST /control/drop": (_req, res) => {
        const dropped = [...store.wired];
        store.held = false;
        for (const wired of dropped) {
          store.wired.delete(wired);
          wired.res.end();
        }
        json(res, {
          withheld: dropped.reduce((sum, each) => sum + each.withheld, 0),
          dropped: dropped.map((each) => each.connection.id),
        });
      },
      "GET /control/connections": (_req, res) => {
        json(res, { connections: store.connections });
      },
      "GET /control/state": (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            rev: store.rev,
            aborted: store.aborted,
            itemsCacheControl: store.itemsCacheControl,
          }),
        );
      },
      "POST /control/commit": (_req, res, q) => {
        store.items.set(q.get("key") ?? "", q.get("value") ?? "");
        changed(store);
        res.writeHead(204).end();
      },
      "POST /control/delete": (_req, res, q) => {
        store.items.delete(q.get("key") ?? "");
        changed(store);
        res.writeHead(204).end();
      },
      "POST /control/tick": (_req, res, q) => {
        // Commits on the server, since a background test page's timers run
        // late (Firefox holds them to one a second).
        const own = store;
        let left = Number(q.get("count"));
        const tick = setInterval(
          () => {
            own.items.set("tick", String(left));
            changed(own);
            if (--left <= 0) {
              clearInterval(tick);
            }
          },
          Number(q.get("every")),
        );
        res.writeHead(204).end();
      },
      "POST /control/reset": (req, res) => {
        for (const wired of store.wired) {
          wired.res.end();
        }
        store = fresh();
        stores.set(cookie(req, "fl6store") ?? "", store);
        res.writeHead(204).end();
      },
    } satisfies Record<string, Route>),
  );
  return {
    name: "fl6-server",
    configureServer(server) {
      sse = new URL(".", import.meta.resolve("@cplieger/sse/feed")).pathname
        .slice(server.config.root.length)
        .replace(/\/feed\/$/, "");
      server.middlewares.use("/fl6", (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://x");
        const route = routes.get(`${req.method ?? "GET"} ${url.pathname}`);
        if (route === undefined) {
          next();
          return;
        }
        const id = cookie(req, "fl6store") ?? "";
        store = stores.get(id) ?? fresh();
        stores.set(id, store);
        route(req, res, url.searchParams);
      });
    },
  };
}
