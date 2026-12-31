import type { liveLists } from "@cplieger/httpwire/lists";
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { accountChanged } from "@cplieger/reactive/fetch";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../../src/feedback/announce/announce.js";
import { toast } from "../../../src/feedback/toast/toast.js";
import {
  everyMethod,
  Fake,
  meWith,
  noAnswer,
  ok,
  refuse,
} from "../../../src/screens/account/test-helpers/fake.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import { openHome, type Around, type HomeOptions, type HomeServer, type Whose } from "./home.ts";

useSystemSheet();

const nobody = refuse(401, "auth_required");
const headers = new Headers({ "Account-Hint": '"mika\'s"' });
const mika = { ...ok(meWith()), headers };
const somebodyElse = {
  ...ok({ ...meWith(), user: { ...meWith().user, id: 99 } }),
  headers: new Headers({ "Account-Hint": '"another"' }),
};
let app: HTMLElement;
let life: AbortController;
beforeEach(() => {
  app = document.createElement("div");
  document.body.append(app);
  life = new AbortController();
  document.title = "Reel";
  // As a program with ui's messages has it: each dialog gets the regions of it.
  installAnnouncer({ signal: life.signal });
});
afterEach(() => {
  life.abort();
  app.remove();
  resetActionFramework();
  localStorage.clear();
});

const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const title = (): string | undefined => app.querySelector("h1")?.textContent;
const gate = (): Element | null => app.querySelector(".cp-gate");
const signIn = async (): Promise<void> => {
  await until(() => {
    expect(title()).toBe("Sign in");
  });
  const field = (name: string): HTMLInputElement =>
    app.querySelector<HTMLInputElement>(`input[autocomplete~="${name}"]`)!;
  await userEvent.fill(field("username"), "mika@films.example");
  await userEvent.fill(field("current-password"), "a long enough password");
  await userEvent.keyboard("{Enter}");
};

/** Opens a home with a field and a button, over `fake` in place of the
 *  server. */
function open(
  fake: Fake,
  isWithLists = false,
  around: Around = {},
  more: Partial<HomeOptions> = {},
  hasAccounts = true,
) {
  const reload = vi.fn();
  const leave = vi.fn<(address: string) => void>();
  const made: { onAccount: () => void; show: ReturnType<typeof vi.fn>; stop: () => void }[] = [];
  const make = ((options: { onAccount: () => void }) => {
    const one = {
      onAccount: options.onAccount,
      stop: vi.fn(),
      show: vi.fn(() => ({
        now: () => Promise.resolve({ ok: true }),
        stop: one.stop,
        state: () => ({ is: "current", since: 0 }),
      })),
    };
    made.push(one);
    return { ...one, close: vi.fn() };
  }) as unknown as typeof liveLists;
  let server: HomeServer | undefined;
  let whose: Whose | undefined;
  const typed = document.createElement("input");
  const start = vi.fn((root: HTMLElement, given: HomeServer) => {
    server = given;
    const shown = document.createElement("p");
    shown.style.visibility = "visible"; // as a program can have it in its own rules
    shown.append("the moon");
    root.append(shown, typed);
  });
  openHome(
    app,
    {
      name: "Reel",
      client: (own) => {
        whose = own;
        return { terminalsAll: () => 1 };
      },
      ...(hasAccounts && { accounts: "/api/auth" }),
      ...(isWithLists && { lists: { live: "/l", now: "/n", worker: "/w.js" } }),
      start,
      ...more,
    },
    life.signal,
    { auth: fake.client, make, reload, leave, ...around },
  );
  const started = (): Promise<void> =>
    until(() => {
      expect(start).toHaveBeenCalledOnce();
    });
  return { start, started, reload, leave, made, typed, whose: () => whose!, server: () => server! };
}
/** Whether a person sees or reaches anything of the home. */
const isCovered = (): boolean => {
  const { x, y } = { x: innerWidth / 2, y: innerHeight / 2 };
  const [top] = document.elementsFromPoint(x, y);
  const front = [...app.children].find((one) => one.matches("dialog:modal"));
  return front !== undefined && top !== undefined && front.contains(top) && home().inert;
};
const home = (): HTMLElement =>
  [...app.children].find(
    (one): one is HTMLElement => one instanceof HTMLElement && one.style.display === "contents",
  )!;

describe("a home in an app with accounts", () => {
  test("starts at once for whoever is signed in, and loads no sign-in", async () => {
    const { started, server, whose } = open(new Fake().always("me", mika));
    await started();
    expect(app.textContent).toBe("the moon");
    expect(gate()).toBeNull();
    expect(server().client).toHaveProperty("terminalsAll");
    expect(server().lists).toBeUndefined();
    expect(whose().opts({ keepalive: true })).toEqual({ keepalive: true, expect: "mika's" });
  });

  test("asks for the sign-in first, and starts after it", async () => {
    const fake = new Fake().answer("me", nobody, nobody).always("me", mika);
    const { start, started, whose } = open(fake);
    await until(() => {
      expect(title()).toBe("Sign in");
    });
    expect(start).not.toHaveBeenCalled();
    expect(whose().opts()).toEqual({});
    await signIn();
    await started();
    expect(app.textContent).toBe("the moon");
    expect(gate()).toBeNull();
    expect(whose().account()).toBe("mika's");
  });

  test("covers the home at once when the sign-in may have ended, before anybody answers", async () => {
    const fake = new Fake().always("me", mika);
    const { started, server, typed } = open(fake);
    await started();
    typed.focus();
    const release = fake.hold("me");
    const again = vi.fn();
    Promise.all([server().account?.ended(), server().account?.ended()])
      .then(again)
      .catch(reportError);
    expect(isCovered()).toBe(true);
    const heard = vi.fn();
    document.addEventListener("keydown", heard, { signal: life.signal });
    await userEvent.keyboard("ls{Escape}{Escape}");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(typed.value).toBe("");
    expect(heard).not.toHaveBeenCalled();
    expect(isCovered()).toBe(true);
    release();
    await until(() => {
      expect(again).toHaveBeenCalledOnce();
    });
    expect(isCovered()).toBe(false);
    expect(document.activeElement).toBe(typed);
  });

  test("keeps what the home has elsewhere on the page out of reach, and what is typed from it", async () => {
    const fake = new Fake().answer("me", mika).always("me", nobody);
    const { started, server } = open(fake);
    await started();
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    life.signal.addEventListener("abort", () => {
      elsewhere.remove();
    });
    const heard = vi.fn();
    for (const type of ["keydown", "beforeinput", "paste"]) {
      document.addEventListener(type, heard, { signal: life.signal });
    }
    server().account?.ended().catch(reportError);
    await until(() => {
      expect(title()).toBe("Sign in");
    });
    elsewhere.focus();
    expect(document.activeElement).not.toBe(elsewhere);
    const field = app.querySelector<HTMLInputElement>('input[autocomplete~="username"]')!;
    await userEvent.type(field, "mika");
    expect(field.value).toBe("mika");
    expect(heard).not.toHaveBeenCalled();
  });

  test("leaves an open dialog of the home as it was, with what was typed into it", async () => {
    const fake = new Fake().always("me", mika);
    const { started, server } = open(fake);
    await started();
    const dialog = document.createElement("dialog");
    const field = document.createElement("input");
    dialog.append(field);
    home().append(dialog);
    dialog.showModal();
    await userEvent.type(field, "half a");
    const release = fake.hold("me");
    server().account?.ended().catch(reportError);
    expect(isCovered()).toBe(true);
    expect(document.activeElement).not.toBe(field);
    release();
    await until(() => {
      expect(isCovered()).toBe(false);
    });
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard(" word");
    expect(field.value).toBe("half a word");
  });

  test("says that it asks who is there when the answer takes long", async () => {
    const fake = new Fake().always("me", mika);
    const { started, server } = open(fake);
    await started();
    const release = fake.hold("me");
    server().account?.ended().catch(reportError);
    const words = (): string | undefined => app.querySelector("[role=status]")?.textContent;
    expect(words()).toBeUndefined();
    await until(() => {
      expect(words()).toBe("Checking who is signed in…");
    });
    release();
    await until(() => {
      expect(isCovered()).toBe(false);
    });
  });

  test("says that the sign-in could not be loaded, and loads it once more when it is wanted again", async () => {
    const fake = new Fake().answer("me", mika).always("me", mika);
    const screens = () =>
      Promise.all([import("./door.ts"), import("../../../src/screens/account/account.js")]);
    const load = vi.fn(screens).mockRejectedValueOnce(new TypeError("gone"));
    const told = vi.fn((event: ErrorEvent) => {
      event.preventDefault();
    });
    window.addEventListener("error", told, { signal: life.signal });
    const { started, server, reload } = open(fake, false, { load });
    await started();
    localStorage.setItem("cp-person:mika's:lines", "of mika");
    const again = vi.fn();
    server().account?.ended().then(again).catch(reportError);
    await until(() => {
      expect(app.querySelector("[role=alert]")?.textContent).toBe(
        "The sign-in could not be loaded.",
      );
    });
    app.querySelector<HTMLElement>("dialog button")?.click();
    expect(reload).toHaveBeenCalledOnce();
    expect(localStorage.getItem("cp-person:mika's:lines")).toBeNull();
    expect(told).toHaveBeenCalledOnce();
    server().account?.ended().catch(reportError);
    await until(() => {
      expect(again).toHaveBeenCalledOnce();
    });
    expect(isCovered()).toBe(false);
  });

  test("deletes what was kept where nobody is signed in, also when the sign-in does not load", async () => {
    localStorage.setItem("cp-person:lines", "of mika");
    const load = vi.fn().mockRejectedValue(new TypeError("gone"));
    window.addEventListener(
      "error",
      (event) => {
        event.preventDefault();
      },
      { signal: life.signal },
    );
    open(new Fake().always("me", nobody), false, { load });
    await until(() => {
      expect(app.querySelector("[role=alert]")).not.toBeNull();
    });
    expect(localStorage.getItem("cp-person:lines")).toBeNull();
  });

  test("takes the title and the messages of the home away, and brings them back", async () => {
    const fake = new Fake().always("me", mika);
    const { started, server } = open(fake);
    await started();
    document.title = "notes.txt";
    const message = toast({ title: "notes.txt is saved", sticky: true });
    const shown = (): boolean =>
      [...document.querySelectorAll(".cp-toast-slot")].some(
        (one) => one.textContent.includes("notes.txt is saved") && one.checkVisibility(),
      );
    expect(shown()).toBe(true);
    const release = fake.hold("me");
    server().account?.ended().catch(reportError);
    expect(server().account?.isAway()).toBe(true);
    expect(document.title).toBe("Reel");
    await new Promise((over) => setTimeout(over, 100)); // ui moves its messages into the dialog
    expect(shown()).toBe(false);
    document.title = "diary.txt";
    await until(() => {
      expect(document.title).toBe("Reel");
    });
    document.title = "Reel"; // as a program names its page while there is nothing to say
    await new Promise((over) => setTimeout(over));
    document.title = "diary.txt";
    release();
    await until(() => {
      expect(isCovered()).toBe(false);
    });
    expect(server().account?.isAway()).toBe(false);
    expect(document.title).toBe("diary.txt");
    await until(() => {
      expect(shown()).toBe(true);
    });
    expect(app.querySelector(".cp-toaster")).toBeNull();
    message.dismiss();
  });

  test("deletes what was kept for another person before it starts", async () => {
    localStorage.setItem("cp-person:another:lines", "of another");
    localStorage.setItem("cp-person:mika's:lines", "of mika");
    const { started, server } = open(new Fake().always("me", mika));
    await started();
    expect(Object.keys(localStorage).filter((key) => key.startsWith("cp-person"))).toEqual([
      "cp-person:mika's:lines",
    ]);
    expect(server().account?.keptUnder).toBe("cp-person:mika's:");
  });

  test("starts for nobody when another person signs in while it asks for the first", async () => {
    const fake = new Fake().answer("me", nobody, nobody, mika).always("me", somebodyElse);
    const { start, reload } = open(fake);
    await signIn();
    await until(() => {
      expect(reload).toHaveBeenCalled();
    });
    expect(start).not.toHaveBeenCalled();
  });

  test("goes on with the home after the next sign-in of the same person", async () => {
    const fake = new Fake().answer("me", mika, nobody).always("me", mika);
    const { start, started, server, reload } = open(fake);
    await started();
    const again = vi.fn();
    server().account?.ended().then(again).catch(reportError);
    await signIn();
    await until(() => {
      expect(again).toHaveBeenCalledOnce();
    });
    expect(isCovered()).toBe(false);
    expect(start).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  test("loads the page anew for another person, and never sends for them", async () => {
    const fake = new Fake().answer("me", mika).always("me", somebodyElse);
    const { started, reload, whose } = open(fake);
    await started();
    accountChanged();
    expect(isCovered()).toBe(true);
    await until(() => {
      expect(reload).toHaveBeenCalled();
    });
    expect(isCovered()).toBe(true);
    expect(whose().account()).toBe("mika's");
  });

  test("covers a page that the browser keeps, and asks when it shows it again", async () => {
    const fake = new Fake().answer("me", mika).always("me", somebodyElse);
    const { started, reload, server } = open(fake);
    await started();
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    expect(isCovered()).toBe(false);
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    expect(isCovered()).toBe(true);
    // The program can still save, as it does when a page is left.
    expect(server().account?.isAway()).toBe(false);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(server().account?.isAway()).toBe(true);
    await until(() => {
      expect(reload).toHaveBeenCalled();
    });
  });

  test("says that the server is away, and goes on when somebody asks again", async () => {
    const fake = new Fake().answer("me", mika, noAnswer).always("me", mika);
    const { started, server } = open(fake);
    await started();
    const again = vi.fn();
    server().account?.ended().then(again).catch(reportError);
    await until(() => {
      expect(app.querySelector("[role=alert]")?.textContent).toBe("The server cannot be reached.");
    });
    app.querySelector<HTMLElement>(".cp-gate button")?.click();
    await until(() => {
      expect(again).toHaveBeenCalledOnce();
    });
  });

  test("has the person's own page for the settings of the home", async () => {
    const { started, server } = open(new Fake().always("me", mika));
    await started();
    const [account] = server().account?.sections ?? [];
    expect(account).toMatchObject({ name: "account", label: "Account and security" });
    const box = document.createElement("div");
    app.append(box);
    await account?.open(box, { signal: life.signal, waits: vi.fn(), within: () => false });
    await until(() => {
      expect(box.textContent).toContain("Signed in as mika");
    });
  });

  test("shows the lists once more after a sign-in, each of them once", async () => {
    const fake = new Fake().always("me", mika);
    const { started, server, made } = open(fake, true);
    await started();
    const list = { read: vi.fn(), draw: vi.fn(), clear: vi.fn() };
    const other = { ...list };
    const { lists } = server();
    lists?.show(list);
    lists?.show({ ...list }).stop();
    const release = fake.hold("me");
    made[0]?.onAccount();
    // Nothing is read for whoever that may be until it is known.
    const late = lists?.show(other);
    const now = late?.now();
    const gone = lists?.show({ ...list });
    gone?.stop();
    expect(made).toHaveLength(1);
    expect(made[0]?.show).toHaveBeenCalledTimes(2);
    release();
    expect(await now).toEqual({ ok: true });
    expect(await gone?.now()).toEqual({ ok: false, why: "stopped" });
    expect(made).toHaveLength(2);
    expect(made[1]?.show.mock.calls).toEqual([[list], [other]]);
  });

  describe("in an app with a first start", () => {
    const before = location.href;
    beforeEach(() => {
      history.replaceState(null, "", "/");
    });
    afterEach(() => {
      history.replaceState(null, "", before);
    });
    /** The settings of an app that lacks one of `missing`. */
    const first = (missing: readonly (readonly string[])[]): NonNullable<HomeOptions["first"]> => {
      const headers = { "Content-Type": "application/json", "Wire-Version": "1.0" };
      vi.stubGlobal("fetch", () =>
        Promise.resolve(new Response(JSON.stringify({ missing }), { headers })),
      );
      return {
        steps: ["mail"],
        sections: {
          request: () => ({
            method: "GET",
            wire: "1.0",
            operation: "settings.sections",
            route: "GET /api/settings/sections",
            path: "/api/settings/sections",
            answers: { 200: { body: "json" } },
            codes: [],
            noEffect: [],
            preLookup: [],
          }),
          decode: (value) => value,
        },
      };
    };

    test("leads to the described setup while nobody has set the app up", async () => {
      const isNew = ok({ ...everyMethod, setup_required: true });
      const fake = new Fake().always("me", nobody).always("state", isNew);
      const { leave, start } = open(fake, false, {}, { first: first([]) });
      await until(() => {
        expect(leave).toHaveBeenCalledExactlyOnceWith("/setup?next=%2F");
      });
      expect(start).not.toHaveBeenCalled();
    });

    test("leads there when the app lacks what a step can set", async () => {
      const fake = new Fake().always("me", mika);
      const { leave, start } = open(fake, false, {}, { first: first([["mail"], ["disks"]]) });
      await until(() => {
        expect(leave).toHaveBeenCalledExactlyOnceWith("/setup?next=%2F");
      });
      // Nothing of the program is lost, since it has not begun.
      expect(start).not.toHaveBeenCalled();
    });

    test("keeps what stands behind the address, and does without accounts too", async () => {
      history.replaceState(null, "", "?view=all#token=abc");
      const { leave, start } = open(new Fake(), false, {}, { first: first([["mail"]]) }, false);
      await until(() => {
        expect(leave).toHaveBeenCalledExactlyOnceWith("/settings?next=%2F%3Fview%3Dall#token=abc");
      });
      expect(start).not.toHaveBeenCalled();
    });

    test("starts when the server does not say it in time, and stays then", async () => {
      const lacking = first([["mail"]]);
      vi.stubGlobal(
        "fetch",
        (input: RequestInfo, init?: RequestInit) =>
          new Promise((_, reject) => {
            const { signal } = new Request(input, init);
            signal.addEventListener("abort", () => {
              reject(signal.reason as Error);
            });
          }),
      );
      const { leave, started } = open(new Fake().always("me", mika), false, {}, { first: lacking });
      await started();
      expect(leave).not.toHaveBeenCalled();
    });

    test("stays when no step can set what the app lacks", async () => {
      const fake = new Fake().always("me", mika);
      const { leave, started } = open(fake, false, {}, { first: first([["disks"]]) });
      await started();
      await new Promise((over) => setTimeout(over, 200));
      expect(leave).not.toHaveBeenCalled();
    });
  });
});
