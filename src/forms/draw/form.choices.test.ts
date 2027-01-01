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
  const asked: { now: Values; signal: AbortSignal }[] = [];
  const answers: PromiseWithResolvers<readonly Choice[]>[] = [];
  return {
    asked,
    read: (now: Values, signal: AbortSignal) => {
      asked.push({ now, signal });
      const one = Promise.withResolvers<readonly Choice[]>();
      answers.push(one);
      return one.promise;
    },
    answer: async (n: number, choices: readonly Choice[]): Promise<void> => {
      answers[n]?.resolve(choices);
      await turn();
    },
    /** Whoever types is given a pause before the next question goes out. */
    questions: (n: number): Promise<void> =>
      vi.waitFor(() => {
        expect(asked).toHaveLength(n);
      }),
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

  it("say nothing of none while they are on their way", async () => {
    const { read, answer } = source();
    const field: Entry = { name: "may", label: "May", kind: "choices", choices: { read } };
    make([field]).show({ data: { may: [] } });
    expect(box("may").textContent).toContain("Reading the choices");
    expect(box("may").textContent).not.toContain("nothing to choose");
    await answer(0, []);
    expect(box("may").textContent).toContain("nothing to choose");
  });

  it("get the focus when they come, where somebody was led to their field before", async () => {
    const { read, answer } = source();
    const field: Entry = { name: "may", label: "May", kind: "choices", choices: { read } };
    const made = make([{ name: "name", label: "Name", kind: "text" }, field]);
    made.show({ data: { may: ["v1"] } });
    expect(made.point("may")).toBe(true);
    await answer(0, many(3));
    expect(box("may").contains(document.activeElement)).toBe(true);
  });

  it("are asked for once, with the values they hang on", async () => {
    const { asked, read, answer } = source();
    make(fields(read)).show({ data: { server: "a", owner: "v1" }, secrets: { token: "usable" } });
    expect(asked.map(({ now }) => now)).toEqual([{ server: "a" }]);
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
    const { asked, read, answer, questions } = source();
    make(fields(read)).show({ data: { server: "a", owner: "v1" } });
    type("server", "b");
    expect(asked[0]?.signal.aborted).toBe(true);
    type("server", "bc");
    type("server", "bcd");
    await questions(2);
    expect(asked[1]?.now).toEqual({ server: "bcd" });
    await answer(1, many(2));
    await answer(0, many(4));
    expect(box("owner").querySelectorAll("input")).toHaveLength(2);
  });

  it("say nothing of a question that nobody waits for any more", async () => {
    const { read, fail, questions } = source();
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
    await questions(2);
    other.abort();
    await fail(1);
    // What is said goes out a moment later.
    await new Promise((done) => setTimeout(done, 200));
    expect(errors).toEqual([]);
    expect(told()).not.toContain("could not be read");
  });

  it("keep what stands there when nobody answers, and can be asked for again", async () => {
    const { asked, read, answer, fail, questions } = source();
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
    await questions(2);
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

  it("take a choice that comes twice as one, and a stored number for its text", async () => {
    const { read, answer } = source();
    make([
      ...fields(read),
      { name: "nr", label: "Nr", kind: "choice", choices: [{ value: "1", text: "One" }] },
    ]).show({ data: { server: "a", owner: "v1", nr: 1 } });
    await answer(0, [...many(3), { value: "v1", text: "Repo 1" }]);
    expect(box("owner").querySelectorAll("input")).toHaveLength(3);
    expect(input("nr").checked).toBe(true);
    expect(box("nr").textContent).not.toContain("No longer there");
  });

  it("are asked for once by all that ask the same, and by none any more once the last has gone", async () => {
    const { asked, read, answer } = source();
    const it = make([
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
    ]);
    const site = (id: number): Values => ({ id, server: "a" });
    it.show({ of: "1", data: { sites: [site(1), site(2), site(3)] }, version: "1" });
    expect(asked).toHaveLength(1);
    it.show({ of: "1", data: { sites: [site(3)] }, version: "2" });
    expect(asked[0]?.signal.aborted).toBe(false);
    await answer(0, many(2));
    expect(host.querySelectorAll("ol input[type=radio]")).toHaveLength(2);
    it.show({ of: "2", data: { sites: [] } });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.signal.aborted).toBe(true);
  });

  it("give the focus back to the field that had it", async () => {
    const { read, answer } = source();
    const it = make(fields(read));
    it.show({ of: "1", data: { server: "a", owner: "v1" }, version: "1" });
    await answer(0, many(20));
    input("owner").focus();
    it.show({ of: "1", data: { server: "b", owner: "v1" }, version: "2" });
    await vi.waitFor(async () => {
      await answer(1, many(20));
      expect(input("owner").value).toBe("Repo 1");
    });
    expect(document.activeElement).toBe(input("owner"));
  });

  it("say so when there are none", async () => {
    const { read, answer } = source();
    make(fields(read)).show({ data: { server: "a" } });
    await answer(0, []);
    expect(box("owner").textContent).toBe("OwnerThere is nothing to choose from.");
  });

  it("hang on a field that they are given, else it is a mistake", () => {
    const { read } = source();
    const hangs = (by: readonly string[]) => () =>
      make([
        { name: "token", label: "Token", kind: "secret" },
        { name: "owner", label: "Owner", kind: "choice", choices: { read, by } },
      ]);
    expect(hangs(["token"])).toThrow(TypeError);
    expect(hangs(["server"])).toThrow(TypeError);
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

  it("hang on a field of the row, else on one of the form", async () => {
    const { asked, read, questions } = source();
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
    await questions(2);
    expect(asked[1]?.now).toEqual({ server: "a", region: "y" });
    const server = host.querySelector("ol input") as HTMLInputElement;
    server.value = "b";
    server.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await questions(3);
    expect(asked[2]?.now).toEqual({ server: "b", region: "y" });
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

  it("keeps what names no choice, says so, and saves nothing until it is right", async () => {
    const sent: Saving[] = [];
    make([FIELD], {
      save: (saving) => {
        sent.push(saving);
        return Promise.resolve(undefined);
      },
    }).show({ data: { repo: "v3" } });
    type("repo", "39");
    input("repo").blur();
    expect(input("repo").value).toBe("39");
    expect(box("repo").textContent).toContain("Choose one from the list.");
    button("Save").click();
    await turn();
    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(input("repo"));
    type("repo", "repo 39 ");
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ repo: "v39" });
    expect(box("repo").textContent).not.toContain("Choose one from the list.");
    type("repo", "zzz");
    input("repo").blur();
    button("Discard").click();
    expect(input("repo").value).toBe("Repo 39");
    expect(box("repo").textContent).not.toContain("Choose one from the list.");
  });

  it("shows every choice to whoever comes back to it", () => {
    make([FIELD]).show({ data: { repo: "v12" } });
    input("repo").focus();
    expect(shown("repo")).toHaveLength(40);
    type("repo", "12");
    expect(shown("repo")).toEqual(["v12"]);
    key("repo", "Enter");
    expect(box("repo").querySelector(":popover-open")).toBeNull();
    input("repo").click();
    expect(shown("repo")).toHaveLength(40);
  });

  it("takes back with Escape what was typed, and leaves the next one to the dialog", () => {
    const asked = vi.fn(() => Promise.resolve(undefined));
    make([FIELD], { each: true, save: asked }).show({ data: { repo: "v12" } });
    const escape = (more: KeyboardEventInit = {}): boolean => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        ...more,
        bubbles: true,
        cancelable: true,
      });
      input("repo").dispatchEvent(event);
      return event.defaultPrevented;
    };
    type("repo", "zz");
    expect([escape(), input("repo").value]).toEqual([true, "zz"]);
    // An input method's own Escape drops its candidate.
    expect([escape({ isComposing: true }), input("repo").value]).toEqual([false, "zz"]);
    expect([escape(), input("repo").value]).toEqual([true, "Repo 12"]);
    expect([escape(), input("repo").value]).toEqual([false, "Repo 12"]);
    type("repo", "zz");
    input("repo").blur();
    expect(box("repo").textContent).toContain("Choose one from the list.");
    input("repo").focus();
    escape();
    escape();
    expect(box("repo").textContent).not.toContain("Choose one from the list.");
    input("repo").blur();
    expect(asked).not.toHaveBeenCalled();
  });

  it("takes a name as the line can hold it", async () => {
    const choices = [
      ...many(20),
      { value: "two", text: "Two\nlines" },
      { value: "end", text: "At the end " },
      { value: "none", text: "" },
    ];
    const it = make([{ name: "repo", label: "Repository", kind: "choice", choices, needed: true }]);
    it.show({ data: { repo: "two" } });
    input("repo").focus();
    input("repo").blur();
    expect(await it.leave()).toBe(true);
    type("repo", "at the end");
    input("repo").blur();
    expect(bar()).toBe("1 unsaved change");
    expect(box("repo").textContent).not.toContain("Choose one from the list.");
    type("repo", " ");
    input("repo").blur();
    expect(input("repo").value).toBe("At the end ");
  });

  it("goes back to the choice when it is emptied where it may not be", async () => {
    const it = make([FIELD, { ...FIELD, name: "other", needed: true } as Entry]);
    it.show({ data: { repo: "v3", other: "v4" } });
    type("repo", "nothing like it");
    expect(await Promise.race([it.leave(), turn().then(() => "asks")])).toBe("asks");
    document.querySelector<HTMLElement>("dialog[open] button")?.click();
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
    expect(box("repo").textContent).toContain("Choose one from the list.");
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
    expect(box("repo").textContent).toContain("Choose one from the list.");
    expect(bar()).toBe("1 unsaved change");
  });

  it("keeps what stands there and is no choice", () => {
    make([FIELD]).show({ data: { repo: "old" } });
    expect(input("repo").value).toBe("old");
    const line = [...box("repo").querySelectorAll<HTMLElement>(".cp-help")].find(
      (one) => one.textContent === "old: No longer there",
    );
    expect(line?.checkVisibility()).toBe(true);
    expect(input("repo").getAttribute("aria-describedby")?.split(" ")).toContain(line?.id);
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
    type("repos", "repo");
    button("Save").click();
    await turn();
    expect(sent).toEqual([]);
    expect(input("repos").value).toBe("repo");
    expect(box("repos").textContent).toContain("Choose one from the list.");
    // The whole name of one counts without its Enter, and of one that is
    // chosen already it is no second one.
    for (const name of ["repo 12", "Repo 1"]) {
      type("repos", name);
      input("repos").blur();
      expect(input("repos").value).toBe("");
      expect(box("repos").textContent).not.toContain("Choose one from the list.");
    }
    button("Save").click();
    await turn();
    expect(sent[0]?.values).toEqual({ name: "A", repos: ["v1", "v12"] });
  });

  it("are told apart by every letter", () => {
    const choices = [
      ...many(20),
      { value: "Main", text: "Main" },
      { value: "main", text: "main" },
      { value: " x ", text: "x" },
    ];
    make([{ ...FIELD, choices } as Entry]).show({ data: { repos: ["Main"] } });
    const press = (value: string): void => {
      input("repos").focus();
      [...box("repos").querySelectorAll<HTMLElement>("[role=option]")]
        .find((one) => one.dataset["value"] === value)
        ?.click();
    };
    press("main");
    press(" x ");
    expect(
      [...box("repos").querySelectorAll<HTMLElement>(".cp-token")].map(
        (one) => one.dataset["value"],
      ),
    ).toEqual(["Main", "main", " x "]);
  });

  it("are another shape's own where both have a field of one name", () => {
    const people = (who: string): readonly Choice[] =>
      Array.from({ length: 20 }, (_, i) => ({ value: String(i), text: `${who} ${String(i)}` }));
    make([
      {
        name: "how",
        label: "How",
        kind: "shape",
        choices: ["Ada", "Ken"].map((who, i) => ({
          value: String(i),
          text: who,
          fields: [{ name: "who", label: "Who", kind: "choices", choices: people(who) }],
        })),
      },
    ]).show({ data: { how: "0", who: ["1"] } });
    expect(box("who").querySelector(".cp-token")?.textContent).toBe("Ada 1");
    box("how").querySelectorAll("input")[1]?.click();
    expect(box("who").querySelector(".cp-token")?.textContent).toBe("Ken 1");
  });

  it("are chips by their names, with a line that searches", () => {
    make([FIELD]).show({ data: { repos: ["v1", "gone"] } });
    const names = (): string[] =>
      [...box("repos").querySelectorAll(".cp-token")].map((one) => one.textContent);
    expect(names()).toEqual(["Repo 1", "gone"]);
    expect(box("repos").textContent).toContain("gone: No longer there");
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
