/**
 * fields.ts — the fields a form can have, as plain data, and which of them are
 * shown now.
 * @module
 */

import type { Thing } from "../../core/shown/shown.js";
import type { AmountOf } from "./amount.js";
import {
  at,
  listOf,
  markOf,
  nth,
  only,
  under,
  type Shape,
  type Thing as Row,
  type Values,
} from "./model.js";

interface Base {
  /** Where its value stands in the data, such as `connection.name`. An error
   *  of the server names it the same. A field of a list's rows begins at its
   *  row, and the server says `sites[2].address`. */
  readonly name: string;
  readonly label: string;
  /** Explains it, behind the small "i" beside its label. */
  readonly help?: string;
  /** What a person has to know before they save, in sight under it. */
  readonly note?: Thing;
  /** Nothing is saved without it. */
  readonly needed?: boolean;
  /** Shown only then, and only then sent. It is given the values beside it,
   *  of the fields that are shown: the form's, or its row's and then the
   *  form's. */
  readonly when?: (now: Values, form: Values) => boolean;
  /** Why it cannot be changed now. */
  readonly closed?: (now: Values, form: Values) => string | undefined;
}

export interface Choice {
  /** Never empty: that is no choice at all. */
  readonly value: string;
  readonly text: string;
  readonly help?: string;
  /** The heading it stands under, with those beside it that have the same. */
  readonly group?: string;
}

/** Choices that somebody else knows, such as the repositories of a server. */
export interface ReadChoices {
  /** Is given the values of the fields that `by` names. Fields that ask the
   *  same share one answer. */
  readonly read: (values: Values, signal: AbortSignal) => Promise<readonly Choice[]>;
  /** The fields it hangs on, beside it or in the form. When one of them has
   *  another value it is asked again. */
  readonly by?: readonly string[];
}

/** A choice that brings fields of its own. Their names stand beside the
 *  choice's, and two shapes may use one name for the same kind of field. */
interface ShapeChoice extends Choice {
  readonly fields: readonly Field[];
}

export type Field = Base &
  (
    | {
        readonly kind: "text";
        /** A box of this many lines. */
        readonly lines?: number;
        /** What is written, for the keyboard of a phone and the look. */
        readonly format?: "url" | "email" | "code";
        /** The most characters. */
        readonly most?: number;
        readonly example?: string;
      }
    | { readonly kind: "yes" }
    | { readonly kind: "choice"; readonly choices: readonly Choice[] | ReadChoices }
    | { readonly kind: "choices"; readonly choices: readonly Choice[] | ReadChoices }
    | {
        readonly kind: "number";
        readonly min?: number;
        readonly max?: number;
        /** How far one press goes. Default 1. */
        readonly step?: number;
        /** Stands after the number, such as "days". */
        readonly unit?: string;
      }
    | {
        readonly kind: "amount";
        /** The small unit the value counts. */
        readonly of: AmountOf;
        /** What a number alone counts, and what stands beside the field. */
        readonly unit: string;
        readonly min?: number;
        readonly max?: number;
      }
    | { readonly kind: "time" }
    | { readonly kind: "tokens"; readonly ordered?: boolean; readonly most?: number }
    | {
        readonly kind: "secret";
        /** Several lines, such as a key file. */
        readonly long?: boolean;
      }
    | {
        /** Its value is the `File`, or with `several` a list of them. */
        readonly kind: "file";
        /** What it takes: endings such as `.srt`, or types such as `image/*`. */
        readonly accept?: readonly string[];
        /** The largest one it takes, in bytes. */
        readonly most?: number;
        readonly several?: boolean;
      }
    | { readonly kind: "shape"; readonly choices: readonly ShapeChoice[] }
    | {
        readonly kind: "rows";
        readonly fields: readonly Field[];
        /** The member that tells one row from the others, such as its id. It
         *  goes out though nobody sees it. Without it the list is one value,
         *  and none of its fields can be a secret. */
        readonly key?: string;
        /** The order counts, so rows can be moved. */
        readonly ordered?: boolean;
        /** What one row is called, such as "Site". */
        readonly one: string;
        /** A row's own name, where it has one. */
        readonly title?: (row: Values) => string | undefined;
        /** The button for another one, such as "Add a site". */
        readonly add: string;
        /** What a new one begins with. */
        readonly start?: Values;
        readonly most?: number;
      }
  );

export type Kind = Field["kind"];
export type FieldOf<K extends Kind> = Extract<Field, { readonly kind: K }>;

/** Fields under one heading. */
export interface Group {
  readonly group: string;
  /** Explains them, behind the small "i" beside the heading. The heading of a
   *  `folded` group is a button and can hold none, so there it stands above the
   *  fields. */
  readonly help?: string;
  /** Closed until somebody opens it or an error stands in it. */
  readonly folded?: boolean;
  readonly when?: (now: Values, form: Values) => boolean;
  readonly fields: readonly Field[];
}

export type Entry = Field | Group;

export const isGroup = (entry: Entry): entry is Group => "group" in entry;

/** A field, and what decides whether it is shown. */
interface Item {
  readonly field: Field;
  readonly entry: Entry;
  /** It belongs to this choice of a shape. */
  readonly of?: { readonly by: string; readonly is: string };
}

const itemsOf = (entries: readonly Entry[]): readonly Item[] =>
  entries.flatMap((entry) =>
    isGroup(entry)
      ? entry.fields.flatMap((field) => withShapes({ field, entry }))
      : withShapes({ field: entry, entry }),
  );
const withShapes = (item: Item): readonly Item[] => {
  const { field, entry } = item;
  return field.kind !== "shape"
    ? [item]
    : [
        item,
        ...field.choices.flatMap(({ value, fields }) =>
          fields.flatMap((one) =>
            withShapes({ field: one, entry, of: { by: field.name, is: value } }),
          ),
        ),
      ];
};

/** The fields that stand beside each other, those of every shape among them. */
export const fieldsOf = (entries: readonly Entry[]): readonly Field[] =>
  itemsOf(entries).map(({ field }) => field);

/** Worked out once for each list of fields, since every key asks for them. */
const layouts = new WeakMap<
  readonly Entry[],
  { readonly items: readonly Item[]; readonly shapes: readonly Shape[] }
>();
const laidOut = (entries: readonly Entry[]) => {
  const known = layouts.get(entries);
  if (known !== undefined) {
    return known;
  }
  const items = itemsOf(entries);
  const layout = { items, shapes: shapesOf(items.map(({ field }) => field)) };
  layouts.set(entries, layout);
  return layout;
};

/** Whether the order of what stands in it counts. */
export const isOrdered = (field: Field): boolean => "ordered" in field && field.ordered;

/** What the values have to know of the fields. */
export function shapesOf(fields: readonly Field[]): readonly Shape[] {
  const shapes = new Map<string, Shape>();
  for (const field of fields) {
    shapes.set(field.name, {
      name: field.name,
      ...(field.kind === "secret" && { secret: true as const }),
      ...(isOrdered(field) && { ordered: true }),
      ...(field.kind === "rows" && {
        rows: shapesOf(fieldsOf(field.fields)),
        ...(field.key !== undefined && { key: field.key }),
      }),
    });
  }
  return [...shapes.values()];
}

/** A field where it stands now. */
export interface Spot {
  readonly field: Field;
  /** What the form was given, a field or a group, that it belongs to. */
  readonly entry: Entry;
  /** The stand of the row it is in, "" for none. */
  readonly base: string;
  /** As the server names it, such as `sites[2].address`. */
  readonly path: string;
  /** The same through every move of its row. What is said of a field hangs on
   *  it. */
  readonly stand: string;
  /** What it is called, with its row before it: "Site 2, Address". */
  readonly called: string;
  /** The choice that brings it, where one does. */
  readonly shape?: string;
  /** What `when` and `closed` are given. */
  readonly near: readonly [now: Values, form: Values];
}

/** The fields that are shown, in the order they stand, those in rows too. With
 *  `all`, every field that has a place, shown or not. `beside` is what `when`,
 *  `closed` and choices are given besides the values. */
export const spotsIn = (
  entries: readonly Entry[],
  now: Values,
  all = false,
  beside: Values = {},
): readonly Spot[] => spotsAt(entries, now, all, { path: "", base: "", called: "", beside });

function spotsAt(
  entries: readonly Entry[],
  now: Values,
  all: boolean,
  around: {
    readonly path: string;
    readonly base: string;
    readonly called: string;
    readonly entry?: Entry;
    readonly form?: Values;
    readonly beside?: Values;
  },
): readonly Spot[] {
  const { path, base, beside = {} } = around;
  // Where all are asked for, no `when` is: one may count on an answer that is
  // not there yet.
  const { shown, seen } = all
    ? allAmong(entries, now, beside)
    : shownAmong(entries, now, around.form, beside);
  const form = around.form ?? seen;
  return shown.flatMap((item): readonly Spot[] => {
    const { field } = item;
    const entry = around.entry ?? item.entry;
    const here = { path: under(path, field.name), stand: under(base, field.name) };
    const inside =
      field.kind === "rows"
        ? listOf(at(now, field.name)).flatMap((row, i) =>
            spotsAt(field.fields, row as Row, all, {
              path: nth(here.path, i),
              base: `${here.stand}<${markOf(row)}>`,
              called: `${around.called}${field.one} ${String(i + 1)}, `,
              entry,
              form,
            }),
          )
        : [];
    const called = `${around.called}${field.label}`;
    const shape = item.of?.is;
    return [
      {
        field,
        entry,
        base,
        ...here,
        called,
        ...(shape !== undefined && { shape }),
        near: [seen, form],
      },
      ...inside,
    ];
  });
}

/** What a field is called where it stands, or stood. */
export function labelAt(entries: readonly Entry[], path: string): string | undefined {
  const [, first = "", place, inside] = /^([^[]*)(?:\[(\d+)\](?:\.(.*))?)?$/u.exec(path) ?? [];
  const field = fieldsOf(entries).find(({ name }) => name === first);
  if (field?.kind !== "rows" || place === undefined) {
    return field?.label;
  }
  const row = `${field.one} ${String(Number(place) + 1)}`;
  const label = inside === undefined ? undefined : labelAt(field.fields, inside);
  return label === undefined ? row : `${row}, ${label}`;
}

/** Refuses fields that could not be told apart, a secret that could go to
 *  another row than its own, and choices that hang on what they never see. */
export function verify(
  form: string,
  entries: readonly Entry[],
  isKeyed = true,
  outer: readonly string[] = [],
): void {
  const items = itemsOf(entries);
  const seen = [
    ...outer,
    ...items.flatMap(({ field: { kind, name } }) => (kind === "secret" ? [] : [name])),
  ];
  for (const [i, { field, of }] of items.entries()) {
    const isTwice = items.slice(0, i).some(
      (one) =>
        one.field.name === field.name &&
        (one.field.kind !== field.kind ||
          // What was filled in for one shape's list would go out for the other's.
          field.kind === "rows" ||
          field.kind === "shape" ||
          one.of === undefined ||
          of === undefined ||
          (one.of.by === of.by && one.of.is === of.is)),
    );
    if (isTwice) {
      throw new TypeError(`form: two fields of "${form}" have the name "${field.name}"`);
    }
    if (field.kind === "secret" && !isKeyed) {
      throw new TypeError(`form: the rows with the secret "${field.name}" need a key`);
    }
    if (field.kind === "rows") {
      if (
        fieldsOf(field.fields).some(({ kind, name }) => kind === "secret" && name === field.key)
      ) {
        throw new TypeError(`form: a secret cannot be the key of "${field.name}"`);
      }
      verify(form, field.fields, isKeyed && field.key !== undefined, seen);
    }
    if ((field.kind === "choice" || field.kind === "choices") && "read" in field.choices) {
      const missing = field.choices.by?.find((name) => !seen.includes(name));
      if (missing !== undefined) {
        throw new TypeError(
          `form: the choices of "${field.name}" hang on "${missing}", which is no field they are given`,
        );
      }
    }
  }
}

interface Among {
  readonly shown: readonly Item[];
  readonly seen: Values;
}
const allAmong = (entries: readonly Entry[], now: Values, beside: Values): Among => {
  const { items, shapes } = laidOut(entries);
  return {
    shown: items,
    seen: { ...only(shapes, now, ({ secret }) => secret !== true), ...beside },
  };
};

/**
 * Which of the fields beside each other are shown, and their values. One that
 * hangs on a field that is not shown sees nothing there, so it is judged again
 * until nothing moves; two that hide each other end hidden.
 */
function shownAmong(
  entries: readonly Entry[],
  now: Values,
  form: Values | undefined,
  beside: Values,
): Among {
  const { items, shapes } = laidOut(entries);
  let shown = items;
  const were = new Set<string>();
  let turning = false;
  for (;;) {
    const names = new Set(shown.map(({ field }) => field.name));
    // What stands in a row is the row's own affair, and a secret nobody's.
    const seen = {
      ...only(
        shapes,
        now,
        ({ name, secret }, path) => secret !== true && (path !== name || names.has(name)),
      ),
      ...beside,
    };
    const next = items.filter((item) => {
      const { field, entry, of } = item;
      return (
        (of === undefined || at(seen, of.by) === of.is) &&
        (!isGroup(entry) || entry.when?.(seen, form ?? seen) !== false) &&
        field.when?.(seen, form ?? seen) !== false &&
        // Once a set comes back, one that goes stays away, so it ends.
        (!turning || shown.includes(item))
      );
    });
    if (next.length === shown.length && next.every((item) => shown.includes(item))) {
      return { shown, seen };
    }
    shown = next;
    const mark = next.map((item) => items.indexOf(item)).join(" ");
    turning ||= were.has(mark);
    were.add(mark);
  }
}
