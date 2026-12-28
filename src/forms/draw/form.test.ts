import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSystemSheet } from "../../system/test-helpers/css.js";
import { form, type Findings, type Form, type FormOptions, type Saving } from "./form.js";
import type { Entry } from "./fields.js";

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

const FIELDS: readonly Entry[] = [
  { name: "name", label: "Name", kind: "text", needed: true, help: "As others see it." },
  { name: "days", label: "Keep for", kind: "number", min: 1, max: 90, unit: "days" },
  {
    group: "Limits",
    fields: [
      { name: "limits.memory", label: "Memory", kind: "amount", of: "bytes", unit: "GB", min: 1e9 },
      { name: "all", label: "Every repository", kind: "yes" },
      { name: "repos", label: "Repositories", kind: "tokens", when: (now) => now["all"] !== true },
    ],
  },
  {
    name: "mode",
    label: "Mode",
    kind: "choice",
    choices: [
      { value: "safe", text: "Safe" },
      { value: "full", text: "Full rights", help: "Can do everything." },
    ],
  },
  { name: "token", label: "Token", kind: "secret" },
];
const DATA = {
  name: "Akira",
  days: 30,
  limits: { memory: 8e9 },
  all: false,
  repos: ["a", "b"],
  mode: "safe",
};

const make = (options: Partial<FormOptions> = {}): Form =>
  form(host, {
    name: "Profile",
    fields: FIELDS,
    save: () => Promise.resolve(undefined),
    signal: life.signal,
    ...options,
  });
const box = (name: string): HTMLElement =>
  host.querySelector(`[data-field="${name}"]`) as HTMLElement;
const input = (name: string): HTMLInputElement =>
  box(name).querySelector("input, textarea, select") as HTMLInputElement;
const type = (name: string, text: string): void => {
  const el = input(name);
  el.focus();
  el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const button = (label: string, within: HTMLElement = host): HTMLButtonElement =>
  [...within.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === label || b.getAttribute("aria-label") === label,
  ) as HTMLButtonElement;
const errorOf = (name: string): string | undefined =>
  box(name).querySelector(".cp-field-error")?.textContent;
const bar = (): string | undefined =>
  host.querySelector(".cp-savebar [data-part=count]")?.textContent;
const turn = (): Promise<void> => new Promise((done) => setTimeout(done));
/** A save that waits until the test answers it. */
const later = (): {
  save: FormOptions["save"];
  sent: Saving[];
  answer: (a?: Awaited<ReturnType<FormOptions["save"]>>) => Promise<void>;
  fail: () => Promise<void>;
} => {
  const sent: Saving[] = [];
  let ends: PromiseWithResolvers<Awaited<ReturnType<FormOptions["save"]>>> | undefined;
  return {
    sent,
    save: (saving) => {
      sent.push(saving);
      ends = Promise.withResolvers();
      return ends.promise;
    },
    answer: async (a) => {
      ends?.resolve(a);
      await turn();
    },
    fail: async () => {
      ends?.reject(new Error("no line"));
      await turn();
    },
  };
};

describe("a form", () => {
  it("shows what is stored, and nothing to save", () => {
    make().show({ data: DATA, secrets: { token: "set" } });
    expect(input("name").value).toBe("Akira");
    expect(input("days").value).toBe("30");
    expect(input("limits.memory").value).toBe("8");
    expect(input("all").checked).toBe(false);
    expect([...box("repos").querySelectorAll(".cp-token")].map((t) => t.textContent)).toEqual([
      "a",
      "b",
    ]);
    expect(box("mode").querySelector<HTMLInputElement>("input:checked")?.value).toBe("safe");
    expect(box("token").textContent).toContain("Saved");
    expect(bar()).toBeUndefined();
  });

  it("ties each field to its name, its help and its error", async () => {
    make({ submit: "Create" }).show({ data: { ...DATA, name: "" } });
    const el = input("name");
    expect(el.labels?.[0]?.textContent).toBe("Name (Required)");
    expect(el.getAttribute("aria-required")).toBe("true");
    button("Create").click();
    await turn();
    const said = (el.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(said).toEqual(["As others see it.", "Fill this in."]);
    expect(el.getAttribute("aria-invalid")).toBe("true");
  });

  it("counts what is changed, and puts it back", () => {
    make().show({ data: DATA });
    type("name", "B");
    type("days", "31");
    expect(bar()).toBe("2 unsaved changes");
    type("days", "30");
    expect(bar()).toBe("1 unsaved change");
    button("Discard").click();
    expect(input("name").value).toBe("Akira");
    expect(bar()).toBeUndefined();
  });

  it("sends what is shown by the names of the API, with the version it was made from", async () => {
    const { save, sent, answer } = later();
    make({ save }).show({ data: DATA, version: "7", secrets: { token: "set" } });
    type("limits.memory", "1.5 GB");
    input("all").click();
    expect(box("repos")).toBeNull();
    button("Save").click();
    await turn();
    expect(sent).toEqual([
      {
        values: { name: "Akira", days: 30, limits: { memory: 1.5e9 }, all: true, mode: "safe" },
        clear: [],
        version: "7",
      },
    ]);
    await answer();
    expect(bar()).toBeUndefined();
  });
});

describe("a field", () => {
  it("keeps what was typed as it was typed, until one leaves it", () => {
    make().show({ data: DATA });
    type("limits.memory", "2048 MB");
    expect(input("limits.memory").value).toBe("2048 MB");
    input("name").focus();
    expect(input("limits.memory").value).toBe("2.048");
  });

  it("says what cannot be read once one leaves it, keeps the text, and sends nothing", async () => {
    const { save, sent } = later();
    make({ save }).show({ data: DATA });
    type("limits.memory", "8 Gx");
    expect(errorOf("limits.memory")).toBeUndefined();
    input("name").focus();
    expect(errorOf("limits.memory")).toBe("Enter an amount, such as 1 GB.");
    expect(input("limits.memory").value).toBe("8 Gx");
    expect(bar()).toBe("1 unsaved change");
    button("Save").click();
    await turn();
    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(input("limits.memory"));
    type("limits.memory", "8 G");
    expect(errorOf("limits.memory")).toBeDefined();
    type("limits.memory", "8 GiB");
    expect(errorOf("limits.memory")).toBeUndefined();
  });

  it("holds a number to its limits and never changes what was typed", () => {
    make().show({ data: { ...DATA, days: 500 } });
    expect(input("days").value).toBe("500");
    type("days", "0");
    input("name").focus();
    expect(errorOf("days")).toBe("Enter 1 to 90.");
    expect(input("days").value).toBe("0");
    button("More", box("days")).click();
    expect(input("days").value).toBe("1");
    expect(errorOf("days")).toBeUndefined();
    button("Less", box("days")).click();
    expect(input("days").value).toBe("1");
  });

  it("leaves a number as it is while it is typed", () => {
    make().show({ data: DATA });
    type("days", "3.");
    expect(input("days").value).toBe("3.");
    type("days", "3.0");
    expect(input("days").value).toBe("3.0");
  });

  it("goes up and down by keys, ten at a time with Shift", () => {
    make().show({ data: DATA });
    const key = (name: string, shiftKey = false): void => {
      input("days").dispatchEvent(
        new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true }),
      );
    };
    key("ArrowUp");
    key("ArrowUp", true);
    expect(input("days").value).toBe("41");
    key("ArrowDown");
    expect(input("days").value).toBe("40");
  });

  it("keeps what was typed while it is hidden, a token without its Enter too", () => {
    make().show({ data: DATA });
    const repos = box("repos").querySelector("input") as HTMLInputElement;
    repos.value = "c";
    input("all").click();
    expect(box("repos")).toBeNull();
    input("all").click();
    expect([...box("repos").querySelectorAll(".cp-token")].map((t) => t.textContent)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(bar()).toBe("1 unsaved change");
  });

  it("is not asked to be filled in by somebody who only came by", () => {
    make().show({ data: { ...DATA, name: "" } });
    input("name").focus();
    input("days").focus();
    expect(errorOf("name")).toBeUndefined();
  });

  it("says why it cannot be changed", () => {
    make({
      fields: [{ name: "name", label: "Name", kind: "text", closed: () => "It is fixed." }],
    }).show({ data: DATA });
    expect(input("name").disabled).toBe(true);
    expect(box("name").textContent).toContain("It is fixed.");
  });
});

describe("what is typed and no value yet", () => {
  const typeToken = (text: string): HTMLInputElement => {
    const el = box("repos").querySelector(".cp-tokens > input") as HTMLInputElement;
    el.focus();
    el.value = text;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return el;
  };

  it("is left alone while something else is drawn", () => {
    const f = make();
    f.show({ data: DATA });
    const el = typeToken("c");
    f.show({ data: { ...DATA, days: 31 } });
    expect(el.value).toBe("c");
    expect(box("repos").querySelectorAll(".cp-token")).toHaveLength(2);
  });

  it("is kept when the server's news hides its field", () => {
    const f = make();
    f.show({ data: DATA });
    typeToken("c");
    f.show({ data: { ...DATA, all: true } });
    expect(box("repos")).toBeNull();
    input("all").click();
    expect([...box("repos").querySelectorAll(".cp-token")].map((t) => t.textContent)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("makes a reload ask, and goes with Discard", () => {
    const f = make();
    f.show({ data: DATA });
    const reload = (): boolean => dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(reload()).toBe(true);
    const el = typeToken("c");
    expect(reload()).toBe(false);
    type("name", "x");
    button("Discard").click();
    expect(el.value).toBe("");
    expect(reload()).toBe(true);
  });
});

describe("a secret", () => {
  it("is never shown, and goes out only when it is to be another", async () => {
    const { save, sent, answer } = later();
    make({ save }).show({ data: DATA, secrets: { token: "set" } });
    button("Replace").click();
    const field = input("token");
    expect(document.activeElement).toBe(field);
    expect(field.type).toBe("password");
    button("Save").click();
    await turn();
    expect(errorOf("token")).toBe("Fill this in.");
    type("token", "new");
    button("Save").click();
    await turn();
    expect(sent[0]?.values["token"]).toBe("new");
    await answer();
    expect(box("token").querySelector("input")).toBeNull();
    expect(box("token").textContent).toContain("Saved");
  });

  it("is set once the server has taken it, also when nobody reads it again", async () => {
    const { save, answer } = later();
    make({ save }).show({ data: DATA });
    expect(box("token").textContent).toContain("Not set");
    button("Set").click();
    type("token", "new");
    button("Save").click();
    await turn();
    await answer();
    expect(box("token").textContent).toContain("Saved");
    expect(bar()).toBeUndefined();
  });

  it("is removed by its path, and kept again", async () => {
    const { save, sent } = later();
    make({ save }).show({ data: DATA, secrets: { token: "set" } });
    button("Remove").focus();
    button("Remove").click();
    expect(box("token").textContent).toContain("Removed when you save");
    expect(box("token").contains(document.activeElement)).toBe(true);
    button("Keep it as it is").click();
    expect(bar()).toBeUndefined();
    button("Remove").click();
    button("Save").click();
    await turn();
    expect(sent[0]).toMatchObject({ clear: ["token"] });
    expect(sent[0]?.values["token"]).toBeUndefined();
  });
});

describe("a refusal", () => {
  it("stands at its field, takes the focus there, and goes with the first change", async () => {
    const { save, answer } = later();
    make({ save }).show({ data: DATA });
    type("name", "taken");
    button("Save").click();
    await turn();
    await answer([{ field: "name", text: "Another one has this name." }]);
    expect(errorOf("name")).toBe("Another one has this name.");
    expect(document.activeElement).toBe(input("name"));
    expect(bar()).toBe("1 unsaved change");
    type("name", "taken2");
    expect(errorOf("name")).toBeUndefined();
  });

  it("of several fields stands above the form too, with links", async () => {
    const { save, answer } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    await turn();
    await answer([
      { field: "name", text: "No." },
      { field: "limits.memory", text: "Too much." },
      { field: "repos", text: "Unknown." },
    ]);
    const summary = host.querySelector<HTMLElement>("[data-part=summary]");
    expect(document.activeElement).toBe(summary);
    const links = [...(summary?.querySelectorAll("a") ?? [])];
    expect(links.map((a) => a.textContent)).toEqual(["Name", "Memory", "Repositories"]);
    links[1]?.click();
    expect(document.activeElement).toBe(input("limits.memory"));
  });

  it("of a field that is not shown, or of none, is said above the form", async () => {
    const { save, answer } = later();
    make({ save }).show({ data: { ...DATA, all: true } });
    type("name", "x");
    button("Save").click();
    await turn();
    await answer([{ field: "repos", text: "Unknown." }, { text: "The machine is full." }]);
    const summary = host.querySelector<HTMLElement>("[data-part=summary]");
    expect(document.activeElement).toBe(summary);
    expect([...(summary?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "Repositories: Unknown.",
      "The machine is full.",
    ]);
    expect(summary?.querySelector("a")).toBeNull();
  });

  it("opens the group its field is folded away in", async () => {
    const { save, answer } = later();
    make({
      save,
      fields: [
        { name: "name", label: "Name", kind: "text" },
        { group: "More", folded: true, fields: [{ name: "note", label: "Note", kind: "text" }] },
      ],
    }).show({ data: { name: "a", note: "b" } });
    expect(host.querySelector("details")?.open).toBe(false);
    type("name", "x");
    button("Save").click();
    await turn();
    await answer([{ field: "note", text: "No." }]);
    const group = host.querySelector("details") as HTMLDetailsElement;
    expect(group.open).toBe(true);
    expect(document.activeElement).toBe(input("note"));
    type("note", "right");
    expect(errorOf("note")).toBeUndefined();
    expect(group.open).toBe(true);
    group.open = false;
    button("Save").click();
    await turn();
    await answer([{ field: "note", text: "Still no." }]);
    expect(group.open).toBe(true);
  });

  it("of a field with nothing to press stands above the form", async () => {
    const { save, answer } = later();
    make({
      save,
      submit: "Create",
      fields: [{ name: "name", label: "Name", kind: "text", closed: () => "It is fixed." }],
    }).show({ data: { name: "a" } });
    button("Create").click();
    await turn();
    await answer([{ field: "name", text: "It is too old." }]);
    const summary = host.querySelector<HTMLElement>("[data-part=summary]");
    expect(document.activeElement).toBe(summary);
    expect(errorOf("name")).toBe("It is too old.");
  });

  it("of a set goes to the first of it that can be chosen", async () => {
    const { save, answer } = later();
    make({
      save,
      check: () =>
        Promise.resolve({ fields: { mode: { closed: [{ value: "safe", text: "Not now." }] } } }),
    }).show({ data: { ...DATA, mode: "" } });
    await vi.waitFor(() => {
      expect(box("mode").textContent).toContain("Not now.");
    });
    type("name", "x");
    button("Save").click();
    await turn();
    await answer([{ field: "mode", text: "Choose one." }]);
    expect(document.activeElement).toBe(box("mode").querySelectorAll("input")[1]);
  });

  it("is said when the save did not work at all, and nothing is lost", async () => {
    const failed = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", failed, { signal: life.signal });
    const { save, fail } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    await turn();
    await fail();
    expect(host.querySelector("[data-part=summary]")?.textContent).toContain(
      "Nothing was saved. Try again.",
    );
    expect(input("name").value).toBe("x");
    expect(bar()).toBe("1 unsaved change");
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalled();
    });
  });
});

describe("while a save is on its way", () => {
  it("one can type on, and what was typed stays a change", async () => {
    const { save, answer } = later();
    const f = make({ save });
    f.show({ data: DATA, version: "1" });
    type("days", "20");
    button("Save").click();
    await turn();
    type("days", "30");
    type("name", "typed on");
    f.show({ data: { ...DATA, days: 20 }, version: "2" });
    expect(input("days").value).toBe("30");
    await answer();
    expect(input("days").value).toBe("30");
    expect(input("name").value).toBe("typed on");
    expect(bar()).toBe("2 unsaved changes");
  });

  it("another thing that is shown is none of it", async () => {
    const { save, answer } = later();
    const f = make({ save });
    f.show({ of: "1", data: DATA, version: "1" });
    type("name", "for one");
    button("Save").click();
    await turn();
    f.show({ of: "2", data: { ...DATA, name: "Two" }, version: "9" });
    expect(input("name").value).toBe("Two");
    type("days", "7");
    await answer([{ field: "name", text: "Not for you." }]);
    expect(input("name").value).toBe("Two");
    expect(errorOf("name")).toBeUndefined();
    expect(bar()).toBe("1 unsaved change");
  });

  it("the next one carries the version that came of it", async () => {
    const { save, sent, answer } = later();
    const f = make({ save });
    f.show({ data: DATA, version: "1" });
    type("days", "20");
    button("Save").click();
    await turn();
    f.show({ data: { ...DATA, days: 20 }, version: "2" });
    await answer();
    type("days", "21");
    button("Save").click();
    await turn();
    expect(sent.map(({ version }) => version)).toEqual(["1", "2"]);
  });

  it("what is typed after the press does not go along", async () => {
    const { save, sent, answer } = later();
    make({ save, each: true }).show({ data: DATA, secrets: { token: "set" } });
    input("all").click();
    await turn();
    type("name", "at the press");
    button("Save").click();
    button("Replace").click();
    type("token", "after it");
    await answer();
    expect(sent[1]?.values).toMatchObject({ name: "at the press" });
    expect(sent[1]?.values["token"]).toBeUndefined();
  });

  it("a field that was emptied takes what the server puts there", async () => {
    const { save, answer } = later();
    const f = make({ save });
    f.show({ data: DATA });
    type("days", "");
    button("Save").click();
    await turn();
    f.show({ data: { ...DATA, days: 7 } });
    await answer();
    expect(input("days").value).toBe("7");
    expect(bar()).toBeUndefined();
  });

  it("a second press is none", async () => {
    const { save, sent } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    button("Save").click();
    await turn();
    button("Save").click();
    await turn();
    expect(sent).toHaveLength(1);
  });

  it("what the server made of it makes no note", async () => {
    const { save, answer } = later();
    const f = make({ save });
    f.show({ data: DATA });
    type("name", " nas ");
    button("Save").click();
    await turn();
    f.show({ data: { ...DATA, name: "nas" } });
    await answer();
    expect(input("name").value).toBe("nas");
    expect(host.textContent).not.toContain("elsewhere");
  });
});

describe("a switch that is saved at once", () => {
  it("sends what is stored with itself, and nothing that is still being typed", async () => {
    const { save, sent, answer } = later();
    make({ save, each: true }).show({ data: DATA, version: "1" });
    type("name", "half typ");
    input("all").click();
    await turn();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.values).toEqual({
      name: "Akira",
      days: 30,
      limits: { memory: 8e9 },
      all: true,
      mode: "safe",
    });
    expect(bar()).toBe("1 unsaved change");
    await answer();
    expect(input("all").checked).toBe(true);
    expect(input("name").value).toBe("half typ");
    expect(bar()).toBe("1 unsaved change");
  });

  it("goes after the one before it, and carries that one", async () => {
    const { save, sent, answer } = later();
    make({ save, each: true }).show({ data: DATA });
    input("all").click();
    await turn();
    box("mode").querySelectorAll("input")[1]?.click();
    await turn();
    expect(sent).toHaveLength(1);
    await answer();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.values).toMatchObject({ all: true, mode: "full" });
    await answer();
    expect(bar()).toBeUndefined();
  });

  it("is not sent while it is wrong", async () => {
    const { save, sent } = later();
    make({
      save,
      each: true,
      fields: [{ name: "all", label: "Agreed", kind: "yes", needed: true }],
    }).show({ data: { all: true } });
    input("all").click();
    await turn();
    expect(sent).toHaveLength(0);
    expect(errorOf("all")).toBe("Fill this in.");
  });

  it("chosen again while it is on its way is sent after it, also when that one is refused", async () => {
    const { save, sent, answer } = later();
    make({
      save,
      each: true,
      fields: [
        {
          name: "m",
          label: "Mode",
          kind: "choice",
          choices: ["a", "b", "c"].map((value) => ({ value, text: value })),
        },
      ],
    }).show({ data: { m: "a" } });
    const [, b, c] = [...box("m").querySelectorAll("input")];
    b?.click();
    await turn();
    c?.click();
    await answer([{ field: "m", text: "Not b." }]);
    expect(sent.map(({ values }) => values["m"])).toEqual(["b", "c"]);
    expect(c?.checked).toBe(true);
    await answer();
    expect(c?.checked).toBe(true);
    expect(errorOf("m")).toBeUndefined();
  });

  it("goes back when it is refused, and says why", async () => {
    const { save, answer } = later();
    make({ save, each: true }).show({ data: DATA });
    input("all").click();
    await turn();
    await answer([{ field: "all", text: "Not on this machine." }]);
    expect(input("all").checked).toBe(false);
    expect(errorOf("all")).toBe("Not on this machine.");
    expect(bar()).toBeUndefined();
  });

  it("is laid over what somebody else saved meanwhile", async () => {
    const { save, sent, answer } = later();
    const f = make({ save, each: true });
    f.show({ data: DATA, version: "1" });
    input("all").click();
    await turn();
    f.show({ data: { ...DATA, days: 7 }, version: "2" });
    await answer({ newer: true });
    expect(sent[1]).toMatchObject({ version: "2", values: { days: 7, all: true } });
    await answer();
    expect(input("days").value).toBe("7");
    expect(input("all").checked).toBe(true);
  });
});

describe("somebody else's save", () => {
  it("changes what one has not touched, and says what it is where both changed it", () => {
    const f = make();
    f.show({ data: DATA, version: "1" });
    type("name", "mine");
    f.show({ data: { ...DATA, name: "theirs", days: 45, limits: { memory: 16e9 } }, version: "2" });
    expect(input("name").value).toBe("mine");
    expect(input("days").value).toBe("45");
    expect(input("limits.memory").value).toBe("16");
    expect(box("name").textContent).toContain("Saved elsewhere as theirs");
    expect(button("Save over it")).toBeDefined();
    type("name", "mine 2");
    expect(box("name").textContent).not.toContain("elsewhere");
  });

  it("is written over only by the next save, once it was shown", async () => {
    const { save, sent, answer } = later();
    const f = make({ save });
    f.show({ data: DATA, version: "1" });
    type("name", "mine");
    button("Save").click();
    await turn();
    f.show({ data: { ...DATA, name: "theirs" }, version: "2" });
    await answer({ newer: true });
    expect(sent[0]?.version).toBe("1");
    expect(input("name").value).toBe("mine");
    button("Save over it").click();
    await turn();
    expect(sent[1]?.version).toBe("2");
  });

  it("begins anew for another thing", () => {
    const f = make();
    f.show({ of: "1", data: DATA });
    type("name", "mine");
    f.show({ of: "2", data: { ...DATA, name: "B" } });
    expect(input("name").value).toBe("B");
    expect(bar()).toBeUndefined();
  });
});

describe("a check while one types", () => {
  const checked = (): {
    check: NonNullable<FormOptions["check"]>;
    asked: { values: unknown; signal: AbortSignal; answer: (f: Findings) => void }[];
  } => {
    const asked: { values: unknown; signal: AbortSignal; answer: (f: Findings) => void }[] = [];
    return {
      asked,
      check: (values, signal) =>
        new Promise((answer) => {
          asked.push({ values, signal, answer });
        }),
    };
  };
  const wait = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("is asked at the start and once after the last change", async () => {
    const { check, asked } = checked();
    make({ check }).show({ data: DATA });
    await wait(400);
    expect(asked).toHaveLength(1);
    type("name", "a");
    await wait(300);
    type("name", "ab");
    await wait(399);
    expect(asked).toHaveLength(1);
    await wait(1);
    expect(asked).toHaveLength(2);
    expect(asked[1]?.values).toMatchObject({ name: "ab" });
  });

  it("counts only for what it was asked about", async () => {
    const { check, asked } = checked();
    make({ check }).show({ data: DATA });
    await wait(400);
    type("name", "x");
    expect(asked[0]?.signal.aborted).toBe(true);
    asked[0]?.answer({ warnings: [{ text: "Old." }] });
    await wait(0);
    expect(host.textContent).not.toContain("Old.");
  });

  it("closes a choice and says why, and stops the save only for what is wrong", async () => {
    const { check, asked } = checked();
    const { save, sent } = later();
    make({ check, save }).show({ data: { ...DATA, mode: "full" } });
    await wait(400);
    asked[0]?.answer({
      fields: { mode: { closed: [{ value: "full", text: "Not with every repository." }] } },
      warnings: [{ text: "It can leave the container." }],
    });
    await wait(0);
    expect(box("mode").textContent).toContain("Not with every repository.");
    expect(host.textContent).toContain("It can leave the container.");
    type("name", "x");
    await wait(400);
    asked[1]?.answer({ fields: { name: { text: "Taken." }, days: { text: "Not seen." } } });
    await wait(0);
    expect(errorOf("name")).toBe("Taken.");
    expect(errorOf("days")).toBeUndefined();
    button("Save").click();
    await wait(0);
    expect(sent).toHaveLength(0);
    expect(errorOf("days")).toBe("Not seen.");
  });

  it("is asked nothing of a secret, nor of what is no value", async () => {
    const { check, asked } = checked();
    make({ check }).show({ data: DATA, secrets: { token: "set" } });
    button("Replace").click();
    type("token", "do not tell");
    type("limits.memory", "8 Gx");
    await wait(400);
    expect(JSON.stringify(asked.map(({ values }) => values))).not.toContain("do not tell");
    expect(asked.at(-1)?.values).toEqual({
      name: "Akira",
      days: 30,
      all: false,
      repos: ["a", "b"],
      mode: "safe",
    });
  });

  it("found wrong something that has changed since, and stops no save", async () => {
    const { check, asked } = checked();
    const { save, sent } = later();
    make({ check, save }).show({ data: DATA });
    type("name", "x");
    await wait(400);
    asked.at(-1)?.answer({ fields: { name: { text: "Only with 30 days." } } });
    await wait(0);
    expect(errorOf("name")).toBe("Only with 30 days.");
    type("days", "31");
    button("Save").click();
    await wait(0);
    expect(sent).toHaveLength(1);
  });

  it("that does not answer stops nobody", async () => {
    const heard = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", heard, { signal: life.signal });
    const { save, sent } = later();
    make({ save, check: () => Promise.reject(new Error("no line")) }).show({ data: DATA });
    await wait(400);
    expect(host.textContent).toContain("This could not be checked.");
    type("name", "x");
    button("Save").click();
    await wait(0);
    expect(sent).toHaveLength(1);
  });
});

describe("leaving", () => {
  it("asks while something is changed, a token without its Enter too", async () => {
    const f = make();
    f.show({ data: DATA });
    expect(await f.leave()).toBe(true);
    (box("repos").querySelector("input") as HTMLInputElement).value = "c";
    const asked = f.leave();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open]")?.textContent).toContain("Discard 1 change");
    });
    button("Keep editing", document.body).click();
    expect(await asked).toBe(false);
    expect((box("repos").querySelector(".cp-tokens > input") as HTMLInputElement).value).toBe("c");
  });
});

describe("the focus", () => {
  it("never falls to the page when what held it goes", () => {
    make().show({ data: DATA });
    type("name", "x");
    const discard = button("Discard");
    discard.focus();
    discard.click();
    expect(host.contains(document.activeElement)).toBe(true);
  });

  it("stays in a field that is drawn anew, with its selection", () => {
    const f = make();
    f.show({ data: DATA });
    const el = input("name");
    el.focus();
    el.setSelectionRange(1, 3);
    f.show({ data: { ...DATA, days: 31 } });
    expect(document.activeElement).toBe(el);
    expect([el.selectionStart, el.selectionEnd]).toEqual([1, 3]);
  });
});

it("ends with its signal", () => {
  const f = make();
  f.show({ data: DATA });
  life.abort();
  type("name", "x");
  f.show({ data: { ...DATA, name: "late" } });
  expect(input("name").value).toBe("x");
  expect(bar()).toBeUndefined();
});
