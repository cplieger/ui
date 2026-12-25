/**
 * people.ts: an app with everything the ready pages stand on, and the people
 * who use it: they join with a one-time code, sign in with a password and a
 * code, and prove it is them once more.
 * @module
 */

import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomInt } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { get } from "node:https";
import { tmpdir } from "node:os";
import { join as path } from "node:path";

import type { Page } from "playwright";

import {
  atEnd,
  browser,
  check,
  follow,
  freePort,
  name,
  ok,
  PAGES,
  PATIENCE,
  PROGRAM,
  shut,
  until,
  type Seen,
} from "./tools.js";

/** A page somebody signs in on; `secret` is that of their authenticator app. */
export type Person = Seen & {
  secret: string;
  /** Looks at the page as it stands, as `check` does. */
  readonly look: (what: string) => Promise<void>;
};
/** The app, running with accounts and data of its own. */
interface App {
  readonly url: string;
  readonly dir: string;
  /** The one-time code of the first person, ann. */
  readonly code: () => string;
  /** Runs a command on the server, as an admin does there. */
  readonly command: (...args: readonly string[]) => Promise<string>;
  /** How often it ended and was started again. */
  readonly life: { ended: number };
  readonly log: () => string;
  /** The status a program with this secret hears. */
  readonly ask: (secret: string) => Promise<number>;
}

/** Where the first of the app's three ports lies, and how far each is from it. */
const FIRST = 18_643;
const PORTS = [0, 38, 47];
/** How far to move all of them so that nobody is there yet. They stay below
 *  those a system gives to whoever asks for any. */
async function shiftOf(): Promise<number> {
  for (;;) {
    const by = randomInt(1400, 13_000);
    const free = await Promise.all(PORTS.map((x) => freePort(FIRST + by + x)));
    if (free.every((x) => x !== undefined)) {
      return by;
    }
  }
}
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Starts the app with one of its pages: `whole`, `first`, or `beside`. */
export async function app(
  page = "whole",
  { empty = false }: { readonly empty?: boolean } = {},
): Promise<App> {
  const by = await shiftOf();
  const dir = mkdtempSync(path(tmpdir(), "scene-"));
  const url = `https://127.0.0.1:${String(FIRST + by)}`;
  const args = [
    "-data",
    dir,
    "-page",
    path(PAGES, page),
    "-shift",
    String(by),
    "-site",
    url,
  ].concat("-description", path(PAGES, "openapi.json"));
  const life = { ended: 0 };
  let log = "";
  let over = false;
  let one: ChildProcess | undefined;
  const go = async (): Promise<void> => {
    const now = spawn(PROGRAM, ["whole", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    one = now;
    let said = "";
    now.stderr.on("data", (d: Buffer) => {
      said += d.toString();
      log += d.toString();
    });
    now.on("exit", () => {
      life.ended += 1;
      if (!over) {
        void go(); // as a container would
      }
    });
    for (let i = 0; i < 100 && !said.includes("trial: https"); i += 1) {
      await pause(100);
    }
    ok(said.includes("trial: https") || over, `the app does not start: ${said.slice(-500)}`);
    await until("it hears commands", () => over || existsSync(path(dir, "app.sock")));
  };
  atEnd(async () => {
    over = true;
    one?.kill();
    await pause(100);
    rmSync(dir, { recursive: true, force: true });
  });
  await go();
  const command = (...a: readonly string[]): Promise<string> =>
    new Promise((done, fail) => {
      const told = ["-description", path(PAGES, "openapi.json")];
      const c = spawn(PROGRAM, ["whole", "-data", dir, ...told, ...a], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let answer = "";
      let trouble = "";
      c.stdout.on("data", (d: Buffer) => (answer += d.toString()));
      c.stderr.on("data", (d: Buffer) => (trouble += d.toString()));
      c.on("close", (n) => {
        if (n === 0) {
          done(answer);
        } else {
          fail(new Error(`${a.join(" ")}: ${trouble} ${answer}`));
        }
      });
    });
  const code = empty
    ? ""
    : (
        JSON.parse(await command("call", "people.first", '{"name":"ann"}')) as {
          readonly code: string;
        }
      ).code;
  const ask: App["ask"] = (secret) =>
    new Promise((done, fail) => {
      const how = {
        headers: { Authorization: `Bearer ${secret}` },
        // The certificate is the app's own, and names it so.
        ca: readFileSync(path(dir, "tls-public/bundle.pem")),
        servername: "trial.internal",
      };
      get(`${url}/api/titles?limit=1`, how, (r) => {
        r.resume();
        done(r.statusCode ?? 0);
      }).on("error", fail);
    });
  return { url, dir, code: () => code, command, life, log: () => log, ask };
}

/** A page with what the scenes want to know of it. */
export const seen = (page: Page): Person => {
  const p = Object.assign(follow(page), { secret: "", look: (what: string) => check(p, what) });
  p.setDefaultTimeout(PATIENCE);
  return p;
};
export async function open(
  a: App,
  at = "/",
  {
    size = { width: 1280, height: 800 },
    lang = "en",
    dark = false,
  }: {
    readonly size?: { readonly width: number; readonly height: number };
    readonly lang?: string;
    readonly dark?: boolean;
  } = {},
): Promise<Person> {
  const phone = size.width < 500;
  const context = await browser.newContext({
    viewport: size,
    ignoreHTTPSErrors: true,
    baseURL: a.url,
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
    colorScheme: dark ? "dark" : "light",
    hasTouch: phone,
    isMobile: phone && name !== "firefox",
  });
  atEnd(() => shut(context));
  const p = seen(await context.newPage());
  await p.goto(`${at}${at.includes("?") ? "&" : "?"}lang=${lang}`);
  return p;
}
/** One more tab of the same browser. Its faults count for the first one. */
export async function second(p: Person, at = "/"): Promise<Person> {
  const q = Object.assign(seen(await p.context().newPage()), { faults: p.faults });
  await q.goto(at);
  return q;
}

export const PASS = "seven green lamps on the quay";
export const phone = { width: 390, height: 844 };

/** The code an authenticator app shows now, or `step` steps from now. */
export function totp(secret: string, step = 0): string {
  const bits = [...secret.replaceAll(" ", "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const n = Buffer.alloc(8);
  n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const d = createHmac("sha1", key).update(n).digest();
  const at = (d.at(-1) ?? 0) & 15;
  return String((d.readUInt32BE(at) & 0x7f_ff_ff_ff) % 1e6).padStart(6, "0");
}
/** The code of the step before is taken only until this step ends, so it is
 *  never typed in its last seconds. */
async function calm(p: Page): Promise<void> {
  const left = 30 - ((Date.now() / 1000) % 30);
  if (left < 5) {
    await p.waitForTimeout(left * 1000 + 50);
  }
}

export const h1 = (p: Page, words: string, timeout?: number): Promise<void> =>
  p.getByRole("heading", { name: words }).waitFor(timeout === undefined ? undefined : { timeout });
/** The page asks for a sign-in. WebKit on Linux misses the end of a stream at
 *  times, and the page then waits 45 seconds for a word. */
export const signedOut = (p: Page): Promise<void> =>
  h1(p, "Sign in to", name === "webkit" ? 60_000 : undefined);
export const titles = (p: Page): Promise<void> =>
  p.locator("main li[data-key] a").first().waitFor();
export const leave = (p: Page): Promise<void> => p.context().clearCookies();

/** Signs in once more beside the page's own window. */
export const fresh = (p: Person, who = "ann", pass = PASS): Promise<void> =>
  p.evaluate(
    async (body) => {
      await fetch("/api/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    { name: who, password: pass, second_factor: totp(p.secret) },
  );
/** Sends a call as the page's person, and gives its answer. */
export const post = <T = { readonly code: string; readonly secret: string }>(
  p: Page,
  at: string,
  body: object,
): Promise<T> =>
  p.evaluate(
    async ([to, what]) => {
      const r = await fetch(to, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(what),
      });
      const answer = (await r.json()) as unknown;
      if (!r.ok) {
        throw new Error(JSON.stringify(answer));
      }
      return answer as never;
    },
    [at, body] as const,
  );

/** A login service for tries, and the app told of it by an admin. */
export async function house(p: Person, who = "bob", more: object = {}): Promise<void> {
  const one = spawn(PROGRAM, ["idp", "-who", who], { stdio: ["ignore", "pipe", "ignore"] });
  atEnd(() => one.kill());
  const said = await new Promise<string>((done) => {
    let t = "";
    one.stdout.on("data", (d: Buffer) => {
      t += d.toString();
      if (t.includes("\n")) {
        done(t.split("\n")[0] ?? "");
      }
    });
  });
  await fresh(p);
  const [status, answer] = await p.evaluate(
    async ([line, also]) => {
      const s = JSON.parse(line) as Readonly<Record<string, string>>;
      const now = (await (await fetch("/api/settings/sign-in")).json()) as { tag: string };
      const { tag, ...rules } = now;
      for (const shown of ["here", "public_networks"]) {
        Reflect.deleteProperty(rules, shown); // said by the app, never sent
      }
      const service = {
        on: true,
        name: "House login",
        issuer: s["issuer"],
        client_id: s["client_id"],
        secret: { value: s["secret"] },
        only: false,
        new_people: true,
        group: "",
        new_people_hold: [],
        ...also,
      };
      const r = await fetch("/api/settings/sign-in", {
        method: "PUT",
        headers: { "Content-Type": "application/json", "If-Match": `"${tag}"` },
        body: JSON.stringify({ ...rules, service }),
      });
      return [r.status, await r.text()] as const;
    },
    [said, more] as const,
  );
  ok(status === 200, `the app takes the login service: ${String(status)} ${answer}`);
}

/** Takes the code of the authenticator app where there is a choice. */
async function inApp(p: Page): Promise<void> {
  const way = p.locator("summary", { hasText: "An authenticator app" });
  if (await way.isVisible()) {
    await way.click();
  }
}
/** Somebody new signs in with their one-time code and sets up their sign-in. */
export async function join(p: Person, who: string, code: string, pass: string): Promise<void> {
  await p.getByLabel("Name").fill(who);
  await p.getByLabel("Password", { exact: true }).fill(code);
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await h1(p, "Set up your sign-in");
  await inApp(p);
  await p.getByLabel("New password").fill(pass);
  p.secret = await p.locator(".cp-code code").innerText();
  await calm(p);
  await p.getByLabel("Code the app shows now").fill(totp(p.secret, -1));
  await p.getByRole("button", { name: "Continue" }).click();
  await p.getByRole("button", { name: "I have kept it" }).click();
}
/** Bob, with an account and the one-time code he joins with. */
export async function bobIsMade(p: Person): Promise<string> {
  await fresh(p);
  const made = await post(p, "/api/people", { name: "bob", holds: ["titles.read", "titles.edit"] });
  return made.code;
}
/** Ann, the first person, joins and comes to the page headed `list`. */
export async function first(
  p: Person,
  a: App,
  {
    step = -1,
    look,
    list = "Titles",
  }: { readonly step?: number; readonly look?: string; readonly list?: string } = {},
): Promise<{ readonly secret: string; readonly saved: string }> {
  const seenAt = async (what: string): Promise<void> => {
    if (look !== undefined) {
      await p.look(`${look}-${what}`);
    }
  };
  await h1(p, "Sign in to");
  await p.getByLabel("Name").fill("ann");
  await p.getByLabel("Password", { exact: true }).fill(a.code());
  await p.getByText("This looks like a one-time code").waitFor();
  await seenAt("1-start");
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await h1(p, "Set up your sign-in");
  await inApp(p);
  await p.getByLabel("New password").fill(PASS);
  await seenAt("2-join");
  p.secret = await p.locator(".cp-code code").innerText();
  await calm(p);
  await p.getByLabel("Code the app shows now").fill(totp(p.secret, step));
  await p.getByRole("button", { name: "Continue" }).click();
  await h1(p, "Keep this recovery code");
  const saved = await p.locator(".cp-code code").innerText();
  await seenAt("3-keep");
  await p.getByRole("button", { name: "I have kept it" }).click();
  await p.getByRole("heading", { level: 1, name: list }).waitFor();
  return { secret: p.secret, saved };
}
/** Ann signs in again. */
export async function enter(p: Page, code: string): Promise<void> {
  await p.getByLabel("Name").fill("ann");
  await p.getByLabel("Password", { exact: true }).fill(PASS);
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.getByLabel("Code", { exact: true }).fill(code);
  await p.getByRole("button", { name: "Continue" }).click();
}
/** Whatever is sensitive asks once more; then nothing asks for ten minutes. */
export async function sure(
  p: Page,
  { secret }: { readonly secret: string },
  step = 0,
): Promise<void> {
  const d = p.locator("dialog[aria-labelledby=sign-again]");
  await d.getByLabel("Password", { exact: true }).fill(PASS);
  await p.keyboard.press("Enter");
  await d.getByLabel("Code", { exact: true }).fill(totp(secret, step));
  await p.keyboard.press("Enter");
  await d.waitFor({ state: "hidden" });
}
