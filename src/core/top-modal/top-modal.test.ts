import { afterEach, describe, expect, it } from "vitest";

import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { toast } from "../../feedback/toast/toast.js";
import { dialogOpening } from "./top-modal.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Resolves at `d`'s next close event. */
const closed = (d: HTMLDialogElement) =>
  new Promise((r) => {
    d.addEventListener("close", r, { once: true });
  });
const polite = (host: Element) =>
  host.querySelector(':scope > [data-cp-live-regions] > [aria-live="polite"]')?.textContent;

describe("the top modal of a dialog opened from another's opening beforetoggle", () => {
  it("is the one holding focus: two messages 20 ms apart are said there, and its toast action takes focus", async () => {
    installAnnouncer({ signal: life.signal });
    const a = document.createElement("dialog");
    const b = document.createElement("dialog");
    a.addEventListener("beforetoggle", (e) => {
      if (e.newState === "open") {
        b.showModal();
      }
    });
    document.body.append(a, b);
    a.showModal();
    expect(b.matches(":modal")).toBe(true);
    expect(a.contains(document.activeElement)).toBe(true);
    announce("Saved");
    await wait(20);
    announce("Copied");
    await wait(300);
    expect(polite(a)).toBe("Saved. Copied");
    expect(polite(b)).toBe("");
    toast({ title: "3 entries removed", actions: [{ label: "Undo" }] });
    const undo = a.querySelector<HTMLButtonElement>(".cp-toast-actions button");
    expect(undo).not.toBeNull();
    undo?.focus();
    expect(document.activeElement).toBe(undo);
    // The toast's words land before the test ends, so none wait into the next.
    await expect.poll(() => polite(a)).toBe("3 entries removed");
  });
});

describe("the top modal with focus in no modal", () => {
  it("is the last open modal in DOM order", async () => {
    installAnnouncer({ signal: life.signal });
    const a = document.createElement("dialog");
    const b = document.createElement("dialog");
    document.body.append(a, b);
    a.showModal();
    b.showModal();
    (document.activeElement as HTMLElement | null)?.blur();
    announce("Saved");
    await wait(300);
    expect([polite(a), polite(b)]).toEqual(["", "Saved"]);
  });
});

describe("a dialog the page closes and opens again in one task", () => {
  it("ends the old opening at the reopen, and the new one lives past the queued close event until its own close", async () => {
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    const old = dialogOpening(d);
    d.close();
    d.showModal();
    const now = dialogOpening(d);
    // Added after the new opening's close listener, so it runs after it.
    const queuedClose = closed(d);
    expect(old.live()).toBe(false);
    expect(old.signal.aborted).toBe(true);
    expect(now.live()).toBe(true);
    await queuedClose;
    expect(now.signal.aborted).toBe(false);
    expect(dialogOpening(d).signal).toBe(now.signal);
    const ownClose = closed(d);
    d.close();
    await ownClose;
    expect(now.signal.aborted).toBe(true);
  });
});
