import { createFeed, FEED_VERSION, type FeedSink } from "@cplieger/sse/feed";

import { recordFeed, type DeliveringFeed } from "../fl6/record.js";
import { staleCursors } from "./fl6-stale.js";

// The script of fl6-server.ts's page; that file's header names its switches.

interface Row {
  readonly key: string;
  readonly value: string;
}

const params = new URLSearchParams(location.search);
const page = window as Window & {
  streamMode?: string;
  deaf?: string;
  behind?: boolean;
  listening?: Promise<void>;
  lifecycle?: string[];
  deliveredRev?: number;
  drawnRev?: number;
};
staleCursors(globalThis, () => params.has("stale") || page.behind === true);
const list = document.querySelector("[data-collection=items]");
if (list === null) {
  throw new Error("fl6: the page has no items list");
}
// A refused read shows no rows. The fetch carries the signal, so an aborted
// read rejects before it paints.
const items = {
  async read(seed, signal) {
    const answer = await fetch("/fl6/api/items", { cache: "no-store", signal });
    seed(answer.headers);
    const rows = answer.ok ? ((await answer.json()) as { rows: Row[] }).rows : [];
    list.replaceChildren(
      ...rows.map(({ key, value }) => {
        const row = document.createElement("li");
        row.dataset["key"] = key;
        row.textContent = value;
        return row;
      }),
    );
    const at = /items=(\d+)/.exec(answer.headers.get("feed-position") ?? "");
    if (at !== null) {
      page.drawnRev = Number(at[1]);
      page.dispatchEvent(new Event("fl6:rev"));
    }
  },
  clear() {
    list.replaceChildren();
  },
} satisfies FeedSink<Row>;
const lifecycle: string[] = (page.lifecycle = []);
const feed = createFeed<{ items: Row }>({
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
        : "/fl6/worker.js",
    type: "module",
    onLifecycle: (event) => {
      lifecycle.push(`${String(Math.round(performance.now()))} ms ${JSON.stringify(event)}`);
    },
  },
});
page.streamMode = feed.attachment?.mode() === "worker" ? "shared" : "tab";
// The server logs a connection before it writes the listening frame, so a
// test that awaits this reads the stream in the connection log.
page.listening = new Promise((resolve) => {
  feed.onDelivered((frame) => {
    if (frame.type === "listening") {
      resolve();
    }
  });
});
// The highest revision a changed frame brought and the one the rows show,
// with an fl6:rev event at each, so a test waits for a commit to reach a tab.
feed.onDelivered((frame) => {
  if (frame.type === "changed") {
    const { rev } = JSON.parse(frame.data) as { rev: number };
    page.deliveredRev = Math.max(page.deliveredRev ?? 0, rev);
    page.dispatchEvent(new Event("fl6:rev"));
  }
});
feed.watch("items", items);
if (!params.has("norecord")) {
  const delivering: DeliveringFeed = feed;
  recordFeed({
    onDelivered: (listener) =>
      delivering.onDelivered((frame) => {
        if (frame.type !== page.deaf) {
          listener(frame);
        }
      }),
  });
}
