/**
 * lists.ts — the piece `list`: its rows in one of four looks, their groups and
 * kinds, and their acts.
 * @module
 */

import type { Column, ListPlan, Read, Row } from "../plan.ts";
import { actsOf } from "./acts.ts";
import type { Schema } from "./api.ts";
import { editOf } from "./edit.ts";
import type { ColumnFile, GroupFile, KindFile, KindsFile, PieceFile, RowFile } from "./format.ts";
import { isColumn, list } from "./format.ts";
import { goOf } from "./go.ts";
import type { Here, Scope } from "./scope.ts";
import { trim } from "./scope.ts";
import { labelOf, maybeShown, partsOf, shownOf } from "./shown.ts";
import { allows, whenOf } from "./sources.ts";

type Plan = Omit<ListPlan, "data" | "title" | "when" | "tools" | "into">;
type Groups = NonNullable<ListPlan["by"]>;
type Kinds = NonNullable<ListPlan["kinds"]>;

/** The kinds of rows a list tells apart, by the value of their field. */
export const kindsIn = (kinds: KindsFile | undefined): readonly [string, KindFile][] =>
  Object.entries(kinds ?? {}).filter(
    (entry): entry is [string, KindFile] => typeof entry[1] === "object",
  );

/** What a row of a list holds. */
export function rowIn(
  file: PieceFile,
  answer: Schema | undefined,
  at: string,
  { app, say }: Scope,
): Schema | undefined {
  const field = app.api.follow(answer, file.rows ?? "/items", `${at}/rows`, say);
  if (field !== undefined && field.kind !== "array") {
    say(`${at}/rows`, `${field.at} is no list`);
  }
  return app.api.itemsOf(field?.schema);
}

export function listOf(
  file: PieceFile,
  read: Read | undefined,
  here: Here,
  at: string,
  scope: Scope,
): Plan {
  const { parent, edit, mark } = file;
  holdLook(file, at, scope);
  if (parent !== undefined) {
    scope.app.api.follow(here.row, parent, `${at}/parent`, scope.say);
  }
  return trim<Plan>({
    piece: "list",
    as: list(file.as ?? "rows"),
    rows: file.rows ?? "/items",
    key: keyOf(file, here, `${at}/key`, scope),
    row: file.row && rowOf(file.row, here, `${at}/row`, scope),
    columns: file.columns?.map((column, i) =>
      columnOf(column, read, here, `${at}/columns/${String(i)}`, scope),
    ),
    by: file.by === undefined ? undefined : groupsOf(file.by, here, `${at}/by`, scope),
    parent,
    kinds: file.kinds && kindsOf(file.kinds, file.row, here, `${at}/kinds`, scope),
    go: file.go && goOf(file.go, here, `${at}/go`, scope),
    acts: actsOf(file.acts, here, `${at}/acts`, scope),
    many: actsOf(
      file.many,
      { ...here, row: undefined, several: { row: here.row, list: file } },
      `${at}/many`,
      scope,
    ),
    choose: file.choose,
    edit: edit && editOf(edit, file.columns ?? [], here, `${at}/edit`, scope),
    mark:
      mark &&
      trim<NonNullable<ListPlan["mark"]>>({
        new: mark.new && whenOf(mark.new, here, `${at}/mark/new`, scope),
        old: mark.old && whenOf(mark.old, here, `${at}/mark/old`, scope),
      }),
    empty: shownOf(file.empty ?? { is: "" }, here, `${at}/empty`, scope),
  });
}

/** Says what the look of a list needs and does not have. */
function holdLook(file: PieceFile, at: string, { say }: Scope): void {
  const looks = list(file.as ?? "rows");
  const titles = file.columns?.filter((one) => isColumn(one) && one.title !== undefined);
  const needs: readonly (readonly [missing: boolean, why: string])[] = [
    [file.key === undefined, 'a list needs "key", the field that tells its rows apart'],
    [file.empty === undefined, 'a list needs "empty", what stands there when it has no row'],
    [looks.includes("table") && file.columns === undefined, 'a table needs "columns"'],
    [looks.some((one) => one !== "table") && file.row === undefined, 'rows need a "row"'],
    [file.row !== undefined && file.row.title === undefined, 'a row needs a "title"'],
    [looks.includes("board") && file.by === undefined, 'a board needs "by"'],
    [looks.includes("tree") && file.parent === undefined, 'a tree needs "parent"'],
    [file.many !== undefined && file.choose !== "many", '"many" needs "choose": "many"'],
    [titles !== undefined && titles.length !== 1, "one column has to be the title"],
  ];
  for (const [missing, why] of needs) {
    if (missing) {
      say(at, why);
    }
  }
}

function keyOf(file: PieceFile, here: Here, at: string, { app, say }: Scope): readonly string[] {
  const pointers = list(file.key);
  for (const pointer of pointers) {
    if (app.api.follow(here.row, pointer, at, say)?.maybe === true) {
      say(at, `${pointer} can be missing, so it cannot tell rows apart`);
    }
  }
  return pointers;
}

const rowOf = (file: RowFile, here: Here, at: string, scope: Scope): Row =>
  trim<Row>({
    lead: maybeShown(file.lead, here, `${at}/lead`, scope),
    title: shownOf(file.title ?? { is: "" }, here, `${at}/title`, scope, true),
    line: partsOf(file.line, here, `${at}/line`, scope),
    facts: partsOf(file.facts, here, `${at}/facts`, scope),
    state: partsOf(file.state, here, `${at}/state`, scope),
    end: partsOf(file.end, here, `${at}/end`, scope),
  });

function columnOf(
  file: ColumnFile,
  read: Read | undefined,
  here: Here,
  at: string,
  scope: Scope,
): Column {
  const { title, value, line, label } = isColumn(file) ? file : { value: file };
  const shown = title ?? value ?? { is: "" };
  const pointer = typeof shown === "string" ? shown : shown.field;
  const order = pointer?.split("/").at(-1);
  const orders = read?.terms.find((term) => term.kind === "order")?.choices;
  return trim<Column>({
    label:
      label === undefined
        ? labelOf(shown, here, at, scope)
        : scope.app.words.need(`pages.${label}`, at, scope.say),
    title: maybeShown(title, here, `${at}/title`, scope, true),
    value: maybeShown(value, here, at, scope),
    line: partsOf(line, here, `${at}/line`, scope),
    sort: orders?.find((one) => one.value === order)?.value,
  });
}

function groupsOf(file: string | GroupFile, here: Here, at: string, scope: Scope): Groups {
  const { app, say } = scope;
  const group: GroupFile = typeof file === "string" ? { field: file } : file;
  const field = app.api.follow(here.row, group.field, at, say);
  const own = `fields.${field?.owner ?? ""}.${field?.name ?? ""}`;
  return trim<Groups>({
    at: group.field,
    order: field?.values?.map(String),
    words: field?.values && app.words.needValues(field, own, at, say),
    title: maybeShown(group.title, here, `${at}/title`, scope, true),
    facts: partsOf(group.facts, here, `${at}/facts`, scope),
    state: partsOf(group.state, here, `${at}/state`, scope),
    count: group.count && countOf(group.count, here, `${at}/count`, scope),
  });
}

/** How many rows of a group have a yes in a field: "4 of 5 served". */
function countOf(
  { field: at, words }: NonNullable<GroupFile["count"]>,
  here: Here,
  place: string,
  { app, say }: Scope,
): NonNullable<Groups["count"]> {
  const field = app.api.follow(here.row, at, place, say);
  if (field !== undefined && field.kind !== "boolean") {
    say(place, `${at} is no yes or no, so it cannot be counted`);
  }
  return { at, words: app.words.need(`pages.${words}`, place, say, ["n", "all"]) };
}

function kindsOf(
  file: KindsFile,
  row: RowFile | undefined,
  here: Here,
  at: string,
  scope: Scope,
): Kinds {
  const field = scope.app.api.follow(here.row, file.by, at, scope.say);
  const kinds = kindsIn(file).map(([value, kind]) => {
    const place = `${at}/${value}`;
    if (field !== undefined && !allows(field, value)) {
      const values = field.values?.join(", ") ?? "";
      scope.say(place, `"${value}" is no value of ${field.at}: ${values}`);
    }
    const own = trim<Kinds["of"][string]>({
      row: kind.row && rowOf({ ...row, ...kind.row }, here, `${place}/row`, scope),
      acts: actsOf(kind.acts, here, `${place}/acts`, scope),
      go: kind.go && goOf(kind.go, here, `${place}/go`, scope),
    });
    return [value, own] as const;
  });
  return { at: file.by, of: Object.fromEntries(kinds) };
}
