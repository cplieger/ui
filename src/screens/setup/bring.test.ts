/** A new app that has found a backup: the code, the two ways, and what comes
 *  back before there is an account or right after it. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import type { Answer } from "../../core/call/call.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { everyMethod, Fake, noSSO, ok } from "../account/test-helpers/fake.js";
import { bench as backupsOf, run } from "../backups/test-helpers/server.js";
import { firstStart, type FirstStartOptions } from "./steps.js";
import { bench } from "./test-helpers/app.js";

useSystemSheet();

let host: HTMLElement;
const ends: AbortController[] = [];
beforeEach(() => {
  sessionStorage.clear();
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
  const client = new Fake()
    .always(
      "state",
      ok({ ...noSSO(everyMethod), setup_required: true, setup_token_required: needsCode }),
    )
    .always("setupPassword", ok({ signed_in: true } as never));
  const start = (): ReturnType<typeof bench> => {
    const b = bench({
      account: { client: client.client, token: { command: COMMAND } },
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
  return { old, app, client, start, first: start() };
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

  it("brings everything back, over the restart and the new code, and asks for the owner then", async () => {
    const { old, app, client } = open();
    await toBackups();
    await press("Next");
    await says("The app starts again and asks for a new code.");
    expect(host.textContent).toContain("214 notes");
    expect(host.textContent).toContain("sign-ins");
    await press("Bring it back");
    await says("The app starts again for it.");
    expect(old.bodies).toEqual([
      expect.objectContaining({ run: "28", files: ["app"], wish: expect.any(String) }),
    ]);
    // Its data is another now, with a code of its own.
    old.carriedOut();
    app.code = "second";
    await says("has started again and asks for a new code");
    await code("first");
    await press("Go on");
    await says("This is not the code");
    await code("second");
    await press("Go on");
    await says("The backup is back.");
    expect(host.textContent).not.toContain("Setup code");
    await userEvent.fill(host.querySelector("input[name=username]")!, "ada@example.com");
    await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
    await press("Create account");
    await until(() =>
      expect(client.named("setupPassword").at(-1)?.args[0]).toMatchObject({ token: "second" }),
    );
    await says("Address of the app");
  });

  it("knows after a reload what it has asked for, and in another window that it is back", async () => {
    const { old, app, start } = open();
    await toBackups();
    await press("Next");
    await press("Bring it back");
    await says("The app starts again for it.");
    ends[0]?.abort();
    host.replaceChildren();
    old.carriedOut();
    app.code = "second";
    start();
    await says("How do you want to begin?");
    await code("second");
    await press("Go on");
    await says("The backup is back.");
    ends[1]?.abort();
    host.replaceChildren();
    sessionStorage.clear();
    start();
    await says("How do you want to begin?");
    await code("second");
    await press("Go on");
    await says("The backup is back.");
  });

  it("says why nothing came back, and lets one choose again", async () => {
    const { old } = open();
    await toBackups();
    await press("Next");
    await press("Bring it back");
    await says("The app starts again for it.");
    old.carriedOut("no_room");
    await says("There is not enough room on the disk.");
    await says("Choose a backup");
  });

  it("brings the settings alone back once there is an account", async () => {
    const attempts: Answer[] = [
      { status: 200, body: { attempt: "s1", began: "x" } },
      { status: 200, body: { attempt: "s1", began: "x", ended: "y", settings: {} } },
    ];
    const signedIn = vi.fn(({ path }: { path: string }) =>
      Promise.resolve<Answer>(
        path === "/settings" ? { status: 202, body: { attempt: "s1" } } : attempts.shift()!,
      ),
    );
    const { old } = open({ signedIn });
    await toBackups();
    await choose("The settings only");
    await press("Next");
    await says("You make your account first.");
    await press("Bring it back");
    await says("First your account.");
    expect(old.sent()).toEqual([]);
    await userEvent.fill(host.querySelector("input[name=username]")!, "ada@example.com");
    await userEvent.fill(host.querySelector("input[name=password]")!, "made-up sentinel phrase");
    await press("Create account");
    await says(/The settings of .* are back\./u);
    await says("Address of the app");
    expect(signedIn.mock.calls[0]?.[0]).toMatchObject({
      method: "POST",
      path: "/settings",
      body: { run: "28" },
    });
  });

  it("says how a folder is mounted where there is none, and looks again", async () => {
    const { old } = open();
    old.app.runs = [];
    await says("How do you want to begin?");
    await code("first");
    await choose("Bring back a backup");
    await press("Go on");
    await says("-v /mnt/nas/backups:/backups/nas");
    old.app.runs = [run("26", { refused: "backup_newer" })];
    await press("Try again");
    await says("can take none of the backups in this folder");
    old.app.runs = [run("26")];
    await press("Try again");
    await says("Choose a backup");
    await press("Back");
    await says("How do you want to begin?");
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
