/**
 * ready.ts: scenes of the pages every app gets by itself: people, keys, settings, the first start, copies, jobs, problems and the log.
 * @module
 */

import {
  app,
  first,
  fresh,
  h1,
  join,
  leave,
  open,
  PASS,
  phone,
  post,
  second,
  seen,
  sure,
  totp,
  type Person,
  signedOut,
} from "./people.js";
import { atEnd, browser, name, ok, until } from "./tools.js";

declare global {
  /** Set by a scene on a page that a load takes away. */
  var stayed: true | undefined;
}

export const scenes: Readonly<Record<string, () => Promise<Person>>> = {
  async people(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.getByRole("link", { name: "Settings" }).click();
    await h1(p, "Searching");
    await p.getByRole("link", { name: "People", exact: true }).click();
    await h1(p, "People");
    await p.getByRole("link", { name: "ann", exact: true }).waitFor();
    await p.look("laptop-people");
    await p.getByRole("button", { name: "Add somebody" }).click();
    const d = p.getByRole("dialog");
    await p.look("laptop-people-add");
    await d.getByLabel("Name").fill("bob");
    await d.getByRole("checkbox", { name: "See titles" }).check();
    await d.getByRole("checkbox", { name: "See the settings, never their secrets" }).check();
    await d.getByRole("button", { name: "Add", exact: true }).click();
    await sure(p, p);
    await d.getByRole("heading", { name: "Give bob this code" }).waitFor();
    await p.look("laptop-people-code");
    const code = await d.locator(".cp-code code").innerText();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await p.getByText("Invited").waitFor();
    const b = await open(a, "/", { size: phone });
    await join(b, "bob", code, "nine blue boats in the bay");
    await b.getByRole("heading", { level: 1, name: "Titles" }).waitFor();
    await b.goto("/settings");
    await b.getByLabel("Time between two rounds").waitFor();
    ok(
      (await b.getByLabel("Time between two rounds").isDisabled()) &&
        (await b.getByRole("button", { name: "Try these settings" }).count()) === 0 &&
        (await b.getByRole("link", { name: "People", exact: true }).count()) === 0,
      "bob sees the settings and cannot change them",
    );
    await b.goto("/");
    await p.getByText("Active").nth(1).waitFor();
    await p.getByRole("link", { name: "bob", exact: true }).click();
    await h1(p, "bob");
    await p.look("laptop-person");
    await p.getByLabel("Name others see").fill("Bob the builder");
    await p.getByRole("checkbox", { name: "Change titles" }).check();
    await p.getByText("2 unsaved changes").waitFor();
    await p.getByRole("button", { name: "Save changes" }).click();
    await h1(p, "Bob the builder");
    await b.bringToFront();
    await until(
      "bob may now start with more",
      async () =>
        await b.evaluate(async () =>
          (await (await fetch("/api/me")).json()).holds.includes("titles.edit"),
        ),
    );
    await p.bringToFront();
    await p.getByRole("button", { name: "Sign out everywhere" }).click();
    await b.bringToFront();
    await signedOut(b);
    await p.bringToFront();
    await p.getByRole("button", { name: "Make a one-time code" }).click();
    await d.getByLabel("They have lost their second step too").check();
    await d.getByRole("button", { name: "Make a one-time code" }).click();
    await d.getByRole("heading", { name: "Give bob this code" }).waitFor();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await p.getByRole("button", { name: "Remove: bob" }).click();
    await p.look("laptop-person-remove");
    await d.getByRole("button", { name: "Remove" }).click();
    await h1(p, "People");
    await until("bob is gone", async () => (await p.getByText("Bob the builder").count()) === 0);
    b.faults.forEach((f) => p.faults.push(f));
    return p;
  },
  /** One's own key: changed, given more, a new secret, switched off. */
  async keys(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await fresh(p);
    const made = await post(p, "/api/keys", { name: "agent", holds: ["titles.read"] });
    await p.goto("/account");
    await p.getByRole("link", { name: "agent" }).click();
    await h1(p, "agent");
    await p.getByRole("heading", { name: "Its secret" }).waitFor();
    await p.look("laptop-key");
    await p.getByLabel("Name", { exact: true }).fill("night agent");
    await p.getByRole("checkbox", { name: "Change titles" }).check();
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("heading", { level: 1, name: "night agent" }).waitFor();
    ok((await p.getByRole("dialog").count()) === 0, "no new secret for that");
    const works = (secret: string) => a.ask(secret);
    ok((await works(made.secret)) === 200, "the old secret still works");
    const d = p.getByRole("dialog");
    const grave = p.locator('main input[name="grave"]').first();
    await grave.check();
    await p.getByRole("button", { name: "Save changes" }).click();
    await d.getByRole("heading", { name: "The new secret of night agent" }).waitFor();
    await p.look("laptop-key-secret");
    const now = await d.locator(".cp-code code").innerText();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await d.waitFor({ state: "detached" });
    ok(
      now !== made.secret && (await works(made.secret)) === 401,
      "the first grave right ends the old secret",
    );
    await p.getByRole("button", { name: "Give it a new secret" }).click();
    await d.getByRole("heading", { name: "Give night agent a new secret?" }).waitFor();
    await p.look("laptop-key-new");
    await d.getByRole("button", { name: "Give it a new secret" }).click();
    await d.getByRole("heading", { name: "The new secret of night agent" }).waitFor();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await until(
      "two secrets, one of them with an end",
      async () =>
        (await p.locator("main li code").count()) === 2 &&
        (await p.locator("main li").filter({ hasText: /ends / }).count()) === 1,
    );
    await p.getByRole("checkbox", { name: "Switched off" }).check();
    await p.getByRole("button", { name: "Tick only what looks and changes nothing" }).click();
    ok(
      !(await grave.isChecked()) &&
        !(await p.getByRole("checkbox", { name: "Change titles" }).isChecked()) &&
        (await p.getByRole("checkbox", { name: "See titles" }).isChecked()),
      "only what looks",
    );
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.locator("main .cp-heading-row").getByText("Switched off").waitFor();
    await p.locator(".cp-savebar").getByText("Saved.").waitFor();
    await p.locator(".cp-savebar").waitFor({ state: "hidden" });
    await p.setViewportSize(phone);
    await p.look("phone-key");
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.goto("/settings/log");
    await p.getByText("A key was switched off").waitFor();
    await p.getByText("A key got a new secret").waitFor();
    await p
      .getByText(/may now: .*Change titles/)
      .first()
      .waitFor();
    await p
      .getByText(/may no longer: /)
      .first()
      .waitFor();
    await p.look("laptop-log-keys");
    await p.goto("/account/keys/1");
    await p.getByText("This key is no longer there.").first().waitFor();
    return p;
  },
  /** Somebody else's key: only less, until it is taken over; and what becomes of keys when their person goes. */
  async keysOfOthers(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await fresh(p);
    const { code } = await post(p, "/api/people", {
      name: "bob",
      holds: ["titles.read", "titles.edit", "keys.make"],
    });
    const b = await open(a);
    const pass = "nine blue boats in the bay";
    await join(b, "bob", code, pass);
    await b.getByRole("heading", { level: 1, name: "Titles" }).waitFor();
    await fresh(b, "bob", pass);
    const one = await post(b, "/api/keys", {
      name: "bobs script",
      holds: ["titles.read", "titles.edit"],
    });
    await b.evaluate(
      async ([url, secret]) => {
        const r = await fetch(url ?? "", {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
          body: JSON.stringify({ name: "bobs helper", holds: ["titles.read"] }),
        });
        if (!r.ok) {
          throw new Error(await r.text());
        }
      },
      [
        "/api/keys",
        (
          await post(b, "/api/keys", {
            name: "bobs maker",
            holds: ["titles.read"],
            grave: ["keys.make"],
          })
        ).secret,
      ],
    );
    await post(b, "/api/keys", { name: "bobs widget", holds: ["titles.read"] });
    await post(b, "/api/keys", { name: "bobs old one", holds: ["titles.read"] });
    await p.goto("/settings/keys");
    await p.getByRole("link", { name: "bobs script" }).click();
    await h1(p, "bobs script");
    await p.getByText("This key is not yours").waitFor();
    await p.look("laptop-key-of-bob");
    ok(
      (await p.getByRole("button", { name: "Give it a new secret" }).count()) === 0 &&
        (await p.getByRole("checkbox", { name: "Search subtitles" }).count()) === 0,
      "nothing that gives it more",
    );
    await p.getByRole("checkbox", { name: "Change titles" }).uncheck();
    await p.getByRole("button", { name: "Save changes" }).click();
    await until(
      "it can do less now",
      async () => (await p.getByRole("checkbox", { name: "Change titles" }).count()) === 0,
    );
    await p.getByRole("button", { name: "Take it over" }).click();
    const d = p.getByRole("dialog");
    await d.getByRole("heading", { name: "Take over bobs script?" }).waitFor();
    await p.look("laptop-key-take-over");
    await d.getByRole("button", { name: "Take it over" }).click();
    await d.getByRole("heading", { name: "The new secret of bobs script" }).waitFor();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await p.getByRole("button", { name: "Give it a new secret" }).waitFor();
    ok((await a.ask(one.secret)) === 401, "bob's secret has ended");
    ok((await p.getByText("This key is not yours").count()) === 0, "it is ann's now");
    await p.goto("/settings/people");
    await p.getByRole("link", { name: "bob", exact: true }).click();
    await h1(p, "bob");
    await p.getByRole("button", { name: "Remove: bob" }).click();
    await d.getByRole("button", { name: "Remove" }).click();
    await d.getByText("bob has keys.").first().waitFor();
    await p.look("laptop-remove-keys");
    await d.getByRole("button", { name: "Remove" }).click();
    await d.getByText("Say what becomes of this key.").first().waitFor();
    await d.getByLabel("bobs maker").selectOption("goes_on_with_new_secret");
    ok((await d.getByLabel("bobs helper").count()) === 0, "a key from another one follows it");
    await d.getByLabel("bobs widget").selectOption("goes_on");
    await d.getByLabel("bobs old one").selectOption("ends");
    await d.getByRole("button", { name: "Remove" }).click();
    await d.getByRole("heading", { name: "The new secret of bobs maker" }).waitFor();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await d.getByRole("heading", { name: "The new secret of bobs helper" }).waitFor();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await h1(p, "People");
    await until(
      "bob is gone",
      async () => (await p.getByRole("link", { name: "bob", exact: true }).count()) === 0,
    );
    await p.goto("/account");
    await p.getByRole("link", { name: "bobs widget" }).waitFor();
    ok((await p.getByRole("link", { name: "bobs old one" }).count()) === 0, "the other one ended");
    await p.goto("/settings/log");
    await p.getByText("before, it belonged to bob").first().waitFor();
    return p;
  },
  /** An answer that got lost, and one that comes after the sign-in has ended. */
  async keyAnswerLate(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await fresh(p);
    const made = await post(p, "/api/keys", { name: "agent", holds: ["titles.read"] });
    await p.goto("/account");
    await p.getByRole("link", { name: "agent" }).click();
    const d = p.getByRole("dialog");
    await p.route(
      "**/secret",
      async (r) => {
        await r.fetch();
        await r.abort();
      },
      { times: 1 },
    );
    await p.getByRole("button", { name: "Give it a new secret" }).click();
    await d.getByRole("button", { name: "Give it a new secret" }).click();
    await p.locator("main").getByText("The answer got lost").first().waitFor();
    await until(
      "both secrets stand there",
      async () => (await p.locator("main li code").count()) === 2,
    );
    ok((await a.ask(made.secret)) === 200, "the old one still works");
    let go: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      go = r;
    });
    await p.route(
      "**/secret",
      async (r) => {
        const res = await r.fetch();
        await gate;
        await r.fulfill({ response: res });
      },
      { times: 1 },
    );
    await p.getByRole("button", { name: "Give it a new secret" }).click();
    await d.getByRole("button", { name: "Give it a new secret" }).click();
    await p.waitForTimeout(400);
    await leave(p);
    const q = await second(p, "/");
    await signedOut(q);
    await p.bringToFront();
    await p.evaluate(() => {
      new BroadcastChannel("cp-person").postMessage("");
    });
    await until(
      "the page asks for the sign-in",
      async () => (await p.getByRole("heading", { name: /Sign in/ }).count()) > 0,
    );
    go();
    await p.waitForTimeout(700);
    ok(
      !(await p.locator("body").innerText()).includes("The new secret of"),
      "nothing is shown to whoever stands there now",
    );
    await p.look("laptop-key-late");
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await p.getByLabel("Code", { exact: true }).fill(totp(p.secret, 1));
    await p.keyboard.press("Enter");
    await d.getByRole("heading", { name: "The new secret of agent" }).waitFor();
    await d.getByRole("button", { name: "I have kept it" }).click();
    return p;
  },
  async jobs(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await Promise.all([
      p.waitForResponse((r) => r.request().method() === "POST"),
      p
        .getByRole("button", { name: /^Search now/ })
        .first()
        .click(),
    ]);
    await p.goto("/settings/jobs");
    await h1(p, "Background jobs");
    await p.getByText("Search subtitles").first().waitFor();
    await p.look("laptop-jobs");
    await p.getByRole("heading", { name: "Before" }).waitFor();
    await until(
      "it ends by itself",
      async () => (await p.getByText("Done", { exact: true }).count()) > 0,
    );
    await p.look("laptop-jobs-ended");
    return p;
  },
  async copies(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.goto("/settings/copies");
    await h1(p, "Copies");
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .waitFor({ timeout: 15000 });
    await p.waitForTimeout(1100);
    await p.getByRole("button", { name: "Make a copy now" }).click();
    await sure(p, p);
    await p
      .getByRole("button", { name: /^Restore/ })
      .nth(1)
      .waitFor({ timeout: 15000 });
    await p.look("laptop-copies");
    await p
      .getByRole("button", { name: /^Check/ })
      .first()
      .click();
    await until("checked", () =>
      p.evaluate(() =>
        [...document.querySelectorAll("[aria-live]")].some((x) =>
          x.textContent.includes("The copy is good"),
        ),
      ),
    );
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .click();
    const d = p.getByRole("dialog");
    await p.look("laptop-copies-restore");
    await d.getByRole("button", { name: "Restore" }).click();
    await until("the app restarts", () => a.life.ended === 1, 20000);
    await p.getByText("The data was brought back from a copy").waitFor({ timeout: 25000 });
    await p.look("laptop-copies-restored");
    return p;
  },
  async log(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.goto("/settings/log");
    await h1(p, "Security log");
    await p.getByText("Signed in with a one-time code").waitFor();
    await p.look("laptop-log");
    await p.goto("/settings/keys");
    await h1(p, "Keys");
    await p.getByText("Nobody has a key").waitFor();
    await p.goto("/settings/nothing");
    await p.getByRole("heading", { level: 1, name: "There is no page" }).waitFor();
    return p;
  },
  async settings(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/settings");
    await first(p, a, { list: "Searching" });
    await p.getByText("Nobody has changed anything here yet").waitFor();
    await p.look("laptop-settings");
    await p.getByLabel("Time between two rounds").fill("2");
    await p.getByRole("button", { name: "Add a site" }).click();
    await p.getByLabel("Address").fill("https://subs.example");
    await p.getByLabel("Key", { exact: true }).fill("a-secret-key");
    await p.getByText("2 unsaved changes").waitFor();
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByText("Allowed is 5 to 1440.").waitFor();
    await p.look("laptop-settings-wrong");
    await p.getByLabel("Time between two rounds").fill("30");
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByText(/^Last changed by ann/).waitFor();
    // the new entry stays unfolded
    await p.getByText("One is saved. Type a new one to replace it.").waitFor();
    await p.waitForTimeout(1000); // the change that the save was has come by then
    ok(await p.locator(".cp-savebar").getByText("Saved.").isVisible(), "it says that it is saved");
    await p.look("laptop-settings-saved");
    ok(
      (await p.locator("body").innerText()).includes("a-secret-key") === false &&
        (await p.getByLabel("Key", { exact: true }).inputValue()) === "",
      "the secret does not come back",
    );
    await p.getByRole("button", { name: "Add a site" }).click();
    await p.getByLabel("Address").nth(1).fill("https://down.example");
    await p.getByRole("button", { name: "Try these settings" }).click();
    await p.locator("main").getByText("Nothing answers at this address.").first().waitFor();
    await p.look("laptop-settings-test");
    await p.getByRole("button", { name: "Discard" }).click();
    await until("the new site is gone", async () => (await p.locator("summary").count()) === 1);
    await p.getByRole("button", { name: "Try these settings" }).click();
    await p.locator("main").getByText("These settings work.").waitFor();
    await p.locator("summary").first().click();
    await p.getByLabel("Address").fill("https://subs2.example");
    await p.getByText("The saved one will go to the new address.").waitFor();
    await p.getByLabel("Forget the saved one").check();
    await p.getByRole("button", { name: "Discard" }).click();
    await p.locator("summary", { hasText: "https://subs.example" }).waitFor();
    await p.locator("summary").first().click();
    ok(
      (await p.getByLabel("Key", { exact: true }).isEnabled()) &&
        (await p.getByText("The saved one will go").count()) === 0,
      "Discard puts all of it back",
    );
    const q = await second(p, "/settings/app/search");
    await h1(q, "Searching");
    await q.getByLabel("Time between two rounds").fill("45");
    await p.bringToFront();
    await p.getByLabel("Time between two rounds").fill("50");
    await p.getByRole("button", { name: "Add a site" }).click();
    await p.getByLabel("Address").nth(1).fill("https://third.example");
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.locator("main").getByText("third.example").waitFor();
    await until(
      "p's page is saved",
      async () => (await p.getByRole("button", { name: "Save changes" }).isVisible()) === false,
    );
    await q.bringToFront();
    await q.getByRole("button", { name: "Save changes" }).click();
    await q.getByText("Somebody else saved this while you changed it.").first().waitFor();
    await q.look("laptop-settings-changed");
    await q.getByRole("button", { name: "Save my changes too" }).click();
    await until("mine is saved, and theirs is still there", () =>
      q.evaluate(async () => {
        const { value } = await (await fetch("/api/settings/search")).json();
        return value.every === 45 && value.sites.length === 2 && value.sites[0].key.set === true;
      }),
    );
    await p.bringToFront();
    await until(
      "the other page shows it",
      async () => (await p.getByLabel("Time between two rounds").inputValue()) === "45",
    );
    for (const _ of [1, 2]) {
      if ((await p.locator("details").first().getAttribute("open")) === null) {
        await p.locator("summary").first().click();
      }
      await p
        .getByRole("button", { name: /^Remove: / })
        .first()
        .click();
    }
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByText("There is none yet.").waitFor();
    await p.goto("/settings/changes");
    await h1(p, "Changes to settings");
    await p.getByText("50 → 45").waitFor();
    await p.look("laptop-settings-changes");
    return p;
  },
  /** A window whose call is under way stays; what is shown once goes when somebody else signs in. */
  async shownOnce(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.goto("/settings/people");
    let go: () => void = () => undefined;
    let held = new Promise<void>((r) => {
      go = r;
    });
    await p.route("**/api/people", async (r) => {
      if (r.request().method() === "POST") {
        await held;
      }
      await r.continue();
    });
    await p.getByRole("button", { name: "Add somebody" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Name").fill("bob");
    await d.getByRole("button", { name: "Add", exact: true }).click();
    go();
    await sure(p, p);
    await d.getByRole("button", { name: "I have kept it" }).click();
    held = new Promise<void>((r) => {
      go = r;
    });
    await p.getByRole("button", { name: "Add somebody" }).click();
    await d.getByLabel("Name").fill("bill");
    await d.getByRole("button", { name: "Add", exact: true }).click();
    await d.getByRole("button", { name: "Cancel" }).click();
    await d.getByText("This is under way.").first().waitFor();
    await p.keyboard.press("Escape");
    await p.keyboard.press("Escape");
    ok(await d.isVisible(), "the window stays");
    go();
    await d.getByRole("heading", { name: "Give bill this code" }).waitFor();
    const code = await d.locator(".cp-code code").innerText();
    const q = await second(p, "/account");
    await q.getByRole("button", { name: "Sign out", exact: true }).click();
    await join(q, "bill", code, "nine blue boats in the bay");
    await q.getByRole("link", { name: "BI, account of bill" }).waitFor();
    await p.bringToFront();
    await until("nothing of ann is left", () =>
      p.evaluate(
        (c) => !document.body.innerText.includes(c) && document.querySelector("dialog") === null,
        code,
      ),
    );
    await p.getByRole("link", { name: "BI, account of bill" }).waitFor();
    return p;
  },
  /** The page says that somebody is there, warns before the end, and signs out at it. */
  async stillThere(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    const said = () => p.calls.filter((c) => c === "POST /api/me/alive").length;
    await until("the opened page says it", async () => said() === 1);
    await p.mouse.wheel(0, 300);
    await p.waitForTimeout(300);
    ok(said() === 1, "not twice in a minute");
    let ends = Date.now() + 100_000;
    await p.route("**/api/me/alive", (r) =>
      r.fulfill({ json: { ends: new Date(ends).toISOString() } }),
    );
    await p.route("**/api/me", async (r) => {
      const got = await r.fetch();
      await r.fulfill({
        response: got,
        json: { ...(await got.json()), sign_in_ends: new Date(ends).toISOString() },
      });
    });
    await p.evaluate(() => {
      const now = performance.now.bind(performance);
      performance.now = () => now() + 61_000;
    });
    await p.keyboard.press("Shift");
    const warn = p.locator("main").getByText("You are signed out at");
    await warn.waitFor();
    await p.look("laptop-ends-soon");
    ends = Date.now() + 3_600_000;
    await p.getByRole("button", { name: "I am still here" }).click();
    await warn.waitFor({ state: "detached" });
    await p.unroute("**/api/me/alive");
    await p.unroute("**/api/me");
    return p;
  },
  /** What a form does not show goes back as it was read; the order shown is the order asked for. */
  async title(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.reload();
    const [asked] = await Promise.all([p.waitForRequest(/api\/titles\?/), p.reload()]);
    ok(new URL(asked.url()).searchParams.get("sort") === "name", asked.url());
    await p.locator("main li[data-key] a").first().click();
    await p.getByLabel("Tags").fill("quiet\n\n  old ones ");
    await p.getByLabel("Note").fill("a note");
    await p.getByRole("button", { name: "Save changes" }).click();
    await until(
      "it is saved",
      async () => (await p.getByRole("button", { name: "Save changes" }).isVisible()) === false,
    );
    await p.reload();
    await p.getByLabel("Tags").waitFor();
    ok(
      (await p.getByLabel("Tags").inputValue()) === "quiet\nold ones" &&
        (await p.getByLabel("Note").inputValue()) === "a note",
      "all of it is saved",
    );
    await p.look("laptop-title");
    return p;
  },
  /** Solves the puzzle while the person types, and signs in with the password. */
  async unknownBrowser(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    const b = await open(a);
    const sends: { readonly puzzle?: unknown }[] = [];
    b.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/sign-in")) {
        sends.push(r.postDataJSON());
      }
    });
    await b.getByLabel("Name").fill("ann");
    await b.getByLabel("Password", { exact: true }).fill(PASS);
    await b.keyboard.press("Enter");
    await b.getByLabel("Code", { exact: true }).fill(totp(p.secret, 0));
    await b.keyboard.press("Enter");
    await b.getByRole("heading", { level: 1, name: "Titles" }).waitFor();
    ok(
      sends.length === 2 &&
        typeof sends[0]?.puzzle === "string" &&
        typeof sends[1]?.puzzle === "string" &&
        sends[0]?.puzzle !== sends[1]?.puzzle,
      `each step brings its own answer: ${sends.map((s) => typeof s.puzzle)}`,
    );
    return b;
  },
  /** An app with pages of its own: ours stand alone at /account. */
  async beside(): Promise<Person> {
    const a = await app("beside");
    const p = await open(a, "/account");
    await signedOut(p);
    await first(p, a, { list: "Your account" });
    await p.look("laptop-beside");
    await p.getByRole("link", { name: "Settings" }).click();
    await h1(p, "Searching");
    ok(new URL(p.url()).pathname === "/account/settings", p.url());
    await p.getByRole("link", { name: "People", exact: true }).click();
    await p.getByRole("link", { name: "ann", exact: true }).click();
    await h1(p, "ann");
    ok(/^\/account\/settings\/people\/\d+$/.test(new URL(p.url()).pathname), p.url());
    await p.reload();
    await h1(p, "ann");
    await p.getByRole("link", { name: "Back", exact: true }).click();
    await h1(p, "People");
    await p.evaluate(() => {
      globalThis.stayed = true;
    });
    await Promise.all([
      p.waitForEvent("load"),
      p.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Trial" }).click(),
    ]);
    ok(
      await p.evaluate(() => globalThis.stayed === undefined && location.pathname === "/"),
      "the app's own page is loaded, not drawn",
    );
    return p;
  },
  /** A new app begins with its settings, one step after another, and with a look over all. */
  async firstStart(): Promise<Person> {
    const a = await app("first");
    const p = await open(a);
    await first(p, a, { list: "Shelf" });
    ok(new URL(p.url()).pathname === "/settings/start", p.url());
    ok((await p.title()) === "Step 1 of 3: Shelf · Trial", await p.title());
    await p.getByLabel("Folder").waitFor();
    await p.look("laptop-first-1");
    ok(
      (await p.locator(".cp-steps li[aria-current=step]").innerText()).startsWith("Shelf"),
      "the step is marked",
    );
    ok(
      (await p.getByRole("button", { name: "Save and go on" }).isVisible()) &&
        !(await p.getByRole("button", { name: "Discard" }).isVisible()),
      "what the app came with can be saved as it is",
    );
    ok(
      ((await p.getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/\s+/g, " ") ===
        "Step 1 of 3: Shelf",
      "the heading says where one is",
    );
    await p.getByLabel("Folder").fill("");
    await p.getByRole("button", { name: "Save and go on" }).click();
    await p.locator("main .cp-field-error").first().waitFor();
    ok(new URL(p.url()).pathname === "/settings/start", "a fault stays here");
    await p.getByLabel("Folder").fill("/films");
    if (name !== "webkit") {
      // its tool hangs after a journey that was called off
      await p.getByRole("link", { name: "Leave it out for now" }).click();
      await p.getByRole("button", { name: "Stay" }).click();
      ok((await p.getByLabel("Folder").inputValue()) === "/films", "what is typed stays");
    }
    await p.getByRole("button", { name: "Save and go on" }).click();
    await h1(p, "Searching");
    await until("the focus is at the step's heading", () =>
      p.evaluate(() => document.activeElement?.tagName === "H1"),
    );
    await p.getByRole("button", { name: "Add a site" }).click();
    const key = p.getByRole("link", { name: "Make a key at the site" });
    await key.waitFor();
    ok(
      (await key.getAttribute("href")) === "https://example.org/account/keys" &&
        (await key.getAttribute("target")) === "_blank",
      "the way to where a key is made",
    );
    await p.look("laptop-first-2");
    await p.getByRole("button", { name: "Discard" }).click();
    await p.getByRole("link", { name: "Leave it out for now" }).click();
    await h1(p, "Look it over");
    await p.getByText("/films").waitFor();
    await until(
      "a step nobody set is not ticked",
      async () =>
        (await p.locator(".cp-steps li").nth(1).getAttribute("data-state")) === "todo" &&
        (await p.locator(".cp-steps li").nth(0).getAttribute("data-state")) === "done" &&
        ((await p.locator(".cp-steps-compact").textContent()) ?? "").includes(
          "Searching, left out",
        ),
    );
    await p.getByText("Last changed by ann").waitFor();
    await p.getByText("As the app came. Nobody has set this yet.").waitFor();
    await p.getByText("30 days").waitFor();
    await p.look("laptop-first-3");
    await p.getByRole("link", { name: "Change: Searching" }).click();
    await h1(p, "Searching");
    await p.locator("main ol").getByRole("link", { name: "Shelf" }).click();
    await h1(p, "Shelf");
    ok((await p.getByLabel("Folder").inputValue()) === "/films", "the saved folder");
    await p.goBack();
    await h1(p, "Searching");
    await p.goto("/settings/start/look-over");
    await p.getByRole("link", { name: "Open Trial" }).click();
    await h1(p, "Titles");
    await p.goto("/");
    await h1(p, "Titles");
    ok(new URL(p.url()).pathname === "/", "once set, it does not come again");
    await p.route("**/api/settings/search", (r) => r.abort());
    await p.goto("/settings/start/look-over");
    await p.getByText("/films").waitFor();
    await p.getByRole("button", { name: "Try again" }).waitFor();
    await p.unroute("**/api/settings/search");
    await p
      .getByRole("button", { name: "Try again" })
      .click({ timeout: 2000 })
      .catch(() => undefined); // a change elsewhere may have read it again already
    await p.getByText("60 minutes").waitFor();
    const { code } = await post(p, "/api/people", {
      name: "bob",
      holds: ["titles.read", "settings.read"],
    }).catch(async () => {
      await fresh(p);
      return post(p, "/api/people", { name: "bob", holds: ["titles.read", "settings.read"] });
    });
    const b = await open(a);
    await join(b, "bob", code, "nine blue boats in the bay");
    await h1(b, "Titles");
    await b.goto("/settings/start");
    await b.getByText("There is no page at this address.").first().waitFor();
    return p;
  },
  async firstStartOnPhone(): Promise<Person> {
    const a = await app("first");
    const p = await open(a, "/", { size: phone, dark: true });
    await first(p, a, { list: "Shelf" });
    await p.getByLabel("Folder").waitFor();
    await p.look("phone-first-1");
    ok(
      (await p.getByText("There is a copy of this app").count()) === 0,
      "its own copy of nothing is no offer",
    );
    await p.route("**/api/copies", async (r) => {
      const got = await r.fetch();
      await r.fulfill({
        response: got,
        body: (await got.text()).replaceAll(
          /("id":"trial\.settings\.shelf"[^}]*"records":)0/g,
          "$11",
        ),
      });
    });
    await p.reload();
    await p.getByText("There is a copy of this app").waitFor();
    await p.look("phone-first-copy");
    ok(
      (await p.getByRole("link", { name: "To the copies" }).getAttribute("href")) ===
        "/settings/copies",
      "the way to the copies",
    );
    ok(
      (await p.locator(".cp-steps-compact").isVisible()) &&
        !(await p.locator(".cp-steps").isVisible()),
      "the steps in short",
    );
    await p.getByRole("link", { name: "Leave it out for now" }).click();
    await p.getByRole("link", { name: "Leave it out for now" }).click();
    await h1(p, "Look it over");
    await p.getByText("30 days").waitFor();
    await p.look("phone-first-3");
    await p.goto("/");
    await h1(p, "Shelf");
    await p.getByRole("link", { name: "T Trial" }).or(p.locator(".cp-wordmark")).first().click();
    await h1(p, "Titles");
    return p;
  },
  /** The settings alone come back from a copy, with nothing restarted. */
  async settingsFromCopy(): Promise<Person> {
    const a = await app("first");
    const p = await open(a);
    const s = await first(p, a, { list: "Shelf" });
    await p.getByRole("button", { name: "Save and go on" }).click();
    await h1(p, "Searching");
    await p.goto("/");
    await h1(p, "Titles");
    ok(new URL(p.url()).pathname === "/", "the defaults were chosen, so it is over");
    await p.goto("/settings/copies");
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .waitFor({ timeout: 15000 });
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .click();
    const d = p.getByRole("dialog");
    await d.getByText("The app restarts with this copy.").waitFor();
    ok((await d.getByRole("radio").count()) === 0, "a copy without settings gives no choice");
    await d.getByRole("button", { name: "Cancel" }).click();
    await p.waitForTimeout(1100);
    await p.getByRole("button", { name: "Make a copy now" }).click();
    if (
      await p
        .locator("dialog[aria-labelledby=sign-again]")
        .waitFor({ timeout: 2500 })
        .then(
          () => true,
          () => false,
        )
    ) {
      await sure(p, s);
    }
    await p
      .getByRole("button", { name: /^Restore/ })
      .nth(1)
      .waitFor({ timeout: 15000 });
    await p.goto("/settings/app/shelf");
    await p.getByLabel("Folder").fill("/elsewhere");
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByText("Last changed by ann").waitFor();
    await until(
      "saved",
      async () => !(await p.getByRole("button", { name: "Save changes" }).isVisible()),
    );
    await p.goto("/settings/copies");
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .click();
    await d.getByRole("radio", { name: /^The settings alone/ }).waitFor();
    ok(
      await d.getByRole("radio", { name: /^The settings alone/ }).isChecked(),
      "what does less is chosen",
    );
    await p.look("laptop-copies-settings");
    await d.getByRole("button", { name: "Restore" }).click();
    await p.locator("main").getByText("The settings are as they were. 1 value changed.").waitFor();
    await p.look("laptop-copies-settings-done");
    ok(a.life.ended === 0, "nothing restarts");
    await p.getByRole("link", { name: "What changed" }).click();
    await h1(p, "Changes to settings");
    await p.getByText("/elsewhere → /media").waitFor();
    await p.goto("/settings/app/shelf");
    await p.getByLabel("Folder").waitFor();
    ok((await p.getByLabel("Folder").inputValue()) === "/media", "the folder is back");
    return p;
  },
  /** Somebody else saves while a person is in a field: the cursor stays where it
   *  is, and the new value comes once they leave the field. */
  async savedWhileInAField(): Promise<Person> {
    const a = await app("first");
    const p = await open(a);
    await first(p, a, { list: "Shelf" });
    await p.getByRole("button", { name: "Save and go on" }).click();
    await h1(p, "Searching");
    await p.goto("/settings/app/shelf");
    const folder = p.getByLabel("Folder");
    await folder.waitFor();
    const q = await second(p, "/settings/app/shelf");
    await q.getByLabel("Folder").fill("/elsewhere");
    await folder.focus();
    await folder.selectText();
    await folder.evaluate((x) => {
      x.dataset["mine"] = "";
    });
    const save = async (): Promise<void> => {
      await q.getByRole("button", { name: "Save changes" }).click();
      await q.locator(".cp-savebar").getByText("Saved.").waitFor();
      await p.waitForTimeout(700); // the change has come to the other page by then
    };
    await save();
    ok(
      await folder.evaluate(
        (x: HTMLInputElement) =>
          x.dataset["mine"] === "" &&
          document.activeElement === x &&
          x.selectionStart === 0 &&
          x.selectionEnd === x.value.length,
      ),
      "the field stays as the person has it",
    );
    await p.keyboard.press("Tab");
    await until("the new value comes", async () => (await folder.inputValue()) === "/elsewhere");
    // What is typed stays; the newer value comes once it is given up.
    await folder.fill("/mine");
    await q.getByLabel("Folder").fill("/third");
    await save();
    ok((await folder.inputValue()) === "/mine", "what is typed stays");
    await p.getByRole("button", { name: "Discard" }).click();
    await until("the newer value comes", async () => (await folder.inputValue()) === "/third");
    // After a save nothing can be typed until what was saved is read again.
    await p.route("**/api/settings/shelf", async (r) => {
      if (r.request().method() === "GET") {
        await p.waitForTimeout(1500);
      }
      await r.continue();
    });
    await folder.fill("/fourth");
    const saved = p.waitForResponse((r) => r.request().method() === "PUT");
    await p.getByRole("button", { name: "Save changes" }).click();
    await saved;
    await p.waitForTimeout(300);
    ok(await folder.evaluate((x) => x.closest("[inert]") !== null), "it waits for the new form");
    await p.locator(".cp-savebar").getByText("Saved.").waitFor();
    await folder.fill("/fifth");
    ok((await folder.inputValue()) === "/fifth", "and then goes on");
    ok(!(await p.locator(".cp-savebar").getByText("Saved.").isVisible()), "nor is that saved");
    return p;
  },
  /** A copy is on its way back: another is not offered, and refused with a
   *  sentence when somebody else was quicker. */
  async copyWaits(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.goto("/settings/copies");
    const restore = p.getByRole("button", { name: /^Restore/ });
    await restore.first().waitFor();
    await p.route("**/api/copies/*/restore", (r) =>
      r.fulfill({ status: 409, json: { code: "copy_waits", message: "Wait.", request_id: "1" } }),
    );
    await restore.first().click();
    const d = p.getByRole("dialog");
    await d.getByRole("button", { name: "Restore" }).click();
    if (await p.locator("dialog[aria-labelledby=sign-again]").isVisible()) {
      await sure(p, p);
    }
    await d.locator(".cp-notice").getByText("A copy is on its way back already.").waitFor();
    await d.getByRole("button", { name: "Cancel" }).click();
    await p.route("**/api/copies", async (r) => {
      const got = await r.fetch();
      const all = (await got.json()) as object;
      const placed = new Date().toISOString();
      await r.fulfill({
        response: got,
        json: { ...all, last_restore: { state: "waiting", copy: "x", placed } },
      });
    });
    await p.reload();
    await p.getByRole("button", { name: "Do not restore" }).waitFor();
    ok((await restore.count()) === 0, "no second one is offered");
    ok((await p.getByRole("button", { name: /^Check/ }).count()) > 0, "looking is");
    await p.look("laptop-copies-waits");
    return p;
  },
  /** The settings alone are refused, then everything is taken: said as what it is. */
  async restoreAfterRefusal(): Promise<Person> {
    const a = await app("first");
    const p = await open(a);
    const s = await first(p, a, { list: "Shelf" });
    await p.getByRole("button", { name: "Save and go on" }).click();
    await h1(p, "Searching");
    await p.goto("/settings/copies");
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .waitFor();
    await p.waitForTimeout(1100); // the names of copies are of whole seconds
    await p.getByRole("button", { name: "Make a copy now" }).click();
    const again = p.locator("dialog[aria-labelledby=sign-again]");
    const asked = await again.waitFor({ timeout: 2500 }).then(
      () => true,
      () => false,
    );
    if (asked) {
      await sure(p, s);
    }
    await p
      .getByRole("button", { name: /^Restore/ })
      .nth(1)
      .waitFor();
    await p.route("**/api/settings/from-copy/**", (r) =>
      r.fulfill({
        status: 409,
        contentType: "application/json",
        body: '{"code":"changed","message":"x","request_id":"r"}',
      }),
    );
    await p
      .getByRole("button", { name: /^Restore/ })
      .first()
      .click();
    const d = p.getByRole("dialog");
    await d.getByRole("radio", { name: /^The settings alone/ }).waitFor();
    await d.getByRole("button", { name: "Restore" }).click();
    await d.locator(".cp-notice[data-tone=danger]").waitFor();
    await d.getByRole("radio", { name: /^Everything/ }).check();
    await d.getByRole("button", { name: "Restore" }).click();
    await until("the page says what happens", async () => {
      const text = await p.locator("main").innerText();
      ok(!text.includes("The settings were like that already"), "it does not say nothing changed");
      return /The app restarts with the copy|The data was brought back from a copy/.test(text);
    });
    await until("the app restarts", () => a.life.ended === 1, 20_000);
    return p;
  },
  /** A step is left out while it is being saved: what became of it decides. */
  async skipWhileSaving(): Promise<Person> {
    const a = await app("first");
    const p = await open(a);
    await first(p, a, { list: "Shelf" });
    let answer: (well: boolean) => void = () => undefined;
    await p.route("**/api/settings/shelf", async (r) => {
      if (r.request().method() !== "PUT") {
        await r.continue();
        return;
      }
      const well = await new Promise<boolean>((done) => {
        answer = done;
      });
      await (well ? r.continue() : r.abort());
    });
    if (name === "webkit") {
      return p; // its tool hangs after a journey that was called off
    }
    const save = p.getByRole("button", { name: "Save and go on" });
    const skip = p.getByRole("link", { name: "Leave it out for now" });
    const leaveWhile = async (well: boolean): Promise<void> => {
      const sent = p.waitForRequest((r) => r.method() === "PUT");
      await save.click();
      await sent;
      await skip.evaluate((x: HTMLElement) => {
        x.click();
      });
      await p.waitForTimeout(400);
      ok(new URL(p.url()).pathname === "/settings/start", "it waits for the answer");
      answer(well);
    };
    await leaveWhile(false);
    await p.locator("main").getByText("The app did not answer.").first().waitFor();
    ok(new URL(p.url()).pathname === "/settings/start", "what went wrong is said where it was");
    await leaveWhile(true);
    await h1(p, "Searching");
    ok(new URL(p.url()).pathname === "/settings/start/search", "one step on, not two");
    return p;
  },
  async problems(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.getByRole("link", { name: "1 thing is wrong" }).click();
    await h1(p, "What is wrong now");
    await p.getByText("A site refuses the app's key").waitFor();
    await p.look("laptop-problems");
    return p;
  },
  async signInSettings(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a, { list: "Titles" });
    await p.goto("/settings/sign-in");
    await h1(p, "How people sign in");
    await p.getByLabel("Signed out elsewhere").waitFor();
    await p.look("laptop-sign-in-settings");
    await p.getByLabel("Signed out elsewhere").fill("2");
    await p.getByLabel("Networks at home").fill("10.20.30.0/24");
    await p.getByRole("button", { name: "Save changes" }).click();
    await sure(p, p);
    await p.getByText("Allowed is 5 to 1440.").waitFor();
    await p.getByLabel("Signed out elsewhere").fill("45");
    await p.getByRole("button", { name: "Save changes" }).click();
    await until("it is saved", () =>
      p.evaluate(async () => {
        const r = await (await fetch("/api/settings/sign-in")).json();
        return r.idle_elsewhere === 45 && r.networks[0] === "10.20.30.0/24";
      }),
    );
    return p;
  },
  async oldBrowser(): Promise<Person> {
    const a = await app();
    const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: a.url });
    await context.addInitScript(() => {
      Reflect.deleteProperty(globalThis, "URLPattern");
    });
    atEnd(() => context.close());
    const p = seen(await context.newPage());
    await p.goto("/titles/3");
    await p.getByRole("heading", { name: "This page did not start" }).waitFor();
    return p;
  },
  async onPhone(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/settings/people", { size: phone, dark: true });
    await first(p, a, { list: "People" });
    await p.getByRole("link", { name: "ann", exact: true }).waitFor();
    await p.look("phone-people");
    await p.getByRole("link", { name: "ann", exact: true }).click();
    await h1(p, "ann");
    await p.look("phone-person");
    await p.goto("/settings/log");
    await p.getByText("Signed in with a one-time code").waitFor();
    await p.look("phone-log");
    await p.goto("/settings/app/search");
    await p.getByRole("button", { name: "Add a site" }).click();
    await p.getByLabel("Address").fill("https://subs.example");
    await p.look("phone-settings");
    return p;
  },
};
