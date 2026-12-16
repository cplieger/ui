import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server, userEvent } from "vitest/browser";

import { attributeWrites } from "../../core/test-helpers/writes.js";
import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { installRowActions } from "../list-row/list-row.js";
import { enhanceKeyedList, type KeyedListKeys, type KeyedListOptions } from "./keyed-list.js";
import { frame, systemSheetIn } from "../../core/test-helpers/frame.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    /** vitest.config.ts owns it. */
    press: (
      at: { x: number; y: number },
      state: "down" | "up",
      button?: "left" | "middle",
    ) => Promise<void>;
  }
}

let life = new AbortController();
let sheet: HTMLLinkElement;

// The list's height, its rows' density and the spacers' rules live in the
// stylesheet, so the tests link it, as an app's page does.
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

beforeEach(() => {
  installAnnouncer({ signal: life.signal });
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
  document.documentElement.scrollTop = 0;
});

const keysOf = (n: number, from = 0): string[] =>
  Array.from({ length: n }, (_, i) => `t${String(from + i)}`);

/** subflux's title row: its one interactive part is its title link. */
function titleItem(key: string): HTMLLIElement {
  const link = document.createElement("a");
  link.className = "cp-truncate";
  link.href = `#${key}`;
  link.textContent = `Title ${key}`;
  const stack = document.createElement("span");
  stack.className = "cp-cell-stack";
  stack.append(link);
  const end = document.createElement("span");
  end.dataset["part"] = "end";
  end.textContent = "3 of 26 episodes";
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.append(stack, end);
  const li = document.createElement("li");
  li.dataset["key"] = key;
  li.append(row);
  return li;
}

function copyRow(key: string): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.dataset["key"] = key;
  const link = document.createElement("a");
  link.href = `#${key}`;
  link.textContent = `Copy ${key}`;
  tr.insertCell().append(link);
  tr.insertCell().textContent = "On the best";
  tr.insertCell().textContent = "None";
  return tr;
}

function virtualList(): HTMLUListElement {
  const ul = document.createElement("ul");
  ul.className = "cp-list";
  ul.dataset["virtual"] = "";
  ul.setAttribute("aria-label", "Titles");
  document.body.append(ul);
  return ul;
}

function enhance(
  container: HTMLUListElement | HTMLTableSectionElement,
  options: Partial<KeyedListOptions> & Pick<KeyedListOptions, "keys">,
) {
  return enhanceKeyedList(container, {
    row: (key) => (container instanceof HTMLTableSectionElement ? copyRow(key) : titleItem(key)),
    signal: life.signal,
    ...options,
  });
}

/** The live keyed rows in the document, in order: a row fading out is
 *  marked `data-cp-leaving`. */
const rows = (container: Element): HTMLElement[] =>
  [...container.children].filter(
    (el): el is HTMLElement =>
      el.namespaceURI === "http://www.w3.org/1999/xhtml" &&
      el.hasAttribute("data-key") &&
      !el.hasAttribute("data-cp-leaving"),
  );

const keysIn = (container: Element): string[] =>
  rows(container).map((el) => el.dataset["key"] ?? "");

/** The distance from one row's bottom to the next one's, the first row
 *  having no line above it. */
function pitchOf(container: Element): number {
  const [a, b] = rows(container);
  if (a === undefined || b === undefined) {
    throw new Error("fewer than two rows drawn");
  }
  return b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom;
}

/** The first row whose bottom is below `top`, the one the reader sees there. */
function rowAt(container: Element, top: number): HTMLElement {
  const row = rows(container).find((el) => el.getBoundingClientRect().bottom > top + 1);
  if (row === undefined) {
    throw new Error("no row in view");
  }
  return row;
}

/** Two frames: scroll events and the resize observer have run. */
const frames = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });

const settle = () => new Promise((ok) => setTimeout(ok, 0));

const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe("enhanceKeyedList", () => {
  it("gives its list the list role WebKit drops with the markers, keeping a role the page gave, and a table's body none", () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(3) });
    expect(ul.getAttribute("role")).toBe("list");
    const own = virtualList();
    own.setAttribute("role", "listbox");
    enhance(own, { keys: keysOf(3) });
    expect(own.getAttribute("role")).toBe("listbox");
    const table = document.createElement("table");
    const body = table.createTBody();
    document.body.append(table);
    enhance(body, { keys: keysOf(3), window: false });
    expect(body.hasAttribute("role")).toBe(false);
  });

  it("draws only the rows in view of 20,000, and five past each edge, in order", () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(20_000) });
    const pitch = pitchOf(ul);
    const view = Math.ceil(ul.clientHeight / pitch);
    expect(keysIn(ul)).toEqual(keysOf(view + 5));
    expect(ul.scrollHeight).toBeGreaterThan(20_000 * pitch - pitch);
    expect(ul.scrollHeight).toBeLessThan(20_000 * pitch + pitch);
    const [first, second] = rows(ul);
    expect(first?.getAttribute("aria-setsize")).toBe("20000");
    expect(first?.getAttribute("aria-posinset")).toBe("1");
    expect(second?.getAttribute("aria-posinset")).toBe("2");
  });

  it("takes its rows' pitch from the list's density", () => {
    const regular = virtualList();
    enhance(regular, { keys: keysOf(100) });
    const tall = virtualList();
    tall.dataset["density"] = "tall";
    enhance(tall, { keys: keysOf(100) });
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    // A row is the density's height and the line between rows 1px.
    expect(pitchOf(regular)).toBeCloseTo(3.25 * rem + 1, 0);
    expect(pitchOf(tall)).toBeCloseTo(4.5 * rem + 1, 0);
    expect(tall.scrollHeight).toBeGreaterThan(100 * pitchOf(tall) - pitchOf(tall));
  });

  it.each([
    ["a list with lines", "line"],
    ["a list with no lines", "none"],
    ["a table", "table"],
  ])("puts a windowed row where it sits with every row drawn, in %s", async (_, kind) => {
    const place = async (window: boolean) => {
      const box = document.createElement("div");
      box.style.blockSize = "20rem";
      box.style.inlineSize = "30rem";
      box.style.overflowY = "auto";
      document.body.append(box);
      let body: HTMLUListElement | HTMLTableSectionElement;
      if (kind === "table") {
        const table = document.createElement("table");
        table.className = "cp-table";
        body = table.createTBody();
        box.append(table);
      } else {
        body = document.createElement("ul");
        body.className = "cp-list";
        if (kind === "none") {
          body.dataset["divider"] = "none";
        }
        box.append(body);
      }
      const list = enhance(body, { keys: keysOf(400), window });
      box.scrollTop = 250 * pitchOf(body);
      await frames();
      const row = list.reveal("t250") as HTMLElement;
      const at = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const height = box.scrollHeight;
      box.remove();
      return [at, height];
    };
    expect(await place(true)).toEqual(await place(false));
  });

  it("draws the rows at the place the reader scrolls to, and drops those that left", async () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(20_000) });
    const pitch = pitchOf(ul);
    const t0 = rows(ul)[0];
    ul.scrollTop = 10_000 * pitch;
    await frames();
    expect(rowAt(ul, ul.getBoundingClientRect().top).dataset["key"]).toBe("t10000");
    expect(rows(ul)[0]?.dataset["key"]).toBe("t9995");
    expect(t0?.isConnected).toBe(false);
    expect(rows(ul).length).toBeLessThan(30);
  });

  it("keeps the focused row drawn, in its place, when it scrolls out of view", async () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(20_000) });
    const link = rows(ul)[2]?.querySelector("a") as HTMLAnchorElement;
    // WebKit scrolls a newly focused element into view a frame later, which
    // would undo the scroll below; the link is in view already.
    link.focus({ preventScroll: true });
    ul.scrollTop = 10_000 * pitchOf(ul);
    await frames();
    expect(document.activeElement).toBe(link);
    expect(link.isConnected).toBe(true);
    expect(keysIn(ul)[0]).toBe("t2");
    expect(keysIn(ul)[1]).toBe("t9995");
  });

  it("patches only the five rows the app changes, keeping focus and scroll (seadex 7.2)", () => {
    const panel = document.createElement("div");
    panel.style.blockSize = "20rem";
    panel.style.overflowY = "auto";
    const table = document.createElement("table");
    table.className = "cp-table";
    table
      .createTHead()
      .insertRow()
      .append(
        ...["Copy", "Verdict", "Grab"].map((text) => {
          const th = document.createElement("th");
          th.textContent = text;
          return th;
        }),
      );
    const body = table.createTBody();
    panel.append(table);
    document.body.append(panel);
    const keys = keysOf(2000);
    const library = enhance(body, { keys, window: false });
    panel.scrollTop = 600;
    const link = library.rowOf("t20")?.querySelector("a") as HTMLAnchorElement;
    link.focus();
    const changed = ["t3", "t20", "t500", "t1200", "t1999"];
    const touched = new Set<Element>();
    const watch = new MutationObserver((records) => {
      for (const r of records) {
        const node = r.target instanceof Element ? r.target : r.target.parentElement;
        touched.add(node?.closest("tbody > tr") ?? body);
      }
    });
    watch.observe(table, { subtree: true, childList: true, attributes: true, characterData: true });
    for (const key of changed) {
      const row = library.rowOf(key);
      const cell = row instanceof HTMLTableRowElement ? row.cells[1] : undefined;
      if (cell !== undefined) {
        cell.textContent = "Not the best";
      }
    }
    library.update(keys);
    const records = watch.takeRecords();
    watch.disconnect();
    for (const r of records) {
      const node = r.target instanceof Element ? r.target : r.target.parentElement;
      touched.add(node?.closest("tbody > tr") ?? body);
    }
    expect([...touched].map((el) => (el as HTMLElement).dataset["key"]).sort()).toEqual(
      changed.toSorted(),
    );
    expect(document.activeElement).toBe(link);
    expect(panel.scrollTop).toBe(600);
  });

  it("keeps the row at the top of the view where it was when rows arrive above it", async () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(1000) });
    ul.scrollTop = 300.5 * pitchOf(ul);
    await frames();
    const top = ul.getBoundingClientRect().top;
    const seen = rowAt(ul, top);
    const was = seen.getBoundingClientRect().top;
    list.update([...keysOf(3, 5000), ...keysOf(1000)]);
    expect(rowAt(ul, top)).toBe(seen);
    expect(Math.abs(seen.getBoundingClientRect().top - was)).toBeLessThan(1);
  });

  it("shows a row put first while the reader is at the list's start", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(1000) });
    list.update(["new", ...keysOf(1000)]);
    expect(ul.scrollTop).toBe(0);
    expect(keysIn(ul)[0]).toBe("new");
  });

  it("glides the rows an update pushed down from where they showed, and lands a reset at once", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(20) });
    const [first] = rows(ul);
    const was = first?.getBoundingClientRect().top ?? 0;
    list.update(["new", ...keysOf(20)]);
    expect(keysIn(ul)[0]).toBe("new");
    const glides = first?.getAnimations() ?? [];
    expect(glides).toHaveLength(1);
    glides[0]?.pause();
    expect(first?.getBoundingClientRect().top).toBeCloseTo(was, 0);
    glides[0]?.finish();
    const [second] = rows(ul).slice(1);
    list.reset(["other", ...keysOf(20)]);
    expect(second?.getAnimations()).toEqual([]);
  });

  it("moves a reordered row around the focused one, which keeps its element and focus", () => {
    const ul = virtualList();
    const keys = keysOf(50);
    const list = enhance(ul, { keys });
    const focused = list.rowOf("t3") as HTMLElement;
    const link = focused.querySelector("a") as HTMLAnchorElement;
    link.focus();
    let blurred = false;
    link.addEventListener("blur", () => {
      blurred = true;
    });
    list.update(["t3", ...keys.filter((k) => k !== "t3")]);
    expect(keysIn(ul).slice(0, 3)).toEqual(["t3", "t0", "t1"]);
    expect(list.rowOf("t3")).toBe(focused);
    expect(document.activeElement).toBe(link);
    expect(blurred).toBe(false);
    list.update([...keys.filter((k) => k !== "t3"), "t3"]);
    expect(list.rowOf("t3")).toBe(focused);
    expect(document.activeElement).toBe(link);
    expect(blurred).toBe(false);
  });

  it("keeps the focused row in place on a reorder inside a shadow root", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    ul.setAttribute("aria-label", "Titles");
    host.attachShadow({ mode: "open" }).append(ul);
    const keys = keysOf(10);
    const list = enhance(ul, { keys, window: false });
    const focused = list.rowOf("t3") as HTMLElement;
    const link = focused.querySelector("a") as HTMLAnchorElement;
    link.focus();
    let blurred = false;
    link.addEventListener("blur", () => {
      blurred = true;
    });
    list.update(["t3", ...keys.filter((k) => k !== "t3")]);
    expect(keysIn(ul).slice(0, 3)).toEqual(["t3", "t0", "t1"]);
    expect(list.rowOf("t3")).toBe(focused);
    expect(host.shadowRoot?.activeElement).toBe(link);
    expect(blurred).toBe(false);
  });

  it("keeps the focused row in place when an update() inside a shadow root throws on a later round", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    ul.setAttribute("aria-label", "Titles");
    host.attachShadow({ mode: "open" }).append(ul);
    // A kept row is 30px and a new one 10px: the first round draws the new
    // rows at the kept ones' estimate, and the next asks for more, which
    // row() refuses.
    const row = (key: string): HTMLElement => {
      if (key.startsWith("n") && ul.querySelector('[data-key^="n"]') !== null) {
        throw new Error("no row");
      }
      const el = titleItem(key);
      el.style.blockSize = key.startsWith("n") ? "10px" : "30px";
      el.style.overflow = "hidden";
      return el;
    };
    const keys = keysOf(300);
    const list = enhance(ul, { keys, row });
    const focused = list.rowOf("t2") as HTMLElement;
    const link = focused.querySelector("a") as HTMLAnchorElement;
    link.focus();
    const before = keysIn(ul);
    let moved = false;
    const watch = new MutationObserver((records) => {
      moved ||= records.some((r) => [...r.removedNodes].includes(focused));
    });
    watch.observe(ul, { childList: true });
    const fresh = Array.from({ length: 100 }, (_, i) => `n${String(i)}`);
    // The first round moves t3 to t9 before t2, so putting them back moves
    // t2 unless the rollback holds it.
    expect(() => {
      list.update([...keys.slice(0, 2), ...keys.slice(3, 10), "t2", ...fresh, ...keys.slice(10)]);
    }).toThrow("no row");
    moved ||= watch.takeRecords().some((r) => [...r.removedNodes].includes(focused));
    watch.disconnect();
    expect(keysIn(ul)).toEqual(before);
    expect(moved).toBe(false);
    expect(host.shadowRoot?.activeElement).toBe(link);
  });

  it("moves focus to the row now in a removed row's place, never to the page", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(20) });
    const gone = list.rowOf("t4") as HTMLElement;
    gone.querySelector("a")?.focus();
    list.update(keysOf(20).filter((k) => k !== "t4"));
    expect(gone.hasAttribute("data-cp-leaving")).toBe(true);
    expect(document.activeElement).toBe(list.rowOf("t5")?.querySelector("a"));
    list.update([]);
    expect(gone.isConnected).toBe(false);
    expect(document.activeElement).toBe(ul);
  });

  it("passes over a disabled or unshown control in the row it moves focus to", () => {
    const ul = virtualList();
    const list = enhance(ul, {
      keys: keysOf(20),
      row: (key) => {
        const li = titleItem(key);
        const box = document.createElement("input");
        box.type = "checkbox";
        box.disabled = true;
        const gone = document.createElement("button");
        gone.hidden = true;
        li.querySelector(".cp-list-row")?.prepend(box, gone);
        return li;
      },
    });
    list.rowOf("t4")?.querySelector("a")?.focus();
    list.update(keysOf(20).filter((k) => k !== "t4"));
    expect(document.activeElement).toBe(list.rowOf("t5")?.querySelector("a"));
  });

  it("writes no tab order, role or aria-* attribute on an update that changes nothing", async () => {
    const ul = virtualList();
    const keys: (string | undefined)[] = [...keysOf(3), ...Array<undefined>(997)];
    const list = enhance(ul, { keys, need: () => undefined });
    await frames();
    const writes = await attributeWrites(document.body, async () => {
      list.update(keys);
      list.update([...keys], 1000);
      await frames();
    });
    expect(writes).toEqual([]);
  });

  it("draws a skeleton where a row is not loaded, asks the app for it, and is busy until it comes", () => {
    const ul = virtualList();
    const asked: [number, number][] = [];
    const keys: (string | undefined)[] = [...keysOf(3), ...Array<undefined>(997)];
    const list = enhance(ul, {
      keys,
      need: (start, end) => {
        asked.push([start, end]);
      },
    });
    const drawn = [...ul.children].filter((el) => el.getAttribute("data-part") !== "spacer");
    expect(asked).toEqual([[3, drawn.length]]);
    expect(ul.getAttribute("aria-busy")).toBe("true");
    const skeleton = drawn[3];
    expect(skeleton?.getAttribute("aria-hidden")).toBe("true");
    expect(skeleton?.querySelector(".cp-list-row[data-skeleton] .cp-skeleton")).not.toBeNull();
    list.update([...keysOf(drawn.length), ...Array<undefined>(1000 - drawn.length)]);
    expect(ul.hasAttribute("aria-busy")).toBe(false);
    expect(ul.querySelector("[data-skeleton]")).toBeNull();
    expect(skeleton?.isConnected).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it("draws a skeleton as tall as a loaded row, so the scroll height holds when one is drawn", async () => {
    const ul = virtualList();
    enhance(ul, { keys: [...keysOf(100), ...Array<undefined>(900)] });
    await frames();
    const loaded = rows(ul)[1]?.getBoundingClientRect().height;
    const height = ul.scrollHeight;
    ul.scrollTop = 150 * pitchOf(ul);
    await frames();
    await frames();
    const skeletons = [...ul.querySelectorAll<HTMLElement>(":scope > li:has(> [data-skeleton])")];
    expect(skeletons.length).toBeGreaterThan(0);
    for (const li of skeletons) {
      expect(li.getBoundingClientRect().height).toBe(loaded);
    }
    expect(Math.abs(ul.scrollHeight - height)).toBeLessThan(1);
  });

  /** Scrolls `box` to `top` and waits for the draw it starts. */
  const scrollTo = async (box: HTMLElement, top: number): Promise<void> => {
    box.scrollTop = top;
    await frames();
    await frames();
  };

  it("keeps a list's skeletons in the loaded rows' shape once those rows have left the window", async () => {
    const ul = virtualList();
    enhance(ul, { keys: [...keysOf(40), ...Array<undefined>(960)] });
    await frames();
    const loaded = rows(ul)[1]?.getBoundingClientRect().height;
    const pitch = pitchOf(ul);
    const skeletons = () => [
      ...ul.querySelectorAll<HTMLElement>(":scope > li > .cp-list-row[data-skeleton]"),
    ];
    await scrollTo(ul, 45 * pitch);
    await scrollTo(ul, 200 * pitch);
    expect(rows(ul)).toHaveLength(0);
    const height = ul.scrollHeight;
    await scrollTo(ul, 600 * pitch);
    expect(skeletons().length).toBeGreaterThan(0);
    for (const row of skeletons()) {
      expect(row.parentElement?.getBoundingClientRect().height).toBe(loaded);
      expect(row.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(1);
      expect(row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton')).toHaveLength(1);
    }
    expect(Math.abs(ul.scrollHeight - height)).toBeLessThan(1);
  });

  /** A grouped list's row: a day's heading for a key starting `h`, a title
   *  row with a second line for one starting `d`, else a title row. */
  function groupedItem(key: string): HTMLLIElement {
    if (key.startsWith("h")) {
      const heading = document.createElement("h3");
      heading.className = "cp-list-heading";
      heading.textContent = `Day ${key}`;
      const li = document.createElement("li");
      li.dataset["key"] = key;
      li.append(heading);
      return li;
    }
    const li = titleItem(key);
    if (key.startsWith("d")) {
      const meta = document.createElement("span");
      meta.className = "cp-meta";
      meta.textContent = "TV, 2024";
      li.querySelector(".cp-cell-stack")?.append(meta);
    }
    return li;
  }

  /** Each skeleton is `height` tall, with one bar in its stack and one at its end. */
  function expectTitleSkeletons(ul: HTMLElement, height: number | undefined): void {
    const skeletons = [
      ...ul.querySelectorAll<HTMLElement>(":scope > li > .cp-list-row[data-skeleton]"),
    ];
    expect(skeletons.length).toBeGreaterThan(0);
    for (const row of skeletons) {
      expect(row.parentElement?.getBoundingClientRect().height).toBe(height);
      expect(row.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(1);
      expect(row.querySelectorAll(':scope > [data-part="end"] > .cp-skeleton')).toHaveLength(1);
    }
  }

  it("passes over a grouped list's first heading for its skeletons' shape, and keeps it once update() drops that row", async () => {
    const ul = virtualList();
    const list = enhance(ul, {
      keys: ["h0", ...keysOf(39, 1), ...Array<undefined>(960)],
      row: groupedItem,
    });
    await frames();
    const loaded = rows(ul)[1]?.getBoundingClientRect().height;
    const pitch = pitchOf(ul);
    await scrollTo(ul, 45 * pitch);
    await scrollTo(ul, 200 * pitch);
    await scrollTo(ul, 600 * pitch);
    expect(rows(ul)).toHaveLength(0);
    expectTitleSkeletons(ul, loaded);
    list.update(["h0", ...keysOf(38, 2), ...Array<undefined>(961)]);
    await frames();
    await frames();
    expect(rows(ul)).toHaveLength(0);
    expectTitleSkeletons(ul, loaded);
  });

  it("passes over a heading drawn first among update()'s new rows, taking the title row after it", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: ["d0", "d1", ...Array<undefined>(998)], row: groupedItem });
    expect(
      ul.querySelector("li > [data-skeleton] > .cp-cell-stack > .cp-skeleton + .cp-skeleton"),
    ).not.toBeNull();
    list.update(["h0", "t1", ...Array<undefined>(998)]);
    expect(keysIn(ul)).toEqual(["h0", "t1"]);
    expectTitleSkeletons(ul, list.rowOf("t1")?.getBoundingClientRect().height);
  });

  it("keeps a cover table's skeletons in its rows' shape once those rows have left the window", async () => {
    const panel = document.createElement("div");
    panel.style.blockSize = "15rem";
    panel.style.inlineSize = "40rem";
    panel.style.overflowY = "auto";
    const table = document.createElement("table");
    table.className = "cp-table";
    const head = table.createTHead().insertRow();
    for (const text of ["Title", "Size"]) {
      const th = document.createElement("th");
      th.textContent = text;
      head.append(th);
    }
    const body = table.createTBody();
    body.dataset["virtual"] = "";
    panel.append(table);
    document.body.append(panel);
    const coverRow = (key: string): HTMLTableRowElement => {
      const tr = document.createElement("tr");
      tr.dataset["key"] = key;
      tr.insertCell().innerHTML =
        `<div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span>` +
        `<div class="cp-cell-stack"><a href="#${key}">Title ${key}</a><span class="cp-meta">TV, 2024</span></div></div>`;
      tr.insertCell().textContent = "33.0 GB";
      return tr;
    };
    enhanceKeyedList(body, {
      keys: [...keysOf(40), ...Array<undefined>(960)],
      row: coverRow,
      signal: life.signal,
    });
    await frames();
    const loaded = rows(body)[1]?.getBoundingClientRect().height;
    const pitch = pitchOf(body);
    await scrollTo(panel, 45 * pitch);
    await scrollTo(panel, 200 * pitch);
    expect(rows(body)).toHaveLength(0);
    const height = panel.scrollHeight;
    await scrollTo(panel, 600 * pitch);
    const skeletons = [...body.querySelectorAll<HTMLTableRowElement>(":scope > tr[data-skeleton]")];
    expect(skeletons.length).toBeGreaterThan(0);
    for (const tr of skeletons) {
      expect(tr.getBoundingClientRect().height).toBe(loaded);
      expect(tr.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    }
    expect(Math.abs(panel.scrollHeight - height)).toBeLessThan(1);
  });

  /** A scrolling table whose rows keyed `c…` hold a cover and two lines,
   *  and whose other rows hold one link. */
  function mixedTable(keys: KeyedListKeys) {
    const panel = document.createElement("div");
    panel.style.blockSize = "15rem";
    panel.style.inlineSize = "40rem";
    panel.style.overflowY = "auto";
    const table = document.createElement("table");
    table.className = "cp-table";
    const head = table.createTHead().insertRow();
    for (const text of ["Title", "Size"]) {
      const th = document.createElement("th");
      th.textContent = text;
      head.append(th);
    }
    const body = table.createTBody();
    body.dataset["virtual"] = "";
    panel.append(table);
    document.body.append(panel);
    const anyRow = (key: string): HTMLTableRowElement => {
      const tr = document.createElement("tr");
      tr.dataset["key"] = key;
      tr.insertCell().innerHTML = key.startsWith("c")
        ? `<div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span>` +
          `<div class="cp-cell-stack"><a href="#${key}">Title ${key}</a><span class="cp-meta">TV, 2024</span></div></div>`
        : `<a href="#${key}">Copy ${key}</a>`;
      tr.insertCell().textContent = "33.0 GB";
      return tr;
    };
    const list = enhanceKeyedList(body, { keys, row: anyRow, signal: life.signal });
    const skeletons = () => [
      ...body.querySelectorAll<HTMLTableRowElement>(":scope > tr[data-skeleton]"),
    ];
    return { panel, body, list, skeletons };
  }

  it("keeps its skeletons' shape when update() drops the first row while the window holds none", async () => {
    const { panel, body, list, skeletons } = mixedTable([
      ...keysOf(40).map((k) => `c${k}`),
      ...Array<undefined>(960),
    ]);
    await frames();
    const cover = rows(body)[1]?.getBoundingClientRect().height;
    const pitch = pitchOf(body);
    await scrollTo(panel, 200 * pitch);
    await scrollTo(panel, 600 * pitch);
    expect(rows(body)).toHaveLength(0);
    const height = panel.scrollHeight;
    list.update([...keysOf(39, 1).map((k) => `c${k}`), ...Array<undefined>(961)]);
    await frames();
    await frames();
    expect(skeletons().length).toBeGreaterThan(0);
    for (const tr of skeletons()) {
      expect(tr.getBoundingClientRect().height).toBe(cover);
      expect(tr.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    }
    expect(Math.abs(panel.scrollHeight - height)).toBeLessThan(1);
  });

  it("takes its skeletons' shape from a row still drawn once update() drops the first row", async () => {
    const { panel, body, list, skeletons } = mixedTable([
      "ct0",
      ...keysOf(39, 1),
      ...Array<undefined>(960),
    ]);
    await frames();
    const plain = rows(body)[2]?.getBoundingClientRect().height;
    await scrollTo(panel, 38 * pitchOf(body));
    expect(rows(body).length).toBeGreaterThan(0);
    expect(skeletons().length).toBeGreaterThan(0);
    expect(body.querySelector("tr[data-skeleton] .cp-title-cell")).not.toBeNull();
    const drawn = rows(body);
    list.update([...keysOf(39, 1), ...Array<undefined>(961)]);
    await frames();
    await frames();
    expect(rows(body).filter((tr) => drawn.includes(tr)).length).toBeGreaterThan(0);
    expect(skeletons().length).toBeGreaterThan(0);
    for (const tr of skeletons()) {
      expect(tr.getBoundingClientRect().height).toBe(plain);
      expect(tr.querySelector(".cp-title-cell")).toBeNull();
    }
  });

  it("takes its skeletons' shape anew once update() swaps in rows of another shape", async () => {
    const tail = Array<undefined>(960);
    const { panel, body, list } = mixedTable([...keysOf(40).map((k) => `c${k}`), ...tail]);
    await frames();
    const cover = rows(body)[1]?.getBoundingClientRect().height;
    await scrollTo(panel, 200 * pitchOf(body));
    expect(body.querySelector("tr[data-skeleton] .cp-title-cell")).not.toBeNull();
    list.update([...keysOf(40).map((k) => `p${k}`), ...tail]);
    await scrollTo(panel, 0);
    const plain = rows(body)[1]?.getBoundingClientRect().height;
    expect(plain).not.toBe(cover);
    await scrollTo(panel, 600 * pitchOf(body));
    const skeletons = [...body.querySelectorAll<HTMLTableRowElement>(":scope > tr[data-skeleton]")];
    expect(skeletons.length).toBeGreaterThan(0);
    for (const tr of skeletons) {
      expect(tr.getBoundingClientRect().height).toBe(plain);
      expect(tr.querySelector(".cp-title-cell")).toBeNull();
    }
  });

  it("draws a skeleton in a table body outside a table, and its columns once the body is in one", () => {
    const body = document.createElement("tbody");
    const edited = document.createElement("input");
    edited.value = "Edited";
    body.insertRow().insertCell().append(edited);
    const list = enhance(body, { keys: [undefined], window: false });
    const [alone] = body.rows;
    expect(alone?.hasAttribute("data-skeleton")).toBe(true);
    expect(alone?.cells).toHaveLength(1);
    expect(edited.isConnected).toBe(false);
    const table = document.createElement("table");
    table.className = "cp-table";
    const head = table.createTHead().insertRow();
    for (const text of ["Title", "Verdict", "Size"]) {
      head.insertCell().textContent = text;
    }
    table.append(body);
    document.body.append(table);
    list.update([undefined, undefined]);
    expect([...body.rows].map((tr) => tr.cells.length)).toEqual([3, 3]);
  });

  it("leaves the container's children when row() throws on the first draw", () => {
    const ul = virtualList();
    const held = document.createElement("li");
    ul.append(held);
    expect(() =>
      enhance(ul, {
        keys: ["a"],
        row: () => {
          throw new Error("no row");
        },
      }),
    ).toThrow("no row");
    expect([...ul.children]).toEqual([held]);
  });

  it.each(["list", "table"] as const)(
    "puts a %s's edited child, its focus and its state back when row() throws on a later round of the first draw",
    async (kind) => {
      const panel = document.createElement("div");
      panel.style.blockSize = "400px";
      panel.style.overflowY = "auto";
      document.body.append(panel);
      let container: HTMLUListElement | HTMLTableSectionElement;
      let held: HTMLElement;
      const input = document.createElement("input");
      if (kind === "list") {
        container = virtualList();
        held = document.createElement("li");
        held.append(input);
        panel.append(container);
      } else {
        const table = document.createElement("table");
        table.className = "cp-table";
        table.createTHead().insertRow().insertCell().textContent = "Copy";
        container = table.createTBody();
        const tr = container.insertRow();
        tr.insertCell().append(input);
        held = tr;
        panel.append(table);
      }
      container.append(held);
      input.focus();
      input.value = "edited";
      input.setSelectionRange(2, 4);
      let calls = 0;
      // The first round draws the 48px estimate's few rows; once they are
      // measured at about 10px, the next round reaches row 20.
      const row = (key: string, i: number): HTMLElement => {
        calls += 1;
        if (i === 20) {
          throw new Error("no row");
        }
        const el = kind === "list" ? titleItem(key) : copyRow(key);
        el.style.blockSize = "10px";
        el.style.overflow = "hidden";
        for (const cell of el instanceof HTMLTableRowElement ? el.cells : []) {
          cell.style.cssText = "padding: 0; block-size: 10px; font-size: 8px; line-height: 10px";
        }
        return el;
      };
      const keys: KeyedListKeys = ["t0", undefined, ...keysOf(198, 2)];
      expect(() => enhance(container, { keys, overscan: 0, row })).toThrow("no row");
      expect([...container.children]).toEqual([held]);
      expect(container.children[0]).toBe(held);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe("edited");
      expect([input.selectionStart, input.selectionEnd]).toEqual([2, 4]);
      expect(container.hasAttribute("aria-busy")).toBe(false);
      expect(container.closest("table")?.hasAttribute("aria-rowcount") ?? false).toBe(false);
      const after = calls;
      // Nothing the failed draw observed or asked for draws again.
      held.style.blockSize = "30px";
      await frames();
      await frames();
      expect(calls).toBe(after);
      expect(container.children[0]).toBe(held);
      expect(container.children).toHaveLength(1);
      expect(document.activeElement).toBe(input);
    },
  );

  it.each(["list", "table"] as const)(
    "puts back a %s's own nodes, a row row() reused without its marks, and a selection in a row it removed when the first draw throws on a later round",
    (kind) => {
      const panel = document.createElement("div");
      panel.style.blockSize = "400px";
      panel.style.overflowY = "auto";
      document.body.append(panel);
      const short = (el: HTMLElement): HTMLElement => {
        el.style.blockSize = "10px";
        el.style.overflow = "hidden";
        for (const cell of el instanceof HTMLTableRowElement ? el.cells : []) {
          cell.style.cssText = "padding: 0; block-size: 10px; font-size: 8px; line-height: 10px";
        }
        return el;
      };
      const editable = document.createElement("span");
      editable.contentEditable = "true";
      editable.textContent = "edited text";
      let container: HTMLUListElement | HTMLTableSectionElement;
      let held: HTMLElement;
      let edited: HTMLElement;
      if (kind === "list") {
        container = virtualList();
        held = titleItem("t0");
        edited = document.createElement("li");
        edited.append(editable);
        panel.append(container);
      } else {
        const table = document.createElement("table");
        table.className = "cp-table";
        table.createTHead().insertRow().insertCell().textContent = "Copy";
        container = table.createTBody();
        held = copyRow("t0");
        const tr = document.createElement("tr");
        tr.insertCell().append(editable);
        edited = tr;
        panel.append(table);
      }
      const sentinel = document.createComment("app");
      container.append(sentinel, short(held), edited);
      const text = editable.firstChild as Text;
      editable.focus();
      document.getSelection()?.setBaseAndExtent(text, 1, text, 4);
      // Round one draws the 48px estimate's eight rows, the held one among
      // them; once they measure 10px, the next round reaches row 12.
      const row = (key: string, i: number): HTMLElement => {
        if (i === 12) {
          throw new Error("no row");
        }
        return key === "t0" ? held : short(kind === "list" ? titleItem(key) : copyRow(key));
      };
      const keys: KeyedListKeys = ["t0", undefined, ...keysOf(198, 2)];
      expect(() => enhance(container, { keys, overscan: 0, row })).toThrow("no row");
      expect(container.childNodes).toHaveLength(3);
      expect(container.childNodes[0]).toBe(sentinel);
      expect(container.childNodes[1]).toBe(held);
      expect(container.childNodes[2]).toBe(edited);
      for (const name of ["aria-setsize", "aria-posinset", "aria-rowindex"]) {
        expect(held.hasAttribute(name)).toBe(false);
      }
      expect(document.activeElement).toBe(editable);
      const selection = document.getSelection();
      expect([selection?.anchorNode, selection?.anchorOffset]).toEqual([text, 1]);
      expect([selection?.focusNode, selection?.focusOffset]).toEqual([text, 4]);
    },
  );

  it.each([true, false])(
    "leaves the count and every lookup as they were when update() is refused, and takes the same update again, window %s",
    (window) => {
      const ul = virtualList();
      const count = document.createElement("p");
      document.body.append(count);
      const twin = titleItem("twin");
      let share = true;
      const list = enhance(ul, {
        keys: ["a"],
        window,
        count,
        row: (key) => (share && key !== "a" ? twin : titleItem(key)),
      });
      const a = list.rowOf("a");
      const link = a?.querySelector("a");
      link?.focus();
      expect(() => {
        list.update(["b", "c"]);
      }).toThrow('row() gave the row of "b" for "c"');
      expect(rows(ul)).toHaveLength(1);
      expect(rows(ul)[0]).toBe(a);
      expect(list.length).toBe(1);
      expect(list.rowOf("a")).toBe(a);
      expect(list.rowOf("b")).toBeUndefined();
      expect(list.rowOf("c")).toBeUndefined();
      expect(twin.isConnected).toBe(false);
      expect(document.activeElement).toBe(link);
      expect(count.textContent).toBe("1 of 1\u00a0title");
      share = false;
      list.update(["b", "c"]);
      expect(keysIn(ul)).toEqual(["b", "c"]);
      expect(list.length).toBe(2);
      expect(list.rowOf("a")).toBeUndefined();
      expect(list.rowOf("b")?.isConnected).toBe(true);
      expect(list.rowOf("c")?.isConnected).toBe(true);
      expect(count.textContent).toBe("2 of 2\u00a0titles");
    },
  );

  it.each(["update", "reset"] as const)(
    "puts back the rows, their marks and places, focus, the scroll and every lookup when %s() throws on a later round",
    async (call) => {
      const panel = document.createElement("div");
      panel.style.blockSize = "400px";
      panel.style.overflowY = "auto";
      document.body.append(panel);
      const ul = virtualList();
      panel.append(ul);
      const count = document.createElement("p");
      document.body.append(count);
      let refuse = true;
      // A kept row is 30px and a new one 10px: the first round draws the
      // new rows at the kept ones' estimate, and once they measure short the
      // next round asks for more, which row() refuses.
      const row = (key: string): HTMLElement => {
        if (refuse && key.startsWith("n") && ul.querySelector('[data-key^="n"]') !== null) {
          throw new Error("no row");
        }
        const el = titleItem(key);
        el.style.blockSize = key.startsWith("n") ? "10px" : "30px";
        el.style.overflow = "hidden";
        return el;
      };
      const old = keysOf(300);
      const list = enhance(ul, { keys: old, count, row });
      panel.scrollTop = 1500;
      await frames();
      await frames();
      const top = rowAt(ul, panel.getBoundingClientRect().top);
      const at = old.indexOf(top.dataset["key"] ?? "");
      const link = list.rowOf(old[at + 2] ?? "")?.querySelector("a");
      link?.focus();
      await frames();
      const nodes = [...ul.childNodes];
      const marks = nodes.map((n) =>
        n instanceof HTMLElement
          ? [
              n.getAttribute("aria-setsize"),
              n.getAttribute("aria-posinset"),
              n.style.blockSize,
              Math.round(n.getBoundingClientRect().top),
            ]
          : [],
      );
      const looked = new Map(rows(ul).map((el) => [el.dataset["key"] ?? "", el]));
      const scroll = panel.scrollTop;
      const fresh = (n: number): string[] => Array.from({ length: n }, (_, i) => `n${String(i)}`);
      const next =
        call === "update"
          ? [...old.slice(0, at + 9), ...fresh(100), ...old.slice(at + 9)]
          : fresh(300);
      const same = (): void => {
        expect(ul.childNodes).toHaveLength(nodes.length);
        expect([...ul.childNodes].every((n, i) => n === nodes[i])).toBe(true);
        expect(
          nodes.map((n) =>
            n instanceof HTMLElement
              ? [
                  n.getAttribute("aria-setsize"),
                  n.getAttribute("aria-posinset"),
                  n.style.blockSize,
                  Math.round(n.getBoundingClientRect().top),
                ]
              : [],
          ),
        ).toEqual(marks);
        expect(panel.scrollTop).toBe(scroll);
        expect(document.activeElement).toBe(link);
        expect(list.length).toBe(300);
        for (const [key, el] of looked) {
          expect(list.rowOf(key)).toBe(el);
        }
        expect(list.rowOf("n0")).toBeUndefined();
        expect(count.textContent).toBe("300 of 300\u00a0titles");
      };
      expect(() => {
        list[call](next);
      }).toThrow("no row");
      same();
      await frames();
      await frames();
      same();
      refuse = false;
      list[call](next);
      expect(list.length).toBe(next.length);
      expect(list.rowOf("n0")?.isConnected).toBe(true);
    },
  );

  it("draws its skeletons again once a retained row's patch changes its shape", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: ["a", undefined], window: false });
    const meta = document.createElement("span");
    meta.className = "cp-meta";
    meta.textContent = "TV, 2024";
    list.rowOf("a")?.querySelector(".cp-cell-stack")?.append(meta);
    list.update(["a", undefined, undefined]);
    // The first row has no line above it, so the rows' own boxes compare.
    const height = list.rowOf("a")?.querySelector(".cp-list-row")?.getBoundingClientRect().height;
    const skeletons = [...ul.querySelectorAll(":scope > li > .cp-list-row[data-skeleton]")];
    expect(skeletons).toHaveLength(2);
    for (const row of skeletons) {
      expect(row.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(2);
      // Firefox keeps a px length to a float's precision, 0.00002px off.
      expect(row.getBoundingClientRect().height).toBeCloseTo(height ?? 0, 3);
    }
  });

  it("re-marks a long list's new skeletons once each, never the whole list per row, when its model's shape changes", async () => {
    const actions = new AbortController();
    installRowActions({ signal: actions.signal });
    const ul = virtualList();
    const list = enhance(ul, { keys: ["a", ...Array<undefined>(200)], window: false });
    await settle();
    // The list's first size check runs in the shared frame after its
    // resize observer first reports, so the spy goes on once that is done.
    await frames();
    // The spy is on before the patch: a list drawn whole may reshape on
    // the model's resize, before update() runs.
    const scans = vi.spyOn(Element.prototype, "querySelectorAll");
    const meta = document.createElement("span");
    meta.className = "cp-meta";
    meta.textContent = "TV, 2024";
    list.rowOf("a")?.querySelector(".cp-cell-stack")?.append(meta);
    list.update(["a", ...Array<undefined>(200)]);
    await frames();
    await settle();
    const ofList = scans.mock.contexts.filter((el) => el === ul).length;
    scans.mockRestore();
    actions.abort();
    expect(ul.querySelectorAll(":scope > li > .cp-list-row[data-skeleton]")).toHaveLength(200);
    expect(
      ul.querySelector(":scope > li > .cp-list-row[data-skeleton] > .cp-cell-stack")?.children,
    ).toHaveLength(2);
    expect(list.rowOf("a")?.querySelector(".cp-list-row")?.hasAttribute("data-cp-row-action")).toBe(
      true,
    );
    expect(ofList).toBe(0);
  });

  it("takes its skeletons' shape from the model's new row once row() draws its key again", async () => {
    const ul = virtualList();
    let lines = 1;
    const row = (key: string): HTMLLIElement => {
      const li = titleItem(key);
      if (key === "t0" && lines === 2) {
        const meta = document.createElement("span");
        meta.className = "cp-meta";
        meta.textContent = "TV, 2024";
        li.querySelector(".cp-cell-stack")?.append(meta);
      }
      return li;
    };
    const list = enhance(ul, { keys: ["t0", undefined, ...keysOf(400, 2)], row });
    await frames();
    const first = list.rowOf("t0");
    await scrollTo(ul, ul.scrollHeight / 2);
    expect(list.rowOf("t0")).toBeUndefined();
    lines = 2;
    await scrollTo(ul, 0);
    const again = list.rowOf("t0");
    expect(again).not.toBe(first);
    const skeleton = ul.querySelector(":scope > li > .cp-list-row[data-skeleton]");
    expect(skeleton?.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(2);
    // The first row has no line above it, so the rows' own boxes compare.
    const height = again?.querySelector(".cp-list-row")?.getBoundingClientRect().height ?? 0;
    expect(skeleton?.getBoundingClientRect().height).toBeCloseTo(height, 3);
  });

  it("keeps its model's shape once row() hands the model's element to a two-line row, before the model comes back", async () => {
    const ul = virtualList();
    let spare: HTMLLIElement | undefined;
    const row = (key: string): HTMLLIElement => {
      if (key !== "b" || spare === undefined) {
        const li = titleItem(key);
        if (key === "a") {
          spare = li;
        }
        return li;
      }
      // The app recycles the model's element, out of the window now.
      const two = titleItem(key);
      const meta = document.createElement("span");
      meta.className = "cp-meta";
      meta.textContent = "TV, 2024";
      two.querySelector(".cp-cell-stack")?.append(meta);
      spare.dataset["key"] = key;
      spare.replaceChildren(...two.childNodes);
      return spare;
    };
    const keys: KeyedListKeys = ["a", ...Array<undefined>(60), "b", ...Array<undefined>(600)];
    const list = enhance(ul, { keys, row });
    await frames();
    const skeletons = () => [
      ...ul.querySelectorAll<HTMLElement>(":scope > li > .cp-list-row[data-skeleton]"),
    ];
    const height = skeletons()[1]?.parentElement?.getBoundingClientRect().height;
    await scrollTo(ul, ul.scrollHeight / 2);
    list.reveal("b");
    await frames();
    await frames();
    expect(list.rowOf("a")).toBeUndefined();
    expect(list.rowOf("b")).toBe(spare);
    expect(spare?.querySelectorAll(".cp-cell-stack > *")).toHaveLength(2);
    expect(skeletons().length).toBeGreaterThan(1);
    for (const skeleton of skeletons()) {
      expect(skeleton.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(1);
      expect(skeleton.parentElement?.getBoundingClientRect().height).toBe(height);
    }
    // A new width shapes the skeletons again, from the model's last shape.
    ul.style.inlineSize = "30rem";
    await frames();
    await frames();
    expect(list.rowOf("a")).toBeUndefined();
    for (const skeleton of skeletons()) {
      expect(skeleton.querySelectorAll(":scope > .cp-cell-stack > .cp-skeleton")).toHaveLength(1);
    }
  });

  /** A table of two columns whose body the test fills. */
  function twoColumns(): HTMLTableSectionElement {
    const table = document.createElement("table");
    table.className = "cp-table";
    const head = table.createTHead().insertRow();
    for (const text of ["Pick", "Title"]) {
      const th = document.createElement("th");
      th.textContent = text;
      head.append(th);
    }
    const body = table.createTBody();
    document.body.append(table);
    return body;
  }

  /** Per row, the columns its own cells span, and whether its last cell
   *  ends at the head's last, so no row adds a column. */
  const columnsOf = (body: HTMLTableSectionElement): [number, boolean][] => {
    const end = body.closest("table")?.tHead?.rows[0]?.cells[1]?.getBoundingClientRect().right;
    return [...body.rows].map((tr) => [
      [...tr.cells].reduce((n, cell) => n + cell.colSpan, 0),
      Math.abs((tr.cells[tr.cells.length - 1]?.getBoundingClientRect().right ?? 0) - (end ?? 0)) <
        1,
    ]);
  };

  /** The row spans of a body's skeletons' cells. */
  const standSpans = (body: HTMLTableSectionElement): number[] =>
    [...body.querySelectorAll<HTMLTableCellElement>(":scope > tr[data-skeleton] > td")].map(
      (td) => td.rowSpan,
    );

  it("draws a skeleton under a row's cell spanning two rows in the columns it leaves free", () => {
    const body = twoColumns();
    const row = (key: string): HTMLTableRowElement => {
      const tr = document.createElement("tr");
      tr.dataset["key"] = key;
      const pick = tr.insertCell();
      pick.rowSpan = 2;
      pick.textContent = "x";
      tr.insertCell().innerHTML = `<a href="#${key}">Title ${key}</a>`;
      return tr;
    };
    enhance(body, { keys: ["a", undefined, undefined], row, window: false });
    expect(body.rows[1]?.dataset["skeleton"]).toBe("");
    expect(columnsOf(body)).toEqual([
      [2, true],
      [1, true],
      [2, true],
    ]);
    expect(standSpans(body)).toEqual([1, 1, 1]);
  });

  it("draws a skeleton in every column once a row above spans down into its model row", () => {
    const body = twoColumns();
    const row = (key: string): HTMLTableRowElement => {
      const tr = document.createElement("tr");
      tr.dataset["key"] = key;
      const pick = tr.insertCell();
      pick.textContent = "x";
      if (key === "x") {
        pick.rowSpan = 2;
      }
      tr.insertCell().innerHTML = `<a href="#${key}">Title ${key}</a>`;
      return tr;
    };
    const list = enhance(body, { keys: ["a", undefined], row, window: false });
    // The app patches its row under the cell the new row above spans down.
    (list.rowOf("a") as HTMLTableRowElement | undefined)?.cells[0]?.remove();
    list.update(["x", "a", undefined]);
    expect(body.rows[2]?.dataset["skeleton"]).toBe("");
    expect(columnsOf(body)).toEqual([
      [2, true],
      [1, true],
      [2, true],
    ]);
    expect(standSpans(body)).toEqual([1, 1]);
  });

  it.each(["list", "table"] as const)(
    "gives a %s drawn whole the skeleton height of its model as drawn, and again once the model's height changes",
    async (kind) => {
      const long = "A title long enough to wrap onto a few lines in a narrow box";
      let container: HTMLUListElement | HTMLTableSectionElement;
      let box: HTMLElement;
      if (kind === "list") {
        container = document.createElement("ul");
        container.className = "cp-list";
        box = container;
      } else {
        const table = document.createElement("table");
        table.className = "cp-table";
        table.createTHead().insertRow().insertCell().textContent = "Title";
        container = table.createTBody();
        box = table;
      }
      box.style.inlineSize = "14rem";
      document.body.append(box);
      const row = (key: string): HTMLElement => {
        const link = document.createElement("a");
        link.href = `#${key}`;
        link.textContent = long;
        if (container instanceof HTMLTableSectionElement) {
          const tr = document.createElement("tr");
          tr.insertCell().append(link);
          return tr;
        }
        const stack = document.createElement("span");
        stack.className = "cp-cell-stack";
        stack.append(link);
        const shape = document.createElement("div");
        shape.className = "cp-list-row";
        shape.append(stack);
        const li = document.createElement("li");
        li.append(shape);
        return li;
      };
      const list = enhance(container, { keys: ["a", undefined], window: false, row });
      const boxOf = (el: Element | null | undefined) =>
        (kind === "list" ? el?.querySelector(":scope > .cp-list-row") : el)?.getBoundingClientRect()
          .height ?? 0;
      const model = () => boxOf(list.rowOf("a"));
      const skeleton = () =>
        boxOf(
          [...container.children].find(
            (el) => el.matches("[data-skeleton]") || el.querySelector("[data-skeleton]") !== null,
          ),
        );
      const wrapped = model();
      expect(skeleton()).toBeCloseTo(wrapped, 3);
      // The app patches the model taller, with no update().
      const link = list.rowOf("a")?.querySelector("a");
      if (link instanceof HTMLElement) {
        link.style.display = "block";
        link.style.paddingBlock = "1rem";
      }
      await frames();
      await frames();
      expect(model()).toBeGreaterThan(wrapped + 1);
      expect(skeleton()).toBeCloseTo(model(), 3);
    },
  );

  it("draws skeletons measured before a smaller text size at its row height", async () => {
    const root = document.documentElement;
    try {
      const ul = virtualList();
      enhance(ul, { keys: [...keysOf(3), ...Array<undefined>(997)] });
      await frames();
      const skeletons = () =>
        [...ul.querySelectorAll<HTMLElement>(":scope > li:has(> [data-skeleton])")].map(
          (li) => li.getBoundingClientRect().height,
        );
      const was = skeletons()[0];
      expect(was).toBeDefined();
      await scrollTo(ul, 600 * pitchOf(ul));
      expect(rows(ul)).toHaveLength(0);
      root.style.fontSize = "12px";
      await scrollTo(ul, ul.scrollTop + 1);
      const heights = skeletons();
      expect(heights.length).toBeGreaterThan(0);
      await scrollTo(ul, 0);
      const loaded = rows(ul)[1]?.getBoundingClientRect().height;
      expect(loaded).not.toBe(was);
      expect(heights).toEqual(heights.map(() => loaded));
    } finally {
      root.style.removeProperty("font-size");
    }
  });

  it("draws a table's skeleton in its rows' shape, under the head's columns", () => {
    const table = document.createElement("table");
    table.className = "cp-table";
    const head = table.createTHead().insertRow();
    for (const [name, col] of [
      ["Title", undefined],
      ["Verdict", undefined],
      ["Size", "num"],
    ] as const) {
      const th = document.createElement("th");
      th.textContent = name;
      if (col !== undefined) {
        th.dataset["col"] = col;
      }
      head.append(th);
    }
    const body = table.createTBody();
    document.body.append(table);
    enhance(body, { keys: [...keysOf(2), undefined], window: false });
    const skeleton = body.rows[2] as HTMLTableRowElement;
    expect(skeleton.hasAttribute("data-skeleton")).toBe(true);
    expect(skeleton.getAttribute("aria-hidden")).toBe("true");
    expect([...skeleton.cells].map((c) => c.dataset["col"])).toEqual([undefined, undefined, "num"]);
    expect(skeleton.getBoundingClientRect().height).toBe(
      body.rows[1]?.getBoundingClientRect().height,
    );
  });

  it("writes the count in subflux's words, and says it once a new set settles", async () => {
    const ul = virtualList();
    const count = document.createElement("span");
    document.body.append(count);
    const list = enhance(ul, { keys: keysOf(640), count, settle: 50 });
    expect(count.textContent).toBe("640 of 640\u00a0titles");
    list.reset(keysOf(5), 640);
    expect(count.textContent).toBe("5 of 640\u00a0titles");
    await expect.poll(polite).toBe("5 of 640\u00a0titles");
  });

  it("writes the default count in the list's language, its noun bound to the number and singular for one", () => {
    const box = document.createElement("div");
    box.lang = "de";
    const ul = virtualList();
    const count = document.createElement("span");
    box.append(ul, count);
    document.body.append(box);
    const list = enhance(ul, { keys: keysOf(1_234), count });
    expect(count.textContent).toBe("1.234 of 1.234\u00a0titles");
    list.reset(keysOf(1), 1);
    expect(count.textContent).toBe("1 of 1\u00a0title");
  });

  it("says only the last of counts settling 20ms apart, after another source's words", async () => {
    const ul = virtualList();
    const count = document.createElement("span");
    document.body.append(count);
    const list = enhance(ul, { keys: keysOf(640), count, settle: 0 });
    const region = document.querySelector('[aria-live="polite"]') as HTMLElement;
    const heard: string[] = [];
    const watch = new MutationObserver(() => {
      if (region.textContent !== "") {
        heard.push(region.textContent);
      }
    });
    watch.observe(region, { childList: true, characterData: true, subtree: true });
    list.reset(keysOf(5), 640);
    await new Promise((resolve) => setTimeout(resolve, 20));
    announce("Export finished");
    list.reset(keysOf(6), 640);
    await new Promise((resolve) => setTimeout(resolve, 250));
    watch.disconnect();
    expect(heard).toEqual(["Export finished. 6 of 640\u00a0titles"]);
  });

  it("writes a live update's count without saying it", async () => {
    const ul = virtualList();
    const count = document.createElement("span");
    document.body.append(count);
    const list = enhance(ul, {
      keys: keysOf(8),
      of: 659,
      count,
      settle: 0,
      words: { count: (n, of) => `${String(n)} of ${String(of)} copies` },
    });
    list.update(keysOf(9));
    expect(count.textContent).toBe("9 of 659 copies");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(polite()).toBe("");
  });

  it("goes back to the list's start on a new set of rows", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(1000) });
    ul.scrollTop = 200 * pitchOf(ul);
    list.reset(keysOf(500, 1));
    expect(ul.scrollTop).toBe(0);
    expect(keysIn(ul)[0]).toBe("t1");
  });

  it("lands focus on the new set's row in its place without scrolling back from the start, on reset()", async () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(300) });
    const link = list.reveal("t150")?.querySelector("a") as HTMLAnchorElement;
    link.focus();
    await frames();
    expect(ul.scrollTop).toBeGreaterThan(0);
    list.reset(keysOf(300, 1000));
    await frames();
    expect(document.activeElement).toBe(list.rowOf("t1150")?.querySelector("a"));
    expect(link.isConnected).toBe(false);
    expect(ul.scrollTop).toBe(0);
  });

  it.each(["update", "reset"] as const)(
    "draws an update() row() makes during %s() once that draw ends, every row kept in order",
    (how) => {
      const ul = virtualList();
      let once = true;
      // row() reads list only for "b", after enhance() has returned it.
      const list: ReturnType<typeof enhance> = enhance(ul, {
        keys: ["a"],
        window: false,
        row: (key) => {
          if (key === "b" && once) {
            once = false;
            list.update(["b", "c"]);
          }
          return titleItem(key);
        },
      });
      list[how](["b"]);
      expect(keysIn(ul)).toEqual(["b", "c"]);
      expect(list.length).toBe(2);
      expect(list.rowOf("b")?.isConnected).toBe(true);
      expect(list.rowOf("c")?.isConnected).toBe(true);
      expect(list.rowOf("a")).toBeUndefined();
    },
  );

  it("drops an update() row() makes during a draw that then throws, leaving the list as it was", () => {
    const ul = virtualList();
    const list: ReturnType<typeof enhance> = enhance(ul, {
      keys: ["a"],
      window: false,
      row: (key) => {
        if (key === "b") {
          list.update(["c"]);
          throw new Error("no b");
        }
        return titleItem(key);
      },
    });
    expect(() => {
      list.reset(["b"]);
    }).toThrow("no b");
    expect(keysIn(ul)).toEqual(["a"]);
    expect(list.length).toBe(1);
    list.update(["a", "c"]);
    expect(keysIn(ul)).toEqual(["a", "c"]);
  });

  it("asks a new set for its missing rows though an earlier set's request for the same places is out, on reset()", () => {
    const ul = virtualList();
    const asked: [number, number][] = [];
    const list = enhance(ul, {
      keys: [undefined, undefined],
      need: (start, end) => {
        asked.push([start, end]);
      },
    });
    expect(asked).toEqual([[0, 2]]);
    list.update([undefined, undefined]);
    expect(asked).toEqual([[0, 2]]);
    list.reset([undefined, undefined]);
    list.reset([undefined, undefined]);
    expect(asked).toEqual([
      [0, 2],
      [0, 2],
      [0, 2],
    ]);
  });

  it("adds no listener's mark, tab stop or role to a row: its title link is its one stop", () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(100) });
    const li = rows(ul)[0] as HTMLElement;
    expect(li.getAttributeNames().sort()).toEqual(["aria-posinset", "aria-setsize", "data-key"]);
    const row = li.firstElementChild as HTMLElement;
    expect(row.getAttributeNames()).toEqual(["class"]);
    expect(li.querySelectorAll("a, button, [tabindex]")).toHaveLength(1);
  });

  it("windows a table body's rows in flow, its columns still, each row's place in the table said", async () => {
    const panel = document.createElement("div");
    panel.style.blockSize = "15rem";
    panel.style.inlineSize = "36rem";
    panel.style.overflowY = "auto";
    const table = document.createElement("table");
    table.className = "cp-table";
    const head = table.createTHead().insertRow();
    for (const text of ["Copy", "Verdict", "Grab"]) {
      const th = document.createElement("th");
      th.textContent = text;
      head.append(th);
    }
    const body = table.createTBody();
    body.dataset["virtual"] = "";
    panel.append(table);
    document.body.append(panel);
    enhanceKeyedList(body, {
      keys: keysOf(659),
      row: (key) => {
        const tr = copyRow(key);
        if (key === "t600") {
          tr.cells[0]?.append(" with a much longer title that would widen its column");
        }
        return tr;
      },
      signal: life.signal,
    });
    const widths = () => [...head.cells].map((th) => th.getBoundingClientRect().width);
    const before = widths();
    expect(table.getAttribute("aria-rowcount")).toBe("660");
    expect(rows(body)[0]?.getAttribute("aria-rowindex")).toBe("2");
    const spacer = body.querySelector<HTMLTableRowElement>('tr[data-part="spacer"]');
    expect(spacer?.cells[0]?.colSpan).toBe(3);
    const pitch = pitchOf(body);
    panel.scrollTop = 598 * pitch;
    await frames();
    expect(
      rowAt(body, panel.getBoundingClientRect().top + (table.tHead?.offsetHeight ?? 0)).dataset[
        "key"
      ],
    ).toBe("t598");
    expect(body.querySelector('[data-key="t600"]')).not.toBeNull();
    expect(widths()).toEqual(before);
  });

  it("windows a list that scrolls with the page", async () => {
    const lead = document.createElement("div");
    lead.style.blockSize = "10rem";
    document.body.append(lead);
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    document.body.append(ul);
    enhance(ul, { keys: keysOf(5000) });
    const pitch = pitchOf(ul);
    expect(rows(ul).length).toBeLessThan(Math.ceil(innerHeight / pitch) + 12);
    const page = document.scrollingElement as HTMLElement;
    page.scrollTop = ul.getBoundingClientRect().top + 2000 * pitch;
    await frames();
    expect(rowAt(ul, 0).dataset["key"]).toBe("t2000");
  });

  it("draws every row in order with window: false, and no spacer or set size", () => {
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    document.body.append(ul);
    const list = enhance(ul, { keys: keysOf(50), window: false });
    expect(keysIn(ul)).toEqual(keysOf(50));
    expect(ul.querySelector('[data-part="spacer"]')).toBeNull();
    expect(rows(ul)[0]?.hasAttribute("aria-setsize")).toBe(false);
    list.update(keysOf(50).reverse());
    expect(keysIn(ul)).toEqual(keysOf(50).reverse());
  });

  it("draws a grid's tiles whole, and windows its rows again once it is back to rows", async () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(300) });
    const windowed = rows(ul).length;
    ul.dataset["layout"] = "grid";
    list.update(keysOf(300));
    expect(keysIn(ul)).toEqual(keysOf(300));
    expect(ul.querySelector('[data-part="spacer"]')).toBeNull();
    expect(rows(ul)[0]?.hasAttribute("aria-posinset")).toBe(false);
    delete ul.dataset["layout"];
    await frames();
    await frames();
    expect(rows(ul)).toHaveLength(windowed);
    expect(rows(ul)[0]?.getAttribute("aria-posinset")).toBe("1");
  });

  it("scrolls a row into view, drawn, by its key", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(20_000) });
    expect(list.rowOf("t15000")).toBeUndefined();
    const row = list.reveal("t15000") as HTMLElement;
    expect(row.isConnected).toBe(true);
    const box = row.getBoundingClientRect();
    const view = ul.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(view.top - 1);
    expect(box.bottom).toBeLessThanOrEqual(view.bottom + 1);
    expect(list.reveal("nope")).toBeUndefined();
    expect(list.length).toBe(20_000);
  });

  it("draws a row out of view at its place without scrolling, given scroll: false", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(20_000) });
    const row = list.reveal("t15000", { scroll: false }) as HTMLElement;
    expect(ul.scrollTop).toBe(0);
    expect(row.isConnected).toBe(true);
    expect(row.getAttribute("aria-posinset")).toBe("15001");
    expect(row.previousElementSibling?.getAttribute("data-part")).toBe("spacer");
    expect(row.getBoundingClientRect().top).toBeGreaterThan(ul.getBoundingClientRect().bottom);
  });

  it("keeps a list's foot last", () => {
    const ul = document.createElement("ul");
    ul.className = "cp-list";
    const foot = document.createElement("li");
    foot.className = "cp-list-foot";
    ul.append(foot);
    document.body.append(ul);
    const list = enhance(ul, { keys: keysOf(10), window: false });
    expect(ul.lastElementChild).toBe(foot);
    list.update(keysOf(20));
    expect(ul.lastElementChild).toBe(foot);
    expect(keysIn(ul)).toEqual(keysOf(20));
  });

  it("refuses a key given twice and a row of the wrong element", () => {
    const ul = virtualList();
    expect(() => enhance(ul, { keys: ["a", "b", "a"] })).toThrow(TypeError);
    expect(() =>
      enhanceKeyedList(virtualList(), {
        keys: ["a"],
        row: () => document.createElement("div"),
        signal: life.signal,
      }),
    ).toThrow(TypeError);
  });

  it.each([true, false])(
    "refuses one row for two drawn keys and leaves the list as it was, window %s",
    (window) => {
      const ul = virtualList();
      const one = titleItem("a");
      expect(() => enhance(ul, { keys: ["a", "b"], window, row: () => one })).toThrow(
        'row() gave the row of "a" for "b"',
      );
      expect([...ul.children]).toEqual([]);

      const made = new Map<string, HTMLLIElement>();
      const list = enhance(ul, {
        keys: ["a"],
        window,
        row: (key) => {
          const el = made.get("a") ?? titleItem(key);
          made.set(key, el);
          return el;
        },
      });
      const a = list.rowOf("a");
      expect(() => {
        list.update(["a", "b"]);
      }).toThrow(TypeError);
      expect(rows(ul)).toEqual([a]);
      expect(list.rowOf("b")).toBeUndefined();
    },
  );

  it.each([true, false])(
    "keeps a focused row the app hands from a leaving key to the key in its place, window %s",
    (window) => {
      const ul = virtualList();
      const li = document.createElement("li");
      const input = document.createElement("input");
      li.append(input);
      const list = enhance(ul, { keys: ["a"], window, row: () => li });
      input.focus();
      list.update(["b"]);
      expect(list.rowOf("b")).toBe(li);
      expect(list.rowOf("a")).toBeUndefined();
      expect(li.parentElement).toBe(ul);
      expect([...ul.children].filter((el) => el === li)).toHaveLength(1);
      expect(document.activeElement).toBe(input);
    },
  );

  it.each([true, false])(
    "runs a press's action for the record it began on, not the one row() hands its row to before the release, window %s",
    async (window) => {
      const ul = virtualList();
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Delete";
      li.append(button);
      let bound = "";
      const deleted: string[] = [];
      button.addEventListener("click", () => {
        deleted.push(bound);
      });
      const list = enhance(ul, {
        keys: ["a"],
        window,
        row: (key) => {
          bound = key;
          return li;
        },
      });
      const box = button.getBoundingClientRect();
      const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      await server.commands.press(at, "down");
      list.update(["b"]);
      expect(list.rowOf("b")).toBe(button.parentElement);
      await server.commands.press(at, "up");
      expect(deleted).toEqual([]);
      await server.commands.press(at, "down");
      await server.commands.press(at, "up");
      expect(deleted).toEqual(["b"]);
    },
  );

  it.each([true, false])(
    "leaves a press on a control in the list's foot to that control, window %s",
    async (window) => {
      const ul = virtualList();
      const foot = document.createElement("li");
      foot.className = "cp-list-foot";
      const more = document.createElement("button");
      more.type = "button";
      more.textContent = "Show older";
      foot.append(more);
      ul.append(foot);
      const pressed: string[] = [];
      more.addEventListener("click", () => {
        pressed.push("more");
      });
      enhance(ul, { keys: ["a", "b"], window });
      const box = more.getBoundingClientRect();
      const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      await server.commands.press(at, "down");
      await server.commands.press(at, "up");
      expect(pressed).toEqual(["more"]);
    },
  );

  it.each([true, false])(
    "runs the action of a click no pointer made for the record its row holds then, after a press that made no click, window %s",
    async (window) => {
      const ul = virtualList();
      const li = document.createElement("li");
      const title = document.createElement("span");
      title.textContent = "Frieren";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Delete";
      li.append(title, button);
      let bound = "";
      const deleted: string[] = [];
      button.addEventListener("click", () => {
        deleted.push(bound);
      });
      const list = enhance(ul, {
        keys: ["a"],
        window,
        row: (key) => {
          bound = key;
          return li;
        },
      });
      // WebKit sends no click for a tap on a plain span: the press ends
      // at its lift.
      const at = { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true };
      title.dispatchEvent(new PointerEvent("pointerdown", at));
      title.dispatchEvent(new PointerEvent("pointerup", at));
      list.update(["b"]);
      expect(list.rowOf("b")).toBe(li);
      button.click();
      expect(deleted).toEqual(["b"]);
    },
  );

  it.each([true, false])(
    "runs the action of a key's click for the record its row holds then, after a real press that made no click, window %s",
    async (window) => {
      const ul = virtualList();
      const li = document.createElement("li");
      const title = document.createElement("span");
      title.textContent = "Frieren";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Delete";
      li.append(title, button);
      let bound = "";
      const deleted: string[] = [];
      button.addEventListener("click", () => {
        deleted.push(bound);
      });
      const list = enhance(ul, {
        keys: ["a"],
        window,
        row: (key) => {
          bound = key;
          return li;
        },
      });
      // The middle button's press makes an auxclick, never a click
      // (https://www.w3.org/TR/uievents/#event-type-auxclick).
      const box = title.getBoundingClientRect();
      const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      await server.commands.press(at, "down", "middle");
      await server.commands.press(at, "up", "middle");
      list.update(["b"]);
      expect(list.rowOf("b")).toBe(li);
      button.focus();
      await userEvent.keyboard("{Enter}");
      expect(deleted).toEqual(["b"]);
    },
  );

  it.each([true, false])(
    "judges a release after a context menu against the record its press began on, window %s",
    async (window) => {
      const ul = virtualList();
      const li = document.createElement("li");
      const title = document.createElement("span");
      title.textContent = "Frieren";
      li.append(title);
      let bound = "";
      const opened: string[] = [];
      title.addEventListener("click", () => {
        opened.push(bound);
      });
      const list = enhance(ul, {
        keys: ["a"],
        window,
        row: (key) => {
          bound = key;
          return li;
        },
      });
      const box = title.getBoundingClientRect();
      const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      await server.commands.press(at, "down");
      title.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      list.update(["b"]);
      await server.commands.press(at, "up");
      expect(opened).toEqual([]);
    },
  );

  it.each([true, false])(
    "judges a release after a key pressed mid-press against the record its press began on, window %s",
    async (window) => {
      const ul = virtualList();
      const li = document.createElement("li");
      const title = document.createElement("span");
      title.textContent = "Frieren";
      li.append(title);
      let bound = "";
      const opened: string[] = [];
      title.addEventListener("click", () => {
        opened.push(bound);
      });
      const list = enhance(ul, {
        keys: ["a"],
        window,
        row: (key) => {
          bound = key;
          return li;
        },
      });
      const box = title.getBoundingClientRect();
      const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      await server.commands.press(at, "down");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
      list.update(["b"]);
      await server.commands.press(at, "up");
      expect(opened).toEqual([]);
    },
  );

  describe("with rows of different heights", () => {
    /** A day-by-day history: every 40th row a day's heading, the others
     *  one line, or taller by their index, as a wrapped row or a row with
     *  its details open is. */
    const TALL = ["", "5.5rem", "", "9rem", "", "4.25rem", "12.5rem"];
    function historyItem(key: string): HTMLLIElement {
      const i = Number(key.slice(1));
      if (i % 40 === 0) {
        const heading = document.createElement("h3");
        heading.className = "cp-list-heading";
        heading.textContent = `Day ${String(i / 40)}`;
        const li = document.createElement("li");
        li.dataset["key"] = key;
        li.append(heading);
        return li;
      }
      const li = titleItem(key);
      const row = li.firstElementChild as HTMLElement;
      row.style.minBlockSize = TALL[i % TALL.length] ?? "";
      return li;
    }

    /** Where `el` sits in `scroller`'s content, in px from its start. */
    const offsetIn = (scroller: Element, el: Element): number =>
      el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

    it("places 10,000 of them as with every row drawn once scrolled end to end, never drawing past the view", async () => {
      const keys = keysOf(10_000);
      const marks = ["t1", "t5000", "t9999"];
      // Gecko lays a grid out in at most 9,999 rows
      // (https://bugzilla.mozilla.org/show_bug.cgi?id=1752237), so the list
      // drawn whole is a column of flex items.
      const whole = virtualList();
      whole.style.display = "flex";
      whole.style.flexDirection = "column";
      const all = enhance(whole, {
        keys,
        window: false,
        row: (key) => {
          const li = historyItem(key);
          li.style.flex = "none";
          return li;
        },
      });
      const placed = marks.map((key) => offsetIn(whole, all.rowOf(key) as HTMLElement));
      const height = whole.scrollHeight;
      const heights = rows(whole).map((el) => el.getBoundingClientRect().height);
      const least = Math.min(...heights);
      const tallest = Math.max(...heights);
      whole.remove();

      const ul = virtualList();
      const list = enhance(ul, { keys, row: historyItem });
      // Rows a view can hold at their least height, a part row at each
      // edge, and five past each edge.
      const bound = Math.ceil(ul.clientHeight / least) + 1 + 2 * 5;
      let most = rows(ul).length;
      // Each step reveals a row past the last one drawn by fewer rows than
      // the view holds, so the rows between are in view once it is scrolled
      // to, and every row is drawn once in this task.
      const ahead = Math.max(1, Math.floor(ul.clientHeight / tallest) - 1);
      for (let step = 0; step < 20_000; step += 1) {
        const next = Number(rows(ul).at(-1)?.dataset["key"]?.slice(1)) + ahead;
        list.reveal(`t${String(Math.min(next, keys.length - 1))}`);
        most = Math.max(most, rows(ul).length);
        if (next >= keys.length - 1) {
          break;
        }
      }
      await frames();
      expect(most).toBeLessThanOrEqual(bound);
      expect(Math.abs(ul.scrollHeight - height)).toBeLessThan(1);
      const last = list.rowOf("t9999") as HTMLElement;
      expect(Math.abs(offsetIn(ul, last) - (placed[2] ?? 0))).toBeLessThan(1);
      for (const [n, key] of marks.entries()) {
        const row = list.reveal(key, { scroll: false }) as HTMLElement;
        expect(Math.abs(offsetIn(ul, row) - (placed[n] ?? 0))).toBeLessThan(1);
      }
    }, 120_000);

    it("scrolls a far row into view, where it stays as the rows around it are measured", async () => {
      const ul = virtualList();
      const list = enhance(ul, { keys: keysOf(10_000), row: historyItem });
      const row = list.reveal("t7003") as HTMLElement;
      const inView = (): boolean => {
        const box = row.getBoundingClientRect();
        const view = ul.getBoundingClientRect();
        return box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
      };
      expect(inView()).toBe(true);
      await frames();
      await frames();
      expect(row.isConnected).toBe(true);
      expect(inView()).toBe(true);
    });

    it("ends a windowed table body of mixed heights where it ends drawn whole", async () => {
      /** A body of copies, every fifth with a second line, in its panel. */
      const panelOf = (): { panel: HTMLDivElement; body: HTMLTableSectionElement } => {
        const panel = document.createElement("div");
        panel.style.blockSize = "15rem";
        panel.style.inlineSize = "40rem";
        panel.style.overflowY = "auto";
        const table = document.createElement("table");
        table.className = "cp-table";
        const body = table.createTBody();
        body.dataset["virtual"] = "";
        panel.append(table);
        document.body.append(panel);
        return { panel, body };
      };
      const copy = (key: string): HTMLTableRowElement => {
        const tr = copyRow(key);
        if (Number(key.slice(1)) % 5 === 0) {
          const line = document.createElement("div");
          line.textContent = "Kept: the release with the better subtitles";
          tr.cells[0]?.append(line);
        }
        return tr;
      };
      const keys = keysOf(400);
      const whole = panelOf();
      const all = enhanceKeyedList(whole.body, {
        keys,
        row: copy,
        window: false,
        signal: life.signal,
      });
      const end = offsetIn(whole.panel, all.rowOf("t399") as HTMLElement);
      const height = whole.panel.scrollHeight;
      whole.panel.remove();

      const { panel, body } = panelOf();
      const list = enhanceKeyedList(body, { keys, row: copy, signal: life.signal });
      for (let step = 0; step < 2000; step += 1) {
        if (panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1) {
          break;
        }
        panel.scrollTop += panel.clientHeight;
        await frames();
      }
      expect(Math.abs(panel.scrollHeight - height)).toBeLessThan(1);
      expect(Math.abs(offsetIn(panel, list.rowOf("t399") as HTMLElement) - end)).toBeLessThan(1);
      // Its 68 page steps wait two frames each, which a loaded
      // engine stretches past the default 15 s.
    }, 60_000);

    it("draws a day's heading as an item of the list: no line above it, the space a group's heading has, lined up with the rows", () => {
      const item = (inner: string) => `<li>${inner}</li>`;
      const heading = (day: string) => item(`<h3 class="cp-list-heading">${day}</h3>`);
      const row = item('<div class="cp-list-row"><span class="cp-cell-stack">Grabbed</span></div>');
      document.body.insertAdjacentHTML(
        "beforeend",
        `<ul class="cp-list">${heading("Today")}${row}${row}${heading("Yesterday")}${row}</ul>` +
          `<ol class="cp-list" data-divider="timeline" data-surface="plain">${heading("Today")}${row}${row}${heading("Yesterday")}${row}</ol>`,
      );
      const [boxed, timeline] = [...document.querySelectorAll<HTMLElement>(".cp-list")] as [
        HTMLElement,
        HTMLElement,
      ];
      const items = [...boxed.children];
      const style = (el: Element | undefined, pseudo?: string) =>
        getComputedStyle(el as Element, pseudo);
      const rem = Number.parseFloat(style(document.documentElement).fontSize);
      expect(items.map((li) => style(li).borderBlockStartWidth)).toEqual([
        "0px",
        "1px",
        "1px",
        "0px",
        "1px",
      ]);
      const [first, second] = [...boxed.querySelectorAll(".cp-list-heading")];
      expect(style(first).marginBlockStart).toBe("0px");
      expect(style(second).marginBlockStart).toBe(`${String(rem)}px`);
      expect(style(second).marginBlockEnd).toBe(`${String(rem / 2)}px`);
      // Only the first clears the box's edge; the others have their margin.
      expect([style(first).paddingBlockStart, style(second).paddingBlockStart]).toEqual([
        `${String(0.75 * rem)}px`,
        "0px",
      ]);
      expect(style(second).paddingInlineStart).toBe(
        style(boxed.querySelector(".cp-list-row") ?? undefined).paddingInlineStart,
      );
      // A timeline's line joins the marks of one day only.
      const lines = [...timeline.children].map((li) => style(li, "::before").content);
      expect(lines).toEqual(["none", '""', "none", "none", "none"]);
      expect(
        style(timeline.querySelector(".cp-list-heading") ?? undefined).paddingInlineStart,
      ).toBe("0px");
      boxed.dataset["density"] = "compact";
      expect(style(second).paddingInlineStart).toBe(
        style(boxed.querySelector(".cp-list-row") ?? undefined).paddingInlineStart,
      );
    });
  });

  describe("in a box taller than the window, or one that grows with its rows", () => {
    interface Shape {
      readonly ul: HTMLUListElement;
      /** What the reader scrolls. */
      readonly scroller: HTMLElement;
    }
    const page = (): HTMLElement => document.scrollingElement as HTMLElement;
    const SHAPES: readonly (readonly [string, () => Shape])[] = [
      [
        "its own scroller, taller than the window",
        () => {
          const ul = virtualList();
          ul.style.setProperty("--cp-list-h", "300vh");
          return { ul, scroller: ul };
        },
      ],
      [
        "a scrolling box taller than the window",
        () => {
          const box = document.createElement("div");
          box.style.blockSize = "300vh";
          box.style.overflowY = "auto";
          const ul = document.createElement("ul");
          ul.className = "cp-list";
          box.append(ul);
          document.body.append(box);
          return { ul, scroller: box };
        },
      ],
      [
        "a clipping box that grows with it",
        () => {
          const box = document.createElement("div");
          box.style.overflowY = "clip";
          const ul = document.createElement("ul");
          ul.className = "cp-list";
          box.append(ul);
          document.body.append(box);
          return { ul, scroller: page() };
        },
      ],
      [
        "a list set to scroll that grows with its rows",
        () => {
          const ul = virtualList();
          ul.style.blockSize = "auto";
          ul.style.contain = "none";
          return { ul, scroller: page() };
        },
      ],
    ];

    /** The top of what `scroller` shows, in px of the window. */
    const viewTop = (scroller: HTMLElement): number =>
      scroller === page() ? 0 : Math.max(0, scroller.getBoundingClientRect().top);

    /** Spies on every way to move a scroller; each calls through. */
    function scrollWrites() {
      return {
        by: vi.spyOn(Element.prototype, "scrollBy"),
        top: vi.spyOn(Element.prototype, "scrollTop", "set"),
        to: vi.spyOn(Element.prototype, "scrollTo"),
        windowTo: vi.spyOn(window, "scrollTo"),
        windowBy: vi.spyOn(window, "scrollBy"),
      };
    }

    afterEach(() => {
      document.documentElement.style.removeProperty("overflow-anchor");
    });

    it.each(SHAPES)("draws no more rows than the window holds, in %s", async (_, make) => {
      const { ul, scroller } = make();
      enhance(ul, { keys: keysOf(5000) });
      const pitch = pitchOf(ul);
      // The rows the window holds, a part row at each edge, five past each.
      const bound = Math.ceil(innerHeight / pitch) + 1 + 2 * 5;
      expect(rows(ul).length).toBeLessThanOrEqual(bound);
      scroller.scrollTop += 2000 * pitch;
      await frames();
      expect(rows(ul).length).toBeLessThanOrEqual(bound);
      expect(rowAt(ul, viewTop(scroller)).dataset["key"]).toMatch(/^t(19\d\d|20\d\d)$/);
    });

    it.each(SHAPES)(
      "keeps the row in view still by a relative scroll when a row above it grows, in %s",
      async (_, make) => {
        const { ul, scroller } = make();
        // With the engine's anchoring off, the module alone keeps the place.
        scroller.style.overflowAnchor = "none";
        enhance(ul, { keys: keysOf(5000) });
        scroller.scrollTop += 300.5 * pitchOf(ul);
        await frames();
        const top = viewTop(scroller);
        const seen = rowAt(ul, top);
        const was = seen.getBoundingClientRect().top;
        const above = rows(ul)[0] as HTMLElement;
        expect(above.getBoundingClientRect().bottom).toBeLessThan(top);
        const from = scroller.scrollTop;
        const writes = scrollWrites();
        (above.firstElementChild as HTMLElement).style.minBlockSize = "10rem";
        await frames();
        await frames();
        expect(Math.abs(seen.getBoundingClientRect().top - was)).toBeLessThan(1);
        // The grown row's slot moves the guess for the rows not drawn too, so
        // the scroller may move by more than the row grew, all of it relative.
        expect(writes.by).toHaveBeenCalled();
        const moved = (writes.by.mock.calls as unknown as readonly [ScrollToOptions][]).reduce(
          (sum, [how]) => sum + (how.top ?? 0),
          0,
        );
        expect(Math.abs(scroller.scrollTop - from - moved)).toBeLessThan(1);
        expect(writes.top).not.toHaveBeenCalled();
        expect(writes.to).not.toHaveBeenCalled();
        expect(writes.windowTo).not.toHaveBeenCalled();
        expect(writes.windowBy).not.toHaveBeenCalled();
      },
    );

    it.each(SHAPES)(
      "keeps a drawn row that grows above the view, with the app's patch, under the engine's own anchoring, in %s",
      async (_, make) => {
        const { ul, scroller } = make();
        const list = enhance(ul, { keys: keysOf(5000) });
        scroller.scrollTop += 300.5 * pitchOf(ul);
        await frames();
        const top = viewTop(scroller);
        const seen = rowAt(ul, top);
        const was = seen.getBoundingClientRect().top;
        const above = rows(ul)[0] as HTMLElement;
        const key = above.dataset["key"] ?? "";
        expect(above.getBoundingClientRect().bottom).toBeLessThan(top);
        // A resize observer runs after layout and before paint, so it reads
        // the place the reader sees in the frame the growth is painted.
        const painted: number[] = [];
        let grown = false;
        const watch = new ResizeObserver(() => {
          if (grown) {
            painted.push(seen.getBoundingClientRect().top - was);
          }
        });
        watch.observe(above);
        await frames();
        grown = true;
        // The app's patch: a row's details opened, which `row` does not know.
        above.dataset["open"] = "";
        (above.firstElementChild as HTMLElement).style.minBlockSize = "10rem";
        await frames();
        await frames();
        watch.disconnect();
        expect(list.rowOf(key)).toBe(above);
        expect(above.dataset["open"]).toBe("");
        expect(Math.abs(seen.getBoundingClientRect().top - was)).toBeLessThan(1);
        expect(painted.length).toBeGreaterThan(0);
        expect(Math.abs(painted[0] ?? Infinity)).toBeLessThan(1);
      },
    );

    /** How far the row in view moved, in the frame a row above it grows
     *  in, read by a resize observer after layout and before paint. */
    async function paintedShift(ul: HTMLUListElement, scroller: HTMLElement): Promise<number> {
      scroller.scrollTop += 300.5 * pitchOf(ul);
      await frames();
      const seen = rowAt(ul, viewTop(scroller));
      const was = seen.getBoundingClientRect().top;
      const above = rows(ul)[0] as HTMLElement;
      const painted: number[] = [];
      let grown = false;
      const watch = new ResizeObserver(() => {
        if (grown) {
          painted.push(seen.getBoundingClientRect().top - was);
        }
      });
      watch.observe(above);
      await frames();
      grown = true;
      (above.firstElementChild as HTMLElement).style.minBlockSize = "10rem";
      await frames();
      await frames();
      watch.disconnect();
      expect(Math.abs(seen.getBoundingClientRect().top - was)).toBeLessThan(1);
      return painted[0] ?? Infinity;
    }

    it.each(SHAPES)(
      "keeps the row in view still in the frame a row above it grows in, with the engine's anchoring off, in %s",
      async (_, make) => {
        const { ul, scroller } = make();
        scroller.style.overflowAnchor = "none";
        enhance(ul, { keys: keysOf(5000) });
        expect(Math.abs(await paintedShift(ul, scroller))).toBeLessThan(1);
      },
    );

    it.each(SHAPES)(
      "keeps the row in view still in the frame a row above it grows in, once the page laid out an anchor-positioned element, in %s",
      async (_, make) => {
        // WebKit stops its own anchoring in every scroller of the page once
        // an element placed with position-anchor was laid out, as a list
        // row's press areas are.
        const host = document.createElement("div");
        host.style.position = "relative";
        host.innerHTML =
          '<span style="anchor-name: --probe">a</span><i style="position: absolute; position-anchor: --probe; inset-block-start: anchor(end)">b</i>';
        document.body.append(host);
        await frames();
        host.remove();
        const { ul, scroller } = make();
        enhance(ul, { keys: keysOf(5000) });
        expect(Math.abs(await paintedShift(ul, scroller))).toBeLessThan(1);
      },
    );

    it.each(SHAPES)(
      "goes back to the list's start by a relative scroll on a new set of rows, in %s",
      async (_, make) => {
        const { ul, scroller } = make();
        const list = enhance(ul, { keys: keysOf(5000) });
        const pitch = pitchOf(ul);
        scroller.scrollTop += 2000 * pitch;
        await frames();
        const writes = scrollWrites();
        list.reset(keysOf(500, 1));
        const first = list.rowOf("t1") as HTMLElement;
        expect(Math.abs(first.getBoundingClientRect().top - viewTop(scroller))).toBeLessThan(pitch);
        expect(writes.by).toHaveBeenCalled();
        expect(writes.top).not.toHaveBeenCalled();
        expect(writes.to).not.toHaveBeenCalled();
        expect(writes.windowTo).not.toHaveBeenCalled();
      },
    );
  });

  it("draws in the frame after a resize or a visual viewport scroll, never inside the event", async () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(20_000) });
    const first = keysIn(ul);
    ul.scrollTop = 5000 * pitchOf(ul);
    dispatchEvent(new Event("resize"));
    window.visualViewport?.dispatchEvent(new Event("resize"));
    window.visualViewport?.dispatchEvent(new Event("scroll"));
    expect(keysIn(ul)).toEqual(first);
    await frames();
    expect(keysIn(ul)).not.toEqual(first);
  });

  it("stops following the scroll once its signal aborts", async () => {
    const ul = virtualList();
    const stop = new AbortController();
    enhance(ul, { keys: keysOf(20_000), signal: stop.signal });
    const first = keysIn(ul);
    stop.abort();
    ul.scrollTop = 5000 * pitchOf(ul);
    await frames();
    expect(keysIn(ul)).toEqual(first);
  });
});

describe("enhanceKeyedList, a row whose key leaves", () => {
  /** Every child's key, a leaving row's included, or its part. */
  const allIn = (container: Element): string[] =>
    [...container.children].map((el) => {
      const h = el as HTMLElement;
      return h.dataset["key"] ?? h.dataset["part"] ?? h.tagName;
    });
  const fadeOf = (el: Element): CSSAnimation | undefined =>
    el
      .getAnimations()
      .find(
        (a): a is CSSAnimation => a instanceof CSSAnimation && a.animationName === "cp-row-out",
      );
  const whole = (keys: string[]) => {
    const ul = virtualList();
    return { ul, list: enhance(ul, { keys, window: false }) };
  };
  /** The nodes a mutation re-inserted or removed while `run` ran. */
  const moved = (ul: Element, run: () => void): Set<Node> => {
    const seen = new MutationObserver(() => undefined);
    seen.observe(ul, { childList: true });
    run();
    const out = new Set<Node>();
    for (const r of seen.takeRecords()) {
      for (const n of [...r.addedNodes, ...r.removedNodes]) {
        out.add(n);
      }
    }
    seen.disconnect();
    return out;
  };

  it("fades out of view of the count, then goes", async () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(20) });
    const gone = list.rowOf("t2") as HTMLElement;
    list.update(keysOf(20).filter((k) => k !== "t2"));
    expect(gone.isConnected).toBe(true);
    expect(gone.hasAttribute("data-cp-leaving")).toBe(true);
    expect(gone.inert).toBe(true);
    expect(list.length).toBe(19);
    const live = rows(ul);
    expect(live.map((el) => el.getAttribute("aria-setsize"))).toEqual(live.map(() => "19"));
    expect(live.map((el) => el.getAttribute("aria-posinset"))).toEqual(
      live.map((_, i) => String(i + 1)),
    );
    // A second update during the fade draws it once and drops no row.
    const drawnNow = keysIn(ul);
    list.update(keysOf(20).filter((k) => k !== "t2"));
    expect(allIn(ul).filter((k) => k === "t2")).toHaveLength(1);
    expect(keysIn(ul)).toEqual(drawnNow);
    await fadeOf(gone)?.finished;
    await settle();
    expect(gone.isConnected).toBe(false);
  });

  it("goes at once when out of view", () => {
    const ul = virtualList();
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    box.style.blockSize = "120px";
    ul.before(box);
    box.append(ul);
    const list = enhance(ul, { keys: keysOf(20), window: false });
    const below = list.rowOf("t15") as HTMLElement;
    list.update(keysOf(20).filter((k) => k !== "t15"));
    expect(below.isConnected).toBe(false);
  });

  it("goes at once on a busy update and on reset", () => {
    const { ul, list } = whole(["a", "b", "c"]);
    ul.setAttribute("aria-busy", "true");
    const b = list.rowOf("b") as HTMLElement;
    list.update(["a", "c"]);
    expect(b.isConnected).toBe(false);
    ul.removeAttribute("aria-busy");
    const c = list.rowOf("c") as HTMLElement;
    list.update(["a"]);
    expect(c.hasAttribute("data-cp-leaving")).toBe(true);
    list.reset(["x"]);
    expect(c.isConnected).toBe(false);
    expect(allIn(ul)).toEqual(["x"]);
  });

  it("keeps the focused row's leaver through a later layout round", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(20) });
    const gone = list.rowOf("t4") as HTMLElement;
    gone.querySelector("a")?.focus();
    list.update(keysOf(20).filter((k) => k !== "t4"));
    expect(gone.hasAttribute("data-cp-leaving")).toBe(true);
    expect(document.activeElement).toBe(list.rowOf("t5")?.querySelector("a"));
    list.reveal("t6", { scroll: false });
    expect(gone.isConnected).toBe(true);
    expect(allIn(ul).indexOf("t4")).toBe(allIn(ul).indexOf("t5") - 1);
  });

  it("stays before its follower through a swap, never re-inserted", () => {
    const { ul, list } = whole(["A", "L", "B"]);
    const l = list.rowOf("L") as HTMLElement;
    list.update(["A", "B"]);
    const fade = fadeOf(l);
    expect(fade).toBeDefined();
    const touched = moved(ul, () => {
      list.update(["B", "A"]);
    });
    expect(allIn(ul)).toEqual(["L", "B", "A"]);
    expect([...touched].map((n) => (n as HTMLElement).dataset["key"])).toEqual(["A"]);
    expect(fadeOf(l)).toBe(fade);
    expect(fade?.playState).toBe("running");
  });

  it("stays before its follower in a windowed list, the spacers kept", async () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: keysOf(200) });
    ul.scrollTop = pitchOf(ul) * 50;
    await frames();
    const top = ul.getBoundingClientRect().top;
    const [, a, l, b] = rows(ul).filter((el) => el.getBoundingClientRect().top >= top);
    const head = ul.firstElementChild as HTMLElement;
    const tail = ul.querySelector(':scope > [data-part="spacer"]:last-child');
    expect(head.dataset["part"]).toBe("spacer");
    const ka = a?.dataset["key"] ?? "";
    const kl = l?.dataset["key"] ?? "";
    const kb = b?.dataset["key"] ?? "";
    const height = head.getBoundingClientRect().height;
    const less = keysOf(200).filter((k) => k !== kl);
    list.update(less);
    const fade = l === undefined ? undefined : fadeOf(l);
    const swapped = less.map((k) => (k === ka ? kb : k === kb ? ka : k));
    const touched = moved(ul, () => {
      list.update(swapped);
    });
    const order = allIn(ul);
    expect(order.slice(order.indexOf(kl), order.indexOf(kl) + 3)).toEqual([kl, kb, ka]);
    expect(ul.firstElementChild).toBe(head);
    expect(ul.querySelector(':scope > [data-part="spacer"]:last-child')).toBe(tail);
    expect(head.getBoundingClientRect().height).toBe(height);
    expect(touched.has(l as Node)).toBe(false);
    expect(touched.has(head)).toBe(false);
    expect(l === undefined ? undefined : fadeOf(l)).toBe(fade);
  });

  it("keeps its side of the focused row through a swap", () => {
    for (const [focus, want] of [
      ["B", ["L", "B", "A"]],
      ["A", ["B", "A", "L"]],
    ] as const) {
      const { ul, list } = whole(["A", "L", "B"]);
      list.update(["A", "B"]);
      const held = list.rowOf(focus)?.querySelector("a") as HTMLAnchorElement;
      held.focus();
      const l = [...ul.children].find((el) => el.hasAttribute("data-cp-leaving")) as Node;
      const touched = moved(ul, () => {
        list.update(["B", "A"]);
      });
      expect(allIn(ul)).toEqual(want);
      expect(document.activeElement).toBe(held);
      expect(touched.has(l)).toBe(false);
      expect(touched.has(held.closest("li") as Node)).toBe(false);
      life.abort();
      life = new AbortController();
      document.body.replaceChildren();
    }
  });

  it("gives a key that comes back during the fade a new row beside the leaver", async () => {
    const { ul, list } = whole(["a", "b", "c"]);
    const b = list.rowOf("b") as HTMLElement;
    list.update(["a", "c"]);
    list.update(["a", "b", "c"]);
    const back = list.rowOf("b");
    expect(back).not.toBe(b);
    expect(allIn(ul).filter((k) => k === "b")).toHaveLength(2);
    expect(b.hasAttribute("data-cp-leaving")).toBe(true);
    await fadeOf(b)?.finished;
    await settle();
    expect(b.isConnected).toBe(false);
    expect(allIn(ul)).toEqual(["a", "b", "c"]);
  });

  it("takes back the fading row row() gives again for a key that comes back, and keeps it", async () => {
    const ul = virtualList();
    const made = new Map<string, HTMLLIElement>();
    const list = enhanceKeyedList(ul, {
      keys: ["a", "b", "c"],
      window: false,
      row: (key) => {
        const el = made.get(key) ?? titleItem(key);
        made.set(key, el);
        return el;
      },
      signal: life.signal,
    });
    const b = list.rowOf("b") as HTMLElement;
    list.update(["a", "c"]);
    // A cancel gives the animation a new `finished`, so the fade's is read now.
    const faded = fadeOf(b)?.finished.catch(() => undefined);
    expect(faded).toBeDefined();
    expect(b.hasAttribute("data-cp-leaving")).toBe(true);
    list.update(["a", "b", "c"]);
    expect(list.rowOf("b")).toBe(b);
    expect([b.hasAttribute("data-cp-leaving"), b.inert]).toEqual([false, false]);
    expect(allIn(ul)).toEqual(["a", "b", "c"]);
    await faded;
    await new Promise((ok) => setTimeout(ok, 200));
    expect(b.isConnected).toBe(true);
    expect(allIn(ul)).toEqual(["a", "b", "c"]);
  });
});

describe("enhanceKeyedList, pinned rows", () => {
  const live = (container: Element): string[] => keysIn(container);

  it("keeps a pinned key at its place through an update that omits it", () => {
    const counter = document.createElement("p");
    document.body.append(counter);
    const ul = virtualList();
    const list = enhance(ul, { keys: ["a", "b", "c", "d"], count: counter });
    list.pin("c", true);
    list.update(["d", "a", "e"]);
    expect(live(ul)).toEqual(["d", "a", "c", "e"]);
    expect(list.length).toBe(4);
    const c = list.rowOf("c");
    expect(c?.getAttribute("aria-setsize")).toBe("4");
    expect(c?.getAttribute("aria-posinset")).toBe("3");
    expect(counter.textContent).toBe("3 of 3\u00a0titles");
  });

  it("puts an omitted pin after the latest of its predecessors", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: ["a", "b", "c", "d"] });
    list.pin("b", true);
    list.pin("d", true);
    list.update(["c", "b"]);
    expect(live(ul)).toEqual(["c", "b", "d"]);
    expect(list.rowOf("b")?.getAttribute("aria-posinset")).toBe("2");
    expect(list.rowOf("d")?.getAttribute("aria-posinset")).toBe("3");
  });

  it("leaves a key not in the list unpinned, and reset() drops every pin", () => {
    const ul = virtualList();
    const list = enhance(ul, { keys: ["a", "b"] });
    list.pin("z", true);
    list.update(["a", "b", "z"]);
    list.update(["a", "b"]);
    expect(live(ul)).toEqual(["a", "b"]);
    list.pin("b", true);
    list.reset(["a", "b"]);
    list.update(["a"]);
    expect(live(ul)).toEqual(["a"]);
  });

  it("keeps a pinned row's element across an undraw in a windowed table", async () => {
    const table = document.createElement("table");
    table.className = "cp-table";
    const body = table.createTBody();
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    box.style.blockSize = "200px";
    box.append(table);
    document.body.append(box);
    const made: string[] = [];
    const keys = keysOf(500);
    const list = enhance(body, {
      keys,
      row: (key) => {
        made.push(key);
        return copyRow(key);
      },
    });
    const outcome = list.rowOf("t1") as HTMLTableRowElement;
    list.pin("t1", true);
    (outcome.cells[1] as HTMLTableCellElement).textContent = "Merged";
    list.update(keys.filter((k) => k !== "t1"));
    box.scrollTop = 300 * outcome.getBoundingClientRect().height;
    await frames();
    expect(outcome.isConnected).toBe(false);
    expect(list.rowOf("t1")).toBe(outcome);
    made.length = 0;
    box.scrollTop = 0;
    await frames();
    expect(body.rows[0]?.nextElementSibling).toBeDefined();
    expect(list.rowOf("t1")).toBe(outcome);
    expect(outcome.isConnected).toBe(true);
    expect(outcome.cells[1]?.textContent).toBe("Merged");
    expect(made).not.toContain("t1");
  });

  it("drops an unpinned row that is out of view", async () => {
    const ul = virtualList();
    const keys = keysOf(500);
    const list = enhance(ul, { keys });
    const p = list.rowOf("t1") as HTMLElement;
    list.pin("t1", true);
    list.update(keys.filter((k) => k !== "t1"));
    ul.scrollTop = 300 * pitchOf(ul);
    await frames();
    list.pin("t1", false);
    expect(list.rowOf("t1")).toBeUndefined();
    expect(list.length).toBe(499);
    ul.scrollTop = 0;
    await frames();
    expect(p.isConnected).toBe(false);
    expect(keysIn(ul)).not.toContain("t1");
  });

  it("asks need() for the app's own indices, past the pins merged before them", () => {
    const ul = virtualList();
    const asked: [number, number][] = [];
    const keys: (string | undefined)[] = [
      "a",
      "b",
      "c",
      ...Array.from({ length: 30 }, () => undefined),
    ];
    const list = enhance(ul, {
      keys,
      need: (start, end) => {
        asked.push([start, end]);
      },
    });
    list.pin("a", true);
    list.pin("b", true);
    asked.length = 0;
    list.update(["c", ...Array.from({ length: 30 }, () => undefined)]);
    const first = asked.at(-1)?.[0];
    expect(first).toBe(1);
  });
});

describe("focus inside a windowed list's clip", () => {
  it("keeps the ring of the row a Tab scrolls to the list's end wholly inside the list", async () => {
    const ul = virtualList();
    installRowActions({ signal: life.signal });
    enhance(ul, { keys: keysOf(40) });
    await new Promise((r) => requestAnimationFrame(r));
    const first = ul.querySelector<HTMLElement>("a") as HTMLElement;
    first.focus();
    for (let i = 0; i < 9; i++) {
      await userEvent.tab();
      const link = document.activeElement as HTMLElement;
      // The row's one link draws its ring round the whole row.
      const ring = (link.closest(".cp-list-row") as HTMLElement).getBoundingClientRect();
      const top = ul.getBoundingClientRect().top + ul.clientTop;
      expect(ring.top, link.textContent).toBeGreaterThanOrEqual(top - 0.01);
      expect(ring.bottom, link.textContent).toBeLessThanOrEqual(top + ul.clientHeight + 0.01);
    }
  });

  it("scrolls nothing for a focus the app places after a Tab whose keyup never came", async () => {
    const ul = virtualList();
    enhance(ul, { keys: keysOf(40) });
    await new Promise((r) => requestAnimationFrame(r));
    const bottom = ul.getBoundingClientRect().top + ul.clientTop + ul.clientHeight;
    const cut = () =>
      rows(ul).find((el) => {
        const box = el.getBoundingClientRect();
        return box.top < bottom - 1 && box.bottom > bottom + 1;
      });
    expect(cut()).toBeDefined();
    const tab = () => {
      dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    };
    // The Tab's keyup went to the browser's own chrome.
    tab();
    dispatchEvent(new Event("blur"));
    const at = ul.scrollTop;
    cut()?.querySelector("a")?.focus({ preventScroll: true });
    expect(ul.scrollTop).toBe(at);
    // A Tab's focus is served once; the app's next focus moves nothing.
    tab();
    rows(ul)[0]?.querySelector("a")?.focus({ preventScroll: true });
    cut()?.querySelector("a")?.focus({ preventScroll: true });
    expect(ul.scrollTop).toBe(at);
  });
});

describe("enhanceKeyedList in a second document", () => {
  it("moves focus to the row now in a removed row's place", () => {
    const { doc } = frame();
    const ul = doc.importNode(virtualList(), true);
    doc.body.append(ul);
    const list = enhance(ul, {
      keys: keysOf(20),
      row: (key) => doc.importNode(titleItem(key), true),
    });
    list.rowOf("t4")?.querySelector("a")?.focus();
    list.update(keysOf(20).filter((k) => k !== "t4"));
    expect(doc.activeElement).toBe(list.rowOf("t5")?.querySelector("a"));
  });

  it("draws the rows at the place the frame's page scrolls to", async () => {
    const { doc, win } = frame();
    await systemSheetIn(doc);
    const ul = doc.createElement("ul");
    ul.className = "cp-list";
    doc.body.append(ul);
    enhance(ul, { keys: keysOf(5000), row: (key) => doc.importNode(titleItem(key), true) });
    const pitch = pitchOf(ul);
    (doc.scrollingElement as HTMLElement).scrollTop = ul.getBoundingClientRect().top + 2000 * pitch;
    await new Promise((resolve) =>
      win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)),
    );
    expect(rowAt(ul, 0).dataset["key"]).toBe("t2000");
  });
});
