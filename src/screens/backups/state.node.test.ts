import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Answer } from "../../core/call/call.js";
import { backups, type Backups } from "./state.js";
import { bench } from "./test-helpers/server.js";

let kept: Map<string, string>;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-30T10:00:00Z") });
  kept = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const hour = 3_600_000;

/** The page over `b`, once it has read everything. */
async function open(b: ReturnType<typeof bench>): Promise<Backups> {
  const page = backups(b.options);
  page.watch(() => undefined, b.end.signal);
  await pass();
  b.asked.length = 0;
  return page;
}
const bring = (page: Backups, agreed: readonly string[] = []) =>
  page.bring({ run: "27" }, agreed, "27 December");

describe("bringing one back", () => {
  it("waits while the app starts again, and is over once the server says so", async () => {
    const b = bench();
    const page = await open(b);
    expect(await bring(page, ["other_store"])).toBeUndefined();
    expect(b.bodies).toEqual([
      { run: "27", wish: page.known().wish?.wish, agreed: ["other_store"] },
    ]);
    b.app.isAway = true;
    await pass(30_000);
    expect(page.known()).toMatchObject({ note: undefined, isSilent: false });
    expect(page.known().wish?.title).toBe("27 December");
    b.carriedOut();
    b.app.isAway = false;
    await pass(2000);
    expect(page.known().note).toMatchObject({ of: "ending", ending: { how: "done" } });
    expect(page.known().wish).toBeUndefined();
    expect(b.readies()).toBe(1);
    await pass(hour);
    expect(b.readies()).toBe(1);
    expect(b.sent()).toEqual(["POST /restore"]);
  });

  it("is asked for once when its answer gets lost", async () => {
    const b = bench();
    const page = await open(b);
    b.next("POST /restore", () => {
      b.take(b.bodies.at(-1));
      throw new TypeError("no answer");
    });
    expect(await bring(page)).toBeUndefined();
    await pass(2000);
    b.carriedOut();
    await pass(2000);
    expect(b.sent()).toEqual(["POST /restore"]);
    expect(page.known().note).toMatchObject({ ending: { how: "done" } });
    expect(b.readies()).toBe(1);
  });

  it("is sent once more, as the same one, when it never arrived", async () => {
    const b = bench();
    const page = await open(b);
    b.loses("POST /restore");
    await bring(page);
    await pass(4000);
    expect(b.sent()).toEqual(["POST /restore", "POST /restore"]);
    expect(b.bodies[1]).toEqual(b.bodies[0]);
    b.carriedOut();
    await pass(2000);
    expect(b.readies()).toBe(1);
  });

  it("says when the server does not take it the second time either", async () => {
    const b = bench();
    const page = await open(b);
    b.loses("POST /restore");
    b.next("POST /restore", () => b.refuse("backup_folder_gone"));
    await bring(page);
    await pass(4000);
    expect(page.known().note).toMatchObject({
      ending: { how: "not_taken", refusal: { code: "backup_folder_gone" } },
    });
    expect(page.known().wish).toBeUndefined();
  });

  it("gives a refusal back to the question, and nothing is on its way", async () => {
    const b = bench();
    const page = await open(b);
    b.next("POST /restore", () => b.refuse("backup_not_agreed", { reason: "other_store" }));
    expect(await bring(page)).toEqual({
      code: "backup_not_agreed",
      message: "backup_not_agreed, said the server",
      reason: "other_store",
    });
    expect(page.known().wish).toBeUndefined();
    await pass(hour);
    expect(b.sent()).toEqual(["POST /restore"]);
  });

  it("goes on waiting for an app that stays away, and says where to look", async () => {
    const b = bench();
    const page = await open(b);
    await bring(page);
    b.app.isAway = true;
    await pass(119_000);
    expect(page.known().isSilent).toBe(false);
    await pass(4000);
    expect(page.known().isSilent).toBe(true);
    await pass(2 * hour);
    expect(page.known().wish).toBeDefined();
    expect(page.known().note).toBeUndefined();
    b.app.isAway = false;
    b.carriedOut("too_late");
    await pass(2000);
    expect(page.known().note).toMatchObject({ ending: { how: "refused", why: "too_late" } });
    expect(page.known().isSilent).toBe(false);
    expect(b.readies()).toBe(0);
  });

  it("names the file that a person has to give up", async () => {
    const b = bench();
    const page = await open(b);
    await bring(page, ["other_store"]);
    b.carriedOut("today_unreadable", "accounts");
    await pass(2000);
    expect(page.known().note).toMatchObject({
      ending: { why: "today_unreadable", file: "accounts", wish: { agreed: ["other_store"] } },
    });
  });

  it("goes on after a reload of the page", async () => {
    const b = bench();
    await bring(await open(b));
    const other = backups(b.options);
    other.watch(() => undefined, b.end.signal);
    await pass();
    expect(other.known().wish?.title).toBe("27 December");
    b.carriedOut();
    await pass(2000);
    expect(other.known().note).toMatchObject({ ending: { how: "done" } });
  });

  it("is not taken for over by a reading that began before its answer", async () => {
    const b = bench();
    const page = await open(b);
    let give: (answer: Answer) => void = () => undefined;
    b.next("GET /state", () => new Promise((ok) => (give = ok)));
    b.moved();
    await pass();
    await bring(page);
    give({ status: 200, body: b.app.state });
    await pass();
    expect(page.known().note).toBeUndefined();
    expect(page.known().wish).toBeDefined();
  });

  it("cannot be told any more once somebody has asked for another", async () => {
    const b = bench();
    const page = await open(b);
    await bring(page);
    b.app.change = { asked: "later", by: "kim", wish: "hers", run: "28" };
    await pass(2000);
    expect(page.known().note).toMatchObject({ ending: { how: "unclear" } });
    expect(b.readies()).toBe(0);
    b.carriedOut();
    await pass(2000);
    expect(b.readies()).toBe(1);
  });
});

describe("the wish of somebody else", () => {
  it("is waited for as well, and the page begins anew when it is done", async () => {
    const b = bench();
    b.app.change = { asked: "now", by: "kim", run: "28" };
    const page = await open(b);
    expect(page.known()).toMatchObject({ wish: undefined, state: { change: { by: "kim" } } });
    b.app.isAway = true;
    await pass(130_000);
    expect(page.known().isSilent).toBe(true);
    b.app.isAway = false;
    b.carriedOut();
    await pass(2000);
    expect(b.readies()).toBe(1);
    expect(b.sent()).toEqual([]);
  });

  it("that is over already says nothing new", async () => {
    const b = bench();
    b.app.change = { asked: "now", ended: "then", by: "kim", run: "28" };
    await open(b);
    await pass(hour);
    expect(b.readies()).toBe(0);
    expect(b.asked).toEqual([]);
  });

  it("is taken back by the time the server gave, letter for letter", async () => {
    const b = bench();
    const page = await open(b);
    await bring(page);
    await pass();
    const { change } = page.known().state!;
    await page.withdraw(change!.asked);
    expect(b.bodies.at(-1)).toEqual({ asked: "2026-12-30T10:00:01.123456789Z" });
  });
});

describe("making one", () => {
  it("follows the attempt until it is over, and then asks no more", async () => {
    const b = bench();
    const page = await open(b);
    await page.make();
    expect(page.known().making).toBe(true);
    b.app.attempts["a1"] = { ended: "2026-12-30T10:00:03Z", failed: "no_room" };
    await pass(2000);
    expect(page.known()).toMatchObject({
      making: false,
      note: { of: "attempt", attempt: { failed: "no_room" } },
    });
    b.asked.length = 0;
    await pass(hour);
    expect(b.asked).toEqual([]);
  });

  it("knows no more of it after the app has started again", async () => {
    const b = bench();
    const page = await open(b);
    await page.make();
    b.app.attempts = {};
    await pass(2000);
    expect(page.known()).toMatchObject({ making: false, note: { of: "attempt_gone" } });
  });

  it("reads what is there when its answer gets lost, and sends nothing again", async () => {
    const b = bench();
    const page = await open(b);
    b.loses("POST /make");
    await page.make();
    expect(page.known().note).toEqual({ of: "lost" });
    expect(b.asked).toEqual([
      "POST /make",
      "GET /state",
      "GET /runs",
      "GET /replaced",
      "GET /folders",
    ]);
  });
});

describe("the list", () => {
  it("stays as it was while the folder does not answer", async () => {
    const b = bench();
    const page = await open(b);
    b.loses("DELETE /runs/28");
    b.app.isGone = true;
    await page.remove("28");
    expect(page.known()).toMatchObject({ isGone: true, isFailed: false, note: { of: "lost" } });
    expect(page.known().runs?.runs).toHaveLength(2);
    b.app.isGone = false;
    b.app.runs = b.app.runs.slice(1);
    b.moved();
    await pass();
    expect(page.known().isGone).toBe(false);
    expect(page.known().runs?.runs).toHaveLength(1);
  });

  it("says that it could not be read when nothing has ever come", async () => {
    const b = bench();
    b.app.isAway = true;
    const page = await open(b);
    expect(page.known().isFailed).toBe(true);
    b.app.isAway = false;
    await page.refresh();
    expect(page.known().isFailed).toBe(false);
  });

  it("is read once more for news that came while it was read", async () => {
    const b = bench();
    await open(b);
    b.moved();
    b.moved();
    b.moved();
    await pass();
    expect(b.asked.filter((line) => line === "GET /runs")).toHaveLength(2);
  });

  it("asks for nothing that a person may not see", async () => {
    const b = bench({ may: { make: false, restore: false } });
    const page = backups(b.options);
    page.watch(() => undefined, b.end.signal);
    await pass();
    expect(b.asked).toEqual(["GET /state", "GET /runs"]);
  });
});
