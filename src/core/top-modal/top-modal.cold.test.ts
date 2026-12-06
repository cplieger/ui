import { afterEach, describe, expect, it } from "vitest";

import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { toast } from "../../feedback/toast/toast.js";

// Its own file, so the dialogs open before anything on the page watches
// modals.

const life = new AbortController();

afterEach(() => {
  life.abort();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const polite = (host: Element) =>
  host.querySelector(':scope > [data-cp-live-regions] > [aria-live="polite"]')?.textContent;

describe("the top modal of siblings opened in reverse before the page watched", () => {
  it("is the one holding focus: two messages 20 ms apart are said there, and its toast action takes focus", async () => {
    const a = document.createElement("dialog");
    const b = document.createElement("dialog");
    document.body.append(a, b);
    b.showModal();
    a.showModal();
    expect(a.contains(document.activeElement)).toBe(true);
    installAnnouncer({ signal: life.signal });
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
  });
});
