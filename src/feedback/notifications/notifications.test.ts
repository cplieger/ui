import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { closeToasts, toast } from "../toast/toast.js";
import { askNotifications } from "./notifications.js";

const SPENT = "cp-notifications-asked";

/** The page's `Notification` at the platform boundary: its permission as it
 *  stands, and the answer the person gives the browser's prompt. */
function permits(permission: string, answer: unknown = "granted") {
  class Asked {
    static permission = permission;
    static requestPermission = vi.fn(() => {
      Asked.permission = typeof answer === "string" ? answer : "default";
      return Promise.resolve(answer);
    });
  }
  vi.stubGlobal("Notification", Asked);
  return Asked.requestPermission;
}

const served = (origin: string, secure = true): void => {
  vi.stubGlobal("isSecureContext", secure);
  vi.stubGlobal("origin", origin);
};

const press = async (): Promise<void> => {
  const b = document.body.appendChild(document.createElement("button"));
  b.textContent = "Elsewhere";
  b.dataset["testid"] = "elsewhere";
  await userEvent.click(b);
  b.remove();
};

/** What `ask` returns when called from a person's press on a button. */
const onPress = async <T>(ask: () => T): Promise<T> => {
  const b = document.body.appendChild(document.createElement("button"));
  b.textContent = "Notifications";
  let got: { value: T } | undefined;
  b.addEventListener("click", () => {
    got = { value: ask() };
  });
  await userEvent.click(b);
  b.remove();
  if (got === undefined) {
    throw new Error("the press reached no click handler");
  }
  return got.value;
};

const activation = (isActive: boolean): void => {
  Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive } });
};

const permission = (p: string): void => {
  (globalThis.Notification as unknown as { permission: string }).permission = p;
};

/** A toast raised while the person looks elsewhere, under a permission still
 *  to ask, so its browser notification cannot show. */
const raisedAway = (surface: "browser-or-page" | "browser-only"): void => {
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  toast({ title: "Session 2 rang", subject: `s-${surface}`, surface });
  vi.mocked(document.hasFocus).mockRestore();
};

const settled = <T>(p: Promise<T>): Promise<T | "pending"> =>
  Promise.race([p, new Promise<"pending">((r) => setTimeout(() => r("pending"), 30))]);

beforeEach(() => {
  served("https://app.example");
  localStorage.removeItem(SPENT);
});

afterEach(async () => {
  await closeToasts(() => true);
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "userActivation");
  localStorage.removeItem(SPENT);
  const pairs = [...document.body.querySelectorAll(":scope > [data-cp-live-regions]")];
  document.body.replaceChildren(...pairs);
});

describe("askNotifications refuses", () => {
  it.each([
    ["a plain http: page", () => served("http://app.example", false)],
    ["http://localhost, a secure context", () => served("http://localhost:8080")],
  ])("on %s with insecure, asking nothing", async (_name, serve) => {
    const request = permits("default");
    serve();
    await expect(askNotifications()).resolves.toBe("insecure");
    await expect(askNotifications({ when: "next-click" })).resolves.toBe("insecure");
    expect(request).not.toHaveBeenCalled();
  });

  it("with unsupported where the page has no Notification", async () => {
    vi.stubGlobal("Notification", undefined);
    await expect(askNotifications()).resolves.toBe("unsupported");
    vi.stubGlobal("Notification", {});
    await expect(askNotifications({ when: "next-click" })).resolves.toBe("unsupported");
    vi.stubGlobal(
      "Notification",
      class {
        static permission = "default";
      },
    );
    await expect(onPress(() => askNotifications())).resolves.toBe("unsupported");
  });

  it.each(["denied", "granted"])("with %s as it stands, never asking again", async (p) => {
    const request = permits(p);
    await expect(askNotifications()).resolves.toBe(p);
    await expect(askNotifications({ when: "next-click" })).resolves.toBe(p);
    await press();
    expect(request).not.toHaveBeenCalled();
  });
});

describe('askNotifications "now"', () => {
  it("asks before the click handler returns, and answers the person's choice", async () => {
    const request = permits("default");
    const b = document.body.appendChild(document.createElement("button"));
    b.textContent = "Notifications";
    let asked: Promise<string> | undefined;
    let before = -1;
    b.addEventListener("click", () => {
      asked = askNotifications();
      before = request.mock.calls.length;
    });
    await userEvent.click(b);
    expect(before).toBe(1);
    await expect(asked).resolves.toBe("granted");
  });

  it.each([
    ["denied", "denied"],
    ["default", "default"],
    ["an unknown answer", "denied"],
  ] as const)("maps %s to %s", async (given, want) => {
    permits("default", given === "an unknown answer" ? "maybe" : given);
    await expect(onPress(() => askNotifications({ when: "now" }))).resolves.toBe(want);
  });

  it("answers the permission as it stands when the browser refuses to ask", async () => {
    const request = permits("default");
    request.mockImplementation(() => {
      permission("denied");
      return Promise.reject(new TypeError("no activation"));
    });
    await expect(onPress(() => askNotifications())).resolves.toBe("denied");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("asks nothing outside a press, once the person's activation ran out", async () => {
    const request = permits("default");
    activation(false);
    await expect(askNotifications()).resolves.toBe("default");
    expect(request).not.toHaveBeenCalled();
  });

  it("chooses the mode from its own options, never an inherited when", async () => {
    const request = permits("default");
    const inherited = Object.create({ when: "next-click" }) as { when?: "next-click" };
    await expect(onPress(() => askNotifications(inherited))).resolves.toBe("granted");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("asks nothing under an aborted signal", async () => {
    const request = permits("default");
    await expect(askNotifications({ signal: AbortSignal.abort() })).resolves.toBe("default");
    expect(request).not.toHaveBeenCalled();
  });
});

describe('askNotifications "next-click"', () => {
  it("waits past clicks and a page fallback, then asks once on the next click", async () => {
    const request = permits("default");
    const life = new AbortController();
    const dropped = askNotifications({ when: "next-click", signal: life.signal });
    const asked = askNotifications({ when: "next-click" });
    await press();
    raisedAway("browser-or-page");
    await press();
    expect(request).not.toHaveBeenCalled();
    await expect(settled(asked)).resolves.toBe("pending");
    life.abort();
    await expect(dropped).resolves.toBe("default");
    raisedAway("browser-only");
    expect(request).not.toHaveBeenCalled();
    await press();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
    expect(localStorage.getItem(SPENT)).not.toBeNull();
    await press();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("answers at once and asks nothing once this device's ask is spent", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    localStorage.setItem(SPENT, "1");
    await expect(askNotifications({ when: "next-click" })).resolves.toBe("default");
    await press();
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps waiting past a click that carries no user activation", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    Object.defineProperty(navigator, "userActivation", {
      configurable: true,
      value: { isActive: false },
    });
    const asked = askNotifications({ when: "next-click" });
    await press();
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.getItem(SPENT)).toBeNull();
    Object.defineProperty(navigator, "userActivation", {
      configurable: true,
      value: { isActive: true },
    });
    await press();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
  });

  it("keeps waiting past a click a script dispatched, during the person's activation", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    activation(true);
    const asked = askNotifications({ when: "next-click" });
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(request).not.toHaveBeenCalled();
    expect(localStorage.getItem(SPENT)).toBeNull();
    await press();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
  });

  it("answers a permission set meanwhile at the click, asking nothing", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const asked = askNotifications({ when: "next-click" });
    permission("denied");
    await press();
    expect(request).not.toHaveBeenCalled();
    await expect(asked).resolves.toBe("denied");
  });

  it("settles every wait one click finds with one ask, and asks nothing once another tab spent it", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const first = askNotifications({ when: "next-click" });
    const second = askNotifications({ when: "next-click" });
    await press();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(Promise.all([first, second])).resolves.toEqual(["granted", "granted"]);
    permission("default");
    localStorage.removeItem(SPENT);
    const other = askNotifications({ when: "next-click" });
    localStorage.setItem(SPENT, "1");
    await press();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(other).resolves.toBe("default");
  });

  it("removes its listener on an abort and answers the permission as it stands", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const life = new AbortController();
    const asked = askNotifications({ when: "next-click", signal: life.signal });
    await expect(settled(asked)).resolves.toBe("pending");
    life.abort();
    await expect(asked).resolves.toBe("default");
    await press();
    expect(request).not.toHaveBeenCalled();
  });

  it("installs nothing under an already-aborted signal", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const asked = askNotifications({ when: "next-click", signal: AbortSignal.abort() });
    await expect(asked).resolves.toBe("default");
    await press();
    expect(request).not.toHaveBeenCalled();
  });

  it("reads a store that throws as an ask not yet spent", async () => {
    const request = permits("default");
    raisedAway("browser-only");
    const refuse = () => {
      throw new DOMException("The store is blocked.", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    const asked = askNotifications({ when: "next-click" });
    await press();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(asked).resolves.toBe("granted");
  });
});
