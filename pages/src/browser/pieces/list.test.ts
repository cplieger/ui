// The list of two sample apps: groups, kinds of rows, a question that is
// filled in, and fields that are changed in the rows.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { useSystemSheet } from "../../../../src/system/test-helpers/css.js";
import machinesClient from "../../check/testdata/machines/client.gen.ts?raw";
import machinesApi from "../../check/testdata/machines/openapi.json";
import machinesApp from "../../check/testdata/machines/app.json";
import repositories from "../../check/testdata/machines/pages/repositories.json";
import runs from "../../check/testdata/machines/pages/runs.json";
import machinesWords from "../../check/testdata/machines/words/en.json";
import reviewsClient from "../../check/testdata/reviews/client.gen.ts?raw";
import reviewsApi from "../../check/testdata/reviews/openapi.json";
import reviewsApp from "../../check/testdata/reviews/app.json";
import needs from "../../check/testdata/reviews/pages/needs.json";
import pull from "../../check/testdata/reviews/pages/pull.json";
import reviewsWords from "../../check/testdata/reviews/words/en.json";
import type { ListPlan, Plan } from "../../plan.ts";
import type { Answer } from "../calls.ts";
import { done, opened, planOf, refused, type Args, type Sample } from "../test-helpers/sample.ts";
import { list } from "./list.ts";
import { figures, filters } from "./parts.ts";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  host.style.width = "1100px";
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});

const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });
const named = (name: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>("button, a, input, select")].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent) === name,
  )!;
describe("rows of several kinds", () => {
  const plan = planOf({
    app: reviewsApp,
    pages: { needs, pull },
    words: reviewsWords,
    api: reviewsApi,
    client: reviewsClient,
  });
  const none = { value: 0, state: "complete", as_of: null };
  const need = (kind: string, title: string, band: string, offers: readonly object[]) => ({
    item: { id: title, kind, title, number: 7, repo: "a/b", web_url: "https://example.com/7" },
    reason: { code: "pr_ready", band, fact: "", since: "2026-12-29T10:00:00Z", new: false },
    offers,
    unresolved: null,
  });
  const merge = { call: "pulls.merge", queue: false, methods: ["squash"] };
  const open = (
    items: readonly object[],
    answers: Record<string, Answer | (() => Answer)> = {},
  ) => {
    const page = opened(host, {
      plan,
      page: "needs",
      makers: { list, filters, figures },
      signal: life.signal,
      answer: (call) => {
        const own = answers[call];
        if (own !== undefined) {
          return typeof own === "function" ? own() : own;
        }
        switch (call) {
          case "needs.list":
            return done({
              items,
              total: items.length,
              counts: { broken: none, decide: none, stale: none },
              facets: null,
            });
          case "pulls.get":
            return done({ id: "x", head_sha: "0123456789abcdef", base_ref: "dev" });
          default:
            return done({});
        }
      },
    });
    page.go("/");
    return page;
  };

  test("stand in their groups, each with the acts and the way of its own kind", async () => {
    open([
      need("issue", "Leak", "stale", [{ call: "issues.close" }]),
      need("pull_request", "Fix", "decide", [merge, { call: "pulls.close" }]),
      need("alert", "Old library", "decide", []),
    ]);
    await until(() => expect(host.textContent).toContain("Leak"));
    const text = host.textContent;
    expect(text.indexOf("Your decision")).toBeLessThan(text.indexOf("Fix"));
    expect(text.indexOf("Fix")).toBeLessThan(text.lastIndexOf("Going stale"));
    expect(text.lastIndexOf("Going stale")).toBeLessThan(text.indexOf("Leak"));
    expect(named("Close Leak")).toBeDefined();
    expect(named("Merge Fix")).toBeDefined();
    expect(named("Fix").getAttribute("href")).toBe("/pull/Fix");
    expect(named("More for Old library")).toBeUndefined();
    // Under the page's title, since this list has none of its own.
    expect(
      new Set([...host.querySelectorAll(":is(h2, h3).cp-list-heading")].map((el) => el.tagName)),
    ).toEqual(new Set(["H2"]));
  });

  const press = async (page: Sample): Promise<HTMLDialogElement> => {
    await until(() => expect(named("Merge Fix")).toBeDefined());
    page.calls.length = 0;
    named("Merge Fix").click();
    await until(() => expect(document.querySelector("dialog[open] form")).not.toBeNull());
    return document.querySelector<HTMLDialogElement>("dialog[open]")!;
  };
  const choose = (dialog: HTMLElement, text: string): void => {
    [...dialog.querySelectorAll("label")].find((one) => one.textContent.trim() === text)!.click();
  };
  const submit = (dialog: HTMLElement): void => {
    dialog.querySelector<HTMLElement>("button[type=submit]")!.click();
  };

  test("ask what their offer leaves open, show what was read, and send both", async () => {
    const both = { ...merge, methods: ["squash", "rebase"] };
    const page = open([need("pull_request", "Fix", "decide", [both])]);
    const dialog = await press(page);
    expect(dialog.querySelector("h2")?.textContent).toBe("Merge “Fix”?");
    expect(dialog.querySelector("dl")?.textContent).toBe("IntodevCommit0123456");
    expect(dialog.textContent).not.toContain("Merge commit");
    // Nothing is chosen yet, so nothing is sent.
    submit(dialog);
    await until(() => expect(dialog.querySelector(".cp-field-error")).not.toBeNull());
    await until(() => expect(dialog.querySelector("[data-async-status]")).toBeNull());
    expect(page.calls.map(({ call }) => call)).toEqual(["pulls.get"]);
    choose(dialog, "Rebase");
    submit(dialog);
    await until(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect(page.calls[1]).toEqual({
      call: "pulls.merge",
      args: {
        id: "Fix",
        body: { head_sha: "0123456789abcdef", base_ref: "dev", method: "rebase" },
      },
    });
  });

  test("have a choice made that leaves none, and keep the question open when it is refused", async () => {
    const answers = [refused("conflicts"), done({})];
    const page = open([need("pull_request", "Fix", "decide", [merge])], {
      "pulls.merge": () => answers.shift()!,
    });
    const dialog = await press(page);
    submit(dialog);
    await until(() => expect(dialog.textContent).toContain("It has conflicts."));
    expect(dialog.open).toBe(true);
    submit(dialog);
    await until(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect(page.calls.filter(({ call }) => call === "pulls.merge")).toHaveLength(2);
    expect(page.messages).toEqual([]);
  });

  test("send nothing after Cancel or Escape", async () => {
    const page = open([need("pull_request", "Fix", "decide", [merge])]);
    const dialog = await press(page);
    [...dialog.querySelectorAll("button")].find((one) => one.textContent === "Cancel")!.click();
    await until(() => expect(dialog.isConnected).toBe(false));
    await press(page);
    await userEvent.keyboard("{Escape}");
    await until(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect(page.calls.map(({ call }) => call)).toEqual(["pulls.get"]);
  });
});

describe("a table that is longer than a page", () => {
  const plan = planOf({
    app: machinesApp,
    pages: { repositories, runs },
    words: machinesWords,
    api: machinesApi,
    client: machinesClient,
  });

  test("shows one page at a time, whose place stands in the address until another search", async () => {
    const all = Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      full_name: `kim/${String(i)}`,
      account: { login: "kim", state: "connected" },
      visibility: "private",
      state: "serving",
      served: true,
      default_profile: "small",
      jobs_30_days: 0,
    }));
    const { go, steps } = opened(host, {
      plan,
      page: "repositories",
      makers: { list, filters },
      signal: life.signal,
      answer: (call, { cursor = "0" }) => {
        const from = Number(cursor);
        return call === "profiles.list"
          ? done({ items: [{ name: "small" }] })
          : done({
              items: all.slice(from, from + 2),
              total: 5,
              offset: from,
              version: "v1",
              ...(from > 0 && { prev_cursor: String(from - 2) }),
              ...(from < 3 && { next_cursor: String(from + 2) }),
            });
      },
    });
    go("/repositories");
    await until(() => expect(host.textContent).toContain("1 to 2 of 5"));
    expect(host.textContent).not.toContain("Show more");
    named("Next").click();
    await until(() => expect(host.textContent).toContain("3 to 4 of 5"));
    expect(host.textContent).toContain("kim/2");
    expect(host.textContent).not.toContain("kim/0");
    expect(steps.at(-1)).toBe("to /repositories?cursor=2");
    named("Previous").click();
    await until(() => expect(host.textContent).toContain("1 to 2 of 5"));
    named("Next").click();
    await until(() => expect(host.textContent).toContain("3 to 4 of 5"));
    host.querySelector<HTMLInputElement>("fieldset input, [role=group] input")?.click();
    await until(() => expect(steps.at(-1)).not.toContain("cursor"));
  });
});

describe("fields that are changed in the rows", () => {
  const plan = planOf({
    app: machinesApp,
    pages: { repositories, runs },
    words: machinesWords,
    api: machinesApi,
    client: machinesClient,
  });
  const repository = (id: string, more: object = {}) => ({
    id,
    full_name: `kim/${id}`,
    account: { login: "kim", state: "connected" },
    visibility: "private",
    state: "serving",
    served: true,
    default_profile: "small",
    jobs_30_days: 0,
    ...more,
  });
  const profiles = [
    done({ items: [{ name: "small" }], next_cursor: "2" }),
    done({ items: [{ name: "large" }] }),
  ];
  const open = (save: (args: Args) => Answer) => {
    let version = 1;
    const items = [
      repository("a"),
      repository("b", { served: false }),
      repository("c", { visibility: "public" }),
    ];
    const page = opened(host, {
      plan,
      page: "repositories",
      makers: { list, filters },
      signal: life.signal,
      answer: (call, args) => {
        switch (call) {
          case "repositories.list":
            return done({
              items: structuredClone(items),
              total: 3,
              version: `v${String(version)}`,
            });
          case "profiles.list":
            return profiles[args["cursor"] === undefined ? 0 : 1]!;
          default: {
            const answer = save(args);
            if (answer.ok) {
              version += 1;
              const { changes } = args["body"] as { changes: { id: string }[] };
              for (const change of changes) {
                Object.assign(
                  items.find(({ id }) => id === change.id)!,
                  change,
                );
              }
            }
            return answer;
          }
        }
      },
    });
    page.go("/repositories");
    return { ...page, newer: () => (version += 1) };
  };
  const served = (name: string): HTMLInputElement =>
    host.querySelector<HTMLInputElement>(`[aria-label="Served, kim/${name}"]`)!;
  const profile = (name: string): HTMLSelectElement =>
    host.querySelector<HTMLSelectElement>(`[aria-label="Profile, kim/${name}"]`)!;
  const ready = () =>
    until(() =>
      expect([...profile("a").options].map(({ value }) => value)).toEqual(["small", "large"]),
    );

  test("offer what another call knows, all pages of it, and say why one is closed", async () => {
    open(() => done({ draining: 0 }));
    await ready();
    expect(served("c").disabled).toBe(true);
    expect(host.textContent).toContain("A public repository cannot run on your machines");
    expect(host.querySelector("[data-col=actions]")).toBeNull();
    expect(served("a").disabled).toBe(false);
  });

  test("are counted over their group as they stand, and saved together with the version they began at", async () => {
    const { calls, messages, go, newer } = open(() => done({ draining: 2 }));
    await ready();
    expect(host.textContent).toContain("2 of 3 served");
    served("b").click();
    await until(() => expect(host.textContent).toContain("3 of 3 served"));
    // What is read meanwhile is newer than what the person has seen.
    newer();
    go("/repositories?q=kim");
    await until(() =>
      expect(calls.filter(({ call }) => call === "repositories.list")).toHaveLength(2),
    );
    await userEvent.selectOptions(profile("a"), "large");
    named("Save").click();
    await until(() => expect(messages[0]?.title).toBe("Saved. 2 jobs end first."));
    expect(calls.find(({ call }) => call === "settings.repositories.save")?.args).toEqual({
      ifMatch: "v1",
      body: {
        changes: [
          { id: "b", served: true },
          { id: "a", default_profile: "large" },
        ],
      },
    });
    await until(() => expect(host.querySelector(".cp-savebar")).toBeNull());
  });

  test("are saved with the oldest version among them, also after a refusal", async () => {
    const answers = [refused("stale_version")];
    const { calls, go, newer } = open(() => answers.shift() ?? done({ draining: 0 }));
    await ready();
    const again = async (search: string): Promise<void> => {
      const n = calls.filter(({ call }) => call === "repositories.list").length;
      newer();
      go(`/repositories?q=${search}`);
      await until(() =>
        expect(calls.filter(({ call }) => call === "repositories.list").length).toBeGreaterThan(n),
      );
      await new Promise((later) => setTimeout(later, 50));
    };
    const saves = () =>
      calls
        .filter(({ call }) => call === "settings.repositories.save")
        .map(({ args }) => args["ifMatch"]);
    await userEvent.selectOptions(profile("a"), "large");
    await again("k");
    named("Save").click();
    await until(() => expect(saves()).toEqual(["v1"]));
    await until(() => expect(host.textContent).toContain("Somebody else was faster."));
    await until(() => expect(named("Save").dataset["asyncStatus"]).toBeUndefined());
    // The person has seen version 2 now. What comes after is not for them to write over.
    await userEvent.selectOptions(profile("b"), "large");
    await again("ki");
    named("Save").click();
    await until(() => expect(saves()).toEqual(["v1", "v2"]));
  });

  test("take what had not come yet when they began", async () => {
    const byOther = structuredClone(plan) as Plan;
    const page = byOther.pages.find(({ page: name }) => name === "repositories")!;
    const { edit } = page.pieces["list"] as ListPlan;
    Object.assign(page.data, { sizes: { call: "profiles.list", args: [], terms: [] } });
    Object.assign(edit!.save.does, {
      args: [
        ...("args" in edit!.save.does ? edit!.save.does.args : []),
        { to: ["body", "sizes"], value: { from: "field", at: "/n", of: "sizes" } },
      ],
    });
    let give: () => void = () => undefined;
    const wait = new Promise<void>((ok) => (give = ok));
    const sample = opened(host, {
      plan: byOther,
      page: "repositories",
      makers: { list, filters },
      signal: life.signal,
      answer: async (call) => {
        if (call === "profiles.list") {
          await wait;
          return done({ n: 3, items: [{ name: "small" }, { name: "large" }] });
        }
        return call === "repositories.list"
          ? done({ items: [repository("a")], total: 1, version: "v1" })
          : done({ draining: 0 });
      },
    });
    sample.go("/repositories");
    await until(() => expect(served("a")).not.toBeNull());
    served("a").click();
    give();
    await ready();
    named("Save").click();
    await until(() =>
      expect(
        sample.calls.find(({ call }) => call === "settings.repositories.save")?.args,
      ).toMatchObject({ ifMatch: "v1", body: { sizes: 3 } }),
    );
  });

  test("send a number that was chosen as a number", async () => {
    const byNumber = structuredClone(plan) as Plan;
    const { edit } = byNumber.pages.find(({ page }) => page === "repositories")!.pieces[
      "list"
    ] as ListPlan;
    Object.assign(edit!.fields[1]!, { number: true });
    const { calls, go } = opened(host, {
      plan: byNumber,
      page: "repositories",
      makers: { list, filters },
      signal: life.signal,
      answer: (call) => {
        switch (call) {
          case "profiles.list":
            return done({ items: [{ name: 1 }, { name: 2 }] });
          case "repositories.list":
            return done({
              items: [repository("a", { default_profile: 1 })],
              total: 1,
              version: "v1",
            });
          default:
            return done({ draining: 0 });
        }
      },
    });
    go("/repositories");
    await until(() => expect(profile("a").options).toHaveLength(2));
    await userEvent.selectOptions(profile("a"), "2");
    named("Save").click();
    await until(() =>
      expect(
        calls.find(({ call }) => call === "settings.repositories.save")?.args["body"],
      ).toMatchObject({ changes: [{ default_profile: 2 }] }),
    );
  });

  test("keep a choice while the choices are read again", async () => {
    let give: () => void = () => undefined;
    const reads: Answer[] = [
      done({ items: [{ name: "small" }, { name: "large" }] }),
      done({ items: [{ name: "small" }, { name: "large" }] }),
    ];
    const byRow = structuredClone(plan) as Plan;
    const { edit } = byRow.pages.find(({ page }) => page === "repositories")!.pieces[
      "list"
    ] as ListPlan;
    Object.assign(edit!.fields[1]!.read!, {
      args: [{ to: ["state"], value: { from: "field", at: "/state" } }],
    });
    let state = "serving";
    const page = opened(host, {
      plan: byRow,
      page: "repositories",
      makers: { list, filters },
      signal: life.signal,
      answer: async (call) => {
        if (call === "profiles.list") {
          const answer = reads.shift()!;
          if (reads.length === 0) {
            await new Promise<void>((ok) => (give = ok));
          }
          return answer;
        }
        return done({ items: [repository("a", { state })], total: 1, version: "v1" });
      },
    });
    page.go("/repositories");
    await ready();
    await userEvent.selectOptions(profile("a"), "large");
    state = "draining";
    page.go("/repositories?q=k");
    await until(() => expect(reads).toHaveLength(0));
    await new Promise((later) => setTimeout(later, 50));
    expect(profile("a").value).toBe("large");
    give();
    await new Promise((later) => setTimeout(later, 50));
    expect(profile("a").value).toBe("large");
    expect(host.querySelector(".cp-savebar")?.textContent).toContain("1");
  });

  test("keep what was changed when it is refused, with the reason at its field", async () => {
    const answers = [
      refused("invalid_body", [{ path: "changes[0].default_profile", code: "enum" }]),
    ];
    const { messages } = open(() => answers.shift() ?? done({ draining: 0 }));
    await ready();
    await userEvent.selectOptions(profile("b"), "large");
    named("Save").click();
    await until(() => expect(profile("b").getAttribute("aria-invalid")).toBe("true"));
    expect(profile("b").value).toBe("large");
    expect(messages).toEqual([]);
    named("Save").click();
    await until(() => expect(messages.map(({ title }) => title)).toEqual(["Saved."]));
  });
});
