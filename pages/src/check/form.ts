/**
 * form.ts — what a call takes as the fields of a form, each drawn as the API's
 * document says its type. What the document cannot say stands in the app's file,
 * and what neither says is a fault.
 * @module
 */

import { PERMISSIONS, type FormField, type FormGroup, type FormPart } from "../plan.ts";
import type { Schema, Type } from "./api.ts";
import { choicesFrom, fixedChoices } from "./choices.ts";
import type { FormFieldFile, FormPartFile } from "./format.ts";
import { type Scope, trim } from "./scope.ts";
import { whenOf } from "./sources.ts";

interface FormFile {
  /** The call that saves it. Its words stand under this name. */
  readonly call: string;
  readonly value: Schema;
  /** What it takes beside the value and never answers, by its name. */
  readonly secrets?: Schema | undefined;
  readonly files: readonly FormPartFile[] | undefined;
}

/** A field of ui's own forms. */
export interface OwnFieldFile extends FormFieldFile {
  /** It lists what people may do in the app. Which permissions there are is in no
   *  document, since an app names its own: access's client reads them. Of a list
   *  of things, the member of each that has them. */
  readonly permissions?: true | string;
}

/** What a field gives to the call. */
interface Take {
  readonly schema: Schema;
  readonly needed: boolean;
  readonly secret?: true;
}
/** Where fields stand: beside each other in the call, or in a thing of a list. */
interface Around {
  readonly call: string;
  /** The path of the list with a point after it, or nothing. */
  readonly base: string;
  readonly row: Schema;
  readonly takes: ReadonlyMap<string, Take>;
}

/** Of the kinds of a field, those by which its kind is told apart. */
type DrawnAs<K extends FormField["kind"]> = {
  readonly [One in K]: Omit<
    Extract<FormField, { readonly kind: One }>,
    "name" | "label" | "help" | "when" | "empty"
  >;
}[K];
type Drawn = DrawnAs<FormField["kind"]>;

export function formOf(
  { call, value, secrets, files }: FormFile,
  at: string,
  scope: Scope,
): readonly FormPart[] {
  const hidden = [...scope.app.api.fieldsOf(secrets)].map(([name, schema]): [string, Take] => [
    name,
    { schema, needed: false, secret: true },
  ]);
  if (!isPlain(value, scope)) {
    scope.say(
      at,
      `the value of "${call}" is ${oddObject(value, scope)}, and a form has no field for that`,
    );
    return [];
  }
  const takes = new Map([...takesOf(value, scope), ...hidden]);
  return partsOf(files, { call, base: "", row: value, takes }, at, scope);
}

/** The members of `schema`, those of an object in it by their path. One that can
 *  be left out is a member itself: nobody could say in a form that it is not there. */
function takesOf(schema: Schema, scope: Scope): ReadonlyMap<string, Take> {
  const { api } = scope.app;
  const takes = new Map<string, Take>();
  for (const [name, one] of api.fieldsOf(schema)) {
    const needed = api.needs(schema, name);
    if (needed && isPlain(one, scope) && api.fieldsOf(one).size > 0) {
      for (const [below, take] of takesOf(one, scope)) {
        takes.set(`${name}.${below}`, take);
      }
    } else {
      takes.set(name, { schema: one, needed });
    }
  }
  return takes;
}

/** Whether `schema` is an object that always has the same members. */
const isPlain = (schema: Schema, { app: { api } }: Scope): boolean =>
  api.bare(schema).properties !== undefined && !api.typeOf(schema).maybe;

/** What an object is that a form cannot take apart. */
const oddObject = (schema: Schema, { app: { api } }: Scope): string => {
  const { properties, additionalProperties: more = false } = api.bare(schema);
  return properties !== undefined
    ? Object.keys(properties).length > 0
      ? "an object that can be left out"
      : "an object with nothing in it"
    : more === false
      ? "one of several shapes"
      : "an object whose names are not known";
};

function partsOf(
  files: readonly FormPartFile[] | undefined,
  around: Around,
  at: string,
  scope: Scope,
): readonly FormPart[] {
  const { app, say } = scope;
  const { call, base, row, takes } = around;
  const named = new Set<string>();
  const one = (file: string | FormFieldFile, place: string): readonly FormField[] => {
    const own = typeof file === "string" ? { name: file } : file;
    const take = takes.get(own.name);
    if (take === undefined) {
      const names = [...takes.keys()].join(", ");
      say(place, `"${call}" takes no "${base}${own.name}"; it takes ${names}`);
      return [];
    }
    if (named.has(own.name)) {
      say(place, `"${own.name}" stands here twice`);
    }
    named.add(own.name);
    return fieldOf(own, take, around, place, scope);
  };
  const parts = (files ?? [...takes.keys()]).flatMap((file, i): readonly FormPart[] => {
    const place = files === undefined ? at : `${at}/${String(i)}`;
    if (typeof file === "string" || !("group" in file)) {
      return one(file, place);
    }
    const words = `groups.${call}.${base}${file.group}`;
    return [
      trim<FormGroup>({
        group: app.words.need(words, place, say),
        help: helpIn(`${words}.help`, place, scope),
        folded: file.folded === true ? true : undefined,
        when: file.when && whenOf(file.when, { row }, `${place}/when`, scope),
        fields: file.fields.flatMap((field, n) => one(field, `${place}/fields/${String(n)}`)),
      }),
    ];
  });
  for (const name of takes.keys()) {
    if (!named.has(name)) {
      say(at, `"${call}" takes "${base}${name}", and no field shows it`);
    }
  }
  return parts;
}

const helpIn = (key: string, at: string, { app, say }: Scope): string | undefined =>
  app.words.has(key) ? app.words.need(key, at, say) : undefined;

/** What the app's file can say of each kind. */
const SAYS: Readonly<Record<FormField["kind"], readonly (keyof FormFieldFile)[]>> = {
  text: ["lines", "as"],
  yes: [],
  choice: ["from"],
  choices: ["from"],
  number: [],
  amount: ["unit"],
  tokens: [],
  secret: ["lines"],
  rows: ["fields"],
};

function fieldOf(
  file: FormFieldFile,
  take: Take,
  around: Around,
  at: string,
  scope: Scope,
): readonly FormField[] {
  const { app, say } = scope;
  const { name } = file;
  const own = `${around.call}.${around.base}${name}`;
  const label = app.words.need(`fields.${own}`, at, say);
  const drawn = drawnAs(file, take, around, at, scope);
  if (typeof drawn === "string") {
    say(at, `"${name}" is ${drawn}, and a form has no field for that`);
    return [];
  }
  const { name: _, when, permissions: _own, ...says } = file as OwnFieldFile;
  for (const key of Object.keys(says) as (keyof typeof says)[]) {
    if (!SAYS[drawn.kind].includes(key)) {
      say(`${at}/${key}`, `"${name}" is drawn as "${drawn.kind}", which has no "${key}"`);
    }
  }
  return [
    trim<FormField>({
      ...drawn,
      name,
      label,
      help: helpIn(`help.${own}`, at, scope),
      empty: drawn.needed === true ? undefined : emptyOf(drawn.kind, take, scope),
      when: when && whenOf(when, { row: around.row }, `${at}/when`, scope),
    }),
  ];
}

/** What the call takes in the place of nothing. */
function emptyOf(
  kind: FormField["kind"],
  { schema, needed }: Take,
  { app: { api } }: Scope,
): FormField["empty"] | undefined {
  const type = api.typeOf(schema);
  if (!needed || kind === "secret") {
    return undefined;
  }
  // An empty list can be null for Go, and is one all the same.
  if (type.maybe && type.kind !== "array") {
    return null;
  }
  switch (type.kind) {
    case "string":
      return "";
    case "boolean":
      return false;
    case "array":
      return [];
    default:
      return undefined;
  }
}

/** How it is drawn, or what it is that nothing draws. */
function drawnAs(
  file: FormFieldFile,
  { schema, needed, secret }: Take,
  around: Around,
  at: string,
  scope: Scope,
): Drawn | string {
  const { api } = scope.app;
  const type = api.typeOf(schema);
  const bare = api.bare(schema);
  const own = `fields.${around.call}.${around.base}${file.name}`;
  if (secret === true || type.secret) {
    return trim<Drawn>({ kind: "secret", long: file.lines === undefined ? undefined : true });
  }
  const read =
    file.from && type.kind !== "object"
      ? choicesFrom(file.from, {}, `${at}/from`, scope).read
      : undefined;
  if (type.kind === "array") {
    return listAs(file, { schema, bare, needed, read, own }, around, at, scope);
  }
  // An empty text is a text, as long as the API asks for none.
  const isNeeded =
    needed && !type.maybe && (type.kind !== "string" || (bare["x-min-bytes"] ?? 0) > 0);
  const wanted = isNeeded ? true : undefined;
  if (file.from !== undefined && type.kind === "string") {
    return trim<Drawn>({ kind: "choice", needed: wanted, read });
  }
  if (type.values !== undefined) {
    return type.kind === "string"
      ? trim<Drawn>({
          kind: "choice",
          needed: needed && !type.maybe ? true : undefined,
          choices: fixedChoices(type, own, at, scope),
        })
      : `one of several of the kind ${type.kind}`;
  }
  switch (type.kind) {
    case "boolean":
      return { kind: "yes" };
    case "integer":
    case "number":
      return { ...numberAs(file, bare, at, scope), ...(isNeeded && { needed: true as const }) };
    case "string":
      return textAs(file, bare, type, wanted);
    case "object":
      return oddObject(schema, scope);
    default:
      return "of no kind";
  }
}

function textAs(
  { name, lines, as }: FormFieldFile,
  { maxLength: most }: Schema,
  { format = "" }: Type,
  needed: true | undefined,
): Drawn | string {
  if (/(?:^|[._])time_zone$/u.test(name)) {
    return trim<Drawn>({ kind: "choice", needed, zones: true });
  }
  if (["date-time", "date", "time"].includes(format)) {
    return "a time";
  }
  const formats: Readonly<Record<string, "url" | "email">> = { uri: "url", email: "email" };
  return trim<Drawn>({ kind: "text", needed, lines, format: as ?? formats[format], most });
}

/** A list: of things with fields of their own, of a few values, or of texts. */
function listAs(
  file: FormFieldFile,
  {
    schema,
    bare: { minItems = 0, maxItems: most, uniqueItems },
    needed,
    read,
    own,
  }: {
    readonly schema: Schema;
    readonly bare: Schema;
    readonly needed: boolean;
    readonly read: Extract<FormField, { readonly kind: "choices" }>["read"] | undefined;
    readonly own: string;
  },
  { call, base }: Around,
  at: string,
  scope: Scope,
): Drawn | string {
  const { app, say } = scope;
  const { api } = app;
  const item = api.itemsOf(schema);
  if (item === undefined) {
    return "a list of the API that does not say of what";
  }
  const wanted = needed && minItems > 0 ? true : undefined;
  const ordered = uniqueItems === true ? undefined : true;
  const type = api.typeOf(item);
  if (type.kind === "object") {
    if (!isPlain(item, scope)) {
      return `a list, and each thing in it is ${oddObject(item, scope)}`;
    }
    const path = `${base}${file.name}`;
    const takes = new Map(takesOf(item, scope));
    const id = takes.get("id");
    // It tells one thing from the others, and says nothing to a person.
    const key = takes.delete("id") ? "id" : undefined;
    if (id !== undefined && !mayBeEmpty(id.schema, scope)) {
      return "a list of things whose id cannot be empty, and a new one has none yet";
    }
    return trim<Drawn>({
      kind: "rows",
      needed: wanted,
      fields: partsOf(
        file.fields ?? permitted((file as OwnFieldFile).permissions, [...takes.keys()]),
        { call, base: `${path}.`, row: item, takes },
        file.fields === undefined ? at : `${at}/fields`,
        scope,
      ).filter((one): one is FormField => {
        // The API would refuse the row for a field that nobody sees.
        if (one.when !== undefined && "needed" in one) {
          say(at, `"${one.name}" is needed in each row, so it cannot be hidden by a "when"`);
        }
        return !("group" in one);
      }),
      key,
      keyed: key !== undefined && api.needs(item, key) ? true : undefined,
      ordered,
      most,
      one: app.words.need(`one.${call}.${path}`, at, say),
      add: app.words.need(`add.${call}.${path}`, at, say),
    });
  }
  if (type.kind !== "string") {
    return `a list of the kind ${type.kind}`;
  }
  if ((file as OwnFieldFile).permissions === true) {
    const read = { call: PERMISSIONS, args: [], value: "/name", text: "/label" };
    return trim<Drawn>({ kind: "choices", needed: wanted, read });
  }
  if (file.from === undefined && type.values === undefined) {
    return trim<Drawn>({ kind: "tokens", needed: wanted, ordered, most });
  }
  if (ordered === true) {
    return "a list of choices whose order counts, since the API does not call it a set";
  }
  return trim<Drawn>({
    kind: "choices",
    needed: wanted,
    choices: file.from === undefined ? fixedChoices(type, own, at, scope) : undefined,
    read,
  });
}

/** The members of a thing, `its` among them with the app's permissions. */
const permitted = (
  its: OwnFieldFile["permissions"],
  names: readonly string[],
): readonly OwnFieldFile[] | undefined =>
  typeof its === "string"
    ? names.map((name) => ({ name, ...(name === its && { permissions: true }) }))
    : undefined;

const mayBeEmpty = (schema: Schema, { app: { api } }: Scope): boolean =>
  api.typeOf(schema).kind === "string" &&
  api.typeOf(schema).values === undefined &&
  (api.bare(schema)["x-min-bytes"] ?? 0) === 0;

/** What the name of a number says of its unit: the amount it is of, with the
 *  unit that stands beside it, and every one it can have. */
const AMOUNTS = [
  { name: /_ms$/u, of: "ms", unit: "min", units: ["d", "h", "min", "s", "ms"] },
  {
    name: /_bytes$/u,
    of: "bytes",
    unit: "GB",
    units: ["TiB", "TB", "GiB", "GB", "MiB", "MB", "KiB", "kB", "B"],
  },
  { name: /(?:^|\.)milli_/u, of: "milli", unit: "", units: [""] },
] as const;
const UNITS: Readonly<Record<string, string>> = {
  days: "days",
  hours: "hours",
  minutes: "minutes",
  seconds: "seconds",
  percent: "%",
};

function numberAs(
  { name, unit }: FormFieldFile,
  { minimum, maximum }: Schema,
  at: string,
  { say }: Scope,
): DrawnAs<"number" | "amount"> {
  const real = (one: number | undefined): number | undefined =>
    one === undefined || Math.abs(one) === Number.MAX_SAFE_INTEGER ? undefined : one;
  const [min, max] = [real(minimum), real(maximum)];
  const amount = AMOUNTS.find((one) => one.name.test(name));
  if (amount === undefined) {
    const said = UNITS[/_([a-z]+)$/u.exec(name)?.[1] ?? ""];
    return trim<DrawnAs<"number">>({ kind: "number", min, max, unit: said });
  }
  if (unit !== undefined && !(amount.units as readonly string[]).includes(unit)) {
    say(`${at}/unit`, `"${name}" has no unit "${unit}", only ${amount.units.join(", ")}`);
  }
  return trim<DrawnAs<"amount">>({
    kind: "amount",
    of: amount.of,
    unit: unit ?? amount.unit,
    min,
    max,
  });
}
