import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { attributeWrites } from "../../core/test-helpers/writes.js";

import { codec, defineRoutes, query, startRouter } from "@cplieger/reactive/router";
import type { Router } from "@cplieger/reactive/router";

import { closeDialog } from "../../overlays/dialog/dialog.js";
import { enhancePairs } from "../pairs/pairs.js";
import { enhanceTokens } from "../tokens/tokens.js";
import { type FreshValues, guardChanges, leavePage } from "./form.js";

let life = new AbortController();
let trace: Trace | undefined;

beforeEach(() => {
  trace = startTrace();
});

afterEach(() => {
  trace?.stop();
  trace = undefined;
  life.abort();
  life = new AbortController();
  for (const d of document.querySelectorAll("dialog")) {
    d.close();
  }
  document.body.replaceChildren();
});

function form(html: string): HTMLFormElement {
  const f = document.createElement("form");
  // A submit would reload the test page.
  f.addEventListener("submit", (e) => {
    e.preventDefault();
  });
  // Static test markup, never caller text.
  f.setHTMLUnsafe(html);
  document.body.append(f);
  return f;
}

const get = <T extends Element>(root: ParentNode, selector: string): T =>
  root.querySelector(selector) as T;

const question = (): HTMLDialogElement | null =>
  document.querySelector<HTMLDialogElement>('dialog[data-variant="confirm"]');

const buttons = (): string[] =>
  [...(question()?.querySelectorAll("button") ?? [])].map((b) => b.textContent);

const title = (): string | undefined => question()?.querySelector("h2")?.textContent;

// CI's WebKit has hung in answer() about once in 50 to 100 runs: the click
// returned, then the question's close never came. No stylesheet loads here,
// so a close takes milliseconds; the bound leaves room for a driver click of
// up to 2.5 s on a loaded host.
const HANG_MS = 8000;

const TRACED = [
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "click",
  "submit",
  "command",
  "cancel",
  "close",
  "keydown",
  "focusin",
  "focusout",
  "visibilitychange",
] as const;

const TRACE_MAX = 400;

const DIALOG = HTMLDialogElement.prototype;
const ORIGINAL = {
  close: DIALOG.close,
  requestClose: DIALOG.requestClose,
  showModal: DIALOG.showModal,
};

interface Trace {
  /** Notes that a click on `b` starts and forgets earlier presses: `atPointer` reads the last press since. */
  noteClick(b: Element): void;
  note(line: string): void;
  report(q: HTMLDialogElement): string;
  /** A second call does nothing. */
  stop(): void;
}

function startTrace(): Trace {
  const t0 = performance.now();
  const entries: { readonly line: string; readonly e?: Event }[] = [];
  const seen = new WeakMap<Element, number>();
  let dialogs = 0;
  let pointer: readonly [number, number] | undefined;
  const name = (n: unknown): string => {
    if (!(n instanceof Element)) {
      return String(n);
    }
    const id = n.id === "" ? "" : `#${n.id}`;
    const variant = n instanceof HTMLElement ? n.dataset["variant"] : undefined;
    const words = n instanceof HTMLButtonElement ? `:${n.textContent}` : "";
    const own = `${n.localName}${id}${variant === undefined ? "" : `[${variant}]`}${words}`;
    if (n instanceof HTMLDialogElement) {
      let order = seen.get(n);
      if (order === undefined) {
        dialogs += 1;
        order = dialogs;
        seen.set(n, order);
      }
      return `${own}@${String(order)}`;
    }
    const d = n.closest("dialog");
    return d === null ? own : `${own} in ${name(d)}`;
  };
  const push = (line: string, e?: Event): void => {
    const ms = String(Math.round(performance.now() - t0));
    entries.push(e === undefined ? { line: `${ms} ${line}` } : { line: `${ms} ${line}`, e });
    if (entries.length > TRACE_MAX) {
      entries.shift();
    }
  };
  const describeEvent = (e: Event): string => {
    let line = `${e.type} ${name(e.target)}`;
    if (e instanceof MouseEvent) {
      line += ` at ${String(Math.round(e.clientX))},${String(Math.round(e.clientY))}`;
      if (e.type === "pointerdown") {
        pointer = [e.clientX, e.clientY];
      }
    }
    if (e instanceof KeyboardEvent) {
      line += ` ${e.key}`;
    }
    if (e instanceof SubmitEvent) {
      line += ` by ${name(e.submitter)}`;
    }
    if (e.type === "command" && e instanceof CommandEvent) {
      line += ` ${e.command} from ${name(e.source)}`;
    }
    if (e.type === "visibilitychange") {
      line += ` ${document.visibilityState}`;
    }
    return line;
  };
  const off = new AbortController();
  for (const type of TRACED) {
    document.addEventListener(
      type,
      (e) => {
        push(describeEvent(e), e);
      },
      { capture: true, signal: off.signal },
    );
  }
  for (const type of ["focus", "blur"] as const) {
    window.addEventListener(
      type,
      (e) => {
        if (e.target === window) {
          push(`window ${type}`);
        }
      },
      { capture: true, signal: off.signal },
    );
  }
  const spies: { mockRestore(): void }[] = [];
  const stop = (): void => {
    off.abort();
    for (const spy of spies) {
      spy.mockRestore();
    }
    spies.length = 0;
  };
  try {
    spies.push(
      vi.spyOn(DIALOG, "close").mockImplementation(function (this: HTMLDialogElement, value) {
        push(`close(${value ?? ""}) ${name(this)} open=${String(this.open)}`);
        ORIGINAL.close.call(this, value);
      }),
    );
    spies.push(
      vi.spyOn(DIALOG, "requestClose").mockImplementation(function (
        this: HTMLDialogElement,
        value,
      ) {
        push(`requestClose(${value ?? ""}) ${name(this)} open=${String(this.open)}`);
        ORIGINAL.requestClose.call(this, value);
      }),
    );
    spies.push(
      vi.spyOn(DIALOG, "showModal").mockImplementation(function (this: HTMLDialogElement) {
        push(`showModal() ${name(this)}`);
        ORIGINAL.showModal.call(this);
      }),
    );
  } catch (e) {
    stop();
    throw e;
  }
  return {
    noteClick: (b) => {
      pointer = undefined;
      push(`click ${name(b)} starts`);
    },
    note: push,
    report: (q) =>
      JSON.stringify({
        trace: entries.map(({ line, e }) =>
          e?.defaultPrevented === true ? `${line} prevented` : line,
        ),
        question: {
          name: name(q),
          open: q.open,
          connected: q.isConnected,
          modal: q.matches(":modal"),
          returnValue: q.returnValue,
          animations: q.getAnimations({ subtree: true }).map((a) => a.playState),
        },
        dialogs: [...document.querySelectorAll("dialog")].map(
          (d) => `${name(d)} open=${String(d.open)} modal=${String(d.matches(":modal"))}`,
        ),
        active: name(document.activeElement),
        visibility: document.visibilityState,
        focus: document.hasFocus(),
        atPointer: pointer === undefined ? null : name(document.elementFromPoint(...pointer)),
      }),
    stop,
  };
}

// Waits for this question to go, not for none to be open: the next guard's
// question may open as it goes.
async function answer(words: string, deadline?: Promise<undefined>): Promise<void> {
  const q = question();
  if (q === null) {
    throw new Error(`no question open to answer "${words}"`);
  }
  const b = [...q.querySelectorAll("button")].find((x) => x.textContent === words);
  if (b === undefined) {
    throw new Error(`no "${words}" button in the open question`);
  }
  const t = trace;
  const done = new AbortController();
  let returned = false;
  let closed = false;
  // The question goes in its own close listener, which runs before this one.
  const gone = new Promise<void>((r) => {
    q.addEventListener(
      "close",
      () => {
        closed = true;
        r();
      },
      { once: true, signal: done.signal },
    );
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late =
    deadline ??
    new Promise<undefined>((r) => {
      timer = setTimeout(r, HANG_MS, undefined);
    });
  try {
    t?.noteClick(b);
    const clicked = userEvent.click(b).then(() => {
      returned = true;
      t?.note("click returned");
    });
    const first = await Promise.race([
      Promise.all([clicked, gone]),
      late.then((): "late" => "late"),
    ]);
    if (first === "late") {
      const state = `click ${returned ? "returned" : "pending"}, close ${closed ? "heard" : "pending"}`;
      throw new Error(`PROBE-HANG answering "${words}" (${state}): ${t?.report(q) ?? "{}"}`);
    }
  } finally {
    clearTimeout(timer);
    done.abort();
  }
  expect(q.isConnected).toBe(false);
}

describe("answer, this file's wait for a question to go", () => {
  interface Dump {
    readonly trace: readonly string[];
    readonly question: {
      readonly name: string;
      readonly open: boolean;
      readonly connected: boolean;
    };
    readonly atPointer: string | null;
  }

  const parse = (json: string): Dump => {
    const d = JSON.parse(json) as Dump;
    return { ...d, trace: d.trace.map((line) => line.replace(/^\d+ /, "")) };
  };

  const now = (q: HTMLDialogElement): Dump => parse(trace?.report(q) ?? "");

  function stay(): HTMLDialogElement {
    const q = document.createElement("dialog");
    q.dataset["variant"] = "confirm";
    // Static test markup, never caller text: a button that answers nothing.
    q.setHTMLUnsafe('<h2>Stay?</h2><button type="button">Stay</button>');
    document.body.append(q);
    return q;
  }

  it("waits until its deadline, then fails with what it waits for and the test's trace", async () => {
    const q = stay();
    q.showModal();
    const deadline = Promise.withResolvers<undefined>();
    let settled = false;
    const outcome = answer("Stay", deadline.promise).then(
      () => {
        settled = true;
      },
      (e: unknown) => {
        settled = true;
        return e;
      },
    );
    await expect.poll(() => now(q).trace, { timeout: 10_000 }).toContain("click returned");
    expect(settled).toBe(false);
    deadline.resolve(undefined);
    await new Promise((r) => setTimeout(r));
    expect(settled).toBe(true);
    const error = await outcome;
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toMatch(/^PROBE-HANG answering "Stay" \(click returned, close pending\): \{/);
    const report = parse(message.slice(message.indexOf("{")));
    const asked = report.question.name;
    expect(asked.startsWith("dialog[confirm]")).toBe(true);
    const at = (line: string): number => report.trace.indexOf(line);
    const press = report.trace.findIndex(
      (line) => line.startsWith(`click button:Stay in ${asked} at `) && /\d+,\d+$/.test(line),
    );
    expect(at(`showModal() ${asked}`)).toBeGreaterThanOrEqual(0);
    expect(at(`click button:Stay in ${asked} starts`)).toBeGreaterThan(at(`showModal() ${asked}`));
    expect(press).toBeGreaterThan(at(`click button:Stay in ${asked} starts`));
    expect(at("click returned")).toBeGreaterThan(press);
    expect(report.question).toEqual(expect.objectContaining({ open: true, connected: true }));
    expect(report.atPointer).toBe(`button:Stay in ${asked}`);
  });

  it("lists the window's own focus and blur, not an element's", () => {
    const q = stay();
    q.dispatchEvent(new FocusEvent("blur"));
    window.dispatchEvent(new FocusEvent("blur"));
    q.dispatchEvent(new FocusEvent("focus"));
    window.dispatchEvent(new FocusEvent("focus"));
    expect(now(q).trace.filter((line) => line.startsWith("window "))).toEqual([
      "window blur",
      "window focus",
    ]);
  });

  it("puts every dialog method back and hears nothing more once its trace stops", async () => {
    const q = stay();
    const before = now(q).trace;
    expect(vi.isMockFunction(DIALOG.close)).toBe(true);
    trace?.stop();
    expect([DIALOG.close, DIALOG.requestClose, DIALOG.showModal]).toEqual([
      ORIGINAL.close,
      ORIGINAL.requestClose,
      ORIGINAL.showModal,
    ]);
    const closing = new Promise((r) => {
      q.addEventListener("close", r, { once: true });
    });
    window.dispatchEvent(new FocusEvent("blur"));
    q.showModal();
    q.close();
    await closing;
    expect(now(q).trace).toEqual(before);
  });
});

const FIELDS =
  '<div class="cp-field"><label for="name">Name</label><input id="name" name="name" value="Tracker"></div>' +
  '<textarea name="notes">Kept</textarea>' +
  '<select name="every"><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option></select>' +
  '<select name="langs" multiple><option selected>en</option><option>fr</option></select>' +
  '<input type="checkbox" name="notify">' +
  '<fieldset><legend>Quality</legend><label><input type="radio" name="q" value="hd" checked>HD</label><label><input type="radio" name="q" value="uhd">4K</label></fieldset>' +
  '<input type="range" name="vol"><input type="color" name="tint"><input type="hidden" name="ref" value="7">' +
  '<input type="file" name="up"><input name="off" disabled value="x"><button type="button">Press</button>';

describe("guardChanges: what counts", () => {
  it("counts no change in a form as drawn, whatever a reset would clean or pick for itself", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    expect(guard.count).toBe(0);
    expect(guard.changes()).toEqual([]);
  });

  it("counts each changed field once, a radio group once by its checked radio, in page order", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, '[value="uhd"]').checked = true;
    get<HTMLInputElement>(f, "#name").value = "Tracker 4K";
    get<HTMLSelectElement>(f, '[name="every"]').value = "30";
    get<HTMLInputElement>(f, '[name="notify"]').checked = true;
    get<HTMLInputElement>(f, '[name="vol"]').value = "80";
    expect(guard.count).toBe(5);
    expect(guard.changes()).toEqual([
      get(f, "#name"),
      get(f, '[name="every"]'),
      get(f, '[name="notify"]'),
      get(f, '[value="uhd"]'),
      get(f, '[name="vol"]'),
    ]);
  });

  it("counts a text area, a multiple select and a colour as each holds a change of the person's", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLTextAreaElement>(f, "textarea").value = "Kept, and more";
    expect(guard.count).toBe(1);
    get<HTMLOptionElement>(f, '[name="langs"] option:last-child').selected = true;
    expect(guard.count).toBe(2);
    get<HTMLInputElement>(f, '[name="tint"]').value = "#ff0000";
    expect(guard.count).toBe(3);
  });

  it("tells the host each time what waits changes, not on every key into a field already changed", async () => {
    const f = form(FIELDS);
    const told: (readonly Element[])[] = [];
    guardChanges(f, { onChange: (c) => told.push(c), signal: life.signal });
    await userEvent.type(get(f, "#name"), "ab");
    expect(told).toEqual([[get(f, "#name")]]);
    await userEvent.click(get(f, '[name="notify"]'));
    expect(told.at(-1)).toEqual([get(f, "#name"), get(f, '[name="notify"]')]);
    expect(told).toHaveLength(2);
  });

  it("counts a field joined to the form from outside it, telling the host and holding the reload", async () => {
    const f = form("");
    f.id = "joined";
    const out = document.createElement("input");
    out.setAttribute("form", "joined");
    out.setAttribute("aria-label", "Outside");
    const pick = document.createElement("select");
    pick.setAttribute("form", "joined");
    pick.setAttribute("aria-label", "Every");
    pick.setHTMLUnsafe("<option>15</option><option>30</option>");
    document.body.append(out, pick);
    const told: (readonly Element[])[] = [];
    const guard = guardChanges(f, { onChange: (c) => told.push(c), signal: life.signal });
    const unload = (): boolean => {
      const e = new Event("beforeunload", { cancelable: true });
      dispatchEvent(e);
      return e.defaultPrevented;
    };
    await userEvent.type(out, "typed");
    expect(told).toEqual([[out]]);
    expect(unload()).toBe(true);
    await userEvent.selectOptions(pick, "30");
    expect(told.at(-1)).toEqual([out, pick]);
    guard.discard();
    expect([out.value, pick.value, told.at(-1), unload()]).toEqual(["", "15", [], false]);
  });

  it("hears a joined field in a form built before it is mounted", async () => {
    const f = document.createElement("form");
    f.id = "later";
    const told: (readonly Element[])[] = [];
    guardChanges(f, { onChange: (c) => told.push(c), signal: life.signal });
    const out = document.createElement("input");
    out.setAttribute("form", "later");
    out.setAttribute("aria-label", "Outside");
    document.body.append(f, out);
    await userEvent.type(out, "x");
    expect(told).toEqual([[out]]);
  });

  it("keeps focus in a chips field when a discard takes the chip that has it", async () => {
    const f = document.createElement("form");
    // Static test markup, never caller text.
    f.setHTMLUnsafe(
      '<div class="cp-tokens"><span class="cp-token" data-value="anime"><span>anime</span><button></button></span><input aria-label="Tags"></div>',
    );
    document.body.append(f);
    enhanceTokens(get(f, ".cp-tokens"), { name: "tags", signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    const input = get<HTMLInputElement>(f, ".cp-tokens > input");
    await userEvent.type(input, "4k{Enter}{Backspace}");
    expect(document.activeElement?.closest(".cp-token")).toBe(
      [...f.querySelectorAll(".cp-token")].at(-1),
    );
    guard.discard();
    expect(document.activeElement).toBe(input);
  });

  it("keeps focus in a rows field when a discard takes the row that has it", async () => {
    const f = document.createElement("form");
    // Static test markup, never caller text.
    f.setHTMLUnsafe(
      '<div class="cp-stack" id="maps"><ul class="cp-pairs"><li><input name="from" value="/tv" aria-label="From"><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div>',
    );
    document.body.append(f);
    enhancePairs(get(f, "#maps"), { signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    const add = get<HTMLButtonElement>(f, "[data-add-pair]");
    await userEvent.click(add);
    expect(document.activeElement?.closest("li")).toBe(get(f, "li:last-child"));
    guard.discard();
    expect(document.activeElement).toBe(add);
  });

  it("stops hearing a joined field once its guard ends", async () => {
    const f = form("");
    f.id = "ended";
    const out = document.createElement("input");
    out.setAttribute("form", "ended");
    out.setAttribute("aria-label", "Outside");
    document.body.append(out);
    const told: (readonly Element[])[] = [];
    const end = new AbortController();
    guardChanges(f, { onChange: (c) => told.push(c), signal: end.signal });
    end.abort();
    await userEvent.type(out, "x");
    expect(told).toEqual([]);
  });

  it("counts a file field while it holds files, and empties it on saved(), telling its list", () => {
    const f = form('<input type="file" name="up" aria-label="File">');
    const guard = guardChanges(f, { signal: life.signal });
    const up = get<HTMLInputElement>(f, "input");
    const files = new DataTransfer();
    files.items.add(new File(["1"], "subs.en.ass"));
    up.files = files.files;
    expect(guard.changes()).toEqual([up]);
    let told = 0;
    up.addEventListener("change", () => told++);
    guard.saved();
    expect([up.files.length, told, guard.count]).toEqual([0, 1, 0]);
    expect(guard.rebase({ up: "x" })).toBe(0);
  });

  it("throws for a form that already has a guard, and takes a new one once the first ends", () => {
    const f = form(FIELDS);
    const first = new AbortController();
    guardChanges(f, { signal: first.signal });
    expect(() => guardChanges(f)).toThrow(TypeError);
    first.abort();
    expect(() => guardChanges(f, { signal: life.signal })).not.toThrow();
  });
});

describe("guardChanges: saving and discarding", () => {
  it("makes each value its field's default on saved(), so a reset gives it back", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Renamed";
    get<HTMLSelectElement>(f, '[name="every"]').value = "30";
    get<HTMLInputElement>(f, '[value="uhd"]').checked = true;
    guard.saved();
    expect(guard.count).toBe(0);
    get<HTMLInputElement>(f, "#name").value = "Again";
    guard.discard();
    expect(get<HTMLInputElement>(f, "#name").value).toBe("Renamed");
    expect(get<HTMLSelectElement>(f, '[name="every"]').value).toBe("30");
    expect(get<HTMLInputElement>(f, '[value="uhd"]').checked).toBe(true);
    expect(guard.count).toBe(0);
  });

  it("takes the answer's values as defaults on saved(values), a field changed during the save still a change", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    const name = get<HTMLInputElement>(f, "#name");
    const every = get<HTMLSelectElement>(f, '[name="every"]');
    const notes = get<HTMLTextAreaElement>(f, '[name="notes"]');
    const notify = get<HTMLInputElement>(f, '[name="notify"]');
    name.value = "Tracker 4K";
    every.value = "30";
    notify.checked = true;
    // Typed while the save of the three above was busy.
    name.value = "Tracker 4K HDR";
    notes.value = "Kept, and more";
    // The person left the quality at HD; the answer holds 4K.
    guard.saved({ name: "Tracker 4K", every: "30", notes: "Kept", q: "uhd" });
    expect(guard.changes()).toEqual([name, notes, notify, get(f, '[value="hd"]')]);
    expect([name.value, every.value, notes.value]).toEqual([
      "Tracker 4K HDR",
      "30",
      "Kept, and more",
    ]);
    expect(f.querySelector("[data-cp-elsewhere]")).toBeNull();
    guard.discard();
    expect([name.value, every.value, notes.value, notify.checked]).toEqual([
      "Tracker 4K",
      "30",
      "Kept",
      false,
    ]);
    expect(get<HTMLInputElement>(f, '[value="uhd"]').checked).toBe(true);
    expect(guard.count).toBe(0);
  });

  it("throws for a value saved(values) cannot fit, before any field takes a new default", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Renamed";
    expect(() => guard.saved({ name: "Renamed", every: true })).toThrow(
      "saved: every needs a string",
    );
    expect(() => guard.saved([] as never)).toThrow(TypeError);
    expect(guard.changes()).toEqual([get(f, "#name")]);
  });

  it("takes a chips field's saved chips on saved(values), a chip added during the save still a change", async () => {
    const f = form('<div class="cp-tokens"><input aria-label="Tags"></div>');
    const tags = enhanceTokens(get(f, ".cp-tokens"), { name: "tags", signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.type(get(f, ".cp-tokens > input"), "anime{Enter}4k{Enter}");
    guard.saved({ tags: ["anime"] });
    expect(guard.changes()).toEqual([get(f, ".cp-tokens")]);
    guard.discard();
    expect(tags.values).toEqual(["anime"]);
    expect(guard.count).toBe(0);
  });

  it("counts again after a reset button, once the reset has run", async () => {
    const f = form(`${FIELDS}<button type="reset">Discard</button>`);
    const told: (readonly Element[])[] = [];
    const guard = guardChanges(f, { onChange: (c) => told.push(c), signal: life.signal });
    await userEvent.type(get(f, "#name"), "x");
    await userEvent.click(get(f, '[type="reset"]'));
    await expect.poll(() => told.at(-1)).toEqual([]);
    expect([guard.count, get<HTMLInputElement>(f, "#name").value]).toEqual([0, "Tracker"]);
  });

  it("counts a chips field's change, and puts its chips back on a discard", async () => {
    const f = form(
      '<div class="cp-tokens"><span class="cp-token" data-value="anime"><span>anime</span><button></button></span><input aria-label="Tags"></div>',
    );
    const tags = enhanceTokens(get(f, ".cp-tokens"), { name: "tags", signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.type(get(f, ".cp-tokens > input"), "4k{Enter}");
    expect(guard.changes()).toEqual([get(f, ".cp-tokens")]);
    guard.discard();
    expect(tags.values).toEqual(["anime"]);
    expect([...new FormData(f).getAll("tags")]).toEqual(["anime"]);
    expect(guard.count).toBe(0);
  });

  it("puts nothing back when a listener cancels the reset, and keeps the person on the form", async () => {
    const f = form(
      '<input name="name" value="Tracker" aria-label="Name"><div class="cp-tokens"><input aria-label="Tags"></div>',
    );
    const tags = enhanceTokens(get(f, ".cp-tokens"), { name: "tags", signal: life.signal });
    f.addEventListener(
      "reset",
      (e) => {
        e.preventDefault();
      },
      { signal: life.signal },
    );
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.type(get(f, ".cp-tokens > input"), "4k{Enter}");
    const name = get<HTMLInputElement>(f, '[name="name"]');
    name.value = "Mine";
    guard.discard();
    expect([name.value, tags.values, guard.count]).toEqual(["Mine", ["4k"], 2]);
    const go = guard.leave();
    await answer("Discard 2 changes");
    expect(await go).toBe(false);
    expect([name.value, tags.values, guard.count]).toEqual(["Mine", ["4k"], 2]);
  });

  it("counts a removed row of a rows field, and puts it back with its values on a discard", async () => {
    const f = form(
      '<div class="cp-stack" id="maps"><ul class="cp-pairs"><li><input name="from" value="/tv" aria-label="From"><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div>',
    );
    enhancePairs(get(f, "#maps"), { signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.click(get(f, "[data-remove-pair]"));
    expect(guard.changes()).toEqual([get(f, "#maps")]);
    guard.discard();
    expect([...new FormData(f).entries()]).toEqual([
      ["from", "/tv"],
      ["to", "/media/tv"],
    ]);
    expect(guard.count).toBe(0);
  });

  it("takes a field with no name as it stands on saved(values), since no answer names it", async () => {
    const f = form(
      '<input name="title" value="Shows" aria-label="Title"><div class="cp-stack" id="maps"><ul class="cp-pairs"><li><input value="/tv" aria-label="From"><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div><div class="cp-tokens"><input aria-label="Tags"></div>',
    );
    enhancePairs(get(f, "#maps"), { signal: life.signal });
    const tags = enhanceTokens(get(f, ".cp-tokens"), { signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.type(get(f, ".cp-tokens > input"), "anime{Enter}");
    await userEvent.click(get(f, "[data-add-pair]"));
    await userEvent.type(get(f, "#maps li:last-child input:not([name])"), "/films");
    expect(guard.count).toBe(2);
    guard.saved({ title: "Shows" });
    expect(guard.changes()).toEqual([get(f, "#maps")]);
    guard.saved({ title: "Shows", to: ["/media/tv", ""] });
    expect(guard.count).toBe(0);
    guard.discard();
    await expect.poll(() => tags.values).toEqual(["anime"]);
    expect([...f.querySelectorAll<HTMLInputElement>("#maps li input")].map((i) => i.value)).toEqual(
      ["/tv", "/media/tv", "/films", ""],
    );
    expect(guard.count).toBe(0);
  });

  it("leaves a pairs list whole on saved(values) that leaves out one of its named fields", async () => {
    const f = form(
      '<input name="title" value="Shows" aria-label="Title"><div class="cp-stack" id="maps"><ul class="cp-pairs"><li><input value="/tv" aria-label="From"><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li><li><input value="/anime" aria-label="From"><input name="to" value="/media/anime" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div>',
    );
    enhancePairs(get(f, "#maps"), { signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.click(get(f, "#maps li:last-child [data-remove-pair]"));
    guard.saved({ title: "Shows" });
    expect(guard.changes()).toEqual([get(f, "#maps")]);
    guard.discard();
    expect([...f.querySelectorAll<HTMLInputElement>("#maps li input")].map((i) => i.value)).toEqual(
      ["/tv", "/media/tv", "/anime", "/media/anime"],
    );
    expect(guard.count).toBe(0);
  });

  it("counts no change once saved(values) gives an emptied pairs list's fields as empty", async () => {
    const f = form(
      '<div class="cp-stack" id="maps"><ul class="cp-pairs"><li><input name="from" value="/tv" aria-label="From"><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div>',
    );
    enhancePairs(get(f, "#maps"), { signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.click(get(f, "#maps [data-remove-pair]"));
    expect(guard.count).toBe(1);
    guard.saved({ from: [], to: [] });
    expect(guard.count).toBe(0);
  });
});

describe("guardChanges: rebase", () => {
  const LATEST = {
    name: "Tracker (home)",
    notes: "Kept",
    every: "30",
    langs: ["en", "fr"],
    notify: true,
    q: "uhd",
  };

  it("takes the latest values into every field the person left, as values and defaults", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    expect(guard.rebase(LATEST)).toBe(0);
    expect([...new FormData(f).entries()].filter(([k]) => k !== "up" && k !== "ref")).toEqual([
      ["name", "Tracker (home)"],
      ["notes", "Kept"],
      ["every", "30"],
      ["langs", "en"],
      ["langs", "fr"],
      ["notify", "on"],
      ["q", "uhd"],
      ["vol", "50"],
      ["tint", "#000000"],
    ]);
    f.reset();
    expect(get<HTMLInputElement>(f, "#name").value).toBe("Tracker (home)");
    expect(guard.count).toBe(0);
  });

  it("keeps each change of the person's, counted from the latest values, and notes one made there too", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    const name = get<HTMLInputElement>(f, "#name");
    name.value = "Mine";
    get<HTMLTextAreaElement>(f, "textarea").value = "Mine too";
    expect(guard.rebase(LATEST)).toBe(2);
    expect([name.value, get<HTMLTextAreaElement>(f, "textarea").value]).toEqual([
      "Mine",
      "Mine too",
    ]);
    expect(get<HTMLSelectElement>(f, '[name="every"]').value).toBe("30");
    const note = get<HTMLElement>(f, "[data-cp-elsewhere]");
    expect(note.textContent).toBe("Saved elsewhere as Tracker (home)");
    expect(note.className).toBe("cp-help");
    expect(note.parentElement).toBe(get(f, ".cp-field"));
    expect(name.getAttribute("aria-describedby")).toBe(note.id);
    expect(f.querySelectorAll("[data-cp-elsewhere]")).toHaveLength(1);
    guard.discard();
    expect(name.value).toBe("Tracker (home)");
    expect(f.querySelector("[data-cp-elsewhere]")).toBeNull();
    expect(name.hasAttribute("aria-describedby")).toBe(false);
  });

  it("notes a choice made both here and there by the words the person reads", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, {
      words: { elsewhere: (v) => `Elsewhere: ${String(v)}` },
      signal: life.signal,
    });
    get<HTMLSelectElement>(f, '[name="every"]').value = "30";
    get<HTMLInputElement>(f, '[value="uhd"]').checked = true;
    guard.rebase({ every: "15", q: "hd" });
    expect(f.querySelector("[data-cp-elsewhere]")).toBeNull();
    guard.saved();
    get<HTMLSelectElement>(f, '[name="every"]').value = "15";
    get<HTMLInputElement>(f, '[value="hd"]').checked = true;
    guard.rebase({ every: "60", q: "" });
    expect([...f.querySelectorAll("[data-cp-elsewhere]")].map((n) => n.textContent)).toEqual([
      "Elsewhere: 1 hour",
      "Elsewhere: ",
    ]);
    guard.rebase({ q: "uhd" });
    expect(get(f, "fieldset [data-cp-elsewhere]").textContent).toBe("Elsewhere: 4K");
    expect(get<HTMLInputElement>(f, '[value="hd"]').checked).toBe(true);
    guard.saved();
    expect(f.querySelector("[data-cp-elsewhere]")).toBeNull();
  });

  it("names no password it was given, and says a value cleared there was cleared", () => {
    const f = form(
      '<div class="cp-setting"><div><label for="key">Key</label></div><input id="key" name="key" type="password" value="old"></div><input name="host" value="sonarr" aria-label="Host">',
    );
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#key").value = "mine";
    get<HTMLInputElement>(f, '[name="host"]').value = "radarr";
    guard.rebase({ key: "theirs", host: "" });
    const notes = [...f.querySelectorAll("[data-cp-elsewhere]")];
    expect(notes.map((n) => n.textContent)).toEqual(["Changed elsewhere", "Cleared elsewhere"]);
    expect(notes[0]?.parentElement).toBe(get(f, ".cp-setting > div"));
  });

  it("keeps a chips field's own change and takes the latest chips into one the person left", async () => {
    const f = form(
      '<div class="cp-tokens" id="a"><input aria-label="A"></div><div class="cp-tokens" id="b"><input aria-label="B"></div>',
    );
    const a = enhanceTokens(get(f, "#a"), { name: "a", signal: life.signal });
    const b = enhanceTokens(get(f, "#b"), { name: "b", signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    await userEvent.type(get(f, "#a input"), "mine{Enter}");
    expect(guard.rebase({ a: ["theirs"], b: ["new"] })).toBe(1);
    expect([a.values, b.values]).toEqual([["mine"], ["new"]]);
    expect(get(f, "[data-cp-elsewhere]").textContent).toBe("Saved elsewhere as theirs");
    guard.discard();
    expect(a.values).toEqual(["theirs"]);
  });

  it("throws for a value that does not fit its field, changing nothing, and leaves names it lacks alone", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    for (const bad of [{ name: "x", every: true }, { q: ["hd"] }, { langs: "en" }, { notify: 1 }]) {
      expect(() => guard.rebase(bad as never)).toThrow(TypeError);
    }
    expect(get<HTMLInputElement>(f, "#name").value).toBe("Tracker");
    expect(() => guard.rebase([] as never)).toThrow(TypeError);
    expect(guard.rebase({ missing: "x" })).toBe(0);
  });

  const FIT =
    '<select name="every" aria-label="Every"><option value="15">15</option><option value="30" selected>30</option></select>' +
    '<select name="langs" multiple aria-label="Languages"><option selected>en</option><option>fr</option></select>' +
    '<label><input type="radio" name="q" value="hd" checked>HD</label><label><input type="radio" name="q" value="uhd">4K</label>' +
    '<input type="checkbox" name="tags" value="anime" checked aria-label="anime"><input type="checkbox" name="tags" value="4k" aria-label="4k">' +
    '<input type="number" name="n" value="5" aria-label="N"><input type="range" name="vol" aria-label="Volume">' +
    '<input name="path" value="/a" aria-label="A"><input name="path" value="/b" aria-label="B">' +
    '<input type="color" name="tint" aria-label="Tint">';

  it.each(["rebase", "saved"] as const)(
    "refuses on %s a value its field would not hold as given, changing nothing",
    (verb) => {
      const f = form(FIT);
      const guard = guardChanges(f, { signal: life.signal });
      const drawn = [...new FormData(f).entries()];
      const cases: [FreshValues, string][] = [
        [{ n: "6", every: "45" }, "every needs the value of one of its options"],
        [{ langs: ["en", "de"] }, "langs needs the values of its options"],
        [{ q: "sd" }, 'q needs the value of one of its radios, or "" for none'],
        [{ tags: ["anime", "8k"] }, "tags needs the values of its boxes"],
        [{ n: "abc" }, "n needs a value a number field holds"],
        [{ vol: "200" }, "vol needs a value a range field holds"],
        [{ vol: "50.5" }, "vol needs a value a range field holds"],
        [{ vol: "" }, "vol needs a value a range field holds"],
        [{ path: ["/a\n/c", "/b"] }, "path needs a value a text field holds"],
        [{ path: ["/a", "/b", "/c"] }, "path needs at most 2 values, one for each field"],
      ];
      for (const [bad, why] of cases) {
        expect(() => guard[verb](bad)).toThrow(`${verb}: ${why}`);
      }
      expect([...new FormData(f).entries()]).toEqual(drawn);
      f.reset();
      expect([...new FormData(f).entries()]).toEqual(drawn);
      expect(guard.count).toBe(0);
    },
  );

  it("takes a value its field spells another way, and no radio for a group given nothing", () => {
    const f = form(FIT);
    const guard = guardChanges(f, { signal: life.signal });
    expect(guard.rebase({ tint: "#FF8800", vol: "80", n: "1e3", q: "" })).toBe(0);
    expect(
      ["tint", "vol", "n"].map((n) => get<HTMLInputElement>(f, `[name="${n}"]`).value),
    ).toEqual(["#ff8800", "80", "1e3"]);
    expect(f.querySelector("[name='q']:checked")).toBeNull();
    expect(guard.rebase({ n: "" })).toBe(0);
    expect(get<HTMLInputElement>(f, '[name="n"]').value).toBe("");
    expect(guard.count).toBe(0);
  });

  it.each(["rebase", "saved"] as const)(
    "refuses on %s more chips than a chips field takes, or one twice, changing nothing",
    (verb) => {
      const f = form(
        '<div class="cp-tokens"><span class="cp-token" data-value="anime"><span>anime</span><button></button></span><input aria-label="Tags"></div>',
      );
      const tags = enhanceTokens(get(f, ".cp-tokens"), {
        name: "tags",
        max: 2,
        signal: life.signal,
      });
      const guard = guardChanges(f, { signal: life.signal });
      expect(() => guard[verb]({ tags: ["anime", "4k", "hdr"] })).toThrow(
        `${verb}: tags needs at most 2 values`,
      );
      expect(() => guard[verb]({ tags: ["anime", "Anime"] })).toThrow(
        `${verb}: tags needs each value once`,
      );
      expect([tags.values, guard.count]).toEqual([["anime"], 0]);
      guard[verb]({ tags: ["anime", "4k"] });
      expect(verb === "rebase" ? tags.values : guard.changes()).toEqual(
        verb === "rebase" ? ["anime", "4k"] : [get(f, ".cp-tokens")],
      );
    },
  );

  it("refuses a rows field's value that its row's field would not hold, changing nothing", () => {
    const f = form(
      '<div class="cp-stack" id="maps"><ul class="cp-pairs"><li><select name="kind" aria-label="Kind"><option>tv</option><option>movies</option></select><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div>',
    );
    enhancePairs(get(f, "#maps"), { signal: life.signal });
    const guard = guardChanges(f, { signal: life.signal });
    expect(() =>
      guard.rebase({ kind: ["tv", "anime"], to: ["/media/tv", "/media/anime"] }),
    ).toThrow("rebase: kind needs a value its field holds");
    expect([...new FormData(f).entries()]).toEqual([
      ["kind", "tv"],
      ["to", "/media/tv"],
    ]);
    expect(guard.rebase({ kind: ["tv", "movies"], to: ["/media/tv", "/media/films"] })).toBe(0);
    expect([...new FormData(f).entries()]).toEqual([
      ["kind", "tv"],
      ["to", "/media/tv"],
      ["kind", "movies"],
      ["to", "/media/films"],
    ]);
  });
});

describe("guardChanges: the question", () => {
  it("lets the person go without a question while nothing waits", async () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    expect(await guard.leave()).toBe(true);
    expect(question()).toBeNull();
  });

  it("asks in its words, keeps the changes on keep and discards them on the answer", async () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, {
      words: {
        question: "Leave without saving?",
        detail: "Your changes here are not saved.",
        keep: "Stay",
        discard: (n) => `Drop ${String(n)}`,
      },
      signal: life.signal,
    });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    get<HTMLInputElement>(f, '[name="notify"]').checked = true;
    const stay = guard.leave();
    expect(question()?.querySelector("h2")?.textContent).toBe("Leave without saving?");
    expect(question()?.querySelector("p")?.textContent).toBe("Your changes here are not saved.");
    expect(buttons()).toEqual(["Stay", "Drop 2"]);
    expect(document.activeElement?.textContent).toBe("Stay");
    await answer("Stay");
    expect(await stay).toBe(false);
    expect(guard.count).toBe(2);
    const go = guard.leave();
    await answer("Drop 2");
    expect(await go).toBe(true);
    expect(guard.count).toBe(0);
  });

  it("asks its default question, the answer in the danger tone", async () => {
    const kept: PromiseLike<unknown>[] = [];
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    kept.push(guard.leave());
    expect(question()?.querySelector("h2")?.textContent).toBe("Discard your changes?");
    expect(buttons()).toEqual(["Keep editing", "Discard 1 change"]);
    expect(question()?.querySelector('[data-tone="danger"]')?.textContent).toBe("Discard 1 change");
    await answer("Keep editing");
    await Promise.all(kept);
  });
});

describe("guardChanges: leaving the page", () => {
  function route(): { link: HTMLAnchorElement; seen: string[] } {
    const seen: string[] = [];
    const link = document.createElement("a");
    link.href = "/elsewhere?tab=2";
    link.textContent = "Connections";
    document.body.append(link);
    // The page's router: it takes every press, so the test page never leaves.
    document.addEventListener(
      "click",
      (e) => {
        const a = e.target instanceof Element ? e.target.closest("a") : null;
        if (a !== null && !e.defaultPrevented) {
          e.preventDefault();
          seen.push(a.getAttribute("href") ?? "");
        }
      },
      { signal: life.signal },
    );
    // A middle press opens a tab from its auxclick.
    document.addEventListener(
      "auxclick",
      (e) => {
        e.preventDefault();
      },
      { signal: life.signal },
    );
    return { link, seen };
  }

  it("stops a press on a link that leaves before the router sees it, and presses it again on the answer", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    await userEvent.click(link);
    expect(seen).toEqual([]);
    await answer("Keep editing");
    expect(seen).toEqual([]);
    expect(guard.count).toBe(1);
    await userEvent.click(link);
    await answer("Discard 1 change");
    expect(seen).toEqual(["/elsewhere?tab=2"]);
    expect(guard.count).toBe(0);
  });

  it("asks nothing for a jump on the page, a press with a modifier, or a new tab", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    link.href = "#part";
    await userEvent.click(link);
    link.href = "/elsewhere";
    link.target = "_blank";
    await userEvent.click(link);
    link.removeAttribute("target");
    link.download = "a.txt";
    await userEvent.click(link);
    link.removeAttribute("download");
    for (const key of ["Control", "Shift"]) {
      await userEvent.keyboard(`{${key}>}`);
      await userEvent.click(link);
      await userEvent.keyboard(`{/${key}}`);
    }
    await userEvent.click(link, { button: "middle" });
    expect(question()).toBeNull();
    expect(seen).toEqual(["#part", "/elsewhere", "/elsewhere", "/elsewhere", "/elsewhere"]);
  });

  it("asks for this page's address without a fragment from one with it, and nothing for a bare #", async () => {
    const was = location.href;
    const page = location.pathname + location.search;
    history.replaceState(history.state, "", `${page}#audio`);
    try {
      const f = form(FIELDS);
      const { link, seen } = route();
      const guard = guardChanges(f, { signal: life.signal });
      get<HTMLInputElement>(f, "#name").value = "Mine";
      link.href = page;
      await userEvent.click(link);
      expect([title(), seen]).toEqual(["Discard your changes?", []]);
      await answer("Keep editing");
      link.setAttribute("href", "#");
      await userEvent.click(link);
      expect([question(), seen, guard.count]).toEqual([null, ["#"], 1]);
    } finally {
      history.replaceState(history.state, "", was);
    }
  });

  it("asks nothing for a link the page's <base target> opens in another tab, and asks for target=_SELF", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    const base = document.createElement("base");
    base.target = "_blank";
    document.head.append(base);
    try {
      await userEvent.click(link);
      expect([question(), seen]).toEqual([null, ["/elsewhere?tab=2"]]);
      link.setAttribute("target", "_SELF");
      await userEvent.click(link);
      expect([title(), guard.count]).toEqual(["Discard your changes?", 1]);
      await answer("Keep editing");
    } finally {
      base.remove();
    }
  });

  it("asks for a link whose target is this window: an inherited <base target=_top>, _parent, or the window's own name", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    const base = document.createElement("base");
    base.target = "_top";
    document.head.append(base);
    const name = window.name;
    window.name = "cp-main";
    try {
      for (const target of [null, "_PARENT", "cp-main"]) {
        if (target !== null) {
          link.setAttribute("target", target);
        }
        await userEvent.click(link);
        expect(title()).toBe("Discard your changes?");
        await answer("Keep editing");
      }
      for (const target of ["_blank", "CP-MAIN"]) {
        link.setAttribute("target", target);
        await userEvent.click(link);
      }
      expect([question(), seen]).toEqual([null, ["/elsewhere?tab=2", "/elsewhere?tab=2"]]);
    } finally {
      window.name = name;
      base.remove();
    }
  });

  it("asks nothing once its signal ends", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    const end = new AbortController();
    guardChanges(f, { signal: end.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    end.abort();
    await userEvent.click(link);
    expect([question(), seen]).toEqual([null, ["/elsewhere?tab=2"]]);
  });

  it("leaves a press to a running router that marks the page, and asks again once the mark goes", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    document.documentElement.setAttribute("data-router-links", "");
    try {
      await userEvent.click(link);
      expect([question(), seen, guard.count]).toEqual([null, ["/elsewhere?tab=2"], 1]);
    } finally {
      document.documentElement.removeAttribute("data-router-links");
    }
    await userEvent.click(link);
    expect([title(), seen]).toEqual(["Discard your changes?", ["/elsewhere?tab=2"]]);
    await answer("Keep editing");
  });

  it("lets a link to an address the guard's page keeps reach the router, and asks for one that leaves it", async () => {
    const f = form(FIELDS);
    const { link, seen } = route();
    const guard = guardChanges(f, {
      within: (to) => to.pathname === "/settings" || to.pathname.startsWith("/settings/"),
      signal: life.signal,
    });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    link.href = "/settings/languages";
    await userEvent.click(link);
    link.href = "/settings";
    await userEvent.click(link);
    expect([question(), seen, guard.count]).toEqual([
      null,
      ["/settings/languages", "/settings"],
      1,
    ]);
    link.href = "/settings-archive";
    await userEvent.click(link);
    expect([title(), seen]).toEqual([
      "Discard your changes?",
      ["/settings/languages", "/settings"],
    ]);
    await answer("Keep editing");
    expect(guard.count).toBe(1);
  });

  it("asks each guard in turn and discards none when a later one keeps its changes", async () => {
    const a = form(FIELDS);
    const b = form('<input name="note" aria-label="Note">');
    const { link, seen } = route();
    const ga = guardChanges(a, { words: { question: "Leave the tracker?" }, signal: life.signal });
    const gb = guardChanges(b, { words: { question: "Leave the note?" }, signal: life.signal });
    get<HTMLInputElement>(a, "#name").value = "Mine";
    get<HTMLInputElement>(b, "input").value = "Typed";
    await userEvent.click(link);
    expect(title()).toBe("Leave the tracker?");
    await answer("Discard 1 change");
    expect(title()).toBe("Leave the note?");
    await answer("Keep editing");
    expect([seen, ga.count, gb.count, get<HTMLInputElement>(a, "#name").value]).toEqual([
      [],
      1,
      1,
      "Mine",
    ]);
    await userEvent.click(link);
    await answer("Discard 1 change");
    await answer("Discard 1 change");
    expect([seen, ga.count, gb.count]).toEqual([["/elsewhere?tab=2"], 0, 0]);
  });

  it("asks every guard for a router's Back, and none whose page keeps the address", async () => {
    const a = form(FIELDS);
    const b = form('<input name="note" aria-label="Note">');
    const ga = guardChanges(a, {
      within: (to) => to.pathname.startsWith("/settings/"),
      signal: life.signal,
    });
    const gb = guardChanges(b, { words: { question: "Leave the note?" }, signal: life.signal });
    get<HTMLInputElement>(a, "#name").value = "Mine";
    expect(await leavePage("/settings/languages")).toBe(true);
    expect([question(), ga.count]).toEqual([null, 1]);
    get<HTMLInputElement>(b, "input").value = "Typed";
    const stay = leavePage(new URL("/settings/languages", location.href));
    expect(title()).toBe("Leave the note?");
    await answer("Keep editing");
    expect([await stay, ga.count, gb.count]).toEqual([false, 1, 1]);
    const go = leavePage();
    expect(title()).toBe("Discard your changes?");
    await answer("Discard 1 change");
    expect(title()).toBe("Leave the note?");
    await answer("Discard 1 change");
    expect([await go, ga.count, gb.count]).toEqual([true, 0, 0]);
  });

  it("asks no later guard once one is refused, discarding nothing", async () => {
    const a = form(FIELDS);
    const b = form('<input name="note" aria-label="Note">');
    const ga = guardChanges(a, { signal: life.signal });
    const gb = guardChanges(b, { words: { question: "Leave the note?" }, signal: life.signal });
    get<HTMLInputElement>(a, "#name").value = "Mine";
    get<HTMLInputElement>(b, "input").value = "Typed";
    const go = leavePage();
    expect(title()).toBe("Discard your changes?");
    await answer("Keep editing");
    expect(question()).toBeNull();
    expect([await go, ga.count, gb.count]).toEqual([false, 1, 1]);
  });

  it("discards nothing before what has to work first has worked", async () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    for (const [works, left] of [
      [false, 1],
      [true, 0],
    ] as const) {
      const counts: number[] = [];
      const go = leavePage("/elsewhere", undefined, () => {
        counts.push(guard.count);
        return Promise.resolve(works);
      });
      await answer("Discard 1 change");
      expect([await go, guard.count]).toEqual([works, left]);
      expect(counts).toEqual([1]);
    }
    // With nothing to ask about it runs as well.
    expect(await leavePage("/elsewhere", undefined, () => Promise.resolve(false))).toBe(false);
  });

  it("takes its question down and discards nothing once the caller's signal ends", async () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    const move = new AbortController();
    const go = leavePage("/elsewhere", move.signal);
    expect(title()).toBe("Discard your changes?");
    move.abort();
    await vi.waitFor(() => {
      expect(question()).toBeNull();
    });
    expect([await go, guard.count]).toEqual([false, 1]);
  });

  it("holds the browser's own prompt for a reload only while a change waits", () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    const unload = (): boolean => {
      const e = new Event("beforeunload", { cancelable: true });
      dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(unload()).toBe(false);
    get<HTMLInputElement>(f, "#name").value = "Mine";
    guard.update();
    expect(unload()).toBe(true);
    guard.discard();
    expect(unload()).toBe(false);
  });
});

describe("guardChanges: in a dialog", () => {
  function dialog(into: ParentNode = document.body): {
    d: HTMLDialogElement;
    f: HTMLFormElement;
    close: HTMLButtonElement;
  } {
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.id = "msg";
    d.setAttribute("data-keep-typed", "");
    // A box well inside the window, so a press at its corner is outside it.
    Object.assign(d.style, { inlineSize: "300px", blockSize: "200px", padding: "0" });
    const f = document.createElement("form");
    f.method = "dialog";
    // Static test markup, never caller text. Once a test has sent "Hello",
    // Firefox offers it from its form history, and its open list takes the
    // next Escape before the page sees it.
    f.setHTMLUnsafe(
      '<input id="subject" name="subject" aria-label="Subject" autocomplete="off"><button type="button" commandfor="msg" command="close">Cancel</button><button type="submit" value="sent">Send</button>',
    );
    d.append(f);
    into.append(d);
    return { d, f, close: get(f, "[command]") };
  }
  const asked = (): number => document.querySelectorAll('dialog[data-variant="confirm"]').length;
  const closing = (d: HTMLDialogElement): Promise<boolean> =>
    new Promise((r) => {
      d.addEventListener("close", () => r(d.open), { once: true });
    });
  const words = { question: "Discard this message?", discard: "Discard", keep: "Keep writing" };

  it("asks on Escape while a change waits, stays on keep, and closes and discards on the answer", async () => {
    const { d, f } = dialog();
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    await userEvent.type(get(f, "#subject"), "Hello");
    await userEvent.keyboard("{Escape}");
    expect(question()?.querySelector("h2")?.textContent).toBe("Discard this message?");
    expect(buttons()).toEqual(["Keep writing", "Discard"]);
    await answer("Keep writing");
    expect(d.open).toBe(true);
    expect(get<HTMLInputElement>(f, "#subject").value).toBe("Hello");
    await userEvent.keyboard("{Escape}");
    const shut = closing(d);
    await answer("Discard");
    expect(await shut).toBe(false);
    await expect.poll(() => get<HTMLInputElement>(f, "#subject").value).toBe("");
  });

  it("asks on a close command and a close request, and closes at once with nothing typed", async () => {
    const { d, f, close } = dialog();
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    get<HTMLInputElement>(f, "#subject").value = "Hello";
    await userEvent.click(close);
    expect(buttons()).toEqual(["Keep writing", "Discard"]);
    await answer("Keep writing");
    d.requestClose();
    expect(buttons()).toEqual(["Keep writing", "Discard"]);
    await answer("Keep writing");
    expect(d.open).toBe(true);
    get<HTMLInputElement>(f, "#subject").value = "";
    const shut = closing(d);
    await userEvent.click(close);
    expect(await shut).toBe(false);
    expect(question()).toBeNull();
  });

  it("asks first on a close command to a dialog marked data-cp-own-close, then leaves the close to its cancel listener", async () => {
    const { d, f, close } = dialog();
    d.setAttribute("data-cp-own-close", "");
    let asked = 0;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      asked += 1;
      closeDialog(d, "route");
    });
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    get<HTMLInputElement>(f, "#subject").value = "Hello";
    await userEvent.click(close);
    expect([title(), asked]).toEqual(["Discard this message?", 0]);
    const shut = closing(d);
    await answer("Discard");
    expect(await shut).toBe(false);
    expect([asked, d.returnValue]).toEqual([1, "route"]);
  });

  it("takes its question down, sending no close request, when a dialog marked data-cp-own-close closes while it shows", async () => {
    const { d, f, close } = dialog();
    d.setAttribute("data-cp-own-close", "");
    let asked = 0;
    d.addEventListener("cancel", () => {
      asked += 1;
    });
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    const subject = get<HTMLInputElement>(f, "#subject");
    subject.value = "Hello";
    await userEvent.click(close);
    const q = question();
    expect(title()).toBe("Discard this message?");
    const shut = closing(d);
    closeDialog(d, "route");
    expect(await shut).toBe(false);
    await expect.poll(() => q?.isConnected).toBe(false);
    expect([asked, d.returnValue, subject.value]).toEqual([0, "route", "Hello"]);
  });

  it("asks afresh on Escape in a reopened dialog whose earlier opening left its question open", async () => {
    const { d, f } = dialog();
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    const subject = get<HTMLInputElement>(f, "#subject");
    await userEvent.type(subject, "Hello");
    await userEvent.keyboard("{Escape}");
    const first = question();
    expect(first?.open).toBe(true);
    d.close();
    d.showModal();
    subject.value = "Second";
    subject.dispatchEvent(new Event("input", { bubbles: true }));
    d.focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question() !== null && question() !== first).toBe(true);
    expect([first?.isConnected, title()]).toEqual([false, "Discard this message?"]);
    await answer("Keep writing");
    expect([d.open, subject.value]).toEqual([true, "Second"]);
  });

  it("asks afresh on Escape in a reopened dialog whose earlier question a leave opened", async () => {
    const { d, f } = dialog();
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    const subject = get<HTMLInputElement>(f, "#subject");
    await userEvent.type(subject, "Hello");
    const leaving = leavePage("/elsewhere");
    const first = question();
    expect(first?.open).toBe(true);
    // The question sits above the dialog, so a script's close request joins it.
    d.requestClose();
    expect(question()).toBe(first);
    d.close();
    d.showModal();
    subject.value = "Second";
    subject.dispatchEvent(new Event("input", { bubbles: true }));
    d.focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question() !== null && question() !== first).toBe(true);
    expect([first?.isConnected, title()]).toEqual([false, "Discard this message?"]);
    await answer("Keep writing");
    expect([d.open, subject.value, await leaving]).toEqual([true, "Second", false]);
  });

  it("asks afresh on Escape in a reopened dialog the page closed under a leave's question", async () => {
    const { d, f } = dialog();
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    const subject = get<HTMLInputElement>(f, "#subject");
    await userEvent.type(subject, "Hello");
    const leaving = leavePage("/elsewhere");
    const first = question();
    expect(first?.open).toBe(true);
    d.close();
    d.showModal();
    subject.value = "Second";
    subject.dispatchEvent(new Event("input", { bubbles: true }));
    d.focus();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question() !== null && question() !== first).toBe(true);
    expect([first?.isConnected, title()]).toEqual([false, "Discard this message?"]);
    await answer("Keep writing");
    expect([d.open, subject.value, await leaving]).toEqual([true, "Second", false]);
  });

  it("keeps a reopened dialog's new draft when a leave's earlier yes was for the dialog's last opening", async () => {
    const { d, f } = dialog();
    guardChanges(f, { words, signal: life.signal });
    const page = form('<input name="note" aria-label="Note">');
    guardChanges(page, { signal: life.signal });
    d.show();
    const subject = get<HTMLInputElement>(f, "#subject");
    await userEvent.type(subject, "Hello");
    const note = get<HTMLInputElement>(page, "[name=note]");
    await userEvent.type(note, "Kept");
    const leaving = leavePage("/elsewhere");
    expect(title()).toBe("Discard this message?");
    await answer("Discard");
    await expect.poll(() => title()).toBe("Discard your changes?");
    d.close();
    d.show();
    subject.value = "Second";
    subject.dispatchEvent(new Event("input", { bubbles: true }));
    await answer("Discard 1 change");
    expect([await leaving, subject.value, note.value]).toEqual([false, "Second", "Kept"]);
  });

  it("takes a leave's question down, the leave resolving false, when its guard ends while it shows", async () => {
    const own = new AbortController();
    const page = form('<input name="note" aria-label="Note">');
    guardChanges(page, { signal: own.signal });
    const note = get<HTMLInputElement>(page, "[name=note]");
    await userEvent.type(note, "Kept");
    const leaving = leavePage("/elsewhere");
    const q = question();
    expect(q?.open).toBe(true);
    own.abort();
    await expect.poll(() => q?.isConnected).toBe(false);
    expect([await leaving, note.value]).toEqual([false, "Kept"]);
  });

  it("shakes on a press outside instead of asking, and sends without a question", async () => {
    const { d, f } = dialog();
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    await userEvent.type(get(f, "#subject"), "Hello");
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect([d.open, d.hasAttribute("data-cp-refused"), question()]).toEqual([true, true, null]);
    const shut = closing(d);
    await userEvent.click(get(f, '[type="submit"]'));
    expect(await shut).toBe(false);
    expect([question(), d.returnValue]).toEqual([null, "sent"]);
  });

  function twoForms(): ReturnType<typeof dialog> & { g: HTMLFormElement } {
    const parts = dialog();
    const g = document.createElement("form");
    // Static test markup, never caller text.
    g.setHTMLUnsafe('<input id="cc" name="cc" aria-label="Copy to">');
    parts.d.append(g);
    guardChanges(parts.f, { words, signal: life.signal });
    guardChanges(g, { words: { question: "Drop the copy list?" }, signal: life.signal });
    return { ...parts, g };
  }

  // Room for the last answer()'s bound after the seven driver steps before it,
  // at up to 2.5 s each on a loaded host.
  it("asks about each guarded form in a dialog, and closes and discards only once every one may go", async () => {
    const { d, f, g } = twoForms();
    const subject = get<HTMLInputElement>(f, "#subject");
    const cc = get<HTMLInputElement>(g, "#cc");
    d.showModal();
    await userEvent.type(subject, "Hello");
    await userEvent.type(cc, "@otto");
    await userEvent.keyboard("{Escape}");
    expect(title()).toBe("Discard this message?");
    await answer("Discard");
    expect(title()).toBe("Drop the copy list?");
    await answer("Keep editing");
    expect([d.open, subject.value, cc.value]).toEqual([true, "Hello", "@otto"]);
    await userEvent.keyboard("{Escape}");
    await answer("Discard");
    const shut = closing(d);
    await answer("Discard 1 change");
    expect(await shut).toBe(false);
    await expect.poll(() => [subject.value, cc.value]).toEqual(["", ""]);
  }, 30_000);

  it("asks about a form changed during another's question before the dialog closes", async () => {
    const { d, f, g } = twoForms();
    const subject = get<HTMLInputElement>(f, "#subject");
    const cc = get<HTMLInputElement>(g, "#cc");
    d.showModal();
    await userEvent.type(subject, "Hello");
    await userEvent.keyboard("{Escape}");
    expect(title()).toBe("Discard this message?");
    cc.value = "@otto";
    cc.dispatchEvent(new Event("input", { bubbles: true }));
    await answer("Discard");
    expect([d.open, title()]).toEqual([true, "Drop the copy list?"]);
    await answer("Keep editing");
    expect([d.open, subject.value, cc.value]).toEqual([true, "Hello", "@otto"]);
  });

  it("drops only the forms whose question had its yes, keeping one changed again once its turn passed", async () => {
    const { d, f, g } = twoForms();
    const h = document.createElement("form");
    // Static test markup, never caller text.
    h.setHTMLUnsafe('<input id="bcc" name="bcc" aria-label="Blind copy to">');
    d.append(h);
    guardChanges(h, { words: { question: "Drop the blind copy list?" }, signal: life.signal });
    const subject = get<HTMLInputElement>(f, "#subject");
    const cc = get<HTMLInputElement>(g, "#cc");
    const bcc = get<HTMLInputElement>(h, "#bcc");
    d.showModal();
    await userEvent.type(subject, "Hello");
    await userEvent.type(cc, "@otto");
    await userEvent.type(bcc, "@ada");
    await userEvent.keyboard("{Escape}");
    expect(title()).toBe("Discard this message?");
    const write = (value: string): void => {
      cc.value = value;
      cc.dispatchEvent(new Event("input", { bubbles: true }));
    };
    write("");
    await answer("Discard");
    expect(title()).toBe("Drop the blind copy list?");
    write("@otto");
    await answer("Discard 1 change");
    await expect.poll(() => [subject.value, bcc.value]).toEqual(["", ""]);
    await new Promise((r) => setTimeout(r, 0));
    expect([d.open, cc.value, question()]).toEqual([true, "@otto", null]);
  });

  it("asks only about the guarded form that holds a change, and shakes on a press outside", async () => {
    const { d, f } = twoForms();
    d.showModal();
    await userEvent.type(get(f, "#subject"), "Hello");
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect([d.open, d.hasAttribute("data-cp-refused"), question()]).toEqual([true, true, null]);
    await userEvent.keyboard("{Escape}");
    expect(title()).toBe("Discard this message?");
    const shut = closing(d);
    await answer("Discard");
    expect(await shut).toBe(false);
  });

  it("discards before the dialog closes, so a close listener set first reads the form discarded", async () => {
    const { d, f, close } = dialog();
    const subject = get<HTMLInputElement>(f, "#subject");
    const read: string[] = [];
    d.addEventListener("close", () => read.push(subject.value));
    guardChanges(f, { words, signal: life.signal });
    for (const press of [() => userEvent.keyboard("{Escape}"), () => userEvent.click(close)]) {
      d.showModal();
      subject.value = "Hello";
      await press();
      const shut = closing(d);
      await answer("Discard");
      expect(await shut).toBe(false);
    }
    expect(read).toEqual(["", ""]);
  });

  it("keeps the dialog open with the changes when a listener cancels the reset", async () => {
    const { d, f } = dialog();
    const reset = new Promise<void>((r) => {
      f.addEventListener("reset", (e) => {
        e.preventDefault();
        r();
      });
    });
    guardChanges(f, { words, signal: life.signal });
    d.showModal();
    await userEvent.type(get(f, "#subject"), "Hello");
    await userEvent.keyboard("{Escape}");
    await answer("Discard");
    await reset;
    await new Promise((r) => setTimeout(r, 0));
    expect([d.open, get<HTMLInputElement>(f, "#subject").value]).toEqual([true, "Hello"]);
  });

  it("asks on a close command though the guard came once the dialog was open, and discards on the answer", async () => {
    const { d, f, close } = dialog();
    d.showModal();
    guardChanges(f, { words, signal: life.signal });
    const subject = get<HTMLInputElement>(f, "#subject");
    await userEvent.type(subject, "Hello");
    await userEvent.click(close);
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
    const shut = closing(d);
    await answer("Discard");
    expect([await shut, subject.value]).toEqual([false, ""]);
  });

  it("asks on a press outside a closedby=any dialog though the guard came once it was open", async () => {
    const { d, f } = dialog();
    d.removeAttribute("data-keep-typed");
    d.setAttribute("closedby", "any");
    d.showModal();
    guardChanges(f, { words, signal: life.signal });
    await userEvent.type(get(f, "#subject"), "Hello");
    await userEvent.click(document.body, { position: { x: 5, y: 5 } });
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
  });

  it("asks on a close request though the guard came once the dialog was open", () => {
    const { d, f } = dialog();
    d.showModal();
    guardChanges(f, { words, signal: life.signal });
    get<HTMLInputElement>(f, "#subject").value = "Hello";
    d.requestClose();
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
  });

  it("asks nothing about a closed dialog's form when the page's links are pressed", async () => {
    const { f } = dialog();
    const link = document.createElement("a");
    link.href = "/elsewhere";
    link.textContent = "Elsewhere";
    document.body.append(link);
    const seen: string[] = [];
    document.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        seen.push("router");
      },
      { signal: life.signal },
    );
    const guard = guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#subject").value = "Sent already";
    expect(guard.count).toBe(1);
    await userEvent.click(link);
    expect([question(), seen]).toEqual([null, ["router"]]);
    expect(await guard.leave()).toBe(true);
  });
});

describe("guardChanges: under @cplieger/reactive/router", () => {
  const routes = defineRoutes({
    inbox: { path: "/inbox", query: { compose: query(codec.oneOf(["new"])) } },
    items: { path: "/items" },
    item: {
      path: "/items/:id",
      params: { id: codec.int({ min: 1 }) },
      query: { tab: query(codec.oneOf(["notes", "files"]), "notes") },
    },
  });
  type Route = Parameters<typeof routes.href>[0];
  const composing: Route = { name: "inbox", params: {}, query: { compose: "new" } };
  const words = { question: "Discard this message?", discard: "Discard", keep: "Keep writing" };
  const testPage = location.href;
  let run = new AbortController();

  afterEach(() => {
    run.abort();
    run = new AbortController();
    history.replaceState(null, "", testPage);
  });

  function start(at: string, confirm = true): Router<Route> {
    history.pushState(null, "", at);
    return startRouter({
      routes,
      confirmLeave: confirm ? leavePage : undefined,
      signal: AbortSignal.any([run.signal, life.signal]),
    });
  }

  const address = (): string => location.pathname + location.search;
  const asked = (): number => document.querySelectorAll('dialog[data-variant="confirm"]').length;

  /** The inbox's compose dialog, guarded, and bound to its route unless
   *  `router` is null. */
  function composer(router: Router<Route> | null): {
    d: HTMLDialogElement;
    subject: HTMLInputElement;
    unbind: () => void;
  } {
    const d = document.createElement("dialog");
    d.className = "cp-dialog";
    d.id = "msg";
    d.setAttribute("closedby", "any");
    // A box well inside the window, so a press at its corner is outside it.
    Object.assign(d.style, { inlineSize: "300px", blockSize: "200px", padding: "0" });
    const f = document.createElement("form");
    f.method = "dialog";
    // Static test markup, never caller text.
    f.setHTMLUnsafe(
      '<input id="subject" name="subject" aria-label="Subject" autocomplete="off"><button type="button" commandfor="msg" command="close">Cancel</button><button type="button" id="ask" commandfor="msg" command="request-close">Ask</button>',
    );
    d.append(f);
    document.body.append(d);
    guardChanges(f, { words, signal: life.signal });
    const bound = new AbortController();
    router?.bindDialog(
      d,
      {
        open: (r) => r.name === "inbox" && r.query.compose !== null,
        close: (r) => (r.name === "inbox" ? { ...r, query: { compose: null } } : r),
      },
      AbortSignal.any([bound.signal, life.signal]),
    );
    return {
      d,
      subject: get(f, "#subject"),
      unbind: () => {
        bound.abort();
      },
    };
  }

  async function opened(): Promise<{
    router: Router<Route>;
    d: HTMLDialogElement;
    subject: HTMLInputElement;
    unbind: () => void;
  }> {
    const router = start("/inbox");
    const c = composer(router);
    await router.go(composing);
    await userEvent.type(c.subject, "Hello");
    return { router, ...c };
  }

  const presses: [string, (d: HTMLDialogElement) => Promise<unknown>][] = [
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["a press outside", () => userEvent.click(document.body, { position: { x: 5, y: 5 } })],
    [
      "a cancel the engine sends",
      (d) => {
        d.requestClose();
        return Promise.resolve();
      },
    ],
    ["a request-close command", (d) => userEvent.click(get(d, "#ask"))],
    ["a close command", (d) => userEvent.click(get(d, "[command=close]"))],
  ];

  it.each(presses)(
    "leaves %s on a routed dialog to the router, which asks once and keeps everything on Keep",
    async (_, press) => {
      const { d, subject } = await opened();
      await press(d);
      await vi.waitFor(() => {
        expect(title()).toBe("Discard this message?");
      });
      expect([asked(), d.open, subject.value]).toEqual([1, true, "Hello"]);
      await answer("Keep writing");
      await vi.waitFor(() => {
        expect(address()).toBe("/inbox?compose=new");
      });
      expect([question(), d.open, subject.value]).toEqual([null, true, "Hello"]);
    },
  );

  it("closes a routed dialog and drops its change on Discard, leaving its route", async () => {
    const { d, subject } = await opened();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(title()).toBe("Discard this message?");
    });
    await answer("Discard");
    await vi.waitFor(() => {
      expect([d.open, address()]).toEqual([false, "/inbox"]);
    });
    expect(subject.value).toBe("");
  });

  it("closes a dialog opened at its route's own address by replacing it, on Discard", async () => {
    const router = start("/inbox?compose=new");
    const { d, subject } = composer(router);
    await userEvent.type(subject, "Hello");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(title()).toBe("Discard this message?");
    });
    await answer("Discard");
    await vi.waitFor(() => {
      expect([d.open, address()]).toEqual([false, "/inbox"]);
    });
  });

  it("asks no form question when a router guard refuses the close, keeping the dialog and its change", async () => {
    const { router, d, subject } = await opened();
    let guarded = 0;
    router.guard(() => {
      guarded += 1;
      return false;
    }, life.signal);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(guarded).toBe(1);
    });
    await vi.waitFor(() => {
      expect(address()).toBe("/inbox?compose=new");
    });
    expect([question(), d.open, subject.value]).toEqual([null, true, "Hello"]);
  });

  // HTML makes a second Escape with no activation between send a cancel no
  // listener can refuse (https://html.spec.whatwg.org/multipage/interaction.html#close-requests),
  // which a stopped keydown never sends; the test engines send a cancelable
  // one either way, so the stopped keys are counted too.
  it("asks on a second Escape after a router guard refused the first, each key stopped and the dialog kept open", async () => {
    const { router, d, subject } = await opened();
    const stopped: boolean[] = [];
    addEventListener(
      "keydown",
      (e) => {
        stopped.push(e.defaultPrevented);
      },
      { signal: life.signal },
    );
    let guarded = 0;
    router.guard(() => {
      guarded += 1;
      return guarded > 1;
    }, life.signal);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect([guarded, address()]).toEqual([1, "/inbox?compose=new"]);
    });
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(title()).toBe("Discard this message?");
    });
    expect([d.open, subject.value]).toEqual([true, "Hello"]);
    await answer("Keep writing");
    await vi.waitFor(() => {
      expect(address()).toBe("/inbox?compose=new");
    });
    expect([d.open, subject.value, stopped]).toEqual([true, "Hello", [true, true]]);
  });

  // A close request no listener can refuse, as a phone's back gesture sends
  // with no activation since the last.
  it("shows a routed dialog the platform closed again, asks about its change, and keeps it on Keep", async () => {
    const { d, subject } = await opened();
    d.dispatchEvent(new Event("cancel"));
    d.close();
    await vi.waitFor(() => {
      expect(title()).toBe("Discard this message?");
    });
    expect([d.open, subject.value]).toEqual([true, "Hello"]);
    await answer("Keep writing");
    await vi.waitFor(() => {
      expect([d.open, address()]).toEqual([true, "/inbox?compose=new"]);
    });
    expect(subject.value).toBe("Hello");
  });

  it("asks on Escape itself once the binding ends", async () => {
    const { d, unbind } = await opened();
    unbind();
    await userEvent.keyboard("{Escape}");
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
    await answer("Keep writing");
  });

  it("asks on Escape itself once the router stops", async () => {
    const { d } = await opened();
    run.abort();
    await userEvent.keyboard("{Escape}");
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
    await answer("Keep writing");
  });

  it("takes its question down and keeps the change when the router stops before the answer", async () => {
    const router = start("/inbox");
    const f = form(FIELDS);
    guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    const moving = router.go({ name: "items", params: {}, query: {} });
    await vi.waitFor(() => {
      expect(title()).toBe("Discard your changes?");
    });
    run.abort();
    expect(await moving).toBe(false);
    await vi.waitFor(() => {
      expect(question()).toBeNull();
    });
    expect([address(), get<HTMLInputElement>(f, "#name").value]).toEqual(["/inbox", "Mine"]);
  });

  it("takes an abandoned move's question down and asks once for the move that replaced it", async () => {
    const router = start("/inbox");
    const f = form(FIELDS);
    guardChanges(f, { signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    const first = router.go({ name: "items", params: {}, query: {} });
    await vi.waitFor(() => {
      expect(title()).toBe("Discard your changes?");
    });
    const second = router.go({ name: "item", params: { id: 7 }, query: { tab: "notes" } });
    expect(await first).toBe(false);
    await vi.waitFor(() => {
      expect([title(), asked()]).toEqual(["Discard your changes?", 1]);
    });
    await answer("Keep editing");
    expect(await second).toBe(false);
    expect([address(), get<HTMLInputElement>(f, "#name").value]).toEqual(["/inbox", "Mine"]);
  });

  it("asks on Escape on a dialog the router does not bind", async () => {
    start("/inbox");
    const { d, subject } = composer(null);
    d.showModal();
    await userEvent.type(subject, "Hello");
    await userEvent.keyboard("{Escape}");
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
    await answer("Keep writing");
  });

  it("asks on Escape itself under a router without a confirmLeave", async () => {
    const router = start("/inbox", false);
    const { d, subject } = composer(router);
    await router.go(composing);
    await userEvent.type(subject, "Hello");
    await userEvent.keyboard("{Escape}");
    expect([title(), asked(), d.open]).toEqual(["Discard this message?", 1, true]);
    await answer("Keep writing");
  });

  // What the docs call unsupported: with no confirmLeave the router takes a
  // close command and Back and never asks the guard.
  it("closes on a close command and goes Back unasked under a router without a confirmLeave", async () => {
    const router = start("/inbox", false);
    const { d, subject } = composer(router);
    await router.go(composing);
    await userEvent.type(subject, "Hello");
    await userEvent.click(get(d, "[command=close]"));
    await vi.waitFor(() => {
      expect([d.open, address()]).toEqual([false, "/inbox"]);
    });
    expect(question()).toBeNull();
    const f = form(FIELDS);
    guardChanges(f, { signal: life.signal });
    await router.go({ name: "items", params: {}, query: {} });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    history.back();
    await vi.waitFor(() => {
      expect(address()).toBe("/inbox");
    });
    expect(question()).toBeNull();
  });

  it("asks on Escape for a bound dialog its show-modal opener opened off its route", async () => {
    const router = start("/inbox");
    const { d, subject } = composer(router);
    d.showModal();
    await userEvent.type(subject, "Hello");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(title()).toBe("Discard this message?");
    });
    expect(d.open).toBe(true);
  });

  it("asks for a Back to another path, and nothing for a Back between an item's tabs, with within comparing the path it mounted at", async () => {
    const router = start("/items");
    await router.go({ name: "item", params: { id: 7 }, query: { tab: "notes" } });
    const f = form(FIELDS);
    const here = location.pathname;
    const guard = guardChanges(f, { within: (to) => to.pathname === here, signal: life.signal });
    get<HTMLInputElement>(f, "#name").value = "Mine";
    await router.go({ name: "item", params: { id: 7 }, query: { tab: "files" } });
    history.back();
    await vi.waitFor(() => {
      expect(address()).toBe("/items/7");
    });
    expect([question(), guard.count]).toEqual([null, 1]);
    history.back();
    await vi.waitFor(() => {
      expect(title()).toBe("Discard your changes?");
    });
    await answer("Keep editing");
    await vi.waitFor(() => {
      expect(address()).toBe("/items/7");
    });
    expect(guard.count).toBe(1);
  });
});

describe("guardChanges: focus a paint hides", () => {
  const BAR =
    '<div class="cp-field"><label for="name">Name</label><input id="name" name="name" value="Tracker"></div>' +
    '<div class="cp-field" id="part"><label for="every">Check every</label><input id="every" name="every" value="30"></div>' +
    '<div class="cp-savebar" hidden><button type="reset">Discard</button><button type="submit">Save changes</button></div>';

  /** A form whose save bar shows only while a change waits, as an app
   *  paints it from the guard. */
  function painted(): {
    f: HTMLFormElement;
    bar: HTMLElement;
    guard: ReturnType<typeof guardChanges>;
  } {
    const f = form(BAR);
    const bar = get<HTMLElement>(f, ".cp-savebar");
    const guard = guardChanges(f, {
      onChange: (changes) => {
        bar.hidden = changes.length === 0;
      },
      signal: life.signal,
    });
    f.addEventListener("submit", () => {
      guard.saved();
    });
    return { f, bar, guard };
  }

  it("moves focus from Discard, hidden once nothing waits, to the first field that held a change", async () => {
    const { f, bar } = painted();
    await userEvent.type(get(f, "#every"), "5");
    expect(bar.hidden).toBe(false);
    await userEvent.click(get(f, '[type="reset"]'));
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
    expect(document.activeElement).toBe(get(f, "#every"));
  });

  it("moves focus from Save changes, hidden once saved, to the first field that held a change", async () => {
    const { f, bar } = painted();
    await userEvent.type(get(f, "#every"), "5");
    await userEvent.click(get(f, '[type="submit"]'));
    expect(bar.hidden).toBe(true);
    expect(document.activeElement).toBe(get(f, "#every"));
  });

  it("moves focus to the form's first field when no field that held a change shows", async () => {
    const { f, bar } = painted();
    await userEvent.type(get(f, "#every"), "5");
    get<HTMLElement>(f, "#part").hidden = true;
    await userEvent.click(get(f, '[type="reset"]'));
    await vi.waitFor(() => {
      expect(bar.hidden).toBe(true);
    });
    expect(document.activeElement).toBe(get(f, "#name"));
  });

  it("leaves focus on a control the paint keeps shown", async () => {
    const f = form(BAR);
    const bar = get<HTMLElement>(f, ".cp-savebar");
    bar.hidden = false;
    const painted: number[] = [];
    guardChanges(f, { onChange: (c) => painted.push(c.length), signal: life.signal });
    await userEvent.type(get(f, "#every"), "5");
    const discard = get<HTMLButtonElement>(f, '[type="reset"]');
    await userEvent.click(discard);
    await vi.waitFor(() => {
      expect(painted).toEqual([1, 0]);
    });
    expect(document.activeElement).toBe(discard);
  });
});

describe("guardChanges writes only what changed", () => {
  it("rewrites no field default to the value it held on a second saved() or rebase", async () => {
    const f = form(FIELDS);
    const guard = guardChanges(f, { signal: life.signal });
    const names = ["value", "checked", "selected"];
    guard.saved();
    expect(await attributeWrites(f, () => guard.saved(), names)).toEqual([]);
    guard.rebase({
      name: "Tracker (home)",
      every: "30",
      langs: ["en", "fr"],
      notify: true,
      q: "uhd",
    });
    const again = await attributeWrites(
      f,
      () =>
        guard.rebase({
          name: "Tracker (home)",
          every: "30",
          langs: ["en", "fr"],
          notify: true,
          q: "uhd",
        }),
      names,
    );
    expect(again).toEqual([]);
  });
});
