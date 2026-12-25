/**
 * worker.ts: the service worker that shows an app's messages while no page
 * of it is open. The app's build makes `/messages-worker.js` of it. A browser
 * that understands such messages by itself, as Safari does, needs it only to
 * take them.
 * @module
 */

/** What of a worker's world this file uses; the page's types know none. */
interface Extended extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface Pushed extends Extended {
  readonly data: { json(): unknown } | null;
}
interface Clicked extends Extended {
  readonly notification: Notification;
}
interface WindowClient {
  readonly focused: boolean;
  focus(): Promise<unknown>;
  postMessage(message: unknown, transfer: readonly Transferable[]): void;
}
interface Worker {
  readonly navigator: { readonly setAppBadge?: () => Promise<void> };
  readonly registration: ServiceWorkerRegistration;
  readonly clients: {
    matchAll(o: object): Promise<readonly WindowClient[]>;
    openWindow(to: string): Promise<unknown>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: string, then: (e: never) => void): void;
}
interface Told {
  readonly title: string;
  readonly body: string;
  readonly navigate: string;
  readonly lang: string;
  readonly tag: string;
}
const self_ = globalThis as unknown as Worker;

self_.addEventListener("install", () => void self_.skipWaiting());

self_.addEventListener("push", (e: Pushed) => {
  const n = (e.data?.json() as { readonly notification?: Told } | undefined)?.notification;
  if (n !== undefined) {
    const { title, body, lang, tag, navigate } = n;
    e.waitUntil(
      Promise.all([
        self_.registration.showNotification(title, { body, lang, tag, data: navigate }),
        // The dot on the app's icon. The page takes it away once all is seen.
        self_.navigator.setAppBadge?.().catch(() => undefined),
      ]),
    );
  }
});

/** Whether an open page takes the way to a message upon itself. */
const taken = (page: WindowClient, to: string): Promise<boolean> =>
  new Promise((r) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      r(true);
    };
    setTimeout(() => {
      r(false);
    }, 500);
    page.postMessage({ "cp-message": to }, [port2]);
  });

self_.addEventListener("notificationclick", (e: Clicked) => {
  e.notification.close();
  const to: unknown = e.notification.data;
  if (typeof to !== "string") {
    return;
  }
  e.waitUntil(
    (async () => {
      const open = await self_.clients.matchAll({ type: "window", includeUncontrolled: true });
      const page = open.find((c) => c.focused) ?? open[0];
      if (page !== undefined && (await taken(page, to))) {
        await page.focus();
      } else {
        await self_.clients.openWindow(to);
      }
    })(),
  );
});
