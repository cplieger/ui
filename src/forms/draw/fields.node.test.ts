import { describe, expect, it } from "vitest";

import { labelAt, shapesOf, spotsIn, type Entry, type Field } from "./fields.js";
import { marked, type Values } from "./model.js";

const yes = (name: string, when?: Field["when"]): Field => ({
  name,
  label: name,
  kind: "yes",
  ...(when !== undefined && { when }),
});
const shown = (entries: readonly Entry[], now: Values): string[] =>
  spotsIn(entries, now).map(({ path }) => path);

describe("the fields that are shown", () => {
  it("follow what stands in the others", () => {
    const fields = [yes("a"), yes("b", (now) => now["a"] === true)];
    expect(shown(fields, { a: true })).toEqual(["a", "b"]);
    expect(shown(fields, { a: false })).toEqual(["a"]);
  });

  it("see nothing in a field that is not shown, whatever stands in it", () => {
    const fields = [
      yes("c", (now) => now["b"] === true),
      yes("b", (now) => now["a"] === true),
      yes("a"),
    ];
    expect(shown(fields, { a: true, b: true })).toEqual(["c", "b", "a"]);
    expect(shown(fields, { a: false, b: true })).toEqual(["a"]);
  });

  it("go with their group", () => {
    const fields: Entry[] = [
      yes("a"),
      {
        group: "G",
        when: (now) => now["a"] === true,
        fields: [yes("b"), yes("c", (now) => now["b"] === true)],
      },
    ];
    expect(shown(fields, { a: true, b: true })).toEqual(["a", "b", "c"]);
    expect(shown(fields, { a: false, b: true })).toEqual(["a"]);
  });

  it("come and go along a chain, however long it is", () => {
    // Each is shown while the one before it is not.
    const fields = ["a", "b", "c", "d", "e", "f"].map((name, i, all) =>
      yes(name, (now) => (i === 0 ? false : now[all[i - 1] ?? ""] === undefined)),
    );
    const now = Object.fromEntries(fields.map(({ name }) => [name, true]));
    expect(shown(fields, now)).toEqual(["b", "d", "f"]);
  });

  it("end hidden where two of them hide each other", () => {
    const fields = [
      yes("a", (now) => now["b"] !== true),
      yes("b", (now) => now["a"] !== true),
      yes("c"),
    ];
    expect(shown(fields, { a: true, b: true })).toEqual(["c"]);
    expect(shown(fields, { a: true, b: false })).toEqual(["a", "c"]);
  });
});

describe("the fields of rows", () => {
  const sites: Field = {
    name: "sites",
    label: "Sites",
    kind: "rows",
    one: "Site",
    add: "Add a site",
    key: "id",
    fields: [
      { name: "address", label: "Address", kind: "text" },
      yes("proxy", (row, form) => row["address"] !== "" && form["proxies"] === true),
    ],
  };
  const now = marked(shapesOf([sites]), {
    proxies: true,
    sites: [
      { id: 7, address: "a" },
      { id: 9, address: "" },
    ],
  });

  it("stand in each row, with the row's values and the form's", () => {
    expect(shown([yes("proxies"), sites], now)).toEqual([
      "proxies",
      "sites",
      "sites[0].address",
      "sites[0].proxy",
      "sites[1].address",
    ]);
    expect(shown([sites], now)).not.toContain("sites[0].proxy");
  });

  it("are seen by a field of the form", () => {
    const some = yes("warn", (form) =>
      (form["sites"] as readonly Values[]).some((row) => row["address"] === "a"),
    );
    expect(shown([some, sites], now)).toContain("warn");
    expect(shown([some, sites], { sites: [] })).not.toContain("warn");
  });

  it("keep their stand when the rows change places", () => {
    const [first, second] = now["sites"] as readonly Values[];
    const moved = { ...now, sites: [second ?? {}, first ?? {}] };
    const standsAt = (values: Values, address: string): string | undefined =>
      spotsIn([sites], values).find(({ path }) => path === address)?.stand;
    expect(standsAt(moved, "sites[1].address")).toBe(standsAt(now, "sites[0].address"));
    expect(standsAt(moved, "sites[0].address")).not.toBe(standsAt(now, "sites[0].address"));
  });
});

describe("what a field is called by its path", () => {
  it("names each row by its place, and what nobody knows not at all", () => {
    const wishes: Field = {
      ...{ name: "wishes", label: "Wishes", kind: "rows", one: "Wish", add: "Add" },
      fields: [{ name: "language.code", label: "Language", kind: "text" }],
    } as Field;
    const fields: Entry[] = [
      {
        ...{ name: "a.sites", label: "Sites", kind: "rows", one: "Site", add: "Add" },
        fields: [wishes],
      } as Field,
    ];
    expect(labelAt(fields, "a.sites")).toBe("Sites");
    expect(labelAt(fields, "a.sites[2]")).toBe("Site 3");
    expect(labelAt(fields, "a.sites[2].wishes[1].language.code")).toBe("Site 3, Wish 2, Language");
    expect(labelAt(fields, "a.sites[2].other")).toBe("Site 3");
    expect(labelAt(fields, "other")).toBeUndefined();
  });
});

describe("the fields of a shape", () => {
  const login: Field = {
    name: "login",
    label: "Login",
    kind: "shape",
    choices: [
      { value: "key", text: "Key", fields: [{ name: "secret", label: "Key", kind: "secret" }] },
      {
        value: "name",
        text: "Name and password",
        fields: [
          { name: "user", label: "Name", kind: "text" },
          { name: "secret", label: "Password", kind: "secret" },
        ],
      },
    ],
  };

  it("are those of the choice, after it", () => {
    const labels = (now: Values): string[] =>
      spotsIn([login, yes("last")], now).map(({ field }) => field.label);
    expect(labels({ login: "key" })).toEqual(["Login", "Key", "last"]);
    expect(labels({ login: "name" })).toEqual(["Login", "Name", "Password", "last"]);
    expect(labels({})).toEqual(["Login", "last"]);
  });

  it("go with the choice they belong to", () => {
    const outer: Field = {
      name: "how",
      label: "How",
      kind: "shape",
      choices: [{ value: "login", text: "Login", fields: [login] }],
    };
    expect(shown([outer], { how: "login", login: "key" })).toEqual(["how", "login", "secret"]);
    expect(shown([outer], { how: "none", login: "key" })).toEqual(["how"]);
  });

  it("count once for the values, whatever shape names them", () => {
    expect(
      shapesOf([
        login,
        ...(login.kind === "shape" ? login.choices : []).flatMap((one) => one.fields),
      ]),
    ).toEqual([{ name: "login" }, { name: "secret", secret: true }, { name: "user" }]);
  });
});
