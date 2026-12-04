import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { enhanceSelectAll } from "../../forms/checkbox/checkbox.js";
import { build, useSystemSheet } from "../../system/test-helpers/css.js";
import { drawMarks, LINE_MARKS, reachIntoOtherLine } from "../../system/test-helpers/marks.js";
import { markKept } from "../list-row/list-row.js";
import {
  enhanceBatchBar,
  enhanceRowDetail,
  enhanceSort,
  skeletonRow,
  skeletonRows,
  type BatchSelection,
} from "./table.js";

useSystemSheet();

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;

function sortable(): HTMLTableElement {
  const box = document.createElement("div");
  // Static test markup, never caller text.
  box.setHTMLUnsafe(
    '<table class="cp-table"><thead><tr>' +
      '<th aria-sort="ascending"><button class="cp-sort" type="button">Title</button></th>' +
      '<th><button class="cp-sort" type="button">Size</button></th><th>Note</th>' +
      "</tr></thead><tbody>" +
      '<tr id="a"><td>Arid</td><td data-sort="9">9 GB</td><td></td></tr>' +
      '<tr id="a-why" data-part="detail"><td colspan="3">why</td></tr>' +
      '<tr id="b"><td>Bocchi</td><td data-sort="10">10 GB</td><td></td></tr>' +
      '<tr id="c"><td>chainsaw</td><td data-sort="0.5">None</td><td></td></tr>' +
      "</tbody></table>",
  );
  document.body.append(box);
  return box.querySelector("table") as HTMLTableElement;
}

const ids = (table: HTMLTableElement) => [...table.tBodies[0]!.rows].map((r) => r.id);
const sorts = (table: HTMLTableElement) =>
  [...table.querySelectorAll("th")].map((th) => th.getAttribute("aria-sort"));
const labels = (table: HTMLTableElement) =>
  [...table.querySelectorAll(".cp-sort")].map((b) => b.getAttribute("aria-label"));

describe("enhanceSort", () => {
  it("names the order each header's press applies", () => {
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    expect(labels(table)).toEqual(["Sort by Title, descending", "Sort by Size, ascending"]);
  });

  it("sorts numbers as numbers, turns the order on a second press, and keeps a detail row after its row", async () => {
    installAnnouncer({ signal: life.signal });
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    const size = table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1] as HTMLButtonElement;
    await userEvent.click(size);
    expect(ids(table)).toEqual(["c", "a", "a-why", "b"]);
    expect(sorts(table)).toEqual([null, "ascending", null]);
    expect(labels(table)).toEqual(["Sort by Title, ascending", "Sort by Size, descending"]);
    await expect.poll(polite).toBe("Sorted by Size, ascending");
    await userEvent.click(size);
    expect(ids(table)).toEqual(["b", "a", "a-why", "c"]);
    expect(sorts(table)).toEqual([null, "descending", null]);
    await expect.poll(polite).toBe("Sorted by Size, descending");
  });

  it("sorts words by the language's order, whatever their case", async () => {
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    await userEvent.click(table.querySelector(".cp-sort") as HTMLButtonElement);
    expect(ids(table)).toEqual(["c", "b", "a", "a-why"]);
  });

  it("puts numbers before words, one order whatever order the rows start in", async () => {
    const keys = ["1.5", "1.10", "1.7 beta", "10", "alpha", "2"];
    const sorted = async (start: readonly string[]): Promise<string[]> => {
      const box = document.createElement("div");
      const table = document.createElement("table");
      table.createTHead().insertRow().append(document.createElement("th"));
      const sort = document.createElement("button");
      sort.className = "cp-sort";
      sort.type = "button";
      sort.textContent = "Version";
      table.tHead!.rows[0]!.cells[0]!.append(sort);
      const body = table.createTBody();
      for (const key of start) {
        body.insertRow().insertCell().textContent = key;
      }
      box.append(table);
      document.body.append(box);
      enhanceSort(table, { signal: life.signal });
      await userEvent.click(sort);
      const order = [...body.rows].map((r) => r.textContent);
      box.remove();
      return order;
    };
    const want = ["1.10", "1.5", "2", "10", "1.7 beta", "alpha"];
    expect(await sorted(keys)).toEqual(want);
    expect(await sorted(keys.toReversed())).toEqual(want);
  });

  it("leaves the rows to an app that sorts them itself, and takes its words", async () => {
    const table = sortable();
    const seen: [string, string][] = [];
    enhanceSort(table, {
      onSort: (th, order) => seen.push([th.textContent, order]),
      words: { sort: (c, o) => `${c} ${o === "ascending" ? "A to Z" : "Z to A"}` },
      signal: life.signal,
    });
    expect(labels(table)).toEqual(["Title Z to A", "Size A to Z"]);
    await userEvent.click(table.querySelector(".cp-sort") as HTMLButtonElement);
    expect(seen).toEqual([["Title", "descending"]]);
    expect(ids(table)).toEqual(["a", "a-why", "b", "c"]);
    expect(sorts(table)).toEqual(["descending", null, null]);
  });

  it("compares words in the table's language", async () => {
    const order = async (lang: string): Promise<string[]> => {
      const box = document.createElement("div");
      box.lang = lang;
      // Static test markup, never caller text.
      box.setHTMLUnsafe(
        '<table><thead><tr><th><button class="cp-sort" type="button">Name</button></th></tr></thead>' +
          "<tbody><tr><td>zebra</td></tr><tr><td>äpple</td></tr><tr><td>apa</td></tr></tbody></table>",
      );
      document.body.append(box);
      const table = box.querySelector("table") as HTMLTableElement;
      enhanceSort(table, { signal: life.signal });
      await userEvent.click(table.querySelector(".cp-sort") as HTMLButtonElement);
      const words = [...table.tBodies[0]!.rows].map((r) => r.textContent);
      box.remove();
      return words;
    };
    // Swedish sorts ä after z; German sorts it with a.
    expect(await order("sv")).toEqual(["apa", "zebra", "äpple"]);
    expect(await order("de")).toEqual(["apa", "äpple", "zebra"]);
    expect(await order("not a tag!")).toHaveLength(3);
  });

  it("leaves a sortable table nested in a cell to its own sort", async () => {
    const outer = sortable();
    const cell = outer.querySelector("#a-why td") as HTMLTableCellElement;
    // Static test markup, never caller text.
    cell.setHTMLUnsafe(
      '<table><thead><tr><th><button class="cp-sort" type="button">Step</button></th></tr></thead>' +
        '<tbody><tr id="i2"><td>2</td></tr><tr id="i1"><td>1</td></tr></tbody></table>',
    );
    const inner = cell.querySelector("table") as HTMLTableElement;
    enhanceSort(outer, { signal: life.signal });
    enhanceSort(inner, { signal: life.signal });
    expect(outer.querySelectorAll(".cp-sort")[2]?.getAttribute("aria-label")).toBe(
      "Sort by Step, ascending",
    );
    await userEvent.click(inner.querySelector(".cp-sort") as HTMLButtonElement);
    expect(ids(inner)).toEqual(["i1", "i2"]);
    expect(inner.querySelector("th")?.getAttribute("aria-sort")).toBe("ascending");
    expect(ids(outer)).toEqual(["a", "a-why", "b", "c"]);
    expect(outer.querySelector("th")?.getAttribute("aria-sort")).toBe("ascending");
  });

  it("stops with its signal", async () => {
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    life.abort();
    await userEvent.click(
      table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1] as HTMLButtonElement,
    );
    expect(ids(table)).toEqual(["a", "a-why", "b", "c"]);
  });
});

function detailed(): HTMLTableElement {
  const box = document.createElement("div");
  // Static test markup, never caller text.
  box.setHTMLUnsafe(
    '<table class="cp-table"><tbody>' +
      '<tr><td data-col="expand"><button type="button" aria-expanded="false" aria-controls="why-a">Why A</button></td><td>A</td></tr>' +
      '<tr id="why-a" data-part="detail"><td colspan="2"><div style="padding-block: 8px"><p style="margin: 0">Same episode</p><p style="margin: 0">Other group</p></div></td></tr>' +
      '<tr><td data-col="expand"><button type="button" aria-expanded="true" aria-controls="why-b">Why B</button></td><td>B</td></tr>' +
      '<tr id="why-b" data-part="detail" hidden><td colspan="2">Fewer downloads</td></tr>' +
      '<tr><td data-col="expand"><button type="button" aria-controls="nowhere">Why C</button></td><td>C</td></tr>' +
      "</tbody></table>",
  );
  document.body.append(box);
  return box.querySelector("table") as HTMLTableElement;
}

const opener = (table: HTMLTableElement, n: number) =>
  table.querySelectorAll<HTMLButtonElement>("button")[n] as HTMLButtonElement;
const row = (table: HTMLTableElement, id: string) =>
  table.querySelector<HTMLTableRowElement>(`#${id}`) as HTMLTableRowElement;
const gliding = (box: Element) => box.getAnimations()[0] as Animation;
const frames = (run: Animation) =>
  (run.effect as KeyframeEffect)
    .getKeyframes()
    .map((k) => [k["blockSize"], k["paddingBlockStart"], k["paddingBlockEnd"]]);

describe("enhanceRowDetail", () => {
  it("starts each detail row as its button says", () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    expect([row(table, "why-a").hidden, row(table, "why-b").hidden]).toEqual([true, false]);
  });

  it("glides a detail open from nothing, its padding with it, and shut, hiding the row at the end", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    const detail = row(table, "why-a");
    const box = detail.cells[0]?.firstElementChild as HTMLElement;
    opener(table, 0).click();
    expect(opener(table, 0).getAttribute("aria-expanded")).toBe("true");
    expect(detail.hidden).toBe(false);
    const open = gliding(box);
    await open.finished;
    await expect.poll(() => box.getAnimations().length).toBe(0);
    const full = `${String(box.getBoundingClientRect().height)}px`;
    expect(frames(open)).toEqual([
      ["0px", "0px", "0px"],
      [full, "8px", "8px"],
    ]);
    opener(table, 0).click();
    expect(opener(table, 0).getAttribute("aria-expanded")).toBe("false");
    expect(detail.hidden).toBe(false);
    const shut = gliding(box);
    expect(frames(shut)[1]).toEqual(["0px", "0px", "0px"]);
    await shut.finished;
    await expect.poll(() => detail.hidden).toBe(true);
  });

  it("turns back from where a glide is, leaving the row open", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    const detail = row(table, "why-a");
    const box = detail.cells[0]?.firstElementChild as HTMLElement;
    opener(table, 0).click();
    await gliding(box).finished;
    await expect.poll(() => box.getAnimations().length).toBe(0);
    const full = box.getBoundingClientRect().height;
    opener(table, 0).click();
    opener(table, 0).click();
    const back = gliding(box);
    expect(Number.parseFloat(String(frames(back)[0]?.[0]))).toBeGreaterThan(full / 2);
    await back.finished;
    await expect.poll(() => box.getAnimations().length).toBe(0);
    expect([detail.hidden, opener(table, 0).getAttribute("aria-expanded")]).toEqual([
      false,
      "true",
    ]);
  });

  it("shows and hides a detail with no element to glide at once", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    await userEvent.click(opener(table, 1));
    expect(row(table, "why-b").hidden).toBe(true);
    await userEvent.click(opener(table, 1));
    expect(row(table, "why-b").hidden).toBe(false);
  });

  it("leaves a button whose aria-controls names no detail row alone", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    await userEvent.click(opener(table, 2));
    expect(opener(table, 2).hasAttribute("aria-expanded")).toBe(false);
  });

  it("stops with its signal, ending a glide at its end", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    const detail = row(table, "why-a");
    const box = detail.cells[0]?.firstElementChild as HTMLElement;
    opener(table, 0).click();
    expect(box.getAnimations()).toHaveLength(1);
    life.abort();
    await expect.poll(() => box.getAnimations().length).toBe(0);
    expect(detail.hidden).toBe(false);
    await userEvent.click(opener(table, 0));
    expect([detail.hidden, opener(table, 0).getAttribute("aria-expanded")]).toEqual([
      false,
      "true",
    ]);
  });
});

interface Bar {
  bar: HTMLElement;
  all: HTMLInputElement;
  boxes: HTMLInputElement[];
  every: HTMLButtonElement;
  clear: HTMLButtonElement;
  grab: HTMLButtonElement;
  count: HTMLElement;
}

function batch(rows = 3): Bar {
  const box = document.createElement("div");
  // Static test markup, never caller text.
  box.setHTMLUnsafe(
    '<section class="cp-batchbar" aria-label="Selected entries" hidden><span class="cp-batch-count"></span>' +
      '<button type="button" data-batch-every hidden>Select all</button>' +
      '<button type="button" data-batch-clear>Clear</button>' +
      '<button type="button" data-batch-action="Grab"><span class="cp-icon"></span><span class="cp-roll">Grab</span></button>' +
      '</section><table class="cp-table"><thead><tr><th data-col="select"><input type="checkbox" id="all"></th></tr></thead><tbody>' +
      '<tr><td data-col="select"><input type="checkbox"></td></tr>'.repeat(rows) +
      "</tbody></table>",
  );
  document.body.append(box);
  const all = box.querySelector("#all") as HTMLInputElement;
  const boxes = [...box.querySelectorAll<HTMLInputElement>("tbody input")];
  enhanceSelectAll(all, () => boxes, { signal: life.signal });
  return {
    bar: box.querySelector(".cp-batchbar") as HTMLElement,
    all,
    boxes,
    every: box.querySelector("[data-batch-every]") as HTMLButtonElement,
    clear: box.querySelector("[data-batch-clear]") as HTMLButtonElement,
    grab: box.querySelector("[data-batch-action]") as HTMLButtonElement,
    count: box.querySelector(".cp-batch-count") as HTMLElement,
  };
}

describe("enhanceBatchBar", () => {
  it("shows the bar with the count while rows are selected, the actions naming it", async () => {
    installAnnouncer({ signal: life.signal });
    const b = batch();
    const seen: BatchSelection[] = [];
    enhanceBatchBar(b.bar, {
      boxes: () => b.boxes,
      all: b.all,
      onChange: (s) => seen.push({ ...s }),
      signal: life.signal,
    });
    expect(b.bar.hidden).toBe(true);
    expect(b.all.getAttribute("aria-label")).toBe("Select all 3 entries on this page");
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    await userEvent.click(b.boxes[2] as HTMLInputElement);
    expect(b.bar.hidden).toBe(false);
    expect(b.count.textContent).toBe("2 selected");
    expect(b.grab.querySelector(".cp-roll")?.textContent).toBe("Grab 2");
    expect(b.grab.querySelector(".cp-icon")).not.toBeNull();
    await expect.poll(polite).toBe("2 selected");
    expect(seen).toEqual([
      { count: 1, everything: false },
      { count: 2, everything: false },
    ]);
  });

  it("calls onChange once for a header box press and once for a clear", async () => {
    const b = batch();
    const seen: BatchSelection[] = [];
    enhanceBatchBar(b.bar, {
      boxes: () => b.boxes,
      all: b.all,
      onChange: (s) => seen.push({ ...s }),
      signal: life.signal,
    });
    await userEvent.click(b.all);
    await expect.poll(() => seen.length).toBe(1);
    await userEvent.click(b.clear);
    await expect.poll(() => seen.length).toBe(2);
    await new Promise((done) => setTimeout(done, 100));
    expect(seen).toEqual([
      { count: 3, everything: false },
      { count: 0, everything: false },
    ]);
  });

  it("says a press of the header box once, with the count it ends on", async () => {
    installAnnouncer({ signal: life.signal });
    const b = batch();
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    const region = document.querySelector('[aria-live="polite"]') as HTMLElement;
    const said: string[] = [];
    new MutationObserver(() => {
      if (region.textContent !== "") {
        said.push(region.textContent);
      }
    }).observe(region, { childList: true, characterData: true, subtree: true });
    await userEvent.click(b.all);
    await expect.poll(() => said).toEqual(["3 selected"]);
    await new Promise((done) => setTimeout(done, 300));
    expect(said).toEqual(["3 selected"]);
  });

  it("offers every matching row once the whole page is selected, and counts them", async () => {
    const b = batch();
    const bar = enhanceBatchBar(b.bar, {
      boxes: () => b.boxes,
      all: b.all,
      total: () => 412,
      signal: life.signal,
    });
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    expect(b.every.hidden).toBe(true);
    await userEvent.click(b.all);
    expect([b.every.hidden, b.every.textContent]).toEqual([false, "Select all 412 entries"]);
    await userEvent.click(b.every);
    expect([bar.count, bar.everything, b.count.textContent, b.every.hidden]).toEqual([
      412,
      true,
      "412 selected",
      true,
    ]);
    expect(document.activeElement).toBe(b.clear);
    await userEvent.click(b.boxes[1] as HTMLInputElement);
    expect([bar.count, bar.everything]).toEqual([2, false]);
  });

  it("never offers more rows than the page holds", async () => {
    const b = batch();
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    await userEvent.click(b.all);
    expect(b.every.hidden).toBe(true);
  });

  it("clears with Clear, returning focus to the header box, and says so", async () => {
    installAnnouncer({ signal: life.signal });
    const b = batch();
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    await userEvent.click(b.all);
    await userEvent.click(b.clear);
    expect(b.boxes.map((x) => x.checked)).toEqual([false, false, false]);
    expect([b.all.checked, b.all.indeterminate]).toEqual([false, false]);
    expect(document.activeElement).toBe(b.all);
    await expect.poll(polite).toBe("Selection cleared");
    await expect.poll(() => b.bar.hidden).toBe(true);
  });

  it("clears on Escape in the table or the bar, unless an open popover takes it", async () => {
    const b = batch();
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    const menu = document.createElement("div");
    menu.popover = "auto";
    document.body.append(menu);
    await userEvent.click(b.boxes[1] as HTMLInputElement);
    menu.showPopover();
    (b.boxes[1] as HTMLInputElement).focus();
    await userEvent.keyboard("{Escape}");
    expect([(b.boxes[1] as HTMLInputElement).checked, menu.matches(":popover-open")]).toEqual([
      true,
      false,
    ]);
    (b.boxes[1] as HTMLInputElement).focus();
    await userEvent.keyboard("{Escape}");
    expect((b.boxes[1] as HTMLInputElement).checked).toBe(false);
    expect(document.activeElement).toBe(b.all);
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    b.clear.focus();
    await userEvent.keyboard("{Escape}");
    expect((b.boxes[0] as HTMLInputElement).checked).toBe(false);
  });

  it("clears on Escape in the boxes' table without a header box, focusing the first box", async () => {
    const b = batch();
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, signal: life.signal });
    const outside = document.createElement("button");
    document.body.append(outside);
    await userEvent.click(b.boxes[2] as HTMLInputElement);
    outside.focus();
    await userEvent.keyboard("{Escape}");
    expect((b.boxes[2] as HTMLInputElement).checked).toBe(true);
    (b.boxes[2] as HTMLInputElement).focus();
    await userEvent.keyboard("{Escape}");
    expect((b.boxes[2] as HTMLInputElement).checked).toBe(false);
    expect(document.activeElement).toBe(b.boxes[0]);
  });

  it("keeps a bulk action's words while its confirm runs, until sync", async () => {
    const b = batch();
    const bar = enhanceBatchBar(b.bar, { boxes: () => b.boxes, signal: life.signal });
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    b.grab.setAttribute("data-cp-state", "done");
    await userEvent.click(b.boxes[1] as HTMLInputElement);
    expect(b.grab.querySelector(".cp-roll")?.textContent).toBe("Grab 1");
    b.grab.removeAttribute("data-cp-state");
    bar.sync();
    expect(b.grab.querySelector(".cp-roll")?.textContent).toBe("Grab 2");
  });

  it("writes an action's words beside its icon when it has no roll", async () => {
    const b = batch();
    const plain = document.createElement("button");
    plain.dataset["batchAction"] = "Remove";
    plain.append(document.createElement("span"), "Remove");
    b.bar.append(plain);
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, signal: life.signal });
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    expect([plain.childNodes.length, plain.textContent]).toEqual([2, "Remove 1"]);
  });

  it("counts rows added since through sync, and stops with its signal", async () => {
    const b = batch(1);
    const bar = enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    const extra = document.createElement("input");
    extra.type = "checkbox";
    extra.checked = true;
    b.bar.after(extra);
    b.boxes.push(extra);
    bar.sync();
    expect([bar.count, b.all.getAttribute("aria-label")]).toEqual([
      1,
      "Select all 2 entries on this page",
    ]);
    life.abort();
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    expect(bar.count).toBe(1);
  });
});

const HEAD =
  '<thead><tr><th data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select all"></label></th>' +
  '<th>Title</th><th data-priority="mid">Verdict</th><th data-col="num" data-priority="low">Size</th>' +
  '<th data-col="actions"><span class="cp-visually-hidden">Actions</span></th></tr></thead>';

describe("skeletonRow", () => {
  // useSystemSheet resets the pointer tier after each test.
  afterEach(async () => {
    await page.viewport(1280, 720);
  });

  const row = (title: string, meta: string) =>
    `<tr><td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select ${title}"></label></td>` +
    `<td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">${title}</a><span class="cp-meta">${meta}</span></div></div></td>` +
    '<td data-priority="mid"><span class="cp-chip">Not the best</span></td><td data-col="num" data-priority="low">33.0 GB</td>' +
    `<td data-col="actions"><div class="cp-toolbar"><button class="cp-button" data-size="sm" type="button" aria-label="Grab ${title}"><span class="cp-icon" aria-hidden="true"></span><span class="cp-roll">Grab</span></button>` +
    `<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="More for ${title}"><span class="cp-icon" aria-hidden="true"></span></button></div></td></tr>`;
  const ROWS =
    row("Delicious in Dungeon", "TV, 2024, 24 episodes") +
    row(
      "Frieren: Beyond Journey's End, the long road after the hero's party",
      "TV, 2023, 28 episodes",
    ) +
    row("Mushishi", "TV, 2005, 26 episodes") +
    row("Ping Pong the Animation", "TV, 2014, 11 episodes");
  const table = (attrs: string, body: string) => {
    const el = build(
      `<div class="cp-panel" data-flush><table class="cp-table" ${attrs}>${HEAD}<tbody>${body}</tbody></table></div>`,
    );
    return el.querySelector("table") as HTMLTableElement;
  };
  const heights = (t: HTMLTableElement) =>
    [...(t.tBodies[0]?.rows ?? [])].map((r) => r.getBoundingClientRect().height);
  const shown = (r: HTMLTableRowElement) =>
    [...r.cells].map((c) => getComputedStyle(c).display !== "none");
  // A loaded row out of the document gives the shapes alone, never its
  // drawn height.
  const loading = (t: HTMLTableElement) => {
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const bones = skeletonRow(t, body.rows[0]?.cloneNode(true) as HTMLTableRowElement);
    body.replaceChildren(...[...body.rows].map(() => bones.cloneNode(true)));
  };

  it.each([
    [1440, "fine"],
    [1440, "coarse"],
    [390, "fine"],
    [390, "coarse"],
  ] as const)(
    "keeps every row and the table one height while loading, inside its panel, at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const t = table("", ROWS);
      const panel = t.parentElement as HTMLElement;
      const before = {
        rows: heights(t),
        block: t.getBoundingClientRect().height,
        cells: shown(t.tBodies[0]?.rows[0] as HTMLTableRowElement),
      };
      expect(t.getBoundingClientRect().width).toBeLessThanOrEqual(panel.clientWidth + 0.5);
      for (const stack of t.querySelectorAll(".cp-title-cell > .cp-cell-stack")) {
        expect(stack.getBoundingClientRect().width).toBeGreaterThan(60);
      }
      // Every row but the last carries its line, so all but the last are one height.
      const lined = before.rows.slice(0, -1);
      expect(Math.max(...lined) - Math.min(...lined)).toBeLessThan(0.01);
      loading(t);
      expect(heights(t)).toEqual(before.rows);
      expect(t.getBoundingClientRect().height).toBe(before.block);
      expect(t.getBoundingClientRect().width).toBeLessThanOrEqual(panel.clientWidth + 0.5);
      expect(shown(t.tBodies[0]?.rows[0] as HTMLTableRowElement)).toEqual(before.cells);
    },
  );

  it.each(["fine", "coarse"] as const)(
    "keeps a title cell with no cover one height loading and loaded under a %s pointer",
    (tier) => {
      document.documentElement.dataset["pointer"] = tier;
      const bare = ROWS.replaceAll('<span class="cp-cover" aria-hidden="true"></span>', "");
      const t = table("", bare + bare);
      const before = heights(t);
      loading(t);
      expect(heights(t)).toEqual(before);
    },
  );

  // A cell's lines in a plain stack and in a title cell with no cover, in
  // the gallery's fonts: a title, then a .cp-meta and a small.
  const LINES = [
    '<a href="#t">Mushishi</a>',
    '<strong>[Arid] Frieren S01E04</strong><span class="cp-meta">1080p, 1.4 GB</span>',
    '<a href="#t">Mushishi</a><span class="cp-meta">Sonarr, TV, 2005</span><small>Checked 4 minutes ago</small>',
  ];
  const SHAPES = [
    ["a stack of one line", 1, `<div class="cp-cell-stack">${LINES[0]}</div>`],
    ["a stack of two lines", 2, `<div class="cp-cell-stack">${LINES[1]}</div>`],
    ["a stack of three lines", 3, `<div class="cp-cell-stack">${LINES[2]}</div>`],
    [
      "a stack of bare text over a muted line",
      2,
      '<div class="cp-cell-stack">Mushishi<small>TV, 2005, 26 episodes</small></div>',
    ],
    [
      "a title cell of bare text over a muted line",
      2,
      '<div class="cp-title-cell"><div class="cp-cell-stack">Mushishi<small>TV, 2005</small></div></div>',
    ],
    [
      "a title cell of one line",
      1,
      `<div class="cp-title-cell"><div class="cp-cell-stack">${LINES[0]}</div></div>`,
    ],
    [
      "a title cell of three lines",
      3,
      `<div class="cp-title-cell"><div class="cp-cell-stack">${LINES[2]}</div></div>`,
    ],
    ["a cell holding a chip", 1, '<span class="cp-chip" data-tone="success">Best</span>'],
  ] as const;
  it.each(
    SHAPES.flatMap(([name, lines, cell]) =>
      [1440, 390].flatMap((width) =>
        (["fine", "coarse"] as const).map((tier) => [name, width, tier, lines, cell] as const),
      ),
    ),
  )(
    "keeps a row of %s one height loading and loaded at %ipx under a %s pointer",
    async (_name, width, tier, lines, cell) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const tr = `<tr><td>${cell}</td><td data-col="num">33.0 GB</td></tr>`;
      const t = build(
        '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th>' +
          `<th data-col="num">Size</th></tr></thead><tbody>${tr.repeat(3)}</tbody></table></div>`,
      ).querySelector("table") as HTMLTableElement;
      const before = heights(t);
      loading(t);
      expect(t.tBodies[0]?.rows[0]?.cells[0]?.querySelectorAll(".cp-skeleton")).toHaveLength(lines);
      expect(heights(t)).toEqual(before);
    },
  );

  // A stack's line holding any inline element keeps a line's height, in a
  // plain stack and a title cell, trimmed to two lines or not.
  const STACKS = [
    [
      "a stack of two lines",
      (a: string, b: string) =>
        `<div class="cp-cell-stack"><strong>Frieren ${a}</strong><span class="cp-meta">Nyaa, 1.4 GB ${b}</span></div>`,
    ],
    [
      "a stack of three lines",
      (a: string, b: string) =>
        `<div class="cp-cell-stack"><strong>Frieren ${a}</strong><span class="cp-meta">Nyaa ${b}</span><small>Checked 4 minutes ago</small></div>`,
    ],
    [
      "a title cell of two lines",
      (a: string, b: string) =>
        `<div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t">Frieren ${a}</a><span class="cp-meta">TV ${b}</span></div></div>`,
    ],
    [
      "a title cell of three lines",
      (a: string, b: string) =>
        `<div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t">Frieren ${a}</a><span class="cp-meta">TV ${b}</span><small>Checked</small></div></div>`,
    ],
  ] as const;
  const marked = (cell: string): HTMLTableElement => {
    const tr = `<tr><td>${cell}</td><td data-col="num">33.0 GB</td></tr>`;
    const t = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th>' +
        `<th data-col="num">Size</th></tr></thead><tbody>${tr.repeat(2)}</tbody></table></div>`,
    ).querySelector("table") as HTMLTableElement;
    drawMarks(t);
    return t;
  };
  it.each(
    STACKS.flatMap(([name, stack]) =>
      [1440, 390].flatMap((width) =>
        (["fine", "coarse"] as const).map((tier) => [name, width, tier, stack] as const),
      ),
    ),
  )(
    "keeps a row of %s one height loading and loaded whatever mark a line holds, at %ipx under a %s pointer",
    async (_name, width, tier, stack) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        for (const [line, cell] of [
          ["first", stack(html, "")],
          ["second", stack("", html)],
        ] as const) {
          const t = marked(cell);
          const before = heights(t);
          loading(t);
          const after = heights(t);
          if (after.some((h, i) => h !== before[i])) {
            off.push(
              `${mark} in the ${line} line: ${String(before)} loaded, ${String(after)} loading`,
            );
          }
          t.closest(".cp-panel")?.remove();
        }
      }
      expect(off).toEqual([]);
    },
  );

  // A cluster's items are flex items, which a line's text alignment does
  // not reach.
  it.each([
    [1440, "fine"],
    [390, "coarse"],
  ] as const)(
    "keeps a row whose line holds a cluster of marks one height loading and loaded at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        const t = marked(
          `<div class="cp-cell-stack"><strong>Frieren</strong><span class="cp-meta"><span class="cp-cluster" data-gap="tight">${html}${html}</span></span></div>`,
        );
        const before = heights(t);
        loading(t);
        if (heights(t).some((h, i) => h !== before[i])) {
          off.push(`${mark}: ${String(before)} loaded, ${String(heights(t))} loading`);
        }
        t.closest(".cp-panel")?.remove();
      }
      expect(off).toEqual([]);
    },
  );

  it.each(
    [1440, 390].flatMap((width) =>
      (["fine", "coarse"] as const).map((tier) => [width, tier] as const),
    ),
  )(
    "draws no mark of a two-line title cell over its other line, at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const [, stack] = STACKS[2];
      const off: string[] = [];
      for (const [mark, html] of LINE_MARKS) {
        for (const [line, cell] of [
          ["first", stack(html, "")],
          ["second", stack("", html)],
          ["each", stack(html, html)],
        ] as const) {
          const t = marked(
            cell.replace(
              '<div class="cp-title-cell">',
              '<div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span>',
            ),
          );
          const reach = reachIntoOtherLine(t.querySelector(".cp-cell-stack") as Element);
          if (reach.some((px) => px > 0.01)) {
            off.push(`${mark} in the ${line} line reaches ${String(reach)}px`);
          }
          t.closest(".cp-panel")?.remove();
        }
      }
      expect(off).toEqual([]);
    },
  );

  it.each(
    [1440, 390].flatMap((width) =>
      (["fine", "coarse"] as const).map((tier) => [width, tier] as const),
    ),
  )(
    "draws every mark inside its line in a stack of three lines, at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const off: string[] = [];
      for (const [name, stack] of [STACKS[1], STACKS[3]]) {
        for (const [mark, html] of LINE_MARKS) {
          for (const [line, cell] of [
            ["first", stack(html, "")],
            ["second", stack("", html)],
          ] as const) {
            const t = marked(cell);
            const lines = [...(t.querySelector(".cp-cell-stack")?.children ?? [])];
            for (const el of lines.flatMap((l) => [...l.querySelectorAll("*")])) {
              const own = el.closest(".cp-cell-stack > *")?.getBoundingClientRect();
              const box = el.getBoundingClientRect();
              // WebKit sets a line-tall mark up to a sixteenth of a pixel off its line.
              if (own && (box.top < own.top - 1 / 16 || box.bottom > own.bottom + 1 / 16)) {
                off.push(
                  `${mark} in ${name}'s ${line} line: ${box.top}-${box.bottom} past ${own.top}-${own.bottom}`,
                );
              }
            }
            t.closest(".cp-panel")?.remove();
          }
        }
      }
      expect(off).toEqual([]);
    },
  );

  // A trimmed title-cell line's clip padding holds its marks, so a chip
  // shows whole: a press at its edge lands on it.
  it.each(["fine", "coarse"] as const)(
    "shows a chip in a title cell's line whole, its edges under a press, under a %s pointer",
    (tier) => {
      document.documentElement.dataset["pointer"] = tier;
      for (const [, stack] of STACKS.slice(2)) {
        const t = marked(stack("", '<span class="cp-chip" data-tone="success">Best</span>'));
        const chip = t.querySelector(".cp-chip") as HTMLElement;
        const box = chip.getBoundingClientRect();
        const x = box.left + box.width / 2;
        expect(document.elementFromPoint(x, box.top + 0.5)).toBe(chip);
        expect(document.elementFromPoint(x, box.bottom - 0.5)).toBe(chip);
        t.closest(".cp-panel")?.remove();
      }
    },
  );

  // markKept hides a stack's small and .cp-meta lines and adds its own, so
  // a title over a span, a .cp-meta and a small shows three lines kept.
  it.each([
    [1440, "fine"],
    [390, "coarse"],
  ] as const)(
    "draws a bar per shown line of a kept row, one height with it, at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const stack =
        '<div class="cp-cell-stack"><strong>[Arid] Frieren S01E04</strong><span>Nyaa</span>' +
        '<span class="cp-meta">1080p, 1.4 GB</span><small>Checked 4 minutes ago</small></div>';
      const t = build(
        '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th>Title</th>' +
          `<th data-col="num">Size</th></tr></thead><tbody><tr><td>${stack}</td><td data-col="num">33.0 GB</td></tr></tbody></table></div>`,
      ).querySelector("table") as HTMLTableElement;
      const kept = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      markKept(kept, { from: Date.now(), reason: "Sonarr walk partial" });
      const before = heights(t);
      const bones = skeletonRow(t, kept.cloneNode(true) as HTMLTableRowElement);
      expect(bones.cells[0]?.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(3);
      t.tBodies[0]?.replaceChildren(bones);
      expect(heights(t)).toEqual(before);
    },
  );

  // A kept row with no stack takes one round its first cell that is not a
  // control column, the kept line under its title: a select or expand
  // cell keeps its control's box, and the row its loading row's height.
  const STACKLESS = [
    ["text", "<th>Title</th>", "<td>Mushishi</td>"],
    [
      "a selection box",
      '<th data-col="select"></th><th>Title</th>',
      '<td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select Mushishi"></label></td><td>Mushishi</td>',
    ],
    [
      "an expand button",
      '<th data-col="expand"></th><th>Title</th>',
      '<td data-col="expand"><button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-expanded="false" aria-label="Why Mushishi ranks first"><span class="cp-icon" data-cp-icon="chevron-right" aria-hidden="true"></span></button></td><td>Mushishi</td>',
    ],
    [
      "a link led by a glyph",
      "<th>Title</th>",
      '<td><a href="#t"><span class="cp-icon" data-cp-icon="tv" aria-hidden="true"></span>Mushishi</a></td>',
    ],
  ] as const;
  it.each(
    STACKLESS.flatMap(([name, head, cells]) =>
      [1440, 390].flatMap((width) =>
        (["fine", "coarse"] as const).map((tier) => [name, width, tier, head, cells] as const),
      ),
    ),
  )(
    "puts a stackless kept row's line under the title after %s, its parts in place, one height loading and loaded at %ipx under a %s pointer",
    async (_name, width, tier, head, cells) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const t = build(
        `<div class="cp-panel" data-flush><table class="cp-table"><thead><tr>${head}` +
          `<th data-col="num">Size</th></tr></thead><tbody><tr>${cells}<td data-col="num">33.0 GB</td></tr></tbody></table></div>`,
      ).querySelector("table") as HTMLTableElement;
      const kept = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const first = kept.cells[0] as HTMLTableCellElement;
      const part = first.firstElementChild ?? first;
      const box = part.getBoundingClientRect().toJSON() as unknown;
      const markup = kept.innerHTML;
      markKept(kept, { from: Date.now(), reason: "Sonarr walk partial" });
      expect(kept.hasAttribute("data-kept")).toBe(true);
      const title = [...kept.cells].find((c) => !c.hasAttribute("data-col")) as Element;
      const line = title.querySelector(":scope > .cp-cell-stack > small.cp-kept") as HTMLElement;
      expect(line.textContent).toMatch(/: Sonarr walk partial$/);
      expect(line.checkVisibility()).toBe(true);
      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        (line.previousElementSibling as Element).getBoundingClientRect().bottom,
      );
      const ink = document.createElement("span");
      ink.style.color = "var(--cp-ink-muted)";
      t.after(ink);
      expect(getComputedStyle(kept.cells[kept.cells.length - 1] as Element).color).toBe(
        getComputedStyle(ink).color,
      );
      if (first.hasAttribute("data-col")) {
        const { left, width, height } = box as DOMRect;
        expect(part.getBoundingClientRect().toJSON()).toMatchObject({ left, width, height });
      }
      // The kept line wraps in a phone's width, which the row laid out
      // gives its skeleton.
      const loaded = heights(t);
      const bones = skeletonRow(t, kept);
      expect(bones.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(2);
      t.tBodies[0]?.replaceChildren(bones);
      expect(heights(t)).toEqual(loaded);
      t.tBodies[0]?.replaceChildren(kept);
      markKept(kept, null);
      expect(kept.innerHTML).toBe(markup);
    },
  );

  // A kept row with a stack in a cell after a selection box takes the
  // kept line in that stack, its first.
  it.each([
    [1440, "fine"],
    [390, "coarse"],
  ] as const)(
    "puts a kept row's line in its first stack, past a selection box, one height with its loading row, at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const t = table("", ROWS);
      const kept = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const label = kept.querySelector('[data-col="select"] > label') as HTMLElement;
      const box = label.getBoundingClientRect().toJSON() as unknown;
      markKept(kept, { from: Date.now(), reason: "Sonarr walk partial" });
      expect(kept.querySelector(".cp-title-cell > .cp-cell-stack > small.cp-kept")).not.toBeNull();
      expect(kept.cells[0]?.querySelector(".cp-kept")).toBeNull();
      expect(label.getBoundingClientRect().toJSON()).toEqual(box);
      const before = heights(t);
      const bones = skeletonRow(t, kept.cloneNode(true) as HTMLTableRowElement);
      t.tBodies[0]?.replaceChildren(bones, ...[...(t.tBodies[0]?.rows ?? [])].slice(1));
      expect(heights(t)).toEqual(before);
    },
  );

  it("keeps a narrow row's actions to their icons, named as before", async () => {
    await page.viewport(390, 900);
    const t = table("", ROWS);
    const grab = t.querySelector<HTMLElement>('[data-col="actions"] .cp-button') as HTMLElement;
    expect(getComputedStyle(grab.querySelector(".cp-roll") as Element).display).toBe("none");
    expect(grab.getAttribute("aria-label")).toBe("Grab Delicious in Dungeon");
    await page.viewport(1280, 720);
    expect(getComputedStyle(grab.querySelector(".cp-roll") as Element).display).not.toBe("none");
  });

  // An action whose icons are all parts its state shows, or hidden, keeps
  // its words narrow: without them it would be a blank button.
  it.each([
    [
      "a confirming button with only a busy spinner",
      'data-cp-confirm="glide"',
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>',
    ],
    [
      "a button with a busy and a done part",
      "",
      '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span><span class="cp-icon" data-cp-icon="check" data-part="done" aria-hidden="true"></span>',
    ],
    [
      "a button whose icon is hidden",
      "",
      '<span class="cp-icon" data-cp-icon="download" aria-hidden="true" hidden></span>',
    ],
  ])("keeps the words of %s in a narrow row, and its press", async (_, attrs, icons) => {
    await page.viewport(390, 900);
    const t = table("", ROWS);
    const cell = t.tBodies[0]?.rows[0]?.querySelector(
      '[data-col="actions"] .cp-toolbar',
    ) as HTMLElement;
    cell.insertAdjacentHTML(
      "afterbegin",
      `<button class="cp-button" data-size="sm" type="button" aria-label="Retry Delicious in Dungeon" ${attrs}>${icons}<span class="cp-roll">Retry</span></button>`,
    );
    const retry = cell.firstElementChild as HTMLElement;
    const grab = retry.nextElementSibling as HTMLElement;
    const scale = (b: Element) => getComputedStyle(b).getPropertyValue("--cp-press-scale").trim();
    expect(getComputedStyle(retry.querySelector(".cp-roll") as Element).display).not.toBe("none");
    expect(retry.getBoundingClientRect().width).toBeGreaterThan(grab.getBoundingClientRect().width);
    expect(scale(retry)).toBe(scale(document.documentElement));
    expect(scale(grab)).toBe("1");
  });

  it("takes each cell's head attributes and the loaded cells' shapes", () => {
    const bones = skeletonRow(table("", ROWS));
    expect([...bones.cells].map((c) => [c.dataset["col"], c.dataset["priority"]])).toEqual([
      ["select", undefined],
      [undefined, undefined],
      [undefined, "mid"],
      ["num", "low"],
      ["actions", undefined],
    ]);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    expect(bones.cells[2]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
    expect([bones.hasAttribute("data-skeleton"), bones.getAttribute("aria-hidden")]).toEqual([
      true,
      "true",
    ]);
  });

  it("takes the head row nearest the body, and each column's loaded cell past a colspan", () => {
    const t = document.createElement("table");
    t.className = "cp-table";
    t.innerHTML =
      '<thead><tr><th colspan="2">Release</th><th data-col="num">Size</th></tr>' +
      '<tr><th data-col="select">Pick</th><th>Title</th><th data-col="num" data-priority="low">GB</th></tr></thead>' +
      '<tbody><tr><td colspan="2"><div class="cp-cell-stack"><span>Frieren</span><span>TV</span></div></td><td data-col="num">33.0</td></tr></tbody>';
    build("").append(t);
    const bones = skeletonRow(t);
    expect(
      [...bones.cells].map((c) => [c.colSpan, c.dataset["col"], c.dataset["priority"]]),
    ).toEqual([
      [2, undefined, undefined],
      [1, "num", "low"],
    ]);
    expect(bones.cells[0]?.querySelector(":scope > .cp-cell-stack")).not.toBeNull();
    expect(bones.cells[1]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
  });

  it("keeps each body cell's shape under a head cell spanning them", () => {
    const t = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><thead><tr><th colspan="2">Release</th></tr></thead><tbody>' +
        '<tr><td>Frieren</td><td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span>' +
        '<div class="cp-cell-stack"><a href="#t">S01E04</a><span class="cp-meta">TV</span></div></div></td></tr></tbody></table></div>',
    ).querySelector("table") as HTMLTableElement;
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const before = heights(t);
    const bones = skeletonRow(t, body.rows[0]?.cloneNode(true) as HTMLTableRowElement);
    expect(bones.cells).toHaveLength(2);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    body.replaceChildren(bones);
    expect(heights(t)).toEqual(before);
  });

  it("gives a headless table's first cell the cover data-row=media names", () => {
    const loaded = build(
      '<div class="cp-panel" data-flush><table class="cp-table"><tbody><tr><td><div class="cp-title-cell">' +
        '<span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">Frieren</a>' +
        '<span class="cp-meta">TV</span></div></div></td></tr></tbody></table></div>',
    ).querySelector("table") as HTMLTableElement;
    const t = build(
      '<div class="cp-panel" data-flush><table class="cp-table" data-row="media"><tbody></tbody></table></div>',
    ).querySelector("table") as HTMLTableElement;
    const bones = skeletonRow(t);
    expect(bones.cells[0]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    t.tBodies[0]?.append(bones);
    expect(heights(t)).toEqual(heights(loaded));
  });

  it.each(["fine", "coarse"] as const)(
    "keeps the library page's table one height loading row by row at 390px under a %s pointer",
    async (tier) => {
      await page.viewport(390, 900);
      document.documentElement.dataset["pointer"] = tier;
      const html = await (
        await fetch(new URL("../../../docs/system/library.html", import.meta.url))
      ).text();
      const shipped = new DOMParser()
        .parseFromString(html, "text/html")
        .querySelector("table.cp-table") as HTMLTableElement;
      const t = build(`<div class="cp-panel" data-flush>${shipped.outerHTML}</div>`).querySelector(
        "table",
      ) as HTMLTableElement;
      const body = t.tBodies[0] as HTMLTableSectionElement;
      const before = { rows: heights(t), block: t.getBoundingClientRect().height };
      body.replaceChildren(...[...body.rows].map((r) => skeletonRow(t, r)));
      expect(heights(t)).toEqual(before.rows);
      expect(t.getBoundingClientRect().height).toBe(before.block);
    },
  );

  // Each visible head cell's start and end edges, so a column that takes
  // another's width shows though the table's outer box holds.
  const edges = (t: HTMLTableElement) =>
    [...(t.tHead?.rows[0]?.cells ?? [])]
      .filter((th) => getComputedStyle(th).display !== "none")
      .map((th) => {
        const { left, right } = th.getBoundingClientRect();
        return [left, right];
      });
  it.each(
    [1440, 390].flatMap((width) =>
      (["fine", "coarse"] as const).map((tier) => [width, tier] as const),
    ),
  )(
    "keeps the gallery table's column edges loading and loaded at %ipx under a %s pointer",
    async (width, tier) => {
      await page.viewport(width, 900);
      document.documentElement.dataset["pointer"] = tier;
      const html = await (
        await fetch(new URL("../../../gallery/pages/data.html", import.meta.url))
      ).text();
      const shipped = new DOMParser()
        .parseFromString(html, "text/html")
        .querySelector("table#g-table") as HTMLTableElement;
      const t = build(`<div class="cp-panel" data-flush>${shipped.outerHTML}</div>`).querySelector(
        "table",
      ) as HTMLTableElement;
      const body = t.tBodies[0] as HTMLTableSectionElement;
      const rows = [...body.rows];
      const before = edges(t);
      expect(before.length).toBeGreaterThan(2);
      const bones = rows.map((r) => skeletonRow(t, r));
      body.replaceChildren(...bones);
      expect(edges(t)).toEqual(before);
      body.replaceChildren(...rows);
      expect(edges(t)).toEqual(before);
    },
  );

  it("places a head cell spanning down from a row above in its column", () => {
    const t = document.createElement("table");
    t.className = "cp-table";
    t.innerHTML =
      '<thead><tr><th rowspan="2" data-col="select">Pick</th><th colspan="2">Release</th>' +
      '<th rowspan="2" data-col="num" data-priority="low">Size</th></tr>' +
      '<tr><th>Title</th><th data-priority="mid">Verdict</th></tr></thead>' +
      '<tbody><tr><td data-col="select">x</td>' +
      '<td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">Frieren</a><span class="cp-meta">TV</span></div></div></td>' +
      '<td data-priority="mid">Not the best</td><td data-col="num">33.0</td></tr></tbody>';
    build("").append(t);
    const bones = skeletonRow(t);
    expect([...bones.cells].map((c) => [c.dataset["col"], c.dataset["priority"]])).toEqual([
      ["select", undefined],
      [undefined, undefined],
      [undefined, "mid"],
      ["num", "low"],
    ]);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
    expect(bones.cells[2]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
    expect(bones.cells[3]?.querySelector(":scope > .cp-skeleton")).not.toBeNull();
  });

  it("drops the loaded row's column widths once its panel narrows from 960px to 390px", async () => {
    await page.viewport(960, 900);
    const t = table("", ROWS);
    const panel = t.parentElement as HTMLElement;
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const bones = skeletonRow(t);
    body.replaceChildren(...[...body.rows].map(() => bones.cloneNode(true)));
    await page.viewport(390, 900);
    await vi.waitFor(() => {
      for (const r of body.rows) {
        expect(r.style.blockSize).toBe("");
        for (const c of r.cells) {
          expect(c.style.minInlineSize).toBe("");
        }
      }
    });
    expect(t.getBoundingClientRect().width).toBeLessThanOrEqual(panel.clientWidth + 0.5);
  });

  it("drops a stored copy's column widths as it goes in once its panel narrowed from 960px to 390px", async () => {
    await page.viewport(960, 900);
    const t = table("", ROWS);
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const bones = skeletonRow(t);
    const late = [...body.rows].map(() => bones.cloneNode(true) as HTMLTableRowElement);
    body.rows[0]?.replaceWith(bones);
    expect(bones.style.blockSize).not.toBe("");
    await page.viewport(390, 900);
    await vi.waitFor(() => {
      expect(bones.style.blockSize).toBe("");
    });
    body.replaceChildren(...late);
    await Promise.resolve();
    for (const r of late) {
      expect(r.style.blockSize).toBe("");
      expect([...r.cells].map((c) => c.style.minInlineSize)).toEqual([...r.cells].map(() => ""));
    }
  });

  it("gives a row under a scaled panel the loaded row's height and cell widths", () => {
    const t = table("", ROWS);
    (t.parentElement as HTMLElement).style.transform = "scale(0.5)";
    const body = t.tBodies[0] as HTMLTableSectionElement;
    const loaded = body.rows[1] as HTMLTableRowElement;
    const height = loaded.offsetHeight;
    const widths = [...loaded.cells].map((c) => c.offsetWidth);
    const bones = skeletonRow(t, loaded);
    loaded.replaceWith(bones);
    expect(bones.offsetHeight).toBeCloseTo(height, 0);
    [...bones.cells].forEach((c, i) => {
      expect(c.offsetWidth).toBeGreaterThanOrEqual((widths[i] ?? 0) - 1);
    });
  });

  it("keeps a body cell spanning two rows, and the next row's cell in its own column", async () => {
    await page.viewport(1280, 900);
    const t = table(
      "",
      '<tr><td rowspan="2" data-col="select">x</td><td>Frieren</td><td data-priority="mid">Fine</td><td data-col="num" data-priority="low">33.0</td><td data-col="actions">a</td></tr>' +
        "<tr><td>Mushishi</td><td>Fine</td><td>26.0</td><td>b</td></tr>",
    );
    (t.parentElement as HTMLElement).style.inlineSize = "50rem";
    const [first, second] = [...(t.tBodies[0]?.rows ?? [])] as HTMLTableRowElement[];
    const top = skeletonRow(t, first);
    const next = skeletonRow(t, second);
    expect(top.cells[0]?.rowSpan).toBe(2);
    expect([...next.cells].map((c) => [c.dataset["col"], c.dataset["priority"]])).toEqual([
      [undefined, undefined],
      [undefined, "mid"],
      ["num", "low"],
      ["actions", undefined],
    ]);
    second?.replaceWith(next);
    expect(getComputedStyle(next.cells[2] as Element).display).toBe("none");
  });

  // A stack's lines as the browser draws them: a child its style hides
  // draws none and joins the text either side, an out-of-flow child draws
  // none but splits it, and a display: contents child gives its own.
  const DRAWN_LINES = [
    [
      '<span>Fine</span><small style="display:none">a</small><small style="display:none">b</small>',
      1,
    ],
    ['<span>Fine</span><span style="position:absolute">x</span>', 1],
    ['<span style="display:contents"><span>Fine</span><small>2 of 3</small></span>', 2],
    ['Fine<small style="display:none">x</small> again', 1],
    ['Fine<span style="position:absolute">x</span>again', 2],
  ] as const;

  it.each(DRAWN_LINES)(
    "draws a bar per line a plain stack draws, at its loaded height: %s",
    (inner, lines) => {
      const t = table(
        "",
        `<tr><td data-col="select">x</td><td><div class="cp-cell-stack">${inner}</div></td><td data-priority="mid">Fine</td>` +
          '<td data-col="num" data-priority="low">1</td><td data-col="actions">a</td></tr>',
      );
      const loaded = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const height = loaded.getBoundingClientRect().height;
      const bones = skeletonRow(t, loaded);
      loaded.replaceWith(bones);
      expect(bones.cells[1]?.querySelectorAll(".cp-cell-stack > .cp-skeleton")).toHaveLength(lines);
      expect(bones.getBoundingClientRect().height).toBeCloseTo(height, 1);
    },
  );

  it("keeps a title cell's bars untrimmed when a third line its style hides leaves the loaded stack untrimmed", () => {
    const t = table(
      "",
      '<tr><td data-col="select">x</td><td><div class="cp-title-cell"><div class="cp-cell-stack"><a href="#t">Mushishi</a><small>TV, 2005</small>' +
        '<small style="display:none">26 episodes</small></div></div></td><td data-priority="mid">Fine</td>' +
        '<td data-col="num" data-priority="low">1</td><td data-col="actions">a</td></tr>',
    );
    const loaded = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
    const height = loaded.getBoundingClientRect().height;
    const bones = skeletonRow(t, loaded);
    loaded.replaceWith(bones);
    const stack = bones.cells[1]?.querySelector(".cp-cell-stack") as HTMLElement;
    expect([stack.childElementCount, stack.hasAttribute("data-cp-untrimmed")]).toEqual([2, true]);
    expect(bones.getBoundingClientRect().height).toBeCloseTo(height, 1);
  });

  // A stack or title cell its style hides, or its hidden attribute out of
  // the document, draws nothing, the lines under it included.
  const NO_BOX = [
    [
      '<div class="cp-cell-stack" style="display:none"><span>Fine</span><small>2 of 3</small></div>',
      true,
    ],
    [
      '<div class="cp-title-cell" style="display:none"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">Mushishi</a><small>TV</small></div></div>',
      true,
    ],
    ['<div class="cp-cell-stack" hidden><span>Fine</span><small>2 of 3</small></div>', false],
  ] as const;

  it.each(NO_BOX)(
    "draws no bar for a cell's stack or title cell that draws no box: %s",
    (inner, laidOut) => {
      const t = table(
        "",
        `<tr><td data-col="select">x</td><td>${inner}</td><td data-priority="mid">Fine</td>` +
          '<td data-col="num" data-priority="low">1</td><td data-col="actions">a</td></tr>',
      );
      const loaded = t.tBodies[0]?.rows[0] as HTMLTableRowElement;
      const height = loaded.getBoundingClientRect().height;
      const bones = skeletonRow(
        t,
        laidOut ? loaded : (loaded.cloneNode(true) as HTMLTableRowElement),
      );
      loaded.replaceWith(bones);
      expect(bones.cells[1]?.querySelectorAll(".cp-skeleton")).toHaveLength(0);
      if (laidOut) {
        expect(bones.getBoundingClientRect().height).toBeCloseTo(height, 1);
      }
    },
  );

  it("gives skeletonRows the rows skeletonRow gives one at a time, a cell spanning down included", () => {
    const t = table(
      "",
      ROWS.replace('<td data-col="select">', '<td data-col="select" rowspan="2">').replace(
        /(<tr>.*?<\/tr><tr>)<td data-col="select">.*?<\/td>/,
        "$1",
      ),
    );
    const rows = [...(t.tBodies[0]?.rows ?? [])];
    expect(rows[1]?.cells).toHaveLength(4);
    expect(skeletonRows(t, rows).map((r) => r.outerHTML)).toEqual(
      rows.map((r) => skeletonRow(t, r).outerHTML),
    );
  });

  it("lays out a body of 10,000 rows with a cell spanning down once for skeletonRows", () => {
    const n = 10_000;
    const plain = '<tr><td data-col="select">x</td><td>t</td><td>v</td><td>1</td><td>a</td></tr>';
    const t = document.createElement("table");
    t.className = "cp-table";
    // Static test markup, never caller text.
    t.setHTMLUnsafe(
      `${HEAD}<tbody>${plain.repeat(n / 2)}` +
        '<tr><td data-col="select" rowspan="3">x</td><td>t</td><td>v</td><td>1</td><td>a</td></tr>' +
        "<tr><td>t</td><td>v</td><td>1</td><td>a</td></tr>".repeat(2) +
        `${plain.repeat(n / 2 - 3)}</tbody>`,
    );
    const rows = [...(t.tBodies[0]?.rows ?? [])];
    expect(rows).toHaveLength(n);
    // Each row's cells are read a few times, never once per row above it.
    const limit = 4 * n;
    const cells = Object.getOwnPropertyDescriptor(HTMLTableRowElement.prototype, "cells");
    const read = cells?.get;
    if (cells === undefined || read === undefined) {
      throw new Error("no cells getter");
    }
    let reads = 0;
    Object.defineProperty(HTMLTableRowElement.prototype, "cells", {
      configurable: true,
      get(this: HTMLTableRowElement) {
        reads += 1;
        if (reads > limit) {
          throw new Error(`more than ${String(limit)} reads of a row's cells`);
        }
        return read.call(this) as HTMLCollectionOf<HTMLTableCellElement>;
      },
    });
    let bones: HTMLTableRowElement[];
    try {
      bones = skeletonRows(t, rows);
    } finally {
      Object.defineProperty(HTMLTableRowElement.prototype, "cells", cells);
    }
    expect(bones).toHaveLength(n);
    // The rows under the spanning cell start a column in.
    const under = bones[n / 2 + 1] as HTMLTableRowElement;
    expect([...under.cells].map((c) => c.dataset["col"] ?? "")).toEqual(["", "", "num", "actions"]);
  });

  it("takes the shapes from a given row out of the document", () => {
    const t = table("", "");
    const loaded = table("", ROWS).tBodies[0]?.rows[0] as HTMLTableRowElement;
    loaded.remove();
    const bones = skeletonRow(t, loaded);
    expect(bones.cells[1]?.querySelectorAll(".cp-title-cell > .cp-skeleton")).toHaveLength(1);
  });

  it("reads the row's shape from data-row when the table has no rows yet", () => {
    const loaded = heights(table("", ROWS))[0];
    for (const [attrs, height] of [
      ['data-row="media"', loaded],
      ['data-row="4rem"', 64],
    ] as const) {
      const t = table(attrs, "");
      const body = t.tBodies[0] as HTMLTableSectionElement;
      body.append(skeletonRow(t), skeletonRow(t));
      expect(heights(t)[0]).toBeCloseTo(height ?? 0, 1);
    }
  });
});

describe("a row's Grab in the actions cell", () => {
  afterEach(async () => {
    await page.viewport(1280, 720);
  });

  // The gallery's row: a worded Grab that confirms in place, then a ⋯.
  const row = (title: string) =>
    `<tr><td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select ${title}"></label></td>` +
    `<td><div class="cp-title-cell"><span class="cp-cover" aria-hidden="true"></span><div class="cp-cell-stack"><a href="#t">${title}</a><span class="cp-meta">TV, 2024, 24 episodes</span></div></div></td>` +
    '<td data-priority="mid"><span class="cp-chip">Not the best</span></td><td data-col="num" data-priority="low">33.0 GB</td>' +
    `<td data-col="actions"><div class="cp-toolbar"><button class="cp-button" data-size="sm" type="button" aria-label="Grab ${title}" data-cp-tip="Grab ${title}">` +
    '<span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span><span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>' +
    '<span class="cp-icon" data-cp-icon="check" data-part="done" aria-hidden="true"></span><span class="cp-roll">Grab</span></button>' +
    `<button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-label="More for ${title}"><span class="cp-icon" data-cp-icon="ellipsis" aria-hidden="true"></span></button></div></td></tr>`;

  /** A table in its panel, its first row titled `first`, whose first Grab
   *  is enhanced now; each press runs until its returned release is called.
   *  Two tables take two titles, so a press finds its own button. */
  const enhanced = (first: string) => {
    const t = build(
      `<div class="cp-panel" data-flush><table class="cp-table">${HEAD}<tbody>${row(first)}${row("Mushishi")}</tbody></table></div>`,
    ).querySelector("table") as HTMLTableElement;
    const grab = t.querySelector<HTMLButtonElement>("[data-cp-tip]") as HTMLButtonElement;
    let release: (() => void) | undefined;
    const c = enhanceConfirm(grab, {
      busy: "Grabbing…",
      done: "Grabbed",
      busyDelay: 0,
      busyMin: 0,
      hold: 50,
    });
    grab.addEventListener("click", () => {
      const gate = Promise.withResolvers<undefined>();
      release = () => {
        gate.resolve(undefined);
      };
      void c.run(() => gate.promise);
    });
    return { t, grab, release: () => release?.() };
  };

  const width = async (b: HTMLElement) => {
    // A transition a state change cancels rejects its finished promise.
    await Promise.all(b.getAnimations().map((a) => a.finished.catch(() => undefined)));
    return b.getBoundingClientRect().width;
  };
  const iconOnly = (b: HTMLElement) => {
    const cs = getComputedStyle(b);
    return (
      Number.parseFloat(getComputedStyle(b.querySelector(".cp-icon") as Element).inlineSize) +
      ["paddingInlineStart", "paddingInlineEnd", "borderInlineStartWidth", "borderInlineEndWidth"]
        .map((k) => Number.parseFloat(cs[k as "paddingInlineStart"]))
        .reduce((a, v) => a + v, 0)
    );
  };
  /** Where every other column, and the ⋯ beside Grab, sits in each row. */
  const others = (t: HTMLTableElement) =>
    [...t.querySelectorAll("tbody td:not([data-col='actions']), [aria-label^='More for']")].flatMap(
      (e) => {
        const r = e.getBoundingClientRect();
        return [r.left, r.width];
      },
    );
  /** The largest move of any edge from `still`. Gecko's auto table layout
   *  can settle a column one app unit (1/60px) off between states. */
  const moved = (t: HTMLTableElement, still: number[]) => {
    const now = others(t);
    expect(now).toHaveLength(still.length);
    return Math.max(...now.map((v, i) => Math.abs(v - (still[i] ?? Number.NaN))));
  };

  /** Presses `grab` and checks its width and the other columns while busy,
   *  done and back at rest. */
  const press = async ({ t, grab, release }: ReturnType<typeof enhanced>, rest: number) => {
    const still = others(t);
    await userEvent.click(grab);
    await vi.waitFor(() => {
      expect(grab.dataset["cpState"]).toBe("busy");
    });
    expect(await width(grab), "busy").toBeCloseTo(rest, 1);
    expect(moved(t, still), "busy").toBeLessThan(0.05);
    release();
    await vi.waitFor(() => {
      expect(grab.dataset["cpState"]).toBe("done");
    });
    expect(await width(grab), "done").toBeCloseTo(rest, 1);
    expect(moved(t, still), "done").toBeLessThan(0.05);
    await vi.waitFor(() => {
      expect(grab.hasAttribute("data-cp-state")).toBe(false);
    });
    expect(await width(grab), "rest").toBeCloseTo(rest, 1);
    expect(moved(t, still), "rest").toBeLessThan(0.05);
  };

  it.each([
    ["narrow, then widened", 390, 1280],
    ["wide, then narrowed", 1280, 390],
  ] as const)(
    "keeps Grab's width at rest and through a press, the other columns still, enhanced %s across 44rem",
    async (_, from, to) => {
      await page.viewport(from, 900);
      build('<span class="cp-button">Grab Grabbing… Grabbed Not the best 33.0 GB</span>');
      await vi.waitFor(() => {
        expect(document.fonts.status).toBe("loaded");
      });
      const early = enhanced("Delicious in Dungeon");
      await page.viewport(to, 900);
      const late = enhanced("Frieren");
      const rests: Record<number, number> = {};
      for (const at of [to, from, to]) {
        await page.viewport(at, 900);
        // A Grab enhanced on the other side of 44rem is as wide as one enhanced here.
        const rest = await width(late.grab);
        expect(await width(early.grab)).toBeCloseTo(rest, 1);
        rests[at] ??= rest;
        expect(rest, "back across 44rem").toBeCloseTo(rests[at] ?? 0, 1);
        await press(early, rest);
        await press(late, rest);
      }
      expect(rests[390]).toBeCloseTo(iconOnly(early.grab), 1);
      expect(rests[1280]).toBeGreaterThan((rests[390] ?? 0) + 40);
    },
  );
});
