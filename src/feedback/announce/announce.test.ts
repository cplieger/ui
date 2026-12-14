import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { frame } from "../../core/test-helpers/frame.js";
import { announce, installAnnouncer } from "./announce.js";
import { cancelRegion, writeRegion } from "./region.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

const said = () => new Promise((r) => setTimeout(r, 150));
/** Blocks the thread past the pause, so its write is due before a dialog's
 *  toggle or close task, the order Firefox and WebKit then run them in. */
const busy = (ms: number) => {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // spin
  }
};
const region = (host: Element, politeness: "polite" | "assertive") =>
  host.querySelector(
    `:scope > [data-cp-live-regions] > [aria-live="${politeness}"]`,
  ) as HTMLElement;

describe("announce", () => {
  it("says a message from the page's polite region", async () => {
    installAnnouncer({ signal: life.signal });
    announce("3 entries removed");
    await said();
    expect(region(document.body, "polite").textContent).toBe("3 entries removed");
    expect(region(document.body, "assertive").textContent).toBe("");
  });

  it("says an urgent message from the assertive region", async () => {
    installAnnouncer({ signal: life.signal });
    announce("Sonarr stopped answering", "assertive");
    await said();
    expect(region(document.body, "assertive").textContent).toBe("Sonarr stopped answering");
  });

  it("says a message from inside the topmost modal dialog, which the page's regions cannot reach", async () => {
    installAnnouncer({ signal: life.signal });
    const outer = document.createElement("dialog");
    const inner = document.createElement("dialog");
    document.body.append(outer, inner);
    outer.showModal();
    inner.showModal();
    expect(region(inner, "polite"), "the pair exists before any message").not.toBeNull();
    announce("Saved");
    await said();
    expect(region(inner, "polite").textContent).toBe("Saved");
    expect(region(document.body, "polite").textContent).toBe("");
  });

  it("says a message from a .cp-dialog its command button opened, and from the page again once it closes", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.id = "timing";
    const open = document.createElement("button");
    open.setAttribute("commandfor", "timing");
    open.setAttribute("command", "show-modal");
    document.body.append(open, d);
    open.click();
    expect(d.matches(":modal")).toBe(true);
    announce("Timing applied");
    await said();
    expect(region(d, "polite").textContent).toBe("Timing applied");
    expect(region(document.body, "polite").textContent).toBe("");
    const closed = new Promise((r) => d.addEventListener("close", r, { once: true }));
    d.close();
    await closed;
    announce("3 subtitles found");
    await said();
    expect(region(document.body, "polite").textContent).toBe("3 subtitles found");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("reaches a modal dialog opened before the announcer existed", async () => {
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    announce("Copied");
    await said();
    expect(region(d, "polite").textContent).toBe("Copied");
  });

  it("empties a dialog's regions as it closes, so an old message is not read again", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    announce("Saved");
    await said();
    const closed = new Promise((r) => d.addEventListener("close", r, { once: true }));
    d.close();
    await closed;
    expect(region(d, "polite").textContent).toBe("");
  });

  it("empties the region before a repeat, so the same words are read again", async () => {
    installAnnouncer({ signal: life.signal });
    announce("Copied");
    await said();
    announce("Copied");
    expect(region(document.body, "polite").textContent).toBe("");
    await said();
    expect(region(document.body, "polite").textContent).toBe("Copied");
  });

  // WCAG 4.1.3: two status messages from two sources are two messages, so
  // the pause never drops one for another.
  it("says a different message that arrives within the pause after the first, in one write 100ms after the last", async () => {
    installAnnouncer({ signal: life.signal });
    const polite = region(document.body, "polite");
    const writes: { at: number; words: string }[] = [];
    // Each record's added text, so two writes in one task are two writes.
    const watch = new MutationObserver((records) => {
      for (const record of records) {
        const added =
          record.type === "characterData"
            ? [record.target.textContent ?? ""]
            : [...record.addedNodes].map((node) => node.textContent ?? "");
        for (const words of added) {
          writes.push({ at: performance.now(), words });
        }
      }
    });
    watch.observe(polite, { childList: true, characterData: true, subtree: true });
    announce("Fixing timing finished");
    await new Promise((r) => setTimeout(r, 20));
    const last = performance.now();
    announce("Started 100 of 248. 148 remain.");
    await said();
    watch.disconnect();
    const spoken = writes.filter((w) => w.words !== "");
    expect(spoken.map((w) => w.words)).toEqual([
      "Fixing timing finished. Started 100 of 248. 148 remain.",
    ]);
    expect((spoken[0]?.at ?? 0) - last).toBeGreaterThanOrEqual(99);
  });

  it("says the same message once when it comes twice within the pause, and twice 200ms apart", async () => {
    installAnnouncer({ signal: life.signal });
    announce("Copied");
    announce("Copied");
    await said();
    expect(region(document.body, "polite").textContent).toBe("Copied");
    await new Promise((r) => setTimeout(r, 50));
    announce("Copied");
    expect(region(document.body, "polite").textContent).toBe("");
    await said();
    expect(region(document.body, "polite").textContent).toBe("Copied");
  });

  it("reads only a held key's last stop, at the pause after it, when each repeat comes from one source", async () => {
    installAnnouncer({ signal: life.signal });
    const field = document.createElement("input");
    for (let n = 4; n <= 9; n++) {
      announce(String(n), "polite", { from: field });
      await new Promise((r) => setTimeout(r, 33));
    }
    await said();
    expect(region(document.body, "polite").textContent).toBe("9");
  });

  it("replaces only its own source's waiting words, and keeps another's", async () => {
    installAnnouncer({ signal: life.signal });
    const chart = document.createElement("div");
    announce("Acme: Domestic 40.", "polite", { from: chart });
    announce("Fixing timing finished");
    announce("Acme: International 2.", "polite", { from: chart });
    await said();
    expect(region(document.body, "polite").textContent).toBe(
      "Fixing timing finished. Acme: International 2.",
    );
  });

  it("says a message still waiting when a modal dialog opens from that dialog, with the next one", async () => {
    installAnnouncer({ signal: life.signal });
    announce("3 subtitles found");
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    announce("Timing applied");
    await said();
    expect(region(d, "polite").textContent).toBe("3 subtitles found. Timing applied");
    expect(region(document.body, "polite").textContent).toBe("");
  });

  it("says a message still waiting when a modal dialog opens from that dialog, with none after it", async () => {
    installAnnouncer({ signal: life.signal });
    announce("3 subtitles found");
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    await said();
    expect(region(d, "polite").textContent).toBe("3 subtitles found");
    expect(region(document.body, "polite").textContent).toBe("");
  });

  it("says a message still waiting when its modal dialog closes from the page", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    announce("Saved");
    const closed = new Promise((r) => d.addEventListener("close", r, { once: true }));
    d.close();
    await closed;
    await said();
    expect(region(document.body, "polite").textContent).toBe("Saved");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("says a message still waiting when a modal dialog closes from the modal under it", async () => {
    installAnnouncer({ signal: life.signal });
    const outer = document.createElement("dialog");
    const inner = document.createElement("dialog");
    document.body.append(outer, inner);
    outer.showModal();
    inner.showModal();
    announce("Timing applied", "assertive");
    const closed = new Promise((r) => inner.addEventListener("close", r, { once: true }));
    inner.close();
    await closed;
    await said();
    expect(region(outer, "assertive").textContent).toBe("Timing applied");
    expect(region(inner, "assertive").textContent).toBe("");
    expect(region(document.body, "assertive").textContent).toBe("");
  });

  it("says a message whose pause ended as a modal dialog opens from that dialog", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    document.body.append(d);
    announce("3 subtitles found");
    busy(105);
    d.showModal();
    await said();
    expect(region(d, "polite").textContent).toBe("3 subtitles found");
    expect(region(document.body, "polite").textContent).toBe("");
  });

  it("says a message whose pause ended as its modal dialog closes from the page", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    document.body.append(d);
    const opened = new Promise((r) => d.addEventListener("toggle", r, { once: true }));
    d.showModal();
    await opened;
    announce("Saved");
    busy(105);
    d.close();
    await said();
    expect(region(document.body, "polite").textContent).toBe("Saved");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("says a message still waiting when a modal dialog opens and closes in one task from the page", async () => {
    installAnnouncer({ signal: life.signal });
    announce("3 subtitles found");
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    d.close();
    await said();
    expect(region(document.body, "polite").textContent).toBe("3 subtitles found");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("says a message still waiting when a dialog opens without a modal from where it waited", async () => {
    installAnnouncer({ signal: life.signal });
    announce("3 subtitles found");
    const d = document.createElement("dialog");
    document.body.append(d);
    d.show();
    await said();
    expect(region(document.body, "polite").textContent).toBe("3 subtitles found");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("says a message its show-modal button's click announced from the dialog that button opened", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    d.id = "loading";
    const open = document.createElement("button");
    open.textContent = "Open";
    open.setAttribute("commandfor", "loading");
    open.setAttribute("command", "show-modal");
    open.addEventListener("click", () => announce("Loading"));
    document.body.append(open, d);
    await userEvent.click(open);
    await said();
    expect(d.matches(":modal")).toBe(true);
    expect(region(d, "polite").textContent).toBe("Loading");
    expect(region(document.body, "polite").textContent).toBe("");
  });

  it("says a message its dialog form's submit announced from the page once the form closes it", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    const form = document.createElement("form");
    form.method = "dialog";
    const ok = document.createElement("button");
    ok.textContent = "OK";
    form.append(ok);
    form.addEventListener("submit", () => announce("Saved"));
    d.append(form);
    document.body.append(d);
    const opened = new Promise((r) => d.addEventListener("toggle", r, { once: true }));
    d.showModal();
    await opened;
    const closed = new Promise((r) => d.addEventListener("close", r, { once: true }));
    await userEvent.click(ok);
    await closed;
    await said();
    expect(region(document.body, "polite").textContent).toBe("Saved");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("keeps each source's latest words, says equal words once, and puts a replaced source last", async () => {
    installAnnouncer({ signal: life.signal });
    const saver = document.createElement("form");
    announce("Saved");
    announce("Saved", "polite", { from: saver });
    announce("Saving again", "polite", { from: saver });
    await said();
    expect(region(document.body, "polite").textContent).toBe("Saved. Saving again");
  });

  it("takes an explicit null or NaN as one source each time, unlike an omitted source", async () => {
    installAnnouncer({ signal: life.signal });
    announce("Row 1", "polite", { from: null });
    announce("Row 2", "polite", { from: null });
    announce("Page 1", "polite", { from: Number.NaN });
    announce("Page 2", "polite", { from: Number.NaN });
    await said();
    expect(region(document.body, "polite").textContent).toBe("Row 2. Page 2");
  });

  it("says a message from the modal opened last when sibling dialogs open in reverse order", async () => {
    installAnnouncer({ signal: life.signal });
    const a = document.createElement("dialog");
    const b = document.createElement("dialog");
    document.body.append(a, b);
    b.showModal();
    a.showModal();
    announce("Saved");
    await said();
    expect(region(a, "polite").textContent).toBe("Saved");
    expect(region(b, "polite").textContent).toBe("");
  });

  it("says a message from a dialog inside another, and from a sibling closed and opened again on top", async () => {
    installAnnouncer({ signal: life.signal });
    const outer = document.createElement("dialog");
    const inner = document.createElement("dialog");
    const after = document.createElement("dialog");
    outer.append(inner);
    document.body.append(outer, after);
    outer.showModal();
    inner.showModal();
    announce("Inner");
    await said();
    expect(region(inner, "polite").textContent).toBe("Inner");
    inner.close();
    after.showModal();
    outer.close();
    outer.showModal();
    announce("Outer again");
    await said();
    expect(region(outer, "polite").textContent).toBe("Outer again");
    expect(region(after, "polite").textContent).toBe("");
  });

  it("says a message waiting in a modal dialog removed in the pause from the page, with no call after", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    document.body.append(d);
    d.showModal();
    announce("Saved");
    await new Promise((r) => setTimeout(r, 20));
    d.remove();
    await new Promise((r) => setTimeout(r, 300));
    expect(region(document.body, "polite").textContent).toBe("Saved");
  });

  it("makes a removed polite region again, says the waiting message there, and the next one", async () => {
    installAnnouncer({ signal: life.signal });
    announce("Saved");
    await new Promise((r) => setTimeout(r, 20));
    region(document.body, "polite").remove();
    await new Promise((r) => setTimeout(r, 300));
    expect(region(document.body, "polite").textContent).toBe("Saved");
    region(document.body, "polite").remove();
    announce("Copied");
    await new Promise((r) => setTimeout(r, 300));
    expect(region(document.body, "polite").textContent).toBe("Copied");
  });

  it("says words a dialog's opening beforetoggle listener announced with those waiting, from that dialog", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    d.addEventListener("beforetoggle", (e) => {
      if (e.newState === "open") {
        announce("Loading");
      }
    });
    document.body.append(d);
    announce("Saving");
    d.showModal();
    await new Promise((r) => setTimeout(r, 300));
    expect(region(d, "polite").textContent).toBe("Saving. Loading");
    expect(region(document.body, "polite").textContent).toBe("");
  });

  it("says words a dialog's closing beforetoggle listener announced with those waiting, from the page", async () => {
    installAnnouncer({ signal: life.signal });
    const d = document.createElement("dialog");
    d.addEventListener("beforetoggle", (e) => {
      if (e.newState === "closed") {
        announce("Closing");
      }
    });
    document.body.append(d);
    const opened = new Promise((r) => d.addEventListener("toggle", r, { once: true }));
    d.showModal();
    await opened;
    announce("Saving");
    d.close();
    await new Promise((r) => setTimeout(r, 300));
    expect(region(document.body, "polite").textContent).toBe("Saving. Closing");
    expect(region(d, "polite").textContent).toBe("");
  });

  it("does nothing with no announcer and no open dialog, and removes its regions when its signal aborts", async () => {
    announce("Nobody hears this");
    await said();
    expect(document.querySelector("[data-cp-live-regions]")).toBeNull();
    installAnnouncer({ signal: life.signal });
    expect(document.querySelector("[data-cp-live-regions]")).not.toBeNull();
    life.abort();
    expect(document.querySelector("[data-cp-live-regions]")).toBeNull();
  });
});

describe("a live region in a second document", () => {
  it("drops the message still waiting for it and gives it back", () => {
    const { doc } = frame();
    const region = doc.createElement("div");
    doc.body.append(region);
    writeRegion(region, "Saved");
    expect(cancelRegion(region)).toBe("Saved");
  });
});
