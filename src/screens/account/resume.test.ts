import { afterEach, describe, expect, it, vi } from "vitest";

import type { Continuation } from "./client.js";
import { _resetForTest, reopen, resumed } from "./resume.js";
import { slot } from "./screen.js";
import { defaultAccountWords } from "./words.js";

const HELD = { action: "key-revoke-12", user: 1 };
const viewer = () => Promise.resolve({ ok: true, data: { user: { id: 1 } } } as const);

let life = new AbortController();
afterEach(() => {
  vi.useRealTimers();
  life.abort();
  life = new AbortController();
  _resetForTest();
  document.body.replaceChildren();
});

function control(action: string, presses: { n: number }): HTMLButtonElement {
  const b = document.createElement("button");
  b.dataset["cpAction"] = action;
  b.toggleAttribute("data-cp-asks", true);
  b.setAttribute("aria-label", "Revoke ci…");
  b.addEventListener("click", () => {
    presses.n += 1;
  });
  return b;
}

function screen(): { readonly region: HTMLElement; readonly notices: HTMLElement } {
  const region = document.createElement("div");
  const notices = document.createElement("div");
  document.body.append(notices, region);
  return { region, notices };
}

const offer = (notices: HTMLElement): HTMLButtonElement | null =>
  notices.querySelector<HTMLButtonElement>(".cp-notice button");

describe("reopen", () => {
  it("offers a control drawn after a slow first read, however long it took, and presses it only on Continue", async () => {
    vi.useFakeTimers();
    const { region, notices } = screen();
    const presses = { n: 0 };
    reopen(region, HELD, 1, slot(notices), defaultAccountWords, life, viewer);
    vi.advanceTimersByTime(60_000);
    region.append(control("key-revoke-12", presses));
    await vi.waitFor(() => {
      expect(offer(notices)?.textContent).toBe("Continue: Revoke ci");
    });
    expect(notices.textContent).toContain("Identity confirmed.");
    expect(presses.n).toBe(0);
    offer(notices)?.click();
    await vi.waitFor(() => {
      expect(presses.n).toBe(1);
    });
    expect(notices.textContent).toBe("");
  });

  it("offers nothing once the screen ended", async () => {
    const { region, notices } = screen();
    const presses = { n: 0 };
    reopen(region, HELD, 1, slot(notices), defaultAccountWords, life, viewer);
    life.abort();
    region.append(control("key-revoke-12", presses));
    await new Promise((done) => setTimeout(done, 20));
    expect(offer(notices)).toBeNull();
    expect(presses.n).toBe(0);
  });
});

/** A continuation holding `value`, spent on its first read, as access's. */
function holding(value: unknown): Continuation & { readonly reads: { n: number } } {
  const reads = { n: 0 };
  let left: unknown = value;
  return {
    reads,
    put: () => "n".repeat(22),
    take: () => {
      reads.n += 1;
      const v = left;
      left = undefined;
      return v;
    },
  };
}

describe("resumed", () => {
  it("routes one return to its screen whichever screens read it first", () => {
    const c = holding({ screen: "security", ...HELD });
    const search = `?oidc=stepped_up&continue=${"m".repeat(22)}`;
    expect(resumed(c, search, "users")).toBe("elsewhere");
    expect(resumed(c, search, "settings")).toBe("elsewhere");
    expect(resumed(c, search, "security")).toEqual(HELD);
    expect(c.reads.n).toBe(1);
  });
});
