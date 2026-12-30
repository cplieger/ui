/**
 * edit.ts — fields that are edited in the rows of a table and saved together
 * by one call.
 * @module
 */

import type { ListPlan } from "../plan.ts";
import { actOf } from "./acts.ts";
import { choicesFrom, fixedChoices } from "./choices.ts";
import type { ColumnFile, EditedFile, EditFile } from "./format.ts";
import { isColumn, list } from "./format.ts";
import type { Here, Scope } from "./scope.ts";
import { trim } from "./scope.ts";
import { fitsKind, whenOf } from "./sources.ts";

type Edit = NonNullable<ListPlan["edit"]>;
type Edited = Edit["fields"][number];

export function editOf(
  { fields: files, ...act }: EditFile,
  columns: readonly ColumnFile[],
  here: Here,
  at: string,
  scope: Scope,
): Edit {
  const fields = list(files).flatMap((file, i) => {
    const field = typeof file === "string" ? { field: file } : file;
    return editedOf(field, columns, here, `${at}/fields/${String(i)}`, scope);
  });
  const edited = fields.map((field) => field.name);
  return {
    save: actOf(act, { ...here, edited, row: undefined, several: { row: here.row } }, at, scope),
    fields,
  };
}

function editedOf(
  file: EditedFile,
  columns: readonly ColumnFile[],
  here: Here,
  at: string,
  scope: Scope,
): readonly Edited[] {
  const { app, say } = scope;
  const field = app.api.follow(here.row, file.field, at, say);
  if (field === undefined) {
    return [];
  }
  if (!columns.some((column) => shows(column, file.field))) {
    say(at, `${field.at} is edited, and no column shows it`);
  }
  const isSwitch = field.kind === "boolean";
  if (!isSwitch && field.values === undefined && file.from === undefined) {
    const what = field.kind === "string" ? "a free text" : `of the kind ${field.kind}`;
    say(at, `${field.at} is ${what}: say with "from" what can be chosen`);
  }
  const own = `fields.${field.owner ?? ""}.${field.name}`;
  return [
    trim<Edited>({
      at: field.at,
      name: field.name,
      kind: isSwitch ? "yes" : "choice",
      number: fitsKind(field.kind, "number") && field.kind !== "any" ? true : undefined,
      choices: fixedChoices(field, own, at, scope),
      read: file.from && choicesFrom(file.from, here, at, scope).read,
      closed: file.closed && {
        when: whenOf(file.closed.when, here, `${at}/closed/when`, scope),
        words: app.words.need(`pages.${file.closed.words}`, `${at}/closed`, say),
      },
    }),
  ];
}

const shows = (column: ColumnFile, pointer: string): boolean => {
  const value = isColumn(column) ? column.value : column;
  return (typeof value === "object" ? value.field : value) === pointer;
};
