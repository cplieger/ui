/**
 * tools.ts: what the scenes stand on: a server of the trial app and a window
 * of its own for each, both closed when the scene ends, and a few words for
 * what a person looks at.
 * @module
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import axe from "axe-core";
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type BrowserType,
  type Locator,
  type Page,
  type PageScreenshotOptions,
} from "playwright";

export type EngineName = "chromium" | "firefox" | "webkit";
const ENGINES: Readonly<Record<EngineName, BrowserType>> = { chromium, firefox, webkit };

/** A page and what was seen of it: its faults, and the calls it made. */
export type Seen = Page & { readonly faults: string[]; readonly calls: string[] };

/** The trial app, built before the tests. */
export const PROGRAM = process.env["SSE_FIXTURE"] ?? "";
/** The folder of its built pages. */
export const PAGES = process.env["SCENE_PAGES"] ?? "";
/** Where pictures go, when somebody wants to look at them. */
const PICTURES = process.env["SCENE_PICTURES"];

export let name: EngineName = "chromium";
export let browser: Browser;
export async function open(engine: EngineName): Promise<void> {
  name = engine;
  browser = await ENGINES[engine].launch();
  if (PICTURES !== undefined) {
    mkdirSync(join(PICTURES, engine), { recursive: true });
  }
}

/** Closes the browser, or leaves it to the end of the run: WebKit on Linux at
 *  times never says that it is closed. */
export const close = (): Promise<unknown> =>
  Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);

/** What a scene opened: closed with it, and its windows told of when it fails. */
interface Opened {
  readonly close: (() => unknown)[];
  readonly windows: Seen[];
}
const mine = new AsyncLocalStorage<Opened>();
export const atEnd = (close: () => unknown): void => {
  mine.getStore()?.close.push(close);
};
/** What a window shows, and what it asked for last. */
async function shows(page: Seen): Promise<string> {
  const text = await page
    .locator("body")
    .innerText({ timeout: 1000 })
    .catch(() => "(gone)");
  const words = text.replaceAll(/\s+/g, " ").slice(0, 600);
  return `${page.url()} shows: ${words}\n  asked last: ${page.calls.slice(-8).join(", ")}`;
}
export async function alone(scene: () => Promise<Seen>): Promise<void> {
  const opened: Opened = { close: [], windows: [] };
  await mine.run(opened, async () => {
    try {
      const page = await scene();
      if (page.faults.length > 0) {
        throw new Error(`The page has faults: ${page.faults.join("\n")}`);
      }
    } catch (e) {
      const windows = await Promise.all(opened.windows.map(shows));
      const what = e instanceof Error ? e.message : String(e);
      const told = [what, ...windows].join("\n");
      console.warn(`A scene failed: ${told}`); // also when it is played again and passes
      throw new Error(told, { cause: e });
    } finally {
      for (const close of opened.close.toReversed()) {
        await Promise.resolve(close()).catch(() => undefined);
      }
    }
  });
}

/** `port`, when nobody listens there on this machine; with 0, one that is free. */
export const freePort = (port: number): Promise<number | undefined> =>
  new Promise((done) => {
    const s = createServer();
    s.once("error", () => {
      done(undefined);
    });
    s.listen(port, "127.0.0.1", () => {
      const at = s.address();
      s.close(() => {
        done(typeof at === "object" && at !== null ? at.port : undefined);
      });
    });
  });

/** Ends a window with all its tabs. What a scene still holds back of their
 *  answers is dropped. */
export const shut = async (context: BrowserContext): Promise<void> => {
  await Promise.all(context.pages().map((p) => p.unrouteAll({ behavior: "ignoreErrors" })));
  await context.close();
};

interface Server {
  readonly url: string;
  readonly stop: () => void;
  /** Starts it anew at the same address, as after an update. */
  readonly again: (...args: readonly string[]) => Promise<void>;
}
/** The trial app with screens of its own and a pretended sign-in. */
export async function serve(...args: readonly string[]): Promise<Server> {
  const port = (await freePort(0)) ?? 0;
  const url = `http://127.0.0.1:${String(port)}`;
  let one: ReturnType<typeof spawn> | undefined;
  const again = async (...now: readonly string[]): Promise<void> => {
    one = spawn(
      PROGRAM,
      ["own", "-web", join(PAGES, "own"), "-listen", `127.0.0.1:${String(port)}`, ...now],
      {
        stdio: "ignore",
      },
    );
    await until("the trial app answers", () => fetch(url).then(() => true), 10_000);
  };
  const stop = (): void => {
    one?.kill();
  };
  atEnd(stop);
  await again(...args);
  return { url, stop, again };
}

/** How long a scene waits for what it expects. Enough for a loaded machine: a
 *  page that is right shows it at once. */
export const PATIENCE = 15_000;
export const laptop = { width: 1280, height: 800 };
export const phone = { width: 390, height: 844 };

/** What a browser says of a cut line or a refused answer is no fault. */
const NOISE =
  /Failed to load resource|can.t establish a connection|was interrupted|due to access control|Could not connect|network connection was lost/;

/** Follows what a page asks for and what goes wrong in it. */
export function follow(page: Page, quiet: readonly string[] = []): Seen {
  const seen = Object.assign(page, { faults: [] as string[], calls: [] as string[] });
  mine.getStore()?.windows.push(seen);
  // In WebKit the picture itself adds a style, which the page rightly refuses.
  let shooting = false;
  const shot = page.screenshot.bind(page);
  seen.screenshot = async (o?: PageScreenshotOptions) => {
    shooting = true;
    const picture = await shot(o);
    await page.waitForTimeout(50);
    shooting = false;
    return picture;
  };
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/") && !quiet.includes(u.pathname)) {
      seen.calls.push(`${r.method()} ${u.pathname}${u.search}`);
    }
  });
  page.on("pageerror", (e) => seen.faults.push(e.stack ?? e.message));
  page.on("console", (m) => {
    const drawn = shooting && m.text().includes("apply a stylesheet");
    if (m.type() === "error" && !drawn && !NOISE.test(m.text())) {
      seen.faults.push(m.text());
    }
  });
  return seen;
}

/** A window of its own on the app at `base`. */
export async function look(
  base: string,
  path = "/",
  size: { readonly width: number; readonly height: number } = laptop,
  { on = browser, ...more }: BrowserContextOptions & { readonly on?: Browser } = {},
): Promise<Seen> {
  const context = await on.newContext({
    viewport: size,
    deviceScaleFactor: 2,
    hasTouch: size === phone,
    isMobile: size === phone && name !== "firefox",
    reducedMotion: "reduce",
    ...(base.startsWith("http") ? { baseURL: base } : {}),
    ...more,
  });
  atEnd(() => shut(context));
  const page = follow(await context.newPage(), ["/api/me/alive", "/api/messages/seen"]);
  page.setDefaultTimeout(PATIENCE);
  await page.goto(path);
  return page;
}

/** Says what is wrong, in words, unless `is` holds. */
export function ok(is: boolean | undefined, what: string): void {
  if (is !== true) {
    throw new Error(what);
  }
}
/** Waits until `is` says true: what a page shows comes when it comes. What
 *  else it says stands in the error. */
export async function until(
  what: string,
  is: () => boolean | string | undefined | Promise<boolean | string | undefined>,
  ms = PATIENCE,
): Promise<void> {
  const end = Date.now() + ms;
  for (let last: unknown; ;) {
    try {
      last = await is();
    } catch (e) {
      last = e instanceof Error ? e.message : e;
    }
    if (last === true) {
      return;
    }
    if (Date.now() > end) {
      throw new Error(`${what} (last: ${JSON.stringify(last)})`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Has the trial app send a message. */
export const raise = (page: Page, kind: string, title: number, subject: string): Promise<void> =>
  page.evaluate(
    async (body) => {
      const a = await fetch("/api/trial/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!a.ok) {
        throw new Error(await a.text());
      }
    },
    { kind, title, subject },
  );
/** The entry of the list with this title. */
export const row = (page: Page, title: string): Locator =>
  page.locator("main li[data-key]", { has: page.getByRole("link", { name: title, exact: true }) });
/** What has the focus, by its tag and its name. */
export const focus = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a === null ? "" : `${a.tagName} ${a.getAttribute("aria-label") ?? a.textContent}`.trim();
  });

const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** Looks at a page as it stands: nothing is wider than the window, and in
 *  Chromium the accessibility checker finds nothing. A picture of it goes to
 *  SCENE_PICTURES when that is set. */
export async function check(page: Page, what: string): Promise<void> {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(250);
  if (PICTURES !== undefined) {
    const whole = (await page.locator("dialog[open]").count()) === 0;
    await page.screenshot({
      caret: "initial",
      path: join(PICTURES, name, `${what}.png`),
      fullPage: whole,
    });
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(wide <= 1, `${what}: ${String(wide)}px too wide`);
  if (name !== "chromium") {
    return;
  }
  // The page's own rules refuse a script put into it, so the checker runs in
  // a world of its own beside it.
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const { executionContextId: contextId } = await cdp.send("Page.createIsolatedWorld", {
    frameId: frameTree.frame.id,
  });
  await cdp.send("Runtime.evaluate", { expression: axe.source, contextId });
  const found = await cdp.send("Runtime.evaluate", {
    contextId,
    awaitPromise: true,
    returnByValue: true,
    expression: `axe.run(document, { runOnly: ${JSON.stringify(RULES)} }).then((r) =>
      r.violations.map((v) => v.id + ": " + v.nodes.map((n) => n.target).join(" ")))`,
  });
  const wrong = found.result.value as readonly string[];
  ok(wrong.length === 0, `${what}: ${wrong.join("; ")}`);
}
