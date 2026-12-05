import { afterEach, describe, expect, it, vi } from "vitest";

import { installPointerTier } from "./follow.js";

const root = document.documentElement;
const KEY = "pointer-test";
let follow = new AbortController();

function down(pointerType: string, target: EventTarget = document.body): void {
  target.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, pointerType }),
  );
}

/** A whole press of `pointerType`, ended as the engine ends a tap: its
 *  pointerup, then its click. */
function press(pointerType: string, target: EventTarget = document.body): void {
  down(pointerType, target);
  target.dispatchEvent(
    new PointerEvent("pointerup", { bubbles: true, composed: true, pointerType }),
  );
  target.dispatchEvent(new PointerEvent("click", { bubbles: true, composed: true, pointerType }));
}

function move(pointerType: string): void {
  document.body.dispatchEvent(
    new PointerEvent("pointermove", { bubbles: true, composed: true, pointerType }),
  );
}

afterEach(() => {
  follow.abort();
  follow = new AbortController();
  root.removeAttribute("data-pointer");
  vi.unstubAllGlobals();
  localStorage.removeItem(KEY);
  document.body.replaceChildren();
});

describe("installPointerTier", () => {
  it.each([
    ["mouse", "fine"],
    ["touch", "coarse"],
    ["pen", "coarse"],
  ])("sets the tier a %s press calls for and keeps it", (kind, tier) => {
    installPointerTier({ storageKey: KEY, signal: follow.signal });
    press(kind);
    expect([root.dataset["pointer"], localStorage.getItem(KEY)]).toEqual([tier, tier]);
  });

  it("follows each new pointer, and leaves the tier alone for an unknown one", () => {
    installPointerTier({ signal: follow.signal });
    down("touch");
    down("mouse");
    expect(root.dataset["pointer"]).toBe("fine");
    down("");
    expect(root.dataset["pointer"]).toBe("fine");
  });

  it("takes a mouse or trackpad that only hovers as fine, and keeps it", () => {
    installPointerTier({ storageKey: KEY, signal: follow.signal });
    down("touch");
    move("mouse");
    expect([root.dataset["pointer"], localStorage.getItem(KEY)]).toEqual(["fine", "fine"]);
  });

  it.each(["touch", "pen", ""])("leaves the tier alone when a %s pointer moves", (kind) => {
    installPointerTier({ signal: follow.signal });
    down("mouse");
    move(kind);
    expect(root.dataset["pointer"]).toBe("fine");
    press("touch");
    move(kind);
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("sees a press the page stops", () => {
    installPointerTier({ signal: follow.signal });
    const b = document.createElement("button");
    b.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
    });
    document.body.append(b);
    press("touch", b);
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("stops following once its signal aborts, and keeps the tier it set", () => {
    installPointerTier({ signal: follow.signal });
    press("touch");
    follow.abort();
    down("mouse");
    move("mouse");
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("shares one set of listeners, kept until every caller's signal has aborted", () => {
    const part = new AbortController();
    installPointerTier({ storageKey: KEY, signal: follow.signal });
    installPointerTier({ storageKey: "other", signal: part.signal });
    down("touch");
    part.abort();
    down("mouse");
    expect([
      root.dataset["pointer"],
      localStorage.getItem(KEY),
      localStorage.getItem("other"),
    ]).toEqual(["fine", "fine", null]);
  });

  it("keeps following when storage refuses the write", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    });
    installPointerTier({ storageKey: KEY, signal: follow.signal });
    press("touch");
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("keeps the tier while a finger is down, and sets coarse at the pointercancel that ends it", () => {
    installPointerTier({ signal: follow.signal });
    down("mouse");
    down("touch");
    expect(root.dataset["pointer"]).toBe("fine");
    document.body.dispatchEvent(
      new PointerEvent("pointercancel", { bubbles: true, pointerType: "touch" }),
    );
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("keeps the tier through a finger's lift that makes no click, and sets coarse at the next tap's click", async () => {
    installPointerTier({ signal: follow.signal });
    down("mouse");
    down("pen");
    document.body.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerType: "pen" }),
    );
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(root.dataset["pointer"]).toBe("fine");
    press("touch");
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("sets coarse at a key's click after a finger's lift that makes no click", () => {
    installPointerTier({ signal: follow.signal });
    down("mouse");
    down("touch");
    document.body.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }),
    );
    expect(root.dataset["pointer"]).toBe("fine");
    document.body.dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "" }));
    expect(root.dataset["pointer"]).toBe("coarse");
  });

  it("drops a finger's lift with no click once a mouse moves", () => {
    installPointerTier({ signal: follow.signal });
    down("mouse");
    down("touch");
    document.body.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }),
    );
    move("mouse");
    document.body.dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "" }));
    expect(root.dataset["pointer"]).toBe("fine");
  });

  it("drops a finger's press a mouse press comes after, and one still pending as its signal aborts", () => {
    installPointerTier({ signal: follow.signal });
    down("touch");
    down("mouse");
    document.body.dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "mouse" }));
    expect(root.dataset["pointer"]).toBe("fine");
    down("touch");
    document.body.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }),
    );
    follow.abort();
    document.body.dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "touch" }));
    expect(root.dataset["pointer"]).toBe("fine");
  });
});
