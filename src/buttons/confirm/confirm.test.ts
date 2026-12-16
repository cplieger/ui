import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { rollText } from "../../core/roll/roll.js";
import { enhanceConfirm, type ConfirmOptions } from "./confirm.js";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Short timings, so a whole cycle runs in a test. */
const QUICK = { busyDelay: 20, busyMin: 60, hold: 80 } as const;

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
  return enhanceConfirm(b, { busy: "Saving…", done: "Saved", ...QUICK, ...more });
}

const words = (b: HTMLButtonElement) => rollText(b.querySelector(".cp-roll") as HTMLElement);

describe("enhanceConfirm", () => {
  it("shows busy while slow work runs, then done, then rest by itself", async () => {
    const b = button();
    const c = confirm(b);
    const work = Promise.withResolvers<undefined>();
    const finish = () => {
      work.resolve(undefined);
    };
    const run = c.run(() => work.promise);
    await sleep(40);
    expect(b.dataset["cpState"]).toBe("busy");
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(words(b)).toBe("Saving…");
    finish();
    await expect(run).resolves.toBe(true);
    expect(b.dataset["cpState"]).toBe("done");
    expect(b.hasAttribute("aria-busy")).toBe(false);
    expect(words(b)).toBe("Saved");
    await sleep(QUICK.hold + 20);
    expect(b.hasAttribute("data-cp-state")).toBe(false);
    expect(words(b)).toBe("Save changes");
  });

  it("goes straight to done when the work ends before the busy delay", async () => {
    const b = button();
    const seen: (string | null)[] = [];
    new MutationObserver(() => seen.push(b.getAttribute("aria-busy"))).observe(b, {
      attributes: true,
      attributeFilter: ["aria-busy"],
    });
    await confirm(b).run(() => Promise.resolve());
    await sleep(0);
    expect(seen).toEqual([]);
    expect(b.dataset["cpState"]).toBe("done");
  });

  it("keeps a busy state that showed for at least busyMin", async () => {
    // A faked clock: WebKit's performance.now() ticks in whole milliseconds,
    // so timing the states on the real one reads up to 2ms short.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const b = button();
    const run = confirm(b).run(() => sleep(30));
    await vi.advanceTimersByTimeAsync(QUICK.busyDelay);
    expect(b.dataset["cpState"]).toBe("busy");
    await vi.advanceTimersByTimeAsync(QUICK.busyMin - 1);
    expect(b.dataset["cpState"]).toBe("busy");
    await vi.advanceTimersByTimeAsync(1);
    expect(b.dataset["cpState"]).toBe("done");
    await expect(run).resolves.toBe(true);
  });

  it("ignores a second run while the work runs and never calls its work", async () => {
    const b = button();
    const c = confirm(b);
    const first = c.run(() => sleep(10));
    let called = false;
    await expect(
      c.run(() => {
        called = true;
        return Promise.resolve();
      }),
    ).resolves.toBe(false);
    await first;
    expect(called).toBe(false);
  });

  it("ends the done state and runs at once on a press during it, back to the words at rest", async () => {
    const b = button();
    const c = confirm(b, { hold: 5000 });
    await c.run(() => Promise.resolve());
    expect([b.dataset["cpState"], words(b)]).toEqual(["done", "Saved"]);
    let called = false;
    await expect(
      c.run(() => {
        called = true;
        return Promise.resolve();
      }),
    ).resolves.toBe(true);
    expect([called, b.dataset["cpState"]]).toEqual([true, "done"]);
    c.run(() => Promise.reject(new Error("refused"))).catch(() => undefined);
    await sleep(0);
    await expect.poll(() => words(b)).toBe("Save changes");
  });

  it("goes from busy straight back to rest with no done state when done is false", async () => {
    const b = button("Create");
    const states: (string | null)[] = [];
    new MutationObserver(() => states.push(b.getAttribute("data-cp-state"))).observe(b, {
      attributes: true,
      attributeFilter: ["data-cp-state"],
    });
    const c = confirm(b, { busy: "Creating…", done: false });
    const run = c.run(() => sleep(40));
    await expect(c.run(() => Promise.resolve())).resolves.toBe(false);
    await expect(run).resolves.toBe(true);
    expect(b.hasAttribute("data-cp-state")).toBe(false);
    expect(states).not.toContain("done");
    expect(states).toContain("busy");
  });

  it("tells the page each time it is back at rest", async () => {
    const b = button();
    let rests = 0;
    const c = confirm(b, { hold: 30, onRest: () => (rests += 1) });
    await c.run(() => Promise.resolve());
    expect(rests).toBe(0);
    await expect.poll(() => rests).toBe(1);
    await c.run(() => Promise.reject(new Error("no"))).catch(() => undefined);
    expect(rests).toBe(2);
  });

  it("returns to rest at once and passes the rejection through when the work fails", async () => {
    const b = button();
    const c = confirm(b);
    const boom = new Error("Sonarr did not answer");
    await expect(c.run(() => sleep(40).then(() => Promise.reject(boom)))).rejects.toBe(boom);
    expect(b.hasAttribute("data-cp-state")).toBe(false);
    expect(b.hasAttribute("aria-busy")).toBe(false);
    expect(words(b)).toBe("Save changes");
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
    await expect(
      c.run(() =>
        sleep(40).then(() => {
          c.setRest("Retry");
          throw new Error("refused");
        }),
      ),
    ).rejects.toThrow("refused");
    expect(b.hasAttribute("data-cp-state")).toBe(false);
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
    await sleep(QUICK.hold + 20);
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

  it("puts the button back at rest when its signal aborts mid-cycle", async () => {
    const life = new AbortController();
    const b = button();
    const c = confirm(b, { signal: life.signal });
    const run = c.run(() => sleep(200));
    await sleep(40);
    expect(b.dataset["cpState"]).toBe("busy");
    life.abort();
    expect(b.hasAttribute("data-cp-state")).toBe(false);
    expect(b.hasAttribute("aria-busy")).toBe(false);
    await expect(run, "never shows done once aborted").resolves.toBe(false);
    expect(b.hasAttribute("data-cp-state")).toBe(false);
    await expect(c.run(() => Promise.resolve())).resolves.toBe(false);
  });

  it("holds no busy state its signal ended once the work ends", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const life = new AbortController();
    const b = button();
    const work = Promise.withResolvers<undefined>();
    let ended = false;
    const run = confirm(b, { signal: life.signal })
      .run(() => work.promise)
      .finally(() => {
        ended = true;
      });
    await vi.advanceTimersByTimeAsync(QUICK.busyDelay);
    expect(b.dataset["cpState"]).toBe("busy");
    life.abort();
    work.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toBe(true);
    await expect(run).resolves.toBe(false);
  });

  it("ends its busyMin hold when its signal aborts during it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const life = new AbortController();
    const b = button();
    let ended = false;
    const run = confirm(b, { signal: life.signal })
      .run(() => sleep(30))
      .finally(() => {
        ended = true;
      });
    await vi.advanceTimersByTimeAsync(40);
    expect(b.dataset["cpState"]).toBe("busy");
    expect(ended).toBe(false);
    life.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toBe(true);
    await expect(run).resolves.toBe(false);
    expect(b.hasAttribute("data-cp-state")).toBe(false);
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
