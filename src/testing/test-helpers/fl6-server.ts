import type { IncomingMessage, ServerResponse } from "node:http";

import type { Plugin } from "vite";

// A live app in miniature for the tabs tests, under /fl6/: a page that lists
// the store's items, reads them on load and on each stream frame, records its
// deliveries with recordFeed, and follows one stream, through a SharedWorker
// where the page has one and on its own otherwise. The page's query breaks it
// on purpose: stale resumes from the first cursor, norecord records nothing,
// noread skips the reads; window.deaf set true stops the listening records.
// The items read refuses a request without the fl6 cookie. Each fl6store
// cookie has its own store, since every engine shares one server.

const STREAM = `
function connect(onFrame) {
  const stale = new URLSearchParams(self.location.search).has("stale");
  let first = null;
  let last = null;
  const open = async () => {
    try {
      const cursor = stale ? first : last;
      const headers = cursor === null ? {} : { "last-event-id": cursor };
      const answer = await fetch("/fl6/events", { headers, cache: "no-store" });
      const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        let end;
        while ((end = buffer.indexOf("\\n\\n")) !== -1) {
          const raw = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const frame = { event: "message", id: null, data: "" };
          for (const line of raw.split("\\n")) {
            const at = line.indexOf(": ");
            if (at === -1) continue;
            frame[line.slice(0, at)] = line.slice(at + 2);
          }
          if (frame.id !== null) {
            last = frame.id;
            first ??= frame.id;
          }
          onFrame(frame);
        }
      }
    } catch {}
    setTimeout(open, 50);
  };
  void open();
}
`;

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>fl6</title></head>
<body><ul data-collection="items"></ul><script type="module" src="/fl6/page.js"></script></body></html>`;

const PAGE_JS = `import { recordFeed } from "/src/testing/fl6/record.ts";
${STREAM}
const params = new URLSearchParams(location.search);
let deliver = () => {};
if (!params.has("norecord")) {
  recordFeed((listener) => {
    deliver = listener;
  });
}
const list = document.querySelector("[data-collection=items]");
async function reread() {
  const answer = await fetch("/fl6/api/items", { cache: "no-store" });
  if (!answer.ok) { list.replaceChildren(); return; }
  const { rows } = await answer.json();
  list.replaceChildren(...rows.map(({ key, value }) => {
    const row = document.createElement("li");
    row.dataset.key = key;
    row.textContent = value;
    return row;
  }));
}
const onFrame = (frame) => {
  if (frame.event !== "listening" && frame.event !== "changed") return;
  if (!(window.deaf === true && frame.event === "listening")) {
    deliver({ type: frame.event, data: frame.data, id: frame.id });
  }
  if (!params.has("noread")) void reread();
};
if (typeof SharedWorker === "function") {
  window.streamMode = "shared";
  const worker = new SharedWorker("/fl6/shared.js" + location.search);
  worker.port.onmessage = (event) => onFrame(event.data);
  worker.port.start();
} else {
  window.streamMode = "tab";
  connect(onFrame);
}
void reread();
`;

// A tab that attaches late gets the latest listening frame, as the feed's
// worker host retains it.
const SHARED_JS = `${STREAM}
const ports = [];
let listening = null;
onconnect = (event) => {
  const port = event.ports[0];
  ports.push(port);
  if (listening !== null) port.postMessage(listening);
};
connect((frame) => {
  if (frame.event === "listening") listening = frame;
  for (const port of ports) port.postMessage(frame);
});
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
        res.writeHead(200, { "content-type": "text/javascript" }).end(PAGE_JS);
      },
      "GET /shared.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(SHARED_JS);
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
