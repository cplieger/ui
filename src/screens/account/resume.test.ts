import { afterEach, describe, expect, it, vi } from "vitest";

import { reopen } from "./resume.js";

let life = new AbortController();
afterEach(() => {
  vi.useRealTimers();
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function control(action: string, presses: { n: number }): HTMLButtonElement {
  const b = document.createElement("button");
  b.dataset["cpAction"] = action;
  b.toggleAttribute("data-cp-asks", true);
  b.addEventListener("click", () => {
    presses.n += 1;
  });
  return b;
}

describe("reopen", () => {
  it("opens a control drawn after a slow first read, however long it took", async () => {
    vi.useFakeTimers();
    const region = document.createElement("div");
    document.body.append(region);
    const presses = { n: 0 };
    reopen(region, "key-revoke-12", { signal: life.signal });
    vi.advanceTimersByTime(60_000);
    region.append(control("key-revoke-12", presses));
    await vi.waitFor(() => {
      expect(presses.n).toBe(1);
    });
  });

  it("opens nothing once the screen ended", async () => {
    const region = document.createElement("div");
    document.body.append(region);
    const presses = { n: 0 };
    reopen(region, "key-revoke-12", { signal: life.signal });
    life.abort();
    region.append(control("key-revoke-12", presses));
    await new Promise((done) => setTimeout(done, 20));
    expect(presses.n).toBe(0);
  });
});
