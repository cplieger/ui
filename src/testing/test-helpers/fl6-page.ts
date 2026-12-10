import { createFeed, FEED_VERSION, type FeedSink } from "@cplieger/sse/feed";

import { recordFeed, type DeliveringFeed } from "../fl6/record.js";
import { staleCursors } from "./fl6-stale.js";

// The script of fl6-server.ts's page; that file's header names its switches.

interface Row {
  readonly key: string;
  readonly value: string;
}

const params = new URLSearchParams(location.search);
const page = window as Window & { streamMode?: string; deaf?: string; behind?: boolean };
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
  },
  clear() {
    list.replaceChildren();
  },
} satisfies FeedSink<Row>;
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
  },
});
page.streamMode = feed.attachment?.mode() === "worker" ? "shared" : "tab";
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
