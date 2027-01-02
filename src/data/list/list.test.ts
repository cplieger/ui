import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";

import { announce } from "../../feedback/announce/announce.js";
import { leavePage } from "../../forms/form/form.js";
import { enhanceRelativeTime } from "../relative-time/relative-time.js";
import {
  list,
  type Act,
  type Change,
  type Column,
  type List,
  type ListOptions,
  type ManyAct,
  type Refusal,
  type Shown,
} from "./list.js";

vi.mock("../relative-time/relative-time.js", { spy: true });
vi.mock("../../feedback/announce/announce.js", { spy: true });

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
  vi.mocked(announce).mockClear();
  life = new AbortController();
  host = document.createElement("div");
  host.style.width = "600px";
  document.body.append(host);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
const over = async (el: Element | null | undefined): Promise<void> => {
  const box = (el as HTMLElement).getBoundingClientRect();
  await commands.move({ x: box.x + 20, y: box.y + box.height / 2 });
};
/** What has been said, newest last. */
const heard = (): string[] => vi.mocked(announce).mock.calls.map(([text]) => text);
/** Counts what is reported to the page as an uncaught error, and keeps it. */
const reports = (): ReturnType<typeof vi.fn> => {
  const report = vi.fn();
  vi.stubGlobal("reportError", report);
  return report;
};
const frame = (): Promise<unknown> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
const columns: ListOptions<Film>["columns"] = [
  { head: "Title", kind: "title", value: (f) => f.title, line: (f) => f.year },
  { head: "Size", kind: "number", value: (f) => f.size },
  { head: "Found", value: (f) => f.found, line: (f) => f.foundBy },
  { head: "State", kind: "state", value: (f) => f.state },
];

describe("a row", () => {
  it("writes out what nobody can see in a title, and in the name of its buttons", () => {
    const items = films("Snowed In\u202Egpj");
    const unfold = { open: () => undefined };
    const seen = (shape: Partial<ListOptions<Film>>): readonly unknown[] => {
      make({ ...shape, unfold }).show({ items });
      const title = [...host.querySelectorAll("*")].find(
        (one) => one.children.length === 0 && one.textContent.startsWith("Snowed In"),
      );
      const button = host.querySelector("button[aria-expanded]")?.getAttribute("aria-label");
      host.replaceChildren();
      return [title?.textContent, button?.includes("Snowed In<U+202E>gpj")];
    };
    const title = (f: Film): string => f.title;
    const all = ["Snowed In<U+202E>gpj", true];
    expect(seen({ row: { title } })).toEqual(all);
    expect(seen({ row: { title: (f) => ({ code: f.title }) } })).toEqual(all);
    expect(seen({ columns: [{ head: "Title", kind: "title", value: title }] })).toEqual(all);
  });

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

  it("names a row without a link where its address is none to follow", () => {
    make({ row: { title: (f) => f.title }, go: () => "javascript:alert(1)" }).show({
      items: [{ id: "a", title: "Akira" }],
    });
    const row = rows()[0];
    expect(row?.textContent).toContain("Akira");
    expect(row?.querySelector("a")).toBeNull();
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

describe("a row, further", () => {
  it("keeps the focus when something comes in before its words", () => {
    let icon = false;
    const l = make({
      go: (f) => `#${f.id}`,
      row: {
        lead: () => icon && { icon: "check" },
        title: (f) => f.title,
        line: () => icon && "a line",
      },
    });
    l.show({ items: films("A") });
    const link = host.querySelector("a");
    link?.focus();
    icon = true;
    l.show({ items: films("A") });
    expect(host.querySelector(".cp-list-row > .cp-icon")).not.toBeNull();
    expect(host.querySelector("a")).toBe(link);
    expect(document.activeElement).toBe(link);
  });

  it("shows any title in its link, and a link in it as words", async () => {
    make({ row: { title: () => [{ text: "Page", href: "#p" }, { at: 0 }] }, go: () => "#x" }).show({
      items: films("A"),
    });
    await frame();
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["#x"]);
    expect(links[0]?.textContent).toMatch(/^Page.+/);
  });

  it("that the app cannot show leaves the others alone, and comes back once it can", () => {
    const report = reports();
    const l = make({
      row: {
        title: (f) => {
          if (f.state === "bad") {
            throw new Error("no title");
          }
          return f.title;
        },
      },
    });
    const at = (state: string): Film[] => [
      ...films("A"),
      { id: "b", title: "B", state },
      ...films("C"),
    ];
    l.show({ items: at("bad") });
    expect(texts()).toEqual(["A", "This row cannot be shown.", "C"]);
    expect(report).toHaveBeenCalled();
    l.show({ items: at("good") });
    expect(texts()).toEqual(["A", "B", "C"]);
  });

  it("stands also when it cannot say what it is sorted by or whether it opens", () => {
    host.style.width = "900px";
    const report = reports();
    const no = (): never => {
      throw new Error("no");
    };
    const l = make({
      columns: [{ head: "Title", value: (f) => f.title, sort: no }],
      unfold: { open: () => undefined, has: no },
    });
    l.show({ items: films("A", "B") });
    host.querySelector<HTMLElement>(".cp-sort")?.click();
    l.show({ items: films("A", "B", "C") });
    expect(texts()).toEqual(["A", "B", "C"]);
    expect(report).toHaveBeenCalled();
  });

  it("changes nothing when the app's key throws", () => {
    const l = make({
      key: (f) => {
        if (f.id === "x") {
          throw new Error("no key");
        }
        return f.id;
      },
    });
    l.show({ items: films("A") });
    expect(() => {
      l.show({ items: films("X") });
    }).toThrow("no key");
    expect(texts()).toEqual(["A"]);
    l.show({ items: films("A", "B") });
    expect(texts()).toEqual(["A", "B"]);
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
    const head = rows()[0]?.querySelector("td");
    expect(head?.colSpan).toBe(5);
    expect(head?.querySelector("h3")?.textContent).toBe("fine 1");
  });

  it("have a heading one level below the one the list stands under", () => {
    make({ by: { of: (f) => f.state ?? "", level: 2 } }).show({
      items: [{ id: "a", title: "A", state: "fine" }],
    });
    expect([...host.querySelectorAll("h2, h3")].map((el) => el.tagName)).toEqual(["H2"]);
  });
});

describe("a group's head", () => {
  it("counts the rows under it, not those that wait", () => {
    const l = make({
      by: { of: (f) => f.state ?? "", head: (name, items) => `${name} ${String(items.length)}` },
      go: (f) => `#${f.id}`,
    });
    const at = (...titles: string[]): Film[] =>
      films(...titles).map((f) => ({ ...f, state: "ok" }));
    l.show({ items: at("A") });
    host.querySelector("a")?.focus();
    l.show({ items: at("A", "B") });
    expect(texts()).toEqual(["ok 1", "A"]);
    offer()?.querySelector("button")?.click();
    expect(texts()).toEqual(["ok 2", "A", "B"]);
  });
});

describe("news while a person reads", () => {
  it("waits also when nothing would be left, and the focus stays in the list", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A") });
    host.querySelector("a")?.focus();
    l.show({ items: [] });
    expect(texts()).toEqual(["A"]);
    expect(host.querySelector(".cp-empty")).toBeNull();
    const show = offer()?.querySelector("button");
    show?.focus();
    show?.click();
    expect(texts()).toEqual([]);
    expect(document.activeElement).toBe(host.querySelector(".cp-empty"));
  });

  it("waits while a row's menu is open", async () => {
    const run = vi.fn();
    const l = make({ acts: () => ["a", "b"].map((name) => ({ name, label: name, run })) });
    l.show({ items: films("A", "B"), set: "" });
    await userEvent.click(rows()[1]?.querySelector("[aria-label='More for B']") as HTMLElement);
    await commands.move({ x: innerWidth - 2, y: innerHeight - 2 });
    l.show({ items: films("New", "A", "B"), set: "" });
    expect(texts().map((t) => t?.trim())).toEqual(["A", "B"]);
    l.show({ items: films("C"), set: "c" });
    host.querySelector<HTMLElement>("[data-act=a]")?.click();
    expect(run).not.toHaveBeenCalled();
  });

  it("draws once at the end, however often it came", () => {
    const title = vi.fn((f: Film) => f.title);
    const l = make({ row: { title }, go: (f) => `#${f.id}` });
    l.show({ items: films("A") });
    host.querySelector("a")?.focus();
    for (let i = 0; i < 40; i += 1) {
      l.show({ items: films("New", "A") });
    }
    title.mockClear();
    offer()?.querySelector("button")?.click();
    expect(texts()).toEqual(["New", "A"]);
    expect(title.mock.calls.length).toBeLessThan(12);
  });

  it("keeps the focus on its offer while the list changes its form", async () => {
    host.style.width = "900px";
    const l = make({ columns, go: (f) => `#${f.id}` });
    l.show({ items: films("A") });
    host.querySelector("a")?.focus();
    l.show({ items: films("B", "A") });
    offer()?.querySelector("button")?.focus();
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(texts()).toEqual(["A"]);
    expect(offer()?.contains(document.activeElement)).toBe(true);
  });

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

  it("still waits after that when the person has left meanwhile", async () => {
    host.style.width = "900px";
    const l = make({ columns });
    l.show({ items: films("A") });
    await over(rows()[0]);
    l.show({ items: films("B", "A") });
    await commands.move({ x: innerWidth - 2, y: innerHeight - 2 });
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(texts()).toEqual(["A"]);
    expect(offer()?.textContent).toBe("1 new rowShow");
  });

  it("offers a row that went without calling it new", () => {
    const l = make({ go: (f) => `#${f.id}` });
    l.show({ items: films("A", "B") });
    host.querySelector("a")?.focus();
    l.show({ items: films("A") });
    expect(texts()).toEqual(["A", "B"]);
    expect(offer()?.textContent).toBe("The list has changedShow");
  });

  it("takes a row away at once that a person has done something with, and holds the rest", async () => {
    const run = vi.fn(() => Promise.resolve());
    const l = make({ acts: () => [{ name: "drop", label: "Drop", run }] });
    const drop = (title: string): HTMLElement =>
      host.querySelector(`[aria-label="Drop ${title}"]`) as HTMLElement;
    l.show({ items: films("A", "B", "C") });
    drop("B").focus();
    await userEvent.keyboard("{Enter}");
    expect(run).toHaveBeenCalledOnce();
    l.show({ items: films("New", "A", "C") });
    expect(texts().map((t) => t?.replace("Drop", "").trim())).toEqual(["A", "C"]);
    expect(offer()?.textContent).toBe("1 new rowShow");
    expect(document.activeElement).toBe(drop("C"));
    // One that others take away waits as before.
    l.show({ items: films("New", "A") });
    expect(texts()).toHaveLength(2);
  });

  it("holds back a row that others take away after an act on it has failed, or was done and shown", async () => {
    const report = reports();
    let fails = true;
    const run = (): Promise<void> => (fails ? Promise.reject(new Error("no")) : Promise.resolve());
    const l = make({ acts: () => [{ name: "pin", label: "Pin", run }] });
    const pin = (title: string): HTMLElement =>
      host.querySelector(`[aria-label="Pin ${title}"]`) as HTMLElement;
    l.show({ items: films("A", "B", "C") });
    pin("A").focus();
    pin("A").click();
    await vi.waitFor(() => {
      expect(report).toHaveBeenCalledOnce();
    });
    l.show({ items: films("B", "C") });
    expect(rows()).toHaveLength(3);
    l.show({ items: films("A", "B", "C") });
    fails = false;
    pin("B").click();
    await frame();
    l.show({ items: films("A", "B", "C") });
    l.show({ items: films("A", "C") });
    expect(rows()).toHaveLength(3);
  });

  it("holds back a row that others take away after nothing was done with it, and praises nobody", async () => {
    const run = (): Promise<boolean> => Promise.resolve(false);
    const l = make({ acts: () => [{ name: "drop", label: "Drop", run }] });
    l.show({ items: films("A", "B") });
    const button = host.querySelector<HTMLElement>('[aria-label="Drop A"]');
    button?.focus();
    button?.click();
    await vi.waitFor(() => {
      expect(button?.dataset["asyncStatus"]).toBeUndefined();
    });
    l.show({ items: films("B") });
    expect(rows()).toHaveLength(2);
  });

  it("takes away at once all rows an act of several has run on, with the head of an empty group", async () => {
    const l = make({
      by: { of: (f) => f.state ?? "" },
      many: [{ name: "drop", label: "Drop", run: () => Promise.resolve() }],
    });
    const items = films("A", "B", "C").map((f, i) => ({ ...f, state: i === 2 ? "late" : "new" }));
    l.show({ items });
    for (const box of [...host.querySelectorAll<HTMLInputElement>("li input")].slice(0, 2)) {
      box.click();
    }
    const act = [...host.querySelectorAll("button")].find((b) => b.textContent.startsWith("Drop"));
    act?.focus();
    act?.click();
    await vi.waitFor(() => {
      expect(host.querySelector(".cp-batchbar")).toBeNull();
    });
    host.querySelector<HTMLElement>("li input")?.focus();
    l.show({ items: items.slice(2) });
    expect(rows()).toHaveLength(2);
    expect(offer()).toBeNull();
  });

  const dropOf = (title: string): HTMLElement =>
    host.querySelector(`[aria-label="Drop ${title}"]`) as HTMLElement;
  const drops = [{ name: "drop", label: "Drop", run: () => Promise.resolve() }];

  it("shows what is new when a person has taken the only row away", async () => {
    const l = make({ acts: () => drops });
    l.show({ items: films("A") });
    dropOf("A").focus();
    dropOf("A").click();
    await frame();
    l.show({ items: films("New") });
    expect(texts().join()).toContain("New");
  });

  it("shows a row at once again that a person has taken away and takes back", async () => {
    const l = make({ acts: () => drops });
    l.show({ items: films("A", "B") });
    dropOf("A").focus();
    dropOf("A").click();
    await frame();
    l.show({ items: films("B") });
    expect(rows()).toHaveLength(1);
    l.show({ items: films("A", "B") });
    expect(rows()).toHaveLength(2);
    expect(offer()).toBeNull();
    // One that others add waits as before.
    l.show({ items: films("New", "A", "B") });
    expect(rows()).toHaveLength(2);
  });

  it("takes a row away at once also when a reading has failed in between", async () => {
    const l = make({ acts: () => drops });
    l.show({ items: films("A", "B") });
    dropOf("A").focus();
    dropOf("A").click();
    await frame();
    l.show({ failed: "Offline." });
    l.show({ items: films("B") });
    expect(rows()).toHaveLength(1);
  });

  it("holds a row back that others take away after the list was read anew", async () => {
    const l = make({ acts: () => drops });
    l.show({ items: films("A", "B") });
    dropOf("A").click();
    await frame();
    l.show({});
    l.show({ items: films("A", "B") });
    dropOf("B").focus();
    l.show({ items: films("B") });
    expect(rows()).toHaveLength(2);
  });

  it("takes what is under a row of a tree away with it", async () => {
    const up = new Map([["Child", "a"]]);
    const l = make({
      acts: () => drops,
      parent: (f) => up.get(f.title),
      open: new Set(["a"]),
    });
    const items = films("A", "Child", "B");
    l.show({ items });
    expect(rows()).toHaveLength(3);
    dropOf("A").focus();
    dropOf("A").click();
    await frame();
    l.show({ items: items.slice(2) });
    expect(rows()).toHaveLength(1);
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
    expect([...host.querySelectorAll("thead th")].map((c) => c.textContent)).toEqual([
      "Title",
      "Size",
      "Found",
      "State",
    ]);
    expect([...host.querySelectorAll("tbody :is(td, th)")].map((c) => c.textContent)).toEqual([
      "Akira1,988",
      "4 GB",
      "todayby hand",
      "new",
    ]);
    expect(host.querySelectorAll<HTMLElement>("tbody :is(td, th)")[1]?.dataset["col"]).toBe("num");
    (host.querySelector("a") as HTMLElement).focus();
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(texts()).toEqual(["Akira1,9884 GB · today · by handnew"]);
    expect(document.activeElement?.textContent).toBe("Akira");
    host.style.width = "900px";
    await vi.waitFor(() => {
      expect(host.querySelectorAll("tbody :is(td, th)")).toHaveLength(4);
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

describe("a table's parts", () => {
  it("name the row by its title, and a head stands over all columns", () => {
    host.style.width = "900px";
    make({ columns, by: { of: () => "all" } }).show({ items: films("A") });
    expect(host.querySelector("tbody th[scope=row]")?.textContent).toBe("A");
    expect(host.querySelector<HTMLTableCellElement>("tbody td:has(h3)")?.colSpan).toBe(4);
  });

  it("tell the whole of a title and its line, which are cut where they have no room", () => {
    const link = { text: "Somebody", href: "#s" };
    const parts = (
      value: Column<Film>["value"],
      line: Column<Film>["value"],
      go?: (item: Film) => string,
    ): (string | null)[][] => {
      host.replaceChildren();
      host.style.width = "900px";
      make({
        columns: [{ head: "Title", value, line, kind: "title" }],
        ...(go !== undefined && { go }),
      }).show({ items: films("A") });
      return [...host.querySelectorAll(".cp-title-cell > .cp-cell-stack > *")].map((el) => [
        el.localName,
        el.textContent,
        el.getAttribute("data-cp-tip"),
        el.getAttribute("data-cp-tip-toggle"),
      ]);
    };
    expect(
      parts(
        (f) => f.title,
        () => ["2 GB", false, "by hand"],
        () => "#a",
      ),
    ).toEqual([
      ["a", "A", "A", null],
      ["button", "2 GB · by hand", "2 GB · by hand", ""],
    ]);
    expect(
      parts(
        (f) => f.title,
        () => null,
      ),
    ).toEqual([["button", "A", "A", ""]]);
    expect(
      parts(
        () => link,
        () => ["by", link],
      ),
    ).toEqual([
      ["span", "Somebody", null, null],
      ["small", "by · Somebody", null, null],
    ]);
  });

  it("keep several states of one cell apart", () => {
    host.style.width = "900px";
    make({
      columns: [
        { head: "Title", value: (f) => f.title },
        { head: "State", kind: "state", value: () => [{ state: "Failed" }, { state: "Pinned" }] },
      ],
    }).show({ items: films("A") });
    const [first, second] = [...host.querySelectorAll("td .cp-cluster > *")].map((el) =>
      el.getBoundingClientRect(),
    );
    expect((second?.left ?? 0) - (first?.right ?? 0)).toBeGreaterThan(3);
  });

  it("keep their elements when a second line comes", () => {
    host.style.width = "900px";
    const l = make({
      columns: [
        { head: "Title", value: (f) => f.title },
        { head: "By", value: () => ({ text: "Somebody", href: "#s" }), line: (f) => f.foundBy },
      ],
    });
    l.show({ items: films("A") });
    const link = host.querySelector("a");
    link?.focus();
    l.show({ items: [{ id: "a", title: "A", foundBy: "by hand" }] });
    expect(host.querySelector("small")?.textContent).toBe("by hand");
    expect(document.activeElement).toBe(link);
  });

  it("stay while the list is hidden for a while", async () => {
    host.style.width = "900px";
    make({ columns }).show({ items: films("A") });
    const table = host.querySelector("table");
    host.hidden = true;
    await frame();
    await frame();
    host.hidden = false;
    await frame();
    await frame();
    expect(host.querySelector("table")).toBe(table);
  });
});

describe("before there is anything", () => {
  // The clock the bones' shortest time is measured by, which a slow machine
  // would run past.
  const stopClock = (): void => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
  };

  it("shows bones only for a reading that takes its time, then the rows", async () => {
    stopClock();
    const l = make();
    l.show({});
    expect(host.querySelector("ul")).toBeNull();
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    expect(host.querySelector("ul")?.getAttribute("aria-busy")).toBe("true");
    l.show({ items: films("A") });
    expect(host.querySelector("[data-skeleton]")).not.toBeNull(); // no flash
    await vi.waitFor(() => {
      expect(texts()).toEqual(["A"]);
    });
    expect(host.querySelector("ul")?.hasAttribute("aria-busy")).toBe(false);
    l.show({ items: films("B") });
    expect(texts()).toEqual(["B"]);
  });

  it("shows what came last once the bones go, and offers nothing", async () => {
    stopClock();
    const l = make();
    l.show({});
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    await over(host.querySelector("ul"));
    l.show({ items: films("A") });
    l.show({ items: films("B", "A") });
    await vi.waitFor(() => {
      expect(texts()).toEqual(["B", "A"]);
    });
    expect(offer()).toBeNull();
  });

  it("goes on with the bones when another set is asked for meanwhile", async () => {
    const l = make({ columns });
    l.show({ set: "a" });
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    l.show({ items: films("A"), set: "a" });
    l.show({ set: "b" });
    await new Promise((done) => setTimeout(done, 450));
    host.style.width = "900px";
    await frame();
    await frame();
    expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    expect(texts().join("")).toBe("");
    l.show({ items: films("B"), set: "b" });
    await vi.waitFor(() => {
      expect(host.querySelector("tbody")?.textContent).toContain("B");
    });
  });

  it("keeps the bones when the list gets wider meanwhile, and draws the rows in the form of then", async () => {
    const l = make({ columns });
    l.show({});
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    host.style.width = "900px";
    await frame();
    await frame();
    expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    l.show({ items: films("A") });
    await vi.waitFor(() => {
      expect(host.querySelector("table")?.textContent).toContain("A");
    });
  });

  it("ends the bones with a failure, and they do not come back", async () => {
    const l = make();
    l.show({});
    l.show({ failed: "Offline." });
    await new Promise((done) => setTimeout(done, 300));
    expect(host.querySelector("[data-skeleton]")).toBeNull();
    expect(host.querySelector(".cp-notice")).not.toBeNull();
  });

  it("begins again to wait when what came was for another set", async () => {
    const l = make();
    l.show({ set: "a" });
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    l.show({ items: films("A"), set: "a" });
    l.show({ set: "b" });
    await new Promise((done) => setTimeout(done, 450));
    l.show({ failed: "Offline.", set: "b" });
    expect(host.querySelector("[data-skeleton]")).toBeNull();
    l.show({ items: films("B"), set: "b" });
    l.show({ items: films("C", "B"), set: "b" });
    expect(texts()).toEqual(["C", "B"]);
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

  it("leaves what it does not speak of as it was", async () => {
    const l = make({ more: () => Promise.resolve({}) });
    l.show({ items: films("A"), more: true, set: "a" });
    l.show({ items: films("A"), set: "a", failed: "Offline." });
    await frame();
    expect(host.querySelector(".cp-list-foot")).not.toBeNull();
    l.show({ failed: "Offline." });
    expect(texts()).toEqual(["A"]);
    l.show({ failed: "Offline.", set: "b" });
    expect(texts()).toEqual([]);
  });

  it("says the failure also after two rows had one key", () => {
    const l = make();
    l.show({ items: [...films("A"), ...films("A")] });
    l.show({ failed: "Offline." });
    expect(host.querySelector(".cp-notice")?.textContent).toContain("Offline.");
  });

  it("gives the focus to the rows once another try has brought them", () => {
    const l = make({
      go: (f) => `#${f.id}`,
      retry: () => {
        l.show({ items: films("A") });
      },
    });
    l.show({ failed: "Offline." });
    const again = host.querySelector<HTMLElement>(".cp-notice button");
    again?.focus();
    again?.click();
    expect(document.activeElement).toBe(host.querySelector("li a"));
  });

  it("says one thing when two go wrong", () => {
    make().show({ items: [...films("A"), ...films("A")], failed: "Offline." });
    expect(host.querySelectorAll(".cp-notice")).toHaveLength(1);
  });
});

describe("a tree", () => {
  interface Place {
    readonly id: string;
    readonly up?: string;
  }
  const places: Place[] = [
    { id: "web", up: "ui" },
    { id: "ui" },
    { id: "docs", up: "ui" },
    { id: "guide", up: "docs" },
    { id: "go" },
  ];
  const setup = (more: Partial<ListOptions<Place>> = {}): List<Place> =>
    list<Place>(host, {
      name: "Places",
      key: (p) => p.id,
      row: { title: (p) => p.id },
      parent: (p) => p.up,
      go: (p) => `#${p.id}`,
      empty: "None.",
      signal: life.signal,
      ...more,
    });
  const at = (): string[] =>
    rows().map(
      (r) => `${r.getAttribute("aria-level") ?? ""} ${r.querySelector("a")?.textContent ?? ""}`,
    );
  const turn = (name: string): void => {
    host.querySelector<HTMLElement>(`[aria-label="What is under ${name}"]`)?.click();
  };

  it("shows what is under a row once it is opened, and only a row with others under it opens", () => {
    setup().show({ items: places });
    expect(at()).toEqual(["1 ui", "1 go"]);
    expect(host.querySelectorAll("[aria-expanded]")).toHaveLength(1);
    turn("ui");
    expect(at()).toEqual(["1 ui", "2 web", "2 docs", "1 go"]);
    turn("docs");
    expect(at()).toEqual(["1 ui", "2 web", "2 docs", "3 guide", "1 go"]);
    turn("ui");
    expect(at()).toEqual(["1 ui", "1 go"]);
    turn("ui");
    expect(at()).toEqual(["1 ui", "2 web", "2 docs", "3 guide", "1 go"]);
  });

  it("stands as another one with the same set left it, and keeps the focus on the button", () => {
    const open = new Set(["ui"]);
    const l = setup({ open });
    l.show({ items: places });
    expect(at()).toHaveLength(4);
    const button = host.querySelector<HTMLElement>("[aria-label='What is under ui']");
    button?.focus();
    button?.click();
    expect(document.activeElement).toBe(button);
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(open.size).toBe(0);
    l.show({ items: [...places, { id: "new", up: "ui" }] });
    expect(at()).toHaveLength(2);
    expect(offer()).toBeNull();
  });

  it("marks what is open now", () => {
    setup({ current: (p) => p.id === "go" && "page" }).show({ items: places });
    expect(host.querySelector("[aria-current=page]")?.textContent).toBe("go");
    expect(host.querySelectorAll("[data-current]")).toHaveLength(1);
  });

  it("does not go together with groups or columns", () => {
    expect(() => setup({ by: { of: () => "" } })).toThrow(TypeError);
  });
});

describe("fields in the rows", () => {
  interface Repo {
    readonly id: string;
    readonly name: string;
    readonly served: boolean;
    readonly profile: string;
    readonly state?: string;
  }
  const repo = (id: string, more: Partial<Repo> = {}): Repo => ({
    id,
    name: id.toUpperCase(),
    served: false,
    profile: "small",
    ...more,
  });
  type Save = (changes: readonly Change<Repo>[]) => Promise<readonly Refusal[] | undefined>;
  const setup = (save: Save, more: Partial<ListOptions<Repo>> = {}): List<Repo> =>
    list<Repo>(host, {
      name: "Repositories",
      key: (r) => r.id,
      columns: [
        { head: "Name", value: (r) => r.name },
        {
          head: "Served",
          value: (r) => r.served && "yes",
          field: {
            name: "served",
            value: (r) => r.served,
            closed: (r) => (r.state === "public" ? "It is public." : undefined),
          },
        },
        {
          head: "Profile",
          value: (r) => r.profile,
          field: {
            name: "profile",
            value: (r) => r.profile,
            choices: () => ["small", "large"].map((v) => ({ value: v, text: v })),
          },
        },
        { head: "State", value: (r) => r.state },
      ],
      save,
      empty: "None.",
      signal: life.signal,
      ...more,
    });
  const later = (): {
    save: Save;
    done: (refusals?: readonly Refusal[]) => void;
    calls: (readonly Change<Repo>[])[];
  } => {
    let done: (refusals?: readonly Refusal[]) => void = () => undefined;
    const calls: (readonly Change<Repo>[])[] = [];
    return {
      calls,
      save: (changes) => {
        calls.push(changes);
        return new Promise((ok) => {
          done = ok;
        });
      },
      done: (refusals) => {
        done(refusals);
      },
    };
  };
  const counted = (): string | undefined =>
    saveBar()?.querySelector("[data-part=count]")?.textContent;
  const saveBar = (): HTMLElement | null => host.querySelector(".cp-savebar");
  const press = (name: string): void => {
    [...(saveBar()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === name)?.click();
  };
  const tick = (row: number): HTMLInputElement =>
    rows()[row]?.querySelector("input[type=checkbox]") as HTMLInputElement;
  const choice = (row: number): HTMLSelectElement =>
    rows()[row]?.querySelector("select") as HTMLSelectElement;
  const choose = (row: number, value: string): void => {
    const el = choice(row);
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  it.each([
    ["rows", "600px"],
    ["a table", "900px"],
  ])("are saved together, in %s", async (_, width) => {
    host.style.width = width;
    const save = vi.fn((changes: readonly Change<Repo>[]) => {
      l.show({
        items: [
          repo("a", { served: true, profile: "large" }),
          repo("b", { served: true }),
          repo("c"),
        ],
      });
      expect(changes).toHaveLength(2);
      return Promise.resolve(undefined);
    });
    const l = setup(save);
    l.show({ items: [repo("a"), repo("b"), repo("c")] });
    expect(saveBar()).toBeNull();
    expect(tick(0).getAttribute("aria-label")).toBe("Served, A");
    tick(0).click();
    choose(0, "large");
    tick(1).click();
    tick(2).click();
    tick(2).click();
    expect(saveBar()?.querySelector("[data-part=count]")?.textContent).toBe("3 unsaved changes");
    press("Save");
    await vi.waitFor(() => {
      expect(saveBar()).toBeNull();
    });
    expect(save.mock.calls[0]?.[0].map(({ key, values }) => [key, values])).toEqual([
      ["a", { served: true, profile: "large" }],
      ["b", { served: true }],
    ]);
    expect(tick(0).checked).toBe(true);
  });

  describe("that are saved at once", () => {
    const flip = (row: number): HTMLInputElement =>
      rows()[row]?.querySelector("input[role=switch]") as HTMLInputElement;
    const note = (row: number): string | undefined =>
      rows()[row]?.querySelector(".cp-field-error")?.textContent;

    it("are switches, send one change and need no bar", async () => {
      host.style.width = "900px";
      const { save, done, calls } = later();
      const l = setup(save, { each: true });
      l.show({ items: [repo("a"), repo("b")] });
      flip(0).click();
      expect(calls[0]?.map(({ key, values }) => [key, values])).toEqual([["a", { served: true }]]);
      expect([flip(0).checked, flip(0).className]).toEqual([true, "cp-switch"]);
      expect(saveBar()).toBeNull();
      // One that is made meanwhile goes after it, and one that is taken back
      // before its turn is sent as it stands then.
      flip(1).click();
      choose(1, "large");
      expect(calls).toHaveLength(1);
      l.show({ items: [repo("a", { served: true }), repo("b")] });
      done();
      await vi.waitFor(() => {
        expect(calls).toHaveLength(2);
      });
      expect(calls[1]?.map(({ key, values }) => [key, values])).toEqual([
        ["b", { served: true, profile: "large" }],
      ]);
      l.show({
        items: [repo("a", { served: true }), repo("b", { served: true, profile: "large" })],
      });
      done();
      await frame();
      expect(calls).toHaveLength(2);
      expect([flip(1).checked, choice(1).value]).toEqual([true, "large"]);
    });

    it("go back when they are refused, with the reason under them, until they are changed again", async () => {
      host.style.width = "900px";
      const { save, done, calls } = later();
      setup(save, { each: true }).show({ items: [repo("a"), repo("b")] });
      flip(0).click();
      done([{ key: "a", field: "served", text: "It has no address." }]);
      await vi.waitFor(() => {
        expect(note(0)).toBe("It has no address.");
      });
      expect(flip(0).checked).toBe(false);
      expect(note(1)).toBeUndefined();
      expect(flip(0).getAttribute("aria-invalid")).toBe("true");
      flip(0).click();
      expect(note(0)).toBeUndefined();
      expect(calls).toHaveLength(2);
      // Nothing of a refused call was saved, and the reason stands where it is.
      flip(1).click();
      choose(1, "large");
      done();
      await vi.waitFor(() => {
        expect(calls).toHaveLength(3);
      });
      done([{ key: "b", field: "served", text: "It has no address." }]);
      await vi.waitFor(() => {
        expect(flip(1).checked).toBe(false);
      });
      expect(choice(1).value).toBe("small");
      expect(rows()[1]?.querySelectorAll(".cp-field-error")).toHaveLength(1);
    });

    it("send what was changed again while the first one was refused", async () => {
      host.style.width = "900px";
      const { save, done, calls } = later();
      const sizes = ["small", "large", "huge"].map((v) => ({ value: v, text: v }));
      setup(save, {
        each: true,
        columns: [
          { head: "Name", value: (r) => r.name },
          {
            head: "Profile",
            value: (r) => r.profile,
            field: { name: "profile", value: (r) => r.profile, choices: () => sizes },
          },
        ],
      }).show({ items: [repo("a")] });
      choose(0, "large");
      choose(0, "huge");
      done([{ text: "Not large." }]);
      await vi.waitFor(() => {
        expect(calls).toHaveLength(2);
      });
      expect(calls[1]?.[0]?.values).toEqual({ profile: "huge" });
      expect(choice(0).value).toBe("huge");
    });

    it("go back when nobody answers, and keep what was changed again meanwhile", async () => {
      host.style.width = "900px";
      const errors: string[] = [];
      window.addEventListener(
        "error",
        (event) => {
          event.preventDefault();
          errors.push((event.error as Error).message);
        },
        { signal: life.signal },
      );
      const fails: ((error: Error) => void)[] = [];
      const values: unknown[] = [];
      setup(
        (changes) => {
          values.push(changes[0]?.values);
          return new Promise((_, no) => {
            fails.push(no);
          });
        },
        { each: true },
      ).show({ items: [repo("a")] });
      choose(0, "large");
      flip(0).click();
      flip(0).click();
      flip(0).click();
      fails[0]?.(new Error("no line"));
      await vi.waitFor(() => {
        expect(fails).toHaveLength(2);
      });
      expect(errors).toEqual(["no line"]);
      expect(values).toEqual([{ profile: "large" }, { served: true }]);
      expect(choice(0).value).toBe("small");
      expect(note(0)).toBe("This could not be saved. Try again.");
      expect(flip(0).checked).toBe(true);
    });
  });

  it("say their value once, in the field", () => {
    host.style.width = "600px";
    const l = setup(() => Promise.resolve(undefined));
    l.show({ items: [repo("a", { served: true, state: "private" })] });
    expect(tick(0).checked).toBe(true);
    expect(rows()[0]?.textContent).toContain("private");
    expect(rows()[0]?.textContent).not.toContain("yes");
  });

  it("ask before a person leaves for another page with changes, and not for another search", async () => {
    const l = setup(() => Promise.resolve(undefined));
    l.show({ items: [repo("a")] });
    expect(await leavePage("/another")).toBe(true);
    tick(0).click();
    expect(await leavePage(`${location.pathname}?q=x`)).toBe(true);
    expect(tick(0).checked).toBe(true);
    const go = leavePage("/another");
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open]")?.textContent).toContain("Discard 1 change");
    });
    document.querySelector<HTMLElement>("dialog[open] button[value=confirm]")?.click();
    expect(await go).toBe(true);
    expect(tick(0).checked).toBe(false);
  });

  it("praise nobody for a save that was refused", async () => {
    const l = setup(() => Promise.resolve([{ text: "Not now." }]));
    l.show({ items: [repo("a")] });
    tick(0).click();
    const button = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save");
    button?.click();
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Not now.");
    });
    await vi.waitFor(() => {
      expect(button?.dataset["asyncStatus"]).toBeUndefined();
    });
    expect(tick(0).checked).toBe(true);
  });

  it("praise nobody either when the news has done a part of a refused save", async () => {
    const l = setup(() => {
      l.show({ items: [repo("a", { served: true }), repo("b")] });
      return Promise.resolve([{ key: "a", field: "served", text: "Not now." }]);
    });
    l.show({ items: [repo("a"), repo("b")] });
    tick(0).click();
    tick(1).click();
    const button = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save");
    button?.click();
    await frame();
    expect(button?.dataset["asyncStatus"]).not.toBe("success");
    expect(tick(1).checked).toBe(true);
  });

  it("keep a change through news and another set, and count those out of view", () => {
    const l = setup(() => Promise.resolve(undefined));
    l.show({ items: [repo("a"), repo("b")], set: "" });
    tick(0).click();
    l.show({ items: [repo("a", { name: "A2", state: "new" }), repo("b")], set: "" });
    expect(rows()[0]?.textContent).toContain("A2");
    expect(tick(0).checked).toBe(true);
    l.show({ items: [repo("b")], set: "b" });
    expect(saveBar()?.textContent).toContain("1 unsaved change, 1 not in view");
    l.show({ items: [repo("a"), repo("b")], set: "" });
    expect(tick(0).checked).toBe(true);
    press("Discard");
    expect(tick(0).checked).toBe(false);
    expect(saveBar()).toBeNull();
  });

  it("have nothing left to save when the server says the same, and lose a change that cannot be made any more", () => {
    const l = setup(() => Promise.resolve(undefined));
    l.show({ items: [repo("a"), repo("b")] });
    tick(0).click();
    tick(1).click();
    l.show({ items: [repo("a", { served: true }), repo("b")] });
    expect(saveBar()?.textContent).toContain("1 unsaved change");
    l.show({ items: [repo("a", { served: true }), repo("b", { state: "public" })] });
    expect(saveBar()).toBeNull();
    expect(tick(1).disabled).toBe(true);
    expect(rows()[1]?.textContent).toContain("It is public.");
    expect(heard()).toEqual(["1 change is gone, since it cannot be made any more"]);
  });

  it("say at the field why it was refused, and lose nothing", async () => {
    const save = vi.fn<Save>(() =>
      Promise.resolve([
        { key: "a", field: "profile", text: "There is no such profile." },
        { text: "Nothing was saved." },
      ]),
    );
    const l = setup(save);
    l.show({ items: [repo("a"), repo("b")] });
    choose(0, "large");
    press("Save");
    await vi.waitFor(() => {
      expect(rows()[0]?.textContent).toContain("There is no such profile.");
    });
    expect(choice(0).getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(choice(0).getAttribute("aria-describedby") ?? "")?.textContent,
    ).toBe("There is no such profile.");
    expect(saveBar()?.textContent).toContain("Nothing was saved.");
    expect(choice(0).value).toBe("large");
    expect(heard()).toEqual(["Profile, A: There is no such profile. Nothing was saved."]);
    choose(0, "small");
    expect(rows()[0]?.textContent).not.toContain("There is no such profile.");
    expect(saveBar()).toBeNull();
  });

  it("keep what was changed while the others were being saved", async () => {
    let done: () => void = () => undefined;
    const l = setup(
      () =>
        new Promise((ok) => {
          done = () => {
            ok(undefined);
          };
        }),
    );
    l.show({ items: [repo("a"), repo("b")] });
    tick(0).click();
    press("Save");
    tick(1).click();
    done();
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("1 unsaved change");
    });
    expect(tick(1).checked).toBe(true);
  });

  it("stand after the foot, so further rows still come in, are counted and take the focus", async () => {
    const more = vi.fn(() => Promise.resolve({ items: [repo("a"), repo("b")], more: true }));
    const l = setup(() => Promise.resolve(undefined), { more });
    l.show({ items: [repo("a")], more: true, set: "" });
    tick(0).click();
    const foot = (): HTMLElement | null => host.querySelector(".cp-list-foot button");
    foot()?.focus();
    foot()?.click();
    await vi.waitFor(() => {
      expect(rows()[1]?.contains(document.activeElement)).toBe(true);
    });
    expect(heard()).toContain("1 more row");
    l.show({ items: [repo("c")], more: true, set: "c" });
    expect(rows()).toHaveLength(1);
    expect(foot()).not.toBeNull();
  });

  it("keep what was changed back while it was being saved", async () => {
    const { save, done } = later();
    const l = setup(save);
    l.show({ items: [repo("a")] });
    tick(0).click();
    press("Save");
    tick(0).click();
    l.show({ items: [repo("a", { state: "news" })] });
    expect(tick(0).checked).toBe(false);
    l.show({ items: [repo("a", { served: true })] });
    done();
    await vi.waitFor(() => {
      expect(counted()).toBe("1 unsaved change");
    });
    expect(tick(0).checked).toBe(false);
  });

  it("are sent with the item as it was at the first change, and with today's after a refusal", async () => {
    const { save, done, calls } = later();
    const l = setup(save);
    l.show({ items: [repo("a", { state: "version 1" })] });
    tick(0).click();
    l.show({ items: [repo("a", { state: "version 2" })] });
    press("Save");
    expect(calls[0]?.[0]?.item.state).toBe("version 1");
    done([{ text: "Somebody else changed it." }]);
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("Somebody else changed it.");
    });
    press("Save");
    expect(calls[1]?.[0]?.item.state).toBe("version 2");
  });

  it("keep the first item also when the same field is changed again, and when another row is saved", async () => {
    const { save, done, calls } = later();
    const l = setup(save);
    const at = (state: string): Repo[] => [repo("a"), repo("b", { state })];
    l.show({ items: at("version 1") });
    choose(1, "large");
    l.show({ items: at("version 2") });
    choose(1, "small");
    choose(1, "large");
    expect(counted()).toBe("1 unsaved change");
    press("Save");
    expect(calls[0]?.[0]?.item.state).toBe("version 2"); // it was given up in between
    done();
    await vi.waitFor(() => {
      expect(saveBar()).toBeNull();
    });
    tick(0).click();
    press("Save");
    tick(1).click();
    l.show({ items: at("version 3") });
    done([{ text: "No." }]);
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("No.");
    });
    press("Save");
    expect(calls[2]?.find(({ key }) => key === "b")?.item.state).toBe("version 2");
  });

  it("keep the first item when a choice is changed to a third one", () => {
    const { save, calls } = later();
    const three = ["small", "large", "huge"].map((v) => ({ value: v, text: v }));
    const l = setup(save, {
      columns: [
        {
          head: "Profile",
          value: (r) => r.profile,
          field: { name: "profile", value: (r) => r.profile, choices: () => three },
        },
        { head: "Name", value: (r) => r.name },
      ],
    });
    l.show({ items: [repo("a", { state: "version 1" })] });
    choose(0, "large");
    l.show({ items: [repo("a", { state: "version 2" })] });
    choose(0, "huge");
    press("Save");
    expect(calls[0]?.[0]).toMatchObject({
      item: { state: "version 1" },
      values: { profile: "huge" },
    });
  });

  it("are still there after a refusal, whatever was pressed meanwhile", async () => {
    const { save, done } = later();
    const l = setup(save);
    l.show({ items: [repo("a")] });
    tick(0).click();
    press("Save");
    tick(0).click();
    tick(0).click();
    done([{ key: "a", field: "served", text: "Not now." }]);
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("Not now.");
    });
    expect(tick(0).checked).toBe(true);
    expect(counted()).toBe("1 unsaved change");
  });

  it("send the newest item a person saw when they save again without going back to its row", async () => {
    const { save, done, calls } = later();
    const l = setup(save);
    l.show({ items: [repo("a", { state: "version 1" })], set: "" });
    tick(0).click();
    press("Save");
    l.show({ items: [repo("a", { state: "version 2" })], set: "" });
    l.show({ items: [repo("b")], set: "b" });
    done([{ text: "No." }]);
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("No.");
    });
    press("Save");
    expect(calls[1]?.[0]?.item.state).toBe("version 2");
  });

  it("take today's item after a refusal also when its row was out of view then", async () => {
    const { save, done, calls } = later();
    const l = setup(save);
    const at = (state: string): Repo[] => [repo("a", { state })];
    l.show({ items: at("version 1"), set: "" });
    tick(0).click();
    press("Save");
    l.show({ items: at("version 2"), set: "" });
    l.show({ items: [repo("b")], set: "b" });
    done([{ text: "No." }]);
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("No.");
    });
    l.show({ items: at("version 3"), set: "" });
    press("Save");
    expect(calls[1]?.[0]?.item.state).toBe("version 3");
  });

  it("are not sent a second time while they are on their way", async () => {
    const { save, done, calls } = later();
    const l = setup(save);
    l.show({ items: [repo("a"), repo("b")] });
    tick(0).click();
    press("Save");
    press("Discard");
    tick(1).click();
    press("Save");
    expect(calls).toHaveLength(1);
    done();
    await frame();
    press("Save");
    expect(calls).toHaveLength(2);
  });

  it("say every reason in the bar, also for a row out of view, and none for a change that is gone", async () => {
    const { save, done } = later();
    const l = setup(save);
    l.show({ items: [repo("a"), repo("b")], set: "" });
    choose(0, "large");
    tick(1).click();
    press("Save");
    l.show({ items: [repo("b")], set: "b" });
    done([
      { key: "a", field: "profile", text: "It is gone." },
      { key: "b", text: "It is locked." },
    ]);
    await vi.waitFor(() => {
      expect(saveBar()?.textContent).toContain("Profile, A: It is gone.");
    });
    expect(saveBar()?.textContent).toContain("B: It is locked.");
    l.show({ items: [repo("a", { profile: "large" }), repo("b")], set: "" });
    expect(host.textContent).not.toContain("It is gone.");
    expect(choice(0).hasAttribute("aria-invalid")).toBe(false);
  });

  it("lose a choice that cannot be made any more", () => {
    let all = ["small", "large"];
    const l = setup(() => Promise.resolve(undefined), {
      columns: [
        { head: "Name", value: (r) => r.name },
        {
          head: "Profile",
          value: (r) => r.profile,
          line: () => "a line",
          field: {
            name: "profile",
            value: (r) => r.profile,
            choices: () => all.map((v) => ({ value: v, text: v })),
          },
        },
      ],
    });
    l.show({ items: [repo("a")] });
    expect(rows()[0]?.textContent).toContain("a line");
    choose(0, "large");
    all = ["small"];
    l.show({ items: [repo("a")] });
    expect(saveBar()).toBeNull();
    expect(choice(0).value).toBe("small");
  });

  it("are counted in a group's heading as they stand", () => {
    const l = setup(() => Promise.resolve(undefined), {
      by: {
        of: () => "all",
        head: (_, items, now) =>
          `${String(items.filter((r) => now(r)["served"] === true).length)} of ${String(items.length)}`,
      },
    });
    l.show({ items: [repo("a", { served: true }), repo("b")] });
    expect(host.querySelector("h3")?.textContent).toBe("1 of 2");
    tick(2).click();
    expect(host.querySelector("h3")?.textContent).toBe("2 of 2");
  });

  it("give the focus away when the field that has it is closed", () => {
    const l = setup(() => Promise.resolve(undefined), { go: (r) => `#${r.id}` });
    l.show({ items: [repo("a")] });
    tick(0).focus();
    l.show({ items: [repo("a", { state: "public" })] });
    expect(document.activeElement).toBe(rows()[0]?.querySelector("a"));
  });

  it("can be given up while other rows are being read, and what stands stays", async () => {
    const l = setup(() => Promise.resolve(undefined));
    l.show({ items: [repo("a")], set: "" });
    tick(0).click();
    l.show({ set: "b" });
    press("Discard");
    expect(rows()).toHaveLength(1);
    tick(0).click();
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    press("Discard");
    expect(host.querySelector("[data-skeleton]")).not.toBeNull();
  });

  it("give the focus back to the row", () => {
    setup(() => Promise.resolve(undefined)).show({ items: [repo("a"), repo("b")] });
    tick(1).click();
    const discard = [...(saveBar()?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Discard",
    );
    discard?.focus();
    discard?.click();
    expect(rows()[1]?.contains(document.activeElement)).toBe(true);
  });
});

describe("the order", () => {
  const sortable: ListOptions<Film>["columns"] = [
    { head: "Title", kind: "title", value: (f) => f.title, sort: "title" },
    { head: "Year", kind: "number", value: (f) => f.year, sort: (f) => f.year },
    { head: "State", value: (f) => f.state },
  ];
  const three: Film[] = [
    { id: "a", title: "A", year: 1990 },
    { id: "b", title: "B" },
    { id: "c", title: "C", year: 988 },
  ];
  const head = (name: string): HTMLElement =>
    [...host.querySelectorAll<HTMLElement>("thead .cp-sort")].find(
      (b) => b.textContent === name,
    ) as HTMLElement;
  const titles = (): (string | null | undefined)[] =>
    rows().map((r) => r.querySelector(".cp-cell-stack")?.firstElementChild?.textContent);

  it("is the list's own for a value, with what has none at the end both ways", () => {
    host.style.width = "900px";
    const order = vi.fn();
    const l = make({ columns: sortable, order });
    l.show({ items: three });
    expect(host.querySelectorAll("thead .cp-sort")).toHaveLength(2);
    head("Year").click();
    expect(titles()).toEqual(["C", "A", "B"]);
    expect(head("Year").parentElement?.getAttribute("aria-sort")).toBe("ascending");
    head("Year").click();
    expect(titles()).toEqual(["A", "C", "B"]);
    expect(head("Year").parentElement?.getAttribute("aria-sort")).toBe("descending");
    expect(heard()).toEqual(["Sorted by Year, ascending", "Sorted by Year, descending"]);
    l.show({ items: [...three, { id: "d", title: "D", year: 1989 }] });
    expect(titles()).toEqual(["A", "D", "C", "B"]);
    expect(order).not.toHaveBeenCalled();
  });

  it("is only told for a name of the server's, and shown once its rows are there", () => {
    host.style.width = "900px";
    const order = vi.fn();
    const l = make({ columns: sortable, order, go: (f) => `#${f.id}` });
    l.show({ items: three, order: { by: "title", down: false } });
    expect(head("Title").parentElement?.getAttribute("aria-sort")).toBe("ascending");
    head("Title").focus();
    head("Title").click();
    expect(order.mock.calls).toEqual([[{ by: "title", down: true }]]);
    expect(titles()).toEqual(["A", "B", "C"]);
    l.show({ items: three.toReversed(), order: { by: "title", down: true } });
    expect(titles()).toEqual(["C", "B", "A"]); // not behind an offer
    expect(head("Title").parentElement?.getAttribute("aria-sort")).toBe("descending");
    expect(document.activeElement).toBe(head("Title"));
    expect(heard()).toEqual(["Sorted by Title, descending"]);
  });

  it("can be chosen while the rows are still being read", async () => {
    host.style.width = "900px";
    const l = make({ columns: sortable });
    l.show({});
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    head("Year").click();
    expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    l.show({ items: three });
    await vi.waitFor(() => {
      expect(titles()).toEqual(["C", "A", "B"]);
    });
  });

  it("takes in the news that waited, and its offer goes", () => {
    host.style.width = "900px";
    const l = make({ columns: sortable, go: (f) => `#${f.id}` });
    l.show({ items: three });
    host.querySelector("a")?.focus();
    l.show({ items: [{ id: "d", title: "D", year: 1 }, ...three] });
    expect(offer()).not.toBeNull();
    head("Year").click();
    expect(titles()).toEqual(["D", "C", "A", "B"]);
    expect(offer()).toBeNull();
  });

  it("has no menu above a table, whose heads do it", () => {
    host.style.width = "900px";
    make({ columns: sortable }).show({ items: three });
    expect(host.querySelector("select")).toBeNull();
  });

  it("goes back to the server's when that is chosen again", () => {
    host.style.width = "900px";
    const order = vi.fn();
    const l = make({ columns: sortable, order });
    l.show({ items: three, order: { by: "title", down: false } });
    head("Year").click();
    expect(titles()).toEqual(["C", "A", "B"]);
    head("Title").click();
    expect(titles()).toEqual(["A", "B", "C"]);
    expect(host.querySelector("[aria-sort]")).toBe(head("Title").parentElement);
    expect(order).not.toHaveBeenCalled();
  });

  it("gives up the list's own when the server's changes", () => {
    host.style.width = "900px";
    const l = make({ columns: sortable, order: () => undefined });
    l.show({ items: three, order: { by: "title", down: false } });
    head("Year").click();
    expect(host.querySelectorAll("[aria-sort]")).toHaveLength(1);
    l.show({ items: three.toReversed(), order: { by: "title", down: true } });
    expect(titles()).toEqual(["C", "B", "A"]);
    expect(host.querySelector("[aria-sort]")).toBe(head("Title").parentElement);
  });

  it("stands above the rows on a narrow page", () => {
    host.style.width = "400px";
    make({ columns: sortable }).show({ items: three });
    const choice = host.querySelector("select") as HTMLSelectElement;
    expect([...choice.options].map((o) => o.textContent)).toEqual([
      "Default order",
      "Title",
      "Year",
    ]);
    expect(host.querySelector(".cp-list-order button")).toBeNull();
    choice.value = "1";
    choice.dispatchEvent(new Event("change", { bubbles: true }));
    expect(titles()).toEqual(["C", "A", "B"]);
    expect(choice.value).toBe("1");
    host.querySelector<HTMLElement>(".cp-list-order button")?.click();
    expect(titles()).toEqual(["A", "C", "B"]);
  });
});

describe("the terms in force", () => {
  const terms = [
    { name: "kind", text: "Kind: TV" },
    { name: "year", text: "Year: 1988" },
    { name: "by", text: "By: me" },
  ];
  const chips = (): HTMLElement[] => [
    ...host.querySelectorAll<HTMLElement>(".cp-active-filters > .cp-token"),
  ];

  it("stand above the list and are told only, until the app has taken one away", async () => {
    const left = vi.fn();
    const l = make({ terms: left });
    l.show({ items: films("A"), set: "kyb", terms });
    expect(chips().map((c) => c.textContent)).toEqual(["Kind: TV", "Year: 1988", "By: me"]);
    const remove = chips()[1]?.querySelector("button");
    expect(remove?.getAttribute("aria-label")).toBe("Remove Year: 1988");
    remove?.focus();
    await userEvent.keyboard("{Delete}");
    expect(left.mock.calls).toEqual([[["kind", "by"]]]);
    expect(chips()).toHaveLength(3);
    l.show({
      items: films("A", "B"),
      set: "kb",
      terms: terms.filter(({ name }) => name !== "year"),
    });
    expect(chips()).toHaveLength(2);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove By: me");
  });

  it("are taken away one after another without waiting for the app", () => {
    const left = vi.fn();
    const l = make({ terms: left });
    l.show({ items: films("A"), set: "kyb", terms });
    chips()[0]?.querySelector("button")?.click();
    chips()[1]?.querySelector("button")?.click();
    expect(left.mock.calls).toEqual([[["year", "by"]], [["by"]]]);
    l.show({ items: films("A"), set: "yb", terms: terms.slice(1) });
    l.show({ items: films("A"), set: "b", terms: terms.slice(2) });
    l.show({ items: films("A"), set: "kb", terms: terms.filter(({ name }) => name !== "year") });
    chips()[1]?.querySelector("button")?.click();
    expect(left).toHaveBeenLastCalledWith(["kind"]);
  });

  it("go together, and the focus goes to what is there then", () => {
    const l = make({
      terms: (left) => {
        expect(left).toEqual([]);
        l.show({ items: films("A"), set: "" });
      },
      go: (f) => `#${f.id}`,
    });
    l.show({ items: [], set: "k", terms });
    const clear = host.querySelector<HTMLElement>(".cp-active-filters > .cp-button");
    clear?.focus();
    clear?.click();
    expect(host.querySelector(".cp-active-filters")).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("li a"));
  });

  it("have no button when the app cannot take them away", () => {
    make().show({ items: films("A"), terms });
    expect(chips()).toHaveLength(3);
    expect(host.querySelectorAll(".cp-active-filters button")).toHaveLength(0);
  });
});

describe("a row that opens", () => {
  const lives: {
    item: Film;
    signal: AbortSignal;
    host: HTMLElement;
    news: ReturnType<typeof vi.fn>;
  }[] = [];
  const unfold: ListOptions<Film>["unfold"] = {
    open: (at, item, signal) => {
      expect(at.isConnected).toBe(true);
      const input = document.createElement("input");
      at.append(`About ${item.title}`, input);
      const news = vi.fn();
      lives.push({ item, signal, host: at, news });
      return news;
    },
    has: (f) => f.state !== "bare",
  };
  const opener = (n: number): HTMLElement =>
    rows()[n]?.querySelector("[aria-expanded]") as HTMLElement;
  const details = (): HTMLElement[] => [
    ...host.querySelectorAll<HTMLElement>("[data-part=detail]:not([data-cp-leaving])"),
  ];
  beforeEach(() => {
    lives.length = 0;
  });

  it.each([
    ["rows", "600px"],
    ["a table", "900px"],
  ])("shows what the app draws, in %s, until it is closed", async (_, width) => {
    host.style.width = width;
    const l = make({ columns, unfold });
    l.show({ items: [...films("A", "B"), { id: "c", title: "C", state: "bare" }] });
    expect(opener(2)).toBeNull();
    expect(rows()[2]?.childElementCount).toBe(rows()[1]?.childElementCount);
    expect(opener(0).getAttribute("aria-label")).toBe("Details of A");
    opener(0).focus();
    opener(0).click();
    expect(details().map((d) => d.textContent)).toEqual(["About A"]);
    expect(opener(0).getAttribute("aria-expanded")).toBe("true");
    expect(opener(0).getAttribute("aria-controls")).toBe(details()[0]?.id);
    expect(document.activeElement).toBe(opener(0));
    opener(0).click();
    expect(details()).toHaveLength(0);
    expect(lives[0]?.signal.aborted).toBe(true);
    expect(opener(0).hasAttribute("aria-controls")).toBe(false);
    await frame();
  });

  it("gives it the item's news, and ends it with the item", () => {
    const l = make({ unfold });
    const b = films("B");
    l.show({ items: [...films("A"), ...b] });
    opener(0).click();
    l.show({ items: [{ id: "a", title: "A2" }, ...b] });
    expect(lives).toHaveLength(1);
    expect(lives[0]?.news.mock.calls).toEqual([[{ id: "a", title: "A2" }]]);
    l.show({ items: b });
    expect(lives[0]?.signal.aborted).toBe(true);
  });

  it("keeps what was typed, and the focus, when the list changes its form or its order", async () => {
    host.style.width = "900px";
    const l = make({ columns, unfold });
    l.show({ items: films("A", "B") });
    opener(0).click();
    const input = details()[0]?.querySelector("input") as HTMLInputElement;
    input.value = "typed";
    input.focus();
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    expect(details()[0]?.querySelector("input")).toBe(input);
    expect(document.activeElement).toBe(input);
    l.show({ items: films("B", "A"), set: "turned" });
    expect(details()[0]?.closest("li")).toBe(rows()[1]);
    expect(input.value).toBe("typed");
    expect(lives).toHaveLength(1);
  });

  it("keeps what was typed through the bones of another search that finds the row too", async () => {
    const l = make({ unfold });
    l.show({ items: films("A"), set: "" });
    opener(0).click();
    const input = details()[0]?.querySelector("input") as HTMLInputElement;
    input.value = "typed";
    l.show({ set: "b" });
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    l.show({ failed: "Offline.", set: "b" });
    expect(rows()).toHaveLength(0);
    l.show({ items: films("B", "A"), set: "b" });
    await vi.waitFor(() => {
      expect(details()[0]?.querySelector("input")).toBe(input);
    });
    expect(lives[0]?.signal.aborted).toBe(false);
    l.show({ items: films("C"), set: "c" });
    expect(lives[0]?.signal.aborted).toBe(true);
  });

  it("stays open while it is out of view", async () => {
    host.style.width = "900px";
    make({ columns, unfold }).show({
      items: films(...Array.from({ length: 500 }, (_, i) => `F${String(i)}`)),
    });
    opener(0).click();
    (document.activeElement as HTMLElement).blur();
    host.scrollIntoView({ block: "end" });
    await vi.waitFor(() => {
      expect(details()).toHaveLength(0);
    });
    expect(lives[0]?.signal.aborted).toBe(false);
    scrollTo(0, 0);
    await vi.waitFor(() => {
      expect(details().map((d) => d.textContent)).toEqual(["About F0"]);
    });
    expect(lives).toHaveLength(1);
  });

  it.each([
    ["rows", "600px"],
    ["a table", "900px"],
  ])("closes when there is nothing to open any more, in %s", async (_, width) => {
    host.style.width = width;
    const l = make({ columns, unfold });
    l.show({ items: films("A", "B") });
    opener(0).click();
    l.show({ items: [{ id: "a", title: "A", state: "bare" }, ...films("B")] });
    expect(lives[0]?.signal.aborted).toBe(true);
    await frame();
    expect(details()).toHaveLength(0);
    expect(opener(0)).toBeNull();
  });

  it("ends with the list", () => {
    make({ unfold }).show({ items: films("A") });
    opener(0).click();
    life.abort();
    expect(lives[0]?.signal.aborted).toBe(true);
  });

  it("says so when the app cannot fill it", () => {
    const report = reports();
    make({
      unfold: {
        open: () => {
          throw new Error("no");
        },
      },
    }).show({ items: films("A") });
    opener(0).click();
    expect(details()[0]?.textContent).toBe("This row cannot be shown.");
    expect(report).toHaveBeenCalled();
  });
});

describe("what a person who does not see it hears", () => {
  it("is a failure, once, and again after another try", () => {
    const l = make({ retry: () => undefined });
    l.show({ items: films("A"), failed: "Offline." });
    l.show({ items: films("A"), failed: "Offline." });
    expect(heard()).toEqual(["Offline."]);
    host.querySelector<HTMLElement>(".cp-notice button")?.click();
    l.show({ items: films("A"), failed: "Offline." });
    expect(heard()).toEqual(["Offline.", "Offline."]);
  });

  it("is a failure again for another set with the same words", () => {
    const l = make();
    l.show({ failed: "Offline.", set: "a" });
    l.show({ set: "b" });
    l.show({ failed: "Offline.", set: "b" });
    expect(heard()).toEqual(["Offline.", "Offline."]);
  });

  it("is not that nothing matches when the reading failed", () => {
    const l = make();
    l.show({ items: [], failed: "Offline." });
    expect(host.querySelector(".cp-empty")).toBeNull();
    expect(heard()).toEqual(["Offline."]);
  });

  it("is how many another set has, or that it has none, and not the first one", () => {
    const l = make();
    l.show({ items: films("A", "B"), set: "" });
    expect(heard()).toEqual([]);
    l.show({ items: films("A"), set: "a" });
    l.show({ items: films("C", "D"), set: "c", total: 412 });
    l.show({ items: [], set: "x" });
    expect(heard()).toEqual(["1 row", "412 rows", "No film matches."]);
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

  it("shows whether one is on, in the menu and at its button, and none is the page's main button", async () => {
    const run = vi.fn(() => Promise.resolve());
    const pin = { name: "pin", label: "Keep this version", run };
    make({
      acts: (f) => [
        { name: "update", label: "Update", first: true, run },
        { ...pin, on: f.id === "a" },
      ],
    }).show({ items: films("A", "B") });
    expect(host.querySelector("[data-part=primary]")?.hasAttribute("data-variant")).toBe(false);
    const checked: (string | null)[] = [];
    for (const row of [0, 1]) {
      rows()[row]?.querySelector<HTMLElement>("[popovertarget]")?.click();
      await vi.waitFor(() => {
        expect(host.querySelector("[role=menuitemcheckbox]")?.checkVisibility()).toBe(true);
      });
      const item = host.querySelector<HTMLElement>("[role=menuitemcheckbox]");
      checked.push(item?.getAttribute("aria-checked") ?? null);
      item?.click();
      host.querySelector<HTMLElement>(":popover-open")?.hidePopover();
    }
    expect(checked).toEqual(["true", "false"]);
    expect(run).toHaveBeenCalledTimes(2);
    host.replaceChildren();
    make({ acts: () => [{ ...pin, on: true }] }).show({ items: films("A") });
    expect(host.querySelector("[aria-label='Keep this version A']")?.ariaPressed).toBe("true");
  });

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
    expect(button.getAttribute("aria-label")).toBe("Merge B");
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

  it("runs what the menu showed, and not what the row has become since", async () => {
    const ran: string[] = [];
    let mark = "old";
    const l = make({
      acts: () => {
        const now = mark;
        return ["a", "b"].map((name) => ({ name, label: name, run: () => void ran.push(now) }));
      },
    });
    l.show({ items: films("A") });
    await userEvent.click(rows()[0]?.querySelector("[aria-label='More for A']") as HTMLElement);
    mark = "new";
    l.show({ items: films("A") });
    host.querySelector<HTMLElement>("[data-act=b]")?.click();
    expect(ran).toEqual(["old"]);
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

  it("has the focus still when it cannot be done any more", async () => {
    let closed = false;
    const l = make({
      go: (f) => `#${f.id}`,
      acts: () => [
        {
          name: "merge",
          label: "Merge",
          first: true,
          ...(closed && { closed: "It is merged." }),
          run: () => {
            closed = true;
            l.show({ items: films("A") });
            return undefined;
          },
        },
        { name: "close", label: "Close", run: () => undefined },
      ],
    });
    l.show({ items: films("A") });
    const button = host.querySelector<HTMLElement>("[data-part=primary]");
    button?.focus();
    button?.click();
    await frame();
    expect(host.querySelector("[data-part=primary]")).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("More for A");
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

  it("keeps Clear at hand once the whole set is chosen, and takes nothing of another set with it", () => {
    host.style.width = "900px";
    const { l, run } = setup({ every: true });
    l.show({ items: films("X"), total: 1, set: "x" });
    boxes()[0]?.click();
    l.show({ items: films("A"), total: 412, set: "a" });
    boxes()[0]?.click();
    barButton(/Select all 412/)?.focus();
    barButton(/Select all 412/)?.click();
    expect(document.activeElement).toBe(barButton(/Clear/));
    barButton(/Drop/)?.click();
    expect(run.mock.calls).toEqual([[films("A"), true]]);
  });

  it("chooses nothing over the bones of another set", async () => {
    host.style.width = "900px";
    const { l } = setup();
    l.show({ items: films("A", "B"), set: "" });
    l.show({ set: "c" });
    await vi.waitFor(() => {
      expect(host.querySelector("[data-skeleton]")).not.toBeNull();
    });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    expect(bar()).toBeNull();
    expect(host.querySelector("[data-skeleton]")).not.toBeNull();
  });

  it("leaves the whole of another set chosen when an act of the last one ends, and what it could not take", async () => {
    host.style.width = "900px";
    let done: () => void = () => undefined;
    const closed = (f: Film): string | undefined => (f.id === "b" ? "It is done." : undefined);
    const { l } = setup({
      every: true,
      closed,
      run: () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    });
    l.show({ items: films("A", "B"), set: "a" });
    for (const b of boxes()) {
      b.click();
    }
    barButton(/Drop 1/)?.click();
    l.show({ items: films("C"), total: 412, set: "c" });
    boxes()[0]?.click();
    barButton(/Select all 412/)?.click();
    done();
    await frame();
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("412 selected");
    barButton(/Clear/)?.click();
    l.show({ items: films("A", "B"), set: "a" });
    boxes()[0]?.click();
    boxes()[1]?.click();
    barButton(/Drop 1/)?.click();
    done();
    await vi.waitFor(() => {
      expect(boxes().map((b) => b.checked)).toEqual([false, true]);
    });
  });

  it("keeps a whole set that was chosen while an act was running", async () => {
    host.style.width = "900px";
    let done: () => void = () => undefined;
    const { l } = setup({
      every: true,
      run: () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    });
    l.show({ items: films("A"), total: 412 });
    boxes()[0]?.click();
    barButton(/Drop 1/)?.click();
    barButton(/Select all 412/)?.click();
    done();
    await frame();
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("412 selected");
  });

  it("keeps what the whole set was chosen with, also when a box is pressed before the act ends", async () => {
    host.style.width = "900px";
    let done: () => void = () => undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    );
    const { l } = setup({ every: true, run });
    l.show({ items: films("A", "B"), total: 412 });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    barButton(/Drop 2/)?.click();
    barButton(/Select all 412/)?.click();
    boxes()[1]?.click();
    done();
    await vi.waitFor(() => {
      expect(barButton(/Drop/)?.hasAttribute("aria-disabled")).toBe(false);
    });
    expect(boxes().map((b) => b.checked)).toEqual([true, false]);
  });

  it("is not done twice at a time", async () => {
    let done: () => void = () => undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    );
    const { l } = setup({ run });
    l.show({ items: films("A", "B") });
    boxes()[0]?.click();
    barButton(/Drop/)?.click();
    barButton(/Clear/)?.click();
    boxes()[1]?.click();
    expect(barButton(/Drop/)?.getAttribute("aria-disabled")).toBe("true");
    barButton(/Drop/)?.click();
    expect(run).toHaveBeenCalledTimes(1);
    done();
    await vi.waitFor(() => {
      expect(barButton(/Drop/)?.hasAttribute("aria-disabled")).toBe(false);
    });
  });

  it("lets a row go once nothing can be done with it, and counts rows, not reasons", () => {
    const run = vi.fn();
    const closed = (f: Film): string | undefined =>
      f.state === "done" ? "It is done." : undefined;
    const l = make({ many: ["drop", "tag"].map((name) => ({ name, label: name, run, closed })) });
    const done = (title: string): Film => ({ id: title.toLowerCase(), title, state: "done" });
    l.show({ items: [...films("A", "B"), done("C")] });
    for (const b of boxes()) {
      b.click();
    }
    expect(bar()?.textContent).toContain("1 cannot: It is done.");
    l.show({ items: [done("A"), ...films("B"), done("C")] });
    expect(boxes().map((b) => b.checked)).toEqual([false, true, true]);
  });

  it("cannot do the others for the whole set", () => {
    host.style.width = "900px";
    const run = vi.fn();
    make({
      columns,
      many: [
        { name: "drop", label: "Drop", every: true, run },
        { name: "tag", label: "Tag", run },
      ],
    }).show({ items: films("A"), total: 412 });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    expect(barButton(/Tag 1/)?.hasAttribute("aria-disabled")).toBe(false);
    barButton(/Select all 412/)?.click();
    expect(barButton(/Tag/)?.getAttribute("aria-disabled")).toBe("true");
    barButton(/Tag/)?.click();
    expect(run).not.toHaveBeenCalled();
  });

  it("ends the whole set with another one, and keeps what was chosen by hand or shown", () => {
    host.style.width = "900px";
    const { l, run } = setup({ every: true });
    l.show({ items: films("A", "B"), total: 412, set: "a" });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    barButton(/Select all 412/)?.click();
    l.show({ set: "c" });
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("2 selected");
    l.show({ items: films("C"), total: 1, set: "c" });
    barButton(/Drop 2/)?.click();
    expect(run.mock.calls).toEqual([[films("A", "B"), false]]);
  });

  it("ends the whole set when a row that came later changes what would be sent", () => {
    host.style.width = "900px";
    const { l } = setup({ every: true, sends: (f) => f.state ?? "" });
    l.show({ items: films("A"), total: 412 });
    host.querySelector<HTMLInputElement>("thead input")?.click();
    barButton(/Select all 412/)?.click();
    l.show({ items: films("A", "B"), total: 412 });
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("412 selected");
    l.show({ items: [...films("A"), { id: "b", title: "B", state: "head 2" }], total: 412 });
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("1 selected");
    expect(boxes().map((b) => b.checked)).toEqual([true, false]);
  });

  it("keeps what was chosen while an act was running", async () => {
    let done: () => void = () => undefined;
    const { l } = setup({
      run: () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    });
    l.show({ items: films("A", "B") });
    boxes()[0]?.click();
    barButton(/Drop/)?.click();
    barButton(/Clear/)?.click();
    boxes()[1]?.click();
    done();
    await frame();
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
  });

  it("leaves Escape to a menu that is open", async () => {
    const run = vi.fn();
    const { l } = {
      l: make({
        many: [{ name: "x", label: "Drop", run: () => undefined }],
        acts: () => ["a", "b"].map((name) => ({ name, label: name, run })),
      }),
    };
    l.show({ items: films("A") });
    boxes()[0]?.click();
    await userEvent.click(rows()[0]?.querySelector("[aria-label='More for A']") as HTMLElement);
    expect(host.querySelector("[role=menu]")?.matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(host.querySelector("[role=menu]")?.matches(":popover-open")).toBe(false);
    expect(boxes()[0]?.checked).toBe(true);
  });

  it("hears Escape only in the list it is pressed in", async () => {
    const { l } = setup();
    l.show({ items: films("A") });
    boxes()[0]?.click();
    const inner = document.createElement("div");
    rows()[0]?.append(inner);
    list(inner, {
      name: "Inner",
      key: (f: Film) => f.id,
      row: { title: (f) => f.title },
      go: (f) => `#${f.id}`,
      empty: "None.",
      signal: life.signal,
    }).show({ items: films("X") });
    inner.querySelector("a")?.focus();
    await userEvent.keyboard("{Escape}");
    expect(boxes()[0]?.checked).toBe(true);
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

  it("says only how many cannot where nobody knows more", () => {
    const { l } = setup({ closed: (f) => (f.id === "b" ? "" : undefined) });
    l.show({ items: films("A", "B") });
    for (const b of boxes()) {
      b.click();
    }
    expect(bar()?.querySelector("small")?.textContent).toBe("1 cannot");
  });

  it("keeps what was chosen when nothing was done", async () => {
    const { l } = setup({ run: () => Promise.resolve(false) });
    l.show({ items: films("A", "B") });
    boxes()[0]?.click();
    const drop = barButton(/Drop 1/);
    drop?.click();
    await vi.waitFor(() => {
      expect(drop?.dataset["asyncStatus"]).toBeUndefined();
    });
    expect(boxes().map((b) => b.checked)).toEqual([true, false]);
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

  it("says how many are chosen, and that a changed one is not", () => {
    const { l } = setup({ sends: (f) => f.state ?? "" });
    l.show({ items: films("A") });
    boxes()[0]?.click();
    l.show({ items: [{ id: "a", title: "A", state: "head 2" }] });
    expect(heard()).toEqual(["1 selected", "1 row has changed and is no longer selected"]);
  });

  it("keeps its bar when the app has no answer for an item", () => {
    const report = reports();
    const bad = (): string => {
      throw new Error("none");
    };
    const { l } = setup({ sends: bad, closed: bad });
    l.show({ items: films("A") });
    boxes()[0]?.click();
    expect(bar()?.querySelector(".cp-batch-count")?.textContent).toBe("1 selected");
    expect(bar()?.textContent).toContain("1 cannot: It cannot be checked now.");
    expect(barButton(/Drop 0/)?.getAttribute("aria-disabled")).toBe("true");
    expect(report).toHaveBeenCalled();
  });

  it("draws nothing when the list has ended before the act has", async () => {
    let done: () => void = () => undefined;
    const { l } = setup({
      run: () =>
        new Promise<void>((ok) => {
          done = ok;
        }),
    });
    l.show({ items: films("A") });
    boxes()[0]?.click();
    barButton(/Drop/)?.click();
    life.abort();
    host.replaceChildren();
    vi.mocked(announce).mockClear();
    done();
    await frame();
    expect(host.childNodes).toHaveLength(0);
    expect(heard()).toEqual([]);
  });

  it("gives up with Escape or Clear, and the focus stays at the row", async () => {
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
      expect(document.activeElement).toBe(boxes()[1]);
    }
  });
});

describe("further rows", () => {
  const button = (): HTMLButtonElement | null => host.querySelector(".cp-list-foot button");

  it("are told from news also in groups", async () => {
    const l = make({
      by: { of: (f) => f.title.slice(0, 1) },
      go: (f) => `#${f.id}`,
      more: () => Promise.resolve({ items: films("A0", "A1", "B1"), more: false }),
    });
    l.show({ items: films("A1"), more: true });
    await over(rows()[1]);
    l.show({ items: films("A0", "A1"), more: true });
    expect(offer()).not.toBeNull();
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B1");
    });
  });

  it.each([
    ["that waited", true],
    ["that came with them", false],
  ])("are told from news %s: they are counted and take the focus", async (_, first) => {
    const l = make({
      go: (f) => `#${f.id}`,
      more: () => Promise.resolve({ items: films("New", "A", "B"), more: true }),
    });
    l.show({ items: films("A"), more: true });
    await over(rows()[0]);
    if (first) {
      l.show({ items: films("New", "A"), more: true });
      expect(offer()).not.toBeNull();
    }
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B");
    });
    expect(texts()).toEqual(first ? ["A", "B"] : ["New", "A", "B"]);
    expect(offer()?.textContent).toBe(first ? "1 new rowShow" : undefined);
    expect(heard().filter((t) => t.includes("more"))).toEqual(["1 more row"]);
  });

  it("come into the form the list has by then", async () => {
    host.style.width = "900px";
    const run = vi.fn();
    const l = make({
      columns,
      acts: () => [{ name: "x", label: "Dismiss", run }],
      more: () => Promise.resolve({ items: films("A", "B"), more: false }),
    });
    l.show({ items: films("A"), more: true });
    host.style.width = "400px";
    await vi.waitFor(() => {
      expect(host.querySelector("table")).toBeNull();
    });
    button()?.click();
    await vi.waitFor(() => {
      expect(button()).toBeNull();
    });
    await frame();
    l.show({ items: [...films("A"), { id: "b", title: "B two" }] });
    expect(host.querySelectorAll("ul > li > .cp-list-row")).toHaveLength(2);
    expect(rows()[1]?.querySelector(".cp-cell-stack")?.textContent).toBe("B two");
    rows()[1]?.querySelector("button")?.click();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("leave the focus on the last row when there were none", async () => {
    const l = make({
      go: (f) => `#${f.id}`,
      more: async () => {
        await new Promise((done) => setTimeout(done, 300));
        return { items: films("A", "B"), more: false };
      },
    });
    l.show({ items: films("A", "B"), more: true });
    button()?.focus();
    button()?.click();
    await vi.waitFor(
      () => {
        expect(button()).toBeNull();
      },
      { timeout: 5000 },
    );
    await new Promise((done) => setTimeout(done, 400));
    expect(document.activeElement?.textContent).toBe("B");
  });

  it("come after the others, also for a person who reads, and take the focus", async () => {
    const l = make({
      go: (f) => `#${f.id}`,
      more: () => Promise.resolve({ items: films("A", "B", "C"), more: false }),
    });
    l.show({ items: films("A"), more: true });
    await over(rows()[0]);
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B");
    });
    expect(texts()).toEqual(["A", "B", "C"]);
    expect(host.querySelector(".cp-list-foot")).toBeNull();
  });

  it("count and take the focus without the heads of new groups", async () => {
    const l = make({
      by: { of: (f) => f.title.slice(0, 1) },
      go: (f) => `#${f.id}`,
      more: () => Promise.resolve({ items: films("A1", "B1"), more: false }),
    });
    l.show({ items: films("A1"), more: true });
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B1");
    });
    expect(heard()).toContain("1 more row");
  });

  it("can be asked for again after a page that failed", async () => {
    let failed = true;
    const l = make({
      more: () => {
        const page = failed ? { failed: "Offline." } : { items: films("A", "B") };
        failed = false;
        return Promise.resolve(page);
      },
    });
    l.show({ items: films("A"), more: true });
    button()?.click();
    await vi.waitFor(() => {
      expect(button()?.textContent).toBe("Try again");
    });
    expect(texts()).toEqual(["A"]);
    button()?.click();
    await vi.waitFor(() => {
      expect(texts()).toEqual(["A", "B"]);
    });
    expect(host.querySelector(".cp-notice")).toBeNull();
  });

  it("can follow a page that is empty", () => {
    make({ more: () => Promise.resolve({}) }).show({ items: [], more: true });
    expect(button()).not.toBeNull();
    expect(host.querySelector(".cp-empty")).toBeNull();
  });

  it("asked for an earlier set change nothing of the next one", async () => {
    let done: () => void = () => undefined;
    let ends: AbortSignal | undefined;
    const l = make({
      go: (f) => `#${f.id}`,
      more: (signal) => {
        ends = signal;
        return new Promise((ok) => {
          done = () => {
            ok({ items: films("A", "Late"), more: false, set: "a" });
          };
        });
      },
    });
    l.show({ items: films("A"), more: true, set: "a" });
    button()?.click();
    l.show({ items: films("B"), more: true, set: "b" });
    host.querySelector("a")?.focus();
    l.show({ items: films("New", "B"), more: true, set: "b" });
    expect(texts()).toEqual(["B"]);
    expect(offer()?.textContent).toBe("1 new rowShow");
    expect(ends?.aborted).toBe(true);
    done();
    await frame();
    expect(texts()).toEqual(["B"]);
    expect(button()).not.toBeNull();
  });

  it("asked for an earlier set are dropped also while the next one is still being read", async () => {
    let done: () => void = () => undefined;
    const l = make({
      more: () =>
        new Promise((ok) => {
          done = () => {
            ok({ items: films("A", "Late"), more: false });
          };
        }),
    });
    l.show({ items: films("A"), more: true, set: "a" });
    button()?.click();
    l.show({ set: "b" });
    done();
    await frame();
    expect(texts()).not.toContain("Late");
    l.show({ items: films("B"), set: "b" });
    await vi.waitFor(() => {
      expect(texts()).toEqual(["B"]);
    });
  });

  it("belong to the set and the order they were asked in, without saying so", async () => {
    host.style.width = "900px";
    const l = make({
      columns: [{ head: "Title", value: (f) => f.title, sort: "title" }],
      go: (f) => `#${f.id}`,
      more: () => Promise.resolve({ items: films("A", "B") }),
    });
    l.show({ items: films("A"), more: true, set: "a", order: { by: "title", down: false } });
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B");
    });
    expect(heard()).toEqual(["1 more row"]);
    expect(host.querySelector("[aria-sort]")).not.toBeNull();
    await frame();
    expect(button()).toBeNull();
  });

  it("draw nothing when the list has ended meanwhile", async () => {
    let done: () => void = () => undefined;
    make({
      more: () =>
        new Promise((ok) => {
          done = () => {
            ok({ items: films("A", "B") });
          };
        }),
    }).show({ items: films("A"), more: true });
    button()?.click();
    life.abort();
    host.replaceChildren();
    done();
    await new Promise((settled) => setTimeout(settled, 30));
    expect(host.childNodes).toHaveLength(0);
  });

  it("let news wait that comes while they are read", async () => {
    let done: () => void = () => undefined;
    const l = make({
      go: (f) => `#${f.id}`,
      more: () =>
        new Promise((ok) => {
          done = () => {
            ok({ items: films("New", "A", "B"), more: false });
          };
        }),
    });
    l.show({ items: films("A"), more: true });
    button()?.click();
    host.querySelector("a")?.focus();
    l.show({ items: films("New", "A"), more: true });
    expect(texts()).toEqual(["A"]);
    done();
    await vi.waitFor(() => {
      expect(texts()).toEqual(["A", "B"]);
    });
    expect(document.activeElement?.textContent).toBe("A");
    expect(heard()).toContain("1 more row");
    offer()?.querySelector("button")?.click();
    expect(texts()).toEqual(["New", "A", "B"]);
  });

  it("take nothing back of what came while they were read", async () => {
    let done: () => void = () => undefined;
    const l = make({
      more: () =>
        new Promise((ok) => {
          done = () => {
            ok({ items: films("A", "Gone", "B"), more: true, total: 412 });
          };
        }),
    });
    l.show({ items: films("A", "Gone"), more: true });
    button()?.click();
    l.show({ items: [...films("New"), { id: "a", title: "A two" }], more: true, total: 413 });
    done();
    await vi.waitFor(() => {
      expect(texts()).toEqual(["New", "A two", "B"]);
    });
    expect(host.querySelector(".cp-list-reach")?.textContent).toBe("3 of 413");
    expect(heard()).toContain("1 more row");
  });

  it("leave a newer total and the focus on the offer as they are", async () => {
    let done: () => void = () => undefined;
    const items = films("A");
    const l = make({
      go: (f) => `#${f.id}`,
      more: () =>
        new Promise((ok) => {
          done = () => {
            ok({ items: films("A", "B"), more: true, total: 2 });
          };
        }),
    });
    l.show({ items, more: true, total: 3 });
    button()?.click();
    host.querySelector("a")?.focus();
    l.show({ items, more: true, total: 9 });
    l.show({ items: films("New", "A"), more: true, total: 9 });
    offer()?.querySelector("button")?.focus();
    done();
    await vi.waitFor(() => {
      expect(texts()).toEqual(["A", "B"]);
    });
    expect(host.querySelector(".cp-list-reach")?.textContent).toBe("2 of 9");
    expect(offer()?.contains(document.activeElement)).toBe(true);
  });

  it("are all counted where the list's own order puts them", async () => {
    host.style.width = "900px";
    const at = (title: string, year: number): Film => ({ id: title, title, year });
    const l = make({
      go: (f) => `#${f.id}`,
      columns: [
        { head: "Title", value: (f) => f.title },
        { head: "Year", value: (f) => f.year, sort: (f) => f.year },
      ],
      more: () => Promise.resolve({ items: [at("A", 20), at("B", 10), at("C", 30)], more: true }),
    });
    l.show({ items: [at("A", 20)], more: true });
    host.querySelector<HTMLElement>(".cp-sort")?.click();
    button()?.focus();
    button()?.click();
    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe("B");
    });
    expect(heard()).toContain("2 more rows");
  });

  it("say how far the list goes, where that is known", () => {
    const l = make({ more: () => Promise.resolve({}), by: { of: () => "all" } });
    l.show({ items: films("A", "B"), more: true });
    expect(host.querySelector(".cp-list-reach")).toBeNull();
    l.show({ items: films("A", "B"), more: true, total: 1412 });
    expect(host.querySelector(".cp-list-reach")?.textContent).toBe("2 of 1,412");
    l.show({ items: films("A", "B"), more: false, total: 2 });
    expect(host.querySelector(".cp-list-reach")).toBeNull();
  });

  it("are read by a button as wide as the list", () => {
    make({ more: () => Promise.resolve({}) }).show({ items: films("A"), more: true });
    const foot = host.querySelector(".cp-list-foot") as HTMLElement;
    expect(foot.querySelector("button")?.offsetWidth).toBe(foot.clientWidth);
  });
});

describe("a list that shows one page at a time", () => {
  const films = (from: number, n: number): Film[] =>
    Array.from({ length: n }, (_, i) => ({
      id: String(from + i),
      title: `Film ${String(from + i)}`,
    }));
  const pager = (): HTMLElement | null => host.querySelector(".cp-pager");
  const range = (): string | null | undefined => pager()?.querySelector("span")?.textContent;
  const way = (name: string): HTMLButtonElement =>
    [...(pager()?.querySelectorAll("button") ?? [])].find((one) => one.textContent === name)!;
  const isBusy = (name: string): boolean => way(name).getAttribute("aria-busy") === "true";
  const first = (more: Partial<Shown<Film>> = {}): Shown<Film> => ({
    set: "all",
    items: films(1, 2),
    total: 5,
    page: { at: "", first: 0, after: "c2" },
    ...more,
  });
  const second = (more: Partial<Shown<Film>> = {}): Shown<Film> => ({
    set: "all",
    items: films(3, 2),
    total: 5,
    page: { at: "c2", first: 2, before: "c0", after: "c4" },
    ...more,
  });
  const coming = () => vi.fn<(to: string) => Promise<boolean>>(() => new Promise(() => undefined));

  it("says which rows stand there, and leads to the page on each side", async () => {
    const turn = coming();
    const l = make({ turn });
    l.show(first());
    expect(range()).toBe("1 to 2 of 5");
    expect(way("Previous").getAttribute("aria-disabled")).toBe("true");
    way("Previous").click();
    expect(turn).not.toHaveBeenCalled();
    way("Next").focus();
    way("Next").click();
    way("Next").click();
    expect(turn).toHaveBeenCalledExactlyOnceWith("c2");
    expect(isBusy("Next")).toBe(true);
    // News for the page that stands there is not the page that was asked for.
    l.show(first({ total: 6 }));
    expect(isBusy("Next")).toBe(true);
    l.show(second());
    expect(texts()).toEqual(["Film 3", "Film 4"]);
    expect(range()).toBe("3 to 4 of 5");
    expect(isBusy("Next")).toBe(false);
    await vi.waitFor(() => {
      expect(heard()).toContain("3 to 4 of 5");
    });
    expect(rows()[0]?.contains(document.activeElement)).toBe(true);
    way("Previous").click();
    expect(turn).toHaveBeenLastCalledWith("c0");
  });

  it("is ready again once it is certain that no page comes", async () => {
    const report = vi.fn();
    vi.stubGlobal("reportError", report);
    const turn = coming();
    const l = make({ turn });
    l.show(second());
    turn.mockResolvedValueOnce(false);
    way("Next").click();
    expect(isBusy("Next")).toBe(true);
    await vi.waitFor(() => {
      expect(isBusy("Next")).toBe(false);
    });
    turn.mockRejectedValueOnce(new Error("no"));
    way("Next").click();
    await vi.waitFor(() => {
      expect(report).toHaveBeenCalledOnce();
    });
    expect(isBusy("Next")).toBe(false);
    way("Next").click();
    l.show({ failed: "The server cannot be reached." });
    expect(isBusy("Next")).toBe(false);
    expect(texts()).toEqual(["Film 3", "Film 4"]);
    vi.unstubAllGlobals();
  });

  it("has no pager for one page alone, and none for an empty set", () => {
    const l = make({ turn: coming() });
    l.show(first({ total: 2, page: { at: "", first: 0 } }));
    expect(pager()).toBeNull();
    l.show({ set: "none", items: [], total: 0, page: { at: "", first: 0 } });
    expect(pager()).toBeNull();
  });

  it("leaves the focus with whoever has gone on meanwhile, and takes it to no row after Back", () => {
    const other = document.createElement("input");
    document.body.append(other);
    const l = make({ turn: coming() });
    l.show(first());
    way("Next").focus();
    way("Next").click();
    other.focus();
    l.show(second());
    expect(document.activeElement).toBe(other);
    l.show(first());
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("counts the rows and no heading, also aloud", async () => {
    const l = make({ turn: coming(), by: { of: (f) => f.id } });
    l.show(first());
    way("Next").focus();
    way("Next").click();
    l.show(second());
    expect(range()).toBe("3 to 4 of 5");
    await vi.waitFor(() => {
      expect(heard()).toContain("3 to 4 of 5");
    });
  });

  it("speaks of the rows that stand while news of other ones wait", () => {
    const turn = coming();
    const l = make({ turn, go: (f) => `#${f.id}` });
    l.show(second());
    host.querySelector("a")?.focus();
    // Others have deleted a row of this page, and one has moved up.
    l.show(second({ items: films(4, 2), total: 4, page: { at: "c2", first: 2, before: "c1" } }));
    expect(texts()).toEqual(["Film 3", "Film 4"]);
    expect(range()).toBe("3 to 4 of 5");
    way("Next").click();
    expect(turn).toHaveBeenCalledExactlyOnceWith("c4");
    offer()?.querySelector("button")?.click();
    expect(texts()).toEqual(["Film 4", "Film 5"]);
    expect(range()).toBe("3 to 4 of 4");
    expect(way("Next").getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps the whole set chosen over another page", async () => {
    const run = vi.fn(() => Promise.resolve());
    const l = make({ turn: coming(), many: [{ name: "hide", label: "Hide", run, every: true }] });
    l.show(first());
    for (const box of host.querySelectorAll<HTMLInputElement>("li input[type=checkbox]")) {
      box.click();
    }
    host.querySelector<HTMLElement>("[data-part=every]")?.click();
    expect(host.querySelector(".cp-batch-count")?.textContent).toContain("5");
    l.show(second());
    expect(host.querySelector(".cp-batch-count")?.textContent).toContain("5");
    expect(host.querySelector<HTMLInputElement>("li input[type=checkbox]")?.checked).toBe(true);
  });
});

describe("a long list", () => {
  it("draws only the rows in view", async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: String(i),
      title: `Film ${String(i)}`,
    }));
    const l = make({ acts: () => [{ name: "x", label: "Dismiss", run: () => undefined }] });
    l.show({ items: many });
    await frame();
    expect(rows().filter((r) => r.querySelector(".cp-list-row")).length).toBeLessThan(80);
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
  it("does not come through a second list that never began", () => {
    const l = make();
    l.show({ items: films("A") });
    const gone = new AbortController();
    gone.abort();
    make({ signal: gone.signal }).show({ items: films("X") });
    l.show({ items: films("A", "B") });
    expect(texts()).toEqual(["A", "B"]);
  });

  it("draws nothing more and leaves what stands", () => {
    const l = make();
    l.show({ items: films("A") });
    life.abort();
    l.show({ items: films("B") });
    expect(texts()).toEqual(["A"]);
  });
});
