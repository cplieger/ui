/**
 * sign-in.ts: scenes of signing in and of one's own account, on the real sign-in: joining, a second step, what is lost and found again.
 * @module
 */

import {
  app,
  bobIsMade,
  enter,
  first,
  fresh,
  h1,
  house,
  join,
  leave,
  open,
  PASS,
  phone,
  second,
  sure,
  titles,
  totp,
  type Person,
} from "./people.js";
import { name, ok, until } from "./tools.js";

export const scenes: Readonly<Record<string, () => Promise<Person>>> = {
  async join(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a, { look: "laptop" });
    const kept = await p.evaluate(() =>
      JSON.stringify({
        ...localStorage,
        ...sessionStorage,
        at: location.href,
        state: history.state,
      }),
    );
    for (const x of [PASS, s.secret.replace(/ /g, ""), s.saved]) {
      ok(!kept.includes(x), "nothing secret stays in the browser");
    }
    ok(!a.log().includes(PASS) && !a.log().includes(s.saved), "nor in the log");
    return p;
  },
  async joinOnPhone(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/", { size: phone, dark: true });
    await first(p, a, { look: "phone-dark" });
    return p;
  },
  async longWords(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/", { size: phone, lang: "en-XA" });
    await p.locator("input[name=username]").fill("ann");
    await p.locator("input[name=password]").fill(a.code());
    await p.look("phone-long-1");
    await p.locator("button[type=submit]").click();
    await p.locator("input[name=new-password]").waitFor();
    const d = p.locator("summary").first();
    if (await d.isVisible()) {
      await d.click();
    }
    await p.look("phone-long-2");
    return p;
  },
  async rightToLeft(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/", { size: phone, lang: "ar-XB" });
    await p.locator("input[name=username]").fill("ann");
    await p.locator("input[name=password]").fill(a.code());
    await p.look("phone-rtl-1");
    await p.locator("button[type=submit]").click();
    await p.locator("input[name=new-password]").waitFor();
    const d = p.locator("summary").first();
    if (await d.isVisible()) {
      await d.click();
    }
    await p.look("phone-rtl-2");
    return p;
  },
  async again(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await leave(p);
    await p.reload();
    await h1(p, "Sign in to");
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill("wrong");
    await p.keyboard.press("Enter");
    await p.getByRole("main").getByText("This does not let you in").waitFor();
    await p.look("laptop-wrong");
    ok((await p.getByLabel("Name").inputValue()) === "ann", "the name stays");
    ok(
      (await p.evaluate(() => document.activeElement?.getAttribute("name"))) === "password",
      "the password field has the focus",
    );
    await p.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await h1(p, "Enter the code from your phone");
    await p.look("laptop-second");
    await p.getByLabel("Code", { exact: true }).fill("000000");
    await p.keyboard.press("Enter");
    await p.getByRole("main").getByText("This code is wrong").waitFor();
    ok(
      (await p.getByLabel("Code", { exact: true }).getAttribute("aria-invalid")) === "true",
      "marked at the field",
    );
    await p.getByLabel("Code", { exact: true }).fill(totp(s.secret, 0));
    await p.keyboard.press("Enter");
    await titles(p);
    return p;
  },
  async lostPhone(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await leave(p);
    await p.reload();
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await p.getByRole("button", { name: "I do not have my phone" }).click();
    await p.look("laptop-lost-phone");
    await p.getByRole("textbox", { name: "Recovery code" }).fill(s.saved);
    await p.getByRole("button", { name: "Continue" }).click();
    await h1(p, "Add a second step");
    const d = p.locator("summary", { hasText: "An authenticator app" });
    if (await d.isVisible()) {
      await d.click();
    }
    await p.look("laptop-new-app");
    const secret = await p.locator(".cp-code code").innerText();
    ok(secret !== s.secret, "a new secret");
    await p.getByLabel("Code the app shows now").fill(totp(secret, 0));
    await p.getByRole("button", { name: "Continue" }).click();
    await h1(p, "Keep this recovery code");
    ok((await p.locator(".cp-code code").innerText()) !== s.saved, "and a new recovery code");
    await p.getByRole("button", { name: "I have kept it" }).click();
    await titles(p);
    return p;
  },
  async weakPassword(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(a.code());
    await p.keyboard.press("Enter");
    await h1(p, "Set up your sign-in");
    const d = p.locator("summary", { hasText: "An authenticator app" });
    if (await d.isVisible()) {
      await d.click();
    }
    const secret = await p.locator(".cp-code code").innerText();
    await p.getByLabel("New password").fill("short");
    await p.getByLabel("Code the app shows now").fill(totp(secret, 0));
    await p.getByRole("button", { name: "Continue" }).click();
    await p
      .getByText(/Use at least \d+ characters/)
      .first()
      .waitFor();
    await p.look("laptop-weak");
    ok(
      (await p.locator(".cp-code code").innerText()) === secret,
      "the picture that was scanned stays",
    );
    await p.getByLabel("New password").fill(PASS);
    await p.getByRole("button", { name: "Continue" }).click();
    await h1(p, "Keep this recovery code");
    return p;
  },
  async endedWhileTyping(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await p.locator("main li[data-key] a").nth(2).click();
    await p.getByLabel("Note").fill("a long thought");
    await leave(p);
    await p.getByRole("button", { name: "Save changes" }).click();
    const d = p.getByRole("dialog");
    await d.getByRole("heading", { name: "Sign in again" }).waitFor();
    await p.look("laptop-ended");
    ok(!(await p.getByText("Note", { exact: true }).isVisible()), "what was open is hidden");
    await p.keyboard.press("Escape");
    ok(await d.isVisible(), "Escape does not open the page");
    ok((await d.getByLabel("Name").inputValue()) === "ann", "the name is there");
    await d.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await d.getByLabel("Code", { exact: true }).fill(totp(s.secret, 0));
    await p.keyboard.press("Enter");
    await until(
      "goes on and saves by itself",
      async () =>
        !(await d.isVisible()) &&
        !(await p.getByRole("button", { name: "Save changes" }).isVisible()),
    );
    ok((await p.getByLabel("Note").inputValue()) === "a long thought", "what was typed is there");
    return p;
  },
  async freshPress(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    let asked = 0;
    const posts = [];
    await p.route("**/api/searches", async (r) => {
      posts.push(1);
      if (asked++ < 2) {
        await r.fulfill({
          status: 403,
          contentType: "application/json",
          body: '{"code":"fresh_sign_in_needed","message":"x","request_id":"r"}',
        });
      } else {
        await r.continue();
      }
    });
    const b = p.getByRole("button", { name: /^Search now/ }).first();
    await b.click();
    const d = p.getByRole("dialog");
    await d.getByText("This needs a sign-in").waitFor();
    await p.look("laptop-fresh");
    await p.keyboard.press("Escape");
    await until("closed", async () => !(await d.isVisible()));
    await p.locator("main .cp-notice").getByText("Sign in again to do this.").waitFor();
    ok(posts.length === 1, "not sent again when it was closed");
    await b.click();
    await d.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await d.getByLabel("Code", { exact: true }).fill(totp(s.secret, 0));
    await p.keyboard.press("Enter");
    await until("the press goes again", () => posts.length === 3);
    return p;
  },
  async noAccounts(): Promise<Person> {
    const a = await app("whole", { empty: true });
    const p = await open(a);
    await p.getByText("Nobody has an account yet").waitFor();
    await p.look("laptop-first");
    return p;
  },
  /** Every answer brings a new secret; the one that was scanned must count. */
  async manyAnswers(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(a.code());
    await p.keyboard.press("Enter");
    await h1(p, "Set up your sign-in");
    await p.getByRole("button", { name: "Not you?" }).click();
    await h1(p, "Sign in to");
    ok(
      (await p.getByLabel("Password", { exact: true }).inputValue()) === "",
      "nothing of it stays",
    );
    return p;
  },
  /** The new sign-in has replaced the old one before its answer is here: the
   *  page hears of the end first, and must not take it for one. */
  async freshAnswerLate(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await titles(p);
    await p.route(
      "**/api/searches",
      (r) =>
        r.fulfill({
          status: 403,
          contentType: "application/json",
          body: '{"code":"fresh_sign_in_needed","message":"x","request_id":"r"}',
        }),
      { times: 1 },
    );
    await p.route("**/api/sign-in", async (r) => {
      if (r.request().method() !== "POST") {
        await r.continue();
        return;
      }
      const answer = await r.fetch();
      await new Promise((done) => setTimeout(done, 1500));
      await r.fulfill({ response: answer });
    });
    await p
      .getByRole("button", { name: /^Search now/ })
      .first()
      .click();
    await sure(p, s);
    await until(
      "the press goes again",
      () => p.calls.filter((c) => c === "POST /api/searches").length === 2,
    );
    ok((await p.getByRole("heading", { name: "Sign in to Trial" }).count()) === 0, "still in");
    await titles(p);
    return p;
  },
  /** The sign-in ends while nothing is typed: nothing of the page stays. */
  async ends(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    await titles(p);
    await leave(p);
    await p
      .getByRole("button", { name: /^Search now/ })
      .first()
      .click({ timeout: 3000 })
      .catch(() => undefined); // the page may have noticed by itself
    await p.getByRole("heading", { level: 1, name: "Sign in to Trial" }).waitFor();
    ok((await p.locator("main li[data-key]").count()) === 0, "nothing of the list stays");
    return p;
  },
  async noAnswer(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await h1(p, "Sign in to");
    await p.route("**/api/sign-in", (r) =>
      r.request().method() === "POST" ? r.abort() : r.continue(),
    );
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill("x");
    await p.keyboard.press("Enter");
    await p.getByRole("main").getByText("The app did not answer.").waitFor();
    ok(
      (await p.getByLabel("Password", { exact: true }).inputValue()) === "x",
      "what was typed stays",
    );
    return p;
  },
  /** The page is loaded anew while its owner is in the authenticator app. */
  async phoneDropsThePage(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/", { size: phone });
    const go = async () => {
      await p.getByLabel("Name").fill("ann");
      await p.getByLabel("Password", { exact: true }).fill(a.code());
      await p.keyboard.press("Enter");
      await h1(p, "Set up your sign-in");
      const d = p.locator("summary", { hasText: "An authenticator app" });
      if (await d.isVisible()) {
        await d.click();
      }
      return p.locator(".cp-code code").innerText();
    };
    const secret = await go();
    await p.reload();
    ok((await go()) === secret, "the same secret again");
    await p.getByLabel("New password").fill(PASS);
    await p.getByLabel("Code the app shows now").fill(totp(secret, 0));
    await p.getByRole("button", { name: "Continue" }).click();
    await h1(p, "Keep this recovery code");
    return p;
  },
  /** Somebody else signs in where the first one left a draft. */
  async anotherPerson(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await fresh(p);
    const made = await p.evaluate(
      async () =>
        await (
          await fetch("/api/people", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "bob", holds: ["titles.read", "titles.edit"] }),
          })
        ).json(),
    );
    ok(made.message === undefined, JSON.stringify(made));
    void s;
    await p.locator("main li[data-key] a").nth(2).click();
    await p.getByLabel("Note").fill("ann's thought");
    await leave(p);
    await p.getByRole("button", { name: "Save changes" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Name").fill("bob");
    await d.getByLabel("Password", { exact: true }).fill(made.code);
    await p.keyboard.press("Enter");
    await d.getByRole("heading", { name: "Set up your sign-in" }).waitFor();
    const inApp = d.locator("summary", { hasText: "An authenticator app" });
    if (await inApp.isVisible()) {
      await inApp.click();
    }
    await d.getByLabel("New password").fill("nine blue boats in the bay");
    await d
      .getByLabel("Code the app shows now")
      .fill(totp(await d.locator(".cp-code code").innerText(), 0));
    await d.getByRole("button", { name: "Continue" }).click();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await titles(p);
    ok(new URL(p.url()).pathname === "/", "the page begins at the start");
    await p.locator("main li[data-key] a").nth(2).click();
    ok((await p.getByLabel("Note").inputValue()) === "", "the draft is gone");
    ok(
      p.calls.filter((c) => c.startsWith("PUT")).length === 1,
      "ann's words were not saved as bob",
    );
    return p;
  },
  /** Ann's draft must go when bob signs in next to it. */
  async anotherPersonInAnotherTab(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    const code = await bobIsMade(p);
    await p.locator("main li[data-key] a").nth(3).click();
    await p.getByLabel("Note").fill("ann's thought");
    const puts = () => p.calls.filter((c) => c.startsWith("PUT")).length;
    const q = await second(p);
    await titles(q);
    await q.evaluate(() => fetch("/api/sign-out", { method: "POST" }));
    await q.reload();
    await join(q, "bob", code, "nine blue boats in the bay");
    await titles(q);
    await titles(p);
    ok(new URL(p.url()).pathname === "/", "the page begins at the start");
    ok(puts() === 0, "nothing was saved");
    ok((await p.locator("header .cp-avatar").innerText()) === "BO", "the page is bob's");
    return p;
  },
  /** Another person signs in in a second tab, and the first one never hears
   *  of it: whoever comes back to it finds the new person all the same. */
  async missedWord(): Promise<Person> {
    const a = await app();
    const p = await open(a, "about:blank");
    await p.addInitScript(() => {
      if (sessionStorage.getItem("deaf") !== null) {
        BroadcastChannel.prototype.addEventListener = () => undefined;
      }
    });
    await p.goto("/?lang=en");
    await p.evaluate(() => {
      sessionStorage.setItem("deaf", "");
    });
    await p.reload();
    await first(p, a);
    const code = await bobIsMade(p);
    const q = await second(p);
    await titles(q);
    await q.evaluate(() => fetch("/api/sign-out", { method: "POST" }));
    await q.reload();
    await h1(p, "Sign in to");
    await join(q, "bob", code, "nine blue boats in the bay");
    await titles(q);
    await p.waitForTimeout(3500); // a lost connection is said after three seconds
    ok(
      (await p.getByText("No connection to the app").count()) === 0,
      "the app is there: only the sign-in ended",
    );
    await p.bringToFront();
    await p.evaluate(() => dispatchEvent(new Event("focus"))); // no window here is ever left
    await titles(p);
    ok((await p.locator("header .cp-avatar").innerText()) === "BO", "the page is bob's");
    return p;
  },
  /** The sign-in ended here, and is made again in the other tab. */
  async sameInAnotherTab(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await p.locator("main li[data-key] a").nth(3).click();
    await p.getByLabel("Note").fill("a long thought");
    const q = await second(p);
    await titles(q);
    await leave(p);
    await p.getByRole("button", { name: "Save changes" }).click();
    await p.getByRole("dialog").getByRole("heading", { name: "Sign in again" }).waitFor();
    await q.reload();
    await h1(q, "Sign in to");
    await enter(q, totp(s.secret, 0));
    await titles(q);
    await until(
      "the window goes, the save too",
      async () =>
        (await p.getByRole("dialog").count()) === 0 &&
        !(await p.getByRole("button", { name: "Save changes" }).isVisible()),
    );
    ok((await p.getByLabel("Note").inputValue()) === "a long thought", "the words are there");
    return p;
  },
  async signedOutInAnotherTab(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    const q = await second(p);
    await titles(q);
    await q.evaluate(() => fetch("/api/sign-out", { method: "POST" }));
    await p.bringToFront();
    // a hidden page has closed its line and hears when it is looked at
    await h1(p, "Sign in to", name === "webkit" ? 60000 : undefined);
    ok((await p.locator("li[data-key]").count()) === 0, "nothing of the list stays");
    return p;
  },
  /** The window for a guarded press is open, and the sign-in ends. */
  async endsWhileFresh(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await p.route(
      "**/api/searches",
      (r) =>
        r.fulfill({
          status: 403,
          contentType: "application/json",
          body: '{"code":"fresh_sign_in_needed","message":"x","request_id":"r"}',
        }),
      { times: 1 },
    );
    await p
      .getByRole("button", { name: /^Search now/ })
      .first()
      .click();
    await p.getByRole("dialog").getByText("This needs a sign-in").waitFor();
    await leave(p);
    await p.evaluate(() => {
      new BroadcastChannel("cp-person").postMessage("");
    });
    const q = await second(p);
    await q.evaluate(() => {
      new BroadcastChannel("cp-person").postMessage("");
    });
    await p.waitForTimeout(400);
    ok((await p.locator("dialog[open]").count()) === 1, "one window");
    await p.getByRole("dialog").getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await p.getByRole("dialog").getByLabel("Code", { exact: true }).fill(totp(s.secret, 0));
    await p.keyboard.press("Enter");
    await until("no window stays", async () => (await p.locator("dialog[open]").count()) === 0);
    await titles(p);
    return p;
  },
  /** The app took the new password, its answer is lost, and so is the cookie. */
  async lostAnswerNewPassword(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(a.code());
    await p.keyboard.press("Enter");
    await h1(p, "Set up your sign-in");
    const d = p.locator("summary", { hasText: "An authenticator app" });
    if (await d.isVisible()) {
      await d.click();
    }
    const secret = await p.locator(".cp-code code").innerText();
    await p.getByLabel("New password").fill(PASS);
    await p.getByLabel("Code the app shows now").fill(totp(secret, -1));
    await p.route(
      "**/api/sign-in",
      async (r) => {
        if (r.request().method() !== "POST") {
          return r.continue();
        }
        await r.fetch();
        await p.context().clearCookies();
        await r.abort();
      },
      { times: 1 },
    );
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByRole("main").getByText("The app did not answer.").waitFor();
    ok(
      (await p.getByLabel("New password").inputValue()) === PASS,
      "the step stays, with what was typed",
    );
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByRole("main").getByText("It is not known whether").waitFor();
    await p.look("laptop-not-known");
    await enter(p, totp(secret, 0));
    await titles(p);
    return p;
  },
  /** The answer is lost, the cookie arrived: in, but without a recovery code. */
  async lostAnswerButIn(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(a.code());
    await p.keyboard.press("Enter");
    await h1(p, "Set up your sign-in");
    const d = p.locator("summary", { hasText: "An authenticator app" });
    if (await d.isVisible()) {
      await d.click();
    }
    const secret = await p.locator(".cp-code code").innerText();
    await p.getByLabel("New password").fill(PASS);
    await p.getByLabel("Code the app shows now").fill(totp(secret, -1));
    await p.route(
      "**/api/sign-in",
      async (r) => {
        if (r.request().method() !== "POST") {
          return r.continue();
        }
        const got = await r.fetch();
        await r.fulfill({ response: got, body: "<html>a proxy</html>", contentType: "text/html" });
      },
      { times: 1 },
    );
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByText("your recovery code did not arrive").waitFor();
    await p.getByRole("button", { name: "Continue" }).click();
    await titles(p);
    return p;
  },
  /** Everything one can do on one's own page. */
  async account(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a, { step: -1 });
    await p.getByRole("link", { name: "account of ann" }).click();
    await h1(p, "Your account");
    await p.getByRole("heading", { name: "Your keys" }).waitFor();
    await p.look("laptop-account");
    const d = p.getByRole("dialog");
    const again = async (pass: string, step: number) => {
      const w = p.getByRole("dialog", { name: /Sign in again|Enter the code/ });
      await w.getByLabel("Password", { exact: true }).fill(pass);
      await p.keyboard.press("Enter");
      await w.getByLabel("Code", { exact: true }).fill(totp(s.secret, step));
      await p.keyboard.press("Enter");
    };
    await p.getByRole("button", { name: "Change: Password" }).click();
    await d.getByLabel("New password").fill("short");
    await d.getByRole("button", { name: "Change password" }).click();
    await p.getByRole("dialog", { name: "Sign in again" }).waitFor();
    await p.look("laptop-account-again");
    await again(PASS, 0);
    await d
      .getByText(/Use at least \d+ characters/)
      .first()
      .waitFor();
    await p.look("laptop-account-password");
    await d.getByLabel("New password").fill("eleven old doors in the rain");
    await d.getByRole("button", { name: "Change password" }).click();
    await until("the windows go", async () => (await p.locator("dialog[open]").count()) === 0);
    await p.getByRole("button", { name: "Make a new one: Recovery code" }).click();
    await p.locator("dialog[open]").first().waitFor();
    if ((await p.getByRole("dialog", { name: "Sign in again" }).count()) === 1) {
      await again("eleven old doors in the rain", 1);
    }
    await d.getByRole("heading", { name: "Keep this recovery code" }).waitFor();
    ok((await d.locator(".cp-code code").innerText()) !== s.saved, "a new one");
    await p.keyboard.press("Escape");
    ok(await d.isVisible(), "Escape does not lose it");
    await d.getByRole("button", { name: "I have kept it" }).click();
    return p;
  },
  async accountKeys(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    await p.goto("/account");
    await p.getByRole("button", { name: "Make a key" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Name").waitFor();
    await p.look("laptop-account-key");
    await d.getByRole("button", { name: "Make a key" }).click();
    await sure(p, p);
    await d.locator("[aria-invalid=true]").first().waitFor();
    await d.getByLabel("Name").fill("backup script");
    await d.getByRole("checkbox", { name: "See titles" }).check();
    await d.getByLabel("Ends").selectOption("30");
    await d.getByRole("button", { name: "Make a key" }).click();
    await d.getByRole("heading", { name: "Your new key" }).waitFor();
    const secret = await d.locator(".cp-code code").innerText();
    ok(secret.length > 20, "a key");
    await d.getByRole("button", { name: "I have kept it" }).click();
    await p.getByText("backup script").waitFor();
    ok(!(await p.locator("main").innerText()).includes(secret), "it is shown once");
    const works = () =>
      p.evaluate(
        async (k) =>
          (
            await fetch("/api/titles?limit=1", {
              headers: { Authorization: `Bearer ${k}` },
              credentials: "omit",
            })
          ).status,
        secret,
      );
    ok((await works()) === 200, "it works");
    await p.getByRole("button", { name: "Withdraw: backup script" }).click();
    await p.look("laptop-account-withdraw");
    await d.getByRole("button", { name: "Withdraw" }).click();
    await until(
      "gone from the page",
      async () => (await p.getByText("backup script").count()) === 0,
    );
    ok((await works()) === 401, "and works no more");
    return p;
  },
  async accountSessions(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    const phone_ = await open(a, "/", { size: phone });
    await enter(phone_, totp(s.secret, 0));
    await titles(phone_);
    await p.goto("/account");
    await p.getByRole("button", { name: "Sign out everywhere else" }).waitFor();
    ok(
      (await p
        .locator("section", { has: p.getByRole("heading", { name: "Where you are signed in" }) })
        .getByRole("listitem")
        .count()) === 2,
      "two places",
    );
    await phone_.goto("/account");
    await h1(phone_, "Your account");
    await phone_.getByRole("heading", { name: "Where you are signed in" }).waitFor();
    await phone_.look("phone-account");
    await p.getByRole("button", { name: "Sign out everywhere else" }).click();
    await until(
      "one place",
      async () =>
        (await p
          .locator("section", { has: p.getByRole("heading", { name: "Where you are signed in" }) })
          .getByRole("listitem")
          .count()) === 1,
    );
    await phone_.bringToFront();
    await h1(phone_, "Sign in to", name === "webkit" ? 60000 : undefined);
    // its Linux build misses the end of a stream at times; the page gives up a silent one after 45 s
    await p.bringToFront();
    const q = await second(p);
    await titles(q);
    await p.bringToFront();
    await p.getByRole("button", { name: "Sign out", exact: true }).click();
    await h1(p, "Sign in to");
    await q.bringToFront();
    await h1(q, "Sign in to");
    await p.goBack().catch(() => undefined);
    ok(
      (await p.locator("li[data-key]").count()) === 0 &&
        !(await p.locator("body").innerText()).includes("Your account"),
      "Back shows nothing of it",
    );
    phone_.faults.forEach((f) => p.faults.push(f));
    return p;
  },
  /** There and back, in this tab. */
  async loginService(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    await house(p);
    const b = await open(a, "/titles/5");
    await b.getByRole("button", { name: "Sign in with House login" }).waitFor();
    await b.look("laptop-login-service");
    await b.getByRole("button", { name: "Sign in with House login" }).click();
    await b.locator("header .cp-avatar", { hasText: "BO" }).waitFor();
    ok(new URL(b.url()).pathname === "/titles/5", b.url());
    ok(!b.url().includes("sign_in"), "a clean address");
    await b.goto("/account");
    await b.getByText("Connected").waitFor();
    await b.look("laptop-account-by-service");
    b.faults.forEach((f) => p.faults.push(f));
    return p;
  },
  /** Over a page with unsaved work it opens in a tab of its own. */
  async loginServiceBeside(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    await fresh(p);
    const made = await p.evaluate(
      async () =>
        await (
          await fetch("/api/people", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "bob", holds: ["titles.read", "titles.edit"] }),
          })
        ).json(),
    );
    await house(p);
    const b = await open(a);
    await b.getByLabel("Name").fill("bob");
    await b.getByLabel("Password", { exact: true }).fill(made.code);
    await b.getByRole("button", { name: "Sign in", exact: true }).click();
    await b.getByRole("button", { name: "Use my account at House login" }).click();
    await titles(b);
    await b.locator("main li[data-key] a").nth(3).click();
    await b.getByLabel("Note").fill("bob's thought");
    await leave(b);
    await b.getByRole("button", { name: "Save changes" }).click();
    const d = b.getByRole("dialog");
    const [tab] = await Promise.all([
      b.context().waitForEvent("page"),
      d.getByRole("button", { name: "Sign in with House login" }).click(),
    ]);
    void tab;
    await until(
      "the window goes, the save too",
      async () =>
        (await b.getByRole("dialog").count()) === 0 &&
        !(await b.getByRole("button", { name: "Save changes" }).isVisible()),
    );
    ok((await b.getByLabel("Note").inputValue()) === "bob's thought", "the words are there");
    b.faults.forEach((f) => p.faults.push(f));
    return p;
  },
  /** Only the login service, and somebody invited with a one-time code. */
  async invitedServiceOnly(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    await first(p, a);
    await fresh(p);
    const made = await p.evaluate(
      async () =>
        await (
          await fetch("/api/people", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "bob", holds: ["titles.read"] }),
          })
        ).json(),
    );
    await house(p, "bob", { only: true, new_people: false });
    const b = await open(a);
    await b.getByRole("button", { name: "Sign in with House login" }).waitFor();
    await b.look("laptop-service-only");
    ok(!(await b.getByLabel("Name").isVisible()), "the fields are folded away");
    await b.getByText("Sign in with a name and password").click();
    await b.getByLabel("Name").fill("bob");
    await b.getByLabel("Password", { exact: true }).fill(made.code);
    await b.getByRole("button", { name: "Sign in", exact: true }).click();
    await b.getByRole("button", { name: "Use my account at House login" }).waitFor();
    await b.look("laptop-invited-by-service");
    await b.getByRole("button", { name: "Use my account at House login" }).click();
    await titles(b);
    b.faults.forEach((f) => p.faults.push(f));
    return p;
  },
  /** Over the page: Escape and another tab must not take it away unseen. */
  async recoveryCodeStays(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    await p.route(
      "**/api/searches",
      (r) =>
        r.fulfill({
          status: 403,
          contentType: "application/json",
          body: '{"code":"fresh_sign_in_needed","message":"x","request_id":"r"}',
        }),
      { times: 1 },
    );
    await p
      .getByRole("button", { name: /^Search now/ })
      .first()
      .click();
    const d = p.getByRole("dialog");
    await d.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await d.getByRole("button", { name: "I do not have my phone" }).click();
    await d.getByRole("textbox", { name: "Recovery code" }).fill("0123-4567-89AB-CDEF-RDXN");
    await p.keyboard.press("Enter");
    await d.getByText("This is not your recovery code").first().waitFor();
    await d.getByRole("textbox", { name: "Recovery code" }).fill(s.saved);
    await p.keyboard.press("Enter");
    await d.getByRole("heading", { name: "Add a second step" }).waitFor();
    const inApp = d.locator("summary", { hasText: "An authenticator app" });
    if (await inApp.isVisible()) {
      await d.getByRole("button", { name: "Continue" }).click();
      await d.getByText("Choose one of the two").first().waitFor();
      await inApp.click();
    }
    await d
      .getByLabel("Code the app shows now")
      .fill(totp(await d.locator(".cp-code code").innerText(), 0));
    await d.getByRole("button", { name: "Continue" }).click();
    await d.getByRole("heading", { name: "Keep this recovery code" }).waitFor();
    await p.keyboard.press("Escape");
    await p.keyboard.press("Escape");
    const q = await second(p);
    await titles(q);
    await q.evaluate(() => {
      new BroadcastChannel("cp-person").postMessage("");
    });
    await p.waitForTimeout(500);
    ok(
      await d.getByRole("heading", { name: "Keep this recovery code" }).isVisible(),
      "it stays until the person has it",
    );
    await p.bringToFront();
    await d.getByRole("button", { name: "I have kept it" }).click();
    await until(
      "then the press goes on",
      async () => (await p.locator("dialog[open]").count()) === 0,
    );
    return p;
  },
  /** A slow answer for the first person must not reach the next one. */
  async notYouWhileSending(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    let go: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      go = r;
    });
    await p.getByLabel("Name").fill("ann");
    await p.getByLabel("Password", { exact: true }).fill(a.code());
    await p.keyboard.press("Enter");
    await h1(p, "Set up your sign-in");
    const inApp = p.locator("summary", { hasText: "An authenticator app" });
    if (await inApp.isVisible()) {
      await inApp.click();
    }
    await p.getByLabel("New password").fill(PASS);
    await p.getByLabel("Code the app shows now").fill("000000");
    await p.route(
      "**/api/sign-in",
      async (r) => {
        if (r.request().method() !== "POST") {
          return r.continue();
        }
        await held;
        await r.continue().catch(() => undefined);
      },
      { times: 1 },
    );
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByRole("button", { name: "Not you?" }).click();
    await h1(p, "Sign in to");
    await p.getByLabel("Name").fill("bob");
    go();
    await p.waitForTimeout(800);
    ok(
      (await p.getByLabel("Name").inputValue()) === "bob" &&
        !(await p.locator("main").innerText()).includes("Set up"),
      "nothing of the first one comes back",
    );
    return p;
  },
  async focusAfterwards(): Promise<Person> {
    const a = await app();
    const p = await open(a);
    const s = await first(p, a);
    ok(
      (await p.evaluate(() => document.activeElement?.tagName)) === "H1",
      "the page is said by its heading",
    );
    await p.locator("main li[data-key] a").nth(2).click();
    await p.getByLabel("Note").fill("a thought");
    await leave(p);
    await p.keyboard.press("Tab");
    await p.getByRole("button", { name: "Save changes" }).focus();
    await p.keyboard.press("Enter");
    const d = p.getByRole("dialog");
    await d.getByLabel("Password", { exact: true }).fill(PASS);
    await p.keyboard.press("Enter");
    await d.getByLabel("Code", { exact: true }).fill(totp(s.secret, 0));
    await p.keyboard.press("Enter");
    await until("closed", async () => (await p.locator("dialog[open]").count()) === 0);
    await p.waitForTimeout(300);
    ok(
      (await p.evaluate(() => document.activeElement?.tagName)) !== "BODY",
      "and the focus is somewhere",
    );
    return p;
  },
  async wrongLinkBack(): Promise<Person> {
    const a = await app();
    const p = await open(a, "/?sign_in=login_service_down");
    await h1(p, "Sign in to");
    await p.waitForTimeout(300);
    ok(
      !(await p.locator("main").innerText()).includes("login service"),
      "a link alone says nothing about a login service",
    );
    ok(!p.url().includes("sign_in"), p.url());
    await p.evaluate(() => {
      sessionStorage.setItem("cp-service", "1");
    });
    await p.goto("/?sign_in=login_service_down");
    await p.getByRole("main").getByText("The login service does not answer").waitFor();
    await p.evaluate(() => {
      sessionStorage.setItem("cp-service", "1");
    });
    await p.goto("/?sign_in=%3Cimg%20src=x%3EYour%20account%20is%20locked");
    await h1(p, "Sign in to");
    ok(!(await p.locator("body").innerText()).includes("locked"), "a made-up code says nothing");
    return p;
  },
};
