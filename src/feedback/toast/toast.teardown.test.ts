import { describe, expect, it } from "vitest";

import { installAnnouncer } from "../announce/announce.js";
import { toast } from "./toast.js";

// Its own file, so no earlier test's toast or announcer is still in the page.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pairs = () => document.querySelectorAll("[data-cp-live-regions]").length;
const polite = () => document.querySelector('[data-cp-politeness="polite"]')?.textContent;

describe("toast and the page's announcer", () => {
  it("is heard on a page with no announcer, whose regions go once its last toast has left", async () => {
    toast({ title: "Copied" }).dismiss();
    await expect.poll(polite).toBe("Copied");
    await wait(1200);
    expect(document.querySelector(".cp-toast-slot")).toBeNull();
    expect(pairs()).toBe(0);
  });

  it("lets the page's own announcer stop once its toasts have left", async () => {
    const life = new AbortController();
    installAnnouncer({ signal: life.signal });
    toast({ title: "Saved" }).dismiss();
    await expect.poll(polite).toBe("Saved");
    await wait(1200);
    life.abort();
    expect(pairs()).toBe(0);
  });
});
