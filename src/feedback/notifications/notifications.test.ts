import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askNotifications } from "./notifications.js";
import { activation, permission, permits, pressWith, served } from "./test-helpers/permits.js";

type Answer = Awaited<ReturnType<typeof askNotifications>>;

/** What `askNotifications` answers when called from the person's press,
 *  with how many prompts it opened before the click handler returned. */
async function onPress(
  ask: (press: Event) => Promise<Answer> = (press) => askNotifications(press),
): Promise<{ answer: Answer; before: number }> {
  let got: { asked: Promise<Answer>; before: number } | undefined;
  await pressWith((b) => {
    b.addEventListener("click", (event) => {
      const asked = ask(event);
      const N = globalThis.Notification as unknown as { requestPermission?: unknown } | undefined;
      const calls = vi.isMockFunction(N?.requestPermission) ? N.requestPermission.mock.calls : [];
      got = { asked, before: calls.length };
    });
  });
  if (got === undefined) {
    throw new Error("the press reached no click handler");
  }
  return { answer: await got.asked, before: got.before };
}

beforeEach(() => {
  served("https://app.example");
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "userActivation");
  document.body.replaceChildren(
    ...document.body.querySelectorAll(":scope > [data-cp-live-regions]"),
  );
});

describe("askNotifications refuses", () => {
  it.each([
    ["a plain http: page", () => served("http://app.example", false)],
    ["http://localhost, a secure context", () => served("http://localhost:8080")],
    ["an https: page outside a secure context", () => served("https://app.example", false)],
  ])("on %s with insecure, asking nothing", async (_name, serve) => {
    const request = permits("default");
    serve();
    await expect(onPress()).resolves.toEqual({ answer: "insecure", before: 0 });
    expect(request).not.toHaveBeenCalled();
  });

  it("with unsupported where the page has no Notification that can ask", async () => {
    vi.stubGlobal("Notification", undefined);
    await expect(onPress()).resolves.toMatchObject({ answer: "unsupported" });
    vi.stubGlobal("Notification", {});
    await expect(onPress()).resolves.toMatchObject({ answer: "unsupported" });
    vi.stubGlobal(
      "Notification",
      class {
        static permission = "default";
      },
    );
    await expect(onPress()).resolves.toMatchObject({ answer: "unsupported" });
  });

  it.each(["denied", "granted"])("with %s as it stands, never asking again", async (p) => {
    const request = permits(p);
    await expect(onPress()).resolves.toEqual({ answer: p, before: 0 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("askNotifications from the press", () => {
  it("asks before the click handler returns, and answers the person's choice", async () => {
    const request = permits("default");
    await expect(onPress()).resolves.toEqual({ answer: "granted", before: 1 });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["denied", "denied"],
    ["default", "default"],
    ["an unknown answer", "denied"],
  ] as const)("maps %s to %s", async (given, want) => {
    permits("default", given === "an unknown answer" ? "maybe" : given);
    await expect(onPress()).resolves.toMatchObject({ answer: want });
  });

  it("answers the permission as it stands when the browser refuses to ask", async () => {
    const request = permits("default");
    request.mockImplementation(() => {
      permission("denied");
      return Promise.reject(new TypeError("no activation"));
    });
    await expect(onPress()).resolves.toMatchObject({ answer: "denied" });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("joins the prompt already open, so one press makes one request", async () => {
    const request = permits("default", "hold");
    let second: Promise<Answer> | undefined;
    const first = onPress((press) => {
      const asked = askNotifications(press);
      second = askNotifications(press);
      return asked;
    });
    await vi.waitFor(() => {
      expect(second).toBeDefined();
    });
    request.answer("granted");
    await expect(first).resolves.toMatchObject({ answer: "granted", before: 1 });
    await expect(second).resolves.toBe("granted");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("makes one request per click even when the browser's call throws at once", async () => {
    const request = permits("default");
    request.mockImplementation(() => {
      throw new TypeError("no activation");
    });
    const asked: Promise<Answer>[] = [];
    // Two listeners on one press, with the browser's microtask checkpoint
    // between them, then a second press.
    const both = (b: HTMLButtonElement): void => {
      for (let i = 0; i < 2; i++) {
        b.addEventListener("click", (event) => {
          asked.push(askNotifications(event));
        });
      }
    };
    await pressWith(both);
    expect(request).toHaveBeenCalledTimes(1);
    await pressWith(both);
    expect(request).toHaveBeenCalledTimes(2);
    await expect(Promise.all(asked)).resolves.toEqual(["default", "default", "default", "default"]);
  });

  it("asks nothing under an aborted signal", async () => {
    const request = permits("default");
    await expect(
      onPress((press) => askNotifications(press, { signal: AbortSignal.abort() })),
    ).resolves.toEqual({ answer: "default", before: 0 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("askNotifications asks nothing outside the press", () => {
  it("for a press kept and used from a timer", async () => {
    const request = permits("default");
    // The activation still lasts, so the press's ended dispatch is what refuses.
    activation(true);
    let kept: Event | undefined;
    await pressWith((b) => {
      b.addEventListener("click", (event) => {
        kept = event;
      });
    });
    const asked = await new Promise<Answer>((resolve) => {
      setTimeout(() => {
        resolve(askNotifications(kept as Event));
      });
    });
    expect(asked).toBe("default");
    expect(request).not.toHaveBeenCalled();
  });

  it("for a click a script dispatched during the person's press", async () => {
    const request = permits("default");
    const other = document.body.appendChild(document.createElement("button"));
    let asked: Promise<Answer> | undefined;
    other.addEventListener("click", (event) => {
      asked = askNotifications(event);
    });
    await pressWith((b) => {
      b.addEventListener("click", () => {
        other.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    });
    await expect(asked).resolves.toBe("default");
    expect(request).not.toHaveBeenCalled();
  });

  it("for the press's pointerup, which is no click", async () => {
    const request = permits("default");
    let asked: Promise<Answer> | undefined;
    await pressWith((b) => {
      b.addEventListener("pointerup", (event) => {
        asked = askNotifications(event);
      });
    });
    await expect(asked).resolves.toBe("default");
    expect(request).not.toHaveBeenCalled();
  });

  it("for a click whose activation is spent", async () => {
    const request = permits("default");
    activation(false);
    await expect(onPress()).resolves.toEqual({ answer: "default", before: 0 });
    expect(request).not.toHaveBeenCalled();
  });

  it("in an engine without navigator.userActivation", async () => {
    const request = permits("default");
    Object.defineProperty(navigator, "userActivation", { configurable: true, value: undefined });
    await expect(onPress()).resolves.toEqual({ answer: "default", before: 0 });
    expect(request).not.toHaveBeenCalled();
  });
});
