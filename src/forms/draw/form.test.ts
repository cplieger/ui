import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { page } from "vitest/browser";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import {
  form,
  type FieldRefusal,
  type Findings,
  type Form,
  type FormOptions,
  type SaveAnswer,
  type Saving,
} from "./form.js";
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
const said = (): string =>
  [...document.querySelectorAll("[data-cp-live-regions] > *")].map((r) => r.textContent).join("|");
/** A save that waits until the test answers it. */
const later = (): {
  save: FormOptions["save"];
  sent: Saving[];
  answer: (a?: SaveAnswer) => Promise<void>;
  refuse: (refused: readonly FieldRefusal[]) => Promise<void>;
  fail: () => Promise<void>;
} => {
  const sent: Saving[] = [];
  let ends: PromiseWithResolvers<SaveAnswer | undefined> | undefined;
  const answer = async (a?: SaveAnswer): Promise<void> => {
    ends?.resolve(a);
    await turn();
  };
  return {
    sent,
    save: (saving) => {
      sent.push(saving);
      ends = Promise.withResolvers();
      return ends.promise;
    },
    answer,
    refuse: (refused) => answer({ refused }),
    fail: async () => {
      ends?.reject(new Error("no line"));
      await turn();
    },
  };
};

describe("a form", () => {
  it("shows what is stored, and nothing to save", () => {
    make().show({ data: DATA, secrets: { token: "usable" } });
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

  it("puts what explains a field behind a glyph beside its name, and what is to be known in sight", async () => {
    const explained = (name: string, more: object) => ({
      name,
      label: name,
      kind: "text",
      help: `About it: ${name}.`,
      ...more,
    });
    const choices = [{ value: "a", text: "A" }];
    make({
      fields: [
        explained("address", { note: "It holds from now on." }),
        explained("on", { kind: "yes" }),
        explained("way", { kind: "choice", choices }),
        { group: "Limits", help: "What a job may take.", fields: [{ ...explained("time", {}) }] },
      ] as FormOptions["fields"],
    }).show({ of: "1", data: {} });
    const glyphs = [...host.querySelectorAll<HTMLElement>("button.cp-info")];
    expect(glyphs.map((one) => [one.textContent, one.dataset["cpTip"]])).toEqual([
      ["About address", "About it: address."],
      ["About on", "About it: on."],
      ["About way", "About it: way."],
      ["About Limits", "What a job may take."],
      ["About time", "About it: time."],
    ]);
    // None stands in a label, whose press would go to it.
    expect(host.querySelectorAll("label .cp-info")).toHaveLength(0);
    const help = [...host.querySelectorAll(".cp-help:not([hidden])")].map((one) => one.textContent);
    expect(help).toEqual(["It holds from now on."]);
    await expect
      .element(page.getByRole("textbox", { name: "address", exact: true }))
      .toHaveAccessibleDescription("About it: address. It holds from now on.");
    await expect
      .element(page.getByRole("checkbox", { name: "on", exact: true }))
      .toHaveAccessibleDescription("About it: on.");
    await expect
      .element(page.getByRole("radiogroup", { name: "way", exact: true }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole("group", { name: "Limits", exact: true }))
      .toBeInTheDocument();
  });

  describe("whose fields are explained", () => {
    const way = {
      name: "way",
      label: "Way",
      kind: "choice",
      needed: true,
      help: "How it goes.",
      choices: [
        { value: "a", text: "A" },
        { value: "b", text: "B" },
      ],
    };
    const drawn = (fields: readonly object[], data = {}) => {
      make({ fields: fields as FormOptions["fields"] }).show({ of: "1", data });
    };

    it("gives the focus of an error to the choice and not to the glyph", async () => {
      drawn([{ name: "name", label: "Name", kind: "text" }, way]);
      type("name", "Ada");
      button("Save").click();
      await expect
        .poll(() => document.activeElement)
        .toBe(host.querySelector<HTMLInputElement>("input[value=a]"));
      const group = page.getByRole("radiogroup", { name: /^Way/ });
      await expect.element(group).toHaveAttribute("aria-invalid", "true");
      await expect.element(group).toHaveAttribute("aria-required", "true");
    });

    it("gives the focus of a new row to its first field", async () => {
      const address = { name: "address", label: "Address", kind: "text", help: "Where it is." };
      drawn([
        { name: "sites", label: "Sites", kind: "rows", add: "Add a site", fields: [address] },
      ]);
      await page.getByRole("button", { name: "Add a site" }).click();
      expect(document.activeElement).toBe(host.querySelector("input"));
    });

    it("begins at the first field when its dialog opens", () => {
      const dialog = document.createElement("dialog");
      host.replaceWith(dialog);
      dialog.append(host);
      drawn([{ name: "name", label: "Name", kind: "text", help: "As others see it." }]);
      dialog.showModal();
      expect(document.activeElement).toBe(host.querySelector("input"));
      dialog.close();
      dialog.replaceWith(host);
    });

    it("says it in sight in a list that cannot be changed, and shows its tips by itself", async () => {
      const address = { name: "address", label: "Address", kind: "text", help: "Where it is." };
      const sites = {
        ...{ name: "sites", label: "Sites", kind: "rows", add: "Add a site", fields: [address] },
        ...{ help: "Where it looks.", closed: () => "Somebody else keeps them." },
      };
      drawn([sites], { sites: [{ address: "a" }] });
      expect([...host.querySelectorAll(".cp-info")].map((one) => one.textContent)).toEqual([
        "About Sites",
      ]);
      await expect.element(page.getByText("Where it is.")).toBeVisible();
      await page.getByRole("button", { name: "About Sites" }).click();
      await expect.element(page.getByRole("tooltip")).toHaveTextContent("Where it looks.");
    });
  });

  it("can be looked at and not changed, with one sentence why, and asks the server nothing", async () => {
    const check = vi.fn(() => Promise.resolve({}));
    const test = vi.fn(() => Promise.resolve({ answer: "Fine." }));
    make({ closed: "You may only look.", check, test }).show({ data: DATA });
    const controls = [
      ...host.querySelectorAll(
        'input, select, textarea, button:not(.cp-info, [aria-disabled="true"])',
      ),
    ];
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.filter((one) => !(one as HTMLInputElement).disabled)).toEqual([]);
    expect(host.textContent.split("You may only look.")).toHaveLength(2);
    expect(input("name").getAttribute("aria-describedby")).toMatch(/^\S+-help$/u);
    expect(host.querySelector("button[type=submit]")).toBeNull();
    expect(button("Test") as unknown).toBeUndefined();
    await new Promise((over) => setTimeout(over, 600));
    expect(check).not.toHaveBeenCalled();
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

  it("is filled in as if a person had typed it, and keeps what they have typed", () => {
    const f = make();
    f.show({ data: DATA });
    type("days", "31");
    f.fill({ name: "From a template" });
    expect(input("name").value).toBe("From a template");
    expect(input("days").value).toBe("31");
    expect(host.querySelector("[data-part=count]")?.textContent).toBe("2 unsaved changes");
    button("Discard").click();
    expect(input("name").value).toBe(DATA.name);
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
    make({ save }).show({ data: DATA, version: "7", secrets: { token: "usable" } });
    type("limits.memory", "1.5 GB");
    input("all").click();
    expect(box("repos")).toBeNull();
    button("Save").click();
    await turn();
    expect(sent).toEqual([
      {
        values: { name: "Akira", days: 30, limits: { memory: 1.5e9 }, all: true, mode: "safe" },
        clear: [],
        whole: { ...DATA, limits: { memory: 1.5e9 }, all: true },
        version: "7",
        answers: {},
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
  it("is an open field where it is needed and there is none yet", async () => {
    const { save, sent, answer } = later();
    make({
      save,
      fields: [{ name: "token", label: "Token", kind: "secret", needed: true }],
    }).show({ data: {} });
    expect(document.activeElement).not.toBe(input("token"));
    expect(button("Keep it as it is")).toBeUndefined();
    type("token", "a");
    expect(bar()).toBe("1 unsaved change");
    type("token", "");
    expect(bar()).toBeUndefined();
    type("token", "test-key");
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ token: "test-key" });
    await answer();
    expect(box("token").textContent).toContain("Saved");
    expect(box("token").querySelector("input")).toBeNull();
  });

  it("is never shown, and goes out only when it is to be another", async () => {
    const { save, sent, answer } = later();
    make({ save }).show({ data: DATA, secrets: { token: "usable" } });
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
    make({ save }).show({ data: DATA, secrets: { token: "usable" } });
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
    const { save, refuse } = later();
    make({ save }).show({ data: DATA });
    type("name", "taken");
    button("Save").click();
    await turn();
    await refuse([{ field: "name", text: "Another one has this name." }]);
    expect(errorOf("name")).toBe("Another one has this name.");
    expect(document.activeElement).toBe(input("name"));
    expect(bar()).toBe("1 unsaved change");
    type("name", "taken2");
    expect(errorOf("name")).toBeUndefined();
  });

  it("of several fields stands above the form too, with links", async () => {
    const { save, refuse } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    await turn();
    await refuse([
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
    const { save, refuse } = later();
    make({ save }).show({ data: { ...DATA, all: true } });
    type("name", "x");
    button("Save").click();
    await turn();
    await refuse([{ field: "repos", text: "Unknown." }, { text: "The machine is full." }]);
    const summary = host.querySelector<HTMLElement>("[data-part=summary]");
    expect(document.activeElement).toBe(summary);
    expect([...(summary?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "Repositories: Unknown.",
      "The machine is full.",
    ]);
    expect(summary?.querySelector("a")).toBeNull();
  });

  it("opens the group its field is folded away in", async () => {
    const { save, refuse } = later();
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
    await refuse([{ field: "note", text: "No." }]);
    const group = host.querySelector("details") as HTMLDetailsElement;
    expect(group.open).toBe(true);
    expect(document.activeElement).toBe(input("note"));
    type("note", "right");
    expect(errorOf("note")).toBeUndefined();
    expect(group.open).toBe(true);
    group.open = false;
    button("Save").click();
    await turn();
    await refuse([{ field: "note", text: "Still no." }]);
    expect(group.open).toBe(true);
  });

  it("of a field with nothing to press stands above the form", async () => {
    const { save, refuse } = later();
    make({
      save,
      submit: "Create",
      fields: [{ name: "name", label: "Name", kind: "text", closed: () => "It is fixed." }],
    }).show({ data: { name: "a" } });
    button("Create").click();
    await turn();
    await refuse([{ field: "name", text: "It is too old." }]);
    const summary = host.querySelector<HTMLElement>("[data-part=summary]");
    expect(document.activeElement).toBe(summary);
    expect(errorOf("name")).toBe("It is too old.");
  });

  it("of a set goes to the first of it that can be chosen", async () => {
    const { save, refuse } = later();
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
    await refuse([{ field: "mode", text: "Choose one." }]);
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
      "It is not known whether this was saved. Reload the page to see what is stored.",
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
    await answer({ saved: { data: { ...DATA, days: 20 }, version: "2" } });
    expect(input("days").value).toBe("30");
    expect(input("name").value).toBe("typed on");
    expect(bar()).toBe("2 unsaved changes");
  });

  it("another thing that is shown is none of it", async () => {
    const { save, refuse } = later();
    const f = make({ save });
    f.show({ of: "1", data: DATA, version: "1" });
    type("name", "for one");
    button("Save").click();
    await turn();
    f.show({ of: "2", data: { ...DATA, name: "Two" }, version: "9" });
    expect(input("name").value).toBe("Two");
    type("days", "7");
    await refuse([{ field: "name", text: "Not for you." }]);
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
    await answer({ saved: { data: { ...DATA, days: 20 }, version: "2" } });
    type("days", "21");
    button("Save").click();
    await turn();
    expect(sent.map(({ version }) => version)).toEqual(["1", "2"]);
  });

  it("what is typed after the press does not go along", async () => {
    const { save, sent, answer } = later();
    make({ save, each: true }).show({ data: DATA, secrets: { token: "usable" } });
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
    await answer({ saved: { data: { ...DATA, days: 7 } } });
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
    await answer({ saved: { data: { ...DATA, name: "nas" } } });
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

  it("goes back and does not claim to know, where the save ended with an error", async () => {
    const heard = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", heard, { signal: life.signal });
    const { save, fail } = later();
    make({ save, each: true }).show({ data: DATA });
    input("all").click();
    await turn();
    await fail();
    expect(input("all").checked).toBe(false);
    expect(box("all")?.textContent).toContain("It is not known whether this was saved.");
    await vi.waitFor(() => {
      expect(heard).toHaveBeenCalled();
    });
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
    const { save, sent, answer, refuse } = later();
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
    await refuse([{ field: "m", text: "Not b." }]);
    expect(sent.map(({ values }) => values["m"])).toEqual(["b", "c"]);
    expect(c?.checked).toBe(true);
    await answer();
    expect(c?.checked).toBe(true);
    expect(errorOf("m")).toBeUndefined();
  });

  it("goes back when it is refused, and says why", async () => {
    const { save, refuse } = later();
    make({ save, each: true }).show({ data: DATA });
    input("all").click();
    await turn();
    await refuse([{ field: "all", text: "Not on this machine." }]);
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
    await answer({ newer: { data: { ...DATA, days: 7 }, version: "2" } });
    expect(sent[1]).toMatchObject({ version: "2", values: { days: 7, all: true } });
    await answer();
    expect(input("days").value).toBe("7");
    expect(input("all").checked).toBe(true);
  });
});

describe("somebody else's save", () => {
  it("of a field that is not shown now asks nothing", () => {
    const f = make();
    f.show({ data: DATA, version: "1" });
    const repos = box("repos").querySelector(".cp-tokens > input") as HTMLInputElement;
    repos.value = "c";
    input("all").click();
    f.show({ data: { ...DATA, repos: ["d"] }, version: "2" });
    expect(button("Save")).toBeDefined();
    input("all").click();
    expect(box("repos").textContent).toContain("Saved elsewhere as d");
    expect(button("Save over it")).toBeDefined();
  });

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
    await answer({ newer: { data: { ...DATA, name: "theirs" }, version: "2" } });
    expect(sent.map(({ version }) => version)).toEqual(["1"]);
    expect(box("name").textContent).toContain("Saved elsewhere as theirs");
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
      check: ({ values }, signal) =>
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
      warnings: [{ text: "It can leave the container." }, { field: "days", text: "Quite long." }],
    });
    await wait(0);
    expect(box("mode").textContent).toContain("Not with every repository.");
    // It is what stands there, so it stays a choice that can be left.
    expect(box("mode").querySelector<HTMLInputElement>("input:checked")?.disabled).toBe(false);
    expect(host.textContent).toContain("It can leave the container.");
    expect(host.textContent).toContain("Keep for: Quite long.");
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

  it("is asked what a save would send, but for what is no value", async () => {
    const { check, asked } = checked();
    make({ check }).show({ data: DATA, secrets: { token: "usable" } });
    button("Replace").click();
    type("token", "a new one");
    type("limits.memory", "8 Gx");
    await wait(400);
    expect(asked.at(-1)?.values).toEqual({
      name: "Akira",
      days: 30,
      all: false,
      repos: ["a", "b"],
      mode: "safe",
      token: "a new one",
    });
  });

  it("is asked once more at the press, and stops the save once for what is new", async () => {
    const { check, asked } = checked();
    const { save, sent } = later();
    make({ check, save }).show({ data: DATA });
    await wait(400);
    asked[0]?.answer({ warnings: [{ text: "It can leave the container." }] });
    await wait(0);
    type("days", "3");
    // Faster than the check that comes by itself.
    button("Save").click();
    await wait(0);
    expect(asked).toHaveLength(2);
    expect(asked[1]?.values).toMatchObject({ days: 3 });
    expect(sent).toHaveLength(0);
    const warnings = [
      { text: "It can leave the container." },
      { field: "days", text: "This deletes 212 runs." },
    ];
    asked[1]?.answer({ warnings });
    await wait(0);
    expect(sent).toHaveLength(0);
    expect(host.textContent).toContain("Keep for: This deletes 212 runs.");
    expect(host.textContent).toContain("Nothing is saved yet. Press Save again");
    button("Save").click();
    await wait(0);
    asked[2]?.answer({ warnings });
    await wait(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.values).toMatchObject({ days: 3 });
  });

  it("that takes too long at the press is said before it saves", async () => {
    const heard = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", heard, { signal: life.signal });
    const { check } = checked();
    const { save, sent } = later();
    make({ check, save }).show({ data: DATA });
    type("days", "3");
    button("Save").click();
    await wait(4999);
    expect(host.textContent).not.toContain("This could not be checked.");
    await wait(1);
    expect(sent).toHaveLength(0);
    expect(host.textContent).toContain("This could not be checked.");
    expect(host.textContent).toContain("Press Save again");
    button("Save").click();
    await wait(5000);
    expect(sent).toHaveLength(1);
  });

  it("says at a list in a row which of its entries is wrong", async () => {
    const { check, asked } = checked();
    const may: Entry = { name: "may", label: "May", kind: "tokens" };
    make({
      fields: [
        { name: "groups", label: "Groups", kind: "rows", fields: [may], one: "Group", add: "Add" },
        { name: "name", label: "Name", kind: "text" },
      ],
      check,
    }).show({ data: { groups: [{ may: ["read", "sweep"] }], name: "" } });
    type("name", "x");
    await wait(400);
    asked.at(-1)?.answer({ fields: { "groups[0].may[1]": { text: "Not there." } } });
    await wait(0);
    button("Save").click();
    await wait(0);
    const at = host.querySelector('[data-field$="may"]')?.textContent;
    expect(at).toContain("sweep: Not there.");
  });

  it("says of an entry of a list at its field which one is wrong", async () => {
    const { check, asked } = checked();
    make({ check }).show({ data: DATA });
    type("name", "x");
    await wait(400);
    asked.at(-1)?.answer({ fields: { "repos[1]": { text: "Not there." } } });
    await wait(0);
    button("Save").click();
    await wait(0);
    expect(errorOf("repos")).toBe("b: Not there.");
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
    asked.at(-1)?.answer({});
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

describe("another thing", () => {
  it("is another form, in which what is typed and no value yet counts too", () => {
    const f = make();
    f.show({ of: "1", data: DATA });
    const name = input("name");
    f.show({ of: "2", data: DATA });
    expect(input("name")).not.toBe(name);
    const token = box("repos").querySelector(".cp-tokens > input") as HTMLInputElement;
    token.value = "c";
    token.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  });

  it("is not left again by a save of the last one", async () => {
    const { save, sent, answer } = later();
    const f = make({ save });
    f.show({ of: "1", data: DATA, version: "1" });
    type("name", "for one");
    button("Save").click();
    await turn();
    f.show({ of: "2", data: { ...DATA, name: "Two" }, version: "9" });
    type("name", "Two, changed");
    await answer({ saved: { of: "1", data: { ...DATA, name: "for one", days: 5 }, version: "2" } });
    expect(input("name").value).toBe("Two, changed");
    expect(input("days").value).toBe("30");
    expect(bar()).toBe("1 unsaved change");
    button("Save").click();
    await turn();
    expect(sent[1]?.version).toBe("9");
  });

  it("can be saved while the last one's save is on its way", async () => {
    const { save, sent, answer } = later();
    const f = make({ save });
    f.show({ of: "1", data: DATA, version: "1" });
    type("name", "for one");
    button("Save").click();
    await turn();
    f.show({ of: "2", data: { ...DATA, name: "Two" }, version: "9" });
    expect(bar()).toBeUndefined();
    type("name", "Two, changed");
    button("Save").click();
    await turn();
    expect(sent.map(({ version }) => version)).toEqual(["1", "9"]);
    await answer();
    expect(bar()).toBeUndefined();
  });

  it("stays busy when the last one's save ends before its own", async () => {
    const ends: ((a: undefined) => void)[] = [];
    const f = make({
      save: () =>
        new Promise((done) => {
          ends.push(done);
        }),
    });
    f.show({ of: "1", data: DATA });
    type("name", "for one");
    button("Save").click();
    await turn();
    f.show({ of: "2", data: DATA });
    type("name", "for two");
    button("Save").click();
    await turn();
    ends[0]?.(undefined);
    await turn();
    expect(button("Discard").disabled).toBe(true);
    ends[1]?.(undefined);
    await turn();
    expect(bar()).toBeUndefined();
  });

  it("takes nothing over of what a check said, or could not say", async () => {
    addEventListener(
      "error",
      (e) => {
        e.preventDefault();
      },
      { signal: life.signal },
    );
    const f = make({ check: () => Promise.reject(new Error("no line")) });
    f.show({ of: "1", data: DATA });
    await vi.waitFor(() => {
      expect(host.textContent).toContain("This could not be checked.");
    });
    f.show({ of: "2", data: DATA });
    expect(host.textContent).not.toContain("This could not be checked.");
  });

  it("is what a new one becomes once it is saved, with what was typed on", async () => {
    const { save, sent, answer } = later();
    const f = make({ save, submit: "Create" });
    f.show({ data: DATA });
    button("Create").click();
    await turn();
    type("days", "31");
    await answer({ saved: { of: "7", data: DATA, version: "1" } });
    expect(input("days").value).toBe("31");
    f.show({ of: "7", data: DATA, version: "1" });
    expect(input("days").value).toBe("31");
    button("Create").click();
    await turn();
    expect(sent[1]?.version).toBe("1");
  });
});

describe("a save that was not taken", () => {
  it("is tried anew after a change elsewhere in the form", async () => {
    const { save, sent, refuse } = later();
    make({ save }).show({ data: DATA });
    type("days", "2");
    button("Save").click();
    await turn();
    await refuse([{ field: "name", text: "Not with 2 days." }]);
    type("days", "3");
    button("Save").click();
    await turn();
    expect(sent).toHaveLength(2);
    expect(errorOf("name")).toBeUndefined();
  });

  it("shows no mark of success", async () => {
    const { save, refuse } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    await turn();
    await refuse([{ field: "name", text: "No." }]);
    await turn();
    expect(button("Save").hasAttribute("data-async-status")).toBe(false);
  });

  it("goes again by itself where somebody changed something else", async () => {
    const { save, sent, answer } = later();
    make({ save }).show({ data: DATA, version: "1" });
    type("name", "mine");
    button("Save").click();
    await turn();
    await answer({ newer: { data: { ...DATA, days: 7 }, version: "2" } });
    expect(sent[1]).toMatchObject({ version: "2", values: { name: "mine", days: 7 } });
    await answer();
    expect(bar()).toBeUndefined();
    expect(input("days").value).toBe("7");
  });

  it("is told how many changes wait, once for each number", async () => {
    const onChange = vi.fn();
    make({ onChange }).show({ data: DATA });
    type("name", "m");
    type("name", "mine");
    type("days", "7");
    button("Discard").click();
    await turn();
    expect(onChange.mock.calls).toEqual([[1], [2], [0]]);
  });

  it("is given up after the third time, and says so", async () => {
    const { save, sent, answer } = later();
    make({ save }).show({ data: DATA, version: "1" });
    type("name", "mine");
    button("Save").click();
    await turn();
    for (const days of [7, 8, 9]) {
      await answer({ newer: { data: { ...DATA, days }, version: String(days) } });
    }
    expect(sent).toHaveLength(3);
    expect(host.querySelector("[data-part=summary]")?.textContent).toContain(
      "Nothing was saved. Try again.",
    );
    expect(input("name").value).toBe("mine");
  });

  it("does not claim to know after the third time, where the last answer was lost", async () => {
    const { save, answer } = later();
    make({ save }).show({ data: DATA, version: "1" });
    type("name", "mine");
    button("Save").click();
    await turn();
    for (let i = 0; i < 3; i += 1) {
      await answer({ newer: { data: DATA, version: "1" }, unsure: true });
    }
    const summary = host.querySelector("[data-part=summary]")?.textContent;
    expect(summary).toContain("It is not known whether this was saved.");
    expect(summary).not.toContain("Nothing was saved.");
  });

  it("because the page is gone is no error", async () => {
    const heard = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", heard);
    const { save, fail } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    await turn();
    life.abort();
    await fail();
    await turn();
    removeEventListener("error", heard);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe("a secret that somebody else may have changed as well", () => {
  it("is asked about before it is written over", async () => {
    const { save, sent, answer } = later();
    make({ save }).show({ data: DATA, version: "1", secrets: { token: "usable" } });
    button("Replace").click();
    type("token", "mine");
    button("Save").click();
    await turn();
    await answer({ newer: { data: DATA, version: "2", secrets: { token: "usable" } } });
    expect(sent).toHaveLength(1);
    expect(box("token").textContent).toContain("Somebody else has saved meanwhile.");
    expect(input("token").value).toBe("mine");
    button("Save over it").click();
    await turn();
    expect(sent[1]).toMatchObject({ version: "2", values: { token: "mine" } });
  });

  it("is not, where the same version is read again", () => {
    const f = make();
    f.show({ data: DATA, version: "1", secrets: { token: "usable" } });
    button("Replace").click();
    type("token", "mine");
    f.show({ data: DATA, version: "1", secrets: { token: "usable" } });
    expect(button("Save")).toBeDefined();
    expect(box("token").textContent).not.toContain("meanwhile");
  });
});

describe("what comes while a save is on its way", () => {
  it("and refuses a value that was put right meanwhile says nothing of it", async () => {
    const { save, sent, refuse } = later();
    make({ save }).show({ data: DATA });
    type("name", "taken");
    button("Save").click();
    await turn();
    type("name", "free");
    await refuse([{ field: "name", text: "Another one has this name." }]);
    expect(errorOf("name")).toBeUndefined();
    expect(host.querySelector("[data-part=summary]")).toBeNull();
    expect(bar()).toBe("1 unsaved change");
    button("Save").click();
    await turn();
    expect(sent[1]?.values).toMatchObject({ name: "free" });
  });

  it("and was read before it does not undo it", async () => {
    const { save, answer } = later();
    const f = make({ save });
    f.show({ data: DATA, version: "1" });
    type("name", "mine");
    button("Save").click();
    await turn();
    f.show({ data: DATA, version: "1" });
    await answer({ saved: { data: { ...DATA, name: "mine" }, version: "2" } });
    expect(input("name").value).toBe("mine");
    expect(bar()).toBeUndefined();
  });

  it("and is newer is taken after it", async () => {
    const { save, answer } = later();
    const f = make({ save });
    f.show({ data: DATA, version: "1" });
    type("name", "mine");
    button("Save").click();
    await turn();
    f.show({ data: { ...DATA, name: "mine", days: 7 }, version: "3" });
    await answer({ saved: { data: { ...DATA, name: "mine" }, version: "2" } });
    expect(input("days").value).toBe("7");
  });

  it("and is taken when the save was refused", async () => {
    const { save, refuse } = later();
    const f = make({ save });
    f.show({ data: DATA });
    type("name", "mine");
    button("Save").click();
    await turn();
    f.show({ data: { ...DATA, days: 7 } });
    await refuse([{ field: "name", text: "No." }]);
    expect(input("days").value).toBe("7");
    expect(errorOf("name")).toBe("No.");
  });

  it("fills a field that was said to be empty", async () => {
    const f = make();
    f.show({ data: { ...DATA, name: "" } });
    type("name", "x");
    type("name", "");
    button("More", box("days")).click();
    button("Save").click();
    await turn();
    expect(errorOf("name")).toBe("Fill this in.");
    f.show({ data: DATA });
    expect(input("name").value).toBe("Akira");
    expect(errorOf("name")).toBeUndefined();
  });
});

describe("Save behind a switch that is on its way", () => {
  const behind = async (
    then: ReturnType<typeof later>,
    ...typed: readonly (readonly [string, string])[]
  ): Promise<void> => {
    make({ save: then.save, each: true }).show({ data: DATA, version: "1" });
    input("all").click();
    await turn();
    for (const [name, text] of typed) {
      type(name, text);
    }
    button("Save").click();
    await turn();
  };

  it("writes over nothing that came with it", async () => {
    const it = later();
    await behind(it, ["name", "mine"]);
    await it.answer({ newer: { data: { ...DATA, days: 7 }, version: "2" } });
    await it.answer({ saved: { data: { ...DATA, days: 7, all: true }, version: "3" } });
    expect(it.sent[2]).toMatchObject({
      version: "3",
      values: { name: "mine", days: 7, all: true },
    });
  });

  it("asks first where somebody changed the same", async () => {
    const it = later();
    await behind(it, ["days", "20"]);
    await it.answer({ newer: { data: { ...DATA, days: 7 }, version: "2" } });
    await it.answer({ saved: { data: { ...DATA, days: 7, all: true }, version: "3" } });
    expect(it.sent).toHaveLength(2);
    expect(box("days").textContent).toContain("Saved elsewhere as 7");
    button("Save over it").click();
    await turn();
    expect(it.sent[2]).toMatchObject({ version: "3", values: { days: 20 } });
  });

  it("does not send again what was refused", async () => {
    const it = later();
    await behind(it, ["name", "mine"]);
    await it.refuse([{ field: "all", text: "Not here." }]);
    expect(it.sent[1]?.values).toMatchObject({ name: "mine", all: false });
    await it.answer();
    expect(input("all").checked).toBe(false);
    expect(bar()).toBeUndefined();
  });
});

describe("a switch that is saved at once, beside others", () => {
  it("goes back where somebody changed the same, and says what stands there", async () => {
    installAnnouncer({ signal: life.signal });
    const { save, sent, answer } = later();
    make({
      save,
      each: true,
      fields: [
        {
          name: "days",
          label: "Days",
          kind: "choices",
          choices: ["Mon", "Tue", "Wed"].map((value) => ({ value, text: value })),
        },
      ],
    }).show({ data: { days: ["Mon"] }, version: "1" });
    box("days").querySelectorAll("input")[1]?.click();
    await turn();
    await answer({ newer: { data: { days: ["Mon", "Wed"] }, version: "2" } });
    expect(sent).toHaveLength(1);
    expect([...box("days").querySelectorAll("input")].map((i) => i.checked)).toEqual([
      true,
      false,
      true,
    ]);
    expect(errorOf("days")).toBe("Saved elsewhere as Mon, Wed");
    await vi.waitFor(() => {
      expect(said()).toBe("|Days: Saved elsewhere as Mon, Wed");
    });
    expect(bar()).toBeUndefined();
  });

  it("waits for Save when it brings a field that must be filled in", async () => {
    const { save, sent, answer } = later();
    make({
      save,
      each: true,
      fields: [
        { name: "on", label: "Send mail", kind: "yes" },
        { name: "to", label: "To", kind: "text", needed: true, when: (now) => now["on"] === true },
      ],
    }).show({ data: { on: false } });
    input("on").click();
    await turn();
    expect(sent).toHaveLength(0);
    expect(errorOf("to")).toBeUndefined();
    type("to", "me");
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ on: true, to: "me" });
    await answer();
    input("on").click();
    await turn();
    input("on").click();
    expect(sent).toHaveLength(2);
  });

  it("is saved beside a field that was missing before", async () => {
    const { save, sent } = later();
    make({ save, each: true }).show({ data: { ...DATA, name: "" } });
    input("all").click();
    await turn();
    expect(sent).toHaveLength(1);
  });

  it("waits for Save when somebody else's change makes it bring a field", async () => {
    const { save, sent, answer } = later();
    make({
      save,
      each: true,
      fields: [
        { name: "on", label: "Send mail", kind: "yes" },
        { name: "far", label: "Elsewhere", kind: "text" },
        {
          name: "to",
          label: "To",
          kind: "text",
          needed: true,
          when: (now) => now["on"] === true && now["far"] === "yes",
        },
      ],
    }).show({ data: { on: false, far: "" }, version: "1" });
    input("on").click();
    await turn();
    await answer({ newer: { data: { on: false, far: "yes" }, version: "2" } });
    expect(sent).toHaveLength(1);
    expect(input("on").checked).toBe(true);
    expect(errorOf("on")).toBeUndefined();
    expect(bar()).toBe("1 unsaved change");
  });

  it("is not sent over somebody's change once it was changed again itself", async () => {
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
    }).show({ data: { m: "a" }, version: "1" });
    const [, b, c] = [...box("m").querySelectorAll("input")];
    b?.click();
    await turn();
    c?.click();
    await answer({ newer: { data: { m: "c" }, version: "2" } });
    expect(sent.map(({ values }) => values["m"])).toEqual(["b"]);
    expect(c?.checked).toBe(true);
    expect(bar()).toBeUndefined();
  });

  it("stays when the rest is discarded", async () => {
    const { save, answer } = later();
    make({ save, each: true }).show({ data: DATA });
    type("name", "x");
    input("all").click();
    await turn();
    button("Discard").click();
    expect(input("all").checked).toBe(true);
    await answer();
    expect(input("all").checked).toBe(true);
    expect(input("name").value).toBe("Akira");
    expect(bar()).toBeUndefined();
  });
});

describe("the bar", () => {
  it("gives the focus to the form when it goes, moves nothing, and says why", async () => {
    installAnnouncer({ signal: life.signal });
    make().show({ data: DATA });
    type("name", "x");
    button("Save").focus();
    button("Save").click();
    await vi.waitFor(() => {
      expect(bar()).toBeUndefined();
    });
    expect(document.activeElement).toBe(host.querySelector("form"));
    await vi.waitFor(() => {
      expect(said()).toContain("Saved");
    });
    type("name", "y");
    button("Discard").focus();
    button("Discard").click();
    expect(document.activeElement).toBe(host.querySelector("form"));
    await vi.waitFor(() => {
      expect(said()).toContain("Changes discarded");
    });
  });

  it("takes nothing back while it saves", async () => {
    const { save } = later();
    make({ save }).show({ data: DATA });
    type("name", "x");
    button("Save").click();
    await turn();
    expect(button("Discard").disabled).toBe(true);
  });
});

it("holds an emptied number as nothing once it is saved", async () => {
  const { save, answer } = later();
  make({ save }).show({ data: DATA });
  type("days", "");
  button("Save").click();
  await turn();
  await answer();
  expect(input("days").value).toBe("");
  expect(bar()).toBeUndefined();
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
