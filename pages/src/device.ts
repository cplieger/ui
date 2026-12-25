/**
 * device.ts: this browser as a place that shows an app's messages while the
 * app is closed: what it can, switching it on and off, and keeping what the
 * app knows of it true.
 * @module
 */

import type { Page } from "./run.js";
import type { Answer } from "./screens.js";

/** The browser and the system out of what a browser calls itself, or that
 *  text itself when it is an unknown one. */
export function browserOf(agent: string): { browser: string; system: string } | undefined {
  const browser = /\bEdg/.test(agent)
    ? "Edge"
    : /\bFirefox\/|\bFxiOS\//.test(agent)
      ? "Firefox"
      : /Chrome\/|\bCriOS\//.test(agent)
        ? "Chrome"
        : /\bSafari\//.test(agent)
          ? "Safari"
          : undefined;
  const system = /\biPhone\b/.test(agent)
    ? "iPhone"
    : /\biPad\b/.test(agent)
      ? "iPad"
      : /\bAndroid\b/.test(agent)
        ? "Android"
        : /\bWindows\b/.test(agent)
          ? "Windows"
          : /\bMac OS X\b/.test(agent)
            ? "Mac"
            : /\bLinux\b/.test(agent)
              ? "Linux"
              : undefined;
  return browser === undefined || system === undefined ? undefined : { browser, system };
}

/** The worker has a place of its own, so it never stands in for one of the
 *  app's. */
const WORKER = "/messages-worker.js";
const PLACE = "/messages-worker/";
/** What the worker sends a page when somebody presses a message. */
const PRESSED = "cp-message";
/** Where this browser notes for whom it shows messages: the person, its
 *  number in the app, and the sentences the app was told. */
const NOTE = "cp-messages";
interface Note {
  readonly person: string | undefined;
  readonly id: string;
  readonly words: string;
}
const note = {
  read: (): Note | undefined => {
    try {
      return (JSON.parse(localStorage.getItem(NOTE) ?? "null") ?? undefined) as Note | undefined;
    } catch {
      return undefined;
    }
  },
  write: (n: Note | undefined): void => {
    try {
      if (n === undefined) {
        localStorage.removeItem(NOTE);
      } else {
        localStorage.setItem(NOTE, JSON.stringify(n));
      }
    } catch {
      // the browser keeps nothing for this page: the app is told each time
    }
  },
};

export interface Device {
  readonly id: string;
  readonly name: string;
  readonly private: boolean;
  readonly added: string;
  /** Added with the sign-in of today; else the app is told again. */
  readonly same_sign_in: boolean;
}
/** What this browser can do, or what is missing. */
type Here = "none" | "home" | "secure" | "blocked" | "off" | "on";

const worker = async (): Promise<ServiceWorkerRegistration | undefined> => {
  const all = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistrations() : [];
  return all.find((r) => new URL(r.scope).pathname === PLACE);
};
const taking = async (): Promise<PushSubscription | undefined> =>
  (await (await worker())?.pushManager.getSubscription()) ?? undefined;

/** A browser's number in the app: what its address at the browser's service
 *  comes to, for that address itself is a secret. */
async function numberOf(s: PushSubscription): Promise<string> {
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s.endpoint));
  return new Uint8Array(sum).toHex();
}
/** The number of this browser, when it takes messages. */
export async function numberHere(): Promise<string | undefined> {
  const s = await taking().catch(() => undefined);
  return s === undefined ? undefined : numberOf(s);
}

export async function look(devices: readonly Device[]): Promise<Here> {
  if (!isSecureContext) {
    return "secure";
  }
  if (!("PushManager" in globalThis && "Notification" in globalThis)) {
    // Safari on a phone or tablet: only an app on the Home Screen may.
    return (navigator as { standalone?: boolean }).standalone === false ? "home" : "none";
  }
  if (!("serviceWorker" in navigator)) {
    return "none";
  }
  if (Notification.permission === "denied") {
    return "blocked";
  }
  const id = Notification.permission === "granted" ? await numberHere() : undefined;
  return devices.some((d) => d.id === id) ? "on" : "off";
}

/** The page's sentences for messages, which the app fills by itself while no
 *  page is open. One it could not fill is left out. */
function sentences(page: Page, kinds: readonly string[]): Record<string, string> {
  const words: Record<string, string> = {};
  for (const kind of [...kinds.flatMap((k) => [k, `${k}.name`]), "other", "more", "try"]) {
    const text = page.said.source(`message.${kind}`);
    if (text !== undefined && !/\{\w+\s*,/.test(text)) {
      words[kind] = text;
    }
  }
  return words;
}

/** Tells the app of this browser. Without `hide` that stays as the app has it. */
async function tell(
  page: Page,
  s: PushSubscription,
  kinds: readonly string[],
  hide?: boolean,
): Promise<Answer> {
  const { endpoint = "", keys = {} } = s.toJSON();
  const b = browserOf(navigator.userAgent);
  const words = sentences(page, kinds);
  const a = await page.send("messages.device_add", {
    body: {
      endpoint,
      p256dh: keys["p256dh"] ?? "",
      auth: keys["auth"] ?? "",
      name: b === undefined ? page.say("message.unknown_browser") : page.say("own.browser", b),
      ...(hide === undefined ? {} : { private: hide }),
      lang: page.lang,
      words,
    },
  });
  if (a.ok) {
    note.write({ person: page.person(), id: await numberOf(s), words: JSON.stringify(words) });
  }
  return a;
}

/** Asks the person and switches the messages on. The first thing in it is
 *  the browser's own question, which it asks only right after a press. */
export async function begin(
  page: Page,
  key: string,
  kinds: readonly string[],
  hide?: boolean,
): Promise<string | undefined> {
  if ((await Notification.requestPermission()) !== "granted") {
    return page.say("message.not_allowed");
  }
  try {
    const a = await tell(page, await take(key), kinds, hide);
    return a.ok ? undefined : page.why(a);
  } catch (e) {
    return page.say("message.not_added", { why: e instanceof Error ? e.message : String(e) });
  }
}
/** Has the browser take messages of this app. */
async function take(key: string): Promise<PushSubscription> {
  const r = await navigator.serviceWorker.register(WORKER, { scope: PLACE });
  await working(r);
  const s = await r.pushManager.getSubscription();
  if (s !== null && sameKey(s, key)) {
    return s;
  }
  await s?.unsubscribe(); // it takes messages of an older key only
  return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}
const sameKey = (s: PushSubscription, key: string): boolean => {
  const own = s.options.applicationServerKey;
  return (
    own !== null &&
    new Uint8Array(own).toBase64({ alphabet: "base64url", omitPadding: true }) === key
  );
};
/** Waits until the worker runs: before that it takes no messages. */
const working = async (r: ServiceWorkerRegistration): Promise<void> => {
  const next = r.installing ?? r.waiting;
  if (r.active === null && next !== null) {
    await new Promise<void>((done) => {
      next.addEventListener("statechange", () => {
        if (next.state === "activated" || next.state === "redundant") {
          done();
        }
      });
    });
  }
};

/** Switches the messages off here, for the browser and for the app: one of
 *  the two is enough. False when neither worked. */
export async function end(page: Page): Promise<boolean> {
  const s = await taking();
  if (s === undefined) {
    return true;
  }
  const id = await numberOf(s);
  const [off, a] = [
    await s.unsubscribe().catch(() => false),
    await page.look("messages.device_remove", { id }),
  ];
  if (off || a.ok) {
    note.write(undefined);
  }
  return off || a.ok;
}

/** At the start of a page: sees to it that this browser shows messages for
 *  this person or for nobody, and that the app knows it as it is today. */
export async function keep(page: Page): Promise<void> {
  const s = await taking().catch(() => undefined);
  const was = note.read();
  if (s === undefined && was === undefined) {
    return;
  }
  const answers = await Promise.all([
    page.look("messages.devices"),
    page.look("messages.wish"),
    page.look("messages.key"),
  ]);
  const [devices, wish, key] = answers.map((a) => (a.ok ? a.value : undefined));
  if (devices === undefined || wish === undefined || key === undefined) {
    return; // nobody knows, so nothing changes
  }
  const kinds = (wish as { offered: readonly { name: string }[] }).offered.map((k) => k.name);
  const id = s === undefined ? undefined : await numberOf(s);
  const known = (devices as { items: readonly Device[] }).items.find((d) => d.id === id);
  const fits = s !== undefined && sameKey(s, (key as { key: string }).key);
  if (s !== undefined && known !== undefined && fits) {
    if (!known.same_sign_in || was?.words !== JSON.stringify(sentences(page, kinds))) {
      await tell(page, s, kinds);
    }
    return;
  }
  const mine = was !== undefined && was.person === page.person() && (was.id !== id || !fits);
  if (mine && Notification.permission === "granted") {
    // The browser gave itself a new address, or none, as browsers do now and then.
    const old = (devices as { items: readonly Device[] }).items.find((d) => d.id === was.id);
    const a = await tell(page, await take((key as { key: string }).key), kinds, old?.private);
    // The old one holds the choice until the new one is there.
    if (a.ok && old !== undefined && note.read()?.id !== old.id) {
      await page.look("messages.device_remove", { id: old.id });
    }
    return;
  }
  // It was removed from another place, or shows somebody else's.
  await s?.unsubscribe();
  note.write(undefined);
}

/** Where an address leads within the app; `undefined` for any other place. */
function within(to: unknown): string | undefined {
  if (typeof to !== "string" || !URL.canParse(to) || new URL(to).origin !== location.origin) {
    return undefined;
  }
  const { pathname, search } = new URL(to);
  return pathname + search;
}

/** Leads to what a message is about, when it was pressed while a page of the
 *  app is open. */
export function followPresses(go: (to: string) => void): void {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent<unknown>) => {
    const to = within((e.data as { readonly [PRESSED]?: unknown } | null)?.[PRESSED]);
    if (to === undefined) {
      return;
    }
    e.ports[0]?.postMessage(true); // the page is there and takes it
    go(to);
  });
  navigator.serviceWorker.startMessages();
}

/** Not in TypeScript's own list of the browser yet. */
interface LaunchQueue {
  setConsumer(then: (launch: { readonly targetURL?: string | null }) => void): void;
}
/** Leads to a shortcut of the installed app that was pressed while it is open.
 *  The browser then only brings its window to the front (`launch_handler` in
 *  the manifest) and tells the page where the person wanted to go. */
export function followShortcuts(go: (to: string) => void): void {
  const { launchQueue } = globalThis as { readonly launchQueue?: LaunchQueue };
  const loaded = location.pathname + location.search;
  launchQueue?.setConsumer(({ targetURL }) => {
    const to = within(targetURL);
    // While the page loads it hears of the start that opened it: it is there.
    const own = document.readyState !== "complete" && to === loaded;
    if (to !== undefined && !own && to !== location.pathname + location.search) {
      go(to);
    }
  });
}
