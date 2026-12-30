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

export interface Edits {
  /** The field that stands in the place of `shown`, where that is edited. */
  readonly field: (shown: Shown | undefined) => RowField<unknown> | undefined;
  readonly save: Save;
}

interface Around {
  readonly here: (row: unknown) => Here;
  /** What stood round a row when it came. */
  readonly came: (row: unknown) => Here;
  /** Draws the list anew. */
  readonly changed: () => void;
  readonly site: Pick<Site, "app" | "run" | "choices" | "signal">;
}

export function editsOf(
  { save: act, fields }: Edit,
  { here, came, changed, site: { app, run, choices, signal } }: Around,
): Edits {
  /** The choices that were read, by what they were asked with. */
  const known = new Map<string, readonly Choice[]>();
  const choicesFor = ({ choices: fixed, read }: Edited, row: unknown): readonly Choice[] => {
    if (read === undefined) {
      return (fixed ?? []).map(({ value, words }) => ({ value, text: app.words[words] ?? value }));
    }
    const asks = JSON.stringify([read.call, argsOf(read.args, here(row))]);
    const have = known.get(asks);
    if (have === undefined) {
      known.set(asks, []);
      choices(read, here(row), signal)
        .then((all) => {
          known.set(asks, all);
          changed();
        })
        .catch((error: unknown) => {
          // The next drawing asks once more.
          known.delete(asks);
          if (!signal.aborted) {
            reportError(error);
          }
        });
    }
    return have ?? [];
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
          // The oldest change says what the others were made beside.
          ...came(changes[0]?.item),
          row: undefined,
          changed: changes.map(({ item, values }) => ({ row: item, values })),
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
