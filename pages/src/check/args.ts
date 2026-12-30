/**
 * args.ts — gives a call what it takes, and names each value that is missing,
 * unknown or of the wrong kind.
 * @module
 */

import type { Arg } from "../plan.ts";
import type { ApiCall, Schema, Take } from "./api.ts";
import type { Fixed, Sources } from "./format.ts";
import { list } from "./format.ts";
import type { Here, Scope } from "./scope.ts";
import { allows, type Found, fitsKind, sourceOf } from "./sources.ts";

interface Given {
  readonly with: Sources | undefined;
  /** What else is given: the fields a question asks for. */
  readonly asked?: readonly string[];
  /** The fields of the row that are there for certain. Without it nobody has
   *  to be sure: a read that lacks a value is not made. */
  readonly there?: ReadonlySet<string>;
}

export function argsOf(
  call: ApiCall,
  given: Given,
  here: Here,
  at: string,
  scope: Scope,
): readonly Arg[] {
  const { say } = scope;
  const sources = Object.entries(given.with ?? {});
  for (const { name, needed, to } of call.takes.values()) {
    const has = sources.some(([key]) => key === name) || given.asked?.includes(name);
    if (needed && has !== true) {
      const header = to[0] === "ifMatch" ? " (a header)" : "";
      say(at, `"${call.name}" needs "${name}"${header}, and nothing gives it`);
    }
  }
  return sources.flatMap(([name, source]) => {
    const place = `${at}/with/${name}`;
    const take = call.takes.get(name);
    if (take === undefined) {
      const names = [...call.takes.keys()].join(", ");
      say(place, `"${call.name}" takes no "${name}"; it takes ${names || "nothing"}`);
      return [];
    }
    const found = asList(sourceOf(source, here, place, scope), take.schema, scope);
    holdValue(found, take, given.there, place, scope);
    if (found.rows !== undefined) {
      holdRows(found.rows, take, given.there ?? new Set(), here, place, scope);
    }
    return [{ to: take.to, value: found.from }];
  });
}

/** One fixed value where the call takes a list is a list of one. */
function asList(found: Found, schema: Schema, { app: { api } }: Scope): Found {
  const { from } = found;
  const isOne = from.from === "is" && !Array.isArray(from.value);
  return isOne && api.typeOf(schema).kind === "array"
    ? { from: { from: "is", value: [from.value as Fixed] }, kind: "array" }
    : found;
}

function holdValue(
  { from, field, kind }: Found,
  { name, needed, schema }: Pick<Take, "name" | "needed" | "schema">,
  there: ReadonlySet<string> | undefined,
  at: string,
  { app, say }: Scope,
): void {
  const wanted = app.api.typeOf(schema);
  if (kind !== undefined && !fitsKind(kind, wanted.kind)) {
    say(at, `"${name}" has to be ${wanted.kind}, this is ${kind}`);
  } else if (from.from === "is") {
    const item = app.api.itemsOf(schema);
    const type = item === undefined ? wanted : app.api.typeOf(item);
    for (const value of list(from.value).filter((one) => !allows(type, one))) {
      const values = type.values?.join(", ") ?? type.kind;
      say(at, `"${String(value)}" is no value of "${name}": ${values}`);
    }
  }
  const ofTheRow = from.from === "field" && from.of === undefined;
  const isThere = there === undefined || (ofTheRow && there.has(from.at));
  if (needed && field?.maybe === true && !isThere) {
    say(
      at,
      `"${name}" is needed, but ${field.at} can be missing: say with "when" that it is there`,
    );
  }
}

/** Holds what each of several rows sends against what the call takes for one. */
function holdRows(
  rows: Readonly<Record<string, Found>>,
  { schema }: Take,
  there: ReadonlySet<string>,
  here: Here,
  at: string,
  scope: Scope,
): void {
  const { api } = scope.app;
  const item: Schema | undefined = api.itemsOf(schema);
  const fields = api.fieldsOf(item);
  for (const [name, field] of fields) {
    const needed = api.needs(item, name);
    const found = Object.hasOwn(rows, name) ? rows[name] : undefined;
    if (found !== undefined) {
      holdValue(found, { name, needed, schema: field }, there, `${at}/${name}`, scope);
    } else if (needed) {
      scope.say(at, `each row has to send "${name}", and nothing gives it`);
    }
  }
  for (const name of [...Object.keys(rows), ...(here.edited ?? [])]) {
    if (!fields.has(name)) {
      scope.say(
        at,
        `the call takes no "${name}" for a row; it takes ${[...fields.keys()].join(", ")}`,
      );
    }
  }
}
