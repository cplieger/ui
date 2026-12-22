import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { askNotifications } from "../notifications/notifications.js";
import {
  activation,
  permission,
  permits,
  pressWith,
  served,
} from "../notifications/test-helpers/permits.js";
import { closeToasts, toast } from "../toast/toast.js";
import { askOnNextClick } from "./notifications-next-click.js";

const SPENT = "cp-notifications-asked";
const WANTED = "cp-notifications-wanted";

/** A toast raised while the person looks elsewhere, under a permission still
 *  to ask, so its browser notification cannot show. */
const raisedAway = (surface: "browser-or-page" | "browser-only"): void => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  toast({ title: "Session 2 rang", subject: `s-${surface}`, surface });
  vi.mocked(document.hasFocus).mockRestore();
};

const settled = <T>(p: Promise<T>): Promise<T | "pending"> =>
  Promise.race([p, new Promise<"pending">((r) => setTimeout(() => r("pending"), 30))]);

// Every wait a test leaves open ends with it.
let life: AbortController;
const next = (signal: AbortSignal = life.signal) => askOnNextClick({ signal });
/** A controller of the test's own, aborted at its end if the test has not. */
const own = (): AbortController => {
  const c = new AbortController();
  onTestFinished(() => {
    c.abort();
  });
  return c;
};

beforeEach(() => {
  served("https://app.example");
  localStorage.removeItem(SPENT);
  sessionStorage.removeItem(WANTED);
  life = new AbortController();
});

/** The direct asks a pressed button's own listener made, awaited after each test. */
const asks: Promise<unknown>[] = [];

afterEach(async () => {
  life.abort();
  await Promise.all(asks.splice(0));
  await closeToasts(() => true);
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "userActivation");
  localStorage.removeItem(SPENT);
  sessionStorage.removeItem(WANTED);
  document.body.replaceChildren(
    ...document.body.querySelectorAll(":scope > [data-cp-live-regions]"),
  );
});

describe("askOnNextClick refuses", () => {
  it.each([
    ["a plain http: page", () => served("http://app.example", false)],
    ["http://localhost, a secure context", () => served("http://localhost:8080")],
    ["an https: page outside a secure context", () => served("https://app.example", false)],
  ])("on %s with insecure, asking nothing", async (_name, serve) => {
    const request = permits("default");
    serve();
    await expect(next()).resolves.toBe("insecure");
    expect(request).not.toHaveBeenCalled();
  });

  it("with unsupported where the page has no Notification that can ask", async () => {
    vi.stubGlobal("Notification", {});
    await expect(next()).resolves.toBe("unsupported");
  });

  it.each(["denied", "granted"])("with %s as it stands, never asking again", async (p) => {
    const request = permits(p);
    sessionStorage.setItem(WANTED, "1");
    await expect(next()).resolves.toBe(p);
    await pressWith();
    expect(request).not.toHaveBeenCalled();
  });
});

describe("askOnNextClick", () => {
  it("waits past clicks and a page fallback, then asks once on the next click", async () => {
    const request = permits("default");
    const asked = next();
    await pressWith();
    raisedAway("browser-or-page");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    await expect(settled(asked)).resolves.toBe("pending");
    raisedAway("browser-only");
    expect(request).not.toHaveBeenCalled();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
    expect(localStorage.getItem(SPENT)).not.toBeNull();
    expect(sessionStorage.getItem(WANTED)).toBeNull();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps the wanted mark through a reload of the tab", async () => {
    const request = permits("default");
    sessionStorage.setItem(WANTED, "1");
    const asked = next();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
  });

  it("answers at once and asks nothing once this device's ask is spent", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    localStorage.setItem(SPENT, "1");
    await expect(next()).resolves.toBe("default");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(WANTED)).toBeNull();
  });

  it("keeps waiting past a click that carries no user activation", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    activation(false);
    const asked = next();
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.getItem(SPENT)).toBeNull();
    activation(true);
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
  });

  it("keeps waiting past a click a script dispatched, during the person's activation", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    activation(true);
    const asked = next();
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.getItem(SPENT)).toBeNull();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
  });

  it("answers a permission set meanwhile at the click, asking nothing", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const asked = next();
    permission("denied");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    await expect(asked).resolves.toBe("denied");
    expect(sessionStorage.getItem(WANTED)).toBeNull();
  });

  it("answers a permission set meanwhile at the next click, with no toast wanting the grant", async () => {
    const request = permits("default");
    const asked = next();
    permission("granted");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    await expect(asked).resolves.toBe("granted");
  });

  it("settles every wait one click finds with one request, whatever runs between listeners", async () => {
    const request = permits("default", "hold");
    raisedAway("browser-only");
    const first = next();
    const second = next();
    // A listener after the ask's own, with a microtask checkpoint before it.
    const joined: Promise<string>[] = [];
    document.addEventListener(
      "click",
      () => {
        joined.push(next());
      },
      { capture: true, once: true },
    );
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    const late = next();
    request.answer("granted");
    await expect(Promise.all([first, second, late])).resolves.toEqual([
      "granted",
      "granted",
      "granted",
    ]);
    expect(request).toHaveBeenCalledTimes(1);
    await Promise.all(joined);
  });

  it("asks nothing at the click once another tab spent the device", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const asked = next();
    localStorage.setItem(SPENT, "1");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    await expect(asked).resolves.toBe("default");
  });

  it("joins a prompt the press opened, writing no device mark", async () => {
    const request = permits("default", "hold");
    let pressed: Promise<string> | undefined;
    await pressWith((b) => {
      b.addEventListener("click", (event) => {
        pressed = askNotifications(event);
      });
    });
    sessionStorage.setItem(WANTED, "1");
    const asked = next();
    request.answer("granted");
    await expect(Promise.all([pressed, asked])).resolves.toEqual(["granted", "granted"]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(SPENT)).toBeNull();
    expect(sessionStorage.getItem(WANTED)).toBeNull();
  });

  it("ends each wait at its abort while the prompt is open, and keeps the others", async () => {
    const request = permits("default", "hold");
    raisedAway("browser-only");
    const first = own();
    // The app's own listener on the signal stops the abort event there.
    first.signal.addEventListener("abort", (e) => {
      e.stopImmediatePropagation();
    });
    const queued = next(first.signal);
    const kept = next();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    const late = own();
    const joined = next(late.signal);
    first.abort();
    late.abort();
    await expect(settled(Promise.all([queued, joined]))).resolves.toEqual(["default", "default"]);
    await expect(settled(kept)).resolves.toBe("pending");
    request.answer("granted");
    await expect(settled(kept)).resolves.toBe("granted");
  });

  /** A wait armed before any toast wanted the grant, then a prompt the
   *  person's press opened, held. */
  const armedThenPressed = async () => {
    const request = permits("default", "hold");
    const asked = next();
    await pressWith((b) => {
      b.addEventListener("click", (event) => {
        asks.push(askNotifications(event));
      });
    });
    expect(request).toHaveBeenCalledTimes(1);
    return { request, asked };
  };

  it.each([
    ["closes with no answer, keeping the tab's mark", "default", false],
    ["decides the permission, clearing the tab's mark", "granted", true],
  ] as const)("joins at a click a prompt that %s", async (_name, given, cleared) => {
    const { request, asked } = await armedThenPressed();
    sessionStorage.setItem(WANTED, "1");
    await pressWith();
    await expect(settled(asked)).resolves.toBe("pending");
    request.answer(given);
    await expect(settled(asked)).resolves.toBe(given);
    expect(request).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(WANTED) === null).toBe(cleared);
    expect(localStorage.getItem(SPENT)).toBeNull();
    // The last wait gone, its listener is too: a click under the mark asks nothing.
    sessionStorage.setItem(WANTED, "1");
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["with no toast wanting the grant", false],
    ["clearing the tab's mark", true],
  ] as const)(
    "joins the open prompt at a click once another tab spent the device, %s",
    async (_name, wanted) => {
      const { request, asked } = await armedThenPressed();
      if (wanted) {
        sessionStorage.setItem(WANTED, "1");
      }
      localStorage.setItem(SPENT, "1");
      await pressWith();
      expect(sessionStorage.getItem(WANTED)).toBeNull();
      await expect(settled(asked)).resolves.toBe("pending");
      request.answer("granted");
      await expect(settled(asked)).resolves.toBe("granted");
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it("claims the tab's mark for a new wait once another tab spent the device, a prompt open", async () => {
    const { request } = await armedThenPressed();
    sessionStorage.setItem(WANTED, "1");
    localStorage.setItem(SPENT, "1");
    const asked = next();
    expect(sessionStorage.getItem(WANTED)).toBeNull();
    await expect(settled(asked)).resolves.toBe("pending");
    request.answer("default");
    await expect(settled(asked)).resolves.toBe("default");
    expect(sessionStorage.getItem(WANTED)).toBeNull();
  });

  it.each(["granted", "denied"])(
    "ends a joined wait at the next click once the permission is %s elsewhere, the prompt still open",
    async (p) => {
      const request = permits("default", "hold");
      raisedAway("browser-only");
      const queued = next();
      await pressWith();
      expect(request).toHaveBeenCalledTimes(1);
      const late = next();
      permission(p);
      await expect(settled(Promise.all([queued, late]))).resolves.toBe("pending");
      await pressWith();
      await expect(settled(Promise.all([queued, late]))).resolves.toEqual([p, p]);
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it("reuses a click's attempt that threw at once for every wait, spending nothing", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const request = permits("default");
    request.mockImplementation(() => {
      throw new TypeError("no activation");
    });
    raisedAway("browser-only");
    const queued = next();
    let late: Promise<string> | undefined;
    // The direct ask runs first, in window capture, and a wait joins its attempt.
    window.addEventListener(
      "click",
      (event) => {
        kept.push(askNotifications(event));
        late = next();
      },
      { capture: true, once: true },
    );
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(settled(Promise.all([queued, late]))).resolves.toEqual(["default", "default"]);
    expect(localStorage.getItem(SPENT)).toBeNull();
    expect(sessionStorage.getItem(WANTED)).not.toBeNull();
    await Promise.all(kept);
  });

  it("lets a press in the same click join the prompt it opened", async () => {
    const request = permits("default", "hold");
    raisedAway("browser-only");
    const asked = next();
    let pressed: Promise<string> | undefined;
    await pressWith((b) => {
      b.addEventListener("click", (event) => {
        pressed = askNotifications(event);
      });
    });
    request.answer("denied");
    await expect(Promise.all([asked, pressed])).resolves.toEqual(["denied", "denied"]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(SPENT)).not.toBeNull();
  });

  it("ends one wait at its abort, answering the permission as it stands, and keeps the others", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const one = own();
    const dropped = next(one.signal);
    const kept = next();
    await expect(settled(dropped)).resolves.toBe("pending");
    one.abort();
    await expect(dropped).resolves.toBe("default");
    expect(request).not.toHaveBeenCalled();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(kept).resolves.toBe("granted");
  });

  it("removes its listener when the last wait ends", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const one = own();
    const dropped = next(one.signal);
    one.abort();
    await expect(dropped).resolves.toBe("default");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(WANTED)).not.toBeNull();
  });

  it("waits for nothing under an already-aborted signal", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    await expect(next(AbortSignal.abort())).resolves.toBe("default");
    await pressWith();
    expect(request).not.toHaveBeenCalled();
  });

  it("reads a store that throws as a device not yet spent, asking again on a later click", async () => {
    const request = permits("default", "default");
    raisedAway("browser-only");
    const refuse = () => {
      throw new DOMException("The store is blocked.", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    const first = next();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toBe("default");
    raisedAway("browser-only");
    const second = next();
    await pressWith();
    expect(request).toHaveBeenCalledTimes(2);
    await expect(second).resolves.toBe("default");
  });
});
