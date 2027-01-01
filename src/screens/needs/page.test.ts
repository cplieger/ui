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
function open(b: ReturnType<typeof bench>, more: Partial<NeedsPageOptions> = {}): void {
  ends.push(b.end);
  const needs = whatWaits(b.options);
  mountNeeds(host, { needs, may: { mute: true }, entries, signal: b.end.signal, ...more });
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const rows = (): string[] => [...host.querySelectorAll("li")].map((one) => one.textContent);
const press = async (row: string, act: string): Promise<void> => {
  await page.getByRole("button", { name: `More for ${row}` }).click();
  await page.getByRole("menuitem", { name: act }).click();
};

describe("what waits", () => {
  it("is one sentence each, with the way there, since when and more about it", async () => {
    open(bench(need("key_refused", "sonarr"), need("disk_low", "", { kind: "warning" })));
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

  it("is read by itself without keeping a sign-in alive, and for a person as their own act", async () => {
    const b = bench(need("disk_low"));
    open(b);
    await until(() => expect(rows()).toHaveLength(1));
    expect(b.quiet).toEqual([]);
    b.asked.length = 0;
    b.moved();
    await until(() => expect(b.asked).toHaveLength(1));
    expect(b.quiet).toEqual(b.asked);
    await page.getByText("Muted", { exact: true }).click();
    await until(() => expect(b.asked).toHaveLength(2));
    expect(b.quiet).toHaveLength(1);
  });

  it("is not seen while the person still waits for it, though the muted ones have come", async () => {
    const b = bench(
      need("disk_low", "", { new: true }),
      need("key_refused", "", { muted_at: "x" }),
    );
    const answers: (() => void)[] = [];
    b.app.before = ({ method }) =>
      method === "GET" ? new Promise((over) => answers.push(over)) : Promise.resolve();
    open(b);
    await page.getByText("Muted", { exact: true }).click();
    await until(() => expect(answers).toHaveLength(1));
    answers[0]?.();
    await until(() => expect(answers).toHaveLength(2));
    await page.getByText("Waiting", { exact: true }).click();
    answers[1]?.();
    await until(() => expect(answers).toHaveLength(3));
    expect(b.asked).not.toContain("POST /seen");
    expect(rows()).toHaveLength(0);
    answers[2]?.();
    await until(() => expect(b.asked).toContain("POST /seen"));
    expect(rows()).toHaveLength(1);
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

  it("says that it can be older, where the app had only just started when it saw it", async () => {
    const seen = { since: new Date(Date.now() - 3 * 3_600_000).toISOString() };
    open(
      bench(need("disk_low", "1", { ...seen, since_at_least: true }), need("disk_low", "2", seen)),
    );
    await until(() => expect(rows()).toHaveLength(2));
    await until(() => expect(rows()[0]).toContain("3h ago"));
    const besideTime = [...host.querySelectorAll("time")].map((time) => {
      const fact = time.parentElement?.cloneNode(true) as Element;
      fact.querySelector("time")?.remove();
      return fact.textContent;
    });
    expect(besideTime).toEqual([" or earlier", ""]);
  });

  it("says what each is", async () => {
    const kinds = ["problem", "decision", "warning", "new_kind"];
    open(bench(...kinds.map((kind, i) => need("disk_low", String(i), { kind }))));
    await until(() => expect(rows()).toHaveLength(4));
    const states = [...host.querySelectorAll("li")].map(
      (row) => row.querySelector(".cp-state")?.textContent,
    );
    expect(states).toEqual(["Problem", "To decide", "Warning", "new_kind"]);
  });

  it("shows that it reads until the first answer has come", async () => {
    const b = bench(need("disk_low"));
    let answer: () => void = () => undefined;
    b.app.before = () => new Promise((over) => (answer = over));
    open(b);
    await until(() => expect(host.querySelector(".cp-skeleton")).not.toBeNull());
    b.app.before = () => Promise.resolve();
    answer();
    await until(() => expect(rows()[0]).toContain("nearly full"));
  });

  it("marks what is new behind its first page before the server hears that it was seen", async () => {
    const b = bench(need("key_refused", "a"), need("key_refused", "b", { new: true }));
    b.app.page = 1;
    open(b);
    await until(() => expect(rows()).toHaveLength(1));
    await until(() => expect(b.asked).toContain("POST /seen"));
    await page.getByRole("button", { name: /more/iu }).last().click();
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[1]).toContain("New");
  });

  it("says it again, by the same time, when the server did not hear that it was seen", async () => {
    const b = bench(need("disk_low"));
    b.app.before = ({ path }) =>
      path === "/seen" && b.bodies.length === 1
        ? Promise.reject(new TypeError("no answer"))
        : Promise.resolve();
    open(b);
    await until(() => expect(b.bodies).toHaveLength(1));
    b.app.at = "2026-12-30T11:00:00Z";
    b.moved();
    await until(() => expect(b.bodies).toHaveLength(2));
    expect(b.bodies[1]).toEqual({ at: "2026-12-30T10:00:00Z" });
    b.moved();
    await until(() => expect(b.asked.filter((one) => one.startsWith("GET"))).toHaveLength(3));
    expect(b.bodies).toHaveLength(2);
  });

  it("is gone with the person who was signed in", async () => {
    const b = bench(need("disk_low"));
    open(b, { signal: new AbortController().signal });
    await until(() => expect(rows()).toHaveLength(1));
    b.end.abort();
    expect(host.childElementCount).toBe(0);
  });

  it("keeps all pages that are open, each row once, whatever moves", async () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const b = bench(...ids.map((id) => need("key_refused", id)));
    b.app.page = 2;
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    // One came in front, and nobody has told the page.
    b.app.needs.unshift(need("disk_low"));
    await page.getByRole("button", { name: /more/iu }).last().click();
    await until(() => expect(rows()).toHaveLength(4));
    b.app.needs.splice(1, 1);
    b.moved();
    // What is new to a list that somebody reads waits for a press.
    await page.getByRole("button", { name: "Show", exact: true }).click();
    await until(() => expect(rows().join(" ")).toContain("d refuses"));
    // The one that is gone may still fade.
    await until(() => expect(rows()).toHaveLength(4));
    expect(rows().join(" ")).not.toContain("a refuses");
    expect(host.textContent).not.toContain("same key");
  });

  it("shows no muted row again when further rows are asked for right after", async () => {
    const b = bench(...["a", "b", "c", "d"].map((id) => need("key_refused", id)));
    b.app.page = 2;
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    let answer: () => void = () => undefined;
    b.app.before = ({ method }) =>
      method === "GET" ? new Promise((over) => (answer = over)) : Promise.resolve();
    await press("a refuses the API key.", "Mute for a day");
    await page.getByRole("button", { name: /more/iu }).last().click();
    b.app.before = () => Promise.resolve();
    answer();
    await until(() => expect(rows()).toHaveLength(3));
    expect(rows().join(" ")).not.toContain("a refuses");
    expect(host.textContent).not.toContain("cannot be read");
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
    await until(() =>
      expect(document.body.textContent).toContain("It has changed meanwhile, so it was not muted."),
    );
    expect(rows()).toHaveLength(1);
  });

  it("is offered to nobody who may not", async () => {
    open(bench(need("disk_low")), { may: { mute: false } });
    await until(() => expect(rows()).toHaveLength(1));
    expect(host.querySelectorAll("li button, li input")).toHaveLength(0);
  });
});
