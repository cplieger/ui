import type { ActivityEntryView, ActivityView } from "@cplieger/access";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { Fake, counting, meWith, MIKA, ok, refuse } from "./test-helpers/fake.js";
import { button, mount, useScreen, words } from "./test-helpers/security.js";

useScreen();

const TITLE = "What happened on your account";
const entry = (seq: number, more: Partial<ActivityEntryView> = {}): ActivityEntryView => ({
  seq,
  at: "2026-11-14T09:00:00Z",
  occurred_at: "2026-11-14T09:00:00Z",
  kind: "signed_in",
  ...more,
});
const sectionOf = (region: HTMLElement): HTMLElement | undefined =>
  [...region.querySelectorAll<HTMLElement>("section")].find(
    (one) => one.querySelector("h2")?.textContent === TITLE,
  );
const shows = async (view: Partial<ActivityView>, fake = new Fake()) => {
  fake
    .always("me", ok(meWith({}, { user: { ...MIKA, rights: counting("api_keys") } })))
    .always("activity", ok({ entries: [], failed_tries: [], ...view }));
  const mounted = mount(fake, { parts: ["activity", "security-log"] });
  const section = await vi.waitFor(() => {
    const one = sectionOf(mounted.region);
    expect(one?.querySelector("table, .cp-help")).toBeInstanceOf(HTMLElement);
    return one!;
  });
  return { ...mounted, section };
};
const rows = (section: HTMLElement): string[] =>
  [...section.querySelectorAll("tbody tr")].map((row) =>
    [...row.children]
      .slice(0, 2)
      .map(({ textContent }) => textContent)
      .join(" | "),
  );

describe("what happened on the account", () => {
  it("says what it was and who did it, the newest first", async () => {
    const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
    const { section } = await shows({
      entries: [
        entry(1, { kind: "user_disabled", by: "admin" }),
        entry(2, { kind: "key_minted", by: "key", label: "backup script", ip: "192.0.2.4" }),
        entry(0, { kind: "of_a_newer_server", by: "self" }),
        entry(4, { method: "password", new_browser: true, user_agent: firefox, ip: "192.0.2.10" }),
        entry(3, { kind: "password_set", by: "server" }),
      ],
    });
    expect(rows(section)).toEqual([
      "Signed in with a password, in a new browser | Firefox on Linux192.0.2.10",
      expect.stringMatching(/ \| With a command on the server$/u),
      "API key created | With one of your API keysbackup script192.0.2.4",
      expect.stringMatching(/ \| By an admin$/u),
      "Something else changed | ",
    ]);
  });

  it("warns of many wrong tries in a row, and of none that are somebody's own typing", async () => {
    const { section } = await shows({
      failed_tries: [
        { method: "password", count: 14, locked: false },
        { method: "totp", count: 2, locked: false },
      ],
    });
    expect(section.textContent).toContain("At least 14 wrong passwords in a row");
    expect(section.textContent).not.toContain("codes");
    expect(section.textContent).toContain("Nothing yet.");
  });

  it("reads more on a press", async () => {
    const all = Array.from({ length: 30 }, (_, i) => entry(i + 1));
    const fake = new Fake();
    const { section } = await shows({ entries: all.slice(-21) }, fake);
    expect(rows(section)).toHaveLength(20);
    fake.always("activity", ok({ entries: all, failed_tries: [] }));
    await userEvent.click(button(section, "Show more"));
    await vi.waitFor(() => {
      expect(rows(section)).toHaveLength(30);
    });
    expect(words(section)).not.toContain("Show more");
    expect(fake.named("activity").map(({ args }) => args)).toEqual([
      [{ limit: 21 }],
      [{ limit: 41 }],
    ]);
  });

  it("gives way to the whole log, which tells of wrong tries on their own account as well", async () => {
    const admin = ok(meWith({}, { user: { ...MIKA, rights: counting("users") } }));
    const tries = (count: number) =>
      ok({ entries: [], failed_tries: [{ method: "password" as const, count, locked: false }] });
    const fake = new Fake().always("me", admin).always("activity", tries(14));
    const whole = mount(fake, { parts: ["activity", "security-log"] });
    const warning = (): string =>
      whole.region.querySelector("[data-part='tries']")?.textContent ?? "";
    await vi.waitFor(() => {
      expect(warning()).toContain("At least 14 wrong passwords in a row");
    });
    expect(whole.region.textContent).toContain("Security log");
    expect(sectionOf(whole.region)).toBeUndefined();
    fake.always("activity", tries(1));
    await whole.screen.refresh();
    await vi.waitFor(() => {
      expect(warning()).toBe("");
    });
  });

  it("is not there in an app without it", async () => {
    const without = new Fake()
      .always("me", ok(meWith({}, { user: { ...MIKA, rights: [] } })))
      .always("activity", refuse(404, "not_found"));
    const bare = mount(without, { parts: ["profile", "activity"] });
    await vi.waitFor(() => {
      expect(without.named("activity")).toHaveLength(1);
      expect(sectionOf(bare.region)).toBeUndefined();
    });
  });
});
