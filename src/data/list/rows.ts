/**
 * rows.ts — one entry of a list in, the description of its row out: as a
 * list's row, as a table's, and as a table's on a narrow page.
 * @module
 */

import { h, type Described, type Kid } from "../../core/draw/draw.js";
import { isShown, shown, textOf, unlinked, type Thing } from "../../core/shown/shown.js";
import { buttonsOf, type Act } from "./acts.js";
import type { HeadEntry } from "./model.js";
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
  /** What it is: the row's title, a number, or a state. Default: text. */
  readonly kind?: "title" | "number" | "state";
}

export interface RowOptions<T> {
  readonly acts?: (item: T) => readonly Act[];
  /** The address of the item's own page. Its title leads there. */
  readonly go?: (item: T) => string;
  /** Not seen before: the title is set in the heading weight. */
  readonly fresh?: (item: T) => boolean;
  /** Shown from an earlier reading: in muted ink. */
  readonly old?: (item: T) => boolean;
}

/** What a row is drawn with that is not its own. */
export interface RowDrawing {
  /** The menu every row shares. */
  readonly menu: string;
  readonly slim: boolean;
  readonly words: AllWords;
  /** The box that chooses it. */
  readonly box: Described | undefined;
}

/** What shows something, wrapped; else nothing. */
const some = (thing: Thing, wrap: (kid: Kid) => Kid, between?: string): Kid =>
  isShown(thing) ? wrap(shown(thing, between)) : null;

const flag = (on: boolean | undefined): true | undefined => (on === true ? true : undefined);

function titleOf<T>(item: T, title: Thing, options: RowOptions<T>): Kid {
  const href = options.go?.(item);
  return href === undefined
    ? h("span", { key: "title" }, shown(title))
    : h("a", { key: "title", href }, shown(unlinked(title)));
}

/** A row of a `.cp-list`. In a slim one the states stand under the words. */
export function listRow<T>(
  item: T,
  parts: RowParts<T>,
  options: RowOptions<T>,
  { menu, slim, words, box }: RowDrawing,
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
    },
    box,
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
    buttonsOf(options.acts?.(item) ?? [], textOf(title), menu, words),
  );
}

/** The column that names the row: the one that says so, else the first. */
const titleColumn = <T>(columns: readonly Column<T>[]): Column<T> | undefined =>
  columns.find(({ kind }) => kind === "title") ?? columns[0];

/** A table's columns as a row's parts: the title and its line, the states,
 *  and every other value with its line, so a narrow page leaves none out. */
export function partsOf<T>(columns: readonly Column<T>[]): RowParts<T> {
  const title = titleColumn(columns);
  const rest = columns.filter((c) => c !== title);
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

const colOf = (kind: Column<unknown>["kind"]): string | undefined =>
  kind === "number" ? "num" : undefined;

/** The cells of a table's row. */
export function tableRow<T>(
  item: T,
  columns: readonly Column<T>[],
  options: RowOptions<T>,
  { menu, words, box }: RowDrawing,
): Kid[] {
  const title = titleColumn(columns);
  const cells = columns.map((column, i) => {
    const { value, line, kind } = column;
    const isTitle = column === title;
    const thing = value(item);
    const under = some(line?.(item), (kid) => h("small", { class: "cp-meta" }, kid), " · ");
    if (isTitle) {
      const stack = h("div", { class: "cp-cell-stack" }, titleOf(item, thing, options), under);
      return h(
        "th",
        { key: String(i), scope: "row", "data-col": colOf(kind) },
        h("div", { class: "cp-title-cell" }, stack),
      );
    }
    // A second line that comes later must not take the first one's element.
    const kids =
      line === undefined
        ? shown(thing)
        : h("div", { class: "cp-cell-stack" }, h("span", null, shown(thing)), under);
    return h("td", { key: String(i), "data-col": colOf(kind) }, kids);
  });
  if (box !== undefined) {
    cells.unshift(h("td", { key: "select", "data-col": "select" }, box));
  }
  if (options.acts === undefined) {
    return cells;
  }
  const buttons = buttonsOf(options.acts(item), textOf(title?.value(item)), menu, words);
  return [
    ...cells,
    h("td", { key: "acts", "data-col": "actions" }, h("div", { class: "cp-toolbar" }, buttons)),
  ];
}

export function tableHead(
  columns: readonly Column<never>[],
  acts: string | undefined,
  box: Described | undefined,
): Described {
  return h(
    "tr",
    null,
    box !== undefined && h("th", { key: "select", scope: "col", "data-col": "select" }, box),
    columns.map(({ head, kind }) => h("th", { scope: "col", "data-col": colOf(kind) }, head)),
    acts !== undefined &&
      h(
        "th",
        { scope: "col", "data-col": "actions" },
        h("span", { class: "cp-visually-hidden" }, acts),
      ),
  );
}

/** A group's head: a heading, and in a table across all its columns. */
export function headRow<T>(
  entry: HeadEntry<T>,
  words: ((name: string, items: readonly T[]) => Thing) | undefined,
  columns: number,
): Described {
  const heading = h(
    "h3",
    { class: "cp-list-heading" },
    shown(words?.(entry.head, entry.items) ?? entry.head),
  );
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
