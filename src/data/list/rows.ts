/**
 * rows.ts — one entry of a list in, the description of its row out: as a
 * list's row, as a table's, and as a table's on a narrow page.
 * @module
 */

import { h, type Described, type Kid } from "../../core/draw/draw.js";
import { safeHref } from "../../core/href/href.js";
import {
  isShown,
  leads,
  marked,
  shown,
  textOf,
  unlinked,
  type Thing,
} from "../../core/shown/shown.js";
import { buttonsOf, type Act, type Busy } from "./acts.js";
import type { RowField } from "./edits.js";
import type { SortValue } from "./model.js";
import type { AllWords } from "./words.js";

/** What stands somewhere for an item. */
export type Show<T> = (item: T) => Thing;

export interface RowParts<T> {
  readonly lead?: Show<T>;
  readonly title: Show<T>;
  readonly line?: Show<T>;
  readonly facts?: Show<T>;
  readonly state?: Show<T>;
  readonly end?: Show<T>;
}

export interface Column<T> {
  readonly head: string;
  readonly value: Show<T>;
  /** A second line under the value. */
  readonly line?: Show<T>;
  /** Makes the head a button that sorts by it: the value to sort by, or the
   *  name the server sorts by, which `order` is told. */
  readonly sort?: string | ((item: T) => SortValue);
  /** Makes the value a field that a person can change, where the list has a
   *  `save`. */
  readonly field?: RowField<T>;
  /** What it is: the row's title, a number, or a state. Default: text. */
  readonly kind?: "title" | "number" | "state";
}

export interface RowOptions<T> {
  readonly acts?: (item: T) => readonly Act[];
  /** The address of the item's own page, or none. Its title leads there. */
  readonly go?: (item: T) => string | undefined;
  /** Is what is open now: beside the list, or `"page"` where the title leads
   *  to the page itself. */
  readonly current?: (item: T) => boolean | "page";
  /** Not seen before: the title is set in the heading weight. */
  readonly fresh?: (item: T) => boolean;
  /** Shown from an earlier reading: in muted ink. */
  readonly old?: (item: T) => boolean;
}

/** Whether a row is open, and what it opens. */
export interface Fold {
  /** The button's name. */
  readonly name: string;
  /** The element it opens. A tree's rows have none. */
  readonly id?: string;
  readonly open: boolean;
  readonly toggle: () => void;
}

/** What a row is drawn with that is not its own. */
export interface RowDrawing {
  /** The menu every row shares. */
  readonly menu: string;
  readonly slim: boolean;
  /** What the row is called. */
  readonly name: string;
  readonly words: AllWords;
  readonly busy: Busy;
  /** The box that chooses it. */
  readonly box: Described | undefined;
  /** What opens in it, or `null` where only other rows have something. */
  readonly fold: Fold | null | undefined;
}

/** Draws a column's field, or nothing for a column without one. */
export type FieldOf<T> = (column: Column<T>, item: T) => Kid;

/** What shows something, wrapped; else nothing. */
const some = (thing: Thing, wrap: (kid: Kid) => Kid, between?: string): Kid =>
  isShown(thing) ? wrap(shown(thing, between)) : null;

const currentOf = <T>(item: T, { current }: RowOptions<T>): string | undefined => {
  const now = current?.(item) ?? false;
  return now === false ? undefined : String(now);
};

const flag = (on: boolean | undefined): true | undefined => (on === true ? true : undefined);

/** A line that is cut where it has no room, as a button that shows the whole
 *  of it: under a mouse, a finger and the keys. */
const cutLine = (key: string, look: string | undefined, thing: Thing, between?: string): Kid =>
  h(
    "button",
    {
      key,
      class: look,
      type: "button",
      "data-cp-tip": textOf(thing, between),
      "data-cp-tip-toggle": true,
    },
    shown(thing, between),
  );

function titleOf<T>(item: T, named: Thing, options: RowOptions<T>, isCut = false): Kid {
  const title = marked(named);
  const href = safeHref(options.go?.(item));
  if (href !== undefined) {
    return h(
      "a",
      {
        key: "title",
        href,
        "aria-current": currentOf(item, options),
        "data-cp-tip": isCut ? textOf(title) : undefined,
      },
      shown(unlinked(title)),
    );
  }
  return isCut && isShown(title) && !leads(title)
    ? cutLine("title", undefined, title)
    : h("span", { key: "title" }, shown(title));
}

/** The button that opens a row named `name`. */
const opener = (fold: Fold | null): Described =>
  fold === null
    ? h("span", { key: "fold", class: "cp-list-shut" })
    : h(
        "button",
        {
          key: "fold",
          class: "cp-button",
          "data-variant": "quiet",
          "data-size": "sm",
          type: "button",
          "aria-expanded": String(fold.open),
          "aria-controls": fold.open ? fold.id : undefined,
          "aria-label": fold.name,
          on: { click: fold.toggle },
        },
        h("span", { class: "cp-icon", "data-cp-icon": "chevron-right", "aria-hidden": "true" }),
      );

/** A row of a `.cp-list`. In a slim one the states stand under the words. */
export function listRow<T>(
  item: T,
  parts: RowParts<T>,
  options: RowOptions<T>,
  { menu, slim, words, name, busy, box, fold }: RowDrawing,
): Described {
  const title = parts.title(item);
  const state = some(parts.state?.(item), (kid) =>
    h("span", { key: "state", class: "cp-cluster" }, kid),
  );
  const end = some(parts.end?.(item), (kid) => kid);
  return h(
    "div",
    {
      class: "cp-list-row",
      "data-unread": flag(options.fresh?.(item)),
      "data-kept": flag(options.old?.(item)),
      "data-current": flag(currentOf(item, options) !== undefined),
    },
    box,
    fold !== undefined && opener(fold),
    some(parts.lead?.(item), (kid) => kid),
    h(
      "span",
      { key: "words", class: "cp-cell-stack" },
      titleOf(item, title, options),
      some(parts.line?.(item), (kid) => h("small", { key: "line" }, kid), " · "),
      some(
        parts.facts?.(item),
        (kid) => h("small", { key: "facts", class: "cp-meta" }, kid),
        " · ",
      ),
      slim && state,
    ),
    (end !== null || (state !== null && !slim)) &&
      h("span", { key: "end", "data-part": "end" }, end, !slim && state),
    buttonsOf(options.acts?.(item) ?? [], name, menu, words, busy),
  );
}

/** The column that names the row: the one that says so, else the first. */
const titleColumn = <T>(columns: readonly Column<T>[]): Column<T> | undefined =>
  columns.find(({ kind }) => kind === "title") ?? columns[0];

/** A table's columns as a row's parts: the title and its line, the states,
 *  and every other value with its line, so a narrow page leaves none out. */
export function partsOf<T>(
  columns: readonly Column<T>[],
  edited: (column: Column<T>) => boolean = () => false,
): RowParts<T> {
  const title = titleColumn(columns);
  const rest = columns.filter((c) => c !== title && !edited(c));
  const all =
    (list: readonly Column<T>[]): Show<T> =>
    (item) =>
      list.flatMap(({ value, line }) => [value(item), line?.(item)]);
  return {
    title: title?.value ?? (() => null),
    ...(title?.line !== undefined && { line: title.line }),
    facts: all(rest.filter(({ kind }) => kind !== "state")),
    state: all(rest.filter(({ kind }) => kind === "state")),
  };
}

/** A column's second line. */
const under = <T>({ line }: Column<T>, item: T): Kid =>
  some(line?.(item), (kid) => h("small", { key: "line", class: "cp-meta" }, kid), " · ");

/** The fields of a row on a narrow page, each after its column's head. */
export const rowFields = <T>(
  item: T,
  columns: readonly Column<T>[],
  fieldOf: FieldOf<T>,
): Described =>
  h(
    "div",
    { key: "fields", class: "cp-list-fields" },
    columns.map((column, i) =>
      h(
        "div",
        { key: String(i) },
        h("span", { class: "cp-meta", "aria-hidden": "true" }, column.head),
        fieldOf(column, item),
        under(column, item),
      ),
    ),
  );

const colOf = (kind: Column<unknown>["kind"]): string | undefined =>
  kind === "number" ? "num" : undefined;

/** The cells of a table's row. */
export function tableRow<T>(
  item: T,
  columns: readonly Column<T>[],
  options: RowOptions<T>,
  { menu, words, name, busy, box, fold }: RowDrawing,
  fieldOf?: FieldOf<T>,
): Kid[] {
  const title = titleColumn(columns);
  const cells = columns.map((column, i) => {
    const { value, line, kind, field } = column;
    if (field !== undefined && fieldOf !== undefined) {
      return h(
        "td",
        { key: String(i), "data-col": "field" },
        fieldOf(column, item),
        under(column, item),
      );
    }
    const isTitle = column === title;
    const thing = value(item);
    if (isTitle) {
      const second = line?.(item);
      const stack = h(
        "div",
        { class: "cp-cell-stack" },
        titleOf(item, thing, options, true),
        isShown(second) && !leads(second)
          ? cutLine("line", "cp-meta", second, " · ")
          : under(column, item),
      );
      return h(
        "th",
        { key: String(i), scope: "row", "data-col": colOf(kind) },
        h("div", { class: "cp-title-cell" }, stack),
      );
    }
    // Several states keep apart as in a row of a list.
    const own =
      kind === "state"
        ? some(thing, (kid) => h("span", { class: "cp-cluster" }, kid))
        : shown(thing);
    // A second line that comes later must not take the first one's element.
    const kids =
      line === undefined
        ? own
        : h("div", { class: "cp-cell-stack" }, h("span", null, own), under(column, item));
    return h("td", { key: String(i), "data-col": colOf(kind) }, kids);
  });
  if (fold !== undefined) {
    cells.unshift(h("td", { key: "fold", "data-col": "expand" }, opener(fold)));
  }
  if (box !== undefined) {
    cells.unshift(h("td", { key: "select", "data-col": "select" }, box));
  }
  if (options.acts === undefined) {
    return cells;
  }
  const buttons = buttonsOf(options.acts(item), name, menu, words, busy);
  return [
    ...cells,
    h("td", { key: "acts", "data-col": "actions" }, h("div", { class: "cp-toolbar" }, buttons)),
  ];
}

/** The order a head shows, and what a press on it does. */
export interface HeadOrder {
  readonly now: "ascending" | "descending" | undefined;
  readonly press: () => void;
}

export function tableHead<T>(
  columns: readonly Column<T>[],
  orderOf: (column: number) => HeadOrder | undefined,
  first: { readonly box: Described | undefined; readonly fold: string | undefined },
  acts: string | undefined,
): Described {
  const unseen = (words: string): Described => h("span", { class: "cp-visually-hidden" }, words);
  return h(
    "tr",
    null,
    first.box !== undefined &&
      h("th", { key: "select", scope: "col", "data-col": "select" }, first.box),
    first.fold !== undefined &&
      h("th", { key: "fold", scope: "col", "data-col": "expand" }, unseen(first.fold)),
    columns.map(({ head, kind }, i) => {
      const order = orderOf(i);
      return h(
        "th",
        { scope: "col", "data-col": colOf(kind), "aria-sort": order?.now },
        order === undefined
          ? head
          : h("button", { class: "cp-sort", type: "button", on: { click: order.press } }, head),
      );
    }),
    acts !== undefined &&
      h("th", { key: "acts", scope: "col", "data-col": "actions" }, unseen(acts)),
  );
}

/** A group's head: a heading, and in a table across all its columns. */
export function headRow(words: Thing, columns: number, level: 2 | 3 | 4 | 5 | 6 = 3): Described {
  const heading = h(`h${level}`, { class: "cp-list-heading" }, shown(words));
  return columns === 0 ? heading : h("td", { colspan: columns }, heading);
}

/** What stands for a row the app could not show. */
export const brokenRow = (words: string, columns: number): Described =>
  columns === 0
    ? h(
        "div",
        { class: "cp-list-row" },
        h("span", { class: "cp-cell-stack" }, h("span", null, words)),
      )
    : h("td", { colspan: columns }, words);
