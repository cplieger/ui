import type { IncomingMessage, ServerResponse } from "node:http";

import type { Plugin } from "vite";

// A live app in miniature for the tabs tests, under /fl6/: a page that lists
// the store's items, reads them on load and on each stream frame, and follows
// one stream, through a SharedWorker where the page has one and on its own
// otherwise. The items read refuses a request without the fl6 cookie. Each
// fl6store cookie has its own store, since every engine shares one server.

const STREAM = `
function connect(onFrame) {
  let last = null;
  const open = async () => {
    try {
      const headers = last === null ? {} : { "last-event-id": last };
      const answer = await fetch("/fl6/stream", { headers, cache: "no-store" });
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
          if (frame.id !== null) last = frame.id;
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
<body><ul data-collection="items"></ul><script src="/fl6/page.js"></script></body></html>`;

const PAGE_JS = `${STREAM}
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
  if (frame.event === "listening" || frame.event === "changed") void reread();
};
if (typeof SharedWorker === "function") {
  window.streamMode = "shared";
  const worker = new SharedWorker("/fl6/shared.js");
  worker.port.onmessage = (event) => onFrame(event.data);
  worker.port.start();
} else {
  window.streamMode = "tab";
  connect(onFrame);
}
void reread();
`;

const SHARED_JS = `${STREAM}
const ports = [];
onconnect = (event) => { ports.push(event.ports[0]); };
connect((frame) => { for (const port of ports) port.postMessage(frame); });
`;

/** The body of /fl6/pixel.bin: bytes that are no UTF-8. */
export const PIXEL: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80];

const SEED: readonly (readonly [string, string])[] = [
  ["a", "Alpha"],
  ["b", "Bravo"],
];

interface Store {
  rev: number;
  items: Map<string, string>;
  streams: Set<ServerResponse>;
  lastEventIds: (string | null)[];
  /** The cache-control header of each items read. */
  itemsCacheControl: (string | null)[];
}

function frame(event: string, rev: number): string {
  return `event: ${event}\nid: ${String(rev)}\ndata: {"rev":${String(rev)}}\n\n`;
}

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
      streams: new Set(),
      lastEventIds: [],
      itemsCacheControl: [],
    };
  }
  const changed = (): void => {
    store.rev++;
    for (const stream of store.streams) {
      stream.write(frame("changed", store.rev));
    }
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
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ rows }));
      },
      "GET /api/hang": (_req, res) => {
        // Answers its head at once and its body after 2 s: a slow endpoint.
        res.writeHead(200, { "content-type": "application/json" }).write(" ");
        setTimeout(() => res.end("{}"), 2000);
      },
      "GET /stream": (req, res) => {
        const last = req.headers["last-event-id"];
        store.lastEventIds.push(typeof last === "string" ? last : null);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(frame("listening", store.rev));
        const own = store;
        own.streams.add(res);
        req.on("close", () => own.streams.delete(res));
      },
      "GET /control/state": (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            rev: store.rev,
            lastEventIds: store.lastEventIds,
            itemsCacheControl: store.itemsCacheControl,
          }),
        );
      },
      "POST /control/commit": (_req, res, q) => {
        store.items.set(q.get("key") ?? "", q.get("value") ?? "");
        changed();
        res.writeHead(204).end();
      },
      "POST /control/delete": (_req, res, q) => {
        store.items.delete(q.get("key") ?? "");
        changed();
        res.writeHead(204).end();
      },
      "POST /control/reset": (_req, res) => {
        store.items = new Map(SEED);
        store.rev = 1;
        store.lastEventIds = [];
        store.itemsCacheControl = [];
        for (const stream of store.streams) {
          stream.end();
        }
        store.streams.clear();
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
