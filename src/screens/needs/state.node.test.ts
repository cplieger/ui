import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NeedRow } from "./calls.js";
import { whatWaits } from "./state.js";
import { bench, need } from "./test-helpers/server.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance"], now: new Date("2030-01-01T00:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

describe("the number in a menu", () => {
  it("is told at once and each time it is another one, new ones too", async () => {
    const b = bench(need("key_refused", "sonarr", { new: true }), need("disk_low"));
    const needs = whatWaits(b.options);
    const heard: unknown[] = [];
    needs.count((now) => heard.push(now), b.end.signal);
    await settle();
    b.moved();
    await settle();
    b.app.needs.pop();
    b.moved();
    await settle();
    expect(heard).toEqual([
      { waiting: 2, fresh: 1 },
      { waiting: 1, fresh: 1 },
    ]);
    expect(new Set(b.asked)).toEqual(new Set(["GET ?limit=1&counts=true"]));
  });

  it("stays what it was while the app does not answer", async () => {
    const b = bench(need("disk_low"));
    const heard: unknown[] = [];
    whatWaits(b.options).count((now) => heard.push(now), b.end.signal);
    await settle();
    b.app.isAway = true;
    b.moved();
    await settle();
    expect(heard).toEqual([{ waiting: 1, fresh: 0 }]);
  });
});

describe("muting", () => {
  const start = async (b: ReturnType<typeof bench>, may = true, muted = false) => {
    const needs = whatWaits(b.options);
    const told: string[] = [];
    needs.count(() => undefined, b.end.signal);
    await settle();
    const mutes = needs.mutes<NeedRow>({ may, muted, tell: (text) => told.push(text) });
    const press = (row: NeedRow, name: string) =>
      mutes
        .acts(row)
        .find((act) => act.name === name)
        ?.run();
    return { needs, told, mutes, press };
  };

  it("sends the mark that the person saw, and no time until something new happens", async () => {
    const b = bench(need("key_refused", "sonarr"));
    const { press, told } = await start(b);
    expect(await press(b.app.needs[0]!, "mute")).toBe(true);
    expect(b.bodies).toEqual([{ needs: [{ code: "key_refused", id: "sonarr", mark: "1" }] }]);
    expect(told).toEqual([]);
  });

  it("counts a day by the server's clock, however wrong the browser's is", async () => {
    const b = bench(need("disk_low"));
    const { press } = await start(b);
    vi.advanceTimersByTime(3_600_000);
    await press(b.app.needs[0]!, "day");
    expect(b.bodies[0]?.["until"]).toBe("2026-12-31T11:00:00.000Z");
    b.app.needs = [need("disk_low")];
    await press(b.app.needs[0]!, "week");
    expect(String(b.bodies[1]?.["until"])).toMatch(/^2027-01-06T1/u);
  });

  it("says what stays because something new happened there, and counts that as not done", async () => {
    const b = bench(need("a"), need("b"), need("c"));
    b.app.changed = ["a ", "b "];
    const { mutes, told, press } = await start(b);
    const mute = mutes.many.find(({ name }) => name === "mute");
    expect(await mute?.run(b.app.needs, false)).toBe(true);
    expect(told).toEqual(["Something new happened at 2 of them, so they stay."]);
    expect(await press(need("a"), "mute")).toBe(false);
    expect(told.at(-1)).toBe("Something new happened there, so it stays.");
  });

  it("says why nothing was done, and when nobody can tell", async () => {
    const b = bench(need("a"));
    const { told, press } = await start(b);
    b.app.refuses = "You may not do that.";
    expect(await press(need("a"), "mute")).toBe(false);
    b.app.isAway = true;
    expect(await press(need("a"), "mute")).toBe(false);
    expect(told).toEqual([
      "Nothing has changed. You may not do that.",
      "The app did not say whether it did that. The list shows what it has.",
    ]);
  });

  it("sends no more at once than the server takes", async () => {
    const b = bench();
    const { mutes } = await start(b);
    const rows = Array.from({ length: 1100 }, (_, i) => need("a", String(i)));
    await mutes.many[0]?.run(rows, false);
    expect(b.bodies.map(({ needs }) => (needs as unknown[]).length)).toEqual([500, 500, 100]);
  });

  it("offers for each what fits it, and nothing to somebody who may not", async () => {
    const b = bench();
    const { mutes } = await start(b);
    const muted = need("a", "", { muted_at: "2026-12-30T09:00:00Z" });
    expect(mutes.acts(need("a")).map(({ name }) => name)).toEqual(["mute", "day", "week"]);
    expect(mutes.acts(muted).map(({ name }) => name)).toEqual(["unmute"]);
    expect(mutes.many.map(({ name, closed }) => [name, closed?.(muted)])).toEqual([
      ["mute", ""],
      ["day", ""],
      ["week", ""],
    ]);
    const among = await start(bench(), true, true);
    expect(among.mutes.many.map(({ name, closed }) => [name, closed?.(muted)])).toEqual([
      ["unmute", undefined],
    ]);
    const other = await start(bench(), false);
    expect([other.mutes.acts(need("a")), other.mutes.many]).toEqual([[], []]);
  });

  it("says who has muted something and until when", async () => {
    const { needs } = await start(bench());
    const at = "2026-12-30T09:00:00Z";
    expect(needs.mutedLine(need("a"))).toBeUndefined();
    expect(needs.mutedLine(need("a", "", { muted_at: at, muted_by: "ada" }))).toBe(
      "Muted by ada until something new happens",
    );
    expect(
      needs.mutedLine(need("a", "", { muted_at: at, muted_until: "2027-01-02T09:00:00Z" })),
    ).toMatch(/^Muted until .*2/u);
  });
});
