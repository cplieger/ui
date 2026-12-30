/** What waits for a person, drawn and pressed. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { mountNeeds, type NeedsPageOptions } from "./page.js";
import { whatWaits } from "./state.js";
import { bench, need } from "./test-helpers/server.js";

useSystemSheet();

let host: HTMLElement;
const ends: AbortController[] = [];
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  for (const end of ends.splice(0)) {
    end.abort();
  }
  host.remove();
  vi.restoreAllMocks();
});

const entries: NeedsPageOptions["entries"] = {
  key_refused: ({ id }) => ({ text: `${id} refuses the API key.`, href: `#${id}` }),
  disk_low: () => ({ text: "The disk is nearly full.", line: "4 GB are left" }),
};
function open(b: ReturnType<typeof bench>, more: Partial<NeedsPageOptions> = {}) {
  ends.push(b.end);
  const needs = whatWaits(b.options);
  mountNeeds(host, { needs, may: { mute: true }, entries, signal: b.end.signal, ...more });
  return needs;
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const rows = (): string[] => [...host.querySelectorAll("li")].map((one) => one.textContent);
const press = async (row: string, act: string): Promise<void> => {
  await page.getByRole("button", { name: `More for ${row}` }).click();
  await page.getByRole("menuitem", { name: act }).click();
};

describe("what waits", () => {
  it("is one sentence each, with the way there, since when and more about it", async () => {
    open(bench(need("key_refused", "sonarr"), need("disk_low", "", { level: "stale" })));
    await until(() => expect(rows()).toHaveLength(2));
    await expect
      .element(page.getByRole("link", { name: "sonarr refuses the API key." }))
      .toHaveAttribute("href", "#sonarr");
    expect(rows()[1]).toContain("4 GB are left");
    expect(host.querySelectorAll("time")).toHaveLength(2);
  });

  it("shows by its name what the app has no words for, and reports it once", async () => {
    const report = vi.spyOn(globalThis, "reportError").mockImplementation(() => undefined);
    open(bench(need("constructor"), need("constructor", "2")));
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain("constructor");
    expect(report).toHaveBeenCalledOnce();
  });

  it("says so when there is nothing, and when it cannot be read", async () => {
    const b = bench();
    open(b);
    await until(() => expect(host.textContent).toContain("Nothing waits for you."));
    b.app.isAway = true;
    b.moved();
    await until(() => expect(host.textContent).toContain("cannot be read right now."));
    b.app.isAway = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await until(() => expect(host.textContent).not.toContain("cannot be read right now."));
  });

  it("is seen once for each opening, by the time of its first answer, and stays marked", async () => {
    const b = bench(need("disk_low", "", { new: true }));
    open(b);
    await until(() => expect(b.asked).toContain("POST /seen"));
    expect(b.bodies).toEqual([{ at: "2026-12-30T10:00:00Z" }]);
    b.moved();
    await until(() => expect(b.asked.filter((one) => one.startsWith("GET"))).toHaveLength(2));
    await until(() => expect(rows()[0]).toContain("New"));
    expect(b.asked.filter((one) => one === "POST /seen")).toHaveLength(1);
    open(b);
    await until(() => expect(b.asked.filter((one) => one === "POST /seen")).toHaveLength(2));
    await until(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).not.toContain("New");
  });

  it("reads further rows after the first page", async () => {
    const b = bench(need("key_refused", "a"), need("key_refused", "b"), need("key_refused", "c"));
    b.app.page = 2;
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    await page.getByRole("button", { name: /more/iu }).last().click();
    await until(() => expect(rows()).toHaveLength(3));
  });
});

describe("muting", () => {
  it("takes a row out, and the other view has it with who and until when", async () => {
    const b = bench(need("key_refused", "sonarr"), need("disk_low"));
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    await press("The disk is nearly full.", "Mute for a day");
    await until(() => expect(rows()).toHaveLength(1));
    await page.getByText("Muted", { exact: true }).click();
    await until(() => expect(rows()[0]).toContain("Muted by ada until"));
    await page.getByRole("button", { name: "Unmute The disk is nearly full." }).click();
    await until(() => expect(host.textContent).toContain("Nothing is muted."));
    await page.getByText("Waiting", { exact: true }).click();
    await until(() => expect(rows()).toHaveLength(2));
    // Neither view is an opening of its own.
    expect(b.asked.filter((one) => one === "POST /seen")).toHaveLength(1);
  });

  it("is offered for several at once, in each view what fits it, and what is muted is no news", async () => {
    open(bench(need("key_refused", "sonarr", { new: true }), need("disk_low", "", { new: true })));
    await until(() => expect(rows()).toHaveLength(2));
    const choose = async (): Promise<readonly string[]> => {
      for (const box of host.querySelectorAll<HTMLInputElement>("li input")) {
        box.click();
      }
      await until(() => expect(host.querySelector(".cp-batchbar")).not.toBeNull());
      return [...host.querySelectorAll(".cp-batchbar button")].map((one) => one.textContent);
    };
    expect((await choose()).filter((one) => /mute/iu.test(one))).toEqual([
      expect.stringContaining("Mute until something new happens"),
      expect.stringContaining("Mute for a day"),
      expect.stringContaining("Mute for a week"),
    ]);
    await page.getByRole("button", { name: /^Mute for a week/u }).click();
    await until(() => expect(host.textContent).toContain("Nothing waits for you."));
    await page.getByText("Muted", { exact: true }).click();
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows().join("")).not.toContain("New");
    expect((await choose()).filter((one) => /mute/iu.test(one))).toEqual([
      expect.stringContaining("Unmute"),
    ]);
  });

  it("keeps a row where something new has happened, and says so", async () => {
    const b = bench(need("disk_low"));
    b.app.changed = ["disk_low "];
    open(b);
    await until(() => expect(rows()).toHaveLength(1));
    await press("The disk is nearly full.", "Mute until something new happens");
    await until(() => expect(host.textContent).toContain("so it stays."));
    expect(rows()).toHaveLength(1);
  });

  it("is offered to nobody who may not", async () => {
    open(bench(need("disk_low")), { may: { mute: false } });
    await until(() => expect(rows()).toHaveLength(1));
    expect(host.querySelectorAll("li button, li input")).toHaveLength(0);
  });
});
