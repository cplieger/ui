import { afterEach, describe, expect, it, vi } from "vitest";

import { closeToasts, toast } from "../../feedback/toast/toast.js";
import { toastClicked } from "./worker.js";

/** A window client at the platform boundary: it keeps what the worker posts
 *  and, given `reply`, answers through the posted port. */
const client = (reply?: (message: unknown) => unknown) => {
  const posted: { readonly message: unknown; readonly port: unknown }[] = [];
  return {
    posted,
    focus: vi.fn(() => Promise.resolve()),
    postMessage: (message: unknown, transfer: readonly unknown[]) => {
      const port = transfer[0];
      posted.push({ message, port });
      if (reply !== undefined && port instanceof MessagePort) {
        port.postMessage(reply(message));
      }
    },
  };
};

/** The worker's `clients`, listing `windows`. */
const windows = (list: readonly unknown[]) => {
  const matchAll = vi.fn(() => Promise.resolve(list));
  vi.stubGlobal("clients", { matchAll });
  return matchAll;
};

/** A `notificationclick` event for a notification carrying `data`. */
const click = (data: unknown) => {
  const waited: Promise<unknown>[] = [];
  const notification = { data, close: vi.fn() };
  const event = {
    notification,
    waitUntil: (p: Promise<unknown>) => {
      waited.push(p);
    },
  };
  return { event, notification, waited };
};

const TOAST = { "cp-toast": { page: "page-1", id: 3 } };
const settle = () => new Promise((r) => setTimeout(r, 20));
const within = (p: Promise<unknown>, ms: number) =>
  Promise.race([p.then(() => "done"), new Promise((r) => setTimeout(r, ms, "late"))]);

afterEach(async () => {
  vi.useRealTimers();
  await closeToasts(() => true);
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(document, "visibilityState");
  const pairs = [...document.body.querySelectorAll(":scope > [data-cp-live-regions]")];
  document.body.replaceChildren(...pairs);
});

describe("toastClicked", () => {
  it.each([
    ["no data", undefined],
    ["data of its own", { run: 7 }],
    ["a marker that is not an object", { "cp-toast": "page-1" }],
    ["a marker without its page", { "cp-toast": { id: 3 } }],
    ["a marker without its id", { "cp-toast": { page: "page-1" } }],
  ])("leaves a notification with %s alone and returns false", (_, data) => {
    const matchAll = windows([client()]);
    const { event, notification, waited } = click(data);
    expect(toastClicked(event)).toBe(false);
    expect(notification.close).not.toHaveBeenCalled();
    expect(waited).toEqual([]);
    expect(matchAll).not.toHaveBeenCalled();
  });

  it("closes a toast's notification, returns true and posts the click to every window", async () => {
    const one = client(() => false);
    const two = client(() => false);
    const matchAll = windows([one, two]);
    const { event, notification, waited } = click(TOAST);
    expect(toastClicked(event)).toBe(true);
    expect(notification.close).toHaveBeenCalledOnce();
    expect(waited).toHaveLength(1);
    await waited[0];
    expect(matchAll).toHaveBeenCalledWith({ type: "window", includeUncontrolled: true });
    for (const c of [one, two]) {
      expect(c.posted.map((p) => p.message)).toEqual([
        { type: "cp-toast-click", page: "page-1", id: 3 },
      ]);
      expect(c.posted[0]?.port).toBeInstanceOf(MessagePort);
    }
  });

  it("focuses the window whose page answers, and no other", async () => {
    const other = client(() => false);
    const raiser = client(() => true);
    const silent = client();
    windows([other, raiser, silent]);
    const { event, waited } = click(TOAST);
    toastClicked(event);
    await waited[0];
    expect(raiser.focus).toHaveBeenCalledOnce();
    expect(other.focus).not.toHaveBeenCalled();
    expect(silent.focus).not.toHaveBeenCalled();
  });

  it("ends the wait once every window answers no", async () => {
    const one = client(() => false);
    windows([one]);
    const { event, waited } = click(TOAST);
    toastClicked(event);
    expect(await within(waited[0] ?? Promise.reject(new Error("no wait")), 500)).toBe("done");
    expect(one.focus).not.toHaveBeenCalled();
  });

  it("focuses nothing when no page answers within a second", async () => {
    const kept: (PromiseLike<unknown> | undefined)[] = [];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const gone = client();
    windows([gone]);
    const { event, waited } = click(TOAST);
    toastClicked(event);
    let done = false;
    kept.push(
      waited[0]?.then(() => {
        done = true;
      }),
    );
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(gone.focus).not.toHaveBeenCalled();
    await Promise.all(kept);
  });

  it("settles when focus is refused, a post throws or there is no window", async () => {
    const refused = client(() => true);
    refused.focus.mockImplementation(() => Promise.reject(new TypeError("Not allowed to focus.")));
    const closed = {
      focus: vi.fn(() => Promise.resolve()),
      postMessage: () => {
        throw new DOMException("The client is gone.", "InvalidStateError");
      },
    };
    windows([closed, refused]);
    const first = click(TOAST);
    toastClicked(first.event);
    await expect(first.waited[0]).resolves.toBeUndefined();
    expect(refused.focus).toHaveBeenCalledOnce();

    windows([]);
    const none = click(TOAST);
    expect(toastClicked(none.event)).toBe(true);
    expect(await within(none.waited[0] ?? Promise.reject(new Error("no wait")), 500)).toBe("done");

    vi.stubGlobal("clients", undefined);
    const outside = click(TOAST);
    expect(toastClicked(outside.event)).toBe(true);
    await expect(outside.waited[0]).resolves.toBeUndefined();
  });
});

/** The page's service worker container, a worker controlling the page, and
 *  its registration, which keeps each notification shown. */
const controlled = () => {
  const shown: { readonly title: string; readonly options: NotificationOptions }[] = [];
  const reg = {
    showNotification: vi.fn((title: string, options: NotificationOptions = {}) => {
      shown.push({ title, options });
      return Promise.resolve();
    }),
    getNotifications: vi.fn(() => Promise.resolve([])),
  };
  const container = Object.assign(new EventTarget(), {
    controller: {} as object | null,
    getRegistration: () => Promise.resolve(reg),
  });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  return { container, reg, shown };
};

/** A page's window as the worker sees it: a post reaches the page's container
 *  as the browser delivers a worker's message, with the real port. */
const pageWindow = (container: EventTarget) => ({
  focus: vi.fn(() => Promise.resolve()),
  postMessage: (message: unknown, transfer: readonly unknown[]) => {
    container.dispatchEvent(
      new MessageEvent("message", {
        data: message,
        ports: transfer.filter((p) => p instanceof MessagePort),
      }),
    );
  },
});

const away = () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.stubGlobal(
    "Notification",
    class extends EventTarget {
      static permission = "granted";
    },
  );
};

/** What the page answers on the port for a click message. */
const answer = async (container: EventTarget, data: unknown) => {
  const { port1, port2 } = new MessageChannel();
  const got = new Promise((r) => {
    port1.onmessage = (e) => {
      r(e.data);
    };
  });
  container.dispatchEvent(new MessageEvent("message", { data, ports: [port2] }));
  const out = await within(got, 200).then((w) => (w === "late" ? "none" : got));
  port1.close();
  return out;
};

describe("the page's answer", () => {
  it("runs the raising toast's open and closes it, end to end", async () => {
    away();
    const { container, reg, shown } = controlled();
    const open = vi.fn();
    const handle = toast({ title: "Build done", surface: "browser-only", open });
    await vi.waitFor(() => {
      expect(shown).toHaveLength(1);
    });
    const page = pageWindow(container);
    windows([page]);
    const { event, waited } = click(shown[0]?.options.data);
    expect(toastClicked(event)).toBe(true);
    await waited[0];
    expect(open).toHaveBeenCalledOnce();
    expect(page.focus).toHaveBeenCalledOnce();
    handle.update({ title: "Build done again" });
    await settle();
    expect(reg.showNotification).toHaveBeenCalledOnce();
  });

  it("answers no for another page's toast and runs nothing", async () => {
    away();
    const { container, shown } = controlled();
    const open = vi.fn();
    toast({ title: "Build done", surface: "browser-only", open });
    await vi.waitFor(() => {
      expect(shown).toHaveLength(1);
    });
    const id = (shown[0]?.options.data as { "cp-toast": { id: number } })["cp-toast"].id;
    expect(await answer(container, { type: "cp-toast-click", page: "elsewhere", id })).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it("leaves a message of the app's own unanswered", async () => {
    away();
    const { container, shown } = controlled();
    toast({ title: "Build done", surface: "browser-only" });
    await vi.waitFor(() => {
      expect(shown).toHaveLength(1);
    });
    expect(await answer(container, { type: "update-ready" })).toBe("none");
  });

  it("listens from the first show through the worker, not before", async () => {
    away();
    const { container, shown } = controlled();
    const listen = vi.spyOn(container, "addEventListener");
    container.controller = null;
    toast({ title: "Through the constructor", surface: "browser-or-nothing" });
    await settle();
    expect(listen).not.toHaveBeenCalled();
    container.controller = {};
    toast({ title: "Through the worker", surface: "browser-only" });
    await vi.waitFor(() => {
      expect(shown).toHaveLength(1);
    });
    expect(listen.mock.calls.map((c) => c[0])).toEqual(["message"]);
  });
});
