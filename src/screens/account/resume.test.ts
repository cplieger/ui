import { afterEach, describe, expect, it, vi } from "vitest";

import { reopen, resumed } from "./resume.js";
import { slot } from "./screen.js";
import { Fake, ok } from "./test-helpers/fake.js";
import { newPage } from "./test-helpers/page.js";
import { nextTask } from "./test-helpers/task.js";
import { defaultAccountWords } from "./words.js";

const HELD = { action: "key-revoke-12", user: 1 };
const viewer = () => Promise.resolve(ok({ user: { id: 1 } }));

let life = new AbortController();
afterEach(() => {
  vi.useRealTimers();
  life.abort();
  life = new AbortController();
  newPage();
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

type Going = Parameters<typeof reopen>[4];

const going = (me: Going["me"] = viewer): Going => ({
  w: defaultAccountWords,
  life,
  me,
  over: () => false,
});

const offer = (notices: HTMLElement): HTMLButtonElement | null =>
  notices.querySelector<HTMLButtonElement>(".cp-notice button");

describe("reopen", () => {
  it("offers a control drawn after a slow first read, however long it took, and presses it only on Continue", async () => {
    vi.useFakeTimers();
    const { region, notices } = screen();
    const presses = { n: 0 };
    reopen(region, HELD, 1, slot(notices), going());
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

  it("reads nothing on Continue when giving focus back ends the screen", async () => {
    const { region, notices } = screen();
    const heading = document.createElement("h2");
    heading.tabIndex = -1;
    heading.addEventListener("focus", () => {
      life.abort();
    });
    document.body.append(heading);
    const presses = { n: 0 };
    region.append(control("key-revoke-12", presses));
    let reads = 0;
    const me = () => {
      reads += 1;
      return viewer();
    };
    reopen(region, HELD, 1, slot(notices, heading), going(me));
    const go = offer(notices);
    go?.focus();
    go?.click();
    await nextTask();
    expect([life.signal.aborted, reads, presses.n]).toEqual([true, 0, 0]);
  });

  it("offers nothing once the screen ended", async () => {
    const { region, notices } = screen();
    const presses = { n: 0 };
    reopen(region, HELD, 1, slot(notices), going());
    life.abort();
    region.append(control("key-revoke-12", presses));
    await new Promise((done) => setTimeout(done, 20));
    expect(offer(notices)).toBeNull();
    expect(presses.n).toBe(0);
  });
});

describe("resumed", () => {
  it("routes one return to its screen whichever screens read it first", () => {
    const fake = new Fake();
    void fake.client;
    fake.continued = { screen: "security", ...HELD };
    const search = `?oidc=stepped_up&continue=${"m".repeat(22)}`;
    expect(resumed(search, "users")).toBe("elsewhere");
    expect(resumed(search, "settings")).toBe("elsewhere");
    expect(resumed(search, "security")).toEqual(HELD);
    expect(fake.named("continuation.take")).toHaveLength(1);
  });
});
