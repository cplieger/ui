/**
 * sources.ts — where a value comes from, and the conditions on one.
 * @module
 */

import type { From, Test, When } from "../plan.ts";
import type { Field, Kind, Type } from "./api.ts";
import type { Fixed, ShownObject, SourceFile, Sources, TestFile, WhenFile } from "./format.ts";
import { list } from "./format.ts";
import type { Here, Scope } from "./scope.ts";
import { trim } from "./scope.ts";

export interface Found {
  readonly from: From;
  /** What the API says of it, where it does. */
  readonly field?: Field;
  readonly kind?: Kind;
  /** What each of several rows sends. */
  readonly rows?: Readonly<Record<string, Found>>;
}

/** In place of what could not be found. Its fault is said, so no plan has it. */
const NOTHING: Found = { from: { from: "is", value: "" } };

const PLACES = ["field", "path", "is", "chosen", "changed", "read", "offer", "answer"] as const;

const WHERE_NONE = {
  read: "nothing is read before this",
  offer: "the row has no offers for this act",
  answer: 'there is an answer only in "then"',
};

export const isSource = (file: ShownObject): boolean =>
  "value" in file || PLACES.some((place) => place in file);

/** The parts of an address: `/entry/:id`, `/tasks/:path*`, `/runs/:id?`. */
export const partsOf = (at: string): { readonly name: string; readonly needed: boolean }[] =>
  [...at.matchAll(/:(\w+)([*?]?)/gu)].map(([, name = "", mark]) => ({
    name,
    needed: mark !== "?",
  }));

const kindOfFixed = (value: Fixed): Kind => {
  if (typeof value === "number") {
    return Number.isInteger(value) ? "integer" : "number";
  }
  return typeof value === "string" ? "string" : "boolean";
};

/** Whether a value of kind `given` can stand where `wanted` has to. */
export const fitsKind = (given: Kind, wanted: Kind): boolean =>
  given === "any" ||
  wanted === "any" ||
  given === wanted ||
  (given === "integer" && wanted === "number");

/** Says it where a secret would come to stand in the open. */
export const holdOpen = (field: Field | undefined, at: string, say: Scope["say"]): void => {
  if (field?.secret === true) {
    say(at, `${field.at} is a secret, and it is shown only once, in the "facts" of "then"`);
  }
};

/** Whether `value` is one of those `type` allows. */
export const allows = (type: Type, value: Fixed): boolean =>
  type.values === undefined ? fitsKind(kindOfFixed(value), type.kind) : type.values.includes(value);

export function sourceOf(
  file: SourceFile | ShownObject,
  here: Here,
  at: string,
  scope: Scope,
): Found {
  const source = (typeof file === "string" ? { field: file } : file) as Exclude<SourceFile, string>;
  if (source.value !== undefined) {
    return valueOfPage(source.value, source.field, at, scope);
  }
  const places = PLACES.filter((place) => place in source);
  const [place] = places;
  if (place === undefined || places.length > 1) {
    scope.say(
      at,
      place === undefined
        ? "says no place a value comes from"
        : `two places at once: ${places.join(" and ")}`,
    );
    return NOTHING;
  }
  switch (place) {
    case "is": {
      const value = source.is ?? "";
      return { from: { from: "is", value }, kind: kindOfFixed(value) };
    }
    case "path":
      return partOfAddress(source.path ?? "", at, scope);
    case "chosen":
      return chosenRows(source.chosen ?? "", source.each ?? {}, here, at, scope);
    case "changed":
      if (here.edited === undefined) {
        scope.say(at, 'only "edit" sends the changed rows');
      }
      return rowsFrom({ from: "changed" }, source.changed ?? {}, here, at, scope);
    case "field":
    case "read":
    case "offer":
    case "answer":
      return fieldAt(place, source, here, at, scope);
  }
}

function fieldAt(
  place: "field" | "read" | "offer" | "answer",
  source: Exclude<SourceFile, string>,
  here: Here,
  at: string,
  scope: Scope,
): Found {
  const { of } = source;
  let root = here[place === "field" ? "row" : place];
  if (place === "field" && of !== undefined) {
    if (!scope.answers.has(of)) {
      scope.say(at, `no data "${of}"`);
      return NOTHING;
    }
    root = scope.answers.get(of);
  } else if (place !== "field" && root === undefined) {
    scope.say(at, WHERE_NONE[place]);
    return NOTHING;
  }
  const field = scope.app.api.follow(root, source[place] ?? "", at, scope.say);
  if (field === undefined) {
    return NOTHING;
  }
  const from: From =
    place === "field"
      ? trim<Extract<From, { from: "field" }>>({ from: "field", at: field.at, of })
      : { from: place, at: field.at };
  return { from, field, kind: field.kind };
}

function valueOfPage(name: string, part: string | undefined, at: string, scope: Scope): Found {
  if (!Object.hasOwn(scope.page.values ?? {}, name)) {
    scope.say(at, `the page has no value "${name}"`);
  }
  return { from: trim<Extract<From, { from: "value" }>>({ from: "value", name, at: part }) };
}

function partOfAddress(name: string, at: string, scope: Scope): Found {
  const address = scope.page.at;
  if (address !== undefined && !partsOf(address).some((part) => part.name === name)) {
    scope.say(at, `the address has no ":${name}"`);
  }
  return { from: { from: "path", name } };
}

function chosenRows(name: string, each: Sources, here: Here, at: string, scope: Scope): Found {
  const piece = Object.hasOwn(scope.page.pieces, name) ? scope.page.pieces[name] : undefined;
  if (piece === undefined) {
    scope.say(at, `no piece "${name}"`);
  } else if (piece.choose === undefined) {
    scope.say(at, `nothing can be chosen in "${name}": say "choose" there`);
  } else if (piece !== here.several?.list) {
    scope.say(at, `what is chosen in "${name}" is known only to an act in its own "many"`);
  }
  return rowsFrom({ from: "chosen", piece: name }, each, here, at, scope);
}

/** What each of several rows sends: fields of that row. */
function rowsFrom(
  whose: { readonly from: "changed" } | { readonly from: "chosen"; readonly piece: string },
  each: Sources,
  here: Here,
  at: string,
  scope: Scope,
): Found {
  const rows = Object.fromEntries(
    Object.entries(each).map(([name, source]) => [
      name,
      sourceOf(source, { row: here.several?.row }, `${at}/${name}`, scope),
    ]),
  );
  const sent = Object.fromEntries(Object.entries(rows).map(([name, { from }]) => [name, from]));
  return { from: { ...whose, each: sent }, kind: "array", rows };
}

const testsIn = (file: WhenFile | undefined): readonly TestFile[] => {
  if (file === undefined) {
    return [];
  }
  return "all" in file ? file.all : [file];
};

export const whenOf = (file: WhenFile, here: Here, at: string, scope: Scope): When =>
  testsIn(file).map((test) => testOf(test, here, at, scope));

function testOf(file: TestFile, here: Here, at: string, scope: Scope): Test {
  const { say } = scope;
  const { is, has, over } = file;
  const { from, field } = sourceOf(file.field, here, at, scope);
  if (is === undefined && file.in === undefined && has === undefined && over === undefined) {
    say(at, 'compares with nothing: say "is", "in", "has" or "over"');
  }
  if (field !== undefined) {
    for (const value of [...list(is), ...list(file.in)]) {
      if (!allows(field, value)) {
        const instead = field.values === undefined ? "" : `: ${field.values.join(", ")}`;
        say(at, `${JSON.stringify(value)} is no value of ${field.at}${instead}`);
      }
    }
    if (over !== undefined && !fitsKind(field.kind, "number")) {
      say(at, `${field.at} is no number, so nothing is over ${String(over)}`);
    }
    if (has !== undefined && !field.maybe) {
      say(at, `${field.at} is always there, so this holds ${has ? "always" : "never"}`, true);
    }
  }
  return trim<Test>({ value: from, is, in: file.in, has, over });
}

/** The fields of the row that are there whenever these conditions hold. */
export function surelyThere(...whens: readonly (WhenFile | undefined)[]): ReadonlySet<string> {
  const there = new Set<string>();
  for (const { field, is, in: values, has, over } of whens.flatMap(testsIn)) {
    const pointer = typeof field === "string" ? field : field.of === undefined && field.field;
    const holds = has === true || is !== undefined || values !== undefined || over !== undefined;
    if (typeof pointer === "string" && holds) {
      there.add(pointer);
    }
  }
  return there;
}
