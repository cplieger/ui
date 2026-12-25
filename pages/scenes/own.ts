/**
 * own.ts: scenes on an app with screens of its own: lists, items, forms, charts and messages, as a person uses them.
 * @module
 */

import { createECDH, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium, type Route } from "playwright";

import {
  atEnd,
  check,
  focus,
  follow,
  laptop,
  look,
  name,
  ok,
  PATIENCE,
  phone,
  raise,
  row,
  serve,
  until,
  type Seen,
} from "./tools.js";

declare global {
  /** How much later than it is a scene makes the page believe. */
  var late: number;
  /** What the icon of the app shows: a dot, a number, or nothing. */
  var icon: string | undefined;
  /** Set by a scene on a page that a load takes away. */
  var old: true | undefined;
}

export const scenes: Readonly<Record<string, () => Promise<Seen>>> = {
  /** One thing with its details, on parts of a page. */
  async about(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/12/about");
    await p.getByRole("heading", { level: 1, name: "Acrobats" }).waitFor();
    await check(p, "laptop-about-film");
    await p.goto("/titles/10/about");
    await p.getByRole("heading", { level: 1, name: "A Year in Lisbon" }).waitFor();
    await p.getByRole("heading", { name: "Episodes" }).waitFor();
    await p.getByText(/^Series, \d+ · English \d+ of \d+, French \d+ of \d+$/).waitFor();
    ok(
      (await p.getByRole("meter", { name: "French" }).getAttribute("aria-describedby")) !== null,
      "a bar for each language",
    );
    await check(p, "laptop-about");
    await p.getByRole("button", { name: "Search now" }).click();
    await p.locator("main .cp-heading-row").getByText("Searching").waitFor();
    ok((await p.getByRole("button", { name: "Search now" }).count()) === 0, "no second press");
    await p
      .locator("main .cp-heading-row")
      .getByText(/Complete|Gaps/)
      .waitFor({ timeout: 9000 });
    await p.getByRole("link", { name: "Change" }).click();
    await p.getByLabel("Note").waitFor();
    ok(new URL(p.url()).pathname === "/titles/10", p.url());
    await p.goBack();
    await p.getByRole("heading", { name: "Episodes" }).waitFor();
    await p.goto("/titles/99999/about");
    await p
      .getByRole("heading", { level: 1, name: "This title is no longer in the library." })
      .waitFor();
    return p;
  },
  /** Numbers, charts and a short list, each read and failing by itself. */
  async overview(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/overview");
    await p.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    await p.locator("figure.cp-chart svg").nth(1).waitFor();
    await p.getByRole("table").first().waitFor({ state: "attached" });
    await check(p, "laptop-overview");
    await p.getByRole("button", { name: "Table view" }).first().click();
    await p.getByRole("columnheader", { name: "Nothing found" }).waitFor();
    await check(p, "laptop-overview-table");
    await p.getByRole("link", { name: /^Gaps/ }).first().click();
    await p.getByRole("heading", { level: 1, name: "Library" }).waitFor();
    ok(new URL(p.url()).searchParams.get("state") === "gaps", p.url());
    await p.goBack();
    await p.getByRole("heading", { name: "Most missing" }).waitFor();
    await p.route("**/api/overview", (r) => r.abort());
    await p.reload();
    await p.getByRole("heading", { name: "This did not load" }).waitFor();
    await p.getByRole("heading", { name: "Most missing" }).waitFor();
    // the other part stands
    await p.unroute("**/api/overview");
    await p
      .getByRole("button", { name: "Try again" })
      .click({ timeout: 2000 })
      .catch(() => undefined);
    // a change elsewhere may have read it again already
    await p.locator("figure.cp-chart svg").first().waitFor();
    return p;
  },
  /** What comes while somebody looks, and while nobody does. */
  async messages(): Promise<Seen> {
    const own = await serve();
    const p = await look("about:blank", "about:blank");
    await p.addInitScript(() => {
      const now = performance.now.bind(performance);
      globalThis.late = 0;
      performance.now = () => now() + globalThis.late;
      Object.assign(Navigator.prototype, {
        setAppBadge: (n?: number) => {
          globalThis.icon = n === undefined ? "dot" : String(n);
          return Promise.resolve();
        },
        clearAppBadge: () => {
          globalThis.icon = "";
          return Promise.reject(new Error("as without the right to it"));
        },
      });
    });
    await p.goto(own.url);
    const icon = (is: RegExp): Promise<void> =>
      until(`the app's icon: ${is.source}`, async () =>
        is.test((await p.evaluate(() => globalThis.icon)) ?? "?"),
      );
    const bell = p.locator("header a", { has: p.locator("[data-cp-icon=bell]") });
    await bell.waitFor();
    ok((await bell.getAttribute("aria-label")) === "Messages", "nothing is new");
    await icon(/^$/);
    await p.keyboard.press("Shift");
    await raise(p, "damaged", 12, "a");
    const note = p
      .getByRole("region", { name: "Notifications" })
      .getByText("A subtitle file of Acrobats is damaged.");
    await note.waitFor();
    await check(p, "laptop-message-note");
    await until(
      "seen, for somebody is there",
      async () => (await bell.getAttribute("aria-label")) === "Messages",
    );
    await p.getByRole("button", { name: "Open", exact: true }).click();
    await p.getByRole("heading", { level: 1, name: "Acrobats" }).waitFor();
    await bell.focus();
    await p.evaluate(() => {
      globalThis.late += 120_000;
    });
    await raise(p, "source_down", 10, "b");
    await p
      .getByRole("region", { name: "Notifications" })
      .getByText("A source does not answer, so A Year in Lisbon")
      .waitFor();
    await p.waitForTimeout(500);
    ok(
      (await bell.getAttribute("aria-label")) === "Messages, 1 new",
      `nobody is there: ${await bell.getAttribute("aria-label")}`,
    );
    ok((await focus(p)) === "A Messages, 1 new", `the bell keeps the focus: ${await focus(p)}`);
    await icon(/^(dot|1)$/);
    await p.keyboard.press("Shift");
    await until(
      "seen, now that they are back",
      async () => (await bell.getAttribute("aria-label")) === "Messages",
    );
    await icon(/^$/);
    for (const i of [20, 21, 22, 23, 24]) {
      await raise(p, "damaged", i, `c${i}`);
    }
    await until("many are not a heap", async () => (await p.locator(".cp-toast").count()) <= 4);
    return p;
  },
  /** All of them, and what one wants to hear. */
  async messageList(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/account/messages");
    await p.getByRole("heading", { level: 1, name: "Messages" }).waitFor();
    await p.getByText("There are no messages.").waitFor();
    await check(p, "laptop-messages-none");
    await raise(p, "damaged", 12, "a");
    await raise(p, "source_down", 10, "b");
    await raise(p, "nothing_found", 13, "d");
    await raise(p, "signed_in", 12, "c");
    await p.getByRole("link", { name: "Somebody signed in as you with Acrobats." }).waitFor();
    await p.getByText("3 messages of the last 30 days").waitFor();
    ok((await p.locator("main li").filter({ hasText: "New" }).count()) === 3, "all three are new");
    await check(p, "laptop-messages");
    const wish = p.getByRole("combobox", { name: "What you want to hear" });
    ok(
      (await wish.locator("option").allInnerTexts()).join() ===
        "Only what is urgent,Only what is important,Everything usual,Custom",
      "the quietest comes first",
    );
    const box = p.getByRole("checkbox", { name: "A search found nothing" });
    await box.focus();
    await p.keyboard.press("Space");
    await p.getByText("4 messages of the last 30 days").waitFor();
    // The list is drawn once for the answer and once for the change.
    await until("the focus stays", () =>
      box.evaluate((x: HTMLInputElement) => x.checked && x === document.activeElement),
    );
    ok((await wish.inputValue()) === "own", "it is one's own choice now");
    await wish.selectOption("urgent");
    await p.getByText("2 messages of the last 30 days").waitFor();
    ok(
      await p.getByRole("checkbox", { name: /Somebody signed in as you/ }).isDisabled(),
      "one's own sign-in always comes",
    );
    await p.getByRole("link", { name: /^A source does not answer/ }).click();
    await p.getByRole("heading", { level: 1, name: "A Year in Lisbon" }).waitFor();
    return p;
  },
  /** What could not be shown was not seen. */
  async messagesNotShown(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/titles/12");
    await p.getByLabel("Note").waitFor();
    await p.route("**/api/messages/wish", (r) => r.abort());
    await p.goto("/account/messages");
    await p.getByRole("heading", { name: "This did not load" }).waitFor();
    await raise(p, "damaged", 12, "a");
    await p.waitForTimeout(600);
    await p.unroute("**/api/messages/wish");
    await p.getByRole("button", { name: "Try again" }).click();
    await p.locator("main li").filter({ hasText: "New" }).waitFor();
    return p;
  },
  async messagesOnPhone(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/account/messages", phone);
    await p.emulateMedia({ colorScheme: "dark" });
    await raise(p, "damaged", 12, "a");
    await raise(p, "source_down", 10, "b");
    await p.getByRole("link", { name: /^A source does not answer/ }).waitFor();
    await check(p, "phone-messages-dark");
    return p;
  },
  /** The installed app is open, and one of its shortcuts is pressed. */
  async shortcut(): Promise<Seen> {
    const own = await serve();
    if (name !== "chromium") {
      return look(own.url);
    } // the others give a test no way in
    // Only a browser with a person's own data installs an app.
    const dir = mkdtempSync(join(tmpdir(), "scene-"));
    const context = await chromium.launchPersistentContext(dir, { channel: "chromium" });
    atEnd(async () => {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const p = follow(await context.newPage());
    p.setDefaultTimeout(PATIENCE);
    await p.goto(own.url);
    await row(p, "Almanac").waitFor();
    const cdp = await context.newCDPSession(p);
    const manifestId = `${own.url}/`;
    const press = (path: string) =>
      cdp.send("PWA.launch", { manifestId, url: `${own.url}${path}` });
    await cdp.send("PWA.install", { manifestId, installUrlOrBundleUrl: manifestId });
    await press("/titles/12/about");
    await p.getByRole("heading", { level: 1, name: "Acrobats" }).waitFor();
    ok(new URL(p.url()).pathname === "/titles/12/about", `it leads there: ${p.url()}`);
    await p.goBack();
    await row(p, "Almanac").waitFor();
    // Unsaved changes are asked about first.
    await row(p, "Almanac").getByRole("link").click();
    await p.getByLabel("Name").fill("Almanac of the year");
    await press("/titles/12/about");
    await p.getByRole("button", { name: "Stay" }).click();
    ok((await p.getByLabel("Name").inputValue()) === "Almanac of the year", "nothing is lost");
    return p;
  },
  /** This browser too, with a pretended service of the browser. */
  async messageBrowser(): Promise<Seen> {
    const main = await serve();
    if (name !== "chromium") {
      return look(main.url);
    } // the others give a test no way in
    const own = await serve();
    const whole = await chromium.launch({ channel: "chromium" });
    // the small one shows no messages
    atEnd(() => whole.close());
    const p = await look("about:blank", "about:blank", laptop, { on: whole });
    await p.context().grantPermissions(["notifications"], { origin: own.url });
    const ec = createECDH("prime256v1");
    ec.generateKeys();
    await p.addInitScript(
      ([p256dh, auth]) => {
        const KEY = "pretended";
        const at = () =>
          `https://fcm.googleapis.com/fcm/send/pretended${localStorage.getItem("renewed") ?? ""}`;
        const make = (key: string) => ({
          endpoint: at(),
          options: {
            applicationServerKey: Uint8Array.fromBase64(key, { alphabet: "base64url" }).buffer,
          },
          toJSON: () => ({ endpoint: at(), keys: { p256dh, auth } }),
          unsubscribe: async () => {
            localStorage.removeItem(KEY);
            return true;
          },
        });
        PushManager.prototype.subscribe = async (o) => {
          const key = o?.applicationServerKey as string;
          localStorage.setItem(KEY, key);
          return make(key) as unknown as PushSubscription;
        };
        PushManager.prototype.getSubscription = async () => {
          const key = localStorage.getItem(KEY);
          return key === null ? null : (make(key) as unknown as PushSubscription);
        };
      },
      [ec.getPublicKey("base64url"), randomBytes(16).toString("base64url")],
    );
    await p.goto(`${own.url}/account/messages`);
    const start = p.getByRole("button", { name: /^Show messages here/ });
    await start.waitFor().catch(async () => {
      throw new Error(
        (await p.locator("main").innerText()).replace(/\s+/g, " ").slice(-420) + p.faults.join(),
      );
    });
    await check(p, "laptop-messages-browser-off");
    await start.click();
    await p.getByText("shows messages", { exact: true }).waitFor();
    await check(p, "laptop-messages-browser-on");
    await p.getByRole("button", { name: /^Send one now/ }).click();
    await p.locator("main").getByText("The browser's service did not take it.").waitFor();
    // this trial sends nothing out
    await p.getByRole("checkbox", { name: "Without names" }).check();
    await until("saved", () =>
      p.evaluate(
        async () =>
          (await (await fetch("/api/messages/devices")).json()).items?.[0]?.private === true ||
          (await (await fetch("/api/messages/devices")).json()).value?.items?.[0]?.private === true,
      ),
    );
    await p.reload();
    await p.getByText("shows messages", { exact: true }).waitFor();
    ok(await p.getByRole("checkbox", { name: "Without names" }).isChecked(), "it stays so");
    const cdp = await p.context().newCDPSession(p);
    let registration: string | undefined;
    cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => {
      registration =
        e.registrations.find((r) => r.scopeURL.endsWith("/messages-worker/"))?.registrationId ??
        registration;
    });
    await cdp.send("ServiceWorker.enable");
    await until("the worker is there", () => registration !== undefined);
    const worker = p
      .context()
      .serviceWorkers()
      .find((w) => w.url().endsWith("/messages-worker.js"));
    await worker?.evaluate(() => {
      Object.assign(Object.getPrototypeOf(navigator) as object, {
        setAppBadge: () => {
          globalThis.icon = "dot";
          return Promise.resolve();
        },
      });
    });
    await cdp.send("ServiceWorker.deliverPushMessage", {
      origin: own.url,
      registrationId: registration ?? "",
      data: JSON.stringify({
        web_push: 8030,
        notification: {
          title: "Trial library",
          body: "A subtitle file is damaged.",
          navigate: `${own.url}/titles/12/about`,
          lang: "en",
          tag: "x",
        },
      }),
    });
    const shown = () =>
      p.evaluate(async () =>
        (
          (await (await navigator.serviceWorker.getRegistrations())[0]?.getNotifications()) ?? []
        ).map((n) => `${n.title}: ${n.body} ${n.tag} ${n.data}`),
      );
    await until(
      "the browser shows it",
      async () =>
        (await shown()).join() ===
        `Trial library: A subtitle file is damaged. x ${own.url}/titles/12/about`,
    );
    ok((await worker?.evaluate(() => globalThis.icon)) === "dot", "the icon has a dot");
    await worker?.evaluate(async () => {
      const here = globalThis as unknown as {
        readonly registration: ServiceWorkerRegistration;
        readonly NotificationEvent: new (type: string, init: object) => Event;
      };
      const [notification] = await here.registration.getNotifications();
      dispatchEvent(new here.NotificationEvent("notificationclick", { notification }));
    });
    await p.getByRole("heading", { level: 1, name: "Acrobats" }).waitFor();
    ok((await shown()).length === 0, "a pressed one goes");
    await p.goBack();
    await p.getByRole("button", { name: /^Stop/ }).waitFor();
    const devices = () =>
      p.evaluate(async () => {
        const a = await (await fetch("/api/messages/devices")).json();
        return (a.value ?? a).items;
      });
    const [was] = await devices();
    await p.evaluate(() => {
      localStorage.setItem("renewed", "-again");
    });
    await p.reload();
    await until("the browser's new address is known, with its choice", async () => {
      const now = await devices();
      return now.length === 1 && now[0].id !== was.id && now[0].private === true;
    });
    await p.getByText("shows messages", { exact: true }).waitFor();
    const [now] = await devices();
    await p.evaluate(async (id) => {
      await fetch(`/api/messages/devices/${id}`, { method: "DELETE" });
    }, now.id);
    await p.reload();
    await start.waitFor();
    await until("removed from elsewhere, it stays off", () =>
      p.evaluate(
        () =>
          localStorage.getItem("pretended") === null &&
          localStorage.getItem("cp-messages") === null,
      ),
    );
    await start.click();
    await p.getByRole("button", { name: /^Stop/ }).click();
    await start.waitFor();
    ok((await devices()).length === 0, "stopped is stopped");
    return p;
  },
  /** Somebody else's things: several presses, a question first, a sentence for why one waits. */
  async pulls(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/pulls");
    await p.getByRole("heading", { level: 1, name: "Pull requests" }).waitFor();
    await p.getByText("gitlab.example.org did not answer").waitFor();
    await check(p, "laptop-pulls");
    const ready = p.locator("main li[data-key]").filter({ hasText: "ready to merge" }).first();
    const key = await ready.getAttribute("data-key");
    const it = p.locator(`main li[data-key="${key}"]`);
    const name_ = await it.getByRole("link").first().innerText();
    await it.getByRole("button", { name: `More for ${name_}` }).click();
    const menu = p.getByRole("menu");
    await menu.getByRole("menuitem", { name: "Close" }).waitFor();
    ok(
      (await menu.getByRole("menuitem").count()) === 2 &&
        (await menu.getByRole("menuitem", { name: /Open at the site/ }).getAttribute("rel")) ===
          "noopener noreferrer",
      `the menu: ${await menu.innerText()}`,
    );
    await check(p, "laptop-pulls-menu");
    await p.keyboard.press("Escape");
    await it.getByRole("button", { name: `Merge: ${name_}` }).click();
    const d = p.getByRole("dialog");
    await d.getByRole("heading", { name: /^Merge #\d+ into main\?$/ }).waitFor();
    await check(p, "laptop-pulls-merge");
    await d.getByRole("button", { name: "Cancel" }).click();
    await d.waitFor({ state: "detached" });
    ok(!p.calls.some((c) => c.includes("/merge")), "nothing is sent before the answer");
    await p.route(
      "**/merge",
      async (r) => {
        await r.continue({ postData: JSON.stringify({ version: "0000000" }) });
      },
      { times: 1 },
    );
    await it.getByRole("button", { name: `Merge: ${name_}` }).click();
    await d.getByRole("button", { name: "Merge" }).click();
    await d.getByText("It changed since you read it").first().waitFor();
    await d.getByRole("button", { name: "Merge" }).click();
    await it.getByText("Being merged").waitFor();
    ok(
      (await it.getByRole("button", { name: /^Merge/ }).count()) === 0,
      "no second press while it runs",
    );
    await it.getByText("Merged", { exact: true }).waitFor({ timeout: 9000 });
    const failed = p.locator("main li[data-key]").filter({ hasText: "failed, lint first" }).first();
    const k2 = await failed.getAttribute("data-key");
    await failed.getByRole("button", { name: /^Run the checks again/ }).click();
    await p.locator(`main li[data-key="${k2}"]`).getByText("0 of 12 checks are done").waitFor();
    await p
      .locator(`main li[data-key="${k2}"]`)
      .getByText("ready to merge")
      .waitFor({ timeout: 9000 });
    return p;
  },
  /** One thing to many entries, and what became of each. */
  async pullsMany(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/pulls?checks=passed");
    const rows_ = p.locator("main li[data-key]");
    await rows_.nth(4).waitFor();
    const bar = p.getByRole("region", { name: "Chosen entries" });
    ok(!(await bar.isVisible()), "no bar while nothing is chosen");
    const boxes = rows_.getByRole("checkbox");
    await boxes.nth(0).focus();
    await p.keyboard.press("Space");
    await boxes.nth(2).check();
    await boxes.nth(3).check();
    await bar.getByText("3 chosen").waitFor();
    await check(p, "laptop-pulls-many");
    const keys = await Promise.all([0, 2, 3].map((i) => rows_.nth(i).getAttribute("data-key")));
    const names = await Promise.all(
      [0, 2, 3].map((i) => rows_.nth(i).getByRole("link").first().innerText()),
    );
    await p.evaluate(async (id) => {
      const { version } = await (
        await fetch(`/api/pulls/${id}`)
      )
        .json()
        .then((x) => ({ version: x.version ?? x.value?.version }));
      await fetch(`/api/pulls/${id}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
    }, keys[1]);
    await bar.getByText("3 chosen").waitFor();
    // read again meanwhile, and still chosen
    await bar.getByRole("button", { name: "Hide (3)" }).click();
    await p.getByText("2 done, 1 not:").first().waitFor();
    await p
      .locator("main")
      .getByText(`${names[1]}: It is being merged and cannot be hidden now.`)
      .waitFor();
    await until(
      "the two are gone",
      async () =>
        (await p.locator(`main li[data-key="${keys[0]}"]`).count()) === 0 &&
        (await p.locator(`main li[data-key="${keys[2]}"]`).count()) === 0,
    );
    await bar.getByText("1 chosen").waitFor();
    ok(
      await p.locator(`main li[data-key="${keys[1]}"]`).getByRole("checkbox").isChecked(),
      "what was refused stays chosen",
    );
    await check(p, "laptop-pulls-partly");
    await p.locator(`main li[data-key="${keys[1]}"]`).getByRole("checkbox").focus();
    await p.keyboard.press("Escape");
    await bar.waitFor({ state: "hidden" });
    await boxes.nth(0).check();
    await bar.getByRole("button", { name: /^Choose (all|the)/ }).click();
    await bar.getByText(/^\d\d+ chosen$/).waitFor();
    ok((await focus(p)) === "BUTTON Clear", `the focus after choosing all: ${await focus(p)}`);
    await bar.getByRole("button", { name: "Clear" }).click();
    await bar.waitFor({ state: "hidden" });
    ok((await focus(p)) === "H1 Pull requests", `where the focus goes: ${await focus(p)}`);
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await p.route("**/api/pulls/hide", (r) => r.abort());
    await bar.getByRole("button", { name: "Hide (2)" }).click();
    await p.locator("main").getByText("2 got no answer").waitFor();
    ok(
      !(await p.locator("main").innerText()).includes("0 entries done"),
      "nobody knows, and it says so",
    );
    await p.unroute("**/api/pulls/hide");
    await boxes.nth(0).check();
    let go: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      go = r;
    });
    await p.route("**/api/pulls?*", async (r) => {
      await gate;
      await r.continue();
    });
    await p.getByRole("searchbox").fill("library");
    await until("nothing can be done to entries of another question", () =>
      p.locator(".cp-batchbar").evaluate((x: HTMLElement) => x.inert),
    );
    go();
    await until("and then those that are gone are not chosen", () =>
      p.locator(".cp-batchbar").evaluate((x: HTMLElement) => !x.inert),
    );
    return p;
  },
  /** A text from elsewhere, with its own form and nothing dangerous in it. */
  async pullAbout(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/pulls/4");
    await p.getByRole("heading", { name: "What changes" }).waitFor();
    ok(
      (await p.locator("main .cp-prose img, main .cp-prose script").count()) === 0 &&
        (await p.locator('main a[href^="javascript"]').count()) === 0,
      "nothing of it runs or loads",
    );
    ok(
      (await p.locator("main").getByRole("link", { name: "the issue" }).getAttribute("href")) ===
        "https://example.org/issues/12",
      "its links lead where they say",
    );
    await p
      .getByRole("link", { name: /^example.org\/subflux|^example.org\// })
      .first()
      .waitFor();
    await check(p, "laptop-pull");
    await p.setViewportSize(phone);
    await check(p, "phone-pull");
    await p.goto("/pulls");
    await p.locator("main li[data-key]").first().waitFor();
    await check(p, "phone-pulls");
    const row_ = p.locator("main li[data-key]").filter({ hasText: "ready to merge" }).first();
    await row_.getByRole("button", { name: /^More for/ }).click();
    await p.getByRole("menu").getByRole("menuitem", { name: "Close" }).waitFor();
    await check(p, "phone-pulls-menu");
    return p;
  },
  /** A video whose captions are moved: at once on the picture, in the file only when saved. */
  async captions(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/files/2");
    await p.getByText("The video is not there").waitFor();
    await p.goto("/files/1");
    await p.getByRole("heading", { level: 1, name: "Acrobats.en.srt" }).waitFor();
    const field = p.getByRole("textbox", { name: "Move the captions, in seconds" });
    await field.waitFor();
    const cues = () =>
      p.evaluate(() =>
        [...(document.querySelector("video")?.textTracks[0]?.cues ?? [])].map((c) =>
          Number(c.startTime.toFixed(2)),
        ),
      );
    await until(
      "the captions as they are saved",
      async () => (await cues()).join() === "2,4.7,7.5,10.4",
    );
    await until("the video is there", () =>
      p.evaluate(() => (document.querySelector("video")?.duration ?? 0) > 11),
    );
    await p.locator("video").evaluate((v: HTMLVideoElement) => {
      v.currentTime = 2.2;
    });
    await check(p, "laptop-captions");
    await p.getByRole("button", { name: "\u22121 s", exact: true }).click();
    await until("they move at once", async () => (await cues())[0] === 1);
    await field.press("ArrowDown");
    await until("and by keys", async () => (await cues())[0] === 0.9);
    await p.getByText("1 unsaved change").waitFor();
    await check(p, "laptop-captions-moved");
    await p.getByRole("button", { name: "Discard" }).click();
    await until(
      "put back",
      async () => (await cues())[0] === 2 && (await field.inputValue()) === "0.00",
    );
    await field.fill("-1,5");
    await field.press("Tab");
    await until("typed with a comma", async () => (await cues())[0] === 0.5);
    await p.getByRole("button", { name: "Save changes" }).click();
    await until(
      "saved, and shown as it is saved now",
      async () => (await field.inputValue()) === "\u22121.50" && (await cues())[0] === 0.5,
    );
    await p
      .getByRole("button", { name: "Save changes" })
      .waitFor({ state: "hidden" }); /* nothing is left to save */
    await p.evaluate(async () => {
      await fetch("/api/files/1/shift", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: 2, shift: 3 }),
      });
    });
    await until(
      "what another one saved comes",
      async () => (await field.inputValue()) === "+3.00" && (await cues())[0] === 5,
    );
    await p.getByRole("button", { name: "+1 s", exact: true }).click();
    await p.getByText("1 unsaved change").waitFor();
    await p.evaluate(() => {
      document.querySelector<HTMLElement>('nav a[href="/"]')?.click();
    });
    const asks = (is: boolean) =>
      until(is ? "asks" : "asks no more", () =>
        p.evaluate(
          (x) =>
            (document
              .querySelector("dialog[open]")
              ?.textContent.includes("Leave without saving?") ===
              true) ===
            x,
          is,
        ),
      );
    await asks(true);
    await p.evaluate(() => {
      [...document.querySelectorAll<HTMLElement>("dialog[open] button")]
        .find((b) => b.textContent === "Stay")
        ?.click();
    });
    await asks(false);
    ok(await p.evaluate(() => location.pathname === "/files/1"), "asked before it is lost");
    return p;
  },
  async captionsOnPhone(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/files/1", phone);
    await p.getByRole("textbox", { name: "Move the captions, in seconds" }).waitFor();
    await p.getByRole("button", { name: "+0.1 s" }).click();
    await p.getByText("1 unsaved change").waitFor();
    await check(p, "phone-captions");
    return p;
  },
  /** A field that suggests while one types. */
  async tags(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/titles/12");
    const field = p.getByRole("combobox", { name: "Tags" });
    await field.waitFor();
    await field.click();
    await p.keyboard.type("wai");
    await p.getByRole("option", { name: "waiting for a dub" }).click();
    await p.getByRole("button", { name: "Remove waiting for a dub" }).waitFor();
    await p.getByText("1 unsaved change").waitFor();
    await check(p, "laptop-tags");
    await p.keyboard.type("quite new");
    await p.getByRole("option", { name: "Add “quite new”" }).waitFor();
    await p.keyboard.press("Enter");
    await p.getByRole("button", { name: "Remove quite new" }).waitFor();
    await p.getByRole("button", { name: "Save changes" }).click();
    await until("saved", () =>
      p.evaluate(async () => {
        const a = await (await fetch("/api/titles/12")).json();
        return (a.value ?? a).tags.join() === "waiting for a dub,quite new";
      }),
    );
    await p.getByRole("button", { name: "Save changes" }).waitFor({ state: "hidden" });
    await field.focus();
    await p.keyboard.press("Backspace");
    await p.keyboard.press("Backspace");
    await p.getByText("1 unsaved change").waitFor();
    await p.getByRole("button", { name: "Discard" }).click();
    await p.getByRole("button", { name: "Remove quite new" }).waitFor();
    await p.evaluate(async () => {
      const r = await fetch("/api/titles/12");
      const v = await r.json().then((x) => x.value ?? x);
      const { name, languages, order, delay, paused, note } = v;
      await fetch("/api/titles/12", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "If-Match": r.headers.get("ETag") ?? "" },
        body: JSON.stringify({ name, languages, order, delay, paused, note, tags: ["silent"] }),
      });
    });
    await p.getByRole("button", { name: "Remove silent" }).waitFor();
    ok((await p.locator(".cp-token").count()) === 1, "what another one saved comes");
    return p;
  },
  /** Days, zones and what nobody counted, for a reader far away from the server. */
  async overviewTruth(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/overview", laptop, { timezoneId: "America/Los_Angeles" });
    await p.locator("figure.cp-chart svg").first().waitFor();
    await p.getByRole("button", { name: "Table view" }).first().click();
    const t = p
      .getByRole("table")
      .filter({ has: p.getByRole("columnheader", { name: "Nothing found" }) });
    await t.waitFor();
    const lines = (await t.locator("tbody tr").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    const day = new Intl.DateTimeFormat("en", { day: "numeric", timeZone: "Europe/Paris" }).format(
      new Date(),
    );
    ok(lines.length === 14, `days: ${lines.length}`);
    ok(
      new RegExp(`\\b${day}\\b`).test(lines.find((x) => x.includes("so far")) ?? ""),
      `today by the app's clock: ${lines.join(" | ")}`,
    );
    ok(
      lines.some((x) => (x.match(/No data/g) ?? []).length === 4),
      `unknown, and so is its total: ${lines.join(" | ")}`,
    );
    await p.goto("/overview?lang=en-XA");
    await p.locator("figure.cp-chart svg").nth(1).waitFor();
    const said = (
      await p
        .locator("figure.cp-chart")
        .evaluateAll((all) =>
          all.flatMap((f) => [
            (f as HTMLElement).innerText,
            ...[
              ...f.querySelectorAll("[aria-label], [aria-roledescription], [aria-description]"),
            ].flatMap((x) => [
              x.getAttribute("aria-label") ?? "",
              x.getAttribute("aria-roledescription") ?? "",
              x.getAttribute("aria-description") ?? "",
            ]),
          ]),
        )
    ).join(" ");
    const plain = said.match(
      /\b(Busiest|from|low|high|last|every|chart|series|Table|Arrow|so far|to)\b/g,
    );
    ok(plain === null, `words that are not in the word files: ${plain} in ${said.slice(0, 700)}`);
    await check(p, "laptop-overview-longer");
    return p;
  },
  /** What another tab does arrives, and the keyboard keeps its place. */
  async overviewLive(): Promise<Seen> {
    const own = await serve();
    const p = await look(own.url, "/overview");
    const link = p.getByRole("region", { name: "Searched most" }).getByRole("link").first();
    await link.waitFor();
    const name_ = await link.innerText();
    await link.focus();
    const gaps = p.getByRole("link", { name: /^Gaps/ }).first();
    const before = await gaps.innerText();
    const b = await look(own.url, "/?state=gaps");
    const t = b.locator("main li[data-key]").first();
    await t.getByRole("button").first().click();
    await until(
      "the gap count follows",
      async () =>
        (await gaps.innerText()) !== before ||
        (
          await p
            .getByRole("link", { name: /^Searching/ })
            .first()
            .innerText()
        ).match(/[1-9]/) !== null,
    );
    ok((await focus(p)).includes(name_), `the focus stays: ${await focus(p)}`);
    await gaps.hover();
    await p.mouse.down();
    const again = p.waitForResponse("**/api/overview");
    await b.locator("main li[data-key]").nth(2).getByRole("button").first().click();
    await again;
    await p.waitForTimeout(150);
    await p.mouse.up();
    await p
      .getByRole("heading", { level: 1, name: "Library" })
      .waitFor(); /* a press counts although all was read again under it */
    return p;
  },
  /** The code of the charts does not come: their numbers do. */
  async overviewWithoutCharts(): Promise<Seen> {
    const main = await serve();
    const p = await look("about:blank", "about:blank");
    await p.route("**/assets/charts-*.js", (r) => r.abort());
    await p.goto(`${main.url}/overview`);
    await p.getByText("so here are its numbers").first().waitFor();
    ok(
      (await p.getByRole("table", { name: "Searches a day" }).locator("tbody tr").count()) === 14,
      "its days",
    );
    await p.getByRole("table", { name: "Searched most" }).waitFor();
    p.faults.splice(0, p.faults.length, ...p.faults.filter((x) => !x.includes("charts-")));
    await check(p, "laptop-overview-no-charts");
    return p;
  },
  /** A source did not answer: never "nothing is missing". */
  async overviewPartly(): Promise<Seen> {
    const main = await serve();
    const p = await look("about:blank", "about:blank");
    await p.route("**/api/titles?*", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], total: 0, next: null, missing: ["Sonarr"] }),
      }),
    );
    await p.goto(`${main.url}/overview`);
    await p.locator("main").getByText("Sonarr did not answer").waitFor();
    ok(
      !(await p.locator("main").innerText()).includes("Nothing is missing"),
      "never says that nothing is missing",
    );
    return p;
  },
  /** The title changes while its press is under way. */
  async aboutPressOnce(): Promise<Seen> {
    const own = await serve();
    const p = await look("about:blank", "about:blank");
    let sent = 0;
    let go: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      go = r;
    });
    await p.route("**/api/titles/10/search", async (r) => {
      sent += 1;
      await gate;
      await r.continue();
    });
    await p.goto(`${own.url}/titles/10/about`);
    const press = p.getByRole("button", { name: "Search now" });
    await press.click();
    const b = await look(own.url, "/titles/10");
    await b.getByLabel("Name").fill("Another name");
    await b.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("heading", { level: 1, name: "Another name" }).waitFor();
    ok(
      (await press.getAttribute("aria-disabled")) === "true",
      "still under way after a new reading",
    );
    await press.click({ force: true });
    ok(sent === 1, `sent ${sent} times`);
    go();
    await p.locator("main .cp-heading-row").getByText("Searching").waitFor();
    return p;
  },
  async overviewOnPhone(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/overview", phone);
    await p.emulateMedia({ colorScheme: "dark" });
    await p.locator("figure.cp-chart svg").nth(1).waitFor();
    await check(p, "phone-overview-dark");
    await p.goto("/titles/10/about");
    await p.getByRole("heading", { name: "Episodes" }).waitFor();
    await check(p, "phone-about-dark");
    return p;
  },
  async press(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    const r = row(p, "A Field of Salt");
    await r.getByRole("button").dblclick();
    await until("says it is searching", async () => (await r.innerText()).includes("Searching"));
    ok(
      p.calls.filter((c) => c.startsWith("POST")).length === 1,
      `one press, one call: ${p.calls.filter((c) => c.startsWith("POST"))}`,
    );
    await p.waitForTimeout(300);
    ok(new URL(p.url()).pathname === "/", "the second half of a double press opens nothing");
    ok(/A Field of Salt/.test(await focus(p)), `focus stays in the row: ${await focus(p)}`);
    await until("ends by itself", async () => !(await r.innerText()).includes("Searching"), 9000);
    return p;
  },
  async back(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "A Year in Lisbon").waitFor();
    for (let i = 0; i < 12; i += 1) {
      await p.evaluate(() => scrollBy(0, 700));
      await p.waitForTimeout(120);
    }
    await until("rows are there", () =>
      p.evaluate(() =>
        [...document.querySelectorAll("main li[data-key] a")].some(
          (a) => a.getBoundingClientRect().top > 250,
        ),
      ),
    );
    const link = await p.evaluate(() => {
      const l = [...document.querySelectorAll("main li[data-key] a")].find(
        (a) => a.getBoundingClientRect().top > 250,
      );
      return {
        key: l?.closest("li")?.dataset["key"],
        text: l?.textContent ?? "",
        top: l?.getBoundingClientRect().top ?? 0,
        y: scrollY,
      };
    });
    ok(link.y > 5000, `far down: ${link.y}`);
    await p.locator(`main li[data-key="${link.key}"] a`).click();
    await p.getByRole("heading", { level: 1, name: link.text }).waitFor();
    ok((await p.evaluate(() => scrollY)) === 0, "a new page begins at the top");
    ok((await focus(p)).startsWith("H1"), `the heading has the focus: ${await focus(p)}`);
    await p.goBack();
    await until("stands where it stood", async () => {
      const top = await p.evaluate(
        (t) => document.querySelector(`main li[data-key="${t}"] a`)?.getBoundingClientRect().top,
        link.key,
      );
      return top === undefined
        ? "row not there"
        : Math.abs(top - link.top) < 3
          ? true
          : `${top} instead of ${link.top}`;
    });
    await until(
      "the entry has the focus",
      async () => {
        const f = await focus(p);
        return f === `A ${link.text}` ? true : f.slice(0, 80);
      },
      1500,
    );
    return p;
  },
  async filters(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await p.locator("main").getByText("5,500 entries", { exact: true }).waitFor();
    const n = await p.evaluate(() => history.length);
    await p.getByRole("checkbox", { name: /Paused/ }).check();
    await p.locator("main").getByText("134 entries", { exact: true }).waitFor();
    ok(p.url().endsWith("?state=paused"), p.url());
    await p.getByRole("checkbox", { name: /Film/ }).check();
    await until("both filters", () => p.url().endsWith("?state=paused&kind=film"));
    await p.waitForTimeout(300);
    ok(
      (await p.locator("main li[data-key] small", { hasText: "Series" }).count()) === 0,
      "only films",
    );
    await p.reload();
    ok(await p.getByRole("checkbox", { name: /Paused/ }).isChecked(), "a reload keeps the filters");
    ok((await p.evaluate(() => history.length)) === n, "filters make no steps back");
    await p.getByRole("searchbox").fill("zzz");
    await p.locator("main").getByText("Nothing matches.").waitFor();
    await p.locator("main .cp-empty").getByRole("button", { name: "Clear filters" }).click();
    await p.locator("main").getByText("5,500 entries", { exact: true }).waitFor();
    ok(new URL(p.url()).search === "", p.url());
    ok((await focus(p)).startsWith("H1"), await focus(p));
    return p;
  },
  async sheet(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/", phone);
    await p.locator("main").getByText("5,500 entries", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Filters" }).click();
    const d = p.getByRole("dialog", { name: "Filters" });
    await d.waitFor();
    await d.getByRole("checkbox", { name: /Gaps/ }).check();
    await until("counts what will be shown", async () =>
      /Show 2,1\d\d entries/.test(await d.innerText()),
    );
    await d.getByRole("button", { name: /^Show/ }).click();
    await until("the sheet is gone", async () => !(await d.isVisible()));
    await p.getByRole("button", { name: "Filters, 1" }).waitFor();
    ok((await focus(p)).startsWith("BUTTON Filters"), await focus(p));
    await p.getByRole("button", { name: "Clear filters" }).click();
    await p.locator("main").getByText("5,500 entries", { exact: true }).waitFor();
    return p;
  },
  async search(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Almanac").waitFor();
    await p.getByRole("searchbox").focus();
    await p.getByRole("searchbox").evaluate((f: HTMLInputElement) => {
      for (const c of "albatross") {
        f.value += c;
        f.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await p.locator("main").getByText("1 entry", { exact: true }).waitFor();
    ok(
      p.calls.filter((c) => c.includes("search=")).length === 1,
      `one question after typing: ${p.calls.filter((c) => c.includes("search="))}`,
    );
    ok((await focus(p)).startsWith("INPUT"), await focus(p));
    await p.getByRole("searchbox").fill("quoted");
    await p.getByRole("link", { name: "Quoted <img src=x onerror=alert(1)>" }).waitFor();
    ok((await p.locator("main li img").count()) === 0, "a foreign name stays text");
    await p.getByRole("searchbox").fill("gnp");
    await p.getByRole("link", { name: "gnp.exe", exact: true }).waitFor();
    return p;
  },
  async save(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/12");
    const other = await look(main.url);
    await row(other, "Acrobats").waitFor();
    await p.getByLabel("Name").fill("Acrobats at Night");
    await p.getByText("1 unsaved change").waitFor();
    await p.getByLabel("Note").fill("Look for the long version.");
    await p.getByText("2 unsaved changes").waitFor();
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("heading", { level: 1, name: "Acrobats at Night" }).waitFor();
    await until(
      "the bar goes",
      async () => !(await p.getByRole("button", { name: "Save changes" }).isVisible()),
    );
    await row(other, "Acrobats at Night").waitFor();
    other.faults.forEach((f) => p.faults.push(f));
    return p;
  },
  async wrong(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/13");
    await p.getByLabel("Wait before the first search").fill("100");
    await p.getByRole("checkbox", { name: "English" }).uncheck();
    await p.getByRole("checkbox", { name: "French" }).uncheck();
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByText("things need a correction").waitFor();
    const t = await p.locator("main form").innerText();
    ok(/Allowed is 0 to 72\.|At most 72\./.test(t), `says what is allowed: ${t.slice(0, 400)}`);
    ok(
      t.split("Choose 1 to 5.").length === 3 || t.split("Choose 1 to 5.").length === 2,
      "says how many to choose",
    );
    ok(
      t.includes("Languages: Choose") ||
        (await p.locator("main form .cp-notice").innerText()).includes("Languages"),
      "the summary names the group",
    );
    ok(
      (await p.getByLabel("Wait before the first search").getAttribute("aria-invalid")) === "true",
      "the field is marked",
    );
    await p.getByRole("button", { name: "Discard" }).click();
    ok(
      (await p.getByLabel("Wait before the first search").inputValue()) !== "100",
      "discard brings the old value",
    );
    return p;
  },
  async twoPeople(): Promise<Seen> {
    const main = await serve();
    const a = await look(main.url, "/titles/14");
    const b = await look(main.url, "/titles/14");
    await a.getByLabel("Name").fill("Mine");
    await b.getByLabel("Wait before the first search").fill("7");
    await b.getByRole("button", { name: "Save changes" }).click();
    await a.locator("main").getByText("Somebody else saved this meanwhile").waitFor();
    ok((await a.getByLabel("Name").inputValue()) === "Mine", "my change is kept");
    await a.getByRole("button", { name: "Save changes" }).click();
    await a.getByRole("heading", { level: 1, name: "Mine" }).waitFor();
    ok(
      (await a.getByLabel("Wait before the first search").inputValue()) === "7",
      `the other's change is kept: ${await a.getByLabel("Wait before the first search").inputValue()}`,
    );
    return a;
  },
  /** The page that saves second did not hear of the first. */
  async twoPeopleDeaf(): Promise<Seen> {
    const main = await serve();
    const a = await look("about:blank", "about:blank");
    await a.route("**/api/changes", (r) => r.abort());
    await a.goto(`${main.url}/titles/15`);
    const b = await look(main.url, "/titles/15");
    await a.getByLabel("Name").fill("Mine too");
    await b.getByLabel("Name").fill("Theirs");
    await b.getByRole("button", { name: "Save changes" }).click();
    await b.getByRole("heading", { level: 1, name: "Theirs" }).waitFor();
    await a.getByRole("button", { name: "Save changes" }).click();
    await a.locator("main").getByText("Somebody else saved this meanwhile").waitFor();
    await a.getByText("Changed elsewhere to “Theirs”").waitFor();
    ok((await a.getByLabel("Name").inputValue()) === "Mine too", "my words are kept");
    return a;
  },
  /** Asked through the page itself: after a cancelled step back the test tool waits for a navigation in WebKit that never comes. */
  async leave(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Almanac").getByRole("link").click();
    await p.getByLabel("Name").click();
    await p.keyboard.press("ControlOrMeta+a");
    await p.keyboard.type("Lost?");
    // typed and pressed as a person does: a page may question a step back only then
    await p.evaluate(() => {
      history.back();
    });
    const asks = (yes: boolean) =>
      until(`the question ${yes ? "comes" : "goes"}`, () =>
        p.evaluate(
          (y) =>
            y
              ? document.querySelector("dialog[open]") !== null
              : document.querySelector("dialog") === null,
          yes,
        ),
      );
    const say = (w: string) =>
      p.evaluate((x) => {
        [...document.querySelectorAll<HTMLElement>("dialog[open] button")]
          .find((b) => b.textContent.trim() === x)
          ?.click();
      }, w);
    await asks(true);
    await say("Stay");
    await asks(false);
    ok(
      await p.evaluate(
        () =>
          location.pathname.startsWith("/titles/") &&
          document.querySelector<HTMLInputElement>("input[name=name]")?.value === "Lost?",
      ),
      "stays, and the words are kept",
    );
    await p.evaluate(() => {
      document.querySelector<HTMLElement>('nav a[href="/searches"]')?.click();
    });
    await asks(true);
    await say("Leave");
    await until("leaves", () =>
      p.evaluate(
        () =>
          location.pathname === "/searches" &&
          document.querySelector("h1")?.textContent === "Searches",
      ),
    );
    return p;
  },
  async refusedPress(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await p.route("**/api/titles/*/search", (r) =>
      r.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          code: "permission_needed",
          message: "x",
          request_id: "r1",
          detail: { permission: "titles.search" },
        }),
      }),
    );
    await row(p, "Amber Road").waitFor();
    await p.locator("main li[data-key] button[data-press]").first().click();
    const t = p.locator("main .cp-notice", { hasText: "You may not do this" });
    await t.waitFor();
    await p.waitForTimeout(1500);
    ok(await t.isVisible(), "what was refused stays to be read");
    ok((await t.innerText()).includes("titles.search"), await t.innerText());
    return p;
  },
  /** The app saves, its answer is lost. */
  async saveUnanswered(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/20");
    let lost = 0;
    await p.route("**/api/titles/20", async (r) => {
      if (r.request().method() === "PUT" && lost++ === 0) {
        await r.fetch();
        await r.abort();
      } else {
        await r.continue();
      }
    });
    await p.getByLabel("Name").fill("Archive of Snow");
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("heading", { level: 1, name: "Archive of Snow" }).waitFor();
    await until(
      "known to be saved",
      async () => !(await p.getByRole("button", { name: "Save changes" }).isVisible()),
    );
    ok((await p.locator("main .cp-notice:visible").count()) === 0, "nobody else is blamed");
    await p.unroute("**/api/titles/20");
    await p.route("**/api/titles/20", (r) =>
      r.request().method() === "PUT" ? r.abort() : r.continue(),
    );
    await p.getByLabel("Name").fill("Never arrives");
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.locator("main .cp-notice", { hasText: "not saved" }).waitFor();
    ok((await p.getByLabel("Name").inputValue()) === "Never arrives", "the words are kept");
    return p;
  },
  async oddAddresses(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/%FF");
    await p.locator("main h1:not(:empty)").waitFor();
    await until(
      "says something",
      async () => (await p.locator("main h1").innerText()) !== "Loading",
    );
    await p.goto("/?state=bogus&state=paused&sort=%22&x=1");
    await p.locator("main").getByText("134 entries", { exact: true }).waitFor();
    await p.goto("/titles/12#x");
    await p.getByLabel("Name").waitFor();
    await p.goto("/titles/12/more");
    await p.getByRole("heading", { level: 1, name: "There is no page" }).waitFor();
    return p;
  },
  async rightsTaken(): Promise<Seen> {
    const s = await serve();
    const p = await look(s.url);
    await p
      .getByRole("button", { name: /^Search now/ })
      .first()
      .waitFor();
    s.stop();
    await p.waitForTimeout(300);
    await s.again("-read-only");
    await until(
      "the buttons go with the right",
      async () => (await p.getByRole("button", { name: /^Search now/ }).count()) === 0,
      12000,
    );
    await row(p, "Almanac").waitFor();
    return p;
  },
  /** The right to read goes: nothing of the list may stay, not by Back either. */
  async readTaken(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Almanac")
      .getByRole("link")
      .or(row(p, "Amber Road").getByRole("link"))
      .first()
      .click();
    await p.getByLabel("Name").waitFor();
    const no = (r: Route) =>
      r.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          code: "permission_needed",
          message: "x",
          request_id: "r1",
          detail: { permission: "titles.read" },
        }),
      });
    await p.route("**/api/titles?*", no);
    await p.goBack();
    await p.locator("main").getByText("You may not do this").first().waitFor();
    ok((await p.locator("main li[data-key]").count()) === 0, "no row stays");
    ok(!(await p.locator("main").innerText()).includes("5,500"), "nor the count");
    return p;
  },
  /** A newer app sends a language and a place in the queue this page does not know. */
  async newerWords(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    let sent: Readonly<Record<string, unknown>> | undefined;
    await p.route("**/api/titles/21", async (r) => {
      if (r.request().method() === "PUT") {
        sent = r.request().postDataJSON();
        await r.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { ETag: '"9"' },
          body: JSON.stringify({ ...one, ...sent, revision: 9 }),
        });
      } else {
        const a = await r.fetch();
        one = { ...(await a.json()), languages: ["en", "tlh"], order: "asleep" };
        await r.fulfill({ response: a, body: JSON.stringify(one) });
      }
    });
    let one: Readonly<Record<string, unknown>> = {};
    await p.goto("/titles/21");
    await p.getByLabel("Note").fill("x");
    ok(await p.getByRole("checkbox", { name: "tlh" }).isChecked(), "the unknown language is shown");
    await p.getByRole("button", { name: "Save changes" }).click();
    await until("saved", () => sent !== undefined);
    ok(
      JSON.stringify(sent?.["languages"]) === '["en","tlh"]' && sent?.["order"] === "asleep",
      `nothing is lost: ${JSON.stringify(sent)}`,
    );
    return p;
  },
  /** Two readings come back in the wrong order. */
  async lateReads(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/22");
    await p.getByLabel("Wait before the first search").waitFor();
    const other = await look(main.url, "/titles/22");
    let n = 0;
    await p.route("**/api/titles/22", async (r) => {
      n += 1;
      const mine = n;
      const a = await r.fetch();
      if (mine === 1) {
        await new Promise((go) => setTimeout(go, 1500));
      }
      await r.fulfill({ response: a });
    });
    for (const v of ["31", "32"]) {
      await other.getByLabel("Wait before the first search").fill(v);
      await other.getByRole("button", { name: "Save changes" }).click();
      await until(
        "saved there",
        async () => !(await other.getByRole("button", { name: "Save changes" }).isVisible()),
      );
      await p.waitForTimeout(450);
    }
    await until("both read", () => n >= 2);
    await p.waitForTimeout(1700);
    ok(
      (await p.getByLabel("Wait before the first search").inputValue()) === "32",
      `the newest stays: ${await p.getByLabel("Wait before the first search").inputValue()}`,
    );
    return p;
  },
  async remoteSaveKeepsFocus(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/titles/23");
    await p.getByLabel("Note").focus();
    const other = await look(main.url, "/titles/23");
    await other.getByLabel("Name").fill("Renamed elsewhere");
    await other.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("heading", { level: 1, name: "Renamed elsewhere" }).waitFor();
    await until(
      "the field too",
      async () => (await p.getByLabel("Name").inputValue()) === "Renamed elsewhere",
    );
    ok((await focus(p)).startsWith("TEXTAREA"), await focus(p));
    return p;
  },
  /** Drawn again while the press runs; the press ends only after the second one was tried. */
  async slowPressOnForm(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    const id = await p.evaluate(
      async () =>
        (await (await fetch("/api/titles?limit=40&state=gaps&search=borrowed")).json()).items[7].id,
    );
    let posts = 0;
    let go: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      go = r;
    });
    await p.route(`**/api/titles/${id}/search`, async (r) => {
      posts += 1;
      await held;
      await r.continue();
    });
    await p.goto(`/titles/${id}`);
    await p.getByRole("button", { name: "Search now" }).click();
    const other = await look(main.url, `/titles/${id}`);
    await other.getByLabel("Name").fill(`Drawn again ${Date.now()}`);
    await other.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("heading", { level: 1, name: "Drawn again" }).waitFor();
    await p.getByRole("button", { name: "Search now" }).click({ force: true });
    await p.waitForTimeout(400);
    go();
    ok(posts === 1, `one call: ${posts}`);
    await until("runs", async () =>
      (await p.locator("main .cp-heading-row").innerText()).includes("Searching"),
    );
    return p;
  },
  /** The old rows must not pass for the answer to a new question. */
  async failedFilter(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Amber Road").waitFor();
    let go: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      go = r;
    });
    await p.route("**/api/titles?*state=paused*", async (r) => {
      await held;
      await r.abort().catch(() => undefined);
    });
    await p.getByRole("checkbox", { name: /Paused/ }).check();
    await until("old rows cannot be used", () =>
      p.locator("main ul.cp-page-list").evaluate((l: HTMLElement) => l.inert),
    );
    go();
    await p.locator("main h2", { hasText: "This did not load" }).waitFor();
    ok(
      (await p.locator("main li[data-key]").count()) === 0,
      "and go when the answer does not come",
    );
    await p.unroute("**/api/titles?*state=paused*");
    await p.bringToFront();
    // a window behind others draws nothing, so nothing in it comes to rest
    await p.getByRole("button", { name: "Try again" }).click();
    await p.locator("main").getByText("134 entries", { exact: true }).waitFor();
    return p;
  },
  async reload(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Amber Road").waitFor();
    await p.evaluate(() => {
      globalThis.old = true;
      location.reload();
    });
    await until("the page is a new one", () =>
      p.evaluate(
        () => globalThis.old === undefined && document.querySelector("main li[data-key]") !== null,
      ),
    );
    return p;
  },
  async partlyEmpty(): Promise<Seen> {
    const main = await serve();
    const p = await look("about:blank", "about:blank");
    await p.route("**/api/titles?*", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], total: 0, next: null, missing: ["Sonarr"] }),
      }),
    );
    await p.goto(main.url);
    await p.locator("main").getByText("Sonarr did not answer").waitFor();
    ok(
      !(await p.locator("main").innerText()).includes("Nothing here yet"),
      "never says that there is nothing",
    );
    return p;
  },
  async leftWhileTyping(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Amber Road").waitFor();
    await p.evaluate(() => {
      const f = document.querySelector<HTMLInputElement>("main input[type=search]");
      if (f !== null) {
        f.value = "zz";
      }
      f?.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector<HTMLElement>("main li[data-key] a")?.click();
    });
    await p.getByLabel("Name").waitFor();
    await p.waitForTimeout(500);
    ok(!p.url().includes("search"), p.url());
    return p;
  },
  /** The page's own Back leads where the browser's does. */
  async pageBack(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url, "/?kind=film");
    await p.locator("main li[data-key] a").first().waitFor();
    for (let i = 0; i < 5; i += 1) {
      await p.evaluate(() => scrollBy(0, 700));
      await p.waitForTimeout(100);
    }
    await until("rows are there", () =>
      p.evaluate(() =>
        [...document.querySelectorAll("main li[data-key] a")].some(
          (a) => a.getBoundingClientRect().top > 250,
        ),
      ),
    );
    const link = await p.evaluate(() => {
      const l = [...document.querySelectorAll("main li[data-key] a")].find(
        (a) => a.getBoundingClientRect().top > 250,
      );
      return {
        key: l?.closest("li")?.dataset["key"],
        text: l?.textContent ?? "",
        top: l?.getBoundingClientRect().top ?? 0,
      };
    });
    await p.locator(`main li[data-key="${link.key}"] a`).click();
    await p.getByLabel("Name").waitFor();
    await p.locator("main").getByRole("link", { name: "Back" }).click();
    await until("stands where it stood", async () => {
      const top = await p.evaluate(
        (k) => document.querySelector(`main li[data-key="${k}"] a`)?.getBoundingClientRect().top,
        link.key,
      );
      return Math.abs((top ?? 0) - link.top) < 3 ? true : String(top);
    });
    ok(p.url().endsWith("?kind=film"), p.url());
    return p;
  },
  async countAloud(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Amber Road").waitFor();
    await p.getByRole("searchbox").fill("harbour");
    await until("the count is said", () =>
      p.evaluate(() =>
        [...document.querySelectorAll("[aria-live]")].some((x) => /entries/.test(x.textContent)),
      ),
    );
    return p;
  },
  /** The list is read again while its next page is under way. */
  async nextPageWhileRead(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Amber Road").waitFor();
    let held: Promise<unknown> | undefined;
    await p.route("**/api/titles?*next=*", async (r) => {
      if (held === undefined) {
        held = new Promise((go) => setTimeout(go, 1200));
        await held;
      }
      await r.continue();
    });
    await p.evaluate(() => scrollBy(0, 3500));
    await p.waitForTimeout(200);
    const other = await look(main.url, "/titles/24");
    await other.getByLabel("Note").fill("z");
    await other.getByRole("button", { name: "Save changes" }).click();
    await until(
      "goes on",
      () =>
        p.evaluate(() => {
          scrollBy(0, 300);
          return (
            document.querySelectorAll("main li[data-key]").length > 0 &&
            scrollY > 5200 &&
            [...document.querySelectorAll("main li[data-key]")].some(
              (l) => l.getBoundingClientRect().top > 0,
            )
          );
        }),
      9000,
    );
    return p;
  },
  async keyboard(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Almanac").waitFor();
    await p.keyboard.press("Tab");
    ok(/Skip to content/.test(await focus(p)), await focus(p));
    await p.keyboard.press("Enter");
    ok((await focus(p)).startsWith("MAIN"), (await focus(p)).slice(0, 60));
    await row(p, "Almanac").getByRole("link").focus();
    await p.keyboard.press("Enter");
    await p.getByRole("heading", { level: 1, name: "Almanac" }).waitFor();
    return p;
  },
  /** The real sign-in is walked in enter.mjs. */
  async hidden(): Promise<Seen> {
    const main = await serve();
    const p = await look(main.url);
    await row(p, "Almanac").waitFor();
    const n = () => p.calls.filter((c) => c.includes("/api/changes")).length;
    ok(n() === 1, `one connection: ${n()}`);
    await p.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await p.waitForTimeout(300);
    const lists = p.calls.filter((c) => c.includes("/api/titles")).length;
    await p.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await until(
      "connects again and reads again",
      () => n() === 2 && p.calls.filter((c) => c.includes("/api/titles")).length > lists,
    );
    return p;
  },
  async appRestarts(): Promise<Seen> {
    const s = await serve();
    const p = await look(s.url);
    await row(p, "Almanac").waitFor();
    s.stop();
    await p.locator("main").getByText("No connection to the app.").waitFor({ timeout: 9000 });
    await row(p, "A Year in Lisbon").getByRole("button").click();
    await until("a press without an answer waits", async () =>
      (await row(p, "A Year in Lisbon").innerText()).includes("Waiting for the app"),
    );
    await p.waitForTimeout(300);
    await s.again();
    await until(
      "goes on by itself",
      async () => !(await p.locator("main").getByText("No connection to the app.").isVisible()),
      12000,
    );
    await until("the press is known to be lost", async () =>
      (await row(p, "A Year in Lisbon").innerText()).includes("Search now"),
    );
    return p;
  },
  async many(): Promise<Seen> {
    const s = await serve("-n", "72000");
    const p = await look(s.url);
    await p.locator("main").getByText("72,000 entries", { exact: true }).waitFor();
    for (let i = 0; i < 40; i += 1) {
      await p.evaluate(() => scrollBy(0, 1500));
      await p.waitForTimeout(40);
    }
    const n = await p.locator("main li[data-key]").count();
    ok(n < 400, `only what is seen is in the page: ${n}`);
    await until(
      "rows at the end of the way",
      async () =>
        await p.evaluate(() => {
          const e = document.elementFromPoint(700, 500)?.closest("li[data-key]");
          return e != null && e.textContent.trim() !== "";
        }),
    );
    return p;
  },
  async sourceAway(): Promise<Seen> {
    const s = await serve("-away", "Radarr", "-read-only");
    const p = await look(s.url);
    await p.getByText("Radarr did not answer").waitFor();
    ok(
      (await p.getByRole("button", { name: /Search now/ }).count()) === 0,
      "no button without the right",
    );
    await row(p, "Almanac").getByRole("link").click();
    await p.getByRole("heading", { level: 1, name: "Almanac" }).waitFor();
    ok(await p.getByLabel("Name").isDisabled(), "fields rest without the right");
    return p;
  },
};
