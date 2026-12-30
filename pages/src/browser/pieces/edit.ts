/**
 * edit.ts — the fields a person changes in the rows of a list, saved together
 * by one call.
 * @module
 */

import type { FieldRefusal } from "@cplieger/ui/form";
import type { ListOptions, RowField } from "@cplieger/ui/list";

import type { ListPlan, Shown } from "../../plan.ts";
import type { Choice } from "../choices.ts";
import { argsOf, at, holds, isMissing, plain, type Here } from "../values.ts";
import type { Site } from "./piece.ts";

type Edit = NonNullable<ListPlan["edit"]>;
type Edited = Edit["fields"][number];
type Save = NonNullable<ListOptions<unknown>["save"]>;

const UNSAVED = "Nothing was saved.";

interface Edits {
  /** The field that stands in the place of `shown`, where that is edited. */
  readonly field: (shown: Shown | undefined) => RowField<unknown> | undefined;
  readonly save: Save;
}

interface Around {
  readonly here: (row: unknown) => Here;
  readonly key: (row: unknown) => string;
  /** What stood round the oldest of these rows when it came. */
  readonly came: (rows: readonly unknown[]) => Here;
  /** Draws the list anew. */
  readonly changed: () => void;
  readonly site: Pick<Site, "app" | "run" | "choices" | "signal">;
}

export function editsOf(
  { save: act, fields }: Edit,
  { here, key, came, changed, site: { app, run, choices, signal } }: Around,
): Edits {
  /** The choices that were read, by what they were asked with. */
  const known = new Map<string, readonly Choice[]>();
  /** Those the field of a row had last, which stand until the new ones have
   *  come. */
  const last = new Map<string, readonly Choice[]>();
  const reading = new Set<string>();
  const choicesFor = (edited: Edited, row: unknown): readonly Choice[] => {
    const { choices: fixed, read } = edited;
    if (read === undefined) {
      return (fixed ?? []).map(({ value, words }) => ({ value, text: app.words[words] ?? value }));
    }
    const asks = JSON.stringify([read.call, argsOf(read.args, here(row))]);
    const have = known.get(asks);
    if (have === undefined && !reading.has(asks)) {
      reading.add(asks);
      choices(read, here(row), signal)
        .then((all) => {
          known.set(asks, all);
          changed();
        })
        .catch((error: unknown) => {
          // The next drawing asks once more.
          reading.delete(asks);
          if (!signal.aborted) {
            reportError(error);
          }
        });
    }
    const field = JSON.stringify([edited.name, key(row)]);
    if (have !== undefined) {
      last.set(field, have);
    }
    return have ?? last.get(field) ?? [];
  };

  const fieldOf = (edited: Edited): RowField<unknown> => {
    const { at: pointer, name, kind, closed } = edited;
    const value = (row: unknown): string | boolean => {
      const is = at(row, pointer);
      return kind === "yes" ? is === true : isMissing(is) ? "" : plain(is);
    };
    return {
      name,
      value,
      ...(kind === "choice" && {
        choices: (row) => {
          const all = choicesFor(edited, row);
          const is = String(value(row));
          // What stands there stays to be seen, also when it is no choice any more.
          return all.some((one) => one.value === is) ? all : [{ value: is, text: is }, ...all];
        },
      }),
      ...(closed && {
        closed: (row) => (holds(closed.when, here(row)) ? app.words[closed.words] : undefined),
      }),
    };
  };
  const all = new Map(fields.map((edited) => [edited.at, fieldOf(edited)]));

  // The call names a fault by its place in what was sent, such as
  // `changes[2].served`.
  const place = ("args" in act.does ? act.does.args : []).find(
    ({ value }) => value.from === "changed",
  )?.to;
  const list = place?.[0] === "body" ? place.slice(1).join(".") : place?.join(".");
  const rowAt = (path: string): { readonly n: number; readonly name: string } | undefined => {
    const [, before, n, name] = /^(.*)\[(\d+)\]\.(\w+)$/u.exec(path) ?? [];
    return before === list && name !== undefined ? { n: Number(n), name } : undefined;
  };

  const numbers = new Set(fields.filter((one) => one.number).map(({ name }) => name));
  /** A choice is held as a text, also where the call takes a number. */
  const sent = (values: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [
        name,
        numbers.has(name) && value !== "" ? Number(value) : value,
      ]),
    );

  return {
    field: (shown) =>
      shown !== undefined && "value" in shown && shown.value.from === "field"
        ? all.get(shown.value.at)
        : undefined,
    save: async (changes) => {
      let why: readonly FieldRefusal[] = [];
      const isDone = await run(
        act,
        {
          // A version that is newer than one of the changes would write over
          // what somebody else has saved since.
          ...came(changes.map(({ item }) => item)),
          row: undefined,
          changed: changes.map(({ item, values }) => ({ row: item, values: sent(values) })),
        },
        {
          own: {
            has: (path) => rowAt(path) !== undefined,
            refuse: (all) => {
              why = all;
            },
          },
        },
      );
      if (isDone) {
        return undefined;
      }
      const refused = why.map(({ field = "", text }) => {
        const row = rowAt(field);
        const key = row && changes[row.n]?.key;
        return row === undefined || key === undefined ? { text } : { key, field: row.name, text };
      });
      return refused.length === 0 ? [{ text: UNSAVED }] : refused;
    },
  };
}
