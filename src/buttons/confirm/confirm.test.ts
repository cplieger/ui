import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { rollText } from "../../core/roll/roll.js";
import { enhanceConfirm, type ConfirmOptions } from "./confirm.js";

const { busyDelay, busyMin, successHold } = ASYNC_TIMING;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function button(words = "Save changes", parent: HTMLElement = document.body): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "cp-button";
  b.type = "button";
  const rest = document.createElement("span");
  rest.className = "cp-icon";
  const busy = document.createElement("span");
  busy.className = "cp-icon";
  busy.dataset["part"] = "busy";
  const done = document.createElement("span");
  done.className = "cp-icon";
  done.dataset["part"] = "done";
  const roll = document.createElement("span");
  roll.className = "cp-roll";
  // The stylesheet's window, inline, so the test needs no css/system.
  Object.assign(roll.style, {
    display: "inline-grid",
    gridTemplateColumns: "max-content",
    overflow: "hidden",
    blockSize: "1lh",
  });
  roll.textContent = words;
  b.append(rest, busy, done, roll);
  parent.append(b);
  return b;
}

function confirm(b: HTMLButtonElement, more: Partial<ConfirmOptions> = {}) {
  return enhanceConfirm(b, { busy: "Saving…", done: "Saved", ...more });
}

const words = (b: HTMLButtonElement) => rollText(b.querySelector(".cp-roll") as HTMLElement);
const status = (b: HTMLButtonElement) => b.getAttribute("data-async-status");

/** Reads each `data-async-status` the button has taken since, null at rest.
 *  Records come in batches, so each value is the next record's old value. */
function statuses(b: HTMLButtonElement): () => (string | null)[] {
  const olds: (string | null)[] = [];
  const seen = new MutationObserver((records) => {
    olds.push(...records.map((r) => r.oldValue));
  });
  seen.observe(b, { attributeFilter: ["data-async-status"], attributeOldValue: true });
  return () => {
    olds.push(...seen.takeRecords().map((r) => r.oldValue));
    return olds.length === 0 ? [] : [...olds.slice(1), status(b)];
  };
}

describe("enhanceConfirm", () => {
  // The amendment's own numbers, so a change to the shared timings fails here.
  it("is pending from the press, busy once the work has run 150ms, done 1600ms, then at rest", async () => {
    const b = button();
    const old: string[] = [];
    new MutationObserver((records) => {
      old.push(...records.map((r) => r.attributeName ?? ""));
    }).observe(b, { attributeFilter: ["data-cp-state"] });
    const c = confirm(b);
    const work = Promise.withResolvers<undefined>();
    const run = c.run(() => work.promise);
    expect([status(b), b.hasAttribute("aria-busy"), words(b)]).toEqual([
      "pending",
      false,
      "Save changes",
    ]);
    await tick(149);
    expect(status(b)).toBe("pending");
    await tick(1);
    expect([status(b), b.getAttribute("aria-busy"), words(b)]).toEqual(["busy", "true", "Saving…"]);
    work.resolve(undefined);
    await tick(399);
    expect(status(b)).toBe("busy");
    await tick(1);
    await expect(run).resolves.toBe(true);
    expect([status(b), b.hasAttribute("aria-busy"), words(b)]).toEqual(["success", false, "Saved"]);
    await tick(1599);
    expect(status(b)).toBe("success");
    await tick(1);
    expect([status(b), words(b)]).toEqual([null, "Save changes"]);
    expect(old, "writes no state of its own at any moment").toEqual([]);
  });

  it("stays enabled and keeps focus through every state", async () => {
    const b = button();
    b.focus();
    const c = confirm(b);
    const looks = () => [b.disabled, b.hasAttribute("aria-disabled"), document.activeElement === b];
    const run = c.run(() => sleep(busyDelay + 10));
    expect(looks()).toEqual([false, false, true]);
    await tick(busyDelay);
    expect([status(b), ...looks()]).toEqual(["busy", false, false, true]);
    await tick(busyMin);
    await run;
    expect([status(b), ...looks()]).toEqual(["success", false, false, true]);
    await tick(successHold);
    expect([status(b), ...looks()]).toEqual([null, false, false, true]);
  });

  it("goes straight to done, never busy, when the work ends before the busy delay", async () => {
    const b = button();
    const seen: (string | null)[] = [];
    new MutationObserver(() => seen.push(b.getAttribute("aria-busy"))).observe(b, {
      attributeFilter: ["aria-busy"],
    });
    const states = statuses(b);
    const run = confirm(b).run(() => sleep(busyDelay - 1));
    await tick(busyDelay);
    await expect(run).resolves.toBe(true);
    expect(seen).toEqual([]);
    expect(states()).toEqual(["pending", "success"]);
  });

  it("keeps a busy state that showed for at least 400ms", async () => {
    const b = button();
    const run = confirm(b).run(() => sleep(busyDelay + 30));
    await tick(busyDelay);
    expect(status(b)).toBe("busy");
    await tick(busyMin - 1);
    expect(status(b)).toBe("busy");
    await tick(1);
    expect(status(b)).toBe("success");
    await expect(run).resolves.toBe(true);
  });

  it("ignores a run while pending or busy and never calls its work", async () => {
    const b = button();
    const c = confirm(b);
    const first = c.run(() => sleep(busyDelay + 100));
    let called = 0;
    const again = () =>
      c.run(() => {
        called += 1;
        return Promise.resolve();
      });
    expect(status(b)).toBe("pending");
    await expect(again()).resolves.toBe(false);
    await tick(busyDelay);
    expect(status(b)).toBe("busy");
    await expect(again()).resolves.toBe(false);
    await tick(busyMin);
    await expect(first).resolves.toBe(true);
    expect(called).toBe(0);
  });

  it("ends the done state and runs at once on a press during it, back to the words at rest", async () => {
    const b = button();
    const c = confirm(b);
    await c.run(() => Promise.resolve());
    expect([status(b), words(b)]).toEqual(["success", "Saved"]);
    let called = false;
    const states = statuses(b);
    await expect(
      c.run(() => {
        called = true;
        return Promise.resolve();
      }),
    ).resolves.toBe(true);
    expect([called, status(b), words(b)]).toEqual([true, "success", "Saved"]);
    await tick();
    expect(states()).toEqual([null, "pending", "success"]);
    await expect(c.run(() => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
    await expect.poll(() => words(b)).toBe("Save changes");
  });

  it("goes from busy straight back to rest with no done state when done is false", async () => {
    const b = button("Create");
    const states = statuses(b);
    const c = confirm(b, { busy: "Creating…", done: false });
    const run = c.run(() => sleep(busyDelay + 10));
    await expect(c.run(() => Promise.resolve())).resolves.toBe(false);
    await tick(busyDelay + busyMin);
    await expect(run).resolves.toBe(true);
    expect(states()).toEqual(["pending", "busy", null]);
    expect(words(b)).toBe("Create");
  });

  it("tells the page each time it is back at rest, not when a press ends its done state", async () => {
    const b = button();
    let rests = 0;
    const c = confirm(b, { onRest: () => (rests += 1) });
    await c.run(() => Promise.resolve());
    await c.run(() => Promise.resolve());
    expect(rests).toBe(0);
    await tick(successHold);
    expect(rests).toBe(1);
    await c.run(() => Promise.reject(new Error("no"))).catch(() => undefined);
    expect(rests).toBe(2);
  });

  it.each([
    [
      "throws as it is called",
      (_ctl: AbortController): Promise<unknown> => {
        throw new Error("refused");
      },
    ],
    [
      "aborts the signal as it is called",
      (ctl: AbortController): Promise<unknown> => {
        ctl.abort();
        return Promise.resolve();
      },
    ],
  ])("rests and tells the page when a run pressed during the done state %s", async (_how, work) => {
    const b = button();
    const ctl = new AbortController();
    let rests = 0;
    const c = confirm(b, { onRest: () => (rests += 1), signal: ctl.signal });
    await c.run(() => Promise.resolve());
    expect([status(b), words(b)]).toEqual(["success", "Saved"]);
    await c.run(() => work(ctl)).catch(() => undefined);
    expect([status(b), rests]).toEqual([null, 1]);
    await expect.poll(() => words(b)).toBe("Save changes");
  });

  it("returns to rest at once and passes the rejection through when the work fails", async () => {
    const b = button();
    const c = confirm(b);
    const boom = new Error("Sonarr did not answer");
    const states = statuses(b);
    const run = c.run(() => sleep(busyDelay + 10).then(() => Promise.reject(boom)));
    const settled = expect(run).rejects.toBe(boom);
    await tick(busyDelay + 10);
    await settled;
    await tick();
    expect(states()).toEqual(["pending", "busy", null]);
    expect([b.hasAttribute("aria-busy"), words(b)]).toEqual([false, "Save changes"]);
    await expect(c.run(() => Promise.resolve())).resolves.toBe(true);
  });

  it("rests on words set during the run, and rolls to words set at rest", async () => {
    const b = button("Show older");
    const c = confirm(b, { busy: "Loading…", done: false });
    const states: (string | null)[] = [];
    new MutationObserver(() => states.push(words(b))).observe(b, {
      childList: true,
      subtree: true,
    });
    const run = c.run(() =>
      sleep(busyDelay + 10).then(() => {
        c.setRest("Retry");
        throw new Error("refused");
      }),
    );
    const settled = expect(run).rejects.toThrow("refused");
    await tick(busyDelay + 10);
    await settled;
    expect(status(b)).toBeNull();
    expect(words(b)).toBe("Retry");
    expect(states).not.toContain("Show older");
    c.setRest("Show 3 more");
    expect(words(b)).toBe("Show 3 more");
    await c.run(() => Promise.resolve());
    expect(words(b)).toBe("Show 3 more");
  });

  it("returns to the words on the button at the press, such as a count that changed", async () => {
    const b = button("Grab 2");
    const c = confirm(b, { busy: "Grabbing…", done: "Grabbed" });
    (b.querySelector(".cp-roll") as HTMLElement).textContent = "Grab 3";
    await c.run(() => Promise.resolve());
    await tick(successHold);
    expect(words(b)).toBe("Grab 3");
  });

  const faceTexts = (b: HTMLButtonElement) =>
    [...(b.querySelector(':scope > [data-part="faces"]')?.children ?? [])].map(
      (f) => (f as HTMLElement).dataset["words"],
    );

  for (const [where, cls, col] of [
    ["a split button", "cp-split", undefined],
    ["a table's actions cell", undefined, "actions"],
  ] as const) {
    it(`holds every state's face, hidden from the name, in ${where}`, () => {
      const box = document.createElement("div");
      if (cls !== undefined) {
        box.className = cls;
      }
      if (col !== undefined) {
        box.dataset["col"] = col;
      }
      document.body.append(box);
      const b = button("Grab", box);
      confirm(b, { busy: "Grabbing…", done: "Grabbed" });
      expect(b.dataset["cpConfirm"]).toBe("fixed");
      expect(faceTexts(b)).toEqual(["Grab", "Grabbing…", "Grabbed"]);
      const faces = b.querySelector(':scope > [data-part="faces"]') as HTMLElement;
      expect(faces.getAttribute("aria-hidden")).toBe("true");
      expect(faces.children[0]?.querySelector(".cp-icon")).not.toBeNull();
    });
  }

  it("copies each state's icon into its face with the icon's inline properties", () => {
    const b = button("Grab");
    const busy = b.querySelector('[data-part="busy"]') as HTMLElement;
    busy.style.setProperty("--cp-icon-image", 'url("/icons/spin.svg")');
    busy.style.setProperty("inline-size", "20px", "important");
    confirm(b, { width: "fixed", busy: "Grabbing…", done: "Grabbed" });
    const faces = b.querySelector(':scope > [data-part="faces"]') as HTMLElement;
    const copy = faces.children[1]?.querySelector(".cp-icon") as HTMLElement;
    expect(copy).not.toBe(busy);
    expect(copy.style.getPropertyValue("--cp-icon-image")).toBe('url("/icons/spin.svg")');
    expect(copy.style.getPropertyPriority("--cp-icon-image")).toBe("");
    expect(copy.style.getPropertyValue("inline-size")).toBe("20px");
    expect(copy.style.getPropertyPriority("inline-size")).toBe("important");
    expect(copy.style.length).toBe(2);
  });

  it("lays a fixed button's faces again for new rest words and for the words at a press", async () => {
    const b = button("Show more");
    const c = confirm(b, { width: "fixed", busy: "Loading…", done: false });
    expect(faceTexts(b)).toEqual(["Show more", "Loading…"]);
    c.setRest("Show the last 3");
    expect(faceTexts(b)).toEqual(["Show the last 3", "Loading…"]);
    (b.querySelector(".cp-roll") as HTMLElement).textContent = "Show all 12";
    await c.run(() => Promise.resolve());
    expect(faceTexts(b)).toEqual(["Show all 12", "Loading…"]);
  });

  it("keeps a fixed button's text to the words it shows", () => {
    const b = button(
      "Grab",
      Object.assign(document.createElement("div"), { className: "cp-split" }),
    );
    document.body.append(b.parentElement as HTMLElement);
    confirm(b, { busy: "Grabbing…", done: "Grabbed" });
    expect(b.textContent).toBe("Grab");
  });

  it("adds no faces to a gliding button", () => {
    const b = button();
    confirm(b);
    expect(b.querySelector('[data-part="faces"]')).toBeNull();
  });

  it("glides elsewhere, and takes the width mode it is given", () => {
    expect(button().dataset["cpConfirm"]).toBeUndefined();
    const b = button();
    confirm(b);
    expect(b.dataset["cpConfirm"]).toBe("glide");
    const f = button();
    confirm(f, { width: "fixed" });
    expect(f.dataset["cpConfirm"]).toBe("fixed");
  });

  it("puts the button back at rest when its signal aborts mid-cycle, and runs nothing after", async () => {
    const life = new AbortController();
    const b = button();
    const c = confirm(b, { signal: life.signal });
    const run = c.run(() => sleep(busyDelay + 200));
    await tick(busyDelay);
    expect(status(b)).toBe("busy");
    life.abort();
    expect([status(b), b.hasAttribute("aria-busy"), words(b)]).toEqual([
      null,
      false,
      "Save changes",
    ]);
    await tick(200);
    await expect(run, "resolves as its work did").resolves.toBe(true);
    expect(status(b), "never shows done once aborted").toBeNull();
    await expect(c.run(() => Promise.resolve())).resolves.toBe(false);
  });

  it("ends its busy hold at once when its signal aborts during it", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const life = new AbortController();
    const b = button();
    let ended = false;
    kept.push(
      confirm(b, { signal: life.signal })
        .run(() => sleep(busyDelay + 10))
        .finally(() => {
          ended = true;
        }),
    );
    await tick(busyDelay + 20);
    expect([status(b), ended]).toEqual(["busy", false]);
    life.abort();
    await tick();
    expect([status(b), ended]).toEqual([null, true]);
    await Promise.all(kept);
  });

  it("writes nothing under a signal that has already aborted", async () => {
    const b = button();
    const before = document.body.innerHTML;
    const c = confirm(b, { width: "fixed", signal: AbortSignal.abort() });
    c.setRest("Retry");
    expect(document.body.innerHTML).toBe(before);
    await expect(c.run(() => Promise.resolve())).resolves.toBe(false);
  });

  it("ends the first call on a second one on the same button, and holds one set of faces", async () => {
    const life = new AbortController();
    const b = button();
    let rested = "";
    const first = confirm(b, {
      width: "fixed",
      done: false,
      onRest: () => (rested += "a"),
      signal: life.signal,
    });
    const second = confirm(b, {
      width: "fixed",
      done: false,
      onRest: () => (rested += "b"),
      signal: life.signal,
    });
    expect(b.querySelectorAll('[data-part="faces"]')).toHaveLength(1);
    await expect(first.run(() => Promise.resolve())).resolves.toBe(false);
    await expect(second.run(() => Promise.resolve())).resolves.toBe(true);
    expect(rested).toBe("b");
    life.abort();
  });

  it("rests the first call's done state at a second call, and runs the second", async () => {
    const b = button();
    let rested = "";
    const first = confirm(b, { onRest: () => (rested += "a") });
    await expect(first.run(() => Promise.resolve())).resolves.toBe(true);
    expect(status(b)).toBe("success");
    const second = confirm(b, { onRest: () => (rested += "b") });
    expect([status(b), rested]).toEqual([null, "a"]);
    await expect(second.run(() => Promise.resolve())).resolves.toBe(true);
    expect(status(b)).toBe("success");
    await tick(successHold);
    expect([status(b), rested]).toEqual([null, "ab"]);
  });

  it("resolves a run under way that a second call ends as its work did, a success", async () => {
    const b = button();
    const run = confirm(b).run(() => sleep(busyDelay + 200));
    await tick(busyDelay);
    expect(status(b)).toBe("busy");
    confirm(b);
    expect(status(b)).toBeNull();
    await tick(200);
    await expect(run).resolves.toBe(true);
    expect(status(b), "never shows done once replaced").toBeNull();
  });

  it("rejects a run under way that a second call ends as its work did, a failure", async () => {
    const b = button();
    const lost = new Error("lost");
    const run = confirm(b).run(async () => {
      await sleep(busyDelay + 200);
      throw lost;
    });
    const settled = expect(run).rejects.toBe(lost);
    await tick(busyDelay);
    confirm(b);
    await tick(200);
    await settled;
    expect(status(b)).toBeNull();
  });

  it("takes back its faces and its width mark once its signal aborts", () => {
    const life = new AbortController();
    const b = button();
    confirm(b, { width: "fixed", signal: life.signal });
    life.abort();
    expect([b.querySelector('[data-part="faces"]'), b.hasAttribute("data-cp-confirm")]).toEqual([
      null,
      false,
    ]);
  });

  it("throws a TypeError without its words", () => {
    const b = document.createElement("button");
    expect(() => enhanceConfirm(b, { busy: "Saving…", done: "Saved" })).toThrow(TypeError);
  });
});

describe("the first paint, before the script", () => {
  let sheet: HTMLLinkElement;

  beforeAll(async () => {
    document.documentElement.classList.add("cp");
    sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../../../css/system.css", import.meta.url).href;
    const loaded = new Promise((resolve, reject) => {
      sheet.addEventListener("load", resolve, { once: true });
      sheet.addEventListener("error", reject, { once: true });
    });
    document.head.append(sheet);
    await loaded;
  });

  afterAll(() => {
    sheet.remove();
    document.documentElement.classList.remove("cp");
  });

  it("shows only a button's icon at rest, its busy and done parts hidden", () => {
    const b = document.createElement("button");
    b.className = "cp-button";
    b.type = "button";
    const icon = (name: string, part?: string) => {
      const s = document.createElement("span");
      s.className = "cp-icon";
      s.dataset["cpIcon"] = name;
      if (part !== undefined) {
        s.dataset["part"] = part;
      }
      return s;
    };
    const rest = icon("download");
    const busy = icon("spinner-arc", "busy");
    const done = icon("check", "done");
    b.append(rest, busy, done, "Grab");
    document.body.append(b);
    expect(getComputedStyle(rest).display).not.toBe("none");
    expect(getComputedStyle(busy).display).toBe("none");
    expect(getComputedStyle(done).display).toBe("none");
  });
});
