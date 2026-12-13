import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { enhancePairs } from "../forms/pairs/pairs.js";
import { enhanceRules } from "../forms/rules/rules.js";
import { build, q, useSystemSheet } from "./test-helpers/css.js";

useSystemSheet();

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
});

const names = (el: Element): string[] =>
  el
    .getAnimations()
    .filter((a) => a instanceof CSSAnimation)
    .map((a) => a.animationName);

const PAIRS =
  '<form><div data-pairs><ul class="cp-pairs"><li><input name="from" value="/tv" aria-label="From"><input name="to" value="/media/tv" aria-label="To"><button type="button" data-remove-pair>Remove</button></li></ul><button type="button" data-add-pair>Add</button></div></form>';

const RULES =
  '<form><div class="cp-rules"><ol><li data-when="by default" data-fixed><span data-part="targets"><span class="cp-rule-target"><select name="lang" aria-label="Language"><option>English</option><option>French</option></select></span></span></li></ol><button type="button" data-add-rule>Add a rule</button></div></form>';

function picker(): HTMLElement {
  const s = document.createElement("select");
  s.name = "lang";
  s.setAttribute("aria-label", "Language");
  s.append(new Option("French", "French", true, true));
  return s;
}

function rule(): HTMLLIElement {
  const li = document.createElement("li");
  li.dataset["when"] = "when the audio is Japanese";
  const targets = document.createElement("span");
  targets.dataset["part"] = "targets";
  const t = document.createElement("span");
  t.className = "cp-rule-target";
  t.append(picker());
  targets.append(t);
  li.append(targets);
  return li;
}

// The leaving presses are synchronous: the fade is 120ms, and a slow
// runner's userEvent.click can return after it has ended and the row is gone.
describe("the row editors' motion", () => {
  it("fades a pair in on the list body's arrival and out on its leaving, its fields leaving the form at once", async () => {
    const host = build(PAIRS);
    const form = q(host, "form") as HTMLFormElement;
    enhancePairs(q(host, "[data-pairs]"), { signal: life.signal });
    const list = q(host, "ul");
    await userEvent.click(q(host, "[data-add-pair]"));
    const added = list.lastElementChild as HTMLElement;
    expect(added.hasAttribute("data-cp-added")).toBe(true);
    expect(names(added)).toEqual(["cp-row-in"]);
    (q(list, "li:first-child [data-remove-pair]") as HTMLButtonElement).click();
    const leaving = list.firstElementChild as HTMLElement;
    expect(leaving.hasAttribute("data-cp-leaving")).toBe(true);
    expect(names(leaving)).toContain("cp-row-out");
    expect(new FormData(form).getAll("from")).toEqual([""]);
    await expect.poll(() => list.children.length).toBe(1);
  });

  it("fades a rule and a target in and out the same way", async () => {
    const host = build(RULES);
    const form = q(host, "form") as HTMLFormElement;
    enhanceRules(q(host, ".cp-rules"), { target: picker, rule, signal: life.signal });
    const list = q(host, "ol");
    await userEvent.click(q(host, "[data-add-rule]"));
    const added = list.lastElementChild as HTMLElement;
    expect(names(added)).toEqual(["cp-row-in"]);
    await userEvent.click(q(list, "li:first-child [data-add-target]"));
    const target = q(list, "li:first-child .cp-rule-target:last-child");
    expect(names(target)).toEqual(["cp-row-in"]);
    await expect.poll(() => names(target)).toEqual([]);
    (q(target, "[data-remove-target]") as HTMLButtonElement).click();
    expect(target.hasAttribute("data-cp-leaving")).toBe(true);
    expect(names(target)).toContain("cp-row-out");
    (q(added, "[data-remove-rule]") as HTMLButtonElement).click();
    expect(names(added)).toContain("cp-row-out");
    expect(new FormData(form).getAll("lang")).toEqual(["English"]);
    await expect.poll(() => [list.children.length, target.isConnected]).toEqual([1, false]);
  });
});
