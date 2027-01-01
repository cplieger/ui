import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import { accountChanged, createFetch, onAccountChanged } from "@cplieger/reactive/fetch";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { userEvent } from "vitest/browser";

import { trustedDevice } from "../../../src/screens/account/account.js";
import {
  everyMethod,
  Fake,
  meWith,
  MIKA,
  noAnswer,
  ok,
  refuse,
} from "../../../src/screens/account/test-helpers/fake.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { Answer } from "./calls.ts";
import { door, doorOf, type Behind, type Door } from "./door.ts";
import { watching } from "./naming.ts";

useSystemSheet();

const BEFORE = location.href;
const nobody = refuse(401, "auth_required");
const mika = ok(meWith());
let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
});
// WebKit takes 100 changes of the address in ten seconds.
afterAll(() => {
  history.replaceState(null, "", BEFORE);
});
afterEach(() => {
  life.abort();
  host.remove();
  resetActionFramework();
});

/** The door of an app at `address`. */
function at(address: string, fake: Fake, more: Partial<Behind> = {}) {
  history.replaceState(null, "", address);
  const hide = vi.fn<(isHidden: boolean) => void>();
  const reload = vi.fn();
  const leave = vi.fn<(address: string) => void>();
  const own: Door = door(fake.client, trustedDevice(), {
    name: "Reel",
    host,
    hide,
    reload,
    leave,
    signal: life.signal,
    ...more,
  });
  const admitted = vi.fn();
  own.admit().then(admitted).catch(reportError);
  return { own, hide, reload, leave, admitted };
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });
const title = (): string | undefined => host.querySelector("h1")?.textContent;
const field = (name: string): HTMLInputElement =>
  host.querySelector<HTMLInputElement>(`input[autocomplete~="${name}"]`)!;
const signIn = async (): Promise<void> => {
  await until(() => expect(title()).toBe("Sign in"));
  await userEvent.fill(field("username"), "mika@films.example");
  await userEvent.fill(field("current-password"), "a long enough password");
  await userEvent.keyboard("{Enter}");
};

describe("the door of an app", () => {
  test("lets in whoever is signed in, and shows nothing of itself", async () => {
    const { admitted } = at("/films?q=heat", new Fake().always("me", mika));
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    expect(host.childElementCount).toBe(0);
    expect(location.pathname + location.search).toBe("/films?q=heat");
  });

  test.each([
    ["/sign-in", true, "/"],
    ["/sign-in?next=%2F%3Fview%3Dall", true, "/?view=all"],
    ["/sign-in?next=%2Ffilms", true, undefined],
    ["/sign-in", false, undefined],
  ])("at %s of an app whose home is a program (%s) goes on to %s", async (address, isHome, to) => {
    history.replaceState(null, "", address);
    const home = vi.fn();
    const admitted = vi.fn();
    const client = new Fake().always("me", mika).client;
    const behind = {
      name: "Reel",
      host,
      hide: vi.fn(),
      ...(isHome && { home }),
      signal: life.signal,
    };
    door(client, trustedDevice(), behind).admit().then(admitted).catch(reportError);
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    expect(home.mock.calls).toEqual(to === undefined ? [] : [[to]]);
  });

  test("deletes what was kept for a person once nobody or somebody else is there", async () => {
    const named = { ...mika, headers: new Headers({ "Account-Hint": '"mika"' }) };
    const other = { ...mika, headers: new Headers({ "Account-Hint": '"another"' }) };
    const kept = (): boolean =>
      Object.keys(localStorage).some((key) => key.startsWith("cp-person:"));
    const enter = async (answer: typeof named, isKept: boolean): Promise<void> => {
      const own = new AbortController();
      const behind = { name: "Reel", host, hide: vi.fn(), signal: own.signal };
      await door(new Fake().always("me", answer).client, trustedDevice(), behind).admit();
      expect(kept()).toBe(isKept);
      own.abort();
    };
    localStorage.setItem("cp-theme", "dark");
    localStorage.setItem("cp-person:lines", "of before there were accounts");
    await enter(named, false);
    localStorage.setItem("cp-person:mika:lines", "of mika");
    await enter(named, true);
    await enter(other, false);
    localStorage.setItem("cp-person:another:lines", "of another");
    const behind = { name: "Reel", host, hide: vi.fn(), signal: life.signal };
    door(new Fake().always("me", nobody).client, trustedDevice(), behind).ask();
    await until(() => expect(kept()).toBe(false));
    expect(localStorage.getItem("cp-theme")).toBe("dark");
    localStorage.clear();
  });

  test("asks for the sign-in where nobody is, and leads on to the same address", async () => {
    const fake = new Fake().answer("me", nobody).always("me", mika);
    const { admitted, hide } = at("/films?q=heat", fake);
    await until(() => expect(title()).toBe("Sign in"));
    expect(hide).toHaveBeenLastCalledWith(true);
    expect(admitted).not.toHaveBeenCalled();
    const told = vi.fn();
    life.signal.addEventListener("abort", onAccountChanged(told));
    await signIn();
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    // The other tabs hear that somebody else may be there now.
    expect(told).toHaveBeenCalledOnce();
    expect(host.childElementCount).toBe(0);
    expect(hide).toHaveBeenLastCalledWith(false);
    expect(location.pathname + location.search).toBe("/films?q=heat");
  });

  test.each([
    ["/sign-in?next=%2Ffilms%2F7", "/films/7"],
    ["/sign-in?next=https%3A%2F%2Felsewhere.example", "/"],
    ["/invite", "/"],
  ])("leaves %s for %s once somebody is in", async (address, next) => {
    const { admitted } = at(address, new Fake().always("me", mika));
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    expect(location.pathname).toBe(next);
  });

  test("opens the first setup, an invite and a registration", async () => {
    const setup = { ...everyMethod, setup_required: true };
    at("/films", new Fake().always("me", nobody).always("state", ok(setup)));
    await until(() => expect(title()).toBe("Set up Reel"));
    life.abort();
    life = new AbortController();
    at("/invite", new Fake().always("me", nobody));
    await until(() => expect(title()).toBe("Join Reel"));
    life.abort();
    life = new AbortController();
    const free = { ...everyMethod, registration: "open" } as const;
    at("/register", new Fake().always("me", nobody).always("state", ok(free)));
    await until(() => expect(title()).toContain("Create your Reel account"));
  });

  test("says that the server cannot be reached, and asks again by a press", async () => {
    const fake = new Fake().answer("me", noAnswer as never).always("me", mika);
    const { admitted } = at("/films", fake);
    await until(() => expect(host.textContent).toContain("The server cannot be reached."));
    host.querySelector("button")?.click();
    await until(() => expect(admitted).toHaveBeenCalledOnce());
  });

  test("stands over the page when a sign-in ends, and goes for the same person", async () => {
    const fake = new Fake().answer("me", mika).always("me", nobody);
    const { own, hide, reload, admitted } = at("/films", fake);
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    hide.mockClear();
    own.ask();
    // Nobody waits for the server's answer before the page goes.
    expect(hide).toHaveBeenLastCalledWith(true);
    own.ask();
    await until(() => expect(title()).toBe("Sign in"));
    expect(host.querySelectorAll(".cp-gate")).toHaveLength(1);
    expect(host.textContent).toContain("ended");
    await userEvent.fill(field("username"), "mika@films.example");
    // A read that is refused meanwhile takes nothing away that was typed.
    own.ask();
    await until(() => expect(fake.named("me")).toHaveLength(4));
    expect(field("username").value).toBe("mika@films.example");
    fake.always("me", mika);
    await signIn();
    await until(() => expect(hide).toHaveBeenLastCalledWith(false));
    expect(host.childElementCount).toBe(0);
    expect(reload).not.toHaveBeenCalled();
  });

  test("signs out, leaves nothing of the page, and tells the other tabs", async () => {
    const fake = new Fake().answer("me", mika).always("me", nobody).always("logout", ok(undefined));
    const { own, hide, leave, admitted } = at("/films", fake);
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    expect(own.person()?.user.username).toBe("mika");
    const told = vi.fn();
    life.signal.addEventListener("abort", onAccountChanged(told));
    expect(await own.signOut()).toBeUndefined();
    expect(leave).not.toHaveBeenCalled();
    own.gone({ reason: "signed-out" });
    expect(leave).toHaveBeenCalledExactlyOnceWith("/sign-in?arrived=signed-out");
    expect(hide).toHaveBeenLastCalledWith(true);
    expect(told).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("You are signed out.");
    // The window is on its way, so nobody asks who is there any more.
    expect(fake.named("me")).toHaveLength(1);
  });

  test("asks who is there when a screen hears of another account, once", async () => {
    const other = ok(meWith({}, { user: { ...MIKA, id: 2 } }));
    const fake = new Fake().answer("me", mika).always("me", other);
    const { own, reload, admitted } = at("/films", fake);
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    own.other();
    own.other();
    await until(() => expect(reload).toHaveBeenCalledOnce());
    expect(fake.named("me")).toHaveLength(2);
    await own.renew();
    await until(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  test("learns by asking again how the same person is called now", async () => {
    const renamed = ok(meWith({}, { user: { ...MIKA, display_name: "Mika H." } }));
    const { own, admitted } = at(
      "/films",
      new Fake().answer("me", mika, renamed).always("me", noAnswer as never),
    );
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    await own.renew();
    expect(own.person()?.user.display_name).toBe("Mika H.");
    await own.renew();
    expect(own.person()?.user.display_name).toBe("Mika H.");
  });

  test("says that the person is still signed in when the server gave no answer", async () => {
    const fake = new Fake().always("me", mika).always("logout", noAnswer as never);
    const { own, hide, admitted } = at("/films", fake);
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    hide.mockClear();
    expect(await own.signOut()).toContain("still signed in");
    expect(hide).not.toHaveBeenCalled();
  });

  test("begins everything anew when another person is there", async () => {
    const other = ok(meWith({}, { user: { ...MIKA, id: 2 } }));
    const { own, reload, hide, admitted } = at(
      "/films",
      new Fake().answer("me", mika).always("me", other),
    );
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    hide.mockClear();
    own.ask();
    await until(() => expect(reload).toHaveBeenCalledOnce());
    // Whoever stays when the browser asks does not stand before an empty page.
    expect(host.textContent).toContain("Somebody else is signed in now.");
    host.querySelector("button")?.click();
    expect(reload).toHaveBeenCalledTimes(2);
    // The last person's page is never seen again.
    expect(new Set(hide.mock.calls.flat())).toEqual(new Set([true]));
  });

  test("shows no page while nobody can say who is there, and gives it back then", async () => {
    const fake = new Fake().answer("me", mika, noAnswer as never).always("me", mika);
    const { own, hide, admitted } = at("/films", fake);
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    own.ask();
    await until(() => expect(host.textContent).toContain("The server cannot be reached."));
    expect(hide).toHaveBeenLastCalledWith(true);
    host.querySelector("button")?.click();
    await until(() => expect(hide).toHaveBeenLastCalledWith(false));
    expect(host.childElementCount).toBe(0);
  });
});

describe("the first start of an app", () => {
  const isNew = ok({ ...everyMethod, setup_required: true });
  /** The app's own first start, whose account mika has just made. */
  const begun = async (fake: Fake) => {
    const setup = vi.fn<NonNullable<Behind["setup"]>>((panel) => {
      panel.textContent = "Step 1";
    });
    const all = at("/films?q=heat", fake.answer("me", nobody).always("state", isNew), { setup });
    await until(() => expect(setup).toHaveBeenCalledOnce());
    const start = setup.mock.calls[0]![1];
    fake.always("me", mika);
    await start.learn();
    return { ...all, setup, start };
  };

  test("lets nobody in before it is done, whatever the other tabs say", async () => {
    const fake = new Fake();
    const { own, admitted, start, setup } = await begun(fake);
    expect(own.person()?.user.username).toBe("mika");
    accountChanged();
    await until(() => expect(fake.named("me")).toHaveLength(3));
    await new Promise((over) => setTimeout(over, 50));
    expect(host.textContent).toContain("Step 1");
    expect(admitted).not.toHaveBeenCalled();
    start.done();
    await until(() => expect(admitted).toHaveBeenCalledOnce());
    expect(host.childElementCount).toBe(0);
    expect(setup).toHaveBeenCalledOnce();
    expect(location.pathname + location.search).toBe("/films?q=heat");
  });

  test("asks for the sign-in when that has ended meanwhile, and goes into the app then", async () => {
    const fake = new Fake();
    const { own, admitted, start } = await begun(fake);
    fake.always("me", nobody).always("state", ok(everyMethod));
    own.ask();
    await until(() => expect(title()).toBe("Sign in"));
    expect(host.textContent).toContain("ended");
    expect(start.signal.aborted).toBe(true);
    fake.always("me", mika);
    await signIn();
    await until(() => expect(admitted).toHaveBeenCalledOnce());
  });
});

describe("the calls of access's client", () => {
  // The real client over the real transport: each alone can be right while the two do not fit.
  test("name the account in a write, and begin anew when another one is there", async () => {
    const sent: [address: string, expected: string | null][] = [];
    let hint = "ada";
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const address = `${request.method} ${new URL(request.url).pathname}`;
      sent.push([address, request.headers.get("Account-Expect")]);
      const answers: Readonly<Record<string, unknown>> = {
        "GET /api/auth/me": meWith(),
        "GET /api/auth/state": everyMethod,
      };
      const body = answers[address];
      return Promise.resolve(
        new Response(body === undefined ? null : JSON.stringify(body), {
          status: body === undefined ? 204 : 200,
          headers: { "Content-Type": "application/json", "Account-Hint": `"${hint}"` },
        }),
      );
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    history.replaceState(null, "", "/films");
    const reload = vi.fn();
    const behind = { name: "Reel", host, hide: vi.fn(), reload, signal: life.signal };
    const own = doorOf("/api/auth")(behind);
    await own.admit();
    hint = "bob";
    own.ask();
    await until(() => expect(reload).toHaveBeenCalledOnce());
    expect(host.textContent).toContain("Somebody else is signed in now.");
    reload.mockClear();
    hint = "ada";
    expect(await own.signOut()).toBeUndefined();
    expect(sent.filter(([address]) => address.startsWith("POST"))).toEqual([
      ["POST /api/auth/logout", '"ada"'],
    ]);
    expect(reload).not.toHaveBeenCalled();
  });

  test("begin the page anew when the server names another account", async () => {
    const answer = (hint: string): Response =>
      new Response(JSON.stringify(meWith()), {
        headers: { "Content-Type": "application/json", "Account-Hint": `"${hint}"` },
      });
    const other = vi.fn();
    const ask = vi.fn();
    const who = { account: "ada" as string | undefined };
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(answer("bob")));
    const transport = watching(createFetch({ fetchFn }), () => ({
      account: () => who.account,
      other,
      ask,
    }));
    await transport.requestRaw("GET", "/api/auth/keys", {});
    expect(other).not.toHaveBeenCalled();
    await transport.requestRaw("GET", "/api/auth/me", {});
    expect(other).toHaveBeenCalledOnce();
    who.account = undefined;
    await transport.requestRaw("GET", "/api/auth/me", {});
    expect(other).toHaveBeenCalledOnce();
    fetchFn.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ code: "account_mismatch", message: "", remediation: "", request_id: "1" }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    await transport.requestRaw("POST", "/api/auth/keys", {});
    expect(ask).toHaveBeenCalledOnce();
    expect(other).toHaveBeenCalledOnce();
  });
});

describe("a call that wants a fresh sign-in", () => {
  const done: Answer = { ok: true, status: 200, data: "done", headers: new Headers() };
  const recent: Answer = {
    ok: false,
    failure: "http",
    status: 403,
    code: "auth_recent_auth_required",
    noEffect: true,
    preLookup: true,
    envelope: {
      code: "auth_recent_auth_required",
      message: "",
      remediation: "",
      request_id: "1",
    },
    headers: new Headers(),
    mayHaveRun: false,
  };

  test("is sent once where nothing is wanted, and its answer comes back as it is", async () => {
    const { own } = at("/films", new Fake().always("me", mika));
    const send = vi.fn(() => Promise.resolve(done));
    expect(await own.confirm(send)).toBe(done);
    expect(send).toHaveBeenCalledOnce();
  });

  test("asks who it is and sends it once more, or not where the person stops", async () => {
    const { own } = at("/films", new Fake().always("me", mika));
    const send = vi
      .fn<() => Promise<Answer>>()
      .mockResolvedValue(done)
      .mockResolvedValueOnce(recent);
    const first = own.confirm(send);
    await until(() => expect(document.querySelector("dialog[open]")).not.toBeNull());
    await userEvent.keyboard("{Escape}");
    expect(await first).toBeUndefined();
    expect(send).toHaveBeenCalledOnce();
  });
});
