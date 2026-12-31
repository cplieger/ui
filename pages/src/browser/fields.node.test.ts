import { describe, expect, it } from "vitest";

import type { FormField } from "../plan.ts";
import { fieldsOf, sentOf } from "./fields.ts";

const words = { "f.it": "It", "h.it": "Why", "g.more": "More", "v.low": "Little" };
const site = { words, choices: () => Promise.resolve([]), stored: () => ({}) };
const it1 = { name: "it", label: "f.it" };

describe("what goes out of a form", () => {
  const fields: readonly FormField[] = [
    { ...it1, name: "name", kind: "text", needed: true },
    { ...it1, name: "note", kind: "text", empty: "" },
    { ...it1, name: "proxy", kind: "text" },
    { ...it1, name: "limits.memory_bytes", kind: "amount", of: "bytes", unit: "GB", needed: true },
    { ...it1, name: "hosts", kind: "tokens", empty: [] },
    { ...it1, name: "password", kind: "secret" },
  ];

  it("is every field by its path, and what the API takes in the place of nothing", () => {
    expect(
      sentOf(fields, {
        name: "one",
        note: null,
        proxy: null,
        limits: { memory_bytes: 5 },
        hosts: null,
        password: null,
      }),
    ).toEqual({ name: "one", note: "", limits: { memory_bytes: 5 }, hosts: [] });
  });

  it("holds what is false or 0, and an empty list", () => {
    const all: readonly FormField[] = [
      { ...it1, name: "on", kind: "yes", empty: false },
      { ...it1, name: "days", kind: "number", needed: true },
      { ...it1, name: "hosts", kind: "tokens" },
    ];
    expect(sentOf(all, { on: false, days: 0, hosts: [] })).toEqual({
      on: false,
      days: 0,
      hosts: [],
    });
  });

  it("is each thing of a list with its key, but for a new one, and with nothing nobody asked for", () => {
    const rows: FormField = {
      ...it1,
      name: "sites",
      kind: "rows",
      key: "id",
      one: "f.it",
      add: "f.it",
      fields: [
        { ...it1, name: "address", kind: "text", needed: true },
        { ...it1, name: "weight", kind: "number" },
      ],
    };
    const sites = [
      { id: "a", address: "x", weight: null, more: 1 },
      { address: "y", weight: 2 },
    ];
    expect(sentOf([rows], { sites })).toEqual({
      sites: [
        { id: "a", address: "x" },
        { address: "y", weight: 2 },
      ],
    });
    expect(sentOf([{ ...rows, keyed: true }], { sites: [{ address: "y" }] })).toEqual({
      sites: [{ id: "", address: "y" }],
    });
  });

  it("holds an object in which nothing is chosen", () => {
    const all: readonly FormField[] = [
      { ...it1, name: "limits.memory_bytes", kind: "amount", of: "bytes", unit: "GB" },
      { ...it1, name: "limits.net.name", kind: "text" },
    ];
    expect(sentOf(all, { limits: { memory_bytes: null } })).toEqual({ limits: { net: {} } });
  });

  it("leaves null as it is where the API has it", () => {
    const all: readonly FormField[] = [
      { ...it1, name: "on", kind: "yes", empty: null },
      { ...it1, name: "days", kind: "number", empty: null },
    ];
    expect(sentOf(all, { on: null, days: null })).toEqual({ on: null, days: null });
  });

  it("holds the fields under a heading, also one that is hidden", () => {
    const part = {
      group: "g.more",
      fields: [{ ...it1, name: "host", kind: "text" as const, empty: "" as const }],
      when: [{ value: { from: "field" as const, at: "/on" }, is: true }],
    };
    expect(sentOf([part], { on: false, host: "x" })).toEqual({ host: "x" });
  });
});

describe("a field for ui's form", () => {
  it("has its words, and asks the values beside it whether it is shown", () => {
    const [field] = fieldsOf(
      [
        {
          ...it1,
          help: "h.it",
          kind: "text",
          most: 5,
          empty: "",
          when: [{ value: { from: "field", at: "/limits/on" }, is: true }],
        },
      ],
      site,
    );
    expect(field).toEqual({
      name: "it",
      label: "It",
      help: "Why",
      kind: "text",
      most: 5,
      when: expect.any(Function) as unknown,
    });
    const when = field?.when;
    expect(when?.({ limits: { on: true } }, {})).toBe(true);
    expect(when?.({ limits: { on: false } }, {})).toBe(false);
  });

  it("begins a new row with each tick unset, so what hangs on it is known", () => {
    const fields: readonly FormField[] = [
      { ...it1, name: "on", kind: "yes", empty: false },
      { ...it1, name: "address", kind: "text", needed: true },
    ];
    const rows = { kind: "rows", fields, one: "f.it", add: "f.it" } as const;
    expect(fieldsOf([{ ...it1, ...rows, name: "sites" }], site)[0]).toMatchObject({
      kind: "rows",
      start: { on: false },
      fields: [{ name: "on" }, { name: "address" }],
    });
  });

  it("has every time zone of the browser, and the stored one under the name it has", async () => {
    const [field] = fieldsOf([{ ...it1, name: "zone", kind: "choice", zones: true }], {
      ...site,
      stored: () => ({ zone: "Asia/Old_Name" }),
    });
    const read = (field as unknown as { choices: { read: () => Promise<readonly object[]> } })
      .choices.read;
    const all = await read();
    expect(all).toEqual(
      expect.arrayContaining([
        { value: "UTC", text: "UTC" },
        { value: "America/New_York", text: "America/New York" },
        { value: "Asia/Old_Name", text: "Asia/Old Name" },
      ]),
    );
  });
});
