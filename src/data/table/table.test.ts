import { ASYNC_TIMING } from "@cplieger/reactive/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { announce, installAnnouncer } from "../../feedback/announce/announce.js";
import { enhanceSelectAll } from "../../forms/checkbox/checkbox.js";
import { syncTable } from "./view.js";
import { DUR } from "../../foundations/motion/motion.js";
import { build, q, resolved, useSystemSheet } from "../../system/test-helpers/css.js";
import { HEAD } from "./test-helpers/markup.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";
import { enhanceBatchBar, enhanceRowDetail, enhanceSort, type BatchSelection } from "./table.js";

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

describe("enhanceSort", () => {
  it("leaves each header and its button named by the column's words, before and after a sort", async () => {
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    const named = async (): Promise<void> => {
      for (const [i, words] of ["Title", "Size"].entries()) {
        const header = table.querySelectorAll("th")[i]!;
        await expect.element(page.elementLocator(header)).toHaveAccessibleName(words);
        await expect
          .element(page.elementLocator(header.querySelector(".cp-sort")!))
          .toHaveAccessibleName(words);
      }
    };
    await named();
    await userEvent.click(table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1]!);
    expect(sorts(table)).toEqual([null, "ascending", null]);
    await named();
  });

  it("sorts numbers as numbers, turns the order on a second press, and keeps a detail row after its row", async () => {
    installAnnouncer({ signal: life.signal });
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    const size = table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1] as HTMLButtonElement;
    await userEvent.click(size);
    expect(ids(table)).toEqual(["c", "a", "a-why", "b"]);
    expect(sorts(table)).toEqual([null, "ascending", null]);
    await expect.poll(polite).toBe("Sorted by Size, ascending");
    await userEvent.click(size);
    expect(ids(table)).toEqual(["b", "a", "a-why", "c"]);
    expect(sorts(table)).toEqual([null, "descending", null]);
    await expect.poll(polite).toBe("Sorted by Size, descending");
  });

  it("glides each row the sort moved from where it showed, on translate alone", () => {
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    const rows = [...table.tBodies[0]!.rows];
    const before = rows.map((r) => r.getBoundingClientRect().top);
    table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1]!.click();
    expect(ids(table)).toEqual(["c", "a", "a-why", "b"]);
    for (const [i, r] of rows.entries()) {
      const glides = r.getAnimations();
      expect(glides, r.id).toHaveLength(1);
      const glide = glides[0] as Animation;
      expect((glide.effect as KeyframeEffect).getKeyframes().some((f) => "opacity" in f)).toBe(
        false,
      );
      glide.pause();
      expect(r.getBoundingClientRect().top).toBeCloseTo(before[i] ?? 0, 0);
    }
  });

  it("starts a second sort's glide from where each row is drawn mid-glide", () => {
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    const rows = [...table.tBodies[0]!.rows];
    const size = table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1]!;
    size.click();
    for (const a of rows.flatMap((r) => r.getAnimations())) {
      a.pause();
      a.currentTime = 100;
    }
    const drawn = rows.map((r) => r.getBoundingClientRect().top);
    size.click();
    expect(ids(table)).toEqual(["b", "a", "a-why", "c"]);
    for (const a of rows.flatMap((r) => r.getAnimations())) {
      a.pause();
      a.currentTime = 0;
    }
    expect(rows.map((r) => Math.round(r.getBoundingClientRect().top))).toEqual(
      drawn.map(Math.round),
    );
  });

  it("says only the last order of a held press on a header", async () => {
    installAnnouncer({ signal: life.signal });
    const table = sortable();
    enhanceSort(table, { signal: life.signal });
    const size = table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1] as HTMLButtonElement;
    // A held Enter on a button presses it at each key repeat, about 33ms.
    for (let i = 0; i < 3; i++) {
      size.click();
      await new Promise((r) => setTimeout(r, 33));
    }
    await new Promise((r) => setTimeout(r, 150));
    expect(polite()).toBe("Sorted by Size, ascending");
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
      words: { sorted: (c, o) => `${c} ${o === "ascending" ? "A to Z" : "Z to A"}` },
      signal: life.signal,
    });
    installAnnouncer({ signal: life.signal });
    await userEvent.click(table.querySelector(".cp-sort") as HTMLButtonElement);
    await expect.poll(polite).toBe("Title Z to A");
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
      '<tr id="why-a" data-part="detail"><td colspan="2"><div><p style="margin: 0">Same episode</p><p style="margin: 0">Other group</p></div></td></tr>' +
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
// Firefox 159 ships no interpolate-size, so a detail row and the batch bar
// show and hide there at once.
const glides = CSS.supports("interpolate-size: allow-keywords");
/** The properties `el`'s running CSS transitions move, in order, each at its length. */
const moving = (el: Element) =>
  el
    .getAnimations()
    .map(
      (a) => `${(a as CSSTransition).transitionProperty} ${String(a.effect?.getTiming().duration)}`,
    )
    .sort();
const ending = async (...els: Element[]) => {
  for (const a of els.flatMap((el) => el.getAnimations())) {
    a.finish();
  }
  await new Promise((r) => setTimeout(r, 0));
};

describe("enhanceRowDetail", () => {
  it("starts each detail row as its button says", () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    expect([row(table, "why-a").hidden, row(table, "why-b").hidden]).toEqual([true, false]);
  });

  it.runIf(glides)(
    "glides a detail open from nothing, its padding with it, and shut, the row drawn until it ends",
    async () => {
      const table = detailed();
      enhanceRowDetail(table, { signal: life.signal });
      const detail = row(table, "why-a");
      const box = detail.cells[0]?.firstElementChild as HTMLElement;
      opener(table, 0).click();
      expect([opener(table, 0).getAttribute("aria-expanded"), detail.hidden]).toEqual([
        "true",
        false,
      ]);
      const m = DUR.medium;
      expect(moving(box)).toEqual([`height ${m}`, `padding-bottom ${m}`, `padding-top ${m}`]);
      for (const a of box.getAnimations()) {
        a.pause();
        a.currentTime = m / 2;
      }
      const half = box.getBoundingClientRect().height;
      await ending(box);
      const full = box.getBoundingClientRect().height;
      const pad = getComputedStyle(box);
      expect([half > 0, half < full, pad.paddingTop, pad.paddingBottom]).toEqual([
        true,
        true,
        "16px",
        "20px",
      ]);
      opener(table, 0).click();
      expect([opener(table, 0).getAttribute("aria-expanded"), detail.hidden]).toEqual([
        "false",
        true,
      ]);
      expect([getComputedStyle(detail).display, moving(box)]).toEqual([
        "table-row",
        [`height ${m}`, `padding-bottom ${m}`, `padding-top ${m}`],
      ]);
      await ending(box, detail);
      expect(getComputedStyle(detail).display).toBe("none");
    },
  );

  it.runIf(glides)("draws a detail open at load, or moved by a sort, at once", () => {
    const table = detailed();
    opener(table, 0).setAttribute("aria-expanded", "true");
    enhanceRowDetail(table, { signal: life.signal });
    const detail = row(table, "why-a");
    const box = detail.cells[0]?.firstElementChild as HTMLElement;
    expect([detail.hidden, moving(box)]).toEqual([false, []]);
    table.tBodies[0]!.append(detail);
    expect(moving(box)).toEqual([]);
  });

  it.skipIf(glides)(
    "shows and hides a detail at once where the engine cannot glide a height",
    () => {
      const table = detailed();
      enhanceRowDetail(table, { signal: life.signal });
      const detail = row(table, "why-a");
      opener(table, 0).click();
      expect([detail.hidden, getComputedStyle(detail).display]).toEqual([false, "table-row"]);
      opener(table, 0).click();
      expect([detail.hidden, getComputedStyle(detail).display]).toEqual([true, "none"]);
    },
  );

  it("turns back from a shut begun to open, leaving the row open at its full height", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    const detail = row(table, "why-a");
    const box = detail.cells[0]?.firstElementChild as HTMLElement;
    opener(table, 0).click();
    await ending(box);
    const full = box.getBoundingClientRect().height;
    opener(table, 0).click();
    opener(table, 0).click();
    await ending(box, detail);
    expect([detail.hidden, opener(table, 0).getAttribute("aria-expanded")]).toEqual([
      false,
      "true",
    ]);
    expect(box.getBoundingClientRect().height).toBeCloseTo(full, 1);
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

  it("stops answering presses with its signal", async () => {
    const table = detailed();
    enhanceRowDetail(table, { signal: life.signal });
    life.abort();
    await userEvent.click(opener(table, 0));
    expect([row(table, "why-a").hidden, opener(table, 0).getAttribute("aria-expanded")]).toEqual([
      true,
      "false",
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

function batch(rows = 3, doc: Document = document): Bar {
  const box = doc.createElement("div");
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
  doc.body.append(box);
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
  it.runIf(glides)(
    "glides the bar in and out on its height and fade, drawn until it ends",
    async () => {
      document.documentElement.classList.add("cp");
      const b = batch();
      enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
      const m = DUR.medium;
      const glide = [`height ${m}`, `opacity ${m}`, `padding-bottom ${m}`, `padding-top ${m}`];
      b.boxes[0]!.click();
      expect([b.bar.hidden, moving(b.bar).filter((x) => !x.startsWith("display"))]).toEqual([
        false,
        glide,
      ]);
      await ending(b.bar);
      b.clear.click();
      expect([b.bar.hidden, getComputedStyle(b.bar).display]).toEqual([true, "flex"]);
      expect(moving(b.bar).filter((x) => !x.startsWith("display"))).toEqual(glide);
      await ending(b.bar);
      expect(getComputedStyle(b.bar).display).toBe("none");
    },
  );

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

  it("says only the last of counts 20ms apart, after another source's words", async () => {
    installAnnouncer({ signal: life.signal });
    const b = batch();
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    const region = document.querySelector('[aria-live="polite"]') as HTMLElement;
    const heard: string[] = [];
    const watch = new MutationObserver(() => {
      if (region.textContent !== "") {
        heard.push(region.textContent);
      }
    });
    watch.observe(region, { childList: true, characterData: true, subtree: true });
    b.boxes[0]?.click();
    await new Promise((done) => setTimeout(done, 20));
    announce("Export finished");
    b.boxes[1]?.click();
    await new Promise((done) => setTimeout(done, 250));
    watch.disconnect();
    expect(heard).toEqual(["Export finished. 2 selected"]);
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

  it("runs over a list's picked rows, clearing on Escape in that list only", async () => {
    const box = document.createElement("div");
    const row = (title: string) =>
      `<li><div class="cp-list-row"><label data-part="select"><input class="cp-checkbox" type="checkbox" aria-label="Select ${title}"></label>` +
      `<span class="cp-cell-stack"><a href="#t">${title}</a></span></div></li>`;
    // Static test markup, never caller text.
    box.setHTMLUnsafe(
      '<section class="cp-batchbar" aria-label="Selected entries" hidden><span class="cp-batch-count"></span>' +
        '<button type="button" data-batch-clear>Clear</button></section>' +
        `<ul class="cp-list" role="list" id="picked">${row("Frieren")}${row("Mushishi")}</ul>` +
        `<ul class="cp-list" role="list">${row("Monster")}</ul>`,
    );
    document.body.append(box);
    const boxes = [...box.querySelectorAll<HTMLInputElement>("#picked input")];
    const bar = box.querySelector(".cp-batchbar") as HTMLElement;
    enhanceBatchBar(bar, { boxes: () => boxes, signal: life.signal });
    await userEvent.click(boxes[1] as HTMLInputElement);
    expect(bar.querySelector(".cp-batch-count")?.textContent).toBe("1 selected");
    const [, , other] = [...box.querySelectorAll<HTMLAnchorElement>("a")] as HTMLAnchorElement[];
    (other as HTMLAnchorElement).focus();
    await userEvent.keyboard("{Escape}");
    expect((boxes[1] as HTMLInputElement).checked).toBe(true);
    (box.querySelector("#picked a") as HTMLAnchorElement).focus();
    await userEvent.keyboard("{Escape}");
    expect((boxes[1] as HTMLInputElement).checked).toBe(false);
    expect(document.activeElement).toBe(boxes[0]);
  });

  it("keeps a bulk action's words while its confirm runs, until sync", async () => {
    const b = batch();
    const bar = enhanceBatchBar(b.bar, { boxes: () => b.boxes, signal: life.signal });
    await userEvent.click(b.boxes[0] as HTMLInputElement);
    b.grab.setAttribute("data-async-status", "success");
    await userEvent.click(b.boxes[1] as HTMLInputElement);
    expect(b.grab.querySelector(".cp-roll")?.textContent).toBe("Grab 1");
    b.grab.removeAttribute("data-async-status");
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

  for (const holder of ["table", "list"] as const) {
    it(`keeps each control of a ${holder} that Shift+Tab reaches clear of the bar while it shows`, async () => {
      const rows = Array.from({ length: 16 }, (_, i) =>
        holder === "table"
          ? `<tr><td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Select ${String(i)}"></label></td><td><a href="#r${String(i)}">Row ${String(i)}</a></td><td data-col="actions"><button class="cp-button" data-size="sm" type="button">Grab</button></td></tr>`
          : `<li><div class="cp-list-row"><label data-part="select"><input class="cp-checkbox" type="checkbox" aria-label="Select ${String(i)}"></label><span class="cp-cell-stack"><a href="#r${String(i)}">Row ${String(i)}</a></span><span data-part="end"><button class="cp-button" data-size="sm" type="button">Grab</button></span></div></li>`,
      ).join("");
      const host = document.createElement("div");
      // Static test markup, never caller text.
      host.setHTMLUnsafe(
        '<section class="cp-batchbar" aria-label="Selected entries" hidden><span class="cp-batch-count"></span>' +
          '<button class="cp-button" data-size="sm" type="button" data-batch-clear>Clear</button></section>' +
          (holder === "table"
            ? `<div class="cp-panel" data-flush><table class="cp-table"><tbody>${rows}</tbody></table></div>`
            : `<ul class="cp-list" role="list">${rows}</ul>`) +
          '<div style="block-size: 150vh"></div><button type="button" id="past">Past</button>',
      );
      document.body.append(host);
      const bar = host.querySelector<HTMLElement>(".cp-batchbar")!;
      const boxes = [...host.querySelectorAll<HTMLInputElement>("input")];
      enhanceBatchBar(bar, { boxes: () => boxes, signal: life.signal });
      boxes[0]!.click();
      await Promise.all(bar.getAnimations().map((a) => a.finished));
      const past = host.querySelector<HTMLButtonElement>("#past")!;
      past.focus();
      const seen: string[] = [];
      for (let i = 0; i < 48; i++) {
        await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
        const at = document.activeElement;
        if (!(at instanceof HTMLElement) || bar.contains(at) || !host.contains(at)) {
          break;
        }
        await new Promise((done) => requestAnimationFrame(done));
        const top = at.getBoundingClientRect().top;
        const under = bar.getBoundingClientRect().bottom;
        if (top < under - 0.5) {
          seen.push(
            `${at.textContent || (at.getAttribute("aria-label") ?? "")} ${String(top)} < ${String(under)}`,
          );
        }
      }
      expect(seen).toEqual([]);
    });
  }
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
    const runs: Promise<unknown>[] = [];
    const c = enhanceConfirm(grab, { busy: "Grabbing…", done: "Grabbed" });
    grab.addEventListener("click", () => {
      const gate = Promise.withResolvers<undefined>();
      release = () => {
        gate.resolve(undefined);
      };
      runs.push(c.run(() => gate.promise));
    });
    return { t, grab, release: () => release?.(), runs };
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
  const press = async ({ t, grab, release, runs }: ReturnType<typeof enhanced>, rest: number) => {
    const still = others(t);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await userEvent.click(grab);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyDelay);
      expect(grab.getAttribute("data-async-status")).toBe("busy");
      expect(await width(grab), "busy").toBeCloseTo(rest, 1);
      expect(moved(t, still), "busy").toBeLessThan(0.05);
      release();
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.busyMin);
      expect(grab.getAttribute("data-async-status")).toBe("success");
      expect(await width(grab), "done").toBeCloseTo(rest, 1);
      expect(moved(t, still), "done").toBeLessThan(0.05);
      await vi.advanceTimersByTimeAsync(ASYNC_TIMING.successHold);
      expect(grab.hasAttribute("data-async-status")).toBe(false);
      await Promise.all(runs.splice(0));
    } finally {
      vi.useRealTimers();
    }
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
      const words = "Grab Grabbing… Grabbed Not the best 33.0 GB";
      const probe = q(build(`<span class="cp-button">${words}</span>`), ".cp-button");
      // A face loads only once text asks for it, and nothing is laid out
      // yet, so the set reads loaded before any load starts.
      await document.fonts.load(getComputedStyle(probe).font, words);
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

describe("a table row's fill", () => {
  useSystemSheet({ still: true });

  const CLEAR = "rgba(0, 0, 0, 0)";
  const table = (cells: string, attrs = "", before = ""): HTMLElement =>
    build(
      `${before}<div class="app"><table class="cp-table"><tbody><tr${attrs}>${cells}</tr></tbody></table></div>`,
    );
  const fills = (el: HTMLElement): string[] =>
    [...el.querySelectorAll(".app > table > tbody > tr > *")].map(
      (c) => getComputedStyle(c).backgroundColor,
    );
  const PICK =
    '<td data-col="select"><label><input type="checkbox" aria-label="Pick"></label></td>';

  it("fills a row a keyboard is in and lifts its plain buttons, over a later rule a type short", async () => {
    const el = table(
      '<th scope="row">Frieren</th><td><button class="cp-button" type="button">Grab</button></td><td><button class="cp-button" type="button">Skip</button></td>',
      "",
      "<style>.app .cp-table tr .cp-button:not([data-variant]) { background: red; }</style>",
    );
    const grab = q(el, "td:nth-child(2) > button");
    const skip = q(el, "td:nth-child(3) > button");
    expect(fills(el)).toEqual([CLEAR, CLEAR, CLEAR]);
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(grab);
    const fill = resolved("var(--cp-wash-hover)");
    expect(fills(el)).toEqual([fill, fill, fill]);
    expect(getComputedStyle(skip).backgroundColor).toBe(resolved("var(--cp-surface-raised)"));
  });

  it("fills a selected row in the selection's colour, its buttons at rest", () => {
    const el = table(
      `${PICK}<td>Frieren</td><td><button class="cp-button" type="button">Grab</button></td>`,
    );
    q(el, "input").click();
    const selected = resolved("var(--cp-selected)");
    expect(fills(el)).toEqual([selected, selected, selected]);
    expect(getComputedStyle(q(el, ".cp-button")).backgroundColor).toBe(
      resolved("var(--cp-fill-edged)"),
    );
  });

  it("keeps an app's cell colour at rest, gives way to the selection, and returns after it", () => {
    const el = table(
      `${PICK}<td class="overdue">Frieren</td>`,
      "",
      "<style>.overdue { background: gold linear-gradient(transparent, transparent); }</style>",
    );
    const cell = q(el, ".overdue");
    const gold = resolved("gold");
    expect(getComputedStyle(cell).backgroundColor).toBe(gold);
    expect(getComputedStyle(cell).backgroundImage).not.toBe("none");
    q(el, "input").click();
    expect(getComputedStyle(cell).backgroundColor).toBe(resolved("var(--cp-selected)"));
    q(el, "input").click();
    expect(getComputedStyle(cell).backgroundColor).toBe(gold);
  });

  it("lets a selected row's fill win over an app rule on its cells", () => {
    const el = table(
      `${PICK}<td class="overdue">Frieren</td>`,
      "",
      "<style>.cp-table .overdue { background: gold; }</style>",
    );
    expect(getComputedStyle(q(el, ".overdue")).backgroundColor).toBe(resolved("gold"));
    q(el, "input").click();
    expect(getComputedStyle(q(el, ".overdue")).backgroundColor).toBe(
      resolved("var(--cp-selected)"),
    );
  });

  it("lifts a one-action row's plain button under the mouse, in the body and the foot", async () => {
    const el = build(
      '<table class="cp-table"><tbody><tr data-cp-row-action><td>Frieren</td><td><button class="cp-button" type="button" data-cp-stretch>Open</button></td></tr></tbody>' +
        '<tfoot><tr data-cp-row-action><td>Install</td><td><button class="cp-button" type="button" data-cp-stretch>Install</button></td></tr></tfoot></table>',
    );
    const raised = resolved("var(--cp-surface-raised)");
    const body = q(el, "tbody .cp-button");
    await userEvent.hover(body);
    const fill = resolved("var(--cp-wash-hover)");
    expect(
      [...el.querySelectorAll("tbody td")].map((c) => getComputedStyle(c).backgroundColor),
    ).toEqual([fill, fill]);
    expect(getComputedStyle(body).backgroundColor).toBe(raised);
    await userEvent.hover(q(el, "tfoot .cp-button"));
    expect(getComputedStyle(q(el, "tfoot .cp-button")).backgroundColor).toBe(raised);
  });

  it("leaves a table inside a selected row's cell clear", () => {
    const el = table(
      `${PICK}<td><table class="cp-table"><tbody><tr><td>Inner</td></tr></tbody></table></td>`,
    );
    q(el, "input").click();
    expect(getComputedStyle(q(el, "table table td")).backgroundColor).toBe(CLEAR);
  });
});

describe("a table's lines and columns", () => {
  useSystemSheet({ still: true });

  const lines = (cells: Iterable<Element>): string[] =>
    [...cells].map((c) => getComputedStyle(c).borderBottomWidth);

  it("keeps the head's line under an empty corner cell, in a plain table and a chart's table view", () => {
    const el = build(
      '<table class="cp-table"><thead><tr><td></td><th scope="col">Size</th></tr></thead>' +
        '<tbody><tr><th scope="row">Frieren</th><td>31 GB</td></tr></tbody></table><div class="view"></div>',
    );
    syncTable(
      q(el, ".view"),
      {
        corner: "",
        columns: [{ text: "Episodes", num: true }],
        rows: [{ key: "a", head: ["Frieren"], cells: [{ parts: ["28"], num: true }] }],
        after: "",
      },
      { label: "t" },
      false,
    );
    const tables = [...el.querySelectorAll("table")];
    expect(tables).toHaveLength(2);
    for (const table of tables) {
      const head = table.tHead?.rows[0] as HTMLTableRowElement;
      expect(head.cells[0]?.localName).toBe("td");
      expect(lines(head.cells)).toEqual(["1px", "1px"]);
      expect(lines(table.tBodies[0]?.rows[0]?.cells ?? [])).toEqual(["0px", "0px"]);
    }
  });

  it("draws a line between bodies and above a foot, and none under the last row shown", () => {
    const el = build(
      '<table class="cp-table"><tbody><tr><td>Frieren</td></tr><tr><td>Mushishi</td></tr></tbody>' +
        "<tbody><tr><td>Bocchi</td></tr></tbody><tfoot><tr><td>Total</td></tr></tfoot></table>" +
        '<table class="cp-table"><tbody><tr><td>Frieren</td></tr><tr data-part="detail" hidden><td>Why</td></tr></tbody><tbody></tbody></table>' +
        '<table class="cp-table"><tbody><tr><td>Frieren</td></tr></tbody><tbody>\n</tbody></table>' +
        '<table class="cp-table"><tbody><tr><td>Frieren</td></tr></tbody><tbody><tr hidden><td>Gone</td></tr></tbody></table>',
    );
    const [first, ...rest] = [...el.querySelectorAll("table")];
    expect(lines(first?.querySelectorAll("td") ?? [])).toEqual(["1px", "1px", "1px", "0px"]);
    expect(rest.map((table) => lines(table.querySelectorAll("td"))[0])).toEqual([
      "0px",
      "0px",
      "0px",
    ]);
  });

  it("hugs a number, select, actions, expand and bar column to its widest cell at any table width", () => {
    const cells =
      '<td data-col="expand"><button class="cp-button" data-variant="quiet" data-size="sm" type="button" aria-expanded="false" aria-label="Why"><span class="cp-icon"></span></button></td>' +
      '<td data-col="select"><label><input class="cp-checkbox" type="checkbox" aria-label="Pick"></label></td>' +
      "<td>Frieren</td>" +
      '<td data-col="num">31.4 GB</td>' +
      '<td data-bar>12<span data-part="bar"></span></td>' +
      '<td data-col="actions"><div class="cp-toolbar"><button class="cp-button" data-size="sm" type="button">Grab</button></div></td>';
    const widths = (rem: number): number[] => {
      const el = build(
        `<table class="cp-table" style="inline-size: ${String(rem)}rem"><tbody><tr>${cells}</tr></tbody></table>`,
      );
      const out = [...el.querySelectorAll("td")].map((c) => c.getBoundingClientRect().width);
      el.remove();
      return out;
    };
    const [narrow, wide] = [widths(40), widths(80)];
    for (const k of [0, 1, 3, 4, 5]) {
      expect(wide[k], String(k)).toBeCloseTo(narrow[k] ?? 0, 0);
    }
    expect((wide[2] ?? 0) - (narrow[2] ?? 0)).toBeCloseTo(40 * 16, 0);
  });

  it("leads a title cell with an icon or an avatar at a list row's sizes", () => {
    const el = build(
      '<ul class="cp-list"><li><div class="cp-list-row"><span class="cp-icon"></span><span class="cp-avatar" data-size="sm">K</span><span class="cp-cell-stack">Frieren</span></div></li></ul>' +
        '<table class="cp-table"><tbody><tr><td><div class="cp-title-cell"><span class="cp-icon"></span><span class="cp-avatar" data-size="sm">K</span><div class="cp-cell-stack"><a href="#f">Frieren</a></div></div></td></tr></tbody></table>',
    );
    const [inRow, inCell] = [".cp-list-row", ".cp-title-cell"].map((at) => {
      const icon = getComputedStyle(q(el, `${at} > .cp-icon`));
      const avatar = q(el, `${at} > .cp-avatar`).getBoundingClientRect();
      return [icon.color, avatar.width, avatar.height];
    });
    expect(inCell).toEqual(inRow);
  });
});

describe("a worded row action in a narrow table", () => {
  const ICON = '<span class="cp-icon" data-cp-icon="download" aria-hidden="true"></span>';
  const BUSY =
    '<span class="cp-icon" data-cp-icon="spinner-arc" data-part="busy" aria-hidden="true"></span>';
  const HIDDEN = '<span class="cp-icon" data-cp-icon="download" aria-hidden="true" hidden></span>';
  const WORDS = '<span class="cp-roll">Grab</span>';
  const words = (inner: string, label = ' aria-label="Grab"') =>
    q(
      build(
        `<div class="cp-panel" data-flush style="inline-size: 30rem"><table class="cp-table"><tbody><tr><td>Frieren</td>` +
          `<td data-col="actions"><button class="cp-button" type="button"${label}>${inner}</button></td></tr></tbody></table></div>`,
      ),
      ".cp-roll",
    );

  it.each([
    ["after its icon", ICON + WORDS, true],
    ["before its icon", WORDS + ICON, true],
    ["beside a busy part and its icon", BUSY + WORDS + ICON, true],
    ["beside a busy part only", BUSY + WORDS, false],
    ["beside a hidden icon only", HIDDEN + WORDS, false],
  ] as const)("drops the words only beside a shown icon: words %s", (_name, inner, dropped) => {
    expect(getComputedStyle(words(inner)).display === "none").toBe(dropped);
  });

  it("keeps the words of a button with no name besides them", () => {
    expect(getComputedStyle(words(ICON + WORDS, "")).display).not.toBe("none");
  });

  it("shows the words again when the last icon goes, and hides them when one comes back", () => {
    const roll = words(WORDS + ICON);
    const icon = q(roll.parentElement as HTMLElement, ".cp-icon");
    icon.remove();
    expect(getComputedStyle(roll).display).not.toBe("none");
    roll.before(icon);
    expect(getComputedStyle(roll).display).toBe("none");
  });
});

describe("the table's enhancements in a second document", () => {
  it("sorts by a header's button", () => {
    const { doc } = frame();
    const table = copyInto(doc, sortable());
    enhanceSort(table, { signal: life.signal });
    table.querySelectorAll<HTMLButtonElement>(".cp-sort")[1]?.click();
    expect(ids(table)).toEqual(["c", "a", "a-why", "b"]);
    expect(sorts(table)).toEqual([null, "ascending", null]);
  });

  it("opens a detail row from its button", () => {
    const { doc } = frame();
    const table = copyInto(doc, detailed());
    enhanceRowDetail(table, { signal: life.signal });
    opener(table, 0).click();
    expect(opener(table, 0).getAttribute("aria-expanded")).toBe("true");
    expect(row(table, "why-a").hidden).toBe(false);
  });

  it("shows the bar once a row is selected", () => {
    const { doc } = frame();
    const b = batch(3, doc);
    enhanceBatchBar(b.bar, { boxes: () => b.boxes, all: b.all, signal: life.signal });
    b.boxes[0]?.click();
    expect(b.bar.hidden).toBe(false);
    expect(b.count.textContent).toBe("1 selected");
  });
});
