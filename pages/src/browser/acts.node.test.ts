import { describe, expect, test, vi } from "vitest";

import type { Act, From } from "../plan.ts";
import { runnerOf, type Around, type Message, type Question } from "./acts.ts";
import type { Answer, Failure } from "./calls.ts";

const field = (name: string): From => ({ from: "field", at: `/${name}` });
const done = (data: unknown = {}, account = "ada"): Answer => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers({ "Account-Hint": `"${account}"` }),
});
const refused = (code: string, detail?: Readonly<Record<string, unknown>>): Failure => ({
  ok: false,
  failure: "refused",
  status: 409,
  code,
  envelope: {
    code,
    message: "for a developer",
    remediation: "",
    request_id: "1",
    ...(detail !== undefined && { detail }),
  },
  headers: new Headers(),
  mayHaveRun: false,
});
const lost: Failure = { ok: false, failure: "network", status: 0, sent: true, mayHaveRun: true };

/** A page around an act, which writes down all that happens to it. */
function page(
  answers: readonly (Answer | undefined)[] = [done()],
  { says = true, reached = [] }: { says?: boolean; reached?: readonly boolean[] } = {},
) {
  const reaches = [...reached];
  const life = new AbortController();
  let isLeft = false;
  const log: string[] = [];
  const messages: Message[] = [];
  const questions: Question[] = [];
  const left = [...answers];
  const around: Around = {
    app: {
      words: {
        "acts.hide": "Hide",
        "errors.stale": "Somebody was faster.",
        "errors.locked": "{app} is locked.",
        "errors.account_mismatch": "Somebody else is signed in.",
        "fields.Film.size": "Size",
        "fields.Film.note": "Note",
        "pages.ask.title": "Hide {title}?",
        "pages.ask.press": "Hide",
        "pages.done": "{title} is hidden, {left} left",
      },
      looks: {},
      href: ({ page: name }) => (name === "nowhere" ? undefined : `/${name}`),
    },
    again: ["stale"],
    send: (call, args, account) => {
      log.push(`${call} ${JSON.stringify(args)} for ${String(account)}`);
      return Promise.resolve(left.shift());
    },
    signal: life.signal,
    page: () => ({
      fresh: () => {
        log.push("fresh");
        return Promise.resolve(reaches.shift() ?? true);
      },
      isLeft: () => isLeft,
    }),
    wait: () => {
      log.push("wait");
      return () => {
        log.push("waited");
      };
    },
    ask: (question) => {
      log.push("ask");
      questions.push(question);
      return Promise.resolve(says);
    },
    say: (message) => {
      log.push(`say ${message.title}`);
      messages.push(message);
    },
    go: (href) => {
      log.push(`go ${href}`);
    },
    copy: (text) => {
      log.push(`copy ${text}`);
      return Promise.resolve();
    },
  };
  return { log, messages, questions, run: runnerOf(around), leave: () => (isLeft = true) };
}

const here = { row: { id: 7, title: "Heat", size: 1 }, account: "ada" };
const does = { call: "films.hide", args: [{ to: ["film_id"], value: field("id") }] };
const hide: Act = { name: "films.hide", label: "acts.hide", does };

describe("an act", () => {
  test("sends its values for the account that was shown the row, then waits for the page", async () => {
    const { log, run } = page();
    await run(hide, here);
    expect(log).toEqual(['films.hide {"film_id":7} for ada', "fresh"]);
  });

  test("says what was done, with what the answer holds, and leads on", async () => {
    const { log, run } = page([done({ left: 3 })]);
    const fill = {
      title: { value: field("title"), show: "plain" },
      left: { value: { from: "answer", at: "/left" }, show: "count" },
    } as const;
    await run(
      { ...hide, then: { words: "pages.done", fill, go: { page: "films", with: {} } } },
      here,
    );
    expect(log.slice(1)).toEqual(["fresh", "say Heat is hidden, 3 left", "go /films"]);
  });

  test("is not sent twice for the same thing, but for another one it is", async () => {
    const { log, run } = page([done(), done(), done()]);
    await Promise.all([run(hide, here), run(hide, here), run(hide, { row: { id: 8 } })]);
    expect(log.filter((line) => line.startsWith("films.hide"))).toEqual([
      'films.hide {"film_id":7} for ada',
      'films.hide {"film_id":8} for undefined',
    ]);
    await run(hide, here);
    expect(log.at(-2)).toBe('films.hide {"film_id":7} for ada');
  });

  test("is at work until the page shows what came of it", async () => {
    const { log, run } = page([done(), done()]);
    const first = run(hide, here);
    // It is sent and answered, and the page is only being read again.
    await Promise.resolve();
    await run(hide, here);
    await first;
    expect(log.filter((line) => line.startsWith("films.hide"))).toHaveLength(1);
  });

  test("leads nobody away who has left the page meanwhile", async () => {
    const { log, run, leave } = page();
    const over = run({ ...hide, then: { go: { page: "films", with: {} } } }, here);
    leave();
    await over;
    expect(log).not.toContain("go /films");
  });

  test("offers to take it back, on the same thing and without a question of its own", async () => {
    const { log, messages, run } = page([done(), done()]);
    const show: Act = { ...hide, name: "films.show", does: { ...does, call: "films.show" } };
    const then = { words: "pages.done" };
    await run({ ...hide, undo: "films.show", then }, here, [hide, show]);
    await messages[0]?.undo?.();
    expect(log.at(-2)).toBe('films.show {"film_id":7} for ada');
  });
});

describe("a question", () => {
  const ask = {
    title: "pages.ask.title",
    press: "pages.ask.press",
    fill: { title: { value: field("title"), show: "plain" } },
    facts: [
      { value: { from: "read", at: "/size" }, show: "bytes", label: "fields.Film.size" },
      { value: { from: "read", at: "/note" }, show: "plain", label: "fields.Film.note" },
    ],
    fields: [],
  } as const;
  const read = { call: "films.get", args: does.args };
  const sends = {
    ...does,
    args: [...does.args, { to: ["body", "size"], value: { from: "read", at: "/size" } as const }],
  };

  test("shows what was read again, and that is sent for the account that saw the row", async () => {
    const { log, questions, run } = page([done({ size: 2 }), done()]);
    await run({ ...hide, danger: true, ask, read, does: sends }, here);
    expect(questions).toEqual([
      {
        title: "Hide Heat?",
        press: "Hide",
        danger: true,
        facts: [{ label: "Size", value: "2\u00A0bytes" }],
      },
    ]);
    expect(log).toEqual([
      'films.get {"film_id":7} for ada',
      "ask",
      'films.hide {"film_id":7,"body":{"size":2}} for ada',
      "fresh",
    ]);
  });

  test("is not asked of another person than the one who saw the row", async () => {
    const { log, questions, run } = page([done({ size: 2 }, "bob")]);
    await run({ ...hide, ask, read }, here);
    expect(questions).toEqual([]);
    expect(log.slice(1)).toEqual(["say Somebody else is signed in."]);
  });

  test("that is answered with no sends nothing", async () => {
    const { log, run } = page([], { says: false });
    await run({ ...hide, ask }, here);
    expect(log).toEqual(["ask"]);
  });

  test("is not asked where the thing cannot be read", async () => {
    const { log, run } = page([refused("locked", { app: "Films" })]);
    await run({ ...hide, ask, read }, here);
    expect(log.slice(1)).toEqual(["say Films is locked."]);
  });
});

describe("an act that failed", () => {
  test("says the sentence of its code, and nothing is read again", async () => {
    const { messages, log, run } = page([refused("locked", { app: "Films", deep: {} })]);
    await run({ ...hide, then: { words: "pages.done" } }, here);
    expect(messages).toEqual([{ kind: "danger", title: "Films is locked." }]);
    expect(log).not.toContain("fresh");
  });

  test("because somebody was faster shows what stands there now, and says so", async () => {
    const { messages, log, run } = page([refused("stale")]);
    await run(hide, here);
    expect(log.slice(1)).toEqual(["fresh", "say Somebody was faster."]);
    expect(messages[0]?.kind).toBe("warning");
  });

  test("and may have run all the same waits until the page shows what the server has", async () => {
    vi.useFakeTimers();
    try {
      for (const failure of [lost, { ...refused("locked"), mayHaveRun: true }]) {
        const { log, messages, run } = page([failure], { reached: [false, false] });
        const over = run(hide, here);
        await vi.advanceTimersByTimeAsync(10_000);
        await over;
        expect(log.slice(1)).toEqual([
          "wait",
          "fresh",
          "fresh",
          "fresh",
          "waited",
          'say No answer came to "Hide". The page shows what the server has now.',
        ]);
        expect(messages[0]?.kind).toBe("info");
      }
    } finally {
      vi.useRealTimers();
    }
  });

  test("is said to be done only once the page shows it, and is at work until then", async () => {
    vi.useFakeTimers();
    try {
      const { log, run } = page([done(), done()], { reached: [false, false] });
      const over = run({ ...hide, then: { words: "pages.done" } }, here);
      await vi.advanceTimersByTimeAsync(100);
      await run(hide, here);
      expect(log.slice(1)).toEqual(["fresh", "wait"]);
      await vi.advanceTimersByTimeAsync(10_000);
      await over;
      expect(log.slice(3, -1)).toEqual(["fresh", "fresh", "waited"]);
      expect(log.at(-1)).toMatch(/^say /u);
    } finally {
      vi.useRealTimers();
    }
  });

  test("says nothing where the person stopped it", async () => {
    const stopped: Failure = { ...lost, failure: "cancelled", sent: false, mayHaveRun: false };
    for (const answer of [stopped, undefined]) {
      const { log, run } = page([answer]);
      await run(hide, here);
      expect(log).toHaveLength(1);
    }
  });
});

describe("an act without a call", () => {
  test("copies a text, or leads to a page", async () => {
    const { log, run } = page();
    await run({ ...hide, does: { copy: "/title" } }, here);
    await run({ ...hide, does: { go: { page: "film", with: {} } } }, here);
    await run({ ...hide, does: { go: { page: "nowhere", with: {} } } }, here);
    expect(log).toEqual(["copy Heat", "go /film"]);
  });
});
