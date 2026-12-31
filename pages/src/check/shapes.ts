/**
 * shapes.ts — the shapes of an app's files. Each has the keys of its type in
 * `format.ts`.
 * @module
 */

import type { Look, Zone } from "../plan.ts";
import type * as F from "./format.ts";
import { isColumn } from "./format.ts";
import {
  EVERY,
  ICONS,
  LOOKS_OF_A_LIST,
  PIECES,
  type PieceName,
  SHOWS,
  TONES,
  ZONES,
} from "./pieces.ts";
import {
  fixed,
  isObject,
  later,
  listOf,
  mapOf,
  number,
  object,
  oneOf,
  oneOrMore,
  orText,
  type Shape,
  text,
  yes,
} from "./shape.ts";

const source: Shape = orText(
  object<Exclude<F.SourceFile, string>>("a source", {
    field: text,
    of: text,
    path: text,
    is: fixed,
    value: text,
    chosen: text,
    each: later(() => sources),
    changed: later(() => sources),
    read: text,
    offer: text,
    answer: text,
  }),
);
const sources = mapOf(source);

const test = object<F.TestFile>(
  "a condition",
  { field: source, is: fixed, in: listOf(fixed), has: yes, over: number },
  ["field"],
);
const when: Shape = (value, at, say) =>
  isObject(value) && "all" in value
    ? object<{ all: unknown }>("a condition of several", { all: listOf(test) })(value, at, say)
    : test(value, at, say);

const go = object<F.GoFile>("a way", { page: text, with: sources, terms: text }, ["page"]);

const shown: Shape = orText(
  object<F.ShownObject>("something shown", {
    field: text,
    of: text,
    path: text,
    is: fixed,
    value: text,
    read: text,
    offer: text,
    answer: text,
    show: oneOf(Object.keys(SHOWS), "nothing is shown as"),
    else: later(() => shown),
    when,
    each: text,
    most: number,
    meter: mapOf(text),
    go,
    link: text,
    words: text,
    with: later(() => fill),
    by: text,
    label: text,
  }),
);
const fill = mapOf(shown);
const parts = oneOrMore(shown);

const call = object<F.CallFile>("a call", { call: text, with: sources }, ["call"]);
const choices = object<F.ChoicesFile>("a source of choices", {
  call: text,
  with: sources,
  value: text,
  label: text,
  offer: text,
});
const asked = object<F.AskedFile>("a field of a question", { name: text, from: choices }, ["name"]);
const ask = object<F.AskFile>(
  "a question",
  { words: text, with: fill, facts: parts, fields: oneOrMore(orText(asked)), danger: yes },
  ["words"],
);
const then = object<F.ThenFile>("what comes after", { words: text, with: fill, facts: parts, go });
const acts = listOf(
  object<F.ActFile>("an act", {
    call: text,
    go,
    copy: text,
    as: text,
    with: sources,
    read: call,
    when,
    ask,
    then,
    undo: text,
    first: yes,
    one: text,
    on: oneOf(["open", "leave"], "an act happens on a press, or on"),
  }),
);

const row = object<F.RowFile>("a row", {
  lead: shown,
  title: shown,
  line: parts,
  facts: parts,
  state: parts,
  end: parts,
});
const columnObject = object<F.ColumnObject>("a column", {
  title: shown,
  value: shown,
  line: parts,
  label: text,
});
const column: Shape = (value, at, say) => (isColumn(value) ? columnObject : shown)(value, at, say);
const group = orText(
  object<F.GroupFile>(
    "a group",
    {
      field: text,
      title: shown,
      facts: parts,
      state: parts,
      count: object<{ field: string; words: string }>("a count", { field: text, words: text }, [
        "field",
        "words",
      ]),
    },
    ["field"],
  ),
);
const kindOfRow = object<F.KindFile>("a kind of row", { row, acts, go });
const kinds: Shape = (value, at, say) => {
  if (!isObject(value) || typeof value["by"] !== "string") {
    say(at, 'the kinds of rows need "by", the field that tells them apart');
    return false;
  }
  const { by: _, ...rest } = value;
  return mapOf(kindOfRow)(rest, at, say);
};
const edited = object<F.EditedFile>(
  "a field that is edited",
  {
    field: text,
    from: choices,
    closed: object<{ when: unknown; words: string }>("closed", { when, words: text }, [
      "when",
      "words",
    ]),
  },
  ["field"],
);
const edit = object<F.EditFile>(
  '"edit"',
  { call: text, with: sources, fields: oneOrMore(orText(edited)), ask, then },
  ["call", "fields"],
);
const figure = object<F.FigureFile>(
  "a figure",
  { label: text, value: shown, reading: shown, sets: mapOf(text), go },
  ["value"],
);

const formField: Shape = orText(
  object<F.FormFieldFile>(
    "a field",
    {
      name: text,
      when,
      from: choices,
      lines: number,
      as: oneOf(["code"], "a field is not drawn as"),
      unit: text,
      fields: later(() => listOf(formField)),
    },
    ["name"],
  ),
);
const formGroup = object<F.FormGroupFile>(
  "a group of fields",
  { group: text, when, folded: yes, fields: listOf(formField) },
  ["group", "fields"],
);
const formParts = listOf((value, at, say) =>
  (isObject(value) && "group" in value ? formGroup : formField)(value, at, say),
);

const OPTIONS: Readonly<Record<Exclude<keyof F.PieceFile, "piece">, Shape>> = {
  data: text,
  title: shown,
  when,
  tools: acts,
  into: text,
  back: go,
  line: parts,
  state: parts,
  acts,
  as: oneOrMore(oneOf(LOOKS_OF_A_LIST, "a list is not drawn as")),
  rows: text,
  key: oneOrMore(text),
  row,
  columns: listOf(column),
  by: group,
  parent: text,
  kinds,
  go,
  many: acts,
  choose: oneOf(["one", "many"], "nobody chooses"),
  edit,
  mark: object<{ new: unknown; old: unknown }>("a mark", { new: when, old: when }),
  empty: shown,
  terms: listOf(text),
  counts: text,
  items: listOf(shown),
  above_zero: yes,
  text: shown,
  lines: number,
};
const isPiece = (name: unknown): name is PieceName =>
  typeof name === "string" && Object.hasOwn(PIECES, name);

const piece: Shape = (value, at, say) => {
  if (!isObject(value) || !isPiece(value["piece"])) {
    const name = isObject(value) ? value["piece"] : value;
    say(at, `ui has no piece ${JSON.stringify(name)}; it has ${Object.keys(PIECES).join(", ")}`);
    return false;
  }
  const { piece: name, ...options } = value;
  const keys = [...EVERY, ...PIECES[name]].map((key): [string, Shape] => [
    key,
    name === "figures" && key === "items" ? listOf(figure) : OPTIONS[key],
  ]);
  return object(`the piece "${name}"`, Object.fromEntries(keys), ["data"])(options, at, say);
};

const zone: Shape = orText((value, at, say) => {
  const name = isObject(value) ? value["zone"] : undefined;
  if (!(ZONES as readonly unknown[]).includes(name)) {
    say(at, `ui has no zone ${JSON.stringify(name)}; it has ${ZONES.join(", ")}`);
    return false;
  }
  if (name === "aside") {
    return object<Extract<Zone, { zone: "aside" }>>(
      'the zone "aside"',
      {
        zone: text,
        side: zone,
        main: zone,
        at: oneOf(["end"], "the narrow one does not stand at"),
      },
      ["side", "main"],
    )(value, at, say);
  }
  return object<{ zone: string; of: unknown }>(
    `the zone "${String(name)}"`,
    { zone: text, of: listOf(zone) },
    ["of"],
  )(value, at, say);
});

export const page = object<F.PageFile>(
  "a page",
  {
    page: text,
    at: text,
    stands: object<NonNullable<F.PageFile["stands"]>>(
      "where it stands",
      {
        in: oneOrMore(text),
        as: oneOf(["beside", "window", "row", "part"], "no page stands as"),
        with: sources,
      },
      ["in", "as"],
    ),
    title: shown,
    data: mapOf(
      object<F.ReadFile>(
        "what is read",
        {
          call: text,
          with: sources,
          address: listOf(text),
          same_as: text,
          on: oneOf(["press"], "nothing is read on"),
          slow: object<{ words: string }>("slow", { words: text }, ["words"]),
        },
        ["call"],
      ),
    ),
    values: mapOf(object<F.ValueFile>("a value", { start: source, unsaved: yes })),
    pieces: mapOf(piece),
    zones: zone,
    acts,
  },
  ["page", "title", "pieces", "zones"],
);

export const app = object<F.AppFile>(
  "app.json",
  {
    format: number,
    name: text,
    logo: text,
    colours: text,
    home: orText(
      object<F.HomeFile>(
        "a home",
        {
          module: text,
          ahead: listOf(text),
          theme: oneOf(["light", "dark"], "there is no theme"),
          calls: listOf(text),
          with: mapOf(() => true),
        },
        ["module"],
      ),
    ),
    menu: listOf(
      object<F.MenuFile>(
        "an entry of the menu",
        {
          page: text,
          icon: oneOf(ICONS, "ui has no icon"),
          words: text,
          count: object<NonNullable<F.MenuFile["count"]>>(
            "a number in the menu",
            { call: text, with: sources, field: text },
            ["call", "field"],
          ),
        },
        ["page", "icon"],
      ),
    ),
    looks: mapOf(
      mapOf(
        object<Look>("a look", {
          tone: oneOf(TONES, "ui has no tone"),
          icon: oneOf(ICONS, "ui has no icon"),
        }),
      ),
    ),
    settings: mapOf(
      object<F.SectionFile>("a section of the settings", { group: text, fields: formParts }),
    ),
    first_start: object<F.FirstFile>(
      "the first start",
      { steps: listOf(text), command: text, mount: text },
      ["steps"],
    ),
    conditions: mapOf(
      object<{ go: F.GoFile; urgent: boolean }>("a condition", { go, urgent: yes }),
    ),
    errors: mapOf(object<{ go: string; again: boolean }>("a code", { go: text, again: yes })),
  },
  ["format", "name", "menu"],
);
