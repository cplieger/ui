import type { liveLists } from "@cplieger/httpwire/lists";
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { accountChanged } from "@cplieger/reactive/fetch";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";

import {
  Fake,
  meWith,
  noAnswer,
  ok,
  refuse,
} from "../../../src/screens/account/test-helpers/fake.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import { openHome, type HomeServer } from "./home.ts";

useSystemSheet();

const nobody = refuse(401, "auth_required");
const mika = ok(meWith());
const somebodyElse = ok({ ...meWith(), user: { ...meWith().user, id: 99 } });
let app: HTMLElement;
let life: AbortController;
beforeEach(() => {
  app = document.createElement("div");
  document.body.append(app);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  app.remove();
  resetActionFramework();
});

const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5000 });
const title = (): string | undefined => app.querySelector("h1")?.textContent;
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

/** Opens a home that writes "the moon", over `fake` in place of the server. */
function open(fake: Fake, isWithLists = false) {
  const reload = vi.fn();
  const pause = vi.fn(() => Promise.resolve());
  const made: { onAccount: () => void; show: ReturnType<typeof vi.fn>; stop: () => void }[] = [];
  const make = ((options: { onAccount: () => void }) => {
    const one = {
      onAccount: options.onAccount,
      stop: vi.fn(),
      show: vi.fn(() => ({ now: () => Promise.resolve({ ok: true }), stop: one.stop, state: {} })),
    };
    made.push(one);
    return { ...one, close: vi.fn() };
  }) as unknown as typeof liveLists;
  let server: HomeServer | undefined;
  const start = vi.fn((root: HTMLElement, given: HomeServer) => {
    server = given;
    root.append("the moon");
  });
  openHome(
    app,
    {
      name: "Reel",
      client: () => ({ terminalsAll: () => 1 }),
      accounts: "/api/auth",
      ...(isWithLists && { lists: { live: "/l", now: "/n", worker: "/w.js" } }),
      start,
    },
    life.signal,
    { auth: fake.client, make, reload, pause },
  );
  return { start, reload, pause, made, server: (): HomeServer => server! };
}

describe("a home in an app with accounts", () => {
  test("starts at once for whoever is signed in, and loads no sign-in", async () => {
    const { start, server } = open(new Fake().always("me", mika));
    await until(() => {
      expect(start).toHaveBeenCalledOnce();
    });
    expect(app.textContent).toBe("the moon");
    expect(app.querySelector(".cp-gate")).toBeNull();
    expect(server().client).toHaveProperty("terminalsAll");
    expect(server().lists).toBeUndefined();
  });

  test("asks for the sign-in first, and starts after it", async () => {
    const { start } = open(new Fake().answer("me", nobody, nobody).always("me", mika));
    await until(() => {
      expect(title()).toBe("Sign in");
    });
    expect(start).not.toHaveBeenCalled();
    await signIn();
    await until(() => {
      expect(app.textContent).toBe("the moon");
    });
    expect(app.querySelector(".cp-gate")).toBeNull();
  });

  test("covers the home when the sign-in has ended, and goes on with it after the next", async () => {
    const fake = new Fake().answer("me", mika, nobody, nobody).always("me", mika);
    const { start, server, reload } = open(fake);
    await until(() => {
      expect(start).toHaveBeenCalledOnce();
    });
    const again = vi.fn();
    const ended = [server().account?.ended(), server().account?.ended()];
    Promise.all(ended).then(again).catch(reportError);
    await until(() => {
      expect(title()).toBe("Sign in");
    });
    const home = [...app.children].find((one) => one.textContent === "the moon")!;
    expect(home).toHaveProperty("inert", true);
    expect(getComputedStyle(home).visibility).toBe("hidden");
    expect(again).not.toHaveBeenCalled();
    await signIn();
    await until(() => {
      expect(again).toHaveBeenCalledOnce();
    });
    expect(getComputedStyle(home).visibility).toBe("visible");
    expect(home).toHaveProperty("inert", false);
    expect(start).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  test("has the person's own page for the settings of the home", async () => {
    const { server } = open(new Fake().always("me", mika));
    await until(() => {
      expect(app.textContent).toBe("the moon");
    });
    const [account] = server().account?.sections ?? [];
    expect(account).toMatchObject({ name: "account", label: "Account" });
    const box = document.createElement("div");
    app.append(box);
    await account?.open(box, { signal: life.signal, waits: vi.fn(), within: () => false });
    await until(() => {
      expect(box.textContent).toContain("Signed in as mika");
    });
  });

  test("loads the page anew for another person", async () => {
    const fake = new Fake().answer("me", mika).always("me", somebodyElse);
    const { start, reload } = open(fake);
    await until(() => {
      expect(start).toHaveBeenCalledOnce();
    });
    accountChanged();
    await until(() => {
      expect(reload).toHaveBeenCalled();
    });
    expect(start).toHaveBeenCalledOnce();
  });

  test("leaves the home in sight while the server is away", async () => {
    const fake = new Fake().answer("me", mika, noAnswer, noAnswer).always("me", mika);
    const { start, server, pause } = open(fake);
    await until(() => {
      expect(start).toHaveBeenCalledOnce();
    });
    await server().account?.ended();
    expect(pause).toHaveBeenCalledTimes(2);
    expect(app.querySelector(".cp-gate")).toBeNull();
    expect(app.textContent).toBe("the moon");
  });

  test("shows the lists once more after a sign-in, but for those that have stopped", async () => {
    const fake = new Fake().always("me", mika);
    const { start, server, made } = open(fake, true);
    await until(() => {
      expect(start).toHaveBeenCalledOnce();
    });
    const list = { read: vi.fn(), draw: vi.fn(), clear: vi.fn() };
    const { lists } = server();
    lists?.show(list);
    lists?.show({ ...list }).stop();
    expect(made).toHaveLength(1);
    expect(made[0]?.show).toHaveBeenCalledTimes(2);
    made[0]?.onAccount();
    await until(() => {
      expect(made[1]?.show).toHaveBeenCalledOnce();
    });
    expect(made[1]?.show).toHaveBeenCalledWith(list);
  });
});
