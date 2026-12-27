import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";

import { enhanceRelativeTime } from "../relative-time/relative-time.js";
import { list, type Act, type List, type ListOptions } from "./list.js";

vi.mock("../relative-time/relative-time.js", { spy: true });

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    move: (at: { x: number; y: number }) => Promise<void>;
  }
}

interface Film {
  readonly id: string;
  readonly title: string;
  readonly year?: number;
  readonly state?: string;
  readonly size?: string;
}

let host: HTMLElement;
let life: AbortController;
let sheet: HTMLLinkElement;

beforeAll(async () => {
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((done) => {
    sheet.addEventListener("load", done, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});
afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});
beforeEach(async () => {
  // A mouse left over the list by the case before would be a person reading.
  await commands.move({ x: innerWidth - 2, y: innerHeight - 2 });
  life = new AbortController();
  host = document.createElement("div");
  host.style.width = "600px";
  document.body.append(host);
});
afterEach(() => {
  life.abort();
  host.remove();
});

const films = (...titles: string[]): Film[] =>
  titles.map((title) => ({ id: title.toLowerCase(), title }));
const make = (more: Partial<ListOptions<Film>> = {}): List<Film> =>
  list(host, {
    name: "Films",
    key: (f) => f.id,
    ...(more.columns === undefined && { row: { title: (f: Film) => f.title } }),
    empty: "No film matches.",
    signal: life.signal,
    ...more,
  });
const rows = (): HTMLElement[] => [
  ...host.querySelectorAll<HTMLElement>("li:not([data-cp-leaving]), tbody > tr:not([data-cp-leaving])"),
];
const texts = (): (string | null)[] => rows().map((r) => r.textContent);
const offer = (): HTMLElement | null => host.querySelector(".cp-list-pending");
const frame = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
const columns: ListOptions<Film>["columns"] = [
  { head: "Title", kind: "title", value: (f) => f.title, line: (f) => f.year },
  { head: "Size", kind: "number", value: (f) => f.size },
  { head: "State", kind: "state", value: (f) => f.state },
];

describe("a row", () => {
  it("shows its parts where they belong, and nothing for what is missing", () => {
    make({
      row: {
        title: (f) => f.title,
        line: () => "a line",
        facts: (f) => f.year,
        state: (f) => f.state,
        end: () => null,
      },
      go: (f) => `/films/${f.id}`,
    }).show({ items: [{ id: "a", title: "Akira", state: "new" }] });
    const row = rows()[0]?.firstElementChild;
    expect(row?.querySelector(".cp-cell-stack > a")?.getAttribute("href")).toBe("/films/a");
    expect([...(row?.querySelectorAll("small") ?? [])].map((s) => s.textContent)).toEqual(["a line"]);
    expect(row?.querySelector("[data-part=end]")?.textContent).toBe("new");
  });

  it("has its states under the words where it is slim", async () => {
    make({ row: { title: (f) => f.title, state: (f) => f.state } }).show({ items: [{ id: "a", title: "Akira", state: "new" }] });
    host.style.width = "300px";
    await vi.waitFor(() => {
      expect(host.querySelector(".cp-cell-stack > .cp-cluster")?.textContent).toBe("new");
    });
    expect(host.querySelector("[data-part=end]")).toBeNull();
  });

  it("keeps its element, the focus and the place when its fields change", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A", "B") });
    const [, b] = rows();
    const link = b?.querySelector("a") as HTMLElement;
    link.focus();
    l.show({ items: [{ id: "a", title: "A" }, { id: "b", title: "B, second part" }] });
    expect(rows()[1]).toBe(b);
    expect(document.activeElement).toBe(link);
    expect(link.textContent).toBe("B, second part");
    expect(offer()).toBeNull();
  });
});

describe("groups", () => {
  const by: ListOptions<Film>["by"] = {
    of: (f) => f.state ?? "",
    order: ["broken", "fine"],
    head: (name, items) => `${name} ${String(items.length)}`,
  };

  it("stand in their order under a heading, and a row keeps its element in another one", () => {
    const l = make({ by });
    const a = { id: "a", title: "A", state: "fine" };
    l.show({ items: [a, { id: "b", title: "B", state: "broken" }] });
    expect(texts()).toEqual(["broken 1", "B", "fine 1", "A"]);
    const el = rows()[3];
    l.show({ items: [{ ...a, state: "broken" }, { id: "b", title: "B", state: "broken" }] });
    expect(texts()).toEqual(["broken 2", "A", "B"]);
    expect(rows()[1]).toBe(el);
  });

  it("have a head across all columns of a table", () => {
    host.style.width = "900px";
    make({ by, columns, acts: () => [] }).show({ items: [{ id: "a", title: "A", state: "fine" }] });
    const head = rows()[0]?.querySelector("th");
    expect(head?.colSpan).toBe(4);
    expect(head?.querySelector("h3")?.textContent).toBe("fine 1");
  });
});

describe("news while a person reads", () => {
  it("waits behind an offer that says how many, and what stands there changes at once", async () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A", "B") });
    host.querySelector("a")?.focus();
    l.show({ items: [...films("New"), { id: "a", title: "A2" }, ...films("B")] });
    expect(texts()).toEqual(["A2", "B"]);
    expect(offer()?.textContent).toBe("1 new rowShow");
    l.show({ items: [...films("Newer", "New"), { id: "a", title: "A3" }, ...films("B")] });
    expect(texts()).toEqual(["A3", "B"]);
    expect(offer()?.textContent).toBe("2 new rowsShow");
    await userEvent.click(offer()?.querySelector("button") as HTMLElement);
    await frame();
    expect(texts()).toEqual(["Newer", "New", "A3", "B"]);
    expect(offer()).toBeNull();
    expect(document.activeElement?.textContent).toBe("Newer");
  });

  it("offers a row that went without calling it new", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A", "B") });
    host.querySelector("a")?.focus();
    l.show({ items: films("A") });
    expect(texts()).toEqual(["A", "B"]);
    expect(offer()?.textContent).toBe("The list has changedShow");
  });

  it("goes in at once while nobody is there", () => {
    const l = make();
    l.show({ items: films("A") });
    l.show({ items: films("New", "A") });
    expect(texts()).toEqual(["New", "A"]);
    expect(offer()).toBeNull();
  });

  it("is dropped with the list it was for when another set is asked", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A"), set: "" });
    host.querySelector("a")?.focus();
    l.show({ items: films("New", "A"), set: "" });
    expect(offer()).not.toBeNull();
    l.show({ items: films("Bee"), set: "b" });
    expect(offer()).toBeNull();
    expect(texts()).toEqual(["Bee"]);
  });
});

describe("a table", () => {
  const item = { id: "a", title: "Akira", year: 1988, size: "4 GB", state: "new" };

  it("has a column for each value, and on a narrow page a row that leaves none out", async () => {
    host.style.width = "900px";
    make({ columns, go: (f) => `#${f.id}` }).show({ items: [item] });
    expect([...host.querySelectorAll("th")].map((c) => c.textContent)).toEqual(["Title", "Size", "State"]);
    expect([...host.querySelectorAll("td")].map((c) => c.textContent)).toEqual(["Akira1,988", "4 GB", "new"]);
    expect(host.querySelectorAll("td")[1]?.dataset["col"]).toBe("num");
    (host.querySelector("a") as HTMLElement).focus();
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(texts()).toEqual(["Akira1,9884 GBnew"]);
    expect(document.activeElement?.textContent).toBe("Akira");
    host.style.width = "900px";
    await vi.waitFor(() => {
      expect(host.querySelectorAll("td")).toHaveLength(3);
    });
  });

  it("marks what is new and what is from before", () => {
    host.style.width = "900px";
    make({ columns, fresh: (f) => f.id === "a", old: (f) => f.id === "b" }).show({ items: films("A", "B") });
    expect(rows().map((r) => [r.hasAttribute("data-unread"), r.hasAttribute("data-kept")])).toEqual([
      [true, false],
      [false, true],
    ]);
  });
});

describe("before there is anything", () => {
  it("shows bones only for a reading that takes its time, then the rows", async () => {
    const l = make();
    l.show({});
    expect(host.querySelector("ul")).toBeNull();
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    expect(host.querySelector("ul")?.getAttribute("aria-busy")).toBe("true");
    l.show({ items: films("A") });
    await vi.waitFor(() => {
      expect(texts()).toEqual(["A"]);
    });
    expect(host.querySelector("ul")?.hasAttribute("aria-busy")).toBe(false);
  });

  it("shows no bones for a quick one", async () => {
    const l = make();
    l.show({});
    l.show({ items: films("A") });
    expect(texts()).toEqual(["A"]);
    await new Promise((done) => setTimeout(done, 300));
    expect(host.querySelector("[data-skeleton]")).toBeNull();
  });

  it("says that nothing is there, and takes the word back", () => {
    const l = make();
    l.show({ items: [] });
    expect(host.querySelector(".cp-empty")?.textContent).toBe("No film matches.");
    l.show({ items: films("A") });
    expect(host.querySelector(".cp-empty")).toBeNull();
    expect(texts()).toEqual(["A"]);
  });
});

describe("a reading that fails", () => {
  it("says why and offers another try, and keeps the rows of before", async () => {
    const retry = vi.fn();
    const l = make({ retry });
    l.show({ failed: "The store does not answer." });
    expect(host.querySelector(".cp-notice")?.getAttribute("data-tone")).toBe("danger");
    await userEvent.click(host.querySelector(".cp-notice button") as HTMLElement);
    expect(retry).toHaveBeenCalledTimes(1);
    l.show({ items: films("A") });
    expect(host.querySelector(".cp-notice")).toBeNull();
    l.show({ items: films("A"), failed: "The store does not answer." });
    expect(host.querySelector(".cp-notice")?.getAttribute("data-tone")).toBe("warning");
    expect(texts()).toEqual(["A"]);
  });

  it("shows no row when two have one key, and says so", () => {
    make().show({ items: [...films("A"), ...films("A")] });
    expect(rows()).toHaveLength(0);
    expect(host.querySelector(".cp-notice")?.textContent).toContain("same key");
  });
});

describe("what can be done with a row", () => {
  const acts =
    (run: (film: Film, act: string) => Promise<void> | undefined) =>
    (f: Film): readonly Act[] => [
      { name: "merge", label: "Merge", first: true, run: () => run(f, "merge") },
      { name: "close", label: "Close", danger: true, run: () => run(f, "close") },
      { name: "queue", label: "Queue", closed: "It has conflicts.", run: () => run(f, "queue") },
    ];

  it("runs the first one from its button, once for two presses", async () => {
    let done: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>((ok) => { done = ok; }));
    make({ acts: acts(run) }).show({ items: films("A", "B") });
    const button = rows()[1]?.querySelector<HTMLElement>("[data-part=primary]") as HTMLElement;
    expect(button.getAttribute("aria-label")).toBe("Merge: B");
    button.click();
    button.click();
    expect(run.mock.calls).toEqual([[expect.objectContaining({ id: "b" }), "merge"]]);
    done();
    await vi.waitFor(() => {
      expect(button.dataset["asyncStatus"]).not.toBe("pending");
    });
  });

  it("has the others in one menu, for the row it was opened from, a closed one with its reason", async () => {
    const run = vi.fn(() => undefined);
    make({ acts: acts(run) }).show({ items: films("A", "B") });
    await userEvent.click(rows()[1]?.querySelector("[aria-label='More for B']") as HTMLElement);
    const menu = host.querySelector("[role=menu]") as HTMLElement;
    const items = [...menu.querySelectorAll<HTMLElement>("[data-act]")];
    expect(items.map((i) => i.textContent)).toEqual(["Close", "QueueIt has conflicts."]);
    expect(items[1]?.getAttribute("aria-disabled")).toBe("true");
    items[1]?.click();
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(items[0] as HTMLElement);
    expect(run.mock.calls).toEqual([[expect.objectContaining({ id: "b" }), "close"]]);
    expect(host.querySelectorAll("[role=menu]")).toHaveLength(1);
  });

  it("needs no menu for a single act", () => {
    make({ acts: () => [{ name: "x", label: "Dismiss", run: () => undefined }] }).show({ items: films("A") });
    expect(rows()[0]?.querySelectorAll("button")).toHaveLength(1);
  });
});

describe("further rows", () => {
  it("come after the others, also for a person who reads, and take the focus", async () => {
    const l = make({
      go: (f) => `#${f.id}`,
      more: () => {
        l.show({ items: films("A", "B", "C"), more: false });
        return Promise.resolve();
      },
    });
    l.show({ items: films("A"), more: true });
    host.querySelector("a")?.focus();
    await userEvent.click(host.querySelector(".cp-list-foot button") as HTMLElement);
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B");
    });
    expect(texts()).toEqual(["A", "B", "C"]);
    expect(host.querySelector(".cp-list-foot")).toBeNull();
  });

  it("are read by a button as wide as the list", () => {
    make({ more: () => Promise.resolve() }).show({ items: films("A"), more: true });
    const foot = host.querySelector(".cp-list-foot") as HTMLElement;
    expect(foot.querySelector("button")?.offsetWidth).toBe(foot.clientWidth);
  });
});

describe("a long list", () => {
  it("draws only the rows in view", async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), title: `Film ${String(i)}` }));
    const l = make({ acts: () => [{ name: "x", label: "Dismiss", run: () => undefined }] });
    const at = performance.now();
    l.show({ items: many });
    const first = performance.now() - at;
    await frame();
    expect(rows().filter((r) => r.querySelector(".cp-list-row")).length).toBeLessThan(80);
    expect(first).toBeLessThan(1000);
  });
});

describe("what runs in a row", () => {
  const clocks = (): (AbortSignal | undefined)[] => vi.mocked(enhanceRelativeTime).mock.calls.map(([, o]) => o?.signal);
  const timed = (): List<Film> => make({ row: { title: (f) => f.title, facts: () => ({ at: 0 }) } });
  beforeEach(() => {
    vi.mocked(enhanceRelativeTime).mockClear();
  });

  it("begins once it is drawn and ends when its row goes, not when it moves", async () => {
    const l = timed();
    l.show({ items: films("A", "B") });
    await frame();
    expect(clocks()).toHaveLength(2);
    l.show({ items: films("B", "A") });
    await frame();
    expect(rows()[0]?.textContent).toContain("B");
    expect(clocks().map((s) => s?.aborted)).toEqual([false, false]);
    host.querySelector("ul")?.setAttribute("aria-busy", "true"); // no fading
    l.show({ items: films("B") });
    await frame();
    expect(clocks().map((s) => s?.aborted)).toEqual([true, false]);
  });

  it("ends with the list, and what it shows stays", async () => {
    timed().show({ items: films("A") });
    await frame();
    life.abort();
    expect(clocks().map((s) => s?.aborted)).toEqual([true]);
    expect(texts()[0]).toContain("A");
  });
});

describe("the end", () => {
  it("draws nothing more and leaves what stands", () => {
    const l = make();
    l.show({ items: films("A") });
    life.abort();
    l.show({ items: films("B") });
    expect(texts()).toEqual(["A"]);
  });
});
