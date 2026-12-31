import { describe, expect, test, vi } from "vitest";

import type { PagePlan, Read } from "../plan.ts";
import type { Answer, Failure } from "./calls.ts";
import { still, type Live } from "./live.ts";
import { readsOf } from "./reads.ts";

const read = (call: string, more: Partial<Read> = {}): Read => ({
  call,
  args: [],
  terms: [],
  ...more,
});
const done = (data: unknown, account = "ada"): Answer => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers({ "Account-Hint": `"${account}"` }),
});
const refused = (code: string): Failure => ({
  ok: false,
  failure: "refused",
  status: 409,
  code,
  envelope: { code, message: "", remediation: "", request_id: "1" },
  headers: new Headers(),
  mayHaveRun: false,
});

type Send = (call: string, args: Readonly<Record<string, unknown>>) => Answer | Promise<Answer>;
function open(
  data: PagePlan["data"],
  send: Send,
  pieces: PagePlan["pieces"] = {},
  live: Live = still,
) {
  const life = new AbortController();
  const sent: string[] = [];
  const changed = vi.fn();
  const moved = vi.fn();
  const reads = readsOf(
    { data, pieces },
    {
      app: { words: { "errors.locked": "It is locked." }, looks: {}, href: () => undefined },
      live,
      send: async (call, args) => {
        sent.push(`${call} ${JSON.stringify(args)}`);
        return send(call, args);
      },
      changed,
      moved,
      signal: life.signal,
    },
  );
  return { reads, sent, changed, moved, end: () => life.abort() };
}
const settled = (): Promise<void> => new Promise((over) => setTimeout(over));

describe("what a page reads", () => {
  const films = read("films.list", { terms: [{ name: "q", label: "", kind: "search" }] });

  test("is read once with its terms, and kept with the account it was given to", async () => {
    const { reads, sent } = open({ films }, () => done({ items: [1] }));
    reads.go({}, { q: "heat" });
    await settled();
    expect(sent).toEqual(['films.list {"q":"heat"}']);
    expect(reads.state("films")).toMatchObject({ is: { items: [1] }, account: "ada", more: false });
    reads.go({}, { q: "heat" });
    await settled();
    expect(sent).toHaveLength(1);
  });

  test("keeps the last rows while others are asked for, and only the newest answer counts", async () => {
    const waiting = new Map<string, (answer: Answer) => void>();
    const { reads } = open(
      { films },
      (_, { q }) => new Promise((give) => waiting.set(String(q), give)),
    );
    reads.go({}, { q: "a" });
    await settled();
    waiting.get("a")?.(done("a"));
    await settled();
    reads.go({}, { q: "ab" });
    await settled();
    reads.go({}, { q: "abc" });
    await settled();
    expect(reads.state("films")).toMatchObject({ is: "a", set: '{"q":"a"}', isWaiting: true });
    waiting.get("abc")?.(done("abc"));
    waiting.get("ab")?.(done("ab"));
    await settled();
    expect(reads.state("films").is).toBe("abc");
  });

  test("is gone at once when the page is about another thing", async () => {
    const film = read("films.get", {
      args: [{ to: ["id"], value: { from: "path", name: "id" } }],
    });
    const { reads, sent } = open({ film, films }, (call) => done(call));
    reads.go({ id: "1" }, {});
    await settled();
    reads.go({ id: "2" }, {});
    expect(reads.data()).toEqual({});
    await settled();
    expect(reads.data()).toEqual({ film: "films.get", films: "films.list" });
    expect(sent.at(-2)).toBe('films.get {"id":"2"}');
  });

  test("waits for what it takes from another answer, and is read anew when that changes", async () => {
    let id = 7;
    const cast = read("cast.list", {
      args: [{ to: ["film"], value: { from: "field", at: "/id", of: "film" } }],
    });
    const { reads, sent } = open({ cast, film: read("films.get") }, () => done({ id }));
    reads.go({}, {});
    await settled();
    expect(sent).toEqual(["films.get {}", 'cast.list {"film":7}']);
    id = 8;
    await reads.now(["film"]);
    await settled();
    expect(sent.slice(2)).toEqual(["films.get {}", 'cast.list {"film":8}']);
  });

  test("keeps what stood there when it fails, says why and since when, until it works again", async () => {
    let answer: Answer = done("first");
    const { reads } = open({ films }, () => answer);
    reads.go({}, {});
    await settled();
    answer = refused("locked");
    await reads.now();
    expect(reads.state("films")).toMatchObject({ is: "first", failed: "It is locked." });
    expect(reads.state("films").asOf).toBeTypeOf("number");
    answer = done("second");
    await reads.now();
    expect(reads.state("films")).toMatchObject({ is: "second", more: false });
    expect(reads.state("films").failed).toBeUndefined();
    expect(reads.state("films").asOf).toBeUndefined();
  });

  test("has arrived when the server answers with a refusal, and not without an answer", async () => {
    const lost: Failure = {
      ok: false,
      failure: "network",
      status: 0,
      sent: true,
      mayHaveRun: false,
    };
    let answer: Answer = done("first");
    const { reads } = open({ films }, () => answer);
    reads.go({}, {});
    await settled();
    answer = refused("locked");
    expect(await reads.now()).toBe(true);
    answer = lost;
    expect(await reads.now()).toBe(false);
    // It says something, and not yet what is so.
    answer = { ...refused("locked"), status: 503 } as Answer;
    expect(await reads.now()).toBe(false);
  });

  test("has not arrived with what was read before it was asked for", async () => {
    let end: () => void = () => undefined;
    let give: (answer: Answer) => void = () => undefined;
    // Lists that a sign-in's end stops while somebody waits for the next reading.
    const ending: Live = {
      show: (options) => {
        const first = options.read({ signal: new AbortController().signal });
        return {
          now: async () => {
            await first;
            await new Promise<void>((over) => (end = over));
            return { ok: false };
          },
          stop: () => undefined,
        };
      },
    };
    const { reads } = open({ films }, () => new Promise((over) => (give = over)), {}, ending);
    reads.go({}, {});
    const asked = reads.now();
    await settled();
    give(done("before"));
    await settled();
    end();
    expect(await asked).toBe(false);
  });

  test("says of rows that stand under another search how old they are themselves", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      let answer: Answer = done("first");
      const { reads } = open({ films }, () => answer);
      reads.go({}, { q: "a" });
      await vi.advanceTimersByTimeAsync(60_000);
      answer = refused("locked");
      reads.go({}, { q: "b" });
      await vi.advanceTimersByTimeAsync(0);
      expect(reads.state("films")).toMatchObject({ is: "first", asOf: 1_000_000 });
      // Back at the first search, they are still from then.
      reads.go({}, { q: "a" });
      await vi.advanceTimersByTimeAsync(0);
      expect(reads.state("films")).toMatchObject({ is: "first", asOf: 1_000_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  test("draws nothing more once the page has ended", async () => {
    let give: (answer: Answer) => void = () => undefined;
    const { reads, changed, end } = open({ films }, () => new Promise((over) => (give = over)));
    reads.go({}, {});
    await settled();
    end();
    give(done("late"));
    await settled();
    expect(changed).not.toHaveBeenCalled();
    expect(reads.data()).toEqual({});
  });
});

describe("one page of rows at a time", () => {
  /** Rows, two a page. A cursor is `from`, the row its page begins at. */
  const send =
    (rows: readonly number[]): Send =>
    (_, { cursor }) => {
      const from = cursor === undefined ? 0 : Number(cursor);
      return Number.isNaN(from)
        ? refused("cursor_invalid")
        : done({
            items: rows.slice(from, from + 2),
            offset: from,
            total: rows.length,
            ...(from > 0 && { prev_cursor: String(from - 2) }),
            ...(from + 2 < rows.length && { next_cursor: String(from + 2) }),
          });
    };
  const films = read("films.list", { turns: "cursor" });
  const at = async (rows: readonly number[], cursor: string) => {
    const { reads, sent, moved } = open({ films }, send(rows));
    reads.go({}, { cursor });
    await settled();
    const { is, place, set } = reads.state("films");
    return { is: (is as { items: unknown }).items, place, set, sent, moved, reads };
  };

  test("is the one that the address names", async () => {
    const { is, sent, place, set, moved } = await at([0, 1, 2, 3, 4], "2");
    expect(is).toEqual([2, 3]);
    expect(sent).toEqual(['films.list {"cursor":"2"}']);
    // Every page is of the same set.
    expect([place, set]).toEqual(["2", "{}"]);
    expect(moved).not.toHaveBeenCalled();
  });

  test("is the one before when its rows are gone, and the first when its place is", async () => {
    const before = await at([0, 1, 2, 3], "4");
    expect(before.is).toEqual([2, 3]);
    expect(before.place).toBe("2");
    expect(before.moved).toHaveBeenCalledExactlyOnceWith({ cursor: "2" });
    const { is, sent, moved, reads } = await at([0, 1, 2], "of another day");
    expect(is).toEqual([0, 1]);
    expect(moved).toHaveBeenCalledExactlyOnceWith({ cursor: null });
    // The address follows, and from then on the first page is read.
    reads.go({}, { cursor: null });
    await reads.now();
    expect(sent).toEqual([
      'films.list {"cursor":"of another day"}',
      "films.list {}",
      "films.list {}",
    ]);
  });

  test("is the first one when nothing is left, however many pages there were", async () => {
    const { is, place } = await at([], "6");
    expect(is).toEqual([]);
    expect(place).toBe("");
  });
});

describe("further rows", () => {
  /** Five rows, two a page. The cursor is the row it begins at. */
  const rows =
    (): Send =>
    (_, { cursor = 0 }) => {
      const from = Number(cursor);
      return done({
        rows: [0, 1, 2, 3, 4].slice(from, from + 2),
        ...(from + 2 < 5 && { next_cursor: from + 2 }),
      });
    };
  const list = {
    piece: "list",
    data: "films",
    as: ["rows"],
    rows: "/rows",
    key: [""],
    empty: { words: "" },
  } as const;
  const shown = (reads: ReturnType<typeof open>["reads"]): unknown =>
    (reads.state("films").is as { rows: unknown }).rows;

  test("come behind those there are, and a new reading takes as many", async () => {
    const { reads, sent } = open({ films: read("films.list") }, rows(), { list });
    reads.go({}, {});
    await settled();
    expect(reads.state("films").more).toBe(true);
    await reads.more("films");
    expect(shown(reads)).toEqual([0, 1, 2, 3]);
    await reads.more("films");
    expect(shown(reads)).toEqual([0, 1, 2, 3, 4]);
    expect(reads.state("films").more).toBe(false);
    sent.length = 0;
    await reads.now();
    expect(shown(reads)).toEqual([0, 1, 2, 3, 4]);
    expect(sent).toHaveLength(3);
  });

  test("come behind the others also where they stand deeper in the answer", async () => {
    const send: Send = (_, { cursor }) =>
      done({
        result: { rows: cursor === undefined ? [1, 2] : [3], version: "v1" },
        ...(cursor === undefined && { next_cursor: "b" }),
      });
    const deep = { ...list, rows: "/result/rows" };
    const { reads } = open({ films: read("films.list") }, send, { list: deep });
    reads.go({}, {});
    await settled();
    await reads.more("films");
    expect(reads.state("films").is).toMatchObject({ result: { rows: [1, 2, 3], version: "v1" } });
  });

  test("that did not come leave the others as they were, and can be asked for again", async () => {
    let fails = false;
    let isDown = false;
    const five = rows();
    const { reads } = open(
      { films: read("films.list") },
      (call, args) =>
        isDown || (fails && args["cursor"] !== undefined) ? refused("locked") : five(call, args),
      { list },
    );
    reads.go({}, {});
    await settled();
    fails = true;
    await expect(reads.more("films")).rejects.toThrow("It is locked.");
    expect(shown(reads)).toEqual([0, 1]);
    expect(reads.state("films")).not.toHaveProperty("failed", "It is locked.");
    isDown = true;
    await reads.now();
    const { asOf } = reads.state("films");
    expect(asOf).toBeTypeOf("number");
    await expect(reads.more("films")).rejects.toThrow("It is locked.");
    // What was old before is not new for a press.
    expect(reads.state("films")).toMatchObject({ failed: "It is locked.", asOf });
    isDown = false;
    fails = false;
    await reads.more("films");
    expect(shown(reads)).toEqual([0, 1, 2, 3]);
  });

  test("are of one version of the list: another one between two pages begins anew", async () => {
    let version = 1;
    const five = rows();
    const { reads, sent } = open(
      { films: read("films.list") },
      (call, args) => {
        const answer = five(call, args) as Extract<Answer, { ok: true }>;
        const said = {
          ...answer,
          headers: new Headers({ "List-Version": `films=${String(version)}` }),
        };
        version = 2;
        return said;
      },
      { list },
    );
    reads.go({}, {});
    await settled();
    version = 1;
    sent.length = 0;
    await reads.more("films");
    expect(sent).toHaveLength(4);
    expect(shown(reads)).toEqual([0, 1, 2, 3]);
  });

  test("come back as far as somebody had read them", async () => {
    const { reads } = open({ films: read("films.list") }, rows(), { list });
    reads.go({}, {});
    await settled();
    await reads.more("films");
    expect(reads.depths()).toEqual({ films: 2 });
    const again = open({ films: read("films.list") }, rows(), { list });
    again.reads.go({}, {}, { films: 2 });
    await settled();
    expect(shown(again.reads)).toEqual([0, 1, 2, 3]);
  });

  test("begin once more from the start where their place is gone, and only once", async () => {
    let lost = 1;
    const five = rows();
    const { reads, sent } = open(
      { films: read("films.list") },
      (call, args) => {
        if (args["cursor"] !== undefined && lost > 0) {
          lost -= 1;
          return refused("cursor_invalid");
        }
        return five(call, args);
      },
      { list },
    );
    reads.go({}, {});
    await settled();
    await reads.more("films");
    expect(shown(reads)).toEqual([0, 1, 2, 3]);
    lost = Infinity;
    sent.length = 0;
    await reads.more("films");
    expect(sent).toHaveLength(4);
    // Those of one page belong together, and the rest can be asked for again.
    expect(shown(reads)).toEqual([0, 1]);
    expect(reads.state("films").more).toBe(true);
  });
});
