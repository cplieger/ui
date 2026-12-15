import type { IncomingMessage, ServerResponse } from "node:http";

import type { Plugin } from "vite";

// A live app in miniature under /fl6/, its page's script fl6-page.ts. Its
// query breaks it on purpose: stale sends an older cursor, restart's feed
// worker ends on a "fl6-restart" broadcast, norecord records nothing;
// window.behind sends a tab's own stream an older cursor, and window.deaf
// names a frame type its record loses; control/greet-late?ms= has the next
// stream write its first frames that long after its head. The items read
// needs the fl6 cookie; each fl6store cookie has its own store, as engines
// share one server.

// `sse` is the package's source and `stale` fl6-stale.ts, as the dev server
// serves them.
const workerJs = (sse: string): string => `import "${sse}/feed/worker.ts";
`;

const staleWorkerJs = (
  sse: string,
  stale: string,
): string => `import { staleCursors } from "${stale}";
import "${sse}/feed/worker.ts";
staleCursors(globalThis, () => true);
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

// `script` is fl6-page.ts as the dev server serves it.
const pageHtml = (script: string): string => `<!doctype html>
<html><head><meta charset="utf-8"><title>fl6</title></head>
<body><ul data-collection="items"></ul><script type="module" src="${script}"></script></body></html>`;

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
  /** How long the next stream waits after its head to write its first frames. */
  greetLateMs: number;
  /** The /api/hang requests whose client went away before the answer ended. */
  aborted: number;
  /** The /api/hang answers not yet ended or aborted. */
  hanging: number;
  /** The `n` of each /api/slow request that reached the server. */
  slow: string[];
  /** Each waiting control answer, checked again when what it reads changes. */
  waits: Set<() => void>;
  /** The cache-control header of each items read. */
  itemsCacheControl: (string | null)[];
}

const KEEPALIVE_MS = 15_000;
/** The server's wire version, which each connection's listening frame carries. */
const WIRE = "00000000000000f6";

const hex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

const event = (name: string, data: string, id?: string): string =>
  `event: ${name}\n${id === undefined ? "" : `id: ${id}\n`}data: ${data}\n\n`;

const cookie = (req: IncomingMessage, name: string): string | undefined =>
  new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(req.headers.cookie ?? "")?.[1];

// A call, since the browser tests import this file for its constants.
const sseSource = (): URL => new URL("..", import.meta.resolve("@cplieger/sse/feed"));

/** The /fl6/ app; POST /fl6/control/reset puts the store back to its two seed items. */
export function fl6Server(): Plugin {
  const stores = new Map<string, Store>();
  let sse = "";
  let page = "";
  let stale = "";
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
      greetLateMs: 0,
      aborted: 0,
      hanging: 0,
      slow: [],
      waits: new Set(),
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
      wire: WIRE,
      sources: [{ source: "items", epoch: store.epoch, floors: { items: 1 } }],
    });
  const json = (res: ServerResponse, body: unknown): void => {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  // Answers once `ready` holds, so a test awaits what the server saw instead
  // of polling for it within a fixed time.
  const when = (
    own: Store,
    res: ServerResponse,
    ready: () => boolean,
    answer: () => void,
  ): void => {
    const check = (): void => {
      if (ready()) {
        own.waits.delete(check);
        answer();
      }
    };
    own.waits.add(check);
    res.on("close", () => own.waits.delete(check));
    check();
  };
  const woke = (own: Store): void => {
    for (const check of [...own.waits]) {
      check();
    }
  };
  type Route = (req: IncomingMessage, res: ServerResponse, q: URLSearchParams) => void;
  const routes = new Map<string, Route>(
    Object.entries({
      "GET /page.html": (_req, res) => {
        res.writeHead(200, { "content-type": "text/html" }).end(pageHtml(page));
      },
      "GET /worker.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(workerJs(sse));
      },
      "GET /stale-worker.js": (_req, res) => {
        res.writeHead(200, { "content-type": "text/javascript" }).end(staleWorkerJs(sse, stale));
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
        setTimeout(
          () => res.writeHead(200, { "content-type": "text/html" }).end(pageHtml(page)),
          6000,
        );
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
      "GET /api/hang": (_req, res, q) => {
        // Answers its head at once and its body after 2 s: a slow endpoint.
        // With ?keep the body never comes, so only the client's leaving ends it.
        const own = store;
        own.hanging++;
        res.writeHead(200, { "content-type": "application/json" }).write(" ");
        const end = q.has("keep") ? undefined : setTimeout(() => res.end("{}"), 2000);
        res.on("close", () => {
          own.hanging--;
          if (!res.writableFinished) {
            clearTimeout(end);
            own.aborted++;
          }
          woke(own);
        });
      },
      "GET /api/reset": (req) => {
        req.socket.destroy();
      },
      "GET /api/slow": (_req, res, q) => {
        store.slow.push(q.get("n") ?? "");
        woke(store);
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
        const greet = (): void => {
          res.write(event("sse:hello", JSON.stringify(hello)));
          res.write(event("listening", listening()));
          if (resumed) {
            own.log.slice(offset).forEach((each, i) => {
              res.write(event(each.event, each.data, `${own.hub}:${String(offset + i + 1)}`));
            });
          }
        };
        let greeting: ReturnType<typeof setTimeout> | undefined;
        if (own.greetLateMs > 0) {
          res.flushHeaders();
          greeting = setTimeout(greet, own.greetLateMs);
          own.greetLateMs = 0;
        } else {
          greet();
        }
        const beat = setInterval(() => {
          if (!own.held) {
            res.write(event("sse:keepalive", ""));
          }
        }, KEEPALIVE_MS);
        res.on("close", () => {
          clearTimeout(greeting);
          clearInterval(beat);
          connection.closed = Date.now();
          own.wired.delete(wired);
          woke(own);
        });
      },
      "POST /control/greet-late": (_req, res, q) => {
        store.greetLateMs = Number(q.get("ms"));
        res.writeHead(204).end();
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
      "GET /api/arrived": (_req, res, q) => {
        // Answers once the /api/slow request with this n has reached the server.
        const own = store;
        const n = q.get("n") ?? "";
        when(
          own,
          res,
          () => own.slow.includes(n),
          () => res.writeHead(204).end(),
        );
      },
      "GET /control/aborted": (_req, res) => {
        // Answers the aborted count once every /api/hang answer has ended or been aborted.
        const own = store;
        when(
          own,
          res,
          () => own.hanging === 0,
          () => {
            json(res, { aborted: own.aborted });
          },
        );
      },
      "GET /control/connections": (_req, res, q) => {
        // With ?open=n, answers once at most n streams are open.
        const own = store;
        const open = q.get("open");
        when(
          own,
          res,
          () =>
            open === null ||
            own.connections.filter((each) => each.closed === null).length <= Number(open),
          () => {
            json(res, { connections: own.connections });
          },
        );
      },
      "GET /control/state": (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            rev: store.rev,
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
    // The page imports @cplieger/sse/feed from the package's source, as its
    // worker does: a dependency found once a tab is open would reload it.
    // Vite refuses a file outside its root it has not imported yet, such as
    // the worker's import of the package from a mutation run's sandbox.
    config: (config) => ({
      optimizeDeps: { exclude: ["@cplieger/sse"] },
      server: {
        fs: { allow: [config.root ?? process.cwd(), decodeURIComponent(sseSource().pathname)] },
      },
    }),
    configureServer(server) {
      // Vite serves a file outside its root under /@fs/.
      const served = (url: URL): string =>
        url.pathname.startsWith(`${server.config.root}/`)
          ? url.pathname.slice(server.config.root.length)
          : `/@fs${url.pathname}`;
      page = served(new URL("./fl6-page.ts", import.meta.url));
      stale = served(new URL("./fl6-stale.ts", import.meta.url));
      sse = served(sseSource()).replace(/\/$/, "");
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
