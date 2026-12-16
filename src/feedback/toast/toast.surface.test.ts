import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claimGrant, grantWanted } from "./grant.js";
import { closeToasts, configureToasts, toast } from "./toast.js";
import type { ToastOptions } from "./toast.js";

/** The page's `Notification` at the platform boundary: each one made is kept. */
class Shown extends EventTarget {
  static permission = "granted";
  static made: Shown[] = [];
  closed = false;
  constructor(
    readonly title: string,
    readonly options: NotificationOptions = {},
  ) {
    super();
    Shown.made.push(this);
  }
  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.dispatchEvent(new Event("close"));
    }
  }
}

/** Chrome and Samsung Internet on Android: granted, and the constructor throws. */
class Refused {
  static permission = "granted";
  constructor() {
    throw new TypeError("Illegal constructor. Use ServiceWorkerRegistration.showNotification().");
  }
}

interface Listed {
  readonly title: string;
  readonly tag: string;
  readonly data: unknown;
  readonly options: NotificationOptions;
  close(): void;
}

/** The page's service worker container and its registration's notifications:
 *  a worker controls the page unless `uncontrolled`, a shown one with a tag
 *  replaces the one before unless `tagless` (WebKit), and a `slow` show is
 *  listed once it resolves, a tenth of a second later. */
const worker = (
  how: {
    none?: boolean;
    rejects?: boolean;
    uncontrolled?: boolean;
    tagless?: boolean;
    slow?: boolean;
  } = {},
) => {
  const list: Listed[] = [];
  const log: string[] = [];
  const add = (title: string, options: NotificationOptions = {}) => {
    log.push(`+${title}`);
    const tag = options.tag ?? "";
    if (tag !== "" && how.tagless !== true) {
      list.splice(0, list.length, ...list.filter((n) => n.tag !== tag));
    }
    const n: Listed = {
      title,
      tag,
      data: options.data,
      options,
      close: () => {
        if (list.includes(n)) {
          list.splice(list.indexOf(n), 1);
          log.push(`-${title}`);
        }
      },
    };
    list.push(n);
  };
  const reg = {
    showNotification: vi.fn((title: string, options?: NotificationOptions) => {
      if (how.rejects === true) {
        return Promise.reject(new TypeError("No active registration."));
      }
      if (how.slow === true) {
        return new Promise<void>((done) =>
          setTimeout(() => {
            add(title, options);
            done();
          }, 100),
        );
      }
      add(title, options);
      return Promise.resolve();
    }),
    getNotifications: vi.fn((filter?: { tag?: string }) =>
      Promise.resolve(list.filter((n) => filter?.tag === undefined || n.tag === filter.tag)),
    ),
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      controller: how.uncontrolled === true ? null : {},
      getRegistration: () => Promise.resolve(how.none === true ? undefined : reg),
    }),
  });
  return { reg, list, add, log };
};

/** The person's attention as the page reads it. */
const attention = (focused: boolean) => {
  vi.spyOn(document, "hasFocus").mockReturnValue(focused);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
};
const away = () => {
  attention(false);
};

const toasts = () => [
  ...document.querySelectorAll<HTMLElement>(".cp-toast-slot:not([data-cp-leaving]) .cp-toast"),
];
const titles = () => toasts().map((t) => t.querySelector("strong")?.textContent);
const settle = () => new Promise((r) => setTimeout(r, 20));
const marker = (data: unknown) => (data as { "cp-toast": Record<string, unknown> })["cp-toast"];

beforeEach(() => {
  Shown.permission = "granted";
  Shown.made = [];
  vi.stubGlobal("Notification", Shown);
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: undefined });
});

afterEach(async () => {
  await closeToasts(() => true);
  vi.unstubAllGlobals();
  configureToasts({});
  Reflect.deleteProperty(document, "visibilityState");
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(navigator, "standalone");
  await Promise.resolve();
  const pairs = [...document.body.querySelectorAll(":scope > [data-cp-live-regions]")];
  document.body.replaceChildren(...pairs);
});

type Surface = NonNullable<ToastOptions["surface"]>;
type Cell = "page" | "browser" | "none";

/** The surface table: what each value shows to a person looking, away
 *  where a browser notification can show, and away where it cannot. */
const TABLE: readonly (readonly [Surface, Cell, Cell, Cell])[] = [
  ["page", "page", "page", "page"],
  ["browser-or-page", "page", "browser", "page"],
  ["browser-or-nothing", "page", "browser", "none"],
  ["browser-only", "none", "browser", "none"],
];

const CANNOT: readonly (readonly [string, () => void])[] = [
  [
    "no Notification API",
    () => {
      vi.stubGlobal("Notification", undefined);
    },
  ],
  [
    "a permission not granted",
    () => {
      Shown.permission = "denied";
    },
  ],
  [
    "a constructor that throws",
    () => {
      vi.stubGlobal("Notification", Refused);
    },
  ],
];

const showsIn = (cell: Cell, handle: { shown: string }, title: string) => {
  expect(handle.shown).toBe(cell);
  expect(titles()).toEqual(cell === "page" ? [title] : []);
  expect(Shown.made.map((n) => n.title)).toEqual(cell === "browser" ? [title] : []);
};

describe("surface", () => {
  it.each(TABLE)("%s shows a looking person %s", (surface, looking) => {
    attention(true);
    showsIn(looking, toast({ title: "Session 2 rang", surface }), "Session 2 rang");
  });

  it.each(TABLE)("%s shows an away person who can get one %s", (surface, _, can) => {
    away();
    showsIn(can, toast({ title: "Session 2 rang", surface }), "Session 2 rang");
  });

  describe.each(CANNOT)("away, with %s", (_, cannot) => {
    it.each(TABLE)("%s shows %s", (surface, _l, _c, fallback) => {
      away();
      cannot();
      showsIn(fallback, toast({ title: "Session 2 rang", surface }), "Session 2 rang");
    });
  });

  it("skips the constructor on an iOS Home Screen page", () => {
    away();
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    const handle = toast({ title: "Session 2 rang", surface: "browser-or-page" });
    expect(handle.shown).toBe("page");
    expect(Shown.made).toHaveLength(0);
  });
});

describe("through the service worker's registration", () => {
  it("shows there when a worker controls the page, even on an iOS Home Screen page", async () => {
    away();
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    const { list } = worker();
    const handle = toast({ title: "Run 3 waits", body: "Approve?", surface: "browser-only" });
    expect(handle.shown).toBe("browser");
    await settle();
    expect(list.map((n) => [n.title, n.options.body])).toEqual([["Run 3 waits", "Approve?"]]);
    expect(Shown.made).toHaveLength(0);
    expect(titles()).toEqual([]);
  });

  it.each([
    [
      "a constructor that throws",
      () => {
        vi.stubGlobal("Notification", Refused);
      },
    ],
    [
      "an iOS Home Screen page",
      () => {
        Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
      },
    ],
  ])("shows through a registration no worker controls, on %s", async (_, cannot) => {
    away();
    cannot();
    const { list } = worker({ uncontrolled: true });
    const handle = toast({ title: "Run 3 waits", surface: "browser-only" });
    expect(handle.shown).toBe("browser");
    await settle();
    expect(list.map((n) => n.title)).toEqual(["Run 3 waits"]);
    expect([Shown.made.length, handle.shown]).toEqual([0, "browser"]);
  });

  it("falls back where the constructor throws and the page has no registration", async () => {
    away();
    vi.stubGlobal("Notification", Refused);
    worker({ uncontrolled: true, none: true });
    const kept = toast({ title: "Run 3 waits", surface: "browser-or-page" });
    const lost = toast({ title: "Run 4 waits", surface: "browser-or-nothing" });
    await settle();
    expect([kept.shown, lost.shown]).toEqual(["page", "none"]);
    expect(titles()).toEqual(["Run 3 waits"]);
  });

  it.each([
    ["no registration", { none: true }],
    ["a rejected showNotification", { rejects: true }],
  ])("falls back on %s: to the page, or to nothing", async (_, how) => {
    away();
    worker(how);
    const kept = toast({ title: "Run 3 waits", surface: "browser-or-page" });
    const lost = toast({ title: "Run 4 waits", surface: "browser-or-nothing" });
    expect([kept.shown, lost.shown]).toEqual(["browser", "browser"]);
    await settle();
    expect([kept.shown, lost.shown]).toEqual(["page", "none"]);
    expect(titles()).toEqual(["Run 3 waits"]);
    kept.dismiss();
    expect(toasts()).toHaveLength(0);
  });

  it("closes its notification on dismiss, and shows none dismissed before it showed", async () => {
    away();
    const { list, reg } = worker();
    const shown = toast({ title: "Run 3 waits", surface: "browser-only" });
    await settle();
    const early = toast({ title: "Run 4 waits", surface: "browser-only" });
    early.dismiss();
    shown.update({ title: "Run 3 asks" });
    shown.dismiss();
    await settle();
    expect(list).toHaveLength(0);
    expect(reg.showNotification.mock.calls.map((c) => c[0])).toEqual(["Run 3 waits"]);
  });

  it("shows a raise on a subject the person cleared as new, with the same handle", async () => {
    away();
    const { list } = worker();
    const first = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    await settle();
    list[0]?.close();
    expect(toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-only" })).toBe(first);
    await settle();
    expect(list.map((n) => [n.title, n.options.silent])).toEqual([["Run 3 asks", undefined]]);
  });

  it("does nothing on an update once the person cleared its notification", async () => {
    away();
    const { list } = worker();
    const first = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    await settle();
    list[0]?.close();
    first.update({ title: "Run 3 still waits" });
    await settle();
    expect([list.length, first.shown]).toEqual([0, "browser"]);
    const again = toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-only" });
    expect(again).not.toBe(first);
  });

  it("forgets the ones the person cleared at its next show", async () => {
    away();
    const { list } = worker();
    const first = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    await settle();
    list[0]?.close();
    toast({ title: "Run 4 waits", subject: "run-4", surface: "browser-only" });
    await settle();
    const again = toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-only" });
    expect(again).not.toBe(first);
    await settle();
    expect(list.map((n) => [n.title, n.options.silent])).toEqual([
      ["Run 4 waits", undefined],
      ["Run 3 asks", undefined],
    ]);
  });

  it("keeps one notification per toast where the browser ignores tag", async () => {
    away();
    const { list } = worker({ tagless: true });
    toast({ title: "1 check failed", subject: "checks", surface: "browser-only" });
    const plain = toast({ title: "Copied", surface: "browser-only" });
    await settle();
    toast({ title: "2 checks failed", subject: "checks", surface: "browser-only" });
    plain.update({ title: "Copied twice" });
    await settle();
    expect(list.map((n) => [n.title, n.options.silent])).toEqual([
      ["2 checks failed", true],
      ["Copied twice", true],
    ]);
  });

  it("updates its subject's notification quietly when a raise shows nowhere", async () => {
    away();
    const { list } = worker();
    const shown = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    await settle();
    attention(true);
    const again = toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-only" });
    expect(again).toBe(shown);
    await settle();
    expect(list.map((n) => [n.title, n.tag, n.options.silent])).toEqual([
      ["Run 3 asks", "run-3", true],
    ]);
    expect(titles()).toEqual([]);
  });

  it("shows an update again, quietly, closing the notification it replaces", async () => {
    away();
    const { list, reg } = worker();
    const tagged = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    const plain = toast({ title: "Copied", surface: "browser-only" });
    await settle();
    tagged.update({ title: "Run 3 asks" });
    plain.update({ title: "Copied twice" });
    await settle();
    expect(list.map((n) => [n.title, n.tag, n.options.silent])).toEqual([
      ["Run 3 asks", "run-3", true],
      ["Copied twice", "", true],
    ]);
    expect(reg.showNotification).toHaveBeenCalledTimes(4);
  });
});

describe("the browser notification", () => {
  it("carries the subject as its tag, the configured icon and the toast's marker", () => {
    away();
    configureToasts({ icon: "/icon-192.png" });
    toast({
      title: "Build 7 failed",
      body: "2 tests.",
      subject: "build-7",
      surface: "browser-only",
    });
    toast({ title: "Copied", surface: "browser-only" });
    const [first, second] = Shown.made;
    expect(first?.options).toEqual({
      body: "2 tests.",
      tag: "build-7",
      icon: "/icon-192.png",
      data: {
        "cp-toast": {
          page: expect.any(String),
          id: expect.any(Number),
          rev: 0,
          subject: "build-7",
        },
      },
    });
    expect(second?.options).toEqual({
      icon: "/icon-192.png",
      data: {
        "cp-toast": { page: marker(first?.options.data)["page"], id: expect.any(Number), rev: 0 },
      },
    });
    expect(marker(second?.options.data)["id"]).not.toBe(marker(first?.options.data)["id"]);
  });

  it("replaces its subject's notification quietly and returns the same handle", () => {
    away();
    const first = toast({ title: "1 check failed", subject: "checks", surface: "browser-only" });
    const again = toast({ title: "2 checks failed", subject: "checks", surface: "browser-only" });
    expect(again).toBe(first);
    expect(Shown.made.map((n) => [n.title, n.options.tag, n.options.silent])).toEqual([
      ["1 check failed", "checks", undefined],
      ["2 checks failed", "checks", true],
    ]);
    expect(Shown.made[0]?.closed).toBe(false);
  });

  it("closes the old notification on an update to a toast without a subject", () => {
    away();
    const handle = toast({ title: "Copied", surface: "browser-only" });
    handle.update({ title: "Copied twice" });
    expect(Shown.made.map((n) => [n.title, n.closed, n.options.silent])).toEqual([
      ["Copied", true, undefined],
      ["Copied twice", false, true],
    ]);
  });

  it("keeps the words out of the page", () => {
    away();
    const words = "<img src=x onerror=alert(1)>";
    const handle = toast({ title: words, body: words, surface: "browser-or-page" });
    expect(handle.shown).toBe("browser");
    expect(Shown.made[0]?.title).toBe(words);
    expect(document.querySelector("img")).toBeNull();
    expect(document.documentElement.outerHTML).not.toContain("onerror");
  });

  it("focuses the window, runs open and closes on a click", () => {
    away();
    const focus = vi.spyOn(window, "focus").mockReturnValue();
    const opened = vi.fn();
    const handle = toast({
      title: "Run 3 waits",
      subject: "run-3",
      surface: "browser-only",
      open: opened,
    });
    Shown.made[0]?.dispatchEvent(new Event("click"));
    expect([focus.mock.calls.length, opened.mock.calls.length]).toEqual([1, 1]);
    expect(Shown.made[0]?.closed).toBe(true);
    handle.update({ title: "Run 3 asks" });
    expect(Shown.made).toHaveLength(1);
    toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-only" });
    expect(Shown.made[1]?.options.silent).toBeUndefined();
  });

  it("closes on dismiss, and is forgotten once the person closes it", () => {
    away();
    const handle = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    handle.dismiss();
    expect(Shown.made[0]?.closed).toBe(true);
    toast({ title: "Run 4 waits", subject: "run-4", surface: "browser-only" });
    Shown.made[1]?.close();
    const again = toast({ title: "Run 4 asks", subject: "run-4", surface: "browser-only" });
    expect(again.shown).toBe("browser");
    expect(Shown.made[2]?.options.silent).toBeUndefined();
  });

  it("closes the subject's toast on the other surface, so one stays", () => {
    attention(true);
    const inPage = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-or-page" });
    away();
    const outside = toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-or-page" });
    expect([inPage.shown, outside.shown]).toEqual(["page", "browser"]);
    expect(titles()).toEqual([]);
    attention(true);
    const back = toast({ title: "Run 3 done", subject: "run-3", surface: "browser-or-page" });
    expect(back).not.toBe(outside);
    expect(Shown.made[0]?.closed).toBe(true);
    expect(titles()).toEqual(["Run 3 done"]);
  });

  it("updates its subject's notification quietly when a raise shows nowhere", () => {
    away();
    const shown = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    attention(true);
    expect(toast({ title: "Run 3 asks", subject: "run-3", surface: "browser-only" })).toBe(shown);
    expect(Shown.made.map((n) => [n.title, n.options.tag, n.options.silent])).toEqual([
      ["Run 3 waits", "run-3", undefined],
      ["Run 3 asks", "run-3", true],
    ]);
    expect(titles()).toEqual([]);
  });

  it.each([
    [
      "while the person looks",
      () => {
        attention(true);
      },
      "browser-only",
    ],
    [
      "while away, under a denied permission",
      () => {
        away();
        Shown.permission = "denied";
      },
      "browser-or-nothing",
    ],
  ] as const)(
    "updates its subject's page toast when a raise shows nowhere, %s",
    (_, then, surface) => {
      attention(true);
      const page = toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-or-page" });
      then();
      expect(toast({ title: "Run 3 asks", subject: "run-3", surface })).toBe(page);
      expect(titles()).toEqual(["Run 3 asks"]);
      expect(Shown.made).toHaveLength(0);
    },
  );
});

describe("closeToasts", () => {
  it("closes the page toasts and notifications of a subject", async () => {
    attention(true);
    toast({ title: "Build 7 failed", subject: "build-7" });
    toast({ title: "Build 8 failed", subject: "build-8" });
    away();
    toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    toast({ title: "Run 4 waits", subject: "run-4", surface: "browser-only" });
    await closeToasts("run-3");
    await closeToasts("build-7");
    expect(Shown.made.map((n) => [n.title, n.closed])).toEqual([
      ["Run 3 waits", true],
      ["Run 4 waits", false],
    ]);
    expect(titles()).toEqual(["Build 8 failed"]);
  });

  it("resolves after a matched toast's show still on its way is closed", async () => {
    away();
    const { log, reg } = worker({ slow: true });
    toast({ title: "Run 3 waits", subject: "run-3", surface: "browser-only" });
    await settle();
    expect(reg.showNotification).toHaveBeenCalledOnce();
    await closeToasts("run-3");
    log.push("resolved");
    await new Promise((r) => setTimeout(r, 150));
    expect(log).toEqual(["+Run 3 waits", "-Run 3 waits", "resolved"]);
  });

  it("takes a predicate, closing the worker's own notifications by their tag", async () => {
    away();
    const { list, add } = worker();
    add("Run 7 finished", { tag: "run-7" });
    add("Run 8 finished", { tag: "run-8" });
    add("Update ready");
    toast({ title: "Run 9 waits", subject: "run-9", surface: "browser-only" });
    await settle();
    await closeToasts((s) => s.startsWith("run-") && s !== "run-8");
    expect(list.map((n) => n.title)).toEqual(["Run 8 finished", "Update ready"]);
  });
});

describe("the grant", () => {
  beforeEach(claimGrant);
  afterEach(claimGrant);

  it("is not wanted by a raise that updates its subject's open toast in the page", () => {
    Shown.permission = "default";
    attention(true);
    toast({ title: "Session 2 rang", subject: "s2", surface: "browser-or-page" });
    away();
    toast({ title: "Session 2 rang again", subject: "s2", surface: "browser-only" });
    expect(titles()).toEqual(["Session 2 rang again"]);
    expect(grantWanted()).toBe(false);
  });

  it("is wanted only after a browser-or-nothing toast showed nowhere for want of it", () => {
    Shown.permission = "default";
    away();
    toast({ title: "Saved", surface: "browser-or-page" });
    toast({ title: "Saved", surface: "page" });
    attention(true);
    toast({ title: "Session 2 rang", surface: "browser-only" });
    away();
    Shown.permission = "denied";
    toast({ title: "Session 2 rang", surface: "browser-or-nothing" });
    expect(grantWanted()).toBe(false);
    Shown.permission = "default";
    toast({ title: "Session 2 rang", surface: "browser-or-nothing" });
    expect(grantWanted()).toBe(true);
    expect(sessionStorage.getItem("cp-notifications-wanted")).not.toBeNull();
  });

  it("is held for the page when the tab's store throws", () => {
    const refuse = () => {
      throw new DOMException("The store is blocked.", "SecurityError");
    };
    vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    Shown.permission = "default";
    away();
    toast({ title: "Session 2 rang", surface: "browser-only" });
    expect(grantWanted()).toBe(true);
    claimGrant();
    expect(grantWanted()).toBe(false);
  });

  it("reads as claimed when the tab's store keeps the mark it could not remove", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
      removeItem: () => {
        throw new DOMException("The store is blocked.", "SecurityError");
      },
    });
    Shown.permission = "default";
    away();
    toast({ title: "Session 2 rang", surface: "browser-only" });
    expect(grantWanted()).toBe(true);
    claimGrant();
    expect(grantWanted()).toBe(false);
    expect(kept.has("cp-notifications-wanted")).toBe(true);
    // The store recovers: the next read lets the mark go, so a reload finds none.
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
      removeItem: (k: string) => kept.delete(k),
    });
    expect(grantWanted()).toBe(false);
    expect(kept.has("cp-notifications-wanted")).toBe(false);
    toast({ title: "Session 2 rang again", surface: "browser-only" });
    expect(grantWanted()).toBe(true);
  });
});
