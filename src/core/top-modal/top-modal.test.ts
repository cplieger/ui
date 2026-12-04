import { afterEach, describe, expect, it } from "vitest";

import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { toast } from "../../feedback/toast/toast.js";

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

describe("the top modal of a dialog opened from another's opening beforetoggle", () => {
  it("says two messages 20 ms apart in the dialog that entered the top layer last, whose toast action takes focus", async () => {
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
