import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

import { sameValueWrites } from "../../core/test-helpers/writes.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { enhanceCombobox, type Combobox, type ComboboxOptions } from "./combobox.js";
import { frame } from "../../core/test-helpers/frame.js";
import { imeKey } from "../../core/ime/test-helpers/sequence.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

const WORDS = ["Frieren", "Fruits Basket", "Mushishi", "Monster"];

function combo(
  options: Partial<ComboboxOptions> = {},
  doc: Document = document,
): {
  input: HTMLInputElement;
  list: HTMLElement;
  accepted: string[];
  texts: string[];
  form: HTMLFormElement;
  submits: () => number;
  handle: Combobox;
} {
  const form = doc.createElement("form");
  let submits = 0;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submits += 1;
  });
  const input = doc.createElement("input");
  input.setAttribute("aria-label", "Jump to an entry");
  const list = doc.createElement("ul");
  list.id = "entries";
  list.className = "cp-popover cp-listbox";
  for (const w of WORDS) {
    const li = doc.createElement("li");
    li.className = "cp-list-row";
    li.setAttribute("role", "option");
    li.textContent = w;
    list.append(li);
  }
  form.append(input, list);
  doc.body.append(form);
  const accepted: string[] = [];
  const texts: string[] = [];
  const handle = enhanceCombobox(input, list, {
    onQuery: (text) => {
      for (const li of list.querySelectorAll<HTMLElement>("li")) {
        li.hidden = text !== "" && !li.textContent.toLowerCase().startsWith(text.toLowerCase());
      }
    },
    onAccept: (o) => accepted.push(o.textContent),
    signal: life.signal,
    ...options,
  });
  return { input, list, accepted, texts, form, submits: () => submits, handle };
}

/** A filtered combobox over options with these words, the first active on typing. */
function rows(items: readonly string[]): { input: HTMLInputElement; list: HTMLElement } {
  const input = document.createElement("input");
  input.setAttribute("aria-label", "Find an item");
  const list = document.createElement("ul");
  list.className = "cp-popover cp-listbox";
  for (const w of items) {
    const li = document.createElement("li");
    li.className = "cp-list-row";
    li.setAttribute("role", "option");
    li.textContent = w;
    list.append(li);
  }
  document.body.append(input, list);
  enhanceCombobox(input, list, {
    filter: true,
    autoActivate: true,
    onAccept: () => undefined,
    signal: life.signal,
  });
  return { input, list };
}

const words = (list: HTMLElement): string[] =>
  [...list.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.textContent);
const shownWords = (list: HTMLElement): string[] =>
  [...list.querySelectorAll<HTMLElement>('[role="option"]')]
    .filter((o) => o.closest("[hidden]") === null)
    .map((o) => o.textContent);

const open = (list: HTMLElement) => list.matches(":popover-open");
const active = (input: HTMLInputElement) =>
  document.getElementById(input.getAttribute("aria-activedescendant") ?? "")?.textContent ?? null;

describe("enhanceCombobox", () => {
  it("writes the combobox pattern's roles and states on the field", () => {
    const { input, list } = combo();
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-autocomplete")).toBe("list");
    expect(input.getAttribute("aria-controls")).toBe("entries");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(list.getAttribute("role")).toBe("listbox");
  });

  it("adds its listbox to the ids the field already controls, and takes only that one out at the end", () => {
    const own = new AbortController();
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Jump to an entry");
    input.setAttribute("aria-controls", "results");
    const list = document.createElement("ul");
    list.id = "entries";
    list.className = "cp-popover cp-listbox";
    document.body.append(input, list);
    enhanceCombobox(input, list, {
      onQuery: () => undefined,
      onAccept: () => undefined,
      signal: own.signal,
    });
    expect(input.getAttribute("aria-controls")).toBe("results entries");
    own.abort();
    expect(input.getAttribute("aria-controls")).toBe("results");
  });

  it("shows the options typing leaves, and closes when none is left", async () => {
    const { input, list } = combo();
    input.focus();
    await userEvent.keyboard("Fr");
    expect(open(list)).toBe(true);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect([...list.querySelectorAll("li:not([hidden])")].map((l) => l.textContent)).toEqual([
      "Frieren",
      "Fruits Basket",
    ]);
    expect(active(input)).toBeNull();
    await userEvent.keyboard("x");
    expect(open(list)).toBe(false);
  });

  it("rewrites no option's or field's state to the value it held as keys filter and move", async () => {
    const { input, form } = combo({ filter: true, onQuery: () => undefined });
    input.focus();
    await userEvent.keyboard("F");
    const writes = await sameValueWrites(form, () =>
      userEvent.keyboard("r{ArrowDown}{ArrowDown}{Escape}"),
    );
    expect(writes).toEqual([]);
  });

  it("moves the active option with the arrows, wrapping, while focus stays in the field", async () => {
    const { input, list } = combo();
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect([open(list), active(input)]).toEqual([true, "Frieren"]);
    await userEvent.keyboard("{ArrowUp}");
    expect(active(input)).toBe("Monster");
    await userEvent.keyboard("{ArrowDown}");
    expect(active(input)).toBe("Frieren");
    expect(document.activeElement).toBe(input);
    const selected = [...list.querySelectorAll('[aria-selected="true"]')];
    expect(selected.map((s) => s.textContent)).toEqual(["Frieren"]);
  });

  it("opens with nothing active on Alt+ArrowDown, and closes keeping the text on Alt+ArrowUp", async () => {
    const { input, list } = combo();
    input.focus();
    await userEvent.keyboard("M{Alt>}{ArrowUp}{/Alt}");
    expect([open(list), input.value]).toEqual([false, "M"]);
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect([open(list), active(input)]).toEqual([true, null]);
  });

  it("accepts the active option on Enter without submitting the form, and closes", async () => {
    const { input, list, accepted, submits } = combo();
    input.focus();
    await userEvent.keyboard("Mu{ArrowDown}{Enter}");
    expect(accepted).toEqual(["Mushishi"]);
    expect(open(list)).toBe(false);
    expect(submits()).toBe(0);
  });

  it("accepts on Enter only an option the list still offers, once its rows are replaced or hidden", async () => {
    const texts: string[] = [];
    const { input, list, accepted, submits, handle } = combo({ onText: (t) => texts.push(t) });
    const row = (text: string): HTMLLIElement => {
      const li = document.createElement("li");
      li.className = "cp-list-row";
      li.setAttribute("role", "option");
      li.textContent = text;
      return li;
    };
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    list.replaceChildren(row("Mononoke"), row("Mushishi"));
    await userEvent.keyboard("{Enter}");
    expect([accepted, texts, submits(), active(input)]).toEqual([[], [], 0, null]);
    await userEvent.keyboard("{ArrowDown}");
    (list.firstElementChild as HTMLElement).hidden = true;
    await userEvent.keyboard("{Enter}");
    expect([accepted, texts, submits(), active(input)]).toEqual([[], [], 0, null]);
    handle.refresh();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(accepted).toEqual(["Mononoke"]);
  });

  it("checks on Enter only an option the list still offers, with multiple", async () => {
    const { input, list, accepted, submits } = combo({ multiple: true });
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    const old = list.firstElementChild as HTMLElement;
    list.replaceChildren(...[...list.children].slice(1));
    await userEvent.keyboard("{Enter}");
    expect([accepted, old.getAttribute("aria-selected"), submits(), active(input)]).toEqual([
      [],
      null,
      0,
      null,
    ]);
  });

  it("leaves an input method's Enter and Escape to it, in WebKit's order too", async () => {
    const { input, list, accepted } = combo();
    input.focus();
    await userEvent.keyboard("Mu{ArrowDown}");
    const keys = ["Enter", "Escape"].map((key) => imeKey(input, key).defaultPrevented);
    expect([keys, accepted, open(list), active(input)]).toEqual([
      [false, false],
      [],
      true,
      "Mushishi",
    ]);
  });

  it("gives Enter with no active option to onText, or else to the form", async () => {
    const texts: string[] = [];
    const a = combo({ onText: (t) => texts.push(t) });
    a.input.focus();
    await userEvent.keyboard("Fr{Enter}");
    expect([texts, a.submits(), a.accepted]).toEqual([["Fr"], 0, []]);
    document.body.replaceChildren();
    const b = combo();
    b.input.focus();
    await userEvent.keyboard("Fr{Enter}");
    expect(b.submits()).toBe(1);
  });

  it("makes the first option active as typing changes them, with autoActivate", async () => {
    const { input } = combo({ autoActivate: true });
    input.focus();
    await userEvent.keyboard("Mo");
    expect(active(input)).toBe("Monster");
  });

  it("makes the first option active only for the text autoActivate's test passes", async () => {
    const { input } = combo({ autoActivate: (t) => t.length > 1 });
    input.focus();
    await userEvent.keyboard("M");
    expect(active(input)).toBe(null);
    await userEvent.keyboard("o");
    expect(active(input)).toBe("Monster");
  });

  it("accepts an option on a press and keeps focus in the field", async () => {
    const { input, list, accepted } = combo();
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.click(list.querySelectorAll("li")[2] as HTMLElement);
    expect(accepted).toEqual(["Mushishi"]);
    expect(document.activeElement).toBe(input);
  });

  it("closes on Escape keeping the text, then clears the text on a second Escape, and leaves an empty field's Escape alone", async () => {
    const { input, list } = combo();
    input.focus();
    await userEvent.keyboard("Fr");
    const escape = () => {
      const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      input.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(escape()).toBe(true);
    expect([open(list), input.value]).toEqual([false, "Fr"]);
    expect(escape()).toBe(true);
    expect(input.value).toBe("");
    expect(escape()).toBe(false);
  });

  it("closes as focus leaves the field and its list", async () => {
    const { input, list } = combo();
    const other = document.createElement("button");
    document.body.append(other);
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    other.focus();
    expect(open(list)).toBe(false);
  });

  it("skips hidden and unavailable options", async () => {
    const { input, list } = combo();
    (list.children[0] as HTMLElement).setAttribute("aria-disabled", "true");
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(active(input)).toBe("Fruits Basket");
  });

  it("reaches and accepts an option that ends with a word, as any other", async () => {
    const { input, accepted } = combo();
    const word = document.createElement("small");
    word.textContent = "Dormant";
    (document.querySelectorAll("li")[1] as HTMLElement).append(word);
    input.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(active(input)).toBe("Fruits BasketDormant");
    await userEvent.keyboard("{Enter}");
    expect(accepted).toEqual(["Fruits BasketDormant"]);
  });

  it("reports the text once typing pauses, once for a burst", async () => {
    const settled: string[] = [];
    const { input } = combo({ onSettle: (t) => settled.push(t), settle: 40 });
    input.focus();
    // A burst in one task, so the test does not depend on how fast keys arrive.
    for (const text of ["M", "Mo", "Mon"]) {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    expect(settled).toEqual([]);
    await expect.poll(() => settled).toEqual(["Mon"]);
  });

  it("keeps an inline list in place with its best match active, and leaves Escape to its holder", async () => {
    const { input, list, form } = combo({ inline: true, autoActivate: true });
    let escapes = 0;
    form.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        escapes += 1;
      }
    });
    expect(list.hasAttribute("popover")).toBe(false);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    input.focus();
    await userEvent.keyboard("M");
    expect(active(input)).toBe("Mushishi");
    await userEvent.keyboard("{Escape}");
    expect(escapes).toBe(1);
    expect(input.value).toBe("M");
    input.blur();
    expect(input.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows its no-match line in the popup while typed text matches none, and closes for an empty field", async () => {
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Jump to an entry");
    const popup = document.createElement("div");
    popup.className = "cp-popover cp-listbox";
    const list = document.createElement("ul");
    list.id = "entries";
    const option = document.createElement("li");
    option.className = "cp-list-row";
    option.setAttribute("role", "option");
    option.textContent = "Frieren";
    list.append(option);
    const empty = document.createElement("p");
    empty.textContent = "No entry matches";
    empty.hidden = true;
    popup.append(list, empty);
    document.body.append(input, popup);
    enhanceCombobox(input, list, {
      popup,
      empty,
      onQuery: (text) => {
        option.hidden = text === "" || !"frieren".startsWith(text.toLowerCase());
      },
      onAccept: () => undefined,
      signal: life.signal,
    });
    expect([popup.popover, list.hasAttribute("popover")]).toEqual(["manual", false]);
    input.focus();
    await userEvent.keyboard("Fz");
    expect([open(popup), empty.hidden, option.hidden]).toEqual([true, false, true]);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(active(input)).toBeNull();
    await userEvent.click(empty);
    expect([document.activeElement, open(popup)]).toEqual([input, true]);
    await userEvent.keyboard("{Backspace}");
    expect([open(popup), empty.hidden]).toEqual([true, true]);
    await userEvent.keyboard("{Backspace}");
    expect([open(popup), empty.hidden]).toEqual([false, true]);
    await userEvent.keyboard("q");
    expect(open(popup)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect([open(popup), input.value]).toEqual([false, "q"]);
    await userEvent.keyboard("{Escape}");
    expect([open(popup), input.value, empty.hidden]).toEqual([false, "", true]);
  });

  it("filters its options by the words inside them, without case, with filter", async () => {
    const { input, list } = combo({ filter: true, onQuery: () => undefined });
    input.focus();
    await userEvent.keyboard("SHI");
    const shown = [...list.querySelectorAll<HTMLElement>("li")].filter((o) => !o.hidden);
    expect(shown.map((o) => o.textContent)).toEqual(["Mushishi"]);
  });

  it("filters by the words a function reads from each option", async () => {
    const { input, list } = combo({
      filter: (o) => (o.textContent.startsWith("M") ? "manga" : o.textContent),
      onQuery: () => undefined,
    });
    input.focus();
    await userEvent.keyboard("manga");
    const shown = [...list.querySelectorAll<HTMLElement>("li")].filter((o) => !o.hidden);
    expect(shown.map((o) => o.textContent)).toEqual(["Mushishi", "Monster"]);
  });

  it("puts the options that start with the text first, then a later word's, with filter", async () => {
    const { input, list } = rows(["Handbag", "Old bag", "Bag of holding", "Baggage", "Garbage"]);
    input.focus();
    await userEvent.keyboard("bag");
    expect(shownWords(list)).toEqual([
      "Bag of holding",
      "Baggage",
      "Old bag",
      "Handbag",
      "Garbage",
    ]);
    expect(active(input)).toBe("Bag of holding");
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}");
    expect(words(list)).toEqual(["Handbag", "Old bag", "Bag of holding", "Baggage", "Garbage"]);
  });

  it("orders each group's options alone and keeps its other children in place", async () => {
    const { input, list } = rows([]);
    // Static test markup, never caller text.
    list.setHTMLUnsafe(
      '<li role="group" aria-label="Shelf"><span>Shelf</span>' +
        '<div role="option">Old bag</div><div role="option">Bag</div></li>' +
        '<li role="group" aria-label="Kitchen"><div role="option">Bagel</div></li>',
    );
    input.focus();
    await userEvent.keyboard("bag");
    expect(shownWords(list)).toEqual(["Bag", "Old bag", "Bagel"]);
    expect(list.querySelector("[role=group]")?.firstElementChild?.textContent).toBe("Shelf");
  });

  it("puts a row added while the order is changed after the row it follows", async () => {
    const { input, list } = rows(["Handbag", "Old bag", "Bag of holding"]);
    input.focus();
    await userEvent.keyboard("bag");
    const added = list.querySelector("li")?.cloneNode() as HTMLElement;
    added.textContent = "Bags";
    // In the order the text gave: Bag of holding, Old bag, Handbag.
    list.children[0]?.after(added);
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}");
    expect(words(list)).toEqual(["Handbag", "Old bag", "Bag of holding", "Bags"]);
  });

  it("puts the list's own order back when its signal aborts", async () => {
    const { input, list } = rows(["Handbag", "Bag of holding"]);
    input.focus();
    await userEvent.keyboard("bag");
    expect(words(list)).toEqual(["Bag of holding", "Handbag"]);
    life.abort();
    expect(words(list)).toEqual(["Handbag", "Bag of holding"]);
  });

  it("marks the option the keys reach data-cp-active, and only that one", async () => {
    const { input, list } = combo();
    input.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    const marked = [...list.querySelectorAll("[data-cp-active]")].map((o) => o.textContent);
    expect(marked).toEqual(["Fruits Basket"]);
    expect(active(input)).toBe("Fruits Basket");
    await userEvent.keyboard("{Escape}");
    expect(list.querySelector("[data-cp-active]")).toBeNull();
  });

  it("moves to the last option on ArrowUp with none active, as on ArrowDown to the first", async () => {
    const { input } = combo();
    input.focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(active(input)).toBeNull();
    await userEvent.keyboard("{ArrowUp}");
    expect(active(input)).toBe("Monster");
  });

  it("checks and unchecks the active option with multiple, by Enter or a press, keeping the popup and never submitting", async () => {
    const { input, list, accepted, submits } = combo({ multiple: true });
    expect(list.getAttribute("aria-multiselectable")).toBe("true");
    input.focus();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    const checked = () =>
      [...list.querySelectorAll('[aria-selected="true"]')].map((o) => o.textContent);
    expect([checked(), open(list), submits()]).toEqual([["Frieren"], true, 0]);
    await userEvent.keyboard("{ArrowDown}");
    expect(checked()).toEqual(["Frieren"]);
    await userEvent.click(list.children[3] as HTMLElement);
    expect([checked(), open(list), document.activeElement]).toEqual([
      ["Frieren", "Monster"],
      true,
      input,
    ]);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}{Enter}");
    expect(checked()).toEqual(["Monster"]);
    await userEvent.keyboard("zz{Enter}");
    expect([checked(), submits()]).toEqual([["Monster"], 0]);
    expect(accepted).toEqual(["Frieren", "Monster", "Frieren"]);
  });

  it("says its no-match line as it shows, since focus stays in the field", async () => {
    installAnnouncer({ signal: life.signal });
    const empty = document.createElement("p");
    empty.className = "cp-empty";
    empty.textContent = "No entry matches";
    empty.hidden = true;
    const { input, list } = combo({ empty, filter: true, onQuery: () => undefined });
    list.after(empty);
    input.focus();
    await userEvent.keyboard("zzz");
    expect(empty.hidden).toBe(false);
    await expect
      .poll(() => document.querySelector('[data-cp-politeness="polite"]')?.textContent)
      .toBe("No entry matches");
  });

  it("keeps the listbox out of the Tab order while enhanced", () => {
    const { list } = combo();
    expect(list.tabIndex).toBe(-1);
    life.abort();
    expect(list.hasAttribute("tabindex")).toBe(false);
  });

  it("replaces its first call on the same field with a second", async () => {
    const { input, list, accepted } = combo();
    const again: string[] = [];
    enhanceCombobox(input, list, {
      onAccept: (o) => again.push(o.textContent),
      signal: life.signal,
    });
    input.focus();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(accepted).toEqual([]);
    expect(again).toEqual(["Frieren"]);
    expect(open(list)).toBe(false);
  });

  it("leaves the field alone through the first call's handle once replaced or aborted", () => {
    const input = document.createElement("input");
    const list = document.createElement("ul");
    list.className = "cp-popover cp-listbox";
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.textContent = "Frieren";
    list.append(li);
    document.body.append(input, list);
    const first = enhanceCombobox(input, list, { onAccept: () => undefined, signal: life.signal });
    const own = new AbortController();
    const second = enhanceCombobox(input, list, { onAccept: () => undefined, signal: own.signal });
    input.focus();
    first.refresh();
    expect(open(list)).toBe(false);
    second.refresh();
    expect(open(list)).toBe(true);
    first.close();
    expect(open(list)).toBe(true);
    own.abort();
    second.refresh();
    expect(open(list)).toBe(false);
  });

  it("removes its attributes and closes once its signal aborts", async () => {
    const { input, list } = combo();
    input.focus();
    await userEvent.keyboard("{ArrowDown}");
    life.abort();
    expect(open(list)).toBe(false);
    for (const a of ["role", "aria-expanded", "aria-controls", "aria-activedescendant"]) {
      expect(input.hasAttribute(a), a).toBe(false);
    }
  });
});

function useSystemSheet(): void {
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
}

describe("a filtered list", () => {
  useSystemSheet();

  it("keeps its scrollbar's room as typing shows and hides it, in a combobox, a select panel and a palette", () => {
    const root = document.createElement("div");
    // Static test markup, never caller text.
    root.setHTMLUnsafe(
      '<ul class="cp-popover cp-listbox" role="listbox"></ul>' +
        '<div class="cp-popover cp-select-panel"><ul role="listbox"></ul></div>' +
        '<dialog class="cp-dialog cp-palette"><ul role="listbox"></ul></dialog>',
    );
    document.body.append(root);
    const lists = [
      root.querySelector(".cp-listbox"),
      ...root.querySelectorAll(":is(.cp-select-panel, .cp-palette) > ul"),
    ];
    expect(lists.map((l) => l && getComputedStyle(l).scrollbarGutter)).toEqual([
      "stable",
      "stable",
      "stable",
    ]);
  });
});

describe("the popup's place", () => {
  useSystemSheet();

  afterEach(async () => {
    await page.viewport(1280, 720);
  });

  const opened = async (top: number) => {
    const { input, list, form } = combo();
    for (const w of ["Natsume", "Nana", "Noragami", "Nichijou", "Orange", "Planetes"]) {
      const li = document.createElement("li");
      li.className = "cp-list-row";
      li.setAttribute("role", "option");
      li.textContent = w;
      list.append(li);
    }
    form.style.paddingBlockStart = `${String(top)}px`;
    // The opening scale would shrink every box the test reads.
    list.style.transition = "none";
    input.focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    return { input, list };
  };

  // 320 by 256 CSS px is a 1280 by 1024 window at 400%: the list fits
  // neither under nor over a field in the middle at its full height.
  it.each([8, 96, 200])(
    "keeps the list inside a short window and off its field, with the field %i px down",
    async (top) => {
      await page.viewport(320, 256);
      const { input, list } = await opened(top);
      const l = list.getBoundingClientRect();
      const f = input.getBoundingClientRect();
      expect([Math.round(l.top) >= 0, Math.round(l.bottom) <= innerHeight]).toEqual([true, true]);
      expect(l.bottom <= f.top + 0.5 || l.top >= f.bottom - 0.5).toBe(true);
      const y = scrollY;
      await userEvent.keyboard("{ArrowUp}");
      const last = list.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
      expect([scrollY, Math.round(last?.bottom ?? Infinity) <= Math.round(l.bottom)]).toEqual([
        y,
        true,
      ]);
    },
  );

  it("keeps its full height in a window with room", async () => {
    const { list } = await opened(96);
    expect(list.getBoundingClientRect().height).toBeCloseTo(
      parseFloat(getComputedStyle(document.documentElement).fontSize) * 15,
      0,
    );
  });
});

describe("options led by a cover", () => {
  useSystemSheet();

  const coverList = (): HTMLElement => {
    const box = document.createElement("div");
    box.className = "cp-popover cp-listbox";
    const ul = document.createElement("ul");
    ul.setAttribute("role", "listbox");
    for (const title of ["Frieren", "Mushishi", "The Boy and the Heron"]) {
      const li = document.createElement("li");
      li.className = "cp-list-row";
      li.setAttribute("role", "option");
      const cover = document.createElement("span");
      cover.className = "cp-cover";
      const strong = document.createElement("strong");
      strong.textContent = title;
      const small = document.createElement("small");
      small.textContent = "2023 · TV";
      li.append(cover, strong, small);
      ul.append(li);
    }
    box.append(ul);
    box.popover = "manual";
    box.style.transition = "none";
    document.body.append(box);
    box.showPopover();
    return box;
  };

  it("stack their covers square and touching, rounded only by the list's own corners", () => {
    const box = coverList();
    const covers = [...box.querySelectorAll<HTMLElement>(".cp-cover")];
    for (const c of covers) {
      expect(getComputedStyle(c).borderTopLeftRadius).toBe("0px");
      expect(getComputedStyle(c).borderBottomLeftRadius).toBe("0px");
    }
    for (let i = 1; i < covers.length; i++) {
      const above = covers[i - 1]?.getBoundingClientRect().bottom ?? 0;
      expect(covers[i]?.getBoundingClientRect().top).toBeCloseTo(above, 1);
    }
    expect(getComputedStyle(box).overflowY).toBe("auto");
    expect(getComputedStyle(box).borderTopLeftRadius).not.toBe("0px");
  });

  it("size their cover strip by --cp-cover-row-w, each cover at its 2:3 shape", () => {
    const box = coverList();
    box.style.setProperty("--cp-cover-row-w", "3rem");
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    for (const c of box.querySelectorAll<HTMLElement>(".cp-cover")) {
      const r = c.getBoundingClientRect();
      expect(r.width).toBeCloseTo(3 * rem, 1);
      expect(r.height).toBeCloseTo(4.5 * rem, 1);
    }
  });
});

describe("an entry option", () => {
  useSystemSheet();

  const option = (inner: string): HTMLElement => {
    const list = document.createElement("ul");
    list.className = "cp-listbox";
    list.setAttribute("role", "listbox");
    // Static test markup, never caller text.
    list.setHTMLUnsafe(`<li class="cp-list-row" role="option">${inner}</li>`);
    document.body.append(list);
    return list;
  };

  it("sets its line under its title, against the cover", () => {
    const el = option('<span class="cp-cover"></span><strong>Frieren</strong><small>2023</small>');
    const left = (s: string): number =>
      (el.querySelector(s) as HTMLElement).getBoundingClientRect().left;
    expect(left("small")).toBe(left("strong"));
  });

  it("starts its line at its column's edge with the cover after it too", () => {
    const el = option('<small>2023</small><strong>Frieren</strong><span class="cp-cover"></span>');
    expect(getComputedStyle(el.querySelector("small") as HTMLElement).marginInlineStart).toBe(
      "0px",
    );
  });
});

describe("enhanceCombobox in a second document", () => {
  it("accepts an option on a press", () => {
    const { doc, win } = frame();
    const { input, list, accepted } = combo({}, doc);
    input.focus();
    input.dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    (list.querySelectorAll("li")[2] as HTMLElement).click();
    expect(accepted).toEqual(["Mushishi"]);
  });
});
