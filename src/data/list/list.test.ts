import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";

import { enhanceRelativeTime } from "../relative-time/relative-time.js";
import { list, type Act, type List, type ListOptions, type ManyAct } from "./list.js";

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
  readonly found?: string;
  readonly foundBy?: string;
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
  ...host.querySelectorAll<HTMLElement>(
    "li:not([data-cp-leaving]), tbody > tr:not([data-cp-leaving])",
  ),
];
const texts = (): (string | null)[] => rows().map((r) => r.textContent);
const offer = (): HTMLElement | null => host.querySelector(".cp-list-pending");
const frame = (): Promise<unknown> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
const columns: ListOptions<Film>["columns"] = [
  { head: "Title", kind: "title", value: (f) => f.title, line: (f) => f.year },
  { head: "Size", kind: "number", value: (f) => f.size },
  { head: "Found", value: (f) => f.found, line: (f) => f.foundBy },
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
    expect([...(row?.querySelectorAll("small") ?? [])].map((s) => s.textContent)).toEqual([
      "a line",
    ]);
    expect(row?.querySelector("[data-part=end]")?.textContent).toBe("new");
  });

  it("has its states under the words where it is slim", async () => {
    make({ row: { title: (f) => f.title, state: (f) => f.state } }).show({
      items: [{ id: "a", title: "Akira", state: "new" }],
    });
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
    l.show({
      items: [
        { id: "a", title: "A" },
        { id: "b", title: "B, second part" },
      ],
    });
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
    l.show({
      items: [
        { ...a, state: "broken" },
        { id: "b", title: "B", state: "broken" },
      ],
    });
    expect(texts()).toEqual(["broken 2", "A", "B"]);
    expect(rows()[1]).toBe(el);
  });

  it("have a head across all columns of a table", () => {
    host.style.width = "900px";
    make({ by, columns, acts: () => [] }).show({ items: [{ id: "a", title: "A", state: "fine" }] });
    const head = rows()[0]?.querySelector("th");
    expect(head?.colSpan).toBe(5);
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

  it("counts what waits now, not what came and went, and takes the offer back when nothing does", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A") });
    host.querySelector("a")?.focus();
    l.show({ items: films("B", "A") });
    l.show({ items: films("C", "D", "A") });
    expect(offer()?.textContent).toBe("2 new rowsShow");
    l.show({ items: films("C", "A") });
    expect(offer()?.textContent).toBe("1 new rowShow");
    l.show({ items: films("A") });
    expect(offer()).toBeNull();
    expect(texts()).toEqual(["A"]);
  });

  it("does not hold back that a reading failed", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A") });
    host.querySelector("a")?.focus();
    l.show({ items: films("B", "A") });
    l.show({ items: films("B", "A"), failed: "Offline." });
    expect(host.querySelector(".cp-notice")?.textContent).toContain("Offline.");
    expect(offer()?.textContent).toBe("1 new rowShow");
    expect(texts()).toEqual(["A"]);
  });

  it("still waits after the list has changed between a table and rows", async () => {
    host.style.width = "900px";
    const l = make({ columns, go: (f) => `#${f.id}` });
    l.show({ items: films("A") });
    host.querySelector("a")?.focus();
    l.show({ items: films("B", "A") });
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(texts()).toEqual(["A"]);
    expect(offer()?.textContent).toBe("1 new rowShow");
    offer()?.querySelector("button")?.click();
    expect(texts()).toEqual(["B", "A"]);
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
  const item = {
    id: "a",
    title: "Akira",
    year: 1988,
    size: "4 GB",
    state: "new",
    found: "today",
    foundBy: "by hand",
  };

  it("has a column for each value, and on a narrow page a row that leaves none out", async () => {
    host.style.width = "900px";
    make({ columns, go: (f) => `#${f.id}` }).show({ items: [item] });
    expect([...host.querySelectorAll("th")].map((c) => c.textContent)).toEqual([
      "Title",
      "Size",
      "Found",
      "State",
    ]);
    expect([...host.querySelectorAll("td")].map((c) => c.textContent)).toEqual([
      "Akira1,988",
      "4 GB",
      "todayby hand",
      "new",
    ]);
    expect(host.querySelectorAll("td")[1]?.dataset["col"]).toBe("num");
    (host.querySelector("a") as HTMLElement).focus();
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(texts()).toEqual(["Akira1,9884 GB · today · by handnew"]);
    expect(document.activeElement?.textContent).toBe("Akira");
    host.style.width = "900px";
    await vi.waitFor(() => {
      expect(host.querySelectorAll("td")).toHaveLength(4);
    });
  });

  it("leads to the item's page from its first column when none is called the title", async () => {
    host.style.width = "900px";
    const plain = [
      { head: "Name", value: (f: Film) => f.title },
      { head: "Size", value: (f: Film) => f.size },
    ];
    make({ columns: plain, go: (f) => `#${f.id}` }).show({ items: [item] });
    const links = (): (string | null)[] =>
      [...host.querySelectorAll("a")].map((a) => a.textContent);
    expect(links()).toEqual(["Akira"]);
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(links()).toEqual(["Akira"]);
  });

  it("marks what is new and what is from before", () => {
    host.style.width = "900px";
    make({ columns, fresh: (f) => f.id === "a", old: (f) => f.id === "b" }).show({
      items: films("A", "B"),
    });
    expect(rows().map((r) => [r.hasAttribute("data-unread"), r.hasAttribute("data-kept")])).toEqual(
      [
        [true, false],
        [false, true],
      ],
    );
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
    l.show({ items: films("B") });
    expect(texts()).toEqual(["B"]);
  });

  it("shows no bones for a quick one", async () => {
    const l = make();
    l.show({});
    await new Promise((done) => setTimeout(done, 60));
    expect(host.querySelector("ul")).toBeNull();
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
    expect(host.querySelector("ul")).toBeNull();
    expect(host.querySelector(".cp-notice")?.textContent).toContain("same key");
  });

  it("says one thing when two go wrong", () => {
    make().show({ items: [...films("A"), ...films("A")], failed: "Offline." });
    expect(host.querySelectorAll(".cp-notice")).toHaveLength(1);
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
    const run = vi.fn(
      () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    );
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

  it("does not run an act that has closed while its menu was open", async () => {
    const run = vi.fn();
    let closed = false;
    const l = make({
      acts: () => [
        { name: "menu", label: "Merge", first: true, run },
        { name: "close", label: "Close", run, ...(closed && { closed: "It is merged." }) },
      ],
    });
    l.show({ items: films("A") });
    await userEvent.click(rows()[0]?.querySelector("[aria-label='More for A']") as HTMLElement);
    closed = true;
    l.show({ items: films("A") });
    host.querySelector<HTMLElement>("[data-act=close]")?.click();
    expect(run).not.toHaveBeenCalled();
  });

  it("gives the focus back to its row when the list changes under an open menu", async () => {
    host.style.width = "900px";
    const run = vi.fn();
    make({ columns, acts: () => ["a", "b"].map((name) => ({ name, label: name, run })) }).show({
      items: films("A"),
    });
    await userEvent.click(rows()[0]?.querySelector("[aria-label='More for A']") as HTMLElement);
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(host.querySelector("[role=menu]")?.matches(":popover-open")).toBe(false);
    expect(host.querySelector("li")?.contains(document.activeElement)).toBe(true);
  });

  it("needs no menu for a single act", () => {
    make({ acts: () => [{ name: "x", label: "Dismiss", run: () => undefined }] }).show({
      items: films("A"),
    });
    expect(rows()[0]?.querySelectorAll("button")).toHaveLength(1);
  });
});

describe("several at once", () => {
  const boxes = (): HTMLInputElement[] => [
    ...host.querySelectorAll<HTMLInputElement>("li input, tbody input"),
  ];
  const bar = (): HTMLElement | null => host.querySelector(".cp-batchbar");
  const barButton = (name: RegExp): HTMLButtonElement | undefined =>
    [...(bar()?.querySelectorAll("button") ?? [])].find((b) => name.test(b.textContent));
  const setup = (
    more: Partial<ManyAct<Film>> = {},
  ): { l: List<Film>; run: ReturnType<typeof vi.fn> } => {
    const run = vi.fn(() => Promise.resolve());
    const many = [{ name: "drop", label: "Drop", run, ...more }];
    return { l: make({ many, columns }), run };
  };

  it("has a box in each row, a bar once one is chosen, and does it for all in one call", async () => {
    const { l, run } = setup();
    l.show({ items: films("A", "B", "C") });
    expect(bar()).toBeNull();
    expect(boxes()[0]?.getAttribute("aria-label")).toBe("Select A");
    boxes()[0]?.click();
    boxes()[2]?.click();
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("2 selected");
    barButton(/Drop 2/)?.click();
    await vi.waitFor(() => {
      expect(bar()).toBeNull();
    });
    expect(run.mock.calls).toEqual([[films("A", "C"), false]]);
    expect(boxes().some((b) => b.checked)).toBe(false);
  });

  it("chooses all shown from the head, and the whole set only where the act can", () => {
    host.style.width = "900px";
    const { l, run } = setup({ every: true });
    l.show({ items: films("A", "B"), total: 412 });
    const head = host.querySelector<HTMLInputElement>("thead input") as HTMLInputElement;
    boxes()[0]?.click();
    expect(head.indeterminate).toBe(true);
    expect(barButton(/Select all/)).toBeUndefined();
    head.click();
    expect(boxes().every((b) => b.checked)).toBe(true);
    barButton(/Select all 412/)?.click();
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("412 selected");
    barButton(/Drop 412/)?.click();
    expect(run.mock.calls).toEqual([[films("A", "B"), true]]);
  });

  it("ends the whole set with the next press on a box", () => {
    host.style.width = "900px";
    const { l } = setup({ every: true });
    l.show({ items: films("A", "B"), total: 412 });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    barButton(/Select all 412/)?.click();
    boxes()[0]?.click();
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("1 selected");
  });

  it("does not offer the whole set for an act that takes rows", () => {
    host.style.width = "900px";
    const { l } = setup();
    l.show({ items: films("A", "B"), total: 412 });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    expect(barButton(/Select all/)).toBeUndefined();
  });

  it("says how many cannot and why, and leaves them out", () => {
    const { l, run } = setup({ closed: (f) => (f.id === "b" ? "It is done." : undefined) });
    l.show({ items: films("A", "B") });
    for (const b of boxes()) {
      b.click();
    }
    expect(bar()?.textContent).toContain("1 cannot: It is done.");
    barButton(/Drop 1/)?.click();
    expect(run.mock.calls).toEqual([[films("A"), false]]);
  });

  it("does nothing while none of them can", () => {
    const { l, run } = setup({ closed: () => "It is done." });
    l.show({ items: films("A") });
    boxes()[0]?.click();
    expect(barButton(/Drop 0/)?.getAttribute("aria-disabled")).toBe("true");
    barButton(/Drop 0/)?.click();
    expect(run).not.toHaveBeenCalled();
  });

  it("lets a row go whose data would be sent otherwise now, and keeps one that is only out of view", () => {
    const { l } = setup({ sends: (f) => f.state ?? "" });
    const at = (state: string): Film[] => [{ id: "a", title: "A", state }, ...films("B")];
    l.show({ items: at("head 1") });
    for (const b of boxes()) {
      b.click();
    }
    l.show({ items: at("head 2") });
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
    l.show({ items: films("C"), set: "c" });
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("1 selected, 1 not in view");
    l.show({ items: at("head 2"), set: "" });
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
  });

  it("gives up with Escape or Clear, and the focus stays in the list", async () => {
    const { l } = setup();
    l.show({ items: films("A", "B") });
    for (const how of ["Escape", "Clear"]) {
      boxes()[1]?.click();
      if (how === "Escape") {
        boxes()[1]?.focus();
        await userEvent.keyboard("{Escape}");
      } else {
        barButton(/Clear/)?.focus();
        barButton(/Clear/)?.click();
      }
      expect(bar()).toBeNull();
      expect(document.activeElement).toBe(boxes()[0]);
    }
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

  const button = (): HTMLButtonElement | null => host.querySelector(".cp-list-foot button");

  it("count and take the focus without the heads of new groups", async () => {
    const l = make({
      by: { of: (f) => f.title.slice(0, 1) },
      go: (f) => `#${f.id}`,
      more: () => {
        l.show({ items: films("A1", "B1"), more: false });
        return Promise.resolve();
      },
    });
    l.show({ items: films("A1"), more: true });
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B1");
    });
  });

  it("can be asked for again after a page that failed", async () => {
    const l = make({
      more: () => {
        l.show({ items: films("A"), more: true, failed: "Offline." });
        return Promise.resolve();
      },
    });
    l.show({ items: films("A"), more: true });
    button()?.click();
    await vi.waitFor(() => {
      expect(button()?.textContent).toBe("Retry");
    });
    expect(texts()).toEqual(["A"]);
  });

  it("can follow a page that is empty", () => {
    make({ more: () => Promise.resolve() }).show({ items: [], more: true });
    expect(button()).not.toBeNull();
    expect(host.querySelector(".cp-empty")).toBeNull();
  });

  it("asked for an earlier set change nothing of the next one", async () => {
    let done: () => void = () => undefined;
    const l = make({
      go: (f) => `#${f.id}`,
      more: () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    });
    l.show({ items: films("A"), more: true, set: "a" });
    button()?.click();
    l.show({ items: films("B"), more: true, set: "b" });
    host.querySelector("a")?.focus();
    l.show({ items: films("New", "B"), more: true, set: "b" });
    expect(texts()).toEqual(["B"]);
    expect(offer()?.textContent).toBe("1 new rowShow");
    done();
    await frame();
    expect(texts()).toEqual(["B"]);
    expect(button()).not.toBeNull();
  });

  it("draw nothing when the list has ended meanwhile", async () => {
    let done: () => void = () => undefined;
    make({
      more: () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    }).show({ items: films("A"), more: true });
    button()?.click();
    life.abort();
    host.replaceChildren();
    done();
    await new Promise((settled) => setTimeout(settled, 30));
    expect(host.childNodes).toHaveLength(0);
  });

  it("are read by a button as wide as the list", () => {
    make({ more: () => Promise.resolve() }).show({ items: films("A"), more: true });
    const foot = host.querySelector(".cp-list-foot") as HTMLElement;
    expect(foot.querySelector("button")?.offsetWidth).toBe(foot.clientWidth);
  });
});

describe("a long list", () => {
  it("draws only the rows in view", async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: String(i),
      title: `Film ${String(i)}`,
    }));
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
  /** Each row's clock by its title: whether it has ended. */
  const clocks = (): Record<string, boolean | undefined> =>
    Object.fromEntries(
      vi
        .mocked(enhanceRelativeTime)
        .mock.calls.map(([el, o]) => [
          el.closest(".cp-cell-stack")?.firstElementChild?.textContent,
          o?.signal?.aborted,
        ]),
    );
  const timed = (): List<Film> =>
    make({ row: { title: (f) => f.title, facts: () => ({ at: 0 }) } });
  beforeEach(() => {
    vi.mocked(enhanceRelativeTime).mockClear();
  });

  it("begins once it is drawn and ends when its row goes, not when it moves", async () => {
    const l = timed();
    l.show({ items: films("A", "B") });
    await frame();
    expect(clocks()).toEqual({ A: false, B: false });
    l.show({ items: films("B", "A") });
    await frame();
    expect(rows()[0]?.textContent).toContain("B");
    expect(clocks()).toEqual({ A: false, B: false });
    host.querySelector("ul")?.setAttribute("aria-busy", "true"); // no fading
    l.show({ items: films("B") });
    await frame();
    expect(clocks()).toEqual({ A: true, B: false });
  });

  it("begins and ends with the rows in view of a long list", async () => {
    timed().show({ items: films(...Array.from({ length: 500 }, (_, i) => `F${String(i)}`)) });
    await frame();
    expect(clocks()).toMatchObject({ F0: false });
    expect(clocks()).not.toHaveProperty("F499");
    host.scrollIntoView({ block: "end" });
    await vi.waitFor(() => {
      expect(clocks()).toMatchObject({ F0: true, F499: false });
    });
    scrollTo(0, 0);
  });

  it("ends a row that goes in the same moment as the list", async () => {
    const l = timed();
    l.show({ items: films("A"), set: "a" });
    await frame();
    expect(clocks()).toEqual({ A: false });
    l.show({ items: films("B"), set: "b" });
    life.abort();
    expect(clocks()).toMatchObject({ A: true });
    expect(Object.values(clocks())).not.toContain(false);
  });

  it("ends with the list, and what it shows stays", async () => {
    timed().show({ items: films("A") });
    await frame();
    life.abort();
    expect(clocks()).toEqual({ A: true });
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
