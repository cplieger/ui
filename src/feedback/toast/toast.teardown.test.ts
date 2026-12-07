import { describe, expect, it, vi } from "vitest";

import { installAnnouncer } from "../announce/announce.js";
import { toast } from "./toast.js";

// Calls through, so the toaster's own hold on the announcer can be watched.
vi.mock(import("../announce/announce.js"), { spy: true });

// Its own file, so no earlier test's toast or announcer is still in the page.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pairs = () => document.querySelectorAll("[data-cp-live-regions]").length;
const polite = () => document.querySelector('[data-cp-politeness="polite"]')?.textContent;
const slots = () => document.querySelectorAll(".cp-toast-slot").length;

/** Resolves once `ok()` holds, checked on each change to the page's nodes. */
const until = (ok: () => boolean) =>
  new Promise<void>((done) => {
    const check = () => {
      if (ok()) {
        watch.disconnect();
        done();
      }
    };
    const watch = new MutationObserver(check);
    watch.observe(document.documentElement, { childList: true, subtree: true });
    check();
  });

describe("toast and the page's announcer", () => {
  it("is heard on a page with no announcer, whose regions go once its last toast has left", async () => {
    toast({ title: "Copied" }).dismiss();
    await expect.poll(polite).toBe("Copied");
    await until(() => pairs() === 0);
    expect(slots()).toBe(0);
  });

  it("lets the page's own announcer stop once its toasts have left", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    toast({ title: "Saved" }).dismiss();
    const held = vi.mocked(installAnnouncer).mock.lastCall?.[0]?.signal;
    expect(held).toBeInstanceOf(AbortSignal);
    expect(held).not.toBe(life.signal);
    await expect.poll(polite).toBe("Saved");
    if (held?.aborted === false) {
      await new Promise((r) => held.addEventListener("abort", r, { once: true }));
    }
    expect(pairs()).toBe(1);
    life.abort();
    expect(pairs()).toBe(0);
  });

  it("keeps the regions for a showing toast after the page's announcer stops", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    const t = toast({ title: "Kept" });
    await expect.poll(polite).toBe("Kept");
    life.abort();
    expect(pairs()).toBe(1);
    t.dismiss();
    await until(() => pairs() === 0);
    expect(slots()).toBe(0);
  });

  it("holds the regions until its words are written, however long modals keep moving them", async () => {
    const written: string[] = [];
    const watch = new MutationObserver((records) => {
      for (const { target } of records) {
        if (target instanceof Element && target.matches("[data-cp-politeness]")) {
          written.push(target.textContent ?? "");
        }
      }
    });
    watch.observe(document.body, { childList: true, subtree: true });
    const d = document.createElement("dialog");
    document.body.append(d);
    toast({ title: "Removed" }).dismiss();
    for (let i = 0; i < 20; i++) {
      await wait(60);
      if (d.open) {
        d.close();
      } else {
        d.showModal();
      }
    }
    await expect.poll(() => written.includes("Removed")).toBe(true);
    await until(() => pairs() === 0);
    watch.disconnect();
    d.remove();
    expect(slots()).toBe(0);
  });
});
