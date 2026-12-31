/**
 * api.ts — reads an app's API document: which calls it has, what each takes
 * and answers, and what stands at the end of a pointer into an answer.
 * @module
 */

import type { Fixed } from "./format.ts";
import type { Say } from "./shape.ts";

/** What this checker reads of a JSON Schema. */
export interface Schema {
  readonly $ref?: string;
  readonly type?: string | readonly string[];
  readonly format?: string;
  readonly writeOnly?: boolean;
  readonly enum?: readonly (Fixed | null)[];
  /** The values of a list that may grow. */
  readonly "x-extensible-enum"?: readonly Fixed[];
  readonly const?: Fixed;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly items?: Schema;
  readonly additionalProperties?: boolean | Schema;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly maxLength?: number;
  readonly "x-min-bytes"?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  /** Its order does not count. */
  readonly uniqueItems?: boolean;
  readonly oneOf?: readonly Schema[];
  readonly anyOf?: readonly Schema[];
  readonly allOf?: readonly Schema[];
}
interface Referable {
  readonly $ref?: string;
}
interface Parameter extends Referable {
  readonly name: string;
  readonly in: string;
  readonly required?: boolean;
  readonly schema?: Schema;
}
interface Message extends Referable {
  readonly content?: Readonly<Record<string, { readonly schema?: Schema }>>;
  readonly required?: boolean;
}
interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly Parameter[];
  readonly requestBody?: Message;
  readonly responses?: Readonly<Record<string, Message>>;
  readonly "x-access"?: { readonly class: string; readonly scope?: string };
  /** The lists a read shows, whose changes the server tells. */
  readonly "x-changes"?: readonly string[];
  /** The call that says what this one would refuse, and the codes it warns with. */
  readonly "x-check"?: { readonly warns?: readonly string[] };
}
export interface ApiDocument {
  readonly info: { readonly version: string };
  readonly paths: Readonly<Record<string, Readonly<Record<string, Operation>>>>;
  readonly components?: { readonly schemas?: Readonly<Record<string, Schema>> };
}

export type Kind = "string" | "number" | "integer" | "boolean" | "object" | "array" | "any";

/** What a schema says of a value. */
export interface Type {
  readonly kind: Kind;
  readonly format?: string;
  /** Of a fixed list: its values, and the API's name for it. */
  readonly values?: readonly Fixed[];
  readonly list?: string;
  readonly secret: boolean;
  /** Whether it can be null. */
  readonly maybe: boolean;
}
/** A field at the end of a pointer. `maybe`: whether it can be missing. */
export interface Field extends Type {
  readonly at: string;
  readonly name: string;
  /** The API's name for the thing it is a field of. */
  readonly owner?: string;
  readonly schema: Schema;
}

/** One value a call takes. */
export interface Take {
  /** A field of the body whose name a term has too is `body.<name>`. */
  readonly name: string;
  /** Its place in what the generated function takes. */
  readonly to: readonly string[];
  readonly needed: boolean;
  readonly schema: Schema;
}
export interface ApiCall {
  readonly name: string;
  readonly reads: boolean;
  /** Whether the server says when its answer has changed. */
  readonly live: boolean;
  readonly takes: ReadonlyMap<string, Take>;
  readonly answer?: Schema;
  /** Whether it has to be sent a body. */
  readonly body: boolean;
  /** Whether it answers with a file. */
  readonly file: boolean;
  readonly access?: { readonly class: string; readonly right?: string };
  /** The codes that its check warns with. */
  readonly warns: readonly string[];
}

export interface Api {
  readonly version: string;
  readonly calls: ReadonlyMap<string, ApiCall>;
  /** Each fixed list with its values, by the API's name for it. */
  readonly lists: ReadonlyMap<string, readonly Fixed[]>;
  readonly typeOf: (schema: Schema) => Type;
  /** `schema` with its reference opened, where its value has one shape. */
  readonly bare: (schema: Schema) => Schema;
  /** What a list holds. */
  readonly itemsOf: (schema: Schema | undefined) => Schema | undefined;
  readonly fieldsOf: (schema: Schema | undefined) => ReadonlyMap<string, Schema>;
  readonly needs: (schema: Schema | undefined, name: string) => boolean;
  /** The field at `pointer`, or none, and then it has said why. */
  readonly follow: (
    root: Schema | undefined,
    pointer: string,
    at: string,
    say: Say,
  ) => Field | undefined;
}

/** A schema with its references opened: the shapes its value can have. */
interface Opened {
  readonly cases: readonly { readonly schema: Schema; readonly name?: string }[];
  readonly maybe: boolean;
}

const KINDS = new Set(["string", "number", "integer", "boolean", "object", "array"]);

/** The value all of `items` share. */
const shared = <T>(items: readonly T[]): T | undefined =>
  new Set(items).size === 1 ? items[0] : undefined;

const typesIn = (schema: Schema): readonly string[] =>
  schema.type === undefined ? [] : [schema.type].flat();

const kindOfFixed = (value: Fixed): Kind =>
  typeof value === "number" ? "number" : typeof value === "string" ? "string" : "boolean";

const valuesOf = (schema: Schema): readonly Fixed[] | undefined =>
  (schema.enum ?? schema["x-extensible-enum"])?.filter((one) => one !== null) ??
  (schema.const === undefined ? undefined : [schema.const]);

function kindOf(schema: Schema): Kind {
  const named = typesIn(schema).filter((one) => KINDS.has(one));
  const kind = shared(named);
  if (kind !== undefined) {
    return kind as Kind;
  }
  if (schema.properties !== undefined) {
    return "object";
  }
  return shared((valuesOf(schema) ?? []).map(kindOfFixed)) ?? "any";
}

export function readApi(document: ApiDocument): Api {
  const opened = <T extends Referable>(value: T): { readonly value: T; readonly name?: string } => {
    if (value.$ref === undefined) {
      return { value };
    }
    const path = value.$ref.split("/").slice(1);
    const target = path.reduce<unknown>(
      (from, key) => (from as Record<string, unknown> | undefined)?.[key],
      document,
    );
    if (target === undefined) {
      throw new Error(`the API document has no ${value.$ref}`);
    }
    const name = path.at(-1) ?? "";
    return { name, ...opened(target as T) };
  };

  const open = (reference: Schema): Opened => {
    const { value: schema, name } = opened(reference);
    const several = schema.oneOf ?? schema.anyOf;
    if (several !== undefined) {
      const each = several.map(open);
      return { cases: each.flatMap((one) => one.cases), maybe: each.some((one) => one.maybe) };
    }
    if (schema.type === "null") {
      return { cases: [], maybe: true };
    }
    const whole = schema.allOf === undefined ? schema : joined(schema, schema.allOf);
    return {
      cases: [{ schema: whole, ...(name !== undefined && { name }) }],
      maybe: typesIn(schema).includes("null"),
    };
  };

  /** `allOf` as one object with the fields of all its parts. */
  const joined = (schema: Schema, parts: readonly Schema[]): Schema => {
    const all = [...parts.flatMap((part) => open(part).cases.map((one) => one.schema)), schema];
    return {
      ...all.reduce((whole, part) => ({ ...whole, ...part }), {}),
      properties: Object.fromEntries(all.flatMap((one) => Object.entries(one.properties ?? {}))),
      required: all.flatMap((one) => one.required ?? []),
    };
  };

  const typeOf = (schema: Schema): Type => {
    const { cases, maybe } = open(schema);
    const schemas = cases.map((one) => one.schema);
    const lists = schemas.map(valuesOf);
    const values = lists.includes(undefined) ? [] : [...new Set(lists.flatMap((one) => one ?? []))];
    const format = shared(schemas.map((one) => one.format));
    const list = shared(cases.map((one) => one.name));
    return {
      kind: shared(schemas.map(kindOf)) ?? "any",
      ...(format !== undefined && { format }),
      ...(values.length > 0 && { values, ...(list !== undefined && { list }) }),
      secret: schemas.some((one) => one.format === "password" || one.writeOnly === true),
      maybe,
    };
  };

  const casesOf = (schema: Schema | undefined): Opened["cases"] =>
    schema === undefined ? [] : open(schema).cases;

  const bare: Api["bare"] = (schema) => {
    const [one, ...others] = casesOf(schema);
    return one === undefined || others.length > 0 ? {} : one.schema;
  };

  const follow: Api["follow"] = (root, pointer, at, say) => {
    if (!pointer.startsWith("/")) {
      say(at, `"${pointer}" is no field: a field begins with /`);
      return undefined;
    }
    if (root === undefined) {
      say(at, `${pointer}: there is no single thing here to take a field from`);
      return undefined;
    }
    let schema = root;
    let maybe = false;
    let owner: string | undefined;
    let name = "";
    for (name of pointer.slice(1).split("/")) {
      const here = open(schema);
      const having = here.cases.filter((one) => Object.hasOwn(one.schema.properties ?? {}, name));
      if (having.length === 0) {
        const names = new Set(
          here.cases.flatMap((one) => Object.keys(one.schema.properties ?? {})),
        );
        const instead = names.size > 0 ? `; there is ${[...names].join(", ")}` : "";
        say(at, `${pointer}: there is no "${name}"${instead}`);
        return undefined;
      }
      maybe ||=
        here.maybe ||
        having.length < here.cases.length ||
        having.some((one) => !(one.schema.required ?? []).includes(name));
      owner = having[0]?.name;
      const next = having.flatMap((one) => one.schema.properties?.[name] ?? []);
      schema = next.length === 1 && next[0] !== undefined ? next[0] : { anyOf: next };
    }
    const type = typeOf(schema);
    return {
      ...type,
      at: pointer,
      name,
      ...(owner !== undefined && { owner }),
      schema,
      maybe: maybe || type.maybe,
    };
  };

  const fieldsOf: Api["fieldsOf"] = (schema) =>
    new Map(casesOf(schema).flatMap((one) => Object.entries(one.schema.properties ?? {})));
  const needs: Api["needs"] = (schema, name) =>
    casesOf(schema).some((one) => (one.schema.required ?? []).includes(name));
  const itemsOf: Api["itemsOf"] = (schema) => {
    const items = casesOf(schema).flatMap((one) => one.schema.items ?? []);
    return items.length > 1 ? { anyOf: items } : items[0];
  };

  const takesOf = (operation: Operation): Map<string, Take> => {
    const takes = new Map<string, Take>();
    const take = (name: string, to: readonly string[], needed: boolean, schema: Schema): void => {
      takes.set(name, { name, to, needed, schema });
    };
    for (const { value: one } of (operation.parameters ?? []).map(opened)) {
      // Every other header is the client's own to send.
      if (one.in === "header" && one.name !== "If-Match") {
        continue;
      }
      const to = one.in === "header" ? "ifMatch" : one.name;
      take(one.name, [to], one.required === true, one.schema ?? {});
    }
    const message = operation.requestBody && opened(operation.requestBody).value;
    const body = Object.values(message?.content ?? {})[0]?.schema;
    const members = fieldsOf(body);
    for (const [name, schema] of members) {
      // A part of the address can have the same name.
      const own = takes.has(name) ? `body.${name}` : name;
      take(own, ["body", name], needs(body, name), schema);
    }
    if (message !== undefined && members.size === 0) {
      take("body", ["body"], message.required === true, body ?? {});
    }
    return takes;
  };

  const calls = new Map<string, ApiCall>();
  for (const path of Object.values(document.paths)) {
    for (const [method, operation] of Object.entries(path)) {
      const name = operation.operationId;
      if (name === undefined) {
        continue;
      }
      const good = Object.entries(operation.responses ?? {}).find(([code]) => code.startsWith("2"));
      const content = good === undefined ? undefined : opened(good[1]).value.content;
      const answer = content?.["application/json"]?.schema;
      const access = operation["x-access"];
      calls.set(name, {
        name,
        reads: method === "get",
        live: method === "get" && (operation["x-changes"] ?? []).length > 0,
        takes: takesOf(operation),
        body:
          operation.requestBody !== undefined &&
          opened(operation.requestBody).value.required === true,
        ...(answer !== undefined && { answer }),
        warns: operation["x-check"]?.warns ?? [],
        file: content !== undefined && content["application/json"] === undefined,
        ...(access !== undefined && {
          access: {
            class: access.class,
            ...(access.scope !== undefined && { right: access.scope }),
          },
        }),
      });
    }
  }
  const lists = new Map(
    Object.entries(document.components?.schemas ?? {}).flatMap(([name, schema]) => {
      const { values } = typeOf(schema);
      return values === undefined ? [] : [[name, values] as const];
    }),
  );
  const { version } = document.info;
  return { version, calls, lists, typeOf, bare, itemsOf, fieldsOf, needs, follow };
}
