/** The page of the backups, drawn and pressed. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { mountBackups, type BackupsPageOptions } from "./page.js";
import { bench, run } from "./test-helpers/server.js";

useSystemSheet();

let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  sessionStorage.clear();
  localStorage.clear();
});
const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0)) {
    end();
  }
  host.remove();
});

const words = { notes: "notes", sessions: "sign-ins", accounts: "accounts" };
function open(b: ReturnType<typeof bench>, more: Partial<BackupsPageOptions> = {}): void {
  ends.push(() => {
    b.end.abort();
  });
  mountBackups(host, { ...b.options, words, ...more });
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const press = (name: string | RegExp): Promise<void> =>
  page.getByRole("button", { name, exact: true }).first().click();
const shown = (): string | undefined => document.querySelector("dialog[open]")?.textContent;
const rows = (): string[] => [...host.querySelectorAll("tbody tr")].map((one) => one.textContent);

describe("the backups", () => {
  it("say when the last good one was made, and of each what is in it and what is not", async () => {
    const b = bench();
    b.app.state["last_good"] = "2026-12-28T02:00:00Z";
    b.app.runs = [
      run("28", { why: "by_key", by: "deploy" }),
      run("27", { refused: "backup_newer", missing: ["accounts"], asks: ["other_store"] }),
    ];
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    expect(host.textContent).toContain("Last good backup:");
    expect(rows()[0]).toContain("By the API key deploy");
    expect(rows()[0]).toContain("214 notes");
    expect(rows()[0]).not.toContain("Without");
    expect(host.textContent).toContain("No backup holds: sign-ins.");
    expect(rows()[1]).toContain("Of a newer version");
    expect(rows()[1]).toContain("Missing: accounts");
    expect(rows()[1]).toContain("Of other data");
  });

  it("say of one that the app may not read to leave it alone unless this server made it", async () => {
    const b = bench();
    b.app.runs = [run("28", { refused: "backup_no_access" }), run("27")];
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain("Not readable for the app");
    await press(/^More for/u);
    const bring = page.getByRole("menuitem", { name: /^Bring back/u });
    await expect.element(bring).toHaveAttribute("aria-disabled", "true");
    expect(bring.element().textContent).toContain(
      "The app may not read it. Only if you are sure that this server made it, give it to the user the app runs as, on the machine whose disk it is on. Else leave it alone: it can belong to another server that uses this folder.",
    );
  });

  it("say it of each where they differ in what they do not hold, and why one cannot come back", async () => {
    const b = bench();
    b.app.runs = [run("28", { refused: "backup_damaged" }), run("27", { without: [] })];
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]).toContain("Without: sign-ins");
    expect(host.textContent).not.toContain("No backup holds");
    await press(/^More for/u);
    const bring = page.getByRole("menuitem", { name: /^Bring back/u });
    await expect.element(bring).toHaveAttribute("aria-disabled", "true");
    expect(bring.element().textContent).toContain("It cannot be read.");
  });

  it("name what the libraries of every app leave out, each once, and the app's own as it says", async () => {
    const b = bench();
    const without = [
      ...["access_sessions", "access_keys", "access_key_secrets", "access_users.updated_at"],
      ...["settings_secrets.text", "sessions", "drafts"],
    ];
    b.app.runs = [run("28", { without }), run("27", { without })];
    open(b, { words: { drafts: "drafts of notes", access_keys: "keys for programs" } });
    await until(() => expect(rows()).toHaveLength(2));
    expect(host.textContent).toContain(
      "No backup holds: sign-ins, keys for programs, API keys, passwords for connections, sessions and drafts of notes.",
    );
  });

  it("say when the last good one was made, also where only the folder knows it", async () => {
    const b = bench();
    b.app.runs = [run("29", { refused: "backup_damaged" }), run("28"), run("27")];
    open(b);
    await until(() => expect(rows()).toHaveLength(3));
    expect(host.textContent).toMatch(/Last good backup: Dec.28/u);
    expect(host.textContent).not.toContain("No good backup yet");
  });

  it("say what is wrong, and do not call an unreachable folder empty", async () => {
    const b = bench();
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    b.app.state["conditions"] = ["backup_folder_gone"];
    b.app.isGone = true;
    b.moved();
    await until(() =>
      expect(host.textContent).toContain("The folder of the backups does not answer. Mount it"),
    );
    expect(rows()).toHaveLength(2);
    expect(host.textContent).toContain("What you see is from before.");
  });

  it("say that others may get at them, and what is old when they cannot be read", async () => {
    const b = bench();
    b.app.isOpen = true;
    open(b);
    await until(() =>
      expect(host.textContent).toContain("may be able to read and change the backups."),
    );
    b.loses("GET /runs");
    b.moved();
    await until(() =>
      expect(host.textContent).toContain("cannot be read right now. What you see is from before."),
    );
    expect(rows()).toHaveLength(2);
  });

  it("offer nothing that a person may not do", async () => {
    const b = bench({ may: { make: false, restore: false } });
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    expect(page.getByRole("button", { name: /Make|Bring|More|Delete/u }).elements()).toEqual([]);
  });

  it("are made on a press, which holds until it is over", async () => {
    const b = bench();
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    await press("Make a backup now");
    await until(() => expect(host.textContent).toContain("Making a backup…"));
    b.app.attempts["a1"] = { ended: "2026-12-30T10:00:03Z", run: "30" };
    await until(() => expect(host.textContent).toContain("The backup is made."));
    expect(host.textContent).not.toContain("Making a backup…");
    await press("Close");
    expect(host.textContent).not.toContain("The backup is made.");
  });

  it("say why none is made while the data is gone and nobody has chosen yet", async () => {
    const b = bench();
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    await press("Make a backup now");
    b.app.attempts["a1"] = { ended: "2026-12-30T10:00:03Z", failed: "store_lost" };
    await until(() =>
      expect(host.textContent).toContain(
        "No backup was made. The data that was here is gone. Look whether the right disk and folder are mounted. If they are, bring a backup back, or start fresh. Until then none is made.",
      ),
    );
  });

  it("are deleted only after a question", async () => {
    const b = bench();
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    await press(/^More for/u);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await until(() => expect(shown()).toContain("It can't be brought back"));
    await press("Delete it");
    await until(() => expect(b.sent()).toEqual(["DELETE /runs/28"]));
  });
});

describe("bringing one back", () => {
  const ask = async (): Promise<HTMLDialogElement> => {
    await until(() => expect(rows()).toHaveLength(2));
    await press(/^More for/u);
    await page.getByRole("menuitem", { name: "Bring back" }).click();
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    expect(dialog).not.toBeNull();
    return dialog!;
  };

  it("says first what is replaced, what stays and what is missing", async () => {
    const b = bench();
    b.app.runs[0] = run("28", { missing: ["accounts"] });
    b.app.state["restart_note"] = "It ends two jobs.";
    open(b);
    const dialog = await ask();
    expect(dialog.textContent).toContain(
      "It erases and replaces everything the app has stored, except: accounts.",
    );
    expect(dialog.textContent).toContain("No backup holds: sign-ins.");
    expect(dialog.querySelector("tbody")?.textContent).toBe("notes230214");
    expect(dialog.textContent).toContain("It ends two jobs.");
    await press("Cancel");
    expect(b.sent()).toEqual([]);
  });

  it("waits in place of the page, and begins anew once it is done", async () => {
    const b = bench();
    open(b);
    await ask();
    await press("Erase and bring back");
    await until(() => expect(host.textContent).toContain("The app starts again."));
    await until(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect(rows()).toHaveLength(0);
    b.carriedOut();
    await until(() => expect(b.readies()).toBe(1));
    await until(() => expect(host.textContent).toContain("is back."));
    await until(() => expect(rows()).toHaveLength(2));
  });

  it("is held until a person has agreed to what it asks", async () => {
    const b = bench();
    b.app.runs[0] = run("28", { asks: ["other_store"] });
    open(b);
    const dialog = await ask();
    const yes = page.getByRole("button", { name: "Erase and bring back" });
    await expect.element(yes).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(dialog.querySelector("input[type=checkbox]")!);
    await press("Erase and bring back");
    await until(() => expect(b.bodies).toHaveLength(1));
    expect(b.bodies[0]).toMatchObject({ run: "28", agreed: ["other_store"] });
  });

  it("says from the start which of today's files cannot be read", async () => {
    const b = bench();
    b.app.runs[0] = run("28", { asks: ["today_unreadable:accounts"] });
    open(b, { accounts: "accounts", again: () => Promise.resolve([]) });
    const dialog = await ask();
    expect(dialog.querySelector("label")?.textContent).toBe(
      'Today\'s file "accounts" cannot be read. What only it holds is lost then. Bring it back all the same.',
    );
    expect(dialog.textContent).toContain("Nobody can sign in then");
    expect(dialog.textContent).not.toContain("Stays as it is today");
    expect(dialog.textContent).toContain("stays only where today's can be read");
    await page.getByRole("button", { name: "Erase and bring back" }).click({ force: true });
    expect(b.bodies).toHaveLength(0);
    await userEvent.click(dialog.querySelector("input[type=checkbox]")!);
    await press("Erase and bring back");
    await until(() => expect(b.bodies).toHaveLength(1));
    expect(b.bodies[0]).toMatchObject({ agreed: ["today_unreadable:accounts"] });
  });

  it("asks for what the app wants to know since the list was read", async () => {
    const b = bench();
    b.next("POST /restore", () => b.refuse("backup_not_agreed", { reason: "other_store" }));
    open(b);
    const dialog = await ask();
    await press("Erase and bring back");
    await until(() => expect(dialog.querySelector("input[type=checkbox]")).not.toBeNull());
    await userEvent.click(dialog.querySelector("input[type=checkbox]")!);
    await press("Erase and bring back");
    await until(() => expect(b.bodies).toHaveLength(2));
    expect(b.bodies[1]).toMatchObject({ agreed: ["other_store"] });
  });

  it("stays open with the reason when it is refused", async () => {
    const b = bench();
    b.next("POST /restore", () => b.refuse("backup_running"));
    open(b);
    const dialog = await ask();
    await press("Erase and bring back");
    await until(() => expect(dialog.textContent).toContain("A backup is being made"));
    expect(dialog.textContent).toContain("Nothing has changed.");
    expect(dialog.open).toBe(true);
  });

  it("asks once more for each of today's files that cannot be read, and forgets nothing", async () => {
    const b = bench();
    open(b);
    await ask();
    await press("Erase and bring back");
    for (const [nth, file] of ["app", "accounts"].entries()) {
      await until(() => expect(b.bodies).toHaveLength(nth + 1));
      b.carriedOut("today_unreadable", file);
      await press("Give it up");
      await until(() => expect(shown()).toContain(`"${file}" cannot be read.`));
      await press("Erase and bring back");
    }
    await until(() => expect(b.bodies).toHaveLength(3));
    expect((b.bodies[2] as { agreed: string[] }).agreed).toEqual([
      "today_unreadable:app",
      "today_unreadable:accounts",
    ]);
  });

  it("names the time zone of the hour beside the way to it", async () => {
    const b = bench();
    b.app.state["time_zone"] = "Europe/Paris";
    open(b, { settings: "/settings/backups" });
    await until(() => expect(host.textContent).toContain("Time zone: Europe/Paris"));
    expect(host.querySelector('a[href="/settings/backups"]')?.nextElementSibling?.textContent).toBe(
      "Time zone: Europe/Paris",
    );
  });

  it("asks in the same question what the app wants to know beside a file", async () => {
    const b = bench();
    open(b, { accounts: "accounts" });
    await ask();
    await press("Erase and bring back");
    await until(() => expect(b.bodies).toHaveLength(1));
    b.carriedOut("today_unreadable", "accounts");
    await press("Give it up");
    await until(() => expect(shown()).toContain("Nobody can sign in then"));
    b.next("POST /restore", () => b.refuse("backup_not_agreed", { reason: "other_store" }));
    await press("Erase and bring back");
    await until(() => expect(document.querySelector("dialog input")).not.toBeNull());
    await userEvent.click(document.querySelector("dialog input")!);
    await press("Erase and bring back");
    await until(() => expect(b.bodies).toHaveLength(3));
    const wishes = b.bodies.map((body) => (body as { wish: string }).wish);
    expect(new Set(wishes).size).toBe(3);
    const { agreed } = b.bodies[2] as { agreed: string[] };
    expect(agreed.sort()).toEqual(["other_store", "today_unreadable:accounts"]);
  });

  it("names once what has to be typed in again, with the way there", async () => {
    const b = bench();
    let times = 0;
    b.app.change = { asked: "then", ended: "2026-12-29T10:00:00Z", by: "kim", run: "28" };
    const again = async () => {
      times += 1;
      await Promise.resolve();
      return [{ label: "Sonarr", href: "#sonarr" }];
    };
    open(b, { again });
    const way = page.getByRole("link", { name: "Sonarr" });
    await expect.element(way).toHaveAttribute("href", "#sonarr");
    b.moved();
    await press("Close");
    await until(() => expect(way.elements()).toEqual([]));
    expect(times).toBe(1);
  });

  it("leaves the folder to choose after one that was refused", async () => {
    const b = bench();
    b.app.folders.folders = [{ folder: "nas", same_disk: false }];
    open(b);
    await ask();
    await press("Erase and bring back");
    await until(() => expect(page.getByRole("radio").elements()).toEqual([]));
    b.carriedOut("no_room");
    await until(() => expect(page.getByRole("radio").elements()).toHaveLength(2));
  });

  it("asks again for what somebody agreed to before a file could not be read", async () => {
    const b = bench();
    b.app.runs[0] = run("28", { asks: ["other_store"] });
    open(b);
    const dialog = await ask();
    await userEvent.click(dialog.querySelector("input[type=checkbox]")!);
    await press("Erase and bring back");
    await until(() => expect(b.bodies).toHaveLength(1));
    b.carriedOut("today_unreadable", "app");
    await press("Give it up");
    const yes = page.getByRole("button", { name: "Erase and bring back" });
    await expect.element(yes).toHaveAttribute("aria-disabled", "true");
  });

  it("does not take back what somebody else has asked for under the name of mine", async () => {
    const b = bench();
    b.app.change = { asked: "then", by: "kim", run: "28" };
    sessionStorage.setItem(
      "cp-backups-wish",
      JSON.stringify({
        wish: "mine",
        target: { run: "27" },
        agreed: [],
        title: "x",
        before: "then",
      }),
    );
    open(b);
    // The second reading comes after what the first one said is drawn.
    await until(() =>
      expect(b.asked.filter((line) => line === "GET /state").length).toBeGreaterThan(1),
    );
    expect(host.textContent).toContain("Bringing back the backup of x.");
    expect(page.getByRole("button", { name: "Take it back" }).elements()).toEqual([]);
  });

  it("asks once more what has to be typed in when that could not be read", async () => {
    const b = bench();
    let times = 0;
    b.app.change = { asked: "then", ended: "2026-12-29T10:00:00Z", by: "kim", run: "28" };
    vi.spyOn(globalThis, "reportError").mockImplementation(() => undefined);
    const again = () => {
      times += 1;
      return times === 1
        ? Promise.reject(new Error("away"))
        : Promise.resolve([{ label: "Sonarr", href: "#sonarr" }]);
    };
    open(b, { again });
    await until(() => expect(times).toBe(1));
    b.moved();
    await expect.element(page.getByRole("link", { name: "Sonarr" })).toBeVisible();
    vi.restoreAllMocks();
  });

  it("shows somebody else's, and lets it be taken back", async () => {
    const b = bench();
    b.app.change = { asked: "then", by: "kim", run: "28" };
    open(b);
    await until(() => expect(host.textContent).toContain("kim is bringing a backup back."));
    await press("Take it back");
    await until(() => expect(b.bodies).toEqual([{ asked: "then" }]));
  });

  it("tells once what was brought back while nobody looked", async () => {
    const b = bench();
    b.app.change = { asked: "then", ended: "2026-12-29T10:00:00Z", by: "kim", run: "28" };
    open(b);
    await until(() => expect(host.textContent).toContain("kim brought back the backup of"));
    await press("Close");
    expect(host.textContent).not.toContain("kim brought back");
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    expect(host.textContent).not.toContain("kim brought back");
  });
});

describe("bringing the settings of one back alone", () => {
  const ONLY = "Bring back the settings only";
  const attempt = (b: ReturnType<typeof bench>, more: object): void => {
    b.app.attempts["7"] = { run: "28", ...more };
  };
  const begin = async (b: ReturnType<typeof bench>): Promise<HTMLDialogElement> => {
    b.next("POST /settings", () => ({ status: 202, body: { attempt: "7" } }));
    await until(() => expect(rows()).toHaveLength(2));
    await press(/^More for/u);
    await page.getByRole("menuitem", { name: ONLY }).click();
    return document.querySelector<HTMLDialogElement>("dialog[open]")!;
  };
  const may = { make: true, restore: true, settings: true };

  it("asks nothing of today's files, since it replaces none", async () => {
    const b = bench({ may });
    attempt(b, {});
    b.app.runs[0] = run("28", { asks: ["today_unreadable:accounts", "other_store"] });
    open(b);
    const dialog = await begin(b);
    expect(dialog.querySelectorAll("input[type=checkbox]")).toHaveLength(1);
    expect(dialog.textContent).not.toContain("cannot be read");
    await userEvent.click(dialog.querySelector("input[type=checkbox]")!);
    await press("Bring the settings back");
    await until(() => expect(b.bodies).toHaveLength(1));
    expect(b.bodies[0]).toMatchObject({ run: "28", agreed: ["other_store"] });
  });

  it("is there only where the app can do it", async () => {
    const b = bench();
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    await press(/^More for/u);
    expect(page.getByRole("menuitem", { name: ONLY }).query()).toBeNull();
  });

  it("says that the data stays, asks for it, and tells how it went and what to type in again", async () => {
    const settled = vi.fn();
    const b = bench({ may, settled });
    attempt(b, {});
    open(b, { again: () => Promise.resolve([{ label: "Mail", href: "/settings/mail" }]) });
    const dialog = await begin(b);
    expect(dialog.querySelector("h2")?.textContent).toMatch(/^Bring back the settings of /u);
    expect(dialog.textContent).toContain(
      "The data stays, and the app goes on running. If the backup keeps something for a shorter time than today, the app then deletes what is older.",
    );
    expect(dialog.textContent).toContain("A password for a connection stays where");
    expect(dialog.querySelector("table")).toBeNull();
    await press("Bring the settings back");
    await until(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect(b.sent()).toEqual(["POST /settings"]);
    await until(() => expect(host.textContent).toContain("Bringing back the settings of"));
    // The page stays, and the list with it, where nothing else can begin now.
    expect(rows()).toHaveLength(2);
    await press(/^More for/u);
    const bring = page.getByRole("menuitem", { name: /^Bring back the settings only/u });
    await expect.element(bring).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    expect(settled).not.toHaveBeenCalled();
    attempt(b, { ended: "2026-12-30T10:01:00Z", settings: { changed: {} } });
    await until(() => expect(host.textContent).toMatch(/The settings of .* are back\./u));
    await until(() => expect(host.querySelector('a[href="/settings/mail"]')).not.toBeNull());
    expect(settled).toHaveBeenCalledOnce();
  });

  it("says that nothing has changed where it failed", async () => {
    const settled = vi.fn();
    const b = bench({ may, settled });
    attempt(b, { ended: "2026-12-30T10:01:00Z", failed: "damaged" });
    open(b);
    await begin(b);
    await press("Bring the settings back");
    await until(() =>
      expect(host.textContent).toMatch(
        /The settings of .* were not brought back\. It cannot be read\. Nothing has changed\./u,
      ),
    );
    expect(settled).not.toHaveBeenCalled();
  });

  it("stays open with the reason when it is refused", async () => {
    const b = bench({ may });
    open(b);
    await until(() => expect(rows()).toHaveLength(2));
    b.next("POST /settings", () => b.refuse("backup_running"));
    await press(/^More for/u);
    await page.getByRole("menuitem", { name: ONLY }).click();
    await press("Bring the settings back");
    await until(() => expect(shown()).toContain("A backup is being made, or one is about to"));
    expect(host.textContent).not.toContain("Bringing back the settings");
  });

  it("asks once what to type in again, also while an earlier restore was not read about", async () => {
    const b = bench({ may });
    b.app.change = { asked: "2026-12-29T10:00:00Z", ended: "2026-12-29T10:01:00Z", by: "ada" };
    const again = vi.fn(() => Promise.resolve([{ label: "Mail", href: "/settings/mail" }]));
    attempt(b, { ended: "2026-12-30T10:01:00Z", settings: {} });
    open(b, { again });
    await begin(b);
    again.mockClear();
    await press("Bring the settings back");
    await until(() => expect(host.textContent).toMatch(/The settings of .* are back\./u));
    await until(() => expect(host.querySelectorAll('a[href="/settings/mail"]')).toHaveLength(1));
    await new Promise((over) => setTimeout(over, 300));
    expect(again.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("goes on waiting while the app only cannot answer, and is told to whoever comes back", async () => {
    const settled = vi.fn();
    const b = bench({ may, settled });
    b.next("GET /attempts/7", () => b.refuse("rate_limited"));
    attempt(b, {});
    open(b);
    await begin(b);
    await press("Bring the settings back");
    await until(() => expect(host.textContent).toContain("Bringing back the settings of"));
    // They leave the page, and come back to it.
    b.end.abort();
    const later = bench({ may, settled });
    later.app.attempts["7"] = { run: "28" };
    open(later);
    await until(() => expect(host.textContent).toContain("Bringing back the settings of"));
    later.app.attempts["7"] = {
      ...{ run: "28", ended: "2026-12-30T10:01:00Z", failed: "refused" },
      fields: [{ path: "mail.port", code: "range" }],
    };
    await until(() =>
      expect(host.textContent).toContain("The app does not take all of them: mail.port."),
    );
    expect(settled).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("cp-backups-alone")).toBeNull();
  });
});

describe("the rest of the page", () => {
  it("goes back to what an update has replaced", async () => {
    const b = bench();
    b.app.past = [
      {
        state: "s1",
        at: "2026-12-27T16:03:00Z",
        until: "2027-01-26T16:03:00Z",
        by: "update",
        files: ["accounts"],
      },
    ];
    open(b);
    await until(() => expect(host.textContent).toContain("By an update"));
    await page.getByRole("button", { name: /^Go back/u }).click();
    await until(() => expect(shown()).toContain("Go back to the state of"));
    expect(shown()).toContain("This goes back: accounts.");
    await press("Erase and bring back");
    await until(() => expect(b.sent()).toEqual(["POST /back"]));
    expect(b.bodies[0]).toMatchObject({ state: "s1" });
  });

  it("shows at once what lies in the folder one has gone to", async () => {
    const b = bench();
    b.app.folders.folders = [{ folder: "nas", same_disk: false }];
    b.next("POST /move", () => {
      b.app.runs = [run("20")];
      return { status: 204, body: undefined };
    });
    open(b);
    host.style.paddingBlockEnd = "200vh";
    const nas = page.getByRole("radio", { name: "nas" });
    await expect.element(nas).toBeVisible();
    // The list is above the window then, where news of it would wait.
    scrollTo({ top: nas.element().getBoundingClientRect().top + scrollY, behavior: "instant" });
    await nas.click();
    await until(() => expect(rows()).toHaveLength(1));
    expect(host.textContent).not.toContain("The list has changed");
    scrollTo({ top: 0, behavior: "instant" });
  });

  it("chooses another folder from those there are", async () => {
    const b = bench();
    b.app.folders = {
      chosen: "",
      gone: false,
      folders: [
        { folder: ".", same_disk: false },
        { folder: "nas", same_disk: false },
      ],
    };
    open(b);
    await until(() => expect(host.textContent).toContain("The app's own folder"));
    await page.getByRole("radio", { name: "nas" }).click();
    await until(() => expect(b.bodies).toEqual([{ folder: "nas" }]));
    b.app.folders = { ...b.app.folders, chosen: "nas", gone: true, folders: [] };
    b.moved();
    await until(() => expect(page.getByRole("radio").elements()).toHaveLength(2));
    await page.getByRole("radio", { name: "The app's own folder" }).click();
    await until(() => expect(b.bodies).toEqual([{ folder: "nas" }, { folder: "" }]));
  });
});
