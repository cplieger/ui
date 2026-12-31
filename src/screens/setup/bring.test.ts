/** A new app that has found a backup: the code, the two ways, and what comes
 *  back before there is an account or right after it. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import type { Answer, Call } from "../../core/call/call.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { everyMethod, Fake, noAnswer, noSSO, ok } from "../account/test-helpers/fake.js";
import { bench as backupsOf, run } from "../backups/test-helpers/server.js";
import { firstStart, type FirstStartOptions } from "./steps.js";
import { bench } from "./test-helpers/app.js";

useSystemSheet();

let host: HTMLElement;
const ends: AbortController[] = [];
beforeEach(() => {
  sessionStorage.clear();
  onComplete.mockClear();
  host = document.createElement("section");
  host.className = "cp-panel";
  document.body.append(host);
});
afterEach(() => {
  for (const end of ends.splice(0)) {
    end.abort();
  }
  document.body.replaceChildren();
});

const onComplete = vi.fn();
const COMMAND = "docker exec scout scout admin setup-token";
const refusedFor = (reason: string): Answer => ({
  status: 403,
  body: { code: "auth_setup_refused", message: "no", reason },
});

/** A new app with a backup of 27 December in its folder. */
function open(more: Partial<FirstStartOptions["backups"]> = {}, needsCode = true) {
  const old = backupsOf();
  const app = {
    code: "first",
    /** What the server says to every code. */
    refuses: undefined as string | undefined,
  };
  const client = new Fake().always("setupPassword", ok({ signed_in: true } as never));
  /** What access says of the app from now on. */
  const says = (more: object = {}): void => {
    client.always(
      "state",
      ok({
        ...noSSO(everyMethod),
        setup_required: true,
        setup_token_required: needsCode,
        ...more,
      }),
    );
  };
  says();
  /** The app is back with the data of the backup, and a code of its own. */
  const isBack = (): void => {
    old.app.change ??= { asked: "2026-12-30T10:00:00Z", by: "" };
    old.carriedOut();
    app.code = "second";
    says({ restored: true });
  };
  const start = (): ReturnType<typeof bench> => {
    const b = bench({
      account: {
        client: client.client,
        token: { command: COMMAND },
        onSetupComplete: onComplete,
      },
      backups: {
        send: (code) => (call) =>
          app.refuses !== undefined || code !== app.code
            ? Promise.resolve(refusedFor(app.refuses ?? "setup_token_invalid"))
            : old.options.send(call),
        words: { notes: "notes", sessions: "sign-ins" },
        mount: "-v /mnt/nas/backups:/backups/nas",
        ...more,
      },
    });
    ends.push(b.end);
    firstStart(host, b.options);
    return b;
  };
  return { old, app, client, start, says, isBack, first: start() };
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 8000 });
const says = (text: string | RegExp): Promise<void> =>
  until(() => {
    expect(host.textContent).toMatch(text);
  });
const press = (name: string): Promise<void> =>
  page.getByRole("button", { name, exact: true }).click();
const code = (text: string): Promise<void> =>
  userEvent.fill(page.getByRole("textbox", { name: "Setup code (Required)" }), text);
const choose = (name: string): Promise<void> => page.getByText(name, { exact: true }).click();
const account = async (): Promise<void> => {
  await until(() => expect(host.querySelector("input[name=username]")).not.toBeNull());
  await userEvent.fill(host.querySelector("input[name=username]")!, "ada@example.com");
  await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
  await press("Create account");
};
const reload = (): void => {
  ends.at(-1)?.abort();
  document.body.replaceChildren(host);
};
/** Up to the list of the backups. */
const toBackups = async (): Promise<void> => {
  await says("How do you want to begin?");
  await code("first");
  await choose("Bring back a backup");
  await press("Go on");
  await says("Choose a backup");
};

describe("a new app that has found a backup", () => {
  it("asks for the code first, says where it comes from, and says a wrong one at its field", async () => {
    const { client } = open();
    await says(COMMAND);
    expect(client.named("setupPassword")).toHaveLength(0);
    await code("wrong");
    await press("Go on");
    await says("This is not the code, or it is an old one.");
    await code("first");
    await press("Go on");
    await until(() => expect(host.querySelector("input[name=username]")).not.toBeNull());
    // It is asked for once.
    expect(host.textContent).not.toContain(COMMAND);
    await userEvent.fill(host.querySelector("input[name=username]")!, "ada@example.com");
    await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
    await press("Create account");
    await until(() => expect(client.named("setupPassword")).toHaveLength(1));
    expect(client.named("setupPassword")[0]?.args[0]).toMatchObject({ token: "first" });
  });

  it("begins with the account where the app asks for no code", async () => {
    open({}, false);
    await until(() => expect(host.querySelector("input[name=username]")).not.toBeNull());
    expect(host.textContent).not.toContain("How do you want to begin?");
  });

  it("says why else the code is of no use", async () => {
    const { app } = open();
    await says("Setup code");
    app.refuses = "too_many_tries";
    await code("first");
    await press("Go on");
    await says("Too many tries.");
    app.refuses = "https_required";
    await press("Go on");
    await says("begins with https");
  });

  it("brings everything back, and asks for the owner with the new code after the restart", async () => {
    const { old, client, isBack } = open();
    old.app.state = { counts: { notes: 12 } };
    await toBackups();
    await press("Next");
    await says("The app starts again and asks for a new code.");
    expect(host.textContent).toContain("214 notes");
    expect(host.textContent).toContain("sign-ins");
    expect(host.textContent).toContain(
      "Everything the app has stored now is erased and replaced. 12 notes",
    );
    await press("Bring it back");
    await says("The app starts again for it.");
    expect(old.bodies).toEqual([
      expect.objectContaining({ run: "28", files: ["app"], wish: expect.any(String) }),
    ]);
    isBack();
    await says("The backup is back.");
    expect(document.activeElement).toBe(host.querySelector("h1"));
    expect(host.textContent).toContain(COMMAND);
    await until(() => expect(host.querySelector("input[name=token]")).not.toBeNull());
    await userEvent.fill(host.querySelector("input[name=token]")!, "second");
    await account();
    await until(() =>
      expect(client.named("setupPassword").at(-1)?.args[0]).toMatchObject({ token: "second" }),
    );
    await says("Address of the app");
  });

  it("says in every window that the backup is back", async () => {
    const { isBack, start } = open();
    isBack();
    reload();
    start();
    await says("The backup is back.");
    expect(host.textContent).not.toContain("How do you want to begin?");
  });

  it("goes on to the owner where another window has brought the backup back meanwhile", async () => {
    const { isBack } = open();
    await says("How do you want to begin?");
    isBack();
    await code("second");
    await choose("Bring back a backup");
    await press("Go on");
    await says("The backup is back.");
    expect(host.textContent).not.toContain("Choose a backup");
  });

  it("knows after a reload what it has asked for, and says why nothing came back", async () => {
    const { old, start } = open();
    await toBackups();
    await press("Next");
    await press("Bring it back");
    await says("The app starts again for it.");
    reload();
    start();
    await says("How do you want to begin?");
    await code("first");
    await press("Go on");
    await says("The app starts again for it.");
    reload();
    old.carriedOut("no_room");
    start();
    await says("How do you want to begin?");
    // "Start fresh" is chosen, and does not hide what became of the backup.
    await code("first");
    await press("Go on");
    await says("There is not enough room on the disk.");
    await says("Choose a backup");
  });

  it("waits for one that another window has asked for", async () => {
    const { old, isBack } = open();
    old.app.change = { asked: "2026-12-30T10:00:00Z", by: "" };
    await says("How do you want to begin?");
    await code("first");
    await press("Go on");
    await says("The app starts again for it.");
    isBack();
    await says("The backup is back.");
  });

  it("leads to the sign-in when somebody else has set the app up meanwhile", async () => {
    const { app, says: accessSays } = open();
    await toBackups();
    await press("Next");
    await press("Bring it back");
    await says("The app starts again for it.");
    app.refuses = "setup_complete";
    accessSays({ setup_required: false });
    await until(() => expect(onComplete).toHaveBeenCalledOnce());
  });

  it("asks before it brings back what somebody has to agree to", async () => {
    const { old } = open();
    await toBackups();
    await press("Next");
    old.next("POST /restore", () => old.refuse("backup_not_agreed", { reason: "a_new_reason" }));
    await press("Bring it back");
    const dialog = page.getByRole("alertdialog");
    await until(() =>
      expect(document.querySelector("dialog")?.textContent).toContain("a_new_reason"),
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await says("Nothing has changed.");
    old.next("POST /restore", () => old.refuse("backup_not_agreed", { reason: "a_new_reason" }));
    await press("Bring it back");
    await dialog.getByRole("button", { name: "Bring it back" }).click();
    await says("The app starts again for it.");
    expect(old.bodies.at(-1)).toMatchObject({ agreed: ["a_new_reason"] });
  });

  it("tries again when the app does not say at first how it is", async () => {
    const { client, start } = open();
    await says("How do you want to begin?");
    reload();
    client.answer("state", noAnswer);
    start();
    await says("The app did not answer.");
    await press("Try again");
    await says("How do you want to begin?");
  });

  it("takes the code out of the link", async () => {
    const { client, start } = open();
    await says("How do you want to begin?");
    reload();
    client.fragment = "first";
    start();
    await says("How do you want to begin?");
    await until(() =>
      expect(host.querySelector<HTMLInputElement>("input[type=text]")?.value).toBe("first"),
    );
  });

  describe("the settings alone", () => {
    const choosing = async (answers: readonly Answer[]) => {
      const left = [...answers];
      const signedIn = vi.fn((_call: Call) =>
        Promise.resolve(left.shift() ?? { status: 200, body: { attempt: "s1", began: "x" } }),
      );
      const { old } = open({ signedIn });
      await toBackups();
      await choose("The settings only");
      await press("Next");
      await says("You make your account first.");
      await press("Bring it back");
      await says("First your account.");
      expect(old.sent()).toEqual([]);
      await account();
      return signedIn;
    };
    const begun: Answer = { status: 202, body: { attempt: "s1" } };
    const ended = (more: object = {}): Answer => ({
      status: 200,
      body: { attempt: "s1", began: "x", ended: "y", ...more },
    });

    it("come back once there is an account", async () => {
      const signedIn = await choosing([
        begun,
        { status: 200, body: { attempt: "s1", began: "x" } },
        ended({ settings: {} }),
      ]);
      await says(/The settings of .* are back\./u);
      await says("Address of the app");
      expect(signedIn.mock.calls[0]?.[0]).toMatchObject({
        method: "POST",
        path: "/settings",
        body: { run: "28" },
      });
    });

    it("go on after a reload, once they were asked for", async () => {
      const signedIn = await choosing([begun]);
      await says("This can take some minutes.");
      await until(() => expect(signedIn.mock.calls.length).toBeGreaterThan(1));
      reload();
      const later = vi.fn((_call: Call) => Promise.resolve(ended({ settings: {} })));
      const b = bench({ backups: { send: () => later, signedIn: later } });
      ends.push(b.end);
      firstStart(host, b.options);
      await says(/The settings of .* are back\./u);
      expect(later.mock.calls.map(([{ path }]) => path)).toEqual(["/attempts/s1"]);
    });

    it("can be asked for again when they were refused, or left out", async () => {
      const refused: Answer = { status: 409, body: { code: "backup_running", message: "no" } };
      await choosing([refused, begun, ended({ failed: "damaged" })]);
      await says("Wait until that is over.");
      await press("Try again");
      await says("The backup cannot be read.");
      await press("Go on without them");
      await says("Address of the app");
      expect(host.textContent).not.toContain("were not brought back");
    });

    it("are never said to be as before when nobody knows it", async () => {
      await choosing([
        { status: 502, body: undefined },
        { status: 200, body: { counts: {}, running: "2026-12-30T10:00:00Z" } },
        { status: 200, body: { counts: {} } },
      ]);
      await says("Nobody can say whether the settings");
    });

    it("say so when the app has not taken all of them over", async () => {
      await choosing([begun, ended({ failed: "x", settings: {} })]);
      await says("The app takes all of them over when it starts again.");
    });
  });

  it("says how a folder is mounted where it holds no backup, and when none fits", async () => {
    const { old } = open();
    old.app.runs = [];
    await toBackups();
    await says("-v /mnt/nas/backups:/backups/nas");
    await press("Back");
    old.app.runs = [run("26", { refused: "backup_newer" })];
    await toBackups();
    await says("can take none of the backups in this folder");
  });

  it("looks into another folder once it is chosen", async () => {
    const { old } = open();
    old.app.folders = {
      chosen: "",
      gone: false,
      folders: [{ folder: "nas", same_disk: false }],
    };
    await toBackups();
    old.sent();
    old.app.runs = [run("20")];
    await choose("nas");
    await until(() => expect(old.bodies.at(-1)).toEqual({ folder: "nas" }));
    await until(() => expect(host.querySelector('input[value="20"]')).not.toBeNull());
    expect(host.querySelector('input[value="28"]')).toBeNull();
  });
});
