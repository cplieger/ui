/**
 * worker.ts — what a service worker calls for its pages' toasts, in types
 * both the DOM and the WebWorker libs declare.
 * @module
 */

/** The marker key and click message type `./toast` writes and answers; the
 *  end-to-end case in worker.test.ts breaks if the two drift. */
const MARK = "cp-toast";
const CLICK = "cp-toast-click";
/** How long the worker waits for the raising page to answer. */
const REPLY_MS = 1000;

/** A window client as the worker reaches it. */
interface Tab {
  postMessage(message: unknown, transfer: MessagePort[]): void;
  focus(): Promise<unknown>;
}

/** Handles a click on a toast's browser notification, called first in a
 *  service worker's `notificationclick` handler. For a notification a toast
 *  showed it closes it, tells the page that raised it to run the toast's
 *  `open` and close the toast, focuses that page's window, and returns true;
 *  when that page is gone it opens nothing. For any other notification it
 *  does nothing and returns false, and the handler goes on with its own. */
export function toastClicked(event: {
  readonly notification: { readonly data: unknown; close(): void };
  waitUntil(p: Promise<unknown>): void;
}): boolean {
  const data = event.notification.data;
  const mark: unknown =
    typeof data === "object" && data !== null ? (data as Record<string, unknown>)[MARK] : undefined;
  if (typeof mark !== "object" || mark === null) {
    return false;
  }
  const page = (mark as Record<string, unknown>)["page"];
  const id = (mark as Record<string, unknown>)["id"];
  if (typeof page !== "string" || typeof id !== "number") {
    return false;
  }
  event.notification.close();
  event.waitUntil(reach(page, id).catch(() => undefined));
  return true;
}

/** Posts the click to every window and focuses the one that answers yes. */
async function reach(page: string, id: number): Promise<void> {
  const clients = (globalThis as { readonly clients?: { readonly matchAll?: unknown } }).clients;
  const matchAll = clients?.matchAll;
  if (typeof matchAll !== "function") {
    return;
  }
  const tabs = await (
    matchAll as (o: { type: string; includeUncontrolled: boolean }) => Promise<readonly Tab[]>
  ).call(clients, { type: "window", includeUncontrolled: true });
  const channels: MessageChannel[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const yes = await new Promise<Tab | undefined>((resolve) => {
    let waiting = 0;
    const no = (): void => {
      waiting -= 1;
      if (waiting === 0) {
        resolve(undefined);
      }
    };
    for (const tab of tabs) {
      const channel = new MessageChannel();
      channel.port1.onmessage = (e: MessageEvent) => {
        if (e.data === true) {
          resolve(tab);
        } else {
          no();
        }
      };
      try {
        tab.postMessage({ type: CLICK, page, id }, [channel.port2]);
      } catch {
        channel.port1.close();
        continue;
      }
      channels.push(channel);
      waiting += 1;
    }
    if (waiting === 0) {
      resolve(undefined);
    }
    timer = setTimeout(resolve, REPLY_MS, undefined);
  });
  clearTimeout(timer);
  for (const c of channels) {
    c.port1.close();
  }
  await yes?.focus();
}
