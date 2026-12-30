/**
 * shown.ts — something shown: a value and how, a sentence, a list inside a
 * row, or a bar of the parts of a whole.
 * @module
 */

import type { Show, Shown } from "../plan.ts";
import type { Field } from "./api.ts";
import type { Many, ShownFile, ShownObject } from "./format.ts";
import { list } from "./format.ts";
import { goOf } from "./go.ts";
import { SHOWS } from "./pieces.ts";
import type { Here, Scope } from "./scope.ts";
import { trim } from "./scope.ts";
import {
  type Found,
  fitsKind,
  holdOpen,
  isSource,
  sourceOf,
  surelyThere,
  whenOf,
} from "./sources.ts";

type Around = Pick<Shown, "when" | "else" | "go" | "link">;
type Value = Extract<Shown, { value: unknown }>;
type Sentence = Extract<Shown, { by?: unknown }>;
type Each = Extract<Shown, { each: unknown }>;
type Meter = Extract<Shown, { meter: unknown }>;

const objectOf = (file: ShownFile): ShownObject =>
  typeof file === "string" ? { field: file } : file;

/** `must`: something has to stand there, so what can be missing needs an
 *  `else`. */
export function shownOf(
  file: ShownFile,
  here: Here,
  at: string,
  scope: Scope,
  must = false,
): Shown {
  const part = objectOf(file);
  const around: Around = {
    ...(part.when && { when: whenOf(part.when, here, `${at}/when`, scope) }),
    ...(part.else !== undefined && {
      else: shownOf(part.else, here, `${at}/else`, scope, must),
    }),
  };
  if (must && part.when !== undefined && part.else === undefined) {
    scope.say(at, 'stands here only sometimes, and something has to: say what with "else"');
  }
  if (part.each !== undefined) {
    return { ...around, ...eachOf(part, part.each, here, at, scope, must) };
  }
  if ([part.words, part.meter, isSource(part) || undefined].filter(Boolean).length > 1) {
    scope.say(at, "shows two things at once: a value, a sentence or a bar");
  }
  const leads: Around = {
    ...around,
    ...(part.go && { go: goOf(part.go, here, `${at}/go`, scope) }),
    ...(part.link !== undefined && { link: linkOf(part.link, here, `${at}/link`, scope) }),
  };
  if (part.words !== undefined) {
    return { ...leads, ...sentenceOf(part, part.words, here, at, scope) };
  }
  if (part.meter !== undefined) {
    return { ...leads, ...meterOf(part, part.meter, here, at, scope) };
  }
  return { ...leads, ...valueOf(part, here, at, scope, must) };
}

/** The same where nothing needs to be given. */
export const maybeShown = (
  file: ShownFile | undefined,
  here: Here,
  at: string,
  scope: Scope,
  must = false,
): Shown | undefined => (file === undefined ? undefined : shownOf(file, here, at, scope, must));

export const partsOf = (
  files: Many<ShownFile> | undefined,
  here: Here,
  at: string,
  scope: Scope,
): readonly Shown[] | undefined =>
  files === undefined
    ? undefined
    : list(files).map((one, i) => shownOf(one, here, `${at}/${String(i)}`, scope));

/** What fills the sentences `keys`. Nothing there would leave a hole in one. */
export function fillOf(
  files: Readonly<Record<string, ShownFile>> | undefined,
  keys: readonly string[],
  here: Here,
  at: string,
  scope: Scope,
): Readonly<Record<string, Shown>> | undefined {
  const counted = new Set(keys.flatMap(scope.app.words.counted));
  return (
    files &&
    Object.fromEntries(
      Object.entries(files).map(([name, one]) => {
        const place = `${at}/${name}`;
        if (counted.has(name)) {
          holdNumber(one, here, place, scope);
        }
        return [name, shownOf(one, here, place, scope, true)];
      }),
    )
  );
}

/** Holds that `file` is a number, and all that can stand there instead. */
function holdNumber(file: ShownFile, here: Here, at: string, scope: Scope): void {
  const part = objectOf(file);
  const isValue = part.words === undefined && part.each === undefined && part.meter === undefined;
  // What a page or its address holds can be any text.
  const { from, kind = from.from === "is" ? "any" : "string" }: Pick<Found, "from" | "kind"> =
    isValue ? sourceOf(part, here, at, scope) : { from: { from: "path", name: "" } };
  if (!fitsKind(kind, "number")) {
    scope.say(at, "the sentence has a form for each number, and this is none");
  }
  if (part.else !== undefined) {
    holdNumber(part.else, here, `${at}/else`, scope);
  }
}

/** The key of the label something shown has where it needs one: its own word,
 *  else that of its field. */
export function labelOf(file: ShownFile, here: Here, at: string, scope: Scope): string {
  const { words } = scope.app;
  const part = objectOf(file);
  if (part.label !== undefined) {
    return words.need(`pages.${part.label}`, at, scope.say);
  }
  const field =
    part.words === undefined && part.each === undefined && isSource(part)
      ? sourceOf(part, here, at, scope).field
      : undefined;
  if (field?.owner === undefined) {
    scope.say(at, 'has no label: give one with "label"');
    return "";
  }
  return words.need(`fields.${field.owner}.${field.name}`, at, scope.say);
}

export const labelled = (file: ShownFile, here: Here, at: string, scope: Scope): Shown => ({
  ...shownOf(file, here, at, scope),
  label: labelOf(file, here, at, scope),
});

function linkOf(pointer: string, here: Here, at: string, scope: Scope): string {
  const field = scope.app.api.follow(here.row, pointer, at, scope.say);
  holdOpen(field, at, scope.say);
  if (field !== undefined && field.kind !== "string") {
    scope.say(at, `an address is a text, and ${pointer} is ${field.kind}`);
  }
  return pointer;
}

function eachOf(
  part: ShownObject,
  pointer: string,
  here: Here,
  at: string,
  scope: Scope,
  must: boolean,
): Each {
  const { api } = scope.app;
  const { each: _, most, when: _when, else: _else, label: _label, ...inner } = part;
  const field = api.follow(here.row, pointer, `${at}/each`, scope.say);
  if (field !== undefined && field.kind !== "array") {
    scope.say(at, `${pointer} is no list`);
  }
  if (must) {
    holdThere(field, part, here, at, scope);
  }
  if (most !== undefined && !(Number.isInteger(most) && most > 0)) {
    scope.say(`${at}/most`, "at least one has to be shown");
  }
  const item = api.itemsOf(field?.schema);
  const itself = Object.keys(inner).length === 0;
  if (itself && item !== undefined && ["object", "array"].includes(api.typeOf(item).kind)) {
    scope.say(at, `what is in ${pointer} has fields of its own: name the one to show`);
  }
  return trim<Each>({
    each: pointer,
    of: itself
      ? "self"
      : shownOf(inner, { ...here, row: item, there: new Set() }, `${at}/each`, scope),
    most,
  });
}

function holdThere(
  field: Field | undefined,
  part: ShownObject,
  { there }: Here,
  at: string,
  { say }: Scope,
): void {
  if (field?.maybe === true && part.else === undefined && there?.has(field.at) !== true) {
    say(at, `${field.at} can be missing, and here something has to stand: say what with "else"`);
  }
}

function sentenceOf(
  part: ShownObject,
  name: string,
  here: Here,
  at: string,
  scope: Scope,
): Sentence {
  const { api, words } = scope.app;
  const key = `pages.${name}`;
  const filled = Object.keys(part.with ?? {});
  const there = new Set([...(here.there ?? []), ...surelyThere(part.when)]);
  const fillFor = (keys: readonly string[]): Sentence["fill"] =>
    fillOf(part.with, keys, { ...here, there }, `${at}/with`, scope);
  if (part.by === undefined) {
    return trim<Sentence>({ words: words.need(key, at, scope.say, filled), fill: fillFor([key]) });
  }
  const field = api.follow(here.row, part.by, `${at}/by`, scope.say);
  if (field !== undefined && field.values === undefined) {
    scope.say(at, `${part.by} has no fixed values, so no sentences can stand for them`);
  }
  const keys = (field?.values ?? []).map((value) =>
    words.need(`${key}.${String(value)}`, at, scope.say, filled),
  );
  return trim<Sentence>({ words: key, by: { from: "field", at: part.by }, fill: fillFor(keys) });
}

function meterOf(
  { of }: ShownObject,
  meter: Readonly<Record<string, string>>,
  here: Here,
  at: string,
  scope: Scope,
): Meter {
  if (of === undefined) {
    scope.say(at, 'a bar needs "of", the field with the whole');
  }
  for (const pointer of [...Object.values(meter), ...list(of)]) {
    const field = scope.app.api.follow(here.row, pointer, `${at}/meter`, scope.say);
    if (field !== undefined && !fitsKind(field.kind, "number")) {
      scope.say(`${at}/meter`, `${pointer} is no number`);
    }
  }
  return { meter, total: of ?? "" };
}

function valueOf(part: ShownObject, here: Here, at: string, scope: Scope, must: boolean): Value {
  const { from, field } = sourceOf(part, here, at, scope);
  if (field === undefined) {
    return { value: from, show: part.show ?? "plain" };
  }
  if (field.kind === "object" || field.kind === "array") {
    scope.say(at, `${field.at} is a whole ${field.kind}: name one of its fields`);
  }
  if (must) {
    const of = from.from === "field" ? from.of : undefined;
    holdThere(field, part, from.from === "field" && of === undefined ? here : {}, at, scope);
    if (of !== undefined && scope.unsure.has(of) && part.else === undefined) {
      scope.say(
        at,
        `"${of}" may not be read, and here something has to stand: say what with "else"`,
      );
    }
  }
  if (part.show !== undefined && !fitsShow(part.show, field)) {
    scope.say(
      at,
      `"${part.show}" does not fit ${field.at}, which is ${field.format ?? field.kind}`,
    );
  }
  if (part.show !== undefined && part.show !== "secret") {
    holdOpen(field, at, scope.say);
  }
  const show = part.show ?? showOf(field);
  return {
    value: from,
    show,
    ...((show === "word" || show === "icon") && listOf(field, show, at, scope)),
  };
}

/** The words and the looks of a value of a fixed list. */
function listOf(
  field: Field,
  show: "word" | "icon",
  at: string,
  { app, say }: Scope,
): Pick<Value, "words" | "looks"> {
  if (field.values === undefined) {
    return {};
  }
  const own = `fields.${field.owner ?? ""}.${field.name}`;
  const looks = field.list !== undefined && Object.hasOwn(app.looks, field.list) && field.list;
  for (const value of show === "icon" ? field.values.map(String) : []) {
    if (looks === false || app.looks[looks]?.[value]?.icon === undefined) {
      say(at, `app.json has no icon for ${field.list ?? field.at}.${value}`);
    }
  }
  return {
    words: app.words.needValues(field, own, at, say),
    ...(looks !== false && { looks }),
  };
}

const isTime = ({ format }: Field): boolean => format === "date-time" || format === "date";

function fitsShow(show: keyof typeof SHOWS, field: Field): boolean {
  // An unknown one is named by the shape of the file.
  const wanted = Object.hasOwn(SHOWS, show) ? SHOWS[show] : "any";
  switch (wanted) {
    case "any":
      return true;
    case "time":
      return field.kind === "any" || isTime(field);
    case "number":
      return fitsKind(field.kind, "number");
    case "text":
      return fitsKind(field.kind, "string");
    case "list":
      return field.values !== undefined;
  }
}

/** How a value is shown where the page does not say it. */
function showOf(field: Field): Show {
  if (field.secret) {
    return "secret";
  }
  if (field.values !== undefined) {
    return "word";
  }
  if (isTime(field)) {
    return field.format === "date" ? "day" : "ago";
  }
  if (!["integer", "number"].includes(field.kind)) {
    return "plain";
  }
  if (field.name.endsWith("_ms")) {
    return "duration";
  }
  return field.name.endsWith("bytes") ? "bytes" : "count";
}
