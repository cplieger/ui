import { describe, expect, test, vi } from "vitest";

import type { Act, Asked, From } from "../plan.ts";
import { runnerOf, type Around, type Message } from "./acts.ts";
import type { Answer, Failure } from "./calls.ts";
import type { Asking, Once, Question } from "./question.ts";

const field = (name: string): From => ({ from: "field", at: `/${name}` });
const done = (data: unknown = {}, account = "ada"): Answer => ({
  ok: true,
  status: 200,
  data,
  headers: new Headers({ "Account-Hint": `"${account}"` }),
});
const refused = (
  code: string,
  detail?: Readonly<Record<string, unknown>>,
  fields?: readonly { path: string; code: string; message: string }[],
): Failure => ({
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
    ...(fields !== undefined && { fields: [...fields] }),
  },
  headers: new Headers(),
  mayHaveRun: false,
});
const lost: Failure = { ok: false, failure: "network", status: 0, sent: true, mayHaveRun: true };

/** A page around an act, which writes down all that happens to it. */
function page(
  answers: readonly (Answer | undefined)[] = [done()],
  {
    says = true,
    reached = [],
    fills = [],
  }: {
    says?: boolean;
    reached?: readonly boolean[];
    /** What a person fills in, one try after another, before they give up. */
    fills?: readonly Readonly<Record<string, string | number | boolean>>[];
  } = {},
) {
  const reaches = [...reached];
  const life = new AbortController();
  let isLeft = false;
  const log: string[] = [];
  const messages: Message[] = [];
  const questions: Question[] = [];
  const asked: Asking[] = [];
  const once: Once[] = [];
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
        "fields.Film.key": "Key",
        "values.Way.merge": "Merge",
        "values.Way.squash": "Squash",
        "errors.taken": "Somebody has this one.",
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
    choices: () => Promise.resolve([{ value: "a", text: "A" }]),
    fillIn: async (asking) => {
      asked.push(asking);
      for (const filled of fills) {
        const why = await asking.send(filled);
        if (why === undefined) {
          return true;
        }
        log.push(`refused ${JSON.stringify(why)}`);
      }
      return false;
    },
    showOnce: (shown) => {
      log.push("once");
      once.push(shown);
      return Promise.resolve();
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
  const run = runnerOf(around);
  return { log, messages, questions, asked, once, run, leave: () => (isLeft = true) };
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
    await run({ ...hide, undo: "films.show", then }, here, { others: [hide, show] });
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

describe("a question that is filled in", () => {
  const asks = (...fields: readonly Partial<Asked>[]): Act => ({
    ...hide,
    ask: {
      title: "pages.ask.title",
      press: "pages.ask.press",
      facts: [],
      fields: fields.map((one) => ({
        name: "note",
        to: ["body", "note"],
        label: "fields.Film.note",
        kind: "text",
        needed: false,
        ...one,
      })),
    },
  });

  test("sends what was filled in at its place, and nothing for what was left empty", async () => {
    const size = { name: "size", to: ["body", "size"], kind: "number" } as const;
    const { log, asked, run } = page([done(), done()], { fills: [{ note: "Old", size: 3 }] });
    expect(await run(asks({}, size), here)).toBe(true);
    expect(asked[0]?.fields).toEqual([
      { name: "note", label: "Note", kind: "text", needed: false },
      { name: "size", label: "Note", kind: "number", needed: false },
    ]);
    expect(log).toEqual([
      'films.hide {"film_id":7,"body":{"note":"Old","size":3}} for ada',
      "fresh",
    ]);
    const other = page([done()], { fills: [{ note: "" }] });
    await other.run(asks({}), here);
    expect(other.log[0]).toBe('films.hide {"film_id":7} for ada');
  });

  test("sends a number that was chosen as a number", async () => {
    const shelf = { name: "shelf", to: ["body", "shelf"], kind: "choice", number: true } as const;
    const { log, run } = page([done()], { fills: [{ shelf: "5" }] });
    await run(asks(shelf), here);
    expect(log[0]).toBe('films.hide {"film_id":7,"body":{"shelf":5}} for ada');
    const other = page([done()], { fills: [{ shelf: "" }] });
    await other.run(asks(shelf), here);
    expect(other.log[0]).toBe('films.hide {"film_id":7} for ada');
  });

  test("stays open with the reason at its field, and takes the next try", async () => {
    const taken = [{ path: "note", code: "taken", message: "for a developer" }];
    const { log, messages, run } = page([refused("invalid_body", undefined, taken), done()], {
      fills: [{ note: "Old" }, { note: "New" }],
    });
    expect(await run(asks({}), here)).toBe(true);
    expect(log.slice(1)).toEqual([
      'refused [{"field":"note","text":"Somebody has this one."}]',
      'films.hide {"film_id":7,"body":{"note":"New"}} for ada',
      "fresh",
    ]);
    expect(messages).toEqual([]);
  });

  test("says in one sentence what no field of it can show", async () => {
    const other = [{ path: "other", code: "required", message: "for a developer" }];
    const { log, run } = page([refused("locked", { app: "Films" }, other)], {
      fills: [{ note: "Old" }],
    });
    expect(await run(asks({}), here)).toBe(false);
    expect(log.slice(1)).toEqual(['refused [{"text":"Films is locked."}]']);
  });

  test("shows what is wrong with its field, and with what it does not show", async () => {
    const two = [
      { path: "note", code: "taken", message: "for a developer" },
      { path: "film_id", code: "required", message: "for a developer" },
    ];
    const { log, run } = page([refused("locked", { app: "Films" }, two)], {
      fills: [{ note: "Old" }],
    });
    await run(asks({}), here);
    expect(log[1]).toBe(
      'refused [{"field":"note","text":"Somebody has this one."},{"text":"Films is locked."}]',
    );
  });

  test("is over where somebody was faster, or nobody knows whether it was done", async () => {
    for (const [answer, says] of [
      [refused("stale"), "say Somebody was faster."],
      [lost, 'say No answer came to "Hide". The page shows what the server has now.'],
    ] as const) {
      const { log, run } = page([answer], { fills: [{ note: "Old" }, { note: "Again" }] });
      expect(await run(asks({}), here)).toBe(false);
      expect(log.filter((line) => line.startsWith("films.hide"))).toHaveLength(1);
      expect(log.at(-1)).toBe(says);
    }
  });

  test("offers what the row says now, and has made a choice that leaves none", async () => {
    const way: Partial<Asked> = {
      name: "way",
      to: ["body", "way"],
      kind: "choice",
      needed: true,
      offer: "/ways",
      choices: [
        { value: "merge", words: "values.Way.merge" },
        { value: "squash", words: "values.Way.squash" },
      ],
    };
    const { asked, run } = page();
    await run(asks(way, { name: "sure", kind: "yes" }), { ...here, offer: { ways: ["squash"] } });
    expect(asked[0]?.fields[0]).toMatchObject({ choices: [{ value: "squash", text: "Squash" }] });
    expect(asked[0]?.start).toEqual({ way: "squash", sure: false });
    await run(asks(way), { ...here, offer: { ways: ["squash", "merge"] } });
    expect(asked[1]?.start).toEqual({});
    const none = page();
    expect(await none.run(asks(way), { ...here, offer: { ways: [] } })).toBe(false);
    expect(none.log).toEqual(["say What you have selected has no choice in common. Select fewer."]);
  });
});

describe("an act on several rows", () => {
  test("names every one of them in its question", async () => {
    const { questions, run } = page();
    const ask = { title: "pages.ask.press", press: "pages.ask.press", facts: [], fields: [] };
    await run({ ...hide, ask }, here, { titles: ["Heat", "Alien"] });
    expect(questions[0]?.facts).toEqual([{ label: "2 selected", value: "Heat, Alien" }]);
  });

  test("gives why it was refused to the one who shows it, and says nothing", async () => {
    for (const [answer, why] of [
      [refused("locked", { app: "Films" }), "Films is locked."],
      [refused("stale"), "Somebody was faster."],
      [lost, 'No answer came to "Hide". The page shows what the server has now.'],
    ] as const) {
      const { messages, run } = page([answer]);
      const refuse = vi.fn();
      expect(await run(hide, here, { own: { has: () => false, refuse } })).toBe(false);
      expect(refuse.mock.calls).toEqual([[[{ text: why }]]]);
      expect(messages).toEqual([]);
    }
  });
});

describe("what an act shows once", () => {
  test("stands there with its secret, in place of a message, before the way on", async () => {
    const { log, once, messages, run } = page([done({ key: "made-up", size: 2 })]);
    const facts = [
      { value: { from: "answer", at: "/key" }, show: "secret", label: "fields.Film.key" },
      { value: { from: "answer", at: "/size" }, show: "bytes", label: "fields.Film.size" },
    ] as const;
    const then = { words: "pages.ask.press", facts, go: { page: "films", with: {} } };
    await run({ ...hide, then }, here);
    expect(once).toEqual([
      {
        title: "Hide",
        facts: [
          { label: "Key", value: "made-up", secret: true },
          { label: "Size", value: "2\u00A0bytes", secret: false },
        ],
      },
    ]);
    expect(messages).toEqual([]);
    expect(log.slice(1)).toEqual(["once", "fresh", "go /films"]);
  });

  test("does not wait for the page, and holds nothing that is not there", async () => {
    vi.useFakeTimers();
    try {
      const { log, once, messages, run } = page([done({ key: "made-up" }), done({})], {
        reached: [false],
      });
      const key = { value: { from: "answer", at: "/key" }, show: "secret" } as const;
      const act = { ...hide, then: { words: "pages.ask.press", facts: [key] } };
      const over = run(act, here);
      await vi.advanceTimersByTimeAsync(100);
      expect(once[0]?.facts).toEqual([{ label: "", value: "made-up", secret: true }]);
      expect(log.at(-1)).toBe("wait");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await over).toBe(true);
      await run(act, here);
      expect(once).toHaveLength(1);
      expect(messages.map(({ title }) => title)).toEqual(["Hide"]);
    } finally {
      vi.useRealTimers();
    }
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
