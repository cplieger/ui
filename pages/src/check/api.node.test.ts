import { describe, expect, it, vi } from "vitest";

import { type ApiDocument, readApi, type Schema } from "./api.ts";

const apiWith = (schemas: Record<string, Schema>, paths: ApiDocument["paths"] = {}) =>
  readApi({ info: { version: "1" }, paths, components: { schemas } });
const text: Schema = { type: "string" };

describe("follow", () => {
  const api = apiWith({
    Job: { type: "object", required: ["id"], properties: { id: text, state: ref("State") } },
    State: { type: "string", enum: ["on", "off"] },
    Open: { type: "string", "x-extensible-enum": ["new", "old"] },
    Kept: { type: "object", required: ["shape"], properties: { shape: { const: "kept" } } },
    Gone: {
      type: "object",
      required: ["shape", "why"],
      properties: { shape: { const: "gone" }, why: text },
    },
    Both: { allOf: [ref("Job"), { type: "object", properties: { extra: text } }] },
  });
  const say = vi.fn();
  const at = (schema: Schema, pointer: string) =>
    api.follow({ type: "object", required: ["it"], properties: { it: schema } }, pointer, "", say);

  it("opens references and keeps the API's names", () => {
    expect(at(ref("Job"), "/it/state")).toMatchObject({
      kind: "string",
      values: ["on", "off"],
      list: "State",
      owner: "Job",
      maybe: true,
    });
    expect(at(ref("Job"), "/it/id")).toMatchObject({ maybe: false });
  });

  it.each<[string, Schema]>([
    ["a type of two", { type: ["string", "null"] }],
    ["an anyOf", { anyOf: [text, { type: "null" }] }],
  ])("reads null out of %s", (_what, schema) => {
    expect(at(schema, "/it")).toMatchObject({ kind: "string", maybe: true });
  });

  it("knows that what stands below something that can be null can be missing", () => {
    expect(at({ anyOf: [ref("Job"), { type: "null" }] }, "/it/id")).toMatchObject({
      owner: "Job",
      maybe: true,
    });
  });

  it("goes into each shape of several", () => {
    const either: Schema = { oneOf: [ref("Kept"), ref("Gone")] };
    expect(at(either, "/it/shape")).toMatchObject({ values: ["kept", "gone"], maybe: false });
    expect(at(either, "/it/why")).toMatchObject({ kind: "string", maybe: true });
  });

  it("joins the parts of allOf, and knows a list that may grow", () => {
    expect(at(ref("Both"), "/it/extra")).toMatchObject({ kind: "string" });
    expect(at(ref("Both"), "/it/id")).toMatchObject({ maybe: false });
    expect(at(ref("Open"), "/it")).toMatchObject({ values: ["new", "old"], list: "Open" });
  });

  it("finds no field in what every object has", () => {
    expect(at(ref("Job"), "/it/constructor")).toBeUndefined();
    expect(say).toHaveBeenCalledWith("", expect.stringContaining('there is no "constructor"'));
  });
});

describe("a call", () => {
  it("takes a field of the body beside a part of the address with the same name", () => {
    const { calls } = readApi({
      info: { version: "1.0" },
      paths: {
        "/films/{id}": {
          put: {
            operationId: "films.move",
            parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
            requestBody: {
              content: {
                "application/json": {
                  schema: { type: "object", properties: { id: { type: "string" } } },
                },
              },
            },
          },
        },
      },
    });
    const takes = [...(calls.get("films.move")?.takes.values() ?? [])];
    expect(takes.map(({ name, to }) => [name, to])).toEqual([
      ["id", ["id"]],
      ["body.id", ["body", "id"]],
    ]);
  });

  it("takes the terms of its address, its body and the version, and no other header", () => {
    const parameter = (name: string, where: string, required = false) => ({
      name,
      in: where,
      required,
      schema: text,
    });
    const { calls } = apiWith(
      {},
      {
        "/jobs/{id}": {
          put: {
            operationId: "jobs.save",
            parameters: [
              parameter("id", "path", true),
              parameter("dry", "query"),
              parameter("If-Match", "header", true),
              parameter("Wire-Version", "header", true),
            ],
            requestBody: {
              content: {
                "application/json": {
                  schema: { type: "object", required: ["name"], properties: { name: text } },
                },
              },
            },
            responses: { "404": {}, "200": { content: { "text/csv": {} } } },
          },
        },
      },
    );
    const call = calls.get("jobs.save");
    expect(
      [...(call?.takes.values() ?? [])].map(({ name, to, needed }) => [name, to, needed]),
    ).toEqual([
      ["id", ["id"], true],
      ["dry", ["dry"], false],
      ["If-Match", ["ifMatch"], true],
      ["name", ["body", "name"], true],
    ]);
    expect(call).toMatchObject({ reads: false, file: true });
  });
});

function ref(name: string): Schema {
  return { $ref: `#/components/schemas/${name}` };
}
