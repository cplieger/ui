import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import type { Choice, Entry } from "./fields.js";
import { form, type Form, type FormOptions, type Saving } from "./form.js";
import type { Values } from "./model.js";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  host.className = "cp";
  document.body.append(host);
  life = new AbortController();
  installAnnouncer({ signal: life.signal });
});
afterEach(() => {
  life.abort();
  host.remove();
});

const make = (fields: readonly Entry[], options: Partial<FormOptions> = {}): Form =>
  form(host, {
    name: "Profile",
    fields,
    save: () => Promise.resolve(undefined),
    signal: life.signal,
    ...options,
  });
const box = (name: string): HTMLElement =>
  host.querySelector(`[data-field="${name}"]`) as HTMLElement;
const input = (name: string): HTMLInputElement =>
  box(name).querySelector("input, select") as HTMLInputElement;
const type = (name: string, text: string): void => {
  const el = input(name);
  el.focus();
  el.value = text;
  el.dispatchEvent(new InputEvent("input", { bubbles: true }));
};
const key = (name: string, press: string): void => {
  input(name).dispatchEvent(
    new KeyboardEvent("keydown", { key: press, bubbles: true, cancelable: true }),
  );
};
const shown = (name: string): string[] =>
  [...box(name).querySelectorAll<HTMLElement>("[role=option]")]
    .filter((one) => one.checkVisibility())
    .map((one) => one.dataset["value"] ?? "");
const button = (label: string): HTMLButtonElement =>
  [...host.querySelectorAll("button")].find(
    (one) => one.textContent.trim() === label,
  ) as HTMLButtonElement;
const bar = (): string | undefined =>
  host.querySelector(".cp-savebar [data-part=count]")?.textContent;
const told = (): string =>
  [...document.querySelectorAll("[data-cp-live-regions]")].map((one) => one.textContent).join(" ");
const turn = (): Promise<void> => new Promise((done) => setTimeout(done));
const many = (n: number, more: (i: number) => Partial<Choice> = () => ({})): readonly Choice[] =>
  Array.from({ length: n }, (_, i) => ({
    value: `v${String(i)}`,
    text: `Repo ${String(i)}`,
    ...more(i),
  }));

/** A source each of whose questions the test answers. */
const source = () => {
  const asked: { now: Values; form: Values; signal: AbortSignal }[] = [];
  const answers: PromiseWithResolvers<readonly Choice[]>[] = [];
  return {
    asked,
    read: (now: Values, all: Values, signal: AbortSignal) => {
      asked.push({ now, form: all, signal });
      const one = Promise.withResolvers<readonly Choice[]>();
      answers.push(one);
      return one.promise;
    },
    answer: async (n: number, choices: readonly Choice[]): Promise<void> => {
      answers[n]?.resolve(choices);
      await turn();
    },
    fail: async (n: number): Promise<void> => {
      answers[n]?.reject(new Error("no line"));
      await turn();
    },
  };
};

describe("choices that are read", () => {
  const fields = (read: ReturnType<typeof source>["read"]): readonly Entry[] => [
    { name: "server", label: "Server", kind: "text" },
    { name: "token", label: "Token", kind: "secret" },
    { name: "owner", label: "Owner", kind: "choice", choices: { read, by: ["server"] } },
  ];

  it("are asked for once, with what stands in the form but no secret", async () => {
    const { asked, read, answer } = source();
    make(fields(read)).show({ data: { server: "a", owner: "v1" }, secrets: { token: "set" } });
    expect(asked.map(({ now }) => now)).toEqual([{ server: "a", owner: "v1" }]);
    expect(box("owner").textContent).toContain("v1. Reading the choices");
    expect(box("owner").querySelectorAll("input")).toHaveLength(0);
    await answer(0, many(3));
    expect(input("owner").type).toBe("radio");
    expect(box("owner").querySelector<HTMLInputElement>("input:checked")?.value).toBe("v1");
    expect(box("owner").textContent).not.toContain("No longer there");
    expect(box("owner").textContent).not.toContain("Reading");
    box("owner").querySelectorAll("input")[2]?.click();
    expect(bar()).toBe("1 unsaved change");
    expect(asked).toHaveLength(1);
  });

  it("are asked for again when what they hang on is another, and only the last answer counts", async () => {
    const { asked, read, answer } = source();
    make(fields(read)).show({ data: { server: "a", owner: "v1" } });
    type("server", "b");
    expect(asked).toHaveLength(2);
    expect(asked[0]?.signal.aborted).toBe(true);
    await answer(1, many(2));
    await answer(0, many(4));
    expect(box("owner").querySelectorAll("input")).toHaveLength(2);
  });

  it("say nothing of a question that nobody waits for any more", async () => {
    const { read, fail } = source();
    const errors: unknown[] = [];
    window.addEventListener(
      "error",
      (event) => {
        event.preventDefault();
        errors.push(event.error);
      },
      { signal: life.signal },
    );
    const other = new AbortController();
    make(fields(read), { signal: other.signal }).show({ data: { server: "a" } });
    type("server", "b");
    await fail(0);
    other.abort();
    await fail(1);
    // What is said goes out a moment later.
    await new Promise((done) => setTimeout(done, 200));
    expect(errors).toEqual([]);
    expect(told()).not.toContain("could not be read");
  });

  it("keep what stands there when nobody answers, and can be asked for again", async () => {
    const { asked, read, answer, fail } = source();
    const sent: Saving[] = [];
    make(fields(read), {
      save: (saving) => {
        sent.push(saving);
        return Promise.resolve(undefined);
      },
    }).show({ data: { server: "a", owner: "v1" } });
    const errors: string[] = [];
    const hear = (event: ErrorEvent): void => {
      event.preventDefault();
      errors.push((event.error as Error).message);
    };
    window.addEventListener("error", hear);
    await fail(0);
    expect(errors).toEqual(["no line"]);
    expect(box("owner").textContent).toContain("v1. The choices could not be read.");
    type("server", "a ");
    await fail(1);
    window.removeEventListener("error", hear);
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ server: "a ", owner: "v1" });
    button("Try again").click();
    await answer(asked.length - 1, many(2));
    expect(box("owner").querySelectorAll("input")).toHaveLength(2);
  });

  it("are asked for anew for another thing, though all it hangs on is the same", () => {
    const { asked, read } = source();
    const it = make(fields(read));
    it.show({ of: "1", data: { server: "a", owner: "v1" } });
    it.show({ of: "1", data: { server: "a", owner: "v1" } });
    expect(asked).toHaveLength(1);
    it.show({ of: "2", data: { server: "a", owner: "v1" } });
    expect(asked).toHaveLength(2);
    expect(asked[0]?.signal.aborted).toBe(true);
  });

  it("are each shape's own, though both have a field of one name", async () => {
    const [first, second] = [source(), source()];
    make([
      {
        name: "how",
        label: "How",
        kind: "shape",
        choices: [first, second].map(({ read }, i) => ({
          value: String(i),
          text: `Way ${String(i)}`,
          fields: [{ name: "owner", label: "Owner", kind: "choice", choices: { read } }],
        })),
      },
    ]).show({ data: { how: "0" } });
    await first.answer(0, many(2));
    box("how").querySelectorAll("input")[1]?.click();
    expect(second.asked).toHaveLength(1);
    expect(box("owner").querySelectorAll("input")).toHaveLength(0);
  });

  it("keep the focus at the button while they are asked for again", async () => {
    const { read, answer, fail } = source();
    make(fields(read)).show({ data: { server: "a" } });
    const quiet = (event: ErrorEvent): void => {
      event.preventDefault();
    };
    window.addEventListener("error", quiet);
    await fail(0);
    window.removeEventListener("error", quiet);
    await vi.waitFor(() => {
      expect(document.querySelector("[data-cp-live-regions]")?.textContent).toContain(
        "Owner: The choices could not be read.",
      );
    });
    const again = button("Try again");
    again.focus();
    again.click();
    expect(document.activeElement).toBe(again);
    again.click();
    await answer(1, many(2));
    expect(document.activeElement).toBe(box("owner").querySelector("input"));
  });

  it("are forgotten with a field that goes, and end with the form", async () => {
    const { asked, read } = source();
    make([
      { name: "on", label: "On", kind: "yes" },
      {
        name: "owner",
        label: "Owner",
        kind: "choice",
        choices: { read },
        when: (now) => now["on"] === true,
      },
    ]).show({ data: { on: true } });
    input("on").click();
    expect(asked[0]?.signal.aborted).toBe(true);
    input("on").click();
    expect(asked).toHaveLength(2);
    life.abort();
    expect(asked[1]?.signal.aborted).toBe(true);
    await turn();
  });

  it("are a row's own, by the row's values", async () => {
    const { asked, read, answer } = source();
    make([
      {
        name: "sites",
        label: "Sites",
        kind: "rows",
        one: "Site",
        add: "Add",
        key: "id",
        fields: [
          { name: "server", label: "Server", kind: "text" },
          { name: "owner", label: "Owner", kind: "choice", choices: { read, by: ["server"] } },
        ],
      },
    ]).show({
      data: {
        sites: [
          { id: 1, server: "a" },
          { id: 2, server: "b" },
        ],
      },
    });
    expect(asked.map(({ now }) => now["server"])).toEqual(["a", "b"]);
    await answer(1, many(2));
    const [first, second] = host.querySelectorAll("ol > li");
    expect(first?.querySelectorAll("input[type=radio]")).toHaveLength(0);
    expect(second?.querySelectorAll("input[type=radio]")).toHaveLength(2);
  });

  it("hang on a field of the row, else on one of the form", () => {
    const { asked, read } = source();
    make([
      { name: "region", label: "Region", kind: "text" },
      {
        name: "sites",
        label: "Sites",
        kind: "rows",
        one: "Site",
        add: "Add",
        key: "id",
        fields: [
          { name: "server", label: "Server", kind: "text" },
          {
            name: "owner",
            label: "Owner",
            kind: "choice",
            choices: { read, by: ["server", "region"] },
          },
        ],
      },
    ]).show({ data: { region: "x", sites: [{ id: 1, server: "a" }] } });
    expect(asked).toHaveLength(1);
    type("region", "y");
    expect(asked[1]?.form["region"]).toBe("y");
    const server = host.querySelector("ol input") as HTMLInputElement;
    server.value = "b";
    server.dispatchEvent(new InputEvent("input", { bubbles: true }));
    expect(asked[2]?.now["server"]).toBe("b");
    expect(asked).toHaveLength(3);
  });
});

describe("one of many", () => {
  const FIELD: Entry = { name: "repo", label: "Repository", kind: "choice", choices: many(40) };

  it("is a line that searches, and shows the choice by its name", async () => {
    make([FIELD]).show({ data: { repo: "v3" } });
    expect(input("repo").value).toBe("Repo 3");
    expect(input("repo").labels?.[0]?.textContent).toBe("Repository");
    type("repo", "39");
    expect(shown("repo")).toEqual(["v39"]);
    key("repo", "Enter");
    expect(input("repo").value).toBe("Repo 39");
    expect(bar()).toBe("1 unsaved change");
    input("repo").blur();
    await turn();
    expect(input("repo").value).toBe("Repo 39");
  });

  it("keeps what is being typed when the form is drawn anew, and takes another choice from outside", () => {
    const it = make([FIELD]);
    it.show({ of: "1", data: { repo: "v3" } });
    type("repo", "Rep");
    it.show({ of: "1", data: { repo: "v3" } });
    expect(input("repo").value).toBe("Rep");
    input("repo").blur();
    input("repo").focus();
    it.show({ of: "1", data: { repo: "v5" } });
    expect(input("repo").value).toBe("Repo 5");
  });

  it("goes back to the choice when what was typed is none, and is emptied only where it may be", async () => {
    const it = make([FIELD, { ...FIELD, name: "other", needed: true } as Entry]);
    it.show({ data: { repo: "v3", other: "v4" } });
    type("repo", "nothing like it");
    expect(await Promise.race([it.leave(), turn().then(() => "asks")])).toBe("asks");
    document.querySelector<HTMLElement>("dialog[open] button")?.click();
    input("repo").focus();
    input("repo").blur();
    expect(input("repo").value).toBe("Repo 3");
    type("repo", "");
    input("repo").blur();
    expect(bar()).toBe("1 unsaved change");
    type("other", "");
    input("other").blur();
    expect(input("other").value).toBe("Repo 4");
  });

  it("never takes one of two that have one name but from the list", () => {
    const choices = [...many(20), { value: "x1", text: "Akira" }, { value: "x2", text: "Akira" }];
    make([{ name: "repo", label: "Repository", kind: "choice", choices }]).show({
      data: { repo: "x2" },
    });
    input("repo").focus();
    input("repo").blur();
    expect(bar()).toBeUndefined();
    type("repo", "Repo 1");
    input("repo").blur();
    type("repo", "akira");
    input("repo").blur();
    expect(input("repo").value).toBe("Repo 1");
    type("repo", "akira");
    key("repo", "ArrowDown");
    key("repo", "Enter");
    expect(input("repo").value).toBe("Akira");
    expect(bar()).toBeUndefined();
  });

  it("says when nothing matches", () => {
    make([FIELD]).show({ data: {} });
    type("repo", "zzz");
    expect(box("repo").querySelector<HTMLElement>(".cp-empty")?.checkVisibility()).toBe(true);
  });

  it("works in a shadow tree", () => {
    const outer = document.createElement("div");
    document.body.append(outer);
    const inner = document.createElement("div");
    outer.attachShadow({ mode: "open" }).append(inner);
    form(inner, {
      name: "P",
      fields: [FIELD, { ...FIELD, name: "all", kind: "choices" } as Entry],
      save: () => Promise.resolve(undefined),
      signal: life.signal,
    }).show({ data: {} });
    expect([...inner.querySelectorAll("input")].map((one) => one.getAttribute("role"))).toEqual([
      "combobox",
      "combobox",
    ]);
    outer.remove();
  });

  it("takes a name that was typed whole, and skips what is closed", async () => {
    make([FIELD], {
      check: () =>
        Promise.resolve({ fields: { repo: { closed: [{ value: "v5", text: "Gone." }] } } }),
    }).show({ data: {} });
    type("repo", "repo 7");
    input("repo").blur();
    expect(bar()).toBe("1 unsaved change");
    expect(input("repo").value).toBe("Repo 7");
    await vi.waitFor(() => {
      expect(box("repo").querySelector("[data-value=v5]")?.getAttribute("aria-disabled")).toBe(
        "true",
      );
    });
    expect(box("repo").querySelector("[data-value=v5]")?.textContent).toContain("Gone.");
    type("repo", "repo 5");
    input("repo").blur();
    expect(input("repo").value).toBe("Repo 7");
  });

  it("keeps what stands there and is no choice", () => {
    make([FIELD]).show({ data: { repo: "old" } });
    expect(input("repo").value).toBe("old");
    expect(box("repo").querySelector("[data-value=old]")?.textContent).toContain("No longer there");
    input("repo").focus();
    input("repo").blur();
    expect(input("repo").value).toBe("old");
    expect(bar()).toBeUndefined();
  });
});

describe("several of many", () => {
  const FIELD: Entry = {
    name: "repos",
    label: "Repositories",
    kind: "choices",
    choices: many(40, (i) => ({ group: i % 2 === 0 ? "Even" : "Odd" })),
  };

  it("are named in what is said and on the button that removes one", async () => {
    make([FIELD]).show({ data: { repos: ["v1"] } });
    const remove = box("repos").querySelector<HTMLElement>(".cp-token button");
    expect(remove?.getAttribute("aria-label")).toBe("Remove Repo 1");
    type("repos", "repo 12");
    key("repos", "ArrowDown");
    key("repos", "Enter");
    await vi.waitFor(() => {
      expect(told()).toContain("Repo 12");
    });
    remove?.click();
    await vi.waitFor(() => {
      expect(told()).toContain("Repo 1 ");
    });
  });

  it("are never what was only typed", async () => {
    const sent: Saving[] = [];
    make([{ name: "name", label: "Name", kind: "text" }, FIELD], {
      save: (saving) => {
        sent.push(saving);
        return Promise.resolve(undefined);
      },
    }).show({ data: { name: "", repos: ["v1"] } });
    type("name", "A");
    type("repos", "repo 1");
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ name: "A", repos: ["v1"] });
    expect(input("repos").value).toBe("");
  });

  it("are chips by their names, with a line that searches", () => {
    make([FIELD]).show({ data: { repos: ["v1", "gone"] } });
    const names = (): string[] =>
      [...box("repos").querySelectorAll(".cp-token")].map((one) => one.textContent);
    expect(names()).toEqual(["Repo 1", "gone"]);
    type("repos", "repo 12");
    expect(shown("repos")).toEqual(["v12"]);
    key("repos", "ArrowDown");
    key("repos", "Enter");
    expect(names()).toEqual(["Repo 1", "gone", "Repo 12"]);
    expect(box("repos").querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Even");
    expect(bar()).toBe("1 unsaved change");
  });
});

describe("what is stored and no choice any more", () => {
  it("stays in view, says so, and goes only by hand", async () => {
    const sent: Saving[] = [];
    make(
      [
        { name: "one", label: "One", kind: "choice", choices: many(2) },
        { name: "some", label: "Some", kind: "choices", choices: many(2) },
      ],
      {
        save: (saving) => {
          sent.push(saving);
          return Promise.resolve(undefined);
        },
      },
    ).show({ data: { one: "old", some: ["v1", "gone"] } });
    expect(box("one").querySelector<HTMLInputElement>("input:checked")?.value).toBe("old");
    expect(box("one").textContent).toContain("No longer there");
    box("some").querySelector<HTMLInputElement>("input[value=v0]")?.click();
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ one: "old", some: ["gone", "v0", "v1"] });
    box("some").querySelector<HTMLInputElement>("input[value=gone]")?.click();
    expect(box("some").textContent).not.toContain("No longer there");
  });
});

describe("the headings of choices", () => {
  const choices: readonly Choice[] = [
    { value: "a", text: "A", group: "One" },
    { value: "b", text: "B", group: "Two" },
    { value: "any", text: "Any" },
  ];

  it("stand over boxes, with what has none before them", () => {
    make([{ name: "x", label: "X", kind: "choices", choices }]).show({ data: {} });
    expect(box("x").textContent).toBe("XAnyOneATwoB");
    expect(
      [...box("x").querySelectorAll("fieldset fieldset legend")].map((one) => one.textContent),
    ).toEqual(["One", "Two"]);
  });

  it("stand over a few beside each other", () => {
    make([{ name: "x", label: "X", kind: "choice", choices }]).show({ data: {} });
    expect(box("x").querySelectorAll("fieldset fieldset")).toHaveLength(2);
  });

  it("stand in a menu", () => {
    const six = [...choices, ...many(4, () => ({ group: "Two" }))];
    make([{ name: "x", label: "X", kind: "choice", choices: six }]).show({ data: { x: "b" } });
    expect(
      [...box("x").querySelectorAll("optgroup")].map((one) => [one.label, one.children.length]),
    ).toEqual([
      ["One", 1],
      ["Two", 5],
    ]);
    expect(input("x").value).toBe("b");
  });
});
