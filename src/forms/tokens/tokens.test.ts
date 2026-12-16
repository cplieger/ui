import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { attributeWrites } from "../../core/test-helpers/writes.js";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { createTokenLimit, enhanceTokens, type TokensOptions } from "./tokens.js";
import { frame } from "../../core/test-helpers/frame.js";
import { imeKey } from "../../core/ime/test-helpers/sequence.js";
import { reported } from "../../feedback/test-helpers/reported.js";

let life = new AbortController();

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function field(
  chips: readonly string[] = [],
  list?: readonly string[],
): {
  box: HTMLElement;
  input: HTMLInputElement;
  form: HTMLFormElement;
  suggestions: HTMLElement | undefined;
} {
  const form = document.createElement("form");
  // A submit would reload the test page; the tests count submits themselves.
  form.addEventListener("submit", (e) => {
    e.preventDefault();
  });
  const box = document.createElement("div");
  box.className = "cp-tokens";
  for (const c of chips) {
    const chip = document.createElement("span");
    chip.className = "cp-token";
    chip.dataset["value"] = c;
    const words = document.createElement("span");
    words.textContent = c;
    chip.append(words, document.createElement("button"));
    box.append(chip);
  }
  const input = document.createElement("input");
  input.setAttribute("aria-label", "Tags");
  input.placeholder = "Add a tag";
  box.append(input);
  form.append(box);
  let suggestions: HTMLElement | undefined;
  if (list !== undefined) {
    suggestions = document.createElement("ul");
    suggestions.id = "tag-list";
    suggestions.className = "cp-popover cp-listbox";
    for (const w of list) {
      const li = document.createElement("li");
      li.className = "cp-list-row";
      li.setAttribute("role", "option");
      li.append(w);
      const n = document.createElement("small");
      n.textContent = "12";
      li.append(n);
      suggestions.append(li);
    }
    form.append(suggestions);
  }
  document.body.append(form);
  return { box, input, form, suggestions };
}

function make(f: ReturnType<typeof field>, options: TokensOptions = {}) {
  const seen: (readonly string[])[] = [];
  const t = enhanceTokens(f.box, {
    onChange: (v) => seen.push(v),
    signal: life.signal,
    ...(f.suggestions === undefined ? {} : { suggestions: f.suggestions }),
    ...options,
  });
  return { t, seen };
}

const chipButtons = (box: HTMLElement) => [
  ...box.querySelectorAll<HTMLButtonElement>(".cp-token > button"),
];
const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe("enhanceTokens", () => {
  it("adds the typed words on Enter or a comma, without submitting the form, and tells the host", async () => {
    const f = field();
    let submits = 0;
    f.form.addEventListener("submit", (e) => {
      e.preventDefault();
      submits += 1;
    });
    const { t, seen } = make(f);
    f.input.focus();
    await userEvent.keyboard("1080p{Enter}dual audio,BD,");
    expect(t.values).toEqual(["1080p", "dual audio", "BD"]);
    expect(f.input.value).toBe("");
    expect(seen.at(-1)).toEqual(["1080p", "dual audio", "BD"]);
    expect(submits).toBe(0);
    const [first] = chipButtons(f.box);
    expect([first?.getAttribute("aria-label"), first?.tabIndex]).toEqual(["Remove 1080p", -1]);
  });

  it("leaves an input method's Enter to it, in WebKit's order too", async () => {
    const f = field();
    const { t, seen } = make(f);
    f.input.focus();
    await userEvent.keyboard("1080p");
    expect(imeKey(f.input, "Enter").defaultPrevented).toBe(false);
    expect([t.values, f.input.value, seen]).toEqual([[], "1080p", []]);
  });

  it("shakes a value already there instead of adding it twice", async () => {
    const f = field(["seasonal"]);
    const { t } = make(f);
    f.input.focus();
    await userEvent.keyboard("Seasonal{Enter}");
    expect(t.values).toEqual(["seasonal"]);
    expect(f.box.querySelector(".cp-token")?.hasAttribute("data-cp-again")).toBe(true);
  });

  it("says a value already there as the chip writes it, and keeps the typed words, on Enter or a comma", async () => {
    installAnnouncer({ signal: life.signal });
    const f = field(["seasonal"]);
    const { t } = make(f);
    f.input.focus();
    await userEvent.keyboard("Seasonal{Enter}");
    expect(f.input.value).toBe("Seasonal, ");
    await expect.poll(polite).toBe("seasonal is already chosen");
    f.input.value = "";
    await userEvent.keyboard("winter,");
    expect(f.input.value).toBe("");
    await expect.poll(polite).toBe("winter added");
    await userEvent.keyboard("WINTER,");
    expect([t.values, f.input.value]).toEqual([["seasonal", "winter"], "WINTER, "]);
    await expect.poll(polite).toBe("winter is already chosen");
  });

  it("starts the next word as its own part after a part it refused", async () => {
    const f = field(["winter"]);
    const { t } = make(f);
    f.input.focus();
    await userEvent.keyboard("WINTER,");
    expect(f.input.value).toBe("WINTER, ");
    await userEvent.keyboard("spring{Enter}");
    expect([t.values, f.input.value]).toEqual([["winter", "spring"], "WINTER, "]);
    await userEvent.keyboard("autumn{Enter}");
    expect([t.values, f.input.value]).toEqual([["winter", "spring", "autumn"], "WINTER, "]);
  });

  it("keeps the pasted parts it refused, which typing on does not add, until the next comma or Enter", async () => {
    const f = field(["seasonal", "BD"]);
    const { t } = make(f, { max: 4 });
    f.input.focus();
    f.input.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertFromPaste" }));
    f.input.value = "Seasonal, bd,dub,4K,HDR,x";
    f.input.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    expect([t.values, f.input.value]).toEqual([
      ["seasonal", "BD", "dub", "4K"],
      "Seasonal, bd, HDR, x",
    ]);
    t.remove("dub");
    f.input.focus();
    await userEvent.keyboard("y");
    expect([t.values, f.input.value]).toEqual([["seasonal", "BD", "4K"], "Seasonal, bd, HDR, xy"]);
    await userEvent.keyboard("{Enter}");
    expect([t.values, f.input.value]).toEqual([
      ["seasonal", "BD", "4K", "HDR"],
      "Seasonal, bd, xy, ",
    ]);
    await userEvent.keyboard(",");
    expect([t.values, f.input.value]).toEqual([
      ["seasonal", "BD", "4K", "HDR"],
      "Seasonal, bd, xy, ",
    ]);
  });

  it("splits a paste over the whole field, leaving its last part without its space", async () => {
    const f = field();
    const { t } = make(f);
    f.input.value = "Seasonal, HDR";
    await paste(f, "dub, 4K");
    expect([t.values, f.input.value]).toEqual([["dub"], "4K"]);
  });

  it("drops lines at the drop point, each break a comma, and leaves a single line to the engine", () => {
    const f = field();
    const { t } = make(f);
    f.input.value = "HDR";
    const r = f.input.getBoundingClientRect();
    const lines = dropText(f, "dub\n4K\n", r.left + 1);
    expect([lines.defaultPrevented, t.values, f.input.value]).toEqual([true, ["dub", "4K"], "HDR"]);
    expect(dropText(f, "dual audio").defaultPrevented).toBe(false);
  });

  it("says a value already there in the words it is given", async () => {
    installAnnouncer({ signal: life.signal });
    const f = field(["seasonal"]);
    const { t } = make(f, { words: { already: (v) => `${v} est déjà choisi` } });
    expect(t.add("SEASONAL")).toBe(false);
    await expect.poll(polite).toBe("seasonal est déjà choisi");
  });

  it("reaches the chips from the field and removes one with Backspace, moving focus on", async () => {
    const f = field(["a", "b", "c"]);
    const { t } = make(f);
    f.input.focus();
    await userEvent.keyboard("{Backspace}");
    const [, b, c] = chipButtons(f.box);
    expect(document.activeElement).toBe(c);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(b);
    await userEvent.keyboard("{Backspace}");
    expect(t.values).toEqual(["a", "c"]);
    expect(document.activeElement).toBe(c);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(f.input);
  });

  it("removes a chip on a press of its button and gives focus back to the field", async () => {
    const f = field(["a", "b", "c"]);
    const { t } = make(f);
    const [a] = chipButtons(f.box);
    await userEvent.click(a as HTMLButtonElement);
    expect(t.values).toEqual(["b", "c"]);
    expect(document.activeElement).toBe(f.input);
  });

  it("keeps its chips while its field is disabled, each Remove unavailable and its press doing nothing", async () => {
    const f = field(["a", "b"]);
    const { t, seen } = make(f);
    const marks = (): (string | null)[] =>
      chipButtons(f.box).map((b) => b.getAttribute("aria-disabled"));
    f.input.disabled = true;
    await expect.poll(marks).toEqual(["true", "true"]);
    // A press reaches a button marked unavailable, which Playwright only sends forced.
    await userEvent.click(chipButtons(f.box)[0] as HTMLButtonElement, { force: true });
    expect(t.values).toEqual(["a", "b"]);
    expect(seen).toEqual([]);
    t.add("c");
    expect(marks()).toEqual(["true", "true", "true"]);
    f.input.disabled = false;
    await expect.poll(marks).toEqual([null, null, null]);
  });

  it("says each add and removal through the announcer", async () => {
    installAnnouncer({ signal: life.signal });
    const f = field(["seasonal"]);
    const { t } = make(f);
    t.add("dub only");
    await expect.poll(polite).toBe("dub only added");
    t.remove("seasonal");
    await expect.poll(polite).toBe("seasonal removed");
  });

  it("at the limit turns the field read-only but focusable, says so under it, and takes no more", async () => {
    installAnnouncer({ signal: life.signal });
    const f = field(["a"]);
    const { t } = make(f, { max: 2 });
    f.input.focus();
    await userEvent.keyboard("b{Enter}");
    expect([f.input.readOnly, f.input.disabled, f.input.getAttribute("aria-disabled")]).toEqual([
      true,
      false,
      "true",
    ]);
    const note = document.getElementById(
      f.input.getAttribute("aria-describedby") ?? "",
    ) as HTMLElement;
    expect([note.hidden, note.textContent]).toEqual([false, "2 chosen, the most allowed."]);
    await expect.poll(polite).toBe("b added; 2 chosen, the most allowed.");
    expect(t.add("c")).toBe(false);
    expect(document.activeElement).toBe(f.input);
    await userEvent.keyboard("{Backspace}{Backspace}");
    expect([t.values, f.input.readOnly, note.hidden]).toEqual([["a"], false, true]);
    expect(f.input.placeholder).toBe("Add a tag");
  });

  it("reaches the chips with Backspace from a full field that holds the words it refused", async () => {
    const f = field(["a"]);
    const { t } = make(f, { max: 2 });
    f.input.focus();
    f.input.value = "b, c";
    await userEvent.keyboard("{Enter}");
    expect([t.values, f.input.value, f.input.readOnly]).toEqual([["a", "b"], "c, ", true]);
    await userEvent.keyboard("{Backspace}");
    const [a, b] = chipButtons(f.box);
    expect(document.activeElement).toBe(b);
    await userEvent.keyboard("{Backspace}");
    expect(document.activeElement).toBe(a);
    expect([t.values, f.input.value, f.input.readOnly]).toEqual([["a"], "c, ", false]);
  });

  it("shares one limit of distinct values across fields, a value in two counted once", () => {
    installAnnouncer({ signal: life.signal });
    const limit = createTokenLimit(3);
    const a = field(["a", "b"]);
    const b = field(["c"]);
    const ta = make(a, { limit }).t;
    const tb = make(b, { limit }).t;
    const noteOf = (f: ReturnType<typeof field>) =>
      document.getElementById(f.input.getAttribute("aria-describedby") ?? "") as HTMLElement;
    expect([limit.size, limit.max]).toEqual([3, 3]);
    // At the limit both fields can still take what the other holds.
    expect([a.input.readOnly, b.input.readOnly]).toEqual([false, false]);
    expect(noteOf(b).textContent).toBe(
      "3 chosen, the most allowed. You can still add one chosen in another field.",
    );
    expect(tb.add("d")).toBe(false);
    expect(tb.add("A")).toBe(true);
    expect(limit.size).toBe(3);
    // A holds every value counted, so it can take nothing more.
    expect(ta.add("c")).toBe(true);
    expect([a.input.readOnly, noteOf(a).textContent]).toEqual([
      true,
      "3 chosen, the most allowed.",
    ]);
    expect(b.input.readOnly).toBe(false);
    // Below the limit again, every field opens and its note hides.
    tb.remove("c");
    ta.remove("c");
    expect(limit.size).toBe(2);
    expect([a.input.readOnly, noteOf(a).hidden, noteOf(b).hidden]).toEqual([false, true, true]);
    expect(tb.add("d")).toBe(true);
  });

  it("at a shared limit offers only the suggestions another field holds", async () => {
    const limit = createTokenLimit(2);
    const a = field(["English", "French"]);
    make(a, { limit });
    const b = field([], ["English", "French", "German"]);
    make(b, { limit, allowNew: true });
    b.input.focus();
    const shown = () =>
      [...(b.suggestions as HTMLElement).querySelectorAll<HTMLElement>("li:not([hidden])")].map(
        (l) => l.firstChild?.textContent,
      );
    expect(shown()).toEqual(["English", "French"]);
    await userEvent.keyboard("ger");
    expect(shown()).toEqual([]);
  });

  it("takes only its note out of the field's description once its signal aborts", () => {
    const own = new AbortController();
    const f = field([]);
    f.input.setAttribute("aria-describedby", "tags-hint");
    enhanceTokens(f.box, { max: 3, signal: own.signal });
    const note = f.box.nextElementSibling as HTMLElement;
    expect(f.input.getAttribute("aria-describedby")).toBe(`tags-hint ${note.id}`);
    own.abort();
    expect(f.input.getAttribute("aria-describedby")).toBe("tags-hint");
  });

  it("writes nothing under a signal that has already aborted", () => {
    const f = field(["winter"]);
    const before = document.body.innerHTML;
    const t = enhanceTokens(f.box, { max: 3, name: "tag", signal: AbortSignal.abort() });
    expect(document.body.innerHTML).toBe(before);
    expect(t.add("spring")).toBe(false);
  });

  it("ends the first call on a second one on the same field", async () => {
    const f = field(["winter"]);
    const first: (readonly string[])[] = [];
    const second: (readonly string[])[] = [];
    enhanceTokens(f.box, { max: 3, onChange: (v) => first.push(v), signal: life.signal });
    enhanceTokens(f.box, { max: 3, onChange: (v) => second.push(v), signal: life.signal });
    const notes = document.querySelectorAll(".cp-help");
    expect([notes.length, f.input.getAttribute("aria-describedby")]).toEqual([1, notes[0]?.id]);
    f.input.focus();
    await userEvent.keyboard("spring{Enter}");
    expect([first, second]).toEqual([[], [["winter", "spring"]]]);
    await userEvent.keyboard("{Backspace}{Backspace}");
    expect([first.length, second.at(-1)]).toEqual([0, ["winter"]]);
  });

  it("gives the input back its served state once its signal aborts at the limit", () => {
    const own = new AbortController();
    const f = field(["winter"]);
    enhanceTokens(f.box, { max: 1, signal: own.signal });
    expect([f.input.readOnly, f.input.getAttribute("aria-disabled"), f.input.placeholder]).toEqual([
      true,
      "true",
      "",
    ]);
    own.abort();
    expect([f.input.readOnly, f.input.hasAttribute("aria-disabled"), f.input.placeholder]).toEqual([
      false,
      false,
      "Add a tag",
    ]);
  });

  it("rewrites every field on a shared limit when one field's words throw", () => {
    const errors = reported();
    const limit = createTokenLimit(3);
    const fault = new Error("no words");
    const a = field(["a"]);
    const b = field(["b"]);
    const c = field([]);
    const ta = make(a, { limit });
    make(b, {
      limit,
      words: {
        limited: () => {
          throw fault;
        },
      },
    });
    make(c, { limit });
    expect(ta.t.add("x")).toBe(true);
    const limited = "3 chosen, the most allowed. You can still add one chosen in another field.";
    expect([ta.seen.at(-1), b.box.nextElementSibling?.textContent]).toEqual([["a", "x"], limited]);
    expect(c.box.nextElementSibling?.textContent).toBe(limited);
    expect(errors).toEqual([fault]);
  });

  it("lets go of a shared limit once its signal aborts", () => {
    const limit = createTokenLimit(2);
    const own = new AbortController();
    const a = field(["a", "b"]);
    enhanceTokens(a.box, { limit, signal: own.signal });
    const b = field([]);
    const tb = make(b, { limit }).t;
    expect(tb.add("c")).toBe(false);
    own.abort();
    expect(limit.size).toBe(0);
    expect(tb.add("c")).toBe(true);
  });

  it("sends each value under its name in the form, the markup's chips included", () => {
    const f = field(["a"]);
    const { t } = make(f, { name: "tag" });
    t.add("b");
    t.add("c");
    t.remove("b");
    expect(new FormData(f.form).getAll("tag")).toEqual(["a", "c"]);
  });

  it("puts the chips it started with back on the form's reset, quietly, and tells the host", async () => {
    installAnnouncer({ signal: life.signal });
    const f = field(["a"]);
    const { t, seen } = make(f, { name: "tag" });
    t.add("b");
    t.remove("a");
    await new Promise((r) => setTimeout(r, 150));
    const said = polite();
    f.form.reset();
    await expect.poll(() => t.values).toEqual(["a"]);
    expect(new FormData(f.form).getAll("tag")).toEqual(["a"]);
    expect(seen.at(-1)).toEqual(["a"]);
    await new Promise((r) => setTimeout(r, 150));
    expect(polite()).toBe(said);
  });

  it("keeps its chips when a listener cancels the form's reset", async () => {
    const f = field(["a"]);
    const { t } = make(f);
    t.add("b");
    f.form.addEventListener("reset", (e) => {
      e.preventDefault();
    });
    f.form.reset();
    await new Promise((r) => setTimeout(r, 0));
    expect(t.values).toEqual(["a", "b"]);
  });

  it("narrows its suggestions to what matches and is not chosen, and adds one on Enter", async () => {
    const f = field(["English"], ["English", "French", "Finnish", "German"]);
    const { t } = make(f);
    f.input.focus();
    const shown = () =>
      [...(f.suggestions as HTMLElement).querySelectorAll<HTMLElement>("li:not([hidden])")].map(
        (l) => l.firstChild?.textContent,
      );
    expect(shown()).toEqual(["French", "Finnish", "German"]);
    await userEvent.keyboard("fin");
    expect(shown()).toEqual(["Finnish"]);
    await userEvent.keyboard("{Enter}");
    expect(t.values).toEqual(["English", "Finnish"]);
    expect(f.input.value).toBe("");
    expect(shown()).toEqual(["French", "German"]);
    expect((f.suggestions as HTMLElement).matches(":popover-open")).toBe(true);
  });

  it("shows the suggestions that start with the part typed first, with the offer to add last", async () => {
    const f = field(["winter"], ["handbag", "old bag", "bag of holding", "winter bag"]);
    const { t } = make(f, { allowNew: true });
    f.input.focus();
    const shown = () =>
      [...(f.suggestions as HTMLElement).querySelectorAll<HTMLElement>("li:not([hidden])")].map(
        (l) => l.firstChild?.textContent,
      );
    await userEvent.keyboard("x, bag");
    expect(shown()).toEqual(["bag of holding", "old bag", "winter bag", "handbag", "Add “bag”"]);
    await userEvent.keyboard("{Enter}");
    expect(t.values).toEqual(["winter", "x", "bag of holding"]);
    expect(shown()).toEqual(["handbag", "old bag", "winter bag"]);
    await userEvent.keyboard("bag");
    expect(shown()[0]).toBe("old bag");
    life.abort();
    expect(
      [...(f.suggestions as HTMLElement).querySelectorAll("li")].map(
        (l) => l.firstChild?.textContent,
      ),
    ).toEqual(["handbag", "old bag", "bag of holding", "winter bag"]);
  });

  it("with suggestions, matches and adds only the part after the last comma, keeping a refused part", async () => {
    const f = field(["winter"], ["autumn", "spring"]);
    const { t } = make(f, { allowNew: true });
    f.input.focus();
    const shown = () =>
      [
        ...(f.suggestions as HTMLElement).querySelectorAll<HTMLElement>(
          "li:not([hidden]):not([data-cp-new])",
        ),
      ].map((l) => l.firstChild?.textContent);
    const add = (f.suggestions as HTMLElement).querySelector<HTMLElement>("[data-cp-new]");
    await userEvent.keyboard("winter,");
    expect(f.input.value).toBe("winter, ");
    await userEvent.keyboard("spr");
    expect(shown()).toEqual(["spring"]);
    expect(add?.textContent).toBe("Add “spr”");
    await userEvent.keyboard("{Enter}");
    expect(t.values).toEqual(["winter", "spring"]);
    expect(f.input.value).toBe("winter, ");
    await userEvent.keyboard("summer");
    expect(add?.hidden).toBe(false);
    expect(add?.textContent).toBe("Add “summer”");
    await userEvent.keyboard("{Enter}");
    expect(t.values).toEqual(["winter", "spring", "summer"]);
    expect(f.input.value).toBe("winter, ");
  });

  it("offers the typed words as a new value only when new ones are allowed", async () => {
    const f = field([], ["favourite", "rewatch"]);
    const { t } = make(f, { allowNew: true });
    f.input.focus();
    await userEvent.keyboard("fav");
    const add = (f.suggestions as HTMLElement).querySelector<HTMLElement>("[data-cp-new]");
    expect(add?.hidden).toBe(false);
    expect(add?.textContent).toBe("Add “fav”");
    await userEvent.keyboard("ourite");
    expect(add?.hidden).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(t.values).toEqual(["favourite"]);
    await userEvent.keyboard("winter{Enter}");
    expect(t.values).toEqual(["favourite", "winter"]);
    document.body.replaceChildren();
    const g = field([], ["favourite"]);
    const only = make(g);
    g.input.focus();
    await userEvent.keyboard("winter{Enter}");
    expect(only.t.values).toEqual([]);
    expect(g.suggestions?.querySelector("[data-cp-new]")).toBeNull();
  });

  it("with suggestions, refuses typed free text on Enter as it does without, and leaves the refused part inactive", async () => {
    installAnnouncer({ signal: life.signal });
    const f = field(["winter"], ["spring"]);
    const { t } = make(f, { allowNew: true });
    f.input.focus();
    await userEvent.keyboard("winter{Enter}");
    expect([t.values, f.input.value]).toEqual([["winter"], "winter, "]);
    expect(f.box.querySelector(".cp-token")?.hasAttribute("data-cp-again")).toBe(true);
    await expect.poll(polite).toBe("winter is already chosen");
    expect(f.input.hasAttribute("aria-activedescendant")).toBe(false);
    await userEvent.keyboard("{Enter}");
    expect([t.values, f.input.value]).toEqual([["winter"], "winter, "]);
  });

  it("needs a text input, and removes its note and its listeners once its signal aborts", async () => {
    const empty = document.createElement("div");
    expect(() => enhanceTokens(empty)).toThrow(
      expect.objectContaining({
        name: "TypeError",
        message: "enhanceTokens: the field has no <input>",
      }) as Error,
    );
    const f = field();
    const { t } = make(f, { max: 3 });
    expect(document.querySelectorAll(".cp-help")).toHaveLength(1);
    life.abort();
    expect(document.querySelectorAll(".cp-help")).toHaveLength(0);
    f.input.focus();
    await userEvent.keyboard("late{Enter}");
    expect(t.values).toEqual([]);
  });
  // Each row's text reaches the field by every way text becomes chips,
  // followed by a separator and the row's tail, which stays in the field.
  // Enter commits the whole field, so it drives only the rows with no tail.
  const rows = [
    {
      name: "one word",
      tail: "",
      chips: [],
      text: "dub",
      max: undefined,
      values: ["dub"],
      left: "",
      said: "dub added",
    },
    {
      name: "a batch",
      tail: "",
      chips: [],
      text: "dub, 4K, HDR",
      max: undefined,
      values: ["dub", "4K", "HDR"],
      left: "",
      said: "dub added; 4K added; HDR added",
    },
    {
      name: "a batch with repeats",
      tail: "",
      chips: ["seasonal"],
      text: "Seasonal, dub, DUB",
      max: undefined,
      values: ["seasonal", "dub"],
      left: "Seasonal, DUB, ",
      said: "seasonal is already chosen; dub added; dub is already chosen",
    },
    {
      name: "a batch with empty parts",
      tail: "",
      chips: [],
      text: " , dub,, ,4K",
      max: undefined,
      values: ["dub", "4K"],
      left: "",
      said: "dub added; 4K added",
    },
    {
      name: "a batch past the limit",
      tail: "",
      chips: ["a"],
      text: "b, c, d",
      max: 2,
      values: ["a", "b"],
      left: "c, d, ",
      said: "b added; 2 chosen, the most allowed.",
    },
    {
      name: "a word and a tail",
      tail: " 4K",
      chips: [],
      text: "dub",
      max: undefined,
      values: ["dub"],
      left: "4K",
      said: "dub added",
    },
    {
      name: "a repeat, a word and a tail",
      tail: " 4K",
      chips: ["seasonal"],
      text: "Seasonal, dub",
      max: undefined,
      values: ["seasonal", "dub"],
      left: "Seasonal, 4K",
      said: "seasonal is already chosen; dub added",
    },
  ];
  const engine = (f: ReturnType<typeof field>, value: string, inputType: string, from = "") => {
    f.input.value = from;
    f.input.dispatchEvent(new InputEvent("beforeinput", { inputType, bubbles: true }));
    f.input.value = value;
    f.input.dispatchEvent(new InputEvent("input", { inputType, bubbles: true }));
  };
  // A real copy and paste: Firefox gives a constructed ClipboardEvent an
  // empty clipboardData, which no person's paste has.
  const paste = async (f: ReturnType<typeof field>, text: string) => {
    const from = document.createElement("textarea");
    from.value = text;
    document.body.append(from);
    from.select();
    await userEvent.copy();
    from.remove();
    f.input.focus();
    if (f.input.value !== "") {
      f.input.select();
    }
    await userEvent.paste();
  };
  // An engine's own drop inserts nothing for a constructed event, so only
  // the field's own handling can change the value.
  const dropText = (f: ReturnType<typeof field>, text: string, x?: number) => {
    const r = f.input.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", text);
    const e = new DragEvent("drop", {
      dataTransfer,
      bubbles: true,
      cancelable: true,
      clientX: x ?? r.right - 2,
      clientY: r.top + r.height / 2,
    });
    f.input.dispatchEvent(e);
    return e;
  };
  const commas = (text: string) => text.split(",").length - 1;
  type Go = (f: ReturnType<typeof field>, text: string, tail: string) => unknown;
  const paths: readonly { name: string; whole?: true; go: Go }[] = [
    {
      name: "Enter",
      whole: true,
      go: async (f, text) => {
        f.input.value = text;
        await userEvent.keyboard("{Enter}");
      },
    },
    {
      name: "a typed comma",
      go: async (f, text, tail) => {
        f.input.value = `${text}${tail}`;
        f.input.setSelectionRange(text.length, text.length);
        await userEvent.keyboard(",");
      },
    },
    {
      name: "a paste",
      go: (f, text, tail) => paste(f, `${text},${tail}`),
    },
    {
      name: "a paste of lines",
      go: (f, text, tail) => paste(f, `${text.replaceAll(",", "\n")}\r\n${tail}`),
    },
    {
      name: "a paste over as many commas",
      go: (f, text, tail) => {
        f.input.value = "x,".repeat(commas(text) + 1);
        return paste(f, `${text},${tail}`);
      },
    },
    {
      name: "the engine's paste over as many commas",
      go: (f, text, tail) => {
        engine(f, `${text},${tail}`, "insertFromPaste", "x,".repeat(commas(text) + 1));
      },
    },
    {
      name: "a drop",
      go: (f, text, tail) => {
        engine(f, `${text},${tail}`, "insertFromDrop", "x,".repeat(commas(text) + 1));
      },
    },
    {
      name: "a drop of lines",
      go: (f, text, tail) => dropText(f, `${text.replaceAll(",", "\n")}\n${tail}`),
    },
  ];
  it.each(
    rows.flatMap((r) =>
      paths
        .filter((p) => r.tail === "" || p.whole !== true)
        .map((p) => [r.name, p.name, r, p] as const),
    ),
  )(
    "commits %s through %s to the same chips, field text and one announcement",
    async (_row, _path, r, p) => {
      installAnnouncer({ signal: life.signal });
      const f = field(r.chips);
      const { t } = make(f, r.max === undefined ? {} : { max: r.max });
      f.input.focus();
      await p.go(f, r.text, r.tail);
      expect([t.values, f.input.value]).toEqual([r.values, r.left]);
      await expect.poll(polite).toBe(r.said);
    },
  );
  it.each(
    rows.flatMap((r) =>
      paths
        .filter((p) => r.tail === "" || p.whole !== true)
        .map((p) => [r.name, p.name, r, p] as const),
    ),
  )(
    "with suggestions, commits %s through %s to the same chips, field text and one announcement",
    async (_row, _path, r, p) => {
      installAnnouncer({ signal: life.signal });
      const f = field(r.chips, ["spring"]);
      const { t } = make(f, { allowNew: true, ...(r.max === undefined ? {} : { max: r.max }) });
      f.input.focus();
      await p.go(f, r.text, r.tail);
      expect([t.values, f.input.value]).toEqual([r.values, r.left]);
      await expect.poll(polite).toBe(r.said);
    },
  );
});

describe("enhanceTokens in a second document", () => {
  it("removes a chip on a press of its button, and a reset with a chip focused gives focus to the field", async () => {
    const { doc } = frame();
    const made = field(["a", "b", "c"]);
    const form = doc.importNode(made.form, true);
    made.form.remove();
    form.addEventListener("submit", (e) => {
      e.preventDefault();
    });
    doc.body.append(form);
    const f = { ...made, form, box: form.querySelector(".cp-tokens") as HTMLElement };
    f.input = f.box.querySelector("input") as HTMLInputElement;
    const { t } = make(f);
    chipButtons(f.box)[0]?.click();
    expect(t.values).toEqual(["b", "c"]);
    expect(doc.activeElement).toBe(f.input);
    chipButtons(f.box).at(-1)?.focus();
    form.reset();
    await expect.poll(() => t.values).toEqual(["a", "b", "c"]);
    expect(doc.activeElement).toBe(f.input);
  });
});

describe("enhanceTokens writes only what changed", () => {
  it("rewrites no readonly or placeholder state on a token change below the limit", async () => {
    const f = field();
    make(f, { max: 4 });
    f.input.focus();
    const writes = await attributeWrites(
      f.box,
      () => userEvent.keyboard("winter{Enter}spring{Enter}"),
      ["readonly", "placeholder"],
    );
    expect(writes).toEqual([]);
  });
});
