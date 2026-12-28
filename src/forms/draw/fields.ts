/**
 * fields.ts — the fields a form can have, as plain data, and which of them are
 * shown now.
 * @module
 */

import type { Thing } from "../../core/shown/shown.js";
import type { AmountOf } from "./amount.js";
import { only, type Shape, type Values } from "./model.js";

interface Base {
  /** Where its value stands in the data, such as `connection.name`. An error
   *  of the server names it the same. */
  readonly name: string;
  readonly label: string;
  readonly help?: Thing;
  /** Nothing is saved without it. */
  readonly needed?: boolean;
  /** Shown only then, and only then sent. It is given the values of the
   *  fields that are shown. */
  readonly when?: (now: Values) => boolean;
  /** Why it cannot be changed now. */
  readonly closed?: (now: Values) => string | undefined;
}

export interface Choice {
  readonly value: string;
  readonly text: string;
  readonly help?: string;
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
    | { readonly kind: "choice"; readonly choices: readonly Choice[] }
    | { readonly kind: "choices"; readonly choices: readonly Choice[] }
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
  );

export type Kind = Field["kind"];
export type FieldOf<K extends Kind> = Extract<Field, { readonly kind: K }>;

/** Fields under one heading. */
export interface Group {
  readonly group: string;
  readonly help?: Thing;
  /** Closed until somebody opens it or an error stands in it. */
  readonly folded?: boolean;
  readonly when?: (now: Values) => boolean;
  readonly fields: readonly Field[];
}

export type Entry = Field | Group;

export const isGroup = (entry: Entry): entry is Group => "group" in entry;

/** Every field of a form, in the order it shows them. */
export const fieldsOf = (entries: readonly Entry[]): readonly Field[] =>
  entries.flatMap((entry) => (isGroup(entry) ? entry.fields : [entry]));

/** What the values have to know of the fields. */
export const shapesOf = (fields: readonly Field[]): readonly Shape[] =>
  fields.map((field) => ({
    name: field.name,
    ...(field.kind === "secret" && { secret: true as const }),
    ...(field.kind === "tokens" && field.ordered === true && { ordered: true }),
  }));

/**
 * The names of the fields that are shown. One that hangs on a field that is
 * not shown sees nothing there, so it is judged again until nothing moves;
 * two that hide each other end hidden.
 */
export function shownIn(entries: readonly Entry[], now: Values): ReadonlySet<string> {
  const fields = entries.flatMap((entry): readonly { field: Field; group: Group | undefined }[] =>
    isGroup(entry)
      ? entry.fields.map((field) => ({ field, group: entry }))
      : [{ field: entry, group: undefined }],
  );
  const shapes = shapesOf(fields.map(({ field }) => field));
  let shown = new Set(fields.map(({ field }) => field.name));
  const were = new Set<string>();
  let turning = false;
  for (;;) {
    const seen = only(shapes, now, ({ name }) => shown.has(name));
    const next = fields
      .filter(({ field, group }) => group?.when?.(seen) !== false && field.when?.(seen) !== false)
      .map(({ field }) => field.name)
      // Once a set comes back, one that goes stays away, so it ends.
      .filter((name) => !turning || shown.has(name));
    if (next.length === shown.size && next.every((name) => shown.has(name))) {
      return shown;
    }
    shown = new Set(next);
    const mark = next.join("\n");
    turning ||= were.has(mark);
    were.add(mark);
  }
}
