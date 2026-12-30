import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installAnnouncer } from "../../feedback/announce/announce.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import type { Entry, FieldOf } from "./fields.js";
import { form, type Form, type FormOptions, type SaveAnswer, type Saving } from "./form.js";
import type { Values } from "./model.js";

useSystemSheet();

let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  installAnnouncer({ signal: life.signal });
});
afterEach(() => {
  life.abort();
  host.remove();
});

type Rows = FieldOf<"rows">;
const SITES: Rows = {
  name: "sites",
  label: "Sites",
  kind: "rows",
  one: "Site",
  add: "Add a site",
  key: "id",
  ordered: true,
  title: ({ address }) => (address === "" ? undefined : (address as string)),
  start: { address: "", limit: 1e9 },
  fields: [
    { name: "address", label: "Address", kind: "text", needed: true },
    { name: "limit", label: "Limit", kind: "amount", of: "bytes", unit: "GB" },
    { name: "key", label: "Key", kind: "secret" },
    {
      name: "proxy",
      label: "By the proxy",
      kind: "yes",
      when: (_, all) => all["proxies"] === true,
    },
  ],
};
const FIELDS: readonly Entry[] = [{ name: "proxies", label: "Proxies", kind: "yes" }, SITES];
const DATA = {
  proxies: false,
  sites: [
    { id: 1, address: "one", limit: 1e9 },
    { id: 2, address: "two", limit: 2e9 },
    { id: 3, address: "three", limit: 3e9 },
  ],
};
const SECRETS = { "sites[0].key": "usable", "sites[2].key": "again" } as const;

const make = (options: Partial<FormOptions> = {}): Form =>
  form(host, {
    name: "Profile",
    fields: FIELDS,
    save: () => Promise.resolve(undefined),
    signal: life.signal,
    ...options,
  });
const rows = (within: ParentNode = host): HTMLElement[] => [
  ...within.querySelectorAll<HTMLElement>("ol > li"),
];
const titles = (within: ParentNode = host): (string | undefined)[] =>
  rows(within).map((row) => row.dataset["name"]);
const row = (i: number): HTMLElement => rows()[i] as HTMLElement;
/** The control with this label in a row. */
const input = (within: HTMLElement, label: string): HTMLInputElement =>
  [...within.querySelectorAll("label")].find((one) => one.textContent.startsWith(label))
    ?.control as HTMLInputElement;
const type = (within: HTMLElement, label: string, text: string): void => {
  const el = input(within, label);
  el.focus();
  el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const typeSecret = (within: HTMLElement, text: string): void => {
  const el = within.querySelector("input[type=password]") as HTMLInputElement;
  el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const button = (label: string, within: HTMLElement = host): HTMLButtonElement =>
  [...within.querySelectorAll("button")].find(
    (one) => one.textContent.trim() === label || one.getAttribute("aria-label") === label,
  ) as HTMLButtonElement;
const errors = (within: HTMLElement = host): string[] =>
  [...within.querySelectorAll(".cp-field-error")].map((one) => one.textContent);
const bar = (): string | undefined =>
  host.querySelector(".cp-savebar [data-part=count]")?.textContent;
const turn = (): Promise<void> => new Promise((done) => setTimeout(done));
const said = (): string =>
  [...document.querySelectorAll("[data-cp-live-regions] > *")].map((r) => r.textContent).join("|");
const hears = (text: string): Promise<void> =>
  vi.waitFor(() => {
    expect(said()).toContain(text);
  });
const plain = (values: unknown): unknown => JSON.parse(JSON.stringify(values ?? null));
/** Saves by the button, and answers what went out with `answer`. */
const saved = async (options: Partial<FormOptions> = {}, answer?: (sent: Saving) => SaveAnswer) => {
  const sent: Saving[] = [];
  const it = make({
    ...options,
    save: (saving) => {
      sent.push(saving);
      return Promise.resolve(answer?.(plain(saving) as Saving));
    },
  });
  const press = async (): Promise<Saving> => {
    (button("Save") ?? button("Save over it")).click();
    await turn();
    await turn();
    return plain(sent.at(-1)) as Saving;
  };
  return { it, sent, press };
};

describe("the rows of a list", () => {
  it("each have their fields and a name, and are counted by what is changed in them", () => {
    make().show({ data: DATA, secrets: SECRETS });
    expect(titles()).toEqual(["one", "two", "three"]);
    expect(rows().map((one) => input(one, "Address").value)).toEqual(["one", "two", "three"]);
    expect(row(0).textContent).toContain("Saved");
    expect(row(1).textContent).toContain("Not set");
    type(row(1), "Address", "zwei");
    type(row(1), "Limit", "4");
    expect(bar()).toBe("2 unsaved changes");
    expect(titles()).toEqual(["one", "zwei", "three"]);
    button("Discard").click();
    expect(input(row(1), "Address").value).toBe("two");
  });

  it("go out with their ids, and with the paths of the secrets to be removed", async () => {
    const { it, press } = await saved();
    it.show({ data: DATA, secrets: SECRETS });
    type(row(1), "Address", "zwei");
    button("Remove", row(0).querySelector("fieldset") as HTMLElement).click();
    expect(await press()).toEqual({
      whole: {
        proxies: false,
        sites: DATA.sites.map((one) => (one.id === 2 ? { ...one, address: "zwei" } : one)),
      },
      values: {
        proxies: false,
        sites: [
          { id: 1, address: "one", limit: 1e9 },
          { id: 2, address: "zwei", limit: 2e9 },
          { id: 3, address: "three", limit: 3e9 },
        ],
      },
      clear: ["sites[0].key"],
      answers: {},
    });
  });

  it("show a field by what stands in the form around them", () => {
    make().show({ data: DATA });
    expect(input(row(0), "By the proxy")).toBeUndefined();
    input(host, "Proxies").click();
    expect(rows().every((one) => input(one, "By the proxy") !== undefined)).toBe(true);
  });

  it("take another one, which has the focus and stays the same one once it has an id", async () => {
    const { it, press } = await saved({}, ({ values }) => ({
      saved: {
        data: {
          ...values,
          sites: (values["sites"] as readonly Values[]).map((one, i) => ({ id: i + 1, ...one })),
        },
        secrets: { "sites[3].key": "usable" },
      },
    }));
    it.show({ data: DATA });
    button("Add a site").click();
    const added = row(3);
    expect(titles()).toEqual(["one", "two", "three", "Site 4"]);
    expect(document.activeElement).toBe(input(added, "Address"));
    expect(bar()).toBe("1 unsaved change");
    type(added, "Address", "four");
    button("Set", added).click();
    typeSecret(added, "k");
    const sent = await press();
    expect((sent.values["sites"] as readonly Values[])[3]).toEqual({
      address: "four",
      limit: 1e9,
      key: "k",
    });
    expect(bar()).toBeUndefined();
    expect(row(3)).toBe(added);
    type(added, "Address", "vier");
    expect(((await press()).values["sites"] as readonly Values[])[3]).toEqual({
      id: 4,
      address: "vier",
      limit: 1e9,
    });
    it.show({ data: { sites: [{ id: 4, address: "cuatro" }] } });
    expect(row(0)).toBe(added);
    expect(input(added, "Address").value).toBe("cuatro");
  });

  it("say nothing of what is still to be filled in to somebody who only passes by", () => {
    const fields = SITES.fields.map((field) => ({ ...field, needed: true }));
    make({ fields: [{ ...SITES, fields }] }).show({ data: DATA });
    button("Add a site").click();
    row(3).querySelector<HTMLInputElement>("input[type=password]")?.focus();
    input(row(3), "Limit").focus();
    expect(errors()).toEqual([]);
    type(row(3), "Limit", "x");
    type(row(3), "Address", "a");
    type(row(3), "Address", "");
    expect(errors(row(3))).toHaveLength(1);
    expect(errors(row(3))[0]).toContain("Enter an amount");
  });

  it("wait for Save though a tick is saved at once elsewhere", async () => {
    const sent: Saving[] = [];
    make({
      each: true,
      save: (saving) => {
        sent.push(saving);
        return Promise.resolve(undefined);
      },
    }).show({ data: { ...DATA, proxies: true } });
    input(row(0), "By the proxy").click();
    await turn();
    expect(sent).toHaveLength(0);
    expect(bar()).toBe("1 unsaved change");
    input(host, "Proxies").click();
    await turn();
    expect(sent).toHaveLength(1);
  });

  it("go with their button, which leaves the focus at the next one's, and come back", async () => {
    make().show({ data: DATA });
    button("Remove two").click();
    expect(titles()).toEqual(["one", "three"]);
    expect(document.activeElement).toBe(button("Remove three"));
    await hears("two removed");
    expect(bar()).toBe("1 unsaved change");
    button("Remove three").click();
    expect(document.activeElement).toBe(button("Remove one"));
    button("Remove one").click();
    expect(document.activeElement).toBe(button("Add a site"));
    button("Discard").click();
    expect(titles()).toEqual(["one", "two", "three"]);
  });

  it("change places, with the focus and all that was typed into them", async () => {
    const { it, press } = await saved();
    it.show({ data: DATA, secrets: SECRETS });
    type(row(0), "Limit", "5 Gx");
    const first = row(0);
    const down = button("Move one down");
    down.focus();
    down.click();
    expect(titles()).toEqual(["two", "one", "three"]);
    expect(document.activeElement).toBe(down);
    expect(row(1)).toBe(first);
    expect(input(first, "Limit").value).toBe("5 Gx");
    expect(errors(first)).toHaveLength(1);
    await hears("one, position 2 of 3");
    expect(button("Move two up").getAttribute("aria-disabled")).toBe("true");
    type(first, "Limit", "500 MB");
    type(first, "Address", "eins");
    const { values } = await press();
    expect(values["sites"]).toEqual([
      { id: 2, address: "two", limit: 2e9 },
      { id: 1, address: "eins", limit: 5e8 },
      { id: 3, address: "three", limit: 3e9 },
    ]);
  });

  it("are no more than there may be, and at least one where one is needed", async () => {
    make({ fields: [{ ...SITES, most: 1, needed: true }], submit: "Create" }).show({ data: {} });
    button("Create").click();
    await turn();
    expect(errors()).toEqual(["Fill this in."]);
    expect(document.activeElement).toBe(button("Add a site"));
    button("Add a site").click();
    expect(errors()).toEqual([]);
    expect(button("Add a site").disabled).toBe(true);
  });

  it("that are stored and more than there may be stop a save until some are gone", async () => {
    const { it, sent, press } = await saved({ fields: [{ ...SITES, most: 2 }] });
    it.show({ data: DATA });
    type(row(0), "Address", "eins");
    await press();
    expect(errors()).toEqual(["Remove some: at most 2."]);
    expect(sent).toHaveLength(0);
    button("Remove three").click();
    expect((await press()).values["sites"]).toHaveLength(2);
  });

  it("cannot be changed while their list is closed", () => {
    make({ fields: [{ ...SITES, closed: () => "Another program keeps them." }] }).show({
      data: DATA,
    });
    const controls = [...host.querySelectorAll("button, input")];
    expect(controls).not.toHaveLength(0);
    expect(controls.filter((one) => one.matches(":enabled"))).toEqual([]);
    expect(host.textContent).toContain("Another program keeps them.");
  });
});

describe("what is wrong in a row", () => {
  it("stands at its field and goes along with the row", async () => {
    const { it, press } = await saved({}, () => ({
      refused: [
        { field: "sites[1].address", text: "Nobody answers there." },
        { field: "sites[2].limit", text: "Too much." },
        { field: "sites[0]", text: "It is there twice." },
      ],
    }));
    it.show({ data: DATA });
    type(row(1), "Address", "zwei");
    await press();
    expect(errors(row(1))).toEqual(["Nobody answers there."]);
    const list = host.querySelector("[data-part=summary]") as HTMLElement;
    expect([...list.querySelectorAll("li")].map((one) => one.textContent)).toEqual([
      "Site 1: It is there twice.",
      "Site 2, Address",
      "Site 3, Limit",
    ]);
    button("Move zwei up").click();
    expect(errors(row(0))).toEqual(["Nobody answers there."]);
    type(row(0), "Address", "deux");
    expect(errors(row(0))).toEqual([]);
    expect(errors(row(2))).toEqual(["Too much."]);
    list.querySelectorAll("a")[1]?.click();
  });

  it("is found by the check, by the place the row had when it was asked", async () => {
    make({
      check: ({ values }) =>
        Promise.resolve({
          fields: Object.fromEntries(
            (values["sites"] as readonly Values[]).flatMap(({ address }, i) =>
              address === "bad" ? [[`sites[${String(i)}].address`, { text: "Not this one." }]] : [],
            ),
          ),
        }),
    }).show({ data: DATA });
    type(row(2), "Address", "bad");
    await new Promise((done) => setTimeout(done, 450));
    expect(errors(row(2))).toEqual(["Not this one."]);
    button("Move bad up").click();
    expect(errors(row(1))).toEqual(["Not this one."]);
  });

  it("is said of a row that is gone by its place", async () => {
    let answer: (a: SaveAnswer) => void = () => undefined;
    make({
      save: () =>
        new Promise((done) => {
          answer = done;
        }),
    }).show({ data: DATA });
    type(row(1), "Address", "zwei");
    button("Save").click();
    await turn();
    button("Remove zwei").click();
    answer({ refused: [{ field: "sites[1].address", text: "Nobody answers there." }] });
    await turn();
    await turn();
    expect(errors()).toEqual([]);
    expect(host.querySelector("[data-part=summary]")).toBeNull();
  });
});

describe("rows that somebody else has changed", () => {
  const theirs = (sites: readonly Values[]): Parameters<Form["show"]>[0] => ({
    data: { ...DATA, sites },
    version: "2",
  });

  it("are taken where one has not touched them, and stay the same rows", () => {
    const it = make();
    it.show({ data: DATA, version: "1" });
    type(row(0), "Address", "eins");
    const [first, second] = [row(0), row(1)];
    const [one, two] = DATA.sites as unknown as [Values, Values];
    it.show(theirs([{ id: 9, address: "nine" }, { ...two, limit: 7e9 }, one]));
    expect(titles()).toEqual(["nine", "two", "eins"]);
    expect(row(1)).toBe(second);
    expect(row(2)).toBe(first);
    expect(input(second, "Limit").value).toBe("7");
    expect(bar()).toBe("1 unsaved change");
  });

  it("and are gone there stay where one has changed them, and are asked about", async () => {
    const { it, sent } = await saved();
    it.show({ data: DATA, version: "1" });
    type(row(1), "Address", "zwei");
    it.show(theirs([DATA.sites[0] as Values, DATA.sites[2] as Values]));
    expect(titles()).toEqual(["one", "zwei", "three"]);
    expect(row(1).textContent).toContain("Removed elsewhere.");
    await hears("Site 2: Removed elsewhere.");
    button("Save over it").click();
    await turn();
    await turn();
    const { values } = (plain(sent) as Saving[]).at(-1) as Saving;
    // It is a new one there, so it goes without the number of the old one.
    expect((values["sites"] as readonly Values[])[1]).toEqual({ address: "zwei", limit: 2e9 });
    expect(row(1).textContent).not.toContain("Removed elsewhere.");
  });

  it("and are gone there no longer say so once they are back, or are removed here too", () => {
    const [one, two, three] = DATA.sites as unknown as [Values, Values, Values];
    const it = make();
    it.show({ data: DATA, version: "1" });
    type(row(1), "Address", "zwei");
    it.show(theirs([one, three]));
    expect(button("Save over it")).toBeDefined();
    it.show({ ...theirs([one, two, three]), version: "3" });
    expect(host.textContent).not.toContain("Removed elsewhere.");
    it.show({ ...theirs([one, three]), version: "4" });
    button("Remove zwei").click();
    expect(button("Save over it")).toBeUndefined();
  });

  it("and stand in another order there and here are asked about", () => {
    const [one, two, three] = DATA.sites as unknown as [Values, Values, Values];
    const it = make();
    it.show({ data: DATA, version: "1" });
    button("Move three up").click();
    it.show(theirs([two, one, three]));
    expect(titles()).toEqual(["one", "three", "two"]);
    expect(host.textContent).toContain("Somebody else has changed this list too.");
    expect(button("Save over it")).toBeDefined();
  });

  it("and are gone there are asked about before they are sent, when the save finds it out", async () => {
    let version = 2;
    const sent: Saving[] = [];
    make({
      save: (saving) => {
        sent.push(saving);
        return Promise.resolve(
          saving.version === String(version)
            ? undefined
            : { newer: { ...theirs([DATA.sites[0] as Values]), version: String(version) } },
        );
      },
    }).show({ data: DATA, version: "1" });
    type(row(1), "Address", "zwei");
    button("Save").click();
    await turn();
    await turn();
    expect(titles()).toEqual(["one", "zwei"]);
    expect(sent).toHaveLength(1);
    version = 2;
    button("Save over it").click();
    await turn();
    expect((plain(sent[1]) as Saving).values["sites"]).toHaveLength(2);
  });

  it("and are gone there go at once, before the save is sent again", async () => {
    let sent = 0;
    make({
      save: () =>
        (sent += 1) === 1
          ? Promise.resolve({ newer: theirs([DATA.sites[0] as Values]) })
          : new Promise(() => undefined),
    }).show({ data: DATA, version: "1" });
    type(row(0), "Address", "eins");
    button("Save").click();
    await turn();
    await turn();
    expect(sent).toBe(2);
    expect(titles()).toEqual(["eins"]);
  });

  it("say what stands there where both changed the same field", () => {
    const it = make();
    it.show({ data: DATA, version: "1" });
    type(row(1), "Address", "zwei");
    button("Move zwei up").click();
    it.show(
      theirs([
        DATA.sites[0] as Values,
        { ...DATA.sites[1], address: "deux" },
        DATA.sites[2] as Values,
      ]),
    );
    expect(titles()).toEqual(["zwei", "one", "three"]);
    expect(row(0).textContent).toContain("Saved elsewhere as deux");
  });
});

describe("a list whose rows have no id", () => {
  const RULES: Rows = {
    name: "rules",
    label: "Rules",
    kind: "rows",
    one: "Rule",
    add: "Add a rule",
    fields: [
      { name: "from", label: "From", kind: "text" },
      { name: "to", label: "To", kind: "text" },
    ],
  };

  it("is one value, whose rows stay the same through a save", async () => {
    const { it, press } = await saved({ fields: [RULES] }, ({ values }) => ({
      saved: { data: values },
    }));
    it.show({ data: { rules: [{ from: "a", to: "b" }] } });
    button("Add a rule").click();
    type(row(1), "From", "c");
    expect(bar()).toBe("1 unsaved change");
    const [first, second] = rows();
    expect((await press()).values).toEqual({ rules: [{ from: "a", to: "b" }, { from: "c" }] });
    expect(rows()).toEqual([first, second]);
    expect(row(1)).toBe(second);
    expect(bar()).toBeUndefined();
  });

  it("holds no secret, since it could go to another row", () => {
    const fields: Entry[] = [{ ...RULES, fields: [{ name: "key", label: "Key", kind: "secret" }] }];
    expect(() => make({ fields })).toThrow(TypeError);
    const known: Entry = { ...SITES, key: "key" };
    expect(() => make({ fields: [known] })).toThrow(TypeError);
    const nested: Entry[] = [
      {
        ...RULES,
        fields: [
          { ...SITES, name: "inner" },
          { name: "from", label: "F", kind: "text" },
        ],
      },
    ];
    expect(() => make({ fields: nested })).toThrow(TypeError);
  });
});

describe("what a row hides", () => {
  const list = (key?: string): Entry[] => [
    { name: "all", label: "All", kind: "yes" },
    {
      name: "sites",
      label: "Sites",
      kind: "rows",
      one: "Site",
      add: "Add a site",
      ...(key !== undefined && { key }),
      fields: [
        { name: "address", label: "Address", kind: "text" },
        {
          name: "note",
          label: "Note",
          kind: "text",
          when: (_, form) => form["all"] === true,
        },
        ...(key === undefined
          ? []
          : [
              {
                name: "key",
                label: "Key",
                kind: "secret" as const,
                when: (_: Values, form: Values) => form["all"] === true,
              },
            ]),
      ],
    },
  ];

  it("keeps its stored secret and takes what others put there, through a save", async () => {
    const { it, press } = await saved({ fields: list("id") });
    it.show({
      data: { all: true, sites: [{ id: 1, address: "a", note: "x" }] },
      secrets: { "sites[0].key": "usable" },
    });
    input(host, "All").click();
    type(row(0), "Address", "b");
    await press();
    input(host, "All").click();
    expect(row(0).textContent).toContain("Saved");
    expect(input(row(0), "Note").value).toBe("x");
  });

  it("is no change of a list without a key", async () => {
    const { it, press } = await saved({ fields: list() }, ({ values }) => ({
      saved: { data: values },
    }));
    it.show({ data: { all: true, sites: [{ address: "a" }] } });
    type(row(0), "Note", "typed");
    input(host, "All").click();
    type(row(0), "Address", "b");
    await press();
    expect(bar()).toBeUndefined();
    it.show({ data: { all: false, sites: [{ address: "c" }] }, version: "9" });
    expect(input(row(0), "Address").value).toBe("c");
    expect(host.textContent).not.toContain("Somebody else");
  });
});

describe("rows in rows", () => {
  const fields: readonly Entry[] = [
    {
      ...SITES,
      fields: [
        { name: "address", label: "Address", kind: "text" },
        {
          name: "wishes",
          label: "Wishes",
          kind: "rows",
          one: "Wish",
          add: "Add a wish",
          key: "id",
          fields: [{ name: "language", label: "Language", kind: "text" }],
        },
      ],
    },
  ];

  it("are changed, added and refused at their own place", async () => {
    const { it, press, sent } = await saved({ fields }, () =>
      sent.length === 1
        ? {
            refused: ["Unknown.", "Too short."].map((text) => ({
              field: "sites[1].wishes[1].language",
              text,
            })),
          }
        : { saved: { data: {} } },
    );
    it.show({
      data: {
        sites: [
          { id: 1, address: "one", wishes: [] },
          { id: 2, address: "two", wishes: [{ id: 5, language: "de" }] },
        ],
      },
    });
    const second = row(1);
    button("Add a wish", second).click();
    const [, wish] = rows(second);
    expect(document.activeElement).toBe(input(wish as HTMLElement, "Language"));
    type(wish as HTMLElement, "Language", "xx");
    expect((await press()).values["sites"]).toEqual([
      { id: 1, address: "one", wishes: [] },
      { id: 2, address: "two", wishes: [{ id: 5, language: "de" }, { language: "xx" }] },
    ]);
    expect(errors(wish)).toEqual(["Unknown. Too short."]);
    expect(document.activeElement).toBe(input(wish as HTMLElement, "Language"));
  });
});

describe("a shape", () => {
  const LOGIN: Entry = {
    name: "login",
    label: "Sign-in",
    kind: "shape",
    choices: [
      {
        value: "token",
        text: "Token",
        fields: [{ name: "secret", label: "Token", kind: "secret" }],
      },
      {
        value: "name",
        text: "Name and password",
        fields: [
          { name: "user", label: "Name", kind: "text", needed: true },
          { name: "secret", label: "Password", kind: "secret", needed: true },
        ],
      },
    ],
  };
  const choose = (label: string): void => {
    input(host, label).click();
  };
  const legends = (): string[] =>
    [...host.querySelectorAll("legend, .cp-label")].map((one) => one.textContent);

  it("brings its own fields, and a secret is none of another shape's", async () => {
    const { it, press } = await saved({ fields: [LOGIN] });
    it.show({ data: { login: "token" }, secrets: { secret: "usable" } });
    expect(legends()).toEqual(["Sign-in", "Token"]);
    expect(host.textContent).toContain("Saved");
    button("Replace").click();

    choose("Name and password");
    expect(legends()).toEqual(["Sign-in", "Name (Required)", "Password (Required)"]);
    expect(host.querySelector<HTMLInputElement>("input[type=password]")?.value).toBe("");
    choose("Token");
    expect(host.textContent).toContain("Saved");
    expect(bar()).toBeUndefined();
    choose("Name and password");
    button("Save").click();
    await turn();
    expect([...host.querySelectorAll("[data-part=summary] li")].map((e) => e.textContent)).toEqual([
      "Name",
      "Password",
    ]);
    type(host, "Name (", "ada");
    typeSecret(host, "p");
    expect((await press()).values).toEqual({ login: "name", user: "ada", secret: "p" });
    expect(host.textContent).toContain("Saved");
  });

  it("waits for Save when it brings a secret, though a choice is saved at once", async () => {
    const sent: Saving[] = [];
    make({
      fields: [LOGIN],
      each: true,
      save: (saving) => {
        sent.push(saving);
        return Promise.resolve(undefined);
      },
    }).show({ data: { login: "token", user: "ada" }, secrets: { secret: "usable" } });
    choose("Name and password");
    await turn();
    expect(sent).toHaveLength(0);
    expect(host.querySelector<HTMLInputElement>("input[type=password]")?.value).toBe("");
    expect(bar()).toBe("1 unsaved change");
  });

  it("judges a field by the choice that is shown", () => {
    const user = (needed: boolean): Entry =>
      ({ name: "user", label: "User", kind: "text", needed }) as Entry;
    const fields: Entry[] = [
      {
        name: "login",
        label: "Sign-in",
        kind: "shape",
        choices: [
          { value: "a", text: "A", fields: [{ ...user(false) } as never] },
          { value: "b", text: "B", fields: [{ ...user(true) } as never] },
        ],
      },
    ];
    make({ fields }).show({ data: { login: "a", user: "x" } });
    type(host, "User", "");
    input(host, "B").focus();
    expect(errors()).toEqual([]);
  });

  it("leaves what was wrong with the last one's fields behind", async () => {
    make({ fields: [LOGIN], submit: "Create" }).show({ data: { login: "name" } });
    button("Create").click();
    await turn();
    expect(errors()).toHaveLength(2);
    choose("Token");
    expect(errors()).toEqual([]);
  });

  it("keeps no secret for another shape that somebody else has chosen", () => {
    const it = make({ fields: [LOGIN] });
    it.show({ data: { login: "token" }, secrets: { secret: "usable" }, version: "1" });
    button("Replace").click();
    typeSecret(host, "mine");
    it.show({ data: { login: "name", user: "ada" }, secrets: { secret: "usable" }, version: "2" });
    expect(legends()).toContain("Password (Required)");
    expect(host.querySelector("input[type=password]")).toBeNull();
    expect(host.textContent).toContain("Saved");
    expect(bar()).toBeUndefined();
  });

  it("shows no secret as saved that is another shape's, whatever comes meanwhile", () => {
    const it = make({ fields: [LOGIN] });
    it.show({ data: { login: "token" }, secrets: { secret: "usable" }, version: "1" });
    choose("Name and password");
    typeSecret(host, "mine");
    it.show({ data: { login: "token" }, secrets: { secret: "usable" }, version: "2" });
    expect(host.querySelector<HTMLInputElement>("input[type=password]")?.value).toBe("mine");
    expect(host.textContent).not.toContain("Saved");
  });

  it("refuses two fields of one name that could stand beside each other", () => {
    const twice: Entry = { name: "user", label: "User", kind: "text" };
    expect(() => make({ fields: [LOGIN, twice] })).toThrow(TypeError);
    expect(() => make({ fields: [twice, LOGIN] })).toThrow(TypeError);
    const both: Entry = {
      name: "how",
      label: "How",
      kind: "shape",
      choices: [{ value: "a", text: "A", fields: [twice, twice] }],
    };
    expect(() => make({ fields: [both] })).toThrow(TypeError);
    const list = (first: string, second: string): Entry => ({
      name: "how",
      label: "How",
      kind: "shape",
      choices: ["a", "b"].map((value) => ({
        value,
        text: value,
        fields: [{ ...SITES, name: value === "a" ? first : second }],
      })),
    });
    expect(() => make({ fields: [list("x", "y")] })).not.toThrow();
    expect(() => make({ fields: [list("x", "x")] })).toThrow(TypeError);
  });
});
