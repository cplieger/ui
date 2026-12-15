import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { guardChanges } from "../form/form.js";
import { enhanceRules, type RulesOptions } from "./rules.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";
import { sameValueWrites } from "../../core/test-helpers/writes.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function picker(value: string): HTMLElement {
  const s = document.createElement("select");
  s.setAttribute("aria-label", "Language");
  for (const v of ["English", "French", "German"]) {
    s.append(new Option(v, v, false, v === value));
  }
  return s;
}

function rules(): { box: HTMLElement; list: HTMLOListElement; addRule: HTMLButtonElement } {
  const box = document.createElement("div");
  box.className = "cp-rules";
  const list = document.createElement("ol");
  const li = document.createElement("li");
  li.dataset["when"] = "by default";
  li.setAttribute("data-fixed", "");
  const targets = document.createElement("span");
  targets.dataset["part"] = "targets";
  const t = document.createElement("span");
  t.className = "cp-rule-target";
  t.append(picker("English"));
  targets.append(t);
  li.append(targets);
  list.append(li);
  const addRule = document.createElement("button");
  addRule.type = "button";
  addRule.setAttribute("data-add-rule", "");
  addRule.textContent = "Add a rule";
  box.append(list, addRule);
  document.body.append(box);
  return { box, list, addRule };
}

function make(box: HTMLElement, options: Partial<RulesOptions> = {}): number[] {
  const changes: number[] = [];
  enhanceRules(box, {
    max: 3,
    target: () => picker("French"),
    rule: () => {
      const li = document.createElement("li");
      li.dataset["when"] = "when the audio is Japanese";
      const targets = document.createElement("span");
      targets.dataset["part"] = "targets";
      const t = document.createElement("span");
      t.className = "cp-rule-target";
      t.append(picker("German"));
      targets.append(t);
      li.append(targets);
      return li;
    },
    onChange: () => changes.push(1),
    signal: life.signal,
    ...options,
  });
  return changes;
}

const q = <E extends Element>(root: ParentNode, s: string) => root.querySelector(s) as E;

describe("enhanceRules", () => {
  it("gives its list the list role WebKit drops with the markers, keeping a role the page gave", () => {
    const { box, list } = rules();
    make(box);
    expect(list.getAttribute("role")).toBe("list");
    const own = rules();
    own.list.setAttribute("role", "group");
    make(own.box);
    expect(own.list.getAttribute("role")).toBe("group");
  });

  it("gives a rule its +, names it by its rule, and a fixed rule no remove of its own", () => {
    const { box } = rules();
    make(box);
    const add = q<HTMLButtonElement>(box, "[data-add-target]");
    expect([add.getAttribute("aria-label"), add.type]).toEqual([
      "Add another by default",
      "button",
    ]);
    expect(box.querySelector("[data-remove-rule]")).toBeNull();
    expect(q<HTMLButtonElement>(box, "[data-remove-target]").hidden).toBe(true);
  });

  it("adds targets up to max, then marks + unavailable and says why", async () => {
    installAnnouncer({ signal: life.signal });
    const { box } = rules();
    const changes = make(box);
    const add = q<HTMLButtonElement>(box, "[data-add-target]");
    await userEvent.click(add);
    await userEvent.click(add);
    expect(box.querySelectorAll(".cp-rule-target")).toHaveLength(3);
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(add.getAttribute("aria-label")).toBe("Add another by default. 3 is the most.");
    await expect
      .poll(() => document.querySelector('[aria-live="polite"]')?.textContent)
      .toBe("3 is the most");
    add.click();
    expect(box.querySelectorAll(".cp-rule-target")).toHaveLength(3);
    expect(changes).toHaveLength(2);
    const removes = [...box.querySelectorAll<HTMLButtonElement>("[data-remove-target]")];
    expect(removes.map((r) => [r.hidden, r.getAttribute("aria-label")])).toEqual([
      [false, "Remove English by default"],
      [false, "Remove French by default"],
      [false, "Remove French by default"],
    ]);
  });

  it("removes a target, moving focus to +, and keeps one per rule", async () => {
    const { box } = rules();
    make(box);
    const add = q<HTMLButtonElement>(box, "[data-add-target]");
    await userEvent.click(add);
    await userEvent.click(
      q<HTMLButtonElement>(box, ".cp-rule-target:last-child [data-remove-target]"),
    );
    expect(box.querySelectorAll(".cp-rule-target")).toHaveLength(1);
    expect(document.activeElement).toBe(add);
    expect(q<HTMLButtonElement>(box, "[data-remove-target]").hidden).toBe(true);
  });

  it("appends a rule with its buttons and focus on its +, and removes one moving focus on", async () => {
    const { box, list, addRule } = rules();
    make(box);
    await userEvent.click(addRule);
    const added = list.lastElementChild as HTMLElement;
    expect(added.dataset["when"]).toBe("when the audio is Japanese");
    expect(document.activeElement).toBe(q(added, "[data-add-target]"));
    const remove = q<HTMLButtonElement>(added, "[data-remove-rule]");
    expect(remove.getAttribute("aria-label")).toBe("Remove the rule when the audio is Japanese");
    await userEvent.click(remove);
    expect(list.children).toHaveLength(1);
    expect(document.activeElement).toBe(q(list, "[data-add-target]"));
  });

  it("says a removed rule politely once focus has moved on", async () => {
    installAnnouncer({ signal: life.signal });
    const { box, list, addRule } = rules();
    const changes = make(box);
    await userEvent.click(addRule);
    let focusedWhenSaid: Element | null = null;
    const polite = q<HTMLElement>(document, '[aria-live="polite"]');
    new MutationObserver(() => {
      if (polite.textContent !== "") {
        focusedWhenSaid ??= document.activeElement;
      }
    }).observe(polite, { childList: true, characterData: true, subtree: true });
    await userEvent.click(
      q<HTMLButtonElement>(list.lastElementChild as Element, "[data-remove-rule]"),
    );
    await expect.poll(() => polite.textContent).toBe("Rule when the audio is Japanese removed");
    expect(focusedWhenSaid).toBe(q(list, "[data-add-target]"));
    expect(changes).toHaveLength(2);
  });

  it("says a removed rule in the words it is given", async () => {
    installAnnouncer({ signal: life.signal });
    const { box, list, addRule } = rules();
    make(box, { words: { ruleRemoved: (w) => `Deleted the rule ${w}` } });
    await userEvent.click(addRule);
    await userEvent.click(
      q<HTMLButtonElement>(list.lastElementChild as Element, "[data-remove-rule]"),
    );
    await expect
      .poll(() => document.querySelector('[aria-live="polite"]')?.textContent)
      .toBe("Deleted the rule when the audio is Japanese");
  });

  it("renames a target's remove when its picker changes, and stops once its signal aborts", async () => {
    const { box } = rules();
    make(box);
    await userEvent.click(q<HTMLButtonElement>(box, "[data-add-target]"));
    const first = q<HTMLSelectElement>(box, "select");
    await userEvent.selectOptions(first, "German");
    expect(q(box, "[data-remove-target]").getAttribute("aria-label")).toBe(
      "Remove German by default",
    );
    life.abort();
    q<HTMLButtonElement>(box, "[data-add-target]").click();
    expect(box.querySelectorAll(".cp-rule-target")).toHaveLength(2);
  });

  it("rewrites no same-value name or tip on the buttons a picker change leaves as they are", async () => {
    const { box } = rules();
    make(box);
    await userEvent.click(q<HTMLButtonElement>(box, "[data-add-target]"));
    const writes = await sameValueWrites(
      box,
      () => userEvent.selectOptions(q<HTMLSelectElement>(box, "select"), "German"),
      ["data-cp-tip", "aria-label"],
    );
    expect(writes).toEqual([]);
  });

  it("gives each button it makes its name as its tip, and takes a rule remove's words", async () => {
    const { box, list, addRule } = rules();
    make(box, { words: { removeRule: (w) => `Delete the rule ${w}` } });
    const add = q<HTMLButtonElement>(box, "[data-add-target]");
    expect(add.dataset["cpTip"]).toBe(add.getAttribute("aria-label"));
    await userEvent.click(addRule);
    const remove = q<HTMLButtonElement>(list.lastElementChild as Element, "[data-remove-rule]");
    expect([remove.getAttribute("aria-label"), remove.dataset["cpTip"]]).toEqual([
      "Delete the rule when the audio is Japanese",
      "Delete the rule when the audio is Japanese",
    ]);
  });
});

describe("the glyphs the stylesheet draws", () => {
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

  const glyph = (b: Element): string => {
    const s = getComputedStyle(q(b, ".cp-icon"));
    return s.getPropertyValue("mask-image") || s.getPropertyValue("-webkit-mask-image");
  };

  it("draws + on a rule's add and × on each remove", async () => {
    const { box, list, addRule } = rules();
    make(box);
    await userEvent.click(addRule);
    const added = list.lastElementChild as HTMLElement;
    await userEvent.click(q<HTMLButtonElement>(added, "[data-add-target]"));
    const remove = glyph(q(added, "[data-remove-rule]"));
    expect(remove).toMatch(/^url\(/);
    expect(glyph(q(added, "[data-remove-target]"))).toBe(remove);
    expect(glyph(q(added, "[data-add-target]"))).toMatch(/^url\(/);
    expect(glyph(q(added, "[data-add-target]"))).not.toBe(remove);
  });
});

describe("enhanceRules in a guarded form", () => {
  it("counts a removed rule, an added target and a changed picker as one unsaved change each time, and a discard puts them back", async () => {
    const { box, list } = rules();
    const form = document.createElement("form");
    form.append(box);
    document.body.append(form);
    // A removable rule the page drew, one rule() does not make.
    const french = document.createElement("li");
    french.dataset["when"] = "when the audio is French";
    const targets = document.createElement("span");
    targets.dataset["part"] = "targets";
    const t = document.createElement("span");
    t.className = "cp-rule-target";
    t.append(picker("German"));
    targets.append(t);
    french.append(targets);
    list.append(french);
    const changes = make(box);
    const guard = guardChanges(form, { signal: life.signal });
    const picks = (): string[][] =>
      [...list.querySelectorAll(":scope > li")].map((r) =>
        [...r.querySelectorAll("select")].map((s) => s.value),
      );
    expect(guard.count).toBe(0);
    await userEvent.click(q<HTMLButtonElement>(french, "[data-remove-rule]"));
    expect(guard.count).toBe(1);
    expect(guard.changes()).toEqual([box]);
    guard.discard();
    await expect.poll(picks).toEqual([["English"], ["German"]]);
    expect(guard.count).toBe(0);
    expect(
      q<HTMLButtonElement>(list.lastElementChild as Element, "[data-remove-rule]").getAttribute(
        "aria-label",
      ),
    ).toBe("Remove the rule when the audio is French");
    await userEvent.click(q<HTMLButtonElement>(list, "[data-add-target]"));
    expect(guard.count).toBe(1);
    await userEvent.selectOptions(
      q<HTMLSelectElement>(list, ".cp-rule-target:last-child select"),
      "German",
    );
    expect(guard.count).toBe(1);
    guard.discard();
    await expect.poll(picks).toEqual([["English"], ["German"]]);
    expect(q<HTMLButtonElement>(list, "[data-remove-target]").hidden).toBe(true);
    expect(guard.count).toBe(0);
    expect(changes.length).toBeGreaterThanOrEqual(4);
  });

  it("takes the rules it holds as saved once the form is saved", async () => {
    const { box, list, addRule } = rules();
    const form = document.createElement("form");
    form.append(box);
    document.body.append(form);
    make(box);
    const guard = guardChanges(form, { signal: life.signal });
    await userEvent.click(addRule);
    expect(guard.count).toBe(1);
    guard.saved();
    expect(guard.count).toBe(0);
    await userEvent.click(
      q<HTMLButtonElement>(list.lastElementChild as Element, "[data-remove-rule]"),
    );
    expect(guard.count).toBe(1);
    guard.discard();
    await expect.poll(() => list.querySelectorAll(":scope > li").length).toBe(2);
    expect((list.lastElementChild as HTMLElement).dataset["when"]).toBe(
      "when the audio is Japanese",
    );
    expect(guard.count).toBe(0);
  });

  it("takes the rules it holds as saved on saved(values), whose fields name none of them", async () => {
    const { box, list } = rules();
    const form = document.createElement("form");
    const title = document.createElement("input");
    title.name = "title";
    title.defaultValue = "Shows";
    form.append(title, box);
    document.body.append(form);
    const french = document.createElement("li");
    french.dataset["when"] = "when the audio is French";
    const targets = document.createElement("span");
    targets.dataset["part"] = "targets";
    const t = document.createElement("span");
    t.className = "cp-rule-target";
    t.append(picker("German"));
    targets.append(t);
    french.append(targets);
    list.append(french);
    make(box);
    const guard = guardChanges(form, { signal: life.signal });
    await userEvent.click(q<HTMLButtonElement>(french, "[data-remove-rule]"));
    expect(guard.count).toBe(1);
    guard.saved({ title: "Shows" });
    expect(guard.count).toBe(0);
    guard.discard();
    await new Promise((r) => setTimeout(r, 0));
    expect(
      [...list.querySelectorAll(":scope > li")].map((r) => r.getAttribute("data-when")),
    ).toEqual(["by default"]);
    expect(guard.count).toBe(0);
  });

  it("keeps a rule removed while the save is busy as a change on saved(values)", async () => {
    const { box, list } = rules();
    const form = document.createElement("form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
    });
    const title = document.createElement("input");
    title.name = "title";
    title.defaultValue = "Shows";
    form.append(title, box);
    document.body.append(form);
    const drawn = (when: string): HTMLLIElement => {
      const li = document.createElement("li");
      li.dataset["when"] = when;
      const targets = document.createElement("span");
      targets.dataset["part"] = "targets";
      const t = document.createElement("span");
      t.className = "cp-rule-target";
      t.append(picker("German"));
      targets.append(t);
      li.append(targets);
      list.append(li);
      return li;
    };
    const french = drawn("when the audio is French");
    const japanese = drawn("when the audio is Japanese");
    make(box);
    const guard = guardChanges(form, { signal: life.signal });
    const whens = (): (string | null)[] =>
      [...list.querySelectorAll(":scope > li:not([data-cp-leaving])")].map((r) =>
        r.getAttribute("data-when"),
      );
    await userEvent.click(q<HTMLButtonElement>(french, "[data-remove-rule]"));
    form.requestSubmit();
    await userEvent.click(q<HTMLButtonElement>(japanese, "[data-remove-rule]"));
    guard.saved({ title: "Shows" });
    expect(guard.count).toBe(1);
    guard.discard();
    await expect.poll(whens).toEqual(["by default", "when the audio is Japanese"]);
    expect(guard.count).toBe(0);
  });
});

describe("enhanceRules in a second document", () => {
  it("names each remove by its picker's choice, and removing one moves focus to +", () => {
    const { doc } = frame();
    const box = copyInto(doc, rules().box);
    make(box, {
      // A copy keeps no chosen option that markup did not mark.
      target: () => {
        const s = doc.importNode(picker("French"), true) as HTMLSelectElement;
        s.value = "French";
        return s;
      },
    });
    const add = q<HTMLButtonElement>(box, "[data-add-target]");
    add.click();
    const removes = [...box.querySelectorAll<HTMLButtonElement>("[data-remove-target]")];
    expect(removes.map((r) => r.getAttribute("aria-label"))).toEqual([
      "Remove English by default",
      "Remove French by default",
    ]);
    q<HTMLButtonElement>(box, ".cp-rule-target:last-child [data-remove-target]").click();
    expect(box.querySelectorAll(".cp-rule-target")).toHaveLength(1);
    expect(doc.activeElement).toBe(add);
  });
});
