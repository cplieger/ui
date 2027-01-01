import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import {
  facts,
  figures,
  filters,
  head,
  text,
  type Figure,
  type Filter,
  type FiltersOptions,
  type Head,
} from "./parts.js";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
  vi.useRealTimers();
});
const said = (): string =>
  [...document.querySelectorAll("[data-cp-live-regions] > *")].map((r) => r.textContent).join("|");
const button = (label: string): HTMLButtonElement =>
  [...document.querySelectorAll("button")].find(
    (one) => one.textContent.trim() === label || one.getAttribute("aria-label") === label,
  ) as HTMLButtonElement;
const SIZE = [{ label: "Size", value: "61 GB" }];

describe("a part of a page", () => {
  const bones = (): number => host.querySelectorAll(".cp-skeleton").length;

  it("shows nothing for a moment, then bones for at least a moment, then what has come", async () => {
    vi.useFakeTimers();
    const part = facts(host, { signal: life.signal });
    part.show({});
    await vi.advanceTimersByTimeAsync(190);
    expect(bones()).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    expect(bones()).toBeGreaterThan(0);
    expect(host.querySelector("[aria-busy=true]")).not.toBeNull();
    part.show({ is: SIZE });
    await vi.advanceTimersByTimeAsync(100);
    expect(bones()).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(bones()).toBe(0);
    expect(host.textContent).toBe("Size61 GB");
    expect(host.querySelector("[aria-busy]")).toBeNull();
  });

  it("shows no bones where it comes at once, or while it is read again", async () => {
    vi.useFakeTimers();
    const part = facts(host, { signal: life.signal });
    part.show({});
    await vi.advanceTimersByTimeAsync(100);
    part.show({ is: SIZE });
    expect(host.textContent).toBe("Size61 GB");
    part.show({});
    await vi.advanceTimersByTimeAsync(1000);
    expect(host.textContent).toBe("Size61 GB");
  });

  it("begins anew with another thing", async () => {
    vi.useFakeTimers();
    const part = facts(host, { signal: life.signal });
    part.show({ of: "1", is: SIZE });
    part.show({ of: "2" });
    // Nobody acts on the first one while the second is on its way.
    expect(host.textContent).toBe("");
    await vi.advanceTimersByTimeAsync(300);
    expect(bones()).toBeGreaterThan(0);
    expect(host.textContent).toBe("");
    part.show({ failed: "It is gone." });
    expect(host.textContent).toContain("It is gone.");
    expect(host.textContent).not.toContain("61 GB");
  });

  it("draws nothing for a page that is already left", () => {
    const next = facts(host, { signal: life.signal });
    next.show({ is: SIZE });
    const late = head(host, { signal: AbortSignal.abort() });
    late.show({ is: { title: "The last page" } });
    next.show({ is: [{ label: "Size", value: "62 GB" }] });
    expect(host.textContent).toBe("Size62 GB");
  });

  it("gives another thing elements of its own, so no button of the last one acts on it", () => {
    const part = head(host, { signal: life.signal });
    const act = { name: "forget", label: "Forget", run: () => undefined };
    part.show({ of: "1", is: { title: "One", acts: [act] } });
    const first = button("Forget");
    part.show({ of: "2", is: { title: "Two", acts: [act] } });
    expect(button("Forget")).not.toBe(first);
    expect(first.isConnected).toBe(false);
  });

  it("takes the failure of the last thing away at once", () => {
    const part = facts(host, { signal: life.signal });
    part.show({ of: "1", failed: "No answer." });
    part.show({ of: "2" });
    expect(host.textContent).toBe("");
  });

  it("says a failure once, however often it is tried again by itself", async () => {
    installAnnouncer({ signal: life.signal });
    const part = facts(host, { signal: life.signal });
    part.show({ is: SIZE });
    part.show({ failed: "No answer." });
    await vi.waitFor(() => {
      expect(said()).toContain("No answer.");
    });
    for (const region of document.querySelectorAll("[data-cp-live-regions] > *")) {
      region.textContent = "";
    }
    part.show({});
    part.show({ failed: "No answer." });
    await new Promise((done) => setTimeout(done, 300));
    expect(said()).not.toContain("No answer.");
  });

  it("says the same failure again of another thing", async () => {
    installAnnouncer({ signal: life.signal });
    const part = facts(host, { signal: life.signal });
    part.show({ of: "1", failed: "No answer." });
    await vi.waitFor(() => {
      expect(said()).toContain("No answer.");
    });
    for (const region of document.querySelectorAll("[data-cp-live-regions] > *")) {
      region.textContent = "";
    }
    part.show({ of: "2", failed: "No answer." });
    await vi.waitFor(() => {
      expect(said()).toContain("No answer.");
    });
  });

  it("says why nothing came, and reads again by a press", async () => {
    installAnnouncer({ signal: life.signal });
    const retry = vi.fn();
    const part = facts(host, { retry, signal: life.signal });
    part.show({ failed: "Sonarr does not answer." });
    expect(host.querySelector(".cp-notice")?.getAttribute("data-tone")).toBe("danger");
    await vi.waitFor(() => {
      expect(said()).toContain("Sonarr does not answer.");
    });
    button("Try again").focus();
    await userEvent.keyboard("{Enter}");
    expect(retry).toHaveBeenCalledOnce();
    part.show({ is: SIZE });
    expect(host.querySelector(".cp-notice")).toBeNull();
    // The focus stays in the part when its button goes.
    expect(host.contains(document.activeElement)).toBe(true);
  });

  it("keeps what stood there when it cannot be read again, and says how old it is", () => {
    const part = facts(host, { signal: life.signal });
    part.show({ is: SIZE });
    const at = new Date();
    at.setHours(14, 5, 0, 0);
    document.documentElement.lang = "en-GB";
    part.show({ failed: "No line.", asOf: at });
    expect(host.querySelector(".cp-notice")?.getAttribute("data-tone")).toBe("warning");
    expect(host.querySelector(".cp-facts")?.hasAttribute("data-kept")).toBe(true);
    expect(host.querySelector(".cp-kept")?.textContent).toBe("As of 14:05");
    expect(button("Try again")).toBeUndefined();
    part.show({});
    expect(host.querySelector(".cp-kept")?.textContent).toBe("As of 14:05");
    part.show({ is: SIZE });
    expect(host.querySelector(".cp-kept")).toBeNull();
    expect(host.querySelector("[data-kept]")).toBeNull();
    part.show({ asOf: new Date(2026, 0, 2, 14, 5) });
    expect(host.querySelector(".cp-kept")?.textContent).toBe("As of 2 Jan 2026, 14:05");
    document.documentElement.lang = "";
  });

  it("does nothing any more once it has ended, and gives way to a second one", () => {
    const first = facts(host);
    first.show({ is: SIZE });
    const second = text(host, { signal: life.signal });
    second.show({ is: "Second" });
    first.show({ is: [{ label: "Size", value: "1 GB" }] });
    expect(host.textContent).toBe("Second");
    life.abort();
    second.show({ is: "Third" });
    expect(host.textContent).toBe("Second");
  });
});

describe("facts", () => {
  it("leave out what says nothing", () => {
    facts(host, { signal: life.signal }).show({
      is: [...SIZE, { label: "Group", value: undefined }, { label: "Tags", value: ["a", "b"] }],
    });
    expect([...host.querySelectorAll("dt, dd")].map((el) => el.textContent)).toEqual([
      "Size",
      "61 GB",
      "Tags",
      "a, b",
    ]);
  });
});

describe("figures", () => {
  const make = (...all: readonly Figure[]): HTMLElement[] => {
    figures(host, { name: "Library", signal: life.signal }).show({ is: all });
    return [...host.querySelectorAll<HTMLElement>(".cp-figure")];
  };

  it("write a number in the page's way, with its unit and what it means", () => {
    const [one] = make({
      label: "Missing",
      value: 1234,
      unit: "films",
      tone: "warning",
      note: "Since Monday",
    });
    expect(one?.localName).toBe("div");
    expect(one?.querySelector("data")?.getAttribute("value")).toBe("1234");
    expect(one?.querySelector("data")?.textContent).toMatch(/^1.234$/u);
    expect(one?.querySelector("[data-part=unit]")?.textContent).toBe("films");
    expect(one?.getAttribute("data-tone")).toBe("warning");
    expect(one?.textContent).toContain("Since Monday");
    expect(host.querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Library");
  });

  it("leave out a number nobody knows, and keep a zero", () => {
    expect(make({ label: "A", value: undefined }, { label: "B", value: 0 })).toHaveLength(1);
    expect(host.textContent).toContain("0");
  });

  it("may have the same label twice", () => {
    expect(make({ label: "Missing", value: 1 }, { label: "Missing", value: 2 })).toHaveLength(2);
  });

  it("lead to a list, or show it here, and say whether they do now", () => {
    const press = vi.fn();
    const [link, turn] = make(
      { label: "All", value: 4, href: "/library" },
      { label: "Missing", value: 2, press, on: true },
    );
    expect(link?.getAttribute("href")).toBe("/library");
    expect(turn?.getAttribute("aria-pressed")).toBe("true");
    turn?.click();
    expect(press).toHaveBeenCalledOnce();
  });

  it("stand without a link where their address is none to follow", () => {
    const [one] = make({ label: "All", value: 4, href: "javascript:alert(1)" });
    expect(one?.localName).toBe("div");
    expect(one?.textContent).toBe("All4");
  });
});

describe("a text", () => {
  it("stands as it is, with its lines and paragraphs", () => {
    text(host, { signal: life.signal }).show({ is: "One <b>\ntwo\n\nThree" });
    expect([...host.querySelectorAll("p")].map((p) => p.innerHTML)).toEqual([
      "One &lt;b&gt;<br>two",
      "Three",
    ]);
  });

  it("can be Markdown, and is drawn anew when it is another", () => {
    const part = text(host, { signal: life.signal });
    part.show({ is: { markdown: "**Fat** and <script>x</script>" } });
    expect(host.querySelector("strong")?.textContent).toBe("Fat");
    expect(host.querySelector("script")).toBeNull();
    part.show({ is: { markdown: "*Thin*" } });
    expect(host.querySelector("strong")).toBeNull();
    expect(host.querySelector("em")?.textContent).toBe("Thin");
    part.show({ is: "*Thin*" });
    expect(host.querySelector("em")).toBeNull();
    expect(host.textContent).toBe("*Thin*");
  });
});

describe("the head of a page", () => {
  const show = (now: Partial<Head>): void => {
    head(host, { signal: life.signal }).show({ is: { title: "Frieren", ...now } });
  };

  it("has the title, the state, a line and the page above", () => {
    show({
      state: { state: "Missing", tone: "danger" },
      line: ["TV", "2023"],
      back: { text: "Library", href: "/library" },
    });
    expect(host.querySelector("h1")?.textContent).toBe("Frieren");
    expect(host.querySelector(".cp-state")?.textContent).toBe("Missing");
    expect(host.querySelector(".cp-meta:not(a)")?.textContent).toContain("TV, 2023");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/library");
    expect(host.querySelector(".cp-toolbar")).toBeNull();
  });

  it("names the page above without a link where its address is none to follow", () => {
    show({ back: { text: "Library", href: "javascript:alert(1)" } });
    expect(host.textContent).toContain("Library");
    expect(host.querySelector("a[href]")).toBeNull();
  });

  it("keeps its element, so the focus stays while its words change", () => {
    const part = head(host, { signal: life.signal });
    part.show({ is: { title: "One" } });
    const title = host.querySelector("h1");
    title?.focus();
    part.show({ is: { title: "Two" } });
    expect(host.querySelector("h1")).toBe(title);
    expect(document.activeElement).toBe(title);
  });

  it("does the first act by a button, which is busy meanwhile, and the others from a menu", async () => {
    const done = Promise.withResolvers<undefined>();
    const run = vi.fn(() => done.promise);
    const other = vi.fn(() => undefined);
    show({
      acts: [
        { name: "grab", label: "Grab", first: true, run },
        { name: "drop", label: "Forget it", danger: true, run: other },
        { name: "hold", label: "Hold", closed: "It is held.", run: other },
      ],
    });
    button("Grab").click();
    button("Grab").click();
    await vi.waitFor(() => {
      expect(button("Grab").getAttribute("aria-busy")).toBe("true");
    });
    expect(run).toHaveBeenCalledOnce();
    done.resolve(undefined);
    button("More").click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[role=menuitem]")).toHaveLength(2);
    });
    expect(document.querySelector("[aria-disabled=true]")?.textContent).toBe("HoldIt is held.");
    (document.querySelector("[data-act=drop]") as HTMLElement).click();
    await vi.waitFor(() => {
      expect(other).toHaveBeenCalledOnce();
    });
  });
});

describe("the filters of a list", () => {
  const STATES = [
    { value: "missing", text: "Missing", count: 1234 },
    { value: "best", text: "On the best" },
  ];
  /** A page that shows at once what a person sets. */
  const make = (...all: readonly Filter[]) => {
    const told = vi.fn<FiltersOptions["onChange"]>();
    let now = all;
    const part = filters(host, {
      name: "Filters",
      onChange: (name, value, isTyping) => {
        told(name, value, isTyping);
        now = now.map((one) => (one.name === name ? ({ ...one, value } as Filter) : one));
        part.show({ is: now });
      },
      signal: life.signal,
    });
    part.show({ is: all });
    return { told, show: (...next: readonly Filter[]) => part.show({ is: next }) };
  };
  const input = (label: string): HTMLInputElement =>
    [...host.querySelectorAll("label")].find((one) => one.textContent.startsWith(label))
      ?.control as HTMLInputElement;
  const line = (): HTMLInputElement => host.querySelector("input[type=search]") as HTMLInputElement;

  it("tick several, each with how many there would be, and none is all of them", () => {
    const { told } = make({ name: "state", label: "State", kind: "choices", choices: STATES });
    expect(host.querySelector("[role=search]")?.getAttribute("aria-label")).toBe("Filters");
    expect(host.querySelector("[role=group]")?.getAttribute("aria-label")).toBe("State");
    expect(host.querySelector(".cp-badge")?.textContent).toMatch(/^1.234$/u);
    input("Missing").click();
    input("On the best").click();
    expect(told).toHaveBeenLastCalledWith("state", ["missing", "best"], false);
    expect(input("Missing").checked).toBe(true);
    input("Missing").click();
    input("On the best").click();
    expect(told).toHaveBeenLastCalledWith("state", undefined, false);
  });

  it("keep in view what is set and is no choice any more", () => {
    const { told } = make({
      name: "state",
      label: "State",
      kind: "choices",
      choices: STATES,
      value: ["gone"],
    });
    expect(input("gone").checked).toBe(true);
    input("gone").click();
    expect(told).toHaveBeenLastCalledWith("state", undefined, false);
  });

  it("take one of several, or any", () => {
    const { told } = make({ name: "arr", label: "From", kind: "choice", choices: STATES });
    expect(input("Any").checked).toBe(true);
    input("Missing").click();
    expect(told).toHaveBeenLastCalledWith("arr", "missing", false);
    expect(input("Any").checked).toBe(false);
    input("Any").click();
    expect(told).toHaveBeenLastCalledWith("arr", undefined, false);
  });

  it("ask for only those, or for all", () => {
    const { told } = make({ name: "new", label: "Only new ones", kind: "yes" });
    input("Only new").click();
    expect(told).toHaveBeenLastCalledWith("new", true, false);
    input("Only new").click();
    expect(told).toHaveBeenLastCalledWith("new", undefined, false);
  });

  it("put the list in an order", () => {
    const { told, show } = make({
      name: "sort",
      label: "Order",
      kind: "order",
      choices: STATES,
      value: "best",
    });
    const select = host.querySelector("select") as HTMLSelectElement;
    expect([select.labels[0]?.textContent.startsWith("Order"), select.value]).toEqual([
      true,
      "best",
    ]);
    select.value = "missing";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(told).toHaveBeenLastCalledWith("sort", "missing", false);
    show({ name: "sort", label: "Order", kind: "order", choices: STATES, value: "best" });
    expect(select.value).toBe("best");
  });

  it("tell each letter of a search, and empty it by a button", async () => {
    const { told } = make({ name: "q", label: "Search titles", kind: "search" });
    line().focus();
    await userEvent.keyboard("ab");
    expect(told.mock.calls).toEqual([
      ["q", "a", true],
      ["q", "ab", true],
    ]);
    button("Clear").click();
    expect(told).toHaveBeenLastCalledWith("q", undefined, true);
    expect(line().value).toBe("");
  });

  it("tick two before the page has shown the first", () => {
    const onChange = vi.fn<FiltersOptions["onChange"]>();
    filters(host, { name: "F", onChange, signal: life.signal }).show({
      is: [{ name: "state", label: "State", kind: "choices", choices: STATES }],
    });
    input("Missing").click();
    input("On the best").click();
    expect(onChange).toHaveBeenLastCalledWith("state", ["missing", "best"], false);
  });

  it("show in a search what the page says, such as after Back", async () => {
    const { show } = make({ name: "q", label: "Search", kind: "search" });
    line().focus();
    await userEvent.keyboard("abc");
    expect(line().value).toBe("abc");
    show({ name: "q", label: "Search", kind: "search", value: "a" });
    expect(line().value).toBe("a");
  });

  it("keep one that is set and is no choice any more, of one as of an order", () => {
    make(
      { name: "arr", label: "From", kind: "choice", choices: STATES, value: "gone" },
      { name: "sort", label: "Order", kind: "order", choices: STATES, value: "lost" },
    );
    expect(input("gone").checked).toBe(true);
    expect((host.querySelector("select") as HTMLSelectElement).value).toBe("lost");
  });

  it("take an empty value for none, and one that stands twice in an address once", () => {
    make(
      { name: "arr", label: "From", kind: "choice", choices: STATES, value: "" },
      { name: "state", label: "State", kind: "choices", choices: STATES, value: ["x", "x"] },
    );
    expect(input("Any").checked).toBe(true);
    expect(host.querySelectorAll("input[value=x]")).toHaveLength(1);
  });

  it("keep the focus near a value that goes when it is taken away", async () => {
    make({ name: "state", label: "State", kind: "choices", choices: STATES, value: ["gone"] });
    input("gone").focus();
    await userEvent.keyboard(" ");
    expect(input("gone")).toBeUndefined();
    expect(document.activeElement).toBe(input("On the best"));
  });
});
