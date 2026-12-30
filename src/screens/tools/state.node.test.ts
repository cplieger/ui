/** What the tools page knows and does, whatever order the answers and news come in. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { arrive, bench, job, late, refused, tool } from "./test-helpers/server.js";
import { tools } from "./state.js";
import type { Act, Row } from "./rows.js";
import type { Tools } from "./state.js";

const lost = () => Promise.reject(new TypeError("no answer"));

function act(kept: Tools, row: string, name: string): Act {
  const found = kept
    .rows()
    ?.find((one: Row) => one.name === row)
    ?.acts.find((one) => one.name === name);
  if (found === undefined) {
    throw new Error(`no act ${name} on ${row}`);
  }
  return found;
}

/** The tools of a bench, read once by a page that watches them. */
async function open(b: ReturnType<typeof bench>): Promise<Tools> {
  const kept = tools(b.options);
  kept.watch(() => undefined, b.end.signal);
  await arrive();
  b.since();
  return kept;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a tool that others need", () => {
  it("is removed with the ones a person said yes to", async () => {
    const b = bench([tool("node", { dependents: ["eslint", "prettier"] })]);
    const kept = await open(b);
    await act(kept, "node", "remove").run();
    expect(b.questions).toEqual([
      {
        title: "Remove node?",
        text: "eslint and prettier need it and will be removed too.",
        yes: "Remove all",
        danger: true,
      },
    ]);
    expect(b.since()[0]).toBe("DELETE /node?force=eslint,prettier");
  });

  it("asks again when the server knows of one more", async () => {
    const b = bench([tool("node", { dependents: ["eslint"] })]);
    const kept = await open(b);
    b.next("DELETE /node?force=eslint", () =>
      refused(409, "tool_has_dependents", { dependents: ["eslint", "prettier"] }),
    );
    await act(kept, "node", "remove").run();
    expect(b.questions.map((q) => q.text)).toEqual([
      "eslint needs it and will be removed too.",
      "eslint and prettier need it and will be removed too.",
    ]);
    expect(b.since().slice(0, 2)).toEqual([
      "DELETE /node?force=eslint",
      "DELETE /node?force=eslint,prettier",
    ]);
  });

  it("stays when the answer is no", async () => {
    const b = bench([tool("node", { dependents: ["eslint"] })]);
    const kept = await open(b);
    b.state.yes = false;
    await act(kept, "node", "remove").run();
    await act(kept, "node", "switch").run();
    expect(b.questions).toHaveLength(2);
    expect(b.since()).toEqual([]);
  });

  it("is switched off with the names in the body", async () => {
    const b = bench([tool("node", { dependents: ["eslint"] })]);
    const kept = await open(b);
    await act(kept, "node", "switch").run();
    expect(b.bodies).toEqual([{ disabled: true, force: ["eslint"] }]);
  });

  it("says which tool the app cannot do without", async () => {
    const b = bench([tool("node", { dependents: ["git-lsp"] })]);
    const kept = await open(b);
    b.next("DELETE /node?force=git-lsp", () =>
      refused(409, "tool_essential", { tool: "node", dependent: "git-lsp" }),
    );
    await act(kept, "node", "remove").run();
    expect(b.notes.map((n) => n.text)).toEqual([
      "Remove node: git-lsp needs it, and testapp needs git-lsp.",
    ]);
  });
});

describe("an answer that never came", () => {
  it("is not repeated: the list is read again and the person told", async () => {
    const b = bench([tool("jq")]);
    const kept = await open(b);
    b.next("PATCH /jq", lost);
    b.state.inventory.tools = [tool("jq", { pin: true })];
    await act(kept, "jq", "pin").run();
    expect(b.since()).toEqual(["PATCH /jq", "GET /jobs?output=", "GET "]);
    expect(act(kept, "jq", "pin").on).toBe(true);
    expect(b.notes[0]?.text).toMatch(/no answer came\. The list shows what is true now/);
  });

  it("is not said to be shown when the list could not be read either", async () => {
    const b = bench([tool("jq")]);
    const kept = await open(b);
    b.next("PATCH /jq", lost);
    b.next("GET ", lost);
    await act(kept, "jq", "pin").run();
    expect(b.notes[0]?.text).toMatch(/could not be read either/);
  });

  it("is waited for no longer than a minute, also by a send that never ends", async () => {
    const minute = new AbortController();
    const b = bench([tool("jq")]);
    const kept = await open(b);
    const asked = vi.spyOn(AbortSignal, "timeout").mockReturnValue(minute.signal);
    b.next("PATCH /jq", () => new Promise(() => undefined));
    const press = act(kept, "jq", "pin").run();
    await arrive();
    expect(asked).toHaveBeenLastCalledWith(60_000);
    asked.mockRestore();
    minute.abort();
    await press;
    expect(b.notes[0]?.text).toMatch(/no answer came/);
  });

  it.each([[], {}, { tools: [] }, { tools: [{ name: 1 }], system: [] }, "x"])(
    "is one too when the tools read %j",
    async (body) => {
      const b = bench([tool("jq")]);
      const kept = await open(b);
      b.next("GET ", () => ({ status: 200, body }));
      await kept.refresh();
      expect(kept.failed()).toBeDefined();
      expect(kept.rows()).toHaveLength(1);
    },
  );

  it("is one too when a proxy answered in the server's place", async () => {
    const b = bench([tool("jq")]);
    const kept = await open(b);
    b.next("PATCH /jq", () => ({ status: 502, body: undefined }));
    await act(kept, "jq", "pin").run();
    expect(b.notes[0]?.text).toMatch(/no answer came/);
  });
});

describe("an update of one tool that would still wait", () => {
  const waits = { waiting_version: "1.3", waiting_until: 9e12, latest: "1.2" };

  it("takes the newest version at once, and only after a yes to that", async () => {
    const b = bench([tool("jq", waits)]);
    const kept = await open(b);
    expect(act(kept, "jq", "update").label).toBe("Update to 1.3");
    b.state.yes = false;
    await act(kept, "jq", "update").run();
    expect(b.questions[0]).toMatchObject({ title: "Update jq to 1.3 now?" });
    expect(b.since()).toEqual([]);
    b.state.yes = true;
    await act(kept, "jq", "update").run();
    expect(b.since()[0]).toBe("POST /update");
    expect(b.bodies).toEqual([{ names: ["jq"] }]);
  });

  it("asks nothing when no version waits", async () => {
    const b = bench([tool("jq", { latest: "1.2" })]);
    const kept = await open(b);
    await act(kept, "jq", "update").run();
    expect(b.questions).toEqual([]);
    expect(b.since()[0]).toBe("POST /update");
  });
});

describe("a second press", () => {
  it("does nothing until the first one is through", async () => {
    const b = bench([tool("jq")]);
    const kept = await open(b);
    const slow = late();
    b.next("POST /update", slow.answer);
    const first = kept.bar().update.run();
    expect(kept.bar().update.busy).toBe(true);
    await kept.bar().update.run();
    slow.give({ status: 202, body: { job: null } });
    await first;
    expect(kept.bar().update.busy).toBeUndefined();
    expect(b.since().filter((line) => line === "POST /update")).toHaveLength(1);
    await Promise.all([act(kept, "jq", "remove").run(), act(kept, "jq", "remove").run()]);
    expect(b.questions).toHaveLength(1);
    await kept.bar().update.run();
    expect(b.since().filter((line) => line === "POST /update")).toHaveLength(1);
  });
});

describe("a job", () => {
  it("never goes back: a late reading does not bring an ended one to life", async () => {
    const b = bench([tool("jq", { installed: false })]);
    const kept = await open(b);
    b.news({ kind: "job", job: job("1", "queued") });
    b.news({ kind: "job", job: job("1", "running") });
    b.news({ kind: "job", job: job("1", "done") });
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    await kept.refresh();
    expect(kept.bar().work).toMatchObject({ headline: "Installed jq", live: false });
    expect(kept.bar().work?.stop).toBeUndefined();
  });

  it("that waits takes neither the output nor Cancel from the one that runs", async () => {
    const b = bench();
    const kept = await open(b);
    b.news({ kind: "job", job: job("1", "queued") });
    b.news({ kind: "job", job: job("1", "running") });
    b.news({ kind: "output", id: "1", lines: ["one"] });
    b.news({ kind: "job", job: job("2", "queued", { kind: "update", names: [] }) });
    b.news({ kind: "output", id: "2", lines: ["two"] });
    await arrive();
    expect(kept.bar().work).toMatchObject({ id: "1", lines: ["one"], live: true });
    expect(kept.bar().update).toMatchObject({ closed: "It waits for its turn." });
    b.since();
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    await kept.bar().work?.stop?.run();
    expect(b.since()[0]).toBe("POST /jobs/1/cancel");
    expect(kept.bar().work).toMatchObject({
      headline: "Installing jq: being cancelled",
      live: true,
    });
    expect(kept.bar().work?.stop).toBeUndefined();
  });

  it("of an update is stopped by the button that began it", async () => {
    const b = bench();
    const kept = await open(b);
    b.state.jobs.active = job("1", "running", { kind: "update", names: [] });
    b.news({ kind: "job", job: b.state.jobs.active });
    await arrive();
    expect(kept.bar().work).toMatchObject({ headline: "Updating all tools" });
    expect(kept.bar().work?.stop).toBeUndefined();
    b.since();
    await kept.bar().update.stop?.run();
    expect(b.since()[0]).toBe("POST /jobs/1/cancel");
  });

  it("whose end was missed is not shown as running after Stop", async () => {
    const b = bench();
    const kept = await open(b);
    b.news({ kind: "job", job: job("1", "queued") });
    b.news({ kind: "job", job: job("1", "running") });
    await arrive();
    b.state.jobs = { waiting: [], recent: [job("1", "done")] };
    b.next("POST /jobs/1/cancel", () => refused(404, "not_found"));
    await kept.bar().work?.stop?.run();
    expect(kept.bar().work).toMatchObject({ headline: "Installed jq", live: false });
    expect(b.notes).toEqual([]);
  });

  it("that only asks the language servers shows nothing", async () => {
    const b = bench();
    const kept = await open(b);
    b.news({ kind: "job", job: job("1", "running", { kind: "check-servers" }) });
    await arrive();
    expect(kept.bar().work).toBeUndefined();
  });

  it("that was running before the page opened has its output read once", async () => {
    const b = bench();
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    b.next("GET /jobs?output=1", () => ({
      status: 200,
      body: { active: job("1", "running", { output_tail: ["old"] }), waiting: [], recent: [] },
    }));
    const kept = tools(b.options);
    kept.watch(() => undefined, b.end.signal);
    await arrive();
    expect(b.since()).toEqual([
      "GET /jobs?output=",
      "GET /jobs?output=1",
      "GET /catalog",
      "GET /settings",
      "GET ",
    ]);
    b.news({ kind: "output", id: "1", lines: ["new"] });
    expect(kept.bar().work?.lines).toEqual(["old", "new"]);
    expect(b.since()).toEqual([]);
  });

  it("shows a line once that was heard while its output was read", async () => {
    const b = bench();
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    const output = late();
    b.next("GET /jobs?output=1", output.answer);
    const kept = tools(b.options);
    kept.watch(() => undefined, b.end.signal);
    await arrive();
    b.news({ kind: "output", id: "1", lines: ["two", "three"] });
    output.give({
      status: 200,
      body: {
        active: job("1", "running", { output_tail: ["one", "two"] }),
        waiting: [],
        recent: [],
      },
    });
    await arrive();
    expect(kept.bar().work?.lines).toEqual(["one", "two", "three"]);
  });

  it("that ends while the tools are read causes another reading", async () => {
    const b = bench([tool("jq", { installing: true })]);
    const kept = await open(b);
    const slow = late();
    b.next("GET ", slow.answer);
    b.news({ kind: "job", job: job("1", "running") });
    await arrive();
    b.news({ kind: "job", job: job("1", "done") });
    slow.give({ status: 200, body: structuredClone(b.state.inventory) });
    b.state.inventory.tools = [tool("jq")];
    await arrive();
    expect(kept.rows()?.[0]?.state.text).toBe("Installed");
  });

  it("stopped by GitHub's limit says so once, with what helps", async () => {
    const b = bench();
    const connectGitHub = vi.fn();
    tools({ ...b.options, connectGitHub });
    const limit = { family: "github", authenticated: false };
    b.news({ kind: "job", job: job("1", "running") });
    b.news({ kind: "job", job: job("1", "failed", { rate_limit: limit }) });
    b.news({ kind: "job", job: job("1", "failed", { rate_limit: limit }) });
    expect(b.notes).toHaveLength(1);
    b.notes[0]?.act?.run();
    expect(connectGitHub).toHaveBeenCalledOnce();
  });
});

describe("a page that opens", () => {
  it("draws what is known at once, and then what changed without any news", async () => {
    const b = bench([tool("jq")]);
    const kept = await open(b);
    b.state.inventory.tools = [tool("jq", { pin: true })];
    b.state.days = 4;
    const drawn: unknown[] = [];
    kept.watch(
      () => drawn.push([act(kept, "jq", "pin").on, kept.days()]),
      new AbortController().signal,
    );
    expect(drawn).toEqual([[false, 0]]);
    await arrive();
    expect(drawn.at(-1)).toEqual([true, 4]);
  });
});

describe("a stream that comes back", () => {
  it("after a restart of the server is read once each time", async () => {
    const b = bench();
    const kept = await open(b);
    b.news({ kind: "job", job: job("1", "queued") });
    b.news({ kind: "job", job: job("1", "running") });
    await arrive();
    b.state.days = 2;
    b.since();
    b.news({ kind: "connected" });
    await arrive();
    expect(kept.bar().work).toBeUndefined();
    expect(kept.days()).toBe(2);
    b.since();
    b.news({ kind: "connected" });
    await arrive();
    expect(b.since()).toEqual(["GET /jobs?output=", "GET /catalog", "GET /settings", "GET "]);
  });

  it("reads the jobs, the running one's output and the tools when something moved, and no more", async () => {
    const b = bench();
    b.state.jobs = {
      active: job("1", "running", { output_tail: ["one"] }),
      waiting: [],
      recent: [],
    };
    const kept = await open(b);
    b.since();
    b.state.jobs = {
      active: job("1", "running", { output_tail: ["one", "two"] }),
      waiting: [],
      recent: [],
    };
    b.news({ kind: "moved" });
    await arrive();
    expect(b.since()).toEqual(["GET /jobs?output=1", "GET "]);
    expect(kept.bar().work?.lines).toEqual(["one", "two"]);
    // A refresh of the public list changes that list too.
    b.state.jobs = { waiting: [], recent: [job("1", "done", { kind: "catalog-refresh" })] };
    b.news({ kind: "moved" });
    await arrive();
    expect(b.since()).toContain("GET /catalog");
  });

  it("shows what a job prints while something moves during every reading", async () => {
    const b = bench();
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    const kept = await open(b);
    const seen: (readonly string[])[] = [];
    kept.watch(() => seen.push(kept.bar().work?.lines ?? []), b.end.signal);
    for (let i = 1; i <= 5; i++) {
      b.next("GET /jobs?output=1", () => {
        b.news({ kind: "moved" });
        return {
          status: 200,
          body: {
            active: job("1", "running", { output_tail: [`line ${String(i)}`] }),
            waiting: [],
            recent: [],
          },
        };
      });
    }
    b.news({ kind: "moved" });
    for (let i = 0; i < 5; i++) {
      await arrive();
    }
    expect([...new Set(seen.flat())]).toEqual(["line 1", "line 2", "line 3", "line 4", "line 5"]);
  });

  it("leaves the output with the job that runs, whatever a late answer says", async () => {
    const b = bench();
    const kept = await open(b);
    const slow = late();
    b.next("GET /jobs?output=", slow.answer);
    const reading = kept.refresh();
    await arrive();
    b.news({ kind: "connected" });
    b.news({ kind: "job", job: job("2", "queued") });
    b.news({ kind: "job", job: job("2", "running") });
    b.state.jobs = {
      active: job("2", "running", { output_tail: ["of two"] }),
      waiting: [],
      recent: [job("1", "done")],
    };
    slow.give({ status: 200, body: { active: job("1", "running"), waiting: [], recent: [] } });
    await reading;
    expect(kept.bar().work).toMatchObject({ id: "2", live: true, lines: ["of two"] });
  });

  it("shows the tools also while it keeps breaking off", async () => {
    const b = bench([tool("jq")]);
    const kept = tools(b.options);
    let opened = 0;
    for (let i = 0; i < 20; i++) {
      b.next("GET /jobs?output=", async () => {
        await Promise.resolve();
        opened++;
        b.news({ kind: "connected" });
        return { status: 200, body: { waiting: [], recent: [] } };
      });
    }
    let drawnAfter = 0;
    kept.watch(() => {
      if (kept.rows() !== undefined && drawnAfter === 0) {
        drawnAfter = opened;
      }
    }, b.end.signal);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(drawnAfter).toBe(1);
  });

  it("brings what was printed while it was away, whatever a late answer says", async () => {
    const b = bench();
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    const kept = await open(b);
    const slow = late();
    b.next("GET /jobs?output=1", slow.answer);
    b.news({ kind: "connected" });
    await arrive();
    b.news({ kind: "connected" });
    b.next("GET /jobs?output=1", () => ({
      status: 200,
      body: {
        active: job("1", "running", { output_tail: ["one", "two"] }),
        waiting: [],
        recent: [],
      },
    }));
    slow.give({
      status: 200,
      body: { active: job("1", "running", { output_tail: ["one"] }), waiting: [], recent: [] },
    });
    await arrive();
    expect(kept.bar().work?.lines).toEqual(["one", "two"]);
  });

  it("brings the output of a job that began meanwhile", async () => {
    const b = bench();
    const kept = await open(b);
    b.news({ kind: "job", job: job("1", "queued") });
    await arrive();
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    b.next("GET /jobs?output=1", () => ({
      status: 200,
      body: { active: job("1", "running", { output_tail: ["missed"] }), waiting: [], recent: [] },
    }));
    b.news({ kind: "connected" });
    await arrive();
    expect(kept.bar().work?.lines).toEqual(["missed"]);
  });
});

describe("without a stream", () => {
  it("reads every two seconds while a job is under way, and gets the end of its output", async () => {
    const b = bench([], false);
    const kept = await open(b);
    b.next("POST /update", () => ({
      status: 202,
      body: { job: job("1", "queued", { kind: "update", names: [] }) },
    }));
    b.state.jobs.active = job("1", "queued", { kind: "update", names: [] });
    await kept.bar().update.run();
    b.since();
    b.state.jobs = {
      waiting: [],
      recent: [job("1", "done", { kind: "update", names: [], output_tail: ["all new"] })],
    };
    await vi.advanceTimersByTimeAsync(2_000);
    expect(kept.bar().work).toMatchObject({ headline: "Updated all tools", lines: ["all new"] });
    b.since();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(b.since()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(b.since()).toContain("GET ");
  });

  it("stops reading when nobody looks any more", async () => {
    const b = bench([], false);
    const page = new AbortController();
    tools(b.options).watch(() => undefined, page.signal);
    await arrive();
    page.abort();
    b.since();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(b.since()).toEqual([]);
  });
});

describe("a reading that fails", () => {
  it("is tried again by itself, later each time", async () => {
    const b = bench([tool("jq")]);
    b.next("GET ", lost);
    b.next("GET ", lost);
    const kept = tools(b.options);
    kept.watch(() => undefined, b.end.signal);
    await arrive();
    expect(kept.failed()).toBe("The tools could not be read.");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(kept.failed()).toBeDefined();
    await vi.advanceTimersByTimeAsync(3_999);
    expect(kept.failed()).toBeDefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(kept.failed()).toBeUndefined();
    expect(kept.rows()).toHaveLength(1);
  });

  it("is not when the server has no tools, until a person asks", async () => {
    const b = bench([tool("jq")]);
    b.next("GET ", () => refused(503, "tools_unavailable"));
    const kept = tools(b.options);
    kept.watch(() => undefined, b.end.signal);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(kept.failed()).toBe("Tools are off: tools_unavailable, said the server");
    expect(b.since().filter((line) => line === "GET ")).toHaveLength(1);
    await kept.refresh();
    expect(kept.failed()).toBeUndefined();
  });

  it("goes on by itself once a page that opens finds the tools back", async () => {
    const b = bench([tool("jq")], false);
    b.next("GET ", () => refused(503, "tools_unavailable"));
    const kept = await open(b);
    kept.watch(() => undefined, b.end.signal);
    await arrive();
    b.since();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(b.since()).toContain("GET ");
  });

  it("is tried again for who begins to listen after it, and not for who has stopped", async () => {
    const b = bench([tool("jq")]);
    const kept = tools(b.options);
    b.next("GET ", lost);
    await kept.refresh();
    const heard = vi.fn();
    kept.onInventory(heard, AbortSignal.abort());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(heard).not.toHaveBeenCalled();
    kept.onInventory(heard, b.end.signal);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(heard).toHaveBeenCalledOnce();
  });

  it("is tried again for who only listens", async () => {
    const b = bench([tool("jq")]);
    const kept = tools(b.options);
    const heard: (number | undefined)[] = [];
    kept.onInventory((inventory) => heard.push(inventory?.tools.length), b.end.signal);
    b.next("GET ", lost);
    await kept.refresh();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(heard).toEqual([undefined, 1]);
  });
});

describe("the end of the sign-in", () => {
  it("drops what was read, and nothing is asked or changed after it", async () => {
    const b = bench([tool("jq")]);
    const kept = await open(b);
    const slow = late();
    b.next("GET ", slow.answer);
    const reading = kept.refresh();
    await arrive();
    b.end.abort();
    slow.give({ status: 200, body: structuredClone(b.state.inventory) });
    await reading;
    b.since();
    b.news({ kind: "connected" });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(kept.rows()).toBeUndefined();
    expect(b.since()).toEqual([]);
  });

  it("takes the job off the page, and a yes that comes after it sends nothing", async () => {
    const b = bench([tool("jq")]);
    let say: (yes: boolean) => void = () => undefined;
    const kept = tools({
      ...b.options,
      confirm: () =>
        new Promise<boolean>((resolve) => {
          say = resolve;
        }),
    });
    kept.watch(() => undefined, b.end.signal);
    await arrive();
    b.news({ kind: "job", job: job("1", "queued") });
    b.news({ kind: "job", job: job("1", "running") });
    await arrive();
    const removal = act(kept, "jq", "remove").run();
    b.since();
    b.end.abort();
    say(true);
    await removal;
    expect(kept.bar().work).toBeUndefined();
    expect(b.since()).toEqual([]);
    expect(b.notes).toEqual([]);
  });
});

describe("ensure", () => {
  it("takes a job that ended before the answer that names it", async () => {
    const b = bench();
    const kept = tools(b.options);
    b.next("POST ", () => {
      b.news({ kind: "job", job: job("1", "running") });
      b.news({ kind: "job", job: job("1", "done") });
      return { status: 202, body: { job: job("1", "queued") } };
    });
    await expect(kept.ensure("jq")).resolves.toEqual({ ok: true });
  });

  it("follows the job, with its output and the reason it failed", async () => {
    const b = bench();
    const kept = tools(b.options);
    b.next("POST ", () => ({ status: 202, body: { job: job("1", "queued") } }));
    b.state.jobs = { active: job("1", "queued"), waiting: [], recent: [] };
    const lines = vi.fn();
    const ended = kept.ensure("jq", lines);
    await arrive();
    b.news({ kind: "job", job: job("1", "running") });
    b.news({ kind: "output", id: "1", lines: ["trying"] });
    expect(lines).toHaveBeenLastCalledWith(["trying"]);
    b.news({ kind: "job", job: job("1", "failed", { error: "no such file" }) });
    await expect(ended).resolves.toEqual({ ok: false, why: "no such file" });
  });

  it("ends when the job ended while the list was read, and only that something moved was said", async () => {
    const b = bench();
    const kept = tools(b.options);
    b.next("POST ", () => ({ status: 202, body: { job: job("1", "queued") } }));
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    const slow = late();
    b.next("GET ", slow.answer);
    const ended = kept.ensure("jq");
    await arrive();
    b.state.jobs = { waiting: [], recent: [job("1", "failed", { error: "no such file" })] };
    b.news({ kind: "moved" });
    slow.give({ status: 200, body: structuredClone(b.state.inventory) });
    await expect(ended).resolves.toEqual({ ok: false, why: "no such file" });
  });

  it("ends with the reason when the tools are switched off while it waits", async () => {
    const b = bench();
    const kept = tools(b.options);
    b.next("POST ", () => ({ status: 202, body: { job: job("1", "queued") } }));
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    b.next("GET ", () => refused(503, "tools_unavailable"));
    await expect(kept.ensure("jq")).resolves.toMatchObject({
      ok: false,
      why: expect.stringContaining("Tools are off"),
    });
  });

  it("installs the entry that is there, and switches on the one that is off", async () => {
    const b = bench([tool("jq")]);
    const kept = tools(b.options);
    b.next("POST ", () => refused(409, "tool_exists"));
    b.next("POST /jq/install", () => refused(409, "tool_disabled"));
    await expect(kept.ensure("jq")).resolves.toEqual({ ok: true });
    expect(b.since().slice(0, 3)).toEqual(["POST ", "POST /jq/install", "PATCH /jq"]);
    expect(b.bodies.at(-1)).toEqual({ disabled: false });
  });

  it("after a lost answer follows the job that brings the tool", async () => {
    const b = bench([tool("jq")]);
    const kept = tools(b.options);
    b.next("POST ", lost);
    b.state.jobs = { active: job("7", "running"), waiting: [], recent: [] };
    const ended = kept.ensure("jq");
    await arrive();
    b.news({ kind: "job", job: job("7", "done") });
    await expect(ended).resolves.toEqual({ ok: true });
  });

  it("after a lost answer is not taken in by a job that removes the tool", async () => {
    const b = bench();
    const kept = tools(b.options);
    b.next("POST ", lost);
    b.state.jobs = { active: job("7", "running", { kind: "uninstall" }), waiting: [], recent: [] };
    await expect(kept.ensure("jq")).resolves.toMatchObject({ ok: false });
  });

  it("whose job went with a restart goes by what is installed", async () => {
    const b = bench();
    const kept = tools(b.options);
    b.next("POST ", () => ({ status: 202, body: { job: job("1", "queued") } }));
    b.state.jobs = { active: job("1", "running"), waiting: [], recent: [] };
    const ended = kept.ensure("jq");
    await arrive();
    b.state.jobs = { waiting: [], recent: [] };
    b.news({ kind: "connected" });
    await expect(ended).resolves.toEqual({
      ok: false,
      why: "The install was interrupted. Try again.",
    });
  });
});

describe("the days a version waits", () => {
  it("are the last ones that were asked for, however the answers come", async () => {
    const b = bench();
    const kept = await open(b);
    const slow = late();
    b.next("PUT /settings", slow.answer);
    const first = kept.saveDays(4);
    const second = kept.saveDays(5);
    await arrive();
    slow.give({ status: 200, body: { min_release_age_days: 4 } });
    await Promise.all([first, second]);
    expect(b.bodies).toEqual([{ min_release_age_days: 4 }, { min_release_age_days: 5 }]);
    expect(kept.days()).toBe(5);
  });

  it("are not put back by a reading that began before they were saved", async () => {
    const b = bench();
    const kept = await open(b);
    const slow = late();
    b.next("GET /settings", slow.answer);
    const reading = kept.refresh();
    await arrive();
    await kept.saveDays(9);
    slow.give({ status: 200, body: { min_release_age_days: 3 } });
    await reading;
    expect(kept.days()).toBe(9);
  });

  it("are read again by themselves when their reading failed", async () => {
    const b = bench();
    b.next("GET /settings", lost);
    b.state.days = 5;
    const kept = tools(b.options);
    kept.watch(() => undefined, b.end.signal);
    await arrive();
    expect(kept.days()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(kept.days()).toBe(5);
  });

  it("are saved when the server has them after a lost answer", async () => {
    const b = bench();
    const kept = await open(b);
    b.next("PUT /settings", lost);
    b.state.days = 3;
    await expect(kept.saveDays(3)).resolves.toEqual({ saved: true });
    expect(kept.days()).toBe(3);
  });

  it("are not when it has the old ones, or somebody else's", async () => {
    const b = bench();
    const kept = await open(b);
    b.next("PUT /settings", lost);
    await expect(kept.saveDays(3)).resolves.toMatchObject({ saved: false });
    b.next("PUT /settings", lost);
    b.state.days = 9;
    await expect(kept.saveDays(3)).resolves.toMatchObject({ saved: false, now: 9 });
  });
});

describe("the search", () => {
  const hit = (name: string, source: string) => ({ name, source });

  it("waits for a pause in the typing, and drops a slow answer to an older text", async () => {
    const b = bench();
    const box = tools(b.options).search(() => undefined, b.end.signal);
    const slow = late();
    b.next("GET /search?q=ri", slow.answer);
    box.ask("r");
    box.ask("ri");
    await vi.advanceTimersByTimeAsync(199);
    expect(b.since()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    b.state.found.results = [hit("ripgrep", "aqua:x")];
    box.ask("rip", true);
    await arrive();
    slow.give({ status: 200, body: { results: [], apt_available: true, truncated: false } });
    await arrive();
    expect(b.since()).toEqual(["GET /search?q=ri", "GET /search?q=rip"]);
    expect(box.found()).toMatchObject({ line: "1 found", failed: false });
  });

  it("keeps a name of two sources apart and sends the source of a Debian package alone", async () => {
    const b = bench();
    const box = tools(b.options).search(() => undefined, b.end.signal);
    b.state.found.results = [hit("jq", "aqua:jqlang/jq"), hit("jq", "apt:jq")];
    box.ask("jq", true);
    await arrive();
    const hits = box.found().hits ?? [];
    expect(new Set(hits.map((one) => one.key)).size).toBe(2);
    await expect(hits[0]?.install()).resolves.toBe(true);
    await expect(hits[1]?.install()).resolves.toBe(true);
    expect(b.bodies).toEqual([{ name: "jq" }, { name: "jq", source: "apt:jq" }]);
    expect(box.found().hits?.map((one) => one.queued)).toEqual([true, true]);
  });

  it("offers an install again that was refused", async () => {
    const b = bench();
    const box = tools(b.options).search(() => undefined, b.end.signal);
    b.state.found.results = [hit("jq", "aqua:jqlang/jq")];
    box.ask("jq", true);
    await arrive();
    b.next("POST ", () => refused(503, "tool_queue_full"));
    await expect(box.found().hits?.[0]?.install()).resolves.toBe(false);
    expect(box.found().hits?.[0]?.queued).toBe(false);
    expect(b.notes[0]?.text).toBe("Install jq: tool_queue_full, said the server");
  });

  it("asks once for an install, also when it searches again before the answer", async () => {
    const b = bench();
    const box = tools(b.options).search(() => undefined, b.end.signal);
    b.state.found.results = [hit("jq", "aqua:jqlang/jq")];
    box.ask("jq", true);
    await arrive();
    const slow = late();
    b.next("POST ", slow.answer);
    const first = box.found().hits?.[0]?.install();
    box.ask("jq", true);
    await arrive();
    expect(box.found().hits?.[0]?.queued).toBe(true);
    await box.found().hits?.[0]?.install();
    slow.give({ status: 202, body: { job: null } });
    await first;
    expect(b.since().filter((line) => line === "POST ")).toHaveLength(1);
  });

  it("asks for what cannot be installed only when a person wants to see it", async () => {
    const b = bench();
    const box = tools(b.options).search(() => undefined, b.end.signal);
    b.state.found.results = [
      hit("jq", "aqua:jqlang/jq"),
      { ...hit("brew", "aqua:brew"), unavailable: true, reason: "There is no build for ARM." },
    ];
    box.ask("r", true);
    await arrive();
    expect(b.since()).toEqual(["GET /search?q=r"]);
    box.withUnavailable(true);
    await arrive();
    expect(b.since()).toEqual(["GET /search?q=r&unavailable=true"]);
    expect(box.found().hits?.map(({ not }) => not)).toEqual([
      undefined,
      "There is no build for ARM.",
    ]);
    box.withUnavailable(false);
    expect(box.found().hits?.map(({ name }) => name)).toEqual(["jq"]);
    await arrive();
    expect(b.since()).toEqual(["GET /search?q=r"]);
  });

  it("says why there is nothing", async () => {
    const b = bench();
    const box = tools(b.options).search(() => undefined, b.end.signal);
    const line = async (text: string): Promise<string> => {
      box.ask(text, true);
      await arrive();
      const { line: said, note } = box.found();
      return `${said} ${note}`.trim();
    };
    expect(await line("")).toBe("Everything recommended is installed. Search by name.");
    expect(await line("x")).toMatch(/^No tool matches\. .*in a shell of testapp/);
    Object.assign(b.state.found, { apt_available: false, apt_state: "indexing" });
    expect(await line("x")).toMatch(/^No tool of the list matches\. .*still being read/);
    b.next("GET /search?q=x", lost);
    expect(await line("x")).toBe("The search failed. Try again.");
    b.state.found = {
      results: [hit("a", "npm:a")],
      apt_available: true,
      truncated: true,
      matched: 40,
    };
    expect(await line("a")).toBe("1 of 40 shown. Type more to see the rest.");
  });
});
