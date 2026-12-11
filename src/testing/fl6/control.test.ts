import { afterEach, beforeEach, describe, expect, test } from "vitest";

// The fixture server's half of the stream control contract (docs/testing/testing.md, "The
// server half"), read the way a feed reads the stream: fetch with SSE-Wire and Last-Event-ID.

interface Event {
  readonly event: string;
  readonly id: string | null;
  readonly data: string;
}

interface Stream {
  /** The next event, or null at the server's end of the response. */
  next(): Promise<Event | null>;
  close(): void;
}

interface Connection {
  readonly id: string;
  readonly opened: number;
  readonly closed: number | null;
  readonly lastEventId: string | null;
}

const streams: Stream[] = [];

async function open(lastEventId?: string): Promise<Stream> {
  const controller = new AbortController();
  const headers: Record<string, string> = { "SSE-Wire": "1" };
  if (lastEventId !== undefined) {
    headers["Last-Event-ID"] = lastEventId;
  }
  const answer = await fetch("/fl6/events", {
    headers,
    cache: "no-store",
    signal: controller.signal,
  });
  expect(answer.status).toBe(200);
  expect(answer.headers.get("content-type")).toBe("text/event-stream");
  const body = answer.body;
  if (body === null) {
    throw new Error("the stream has no body");
  }
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  const stream: Stream = {
    async next() {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end !== -1) {
          const raw = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const fields = new Map<string, string>();
          for (const line of raw.split("\n")) {
            const at = line.indexOf(":");
            fields.set(line.slice(0, at), line.slice(at + 1).replace(/^ /, ""));
          }
          return {
            event: fields.get("event") ?? "message",
            id: fields.get("id") ?? null,
            data: fields.get("data") ?? "",
          };
        }
        const { done, value } = await reader.read();
        if (done) {
          return null;
        }
        buffer += value;
      }
    },
    close() {
      controller.abort();
    },
  };
  streams.push(stream);
  return stream;
}

/** The events up to and including the first of `type`. */
async function until(stream: Stream, type: string): Promise<Event[]> {
  const seen: Event[] = [];
  for (;;) {
    const event = await stream.next();
    if (event === null) {
      throw new Error(`the stream ended before ${type}: ${JSON.stringify(seen)}`);
    }
    seen.push(event);
    if (event.event === type) {
      return seen;
    }
  }
}

const post = async (path: string): Promise<Response> =>
  fetch(`/fl6/control/${path}`, { method: "POST" });

const drop = async (): Promise<{ withheld: number; dropped: string[] }> =>
  (await (await post("drop")).json()) as { withheld: number; dropped: string[] };

const connections = async (): Promise<Connection[]> =>
  ((await (await fetch("/fl6/control/connections")).json()) as { connections: Connection[] })
    .connections;

beforeEach(async () => {
  document.cookie = `fl6store=${crypto.randomUUID()}; path=/`;
  document.cookie = "fl6=in; path=/";
  await post("reset");
});

afterEach(() => {
  for (const stream of streams.splice(0)) {
    stream.close();
  }
  document.cookie = "fl6=; path=/; max-age=0";
  document.cookie = "fl6store=; path=/; max-age=0";
});

describe("the fixture's stream", () => {
  test("serves each feed worker's import of the package", async () => {
    for (const worker of ["worker.js", "stale-worker.js", "restart-worker.js"]) {
      const script = await (await fetch(`/fl6/${worker}`)).text();
      const imports = [...script.matchAll(/^import "([^"]+)";$/gm)].map((m) => m[1] ?? "");
      expect(imports.some((path) => path.endsWith("/feed/worker.ts"))).toBe(true);
      for (const path of imports) {
        expect((await fetch(path)).status, path).toBe(200);
      }
    }
  });

  test("opens with the sse hello, then the feed's listening frame", async () => {
    const stream = await open();
    const [hello, listening] = [await stream.next(), await stream.next()];
    expect(hello?.event).toBe("sse:hello");
    expect(JSON.parse(hello?.data ?? "null")).toMatchObject({
      wire: 1,
      floor: "0",
      head: "0",
      resumed: false,
      keepalive_event: "sse:keepalive",
    });
    expect(listening?.event).toBe("listening");
    expect(JSON.parse(listening?.data ?? "null")).toMatchObject({
      feed: 1,
      sources: [{ source: "items", floors: { items: 1 } }],
    });
  });

  test("writes a commit as a changed frame at the hub's next cursor", async () => {
    const stream = await open();
    const hello = JSON.parse((await stream.next())?.data ?? "null") as { epoch: string };
    await post("commit?key=c&value=Charlie");
    const changed = (await until(stream, "changed")).at(-1);
    expect(changed?.id).toBe(`${hello.epoch}:1`);
    expect(JSON.parse(changed?.data ?? "null")).toMatchObject({
      source: "items",
      rev: 2,
      kinds: ["items"],
    });
  });

  test("answers a full read with the store's Feed-Position", async () => {
    const answer = await fetch("/fl6/api/items");
    expect(answer.headers.get("feed-position")).toMatch(/^items=1;epoch="[0-9a-f]{32}"$/);
  });
});

describe("hold and drop", () => {
  test("hold withholds every event; drop ends the response and counts them", async () => {
    const stream = await open();
    await until(stream, "listening");
    expect((await post("hold")).status).toBe(204);
    await post("commit?key=c&value=Charlie");
    await post("delete?key=a");
    const [id] = (await connections()).map((each) => each.id);
    expect(await drop()).toEqual({ withheld: 2, dropped: [id] });
    expect(await stream.next()).toBeNull();
    expect(await connections()).toEqual([
      { id, opened: expect.any(Number), closed: expect.any(Number), lastEventId: null },
    ]);
  });

  test("drop without a hold withholds nothing", async () => {
    const stream = await open();
    await until(stream, "listening");
    expect((await drop()).withheld).toBe(0);
    expect(await stream.next()).toBeNull();
  });

  test("drop releases the hold, so the next connection is written to", async () => {
    await until(await open(), "listening");
    await post("hold");
    await drop();
    const stream = await open();
    await until(stream, "listening");
    await post("commit?key=c&value=Charlie");
    expect((await until(stream, "changed")).at(-1)?.event).toBe("changed");
  });

  test("a reconnect with the last cursor resumes and replays what was withheld", async () => {
    const first = await open();
    await post("commit?key=c&value=Charlie");
    const cursor = (await until(first, "changed")).at(-1)?.id ?? "";
    await post("hold");
    await post("commit?key=d&value=Delta");
    await drop();
    const second = await open(cursor);
    const events = await until(second, "changed");
    expect(JSON.parse(events[0]?.data ?? "null")).toMatchObject({ resumed: true, head: "2" });
    expect(events.map((each) => each.event)).toEqual(["sse:hello", "listening", "changed"]);
    expect(events.at(-1)?.id).toBe(cursor.replace(/:1$/, ":2"));
    expect((await connections()).map((each) => each.lastEventId)).toEqual([null, cursor]);
  });

  test("a cursor from another hub epoch earns a fresh hello", async () => {
    const stream = await open("0123456789abcdef:7");
    expect(JSON.parse((await stream.next())?.data ?? "null")).toMatchObject({ resumed: false });
  });
});
