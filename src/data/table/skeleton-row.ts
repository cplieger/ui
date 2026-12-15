/**
 * skeleton-row.ts — `skeletonRow()`, the row standing for a `.cp-table`
 * row that loads, which the table and a keyed table body both draw.
 * @module
 */

import { bone, boxOf, drawnSize, sizedAt, stackBones } from "../../feedback/skeleton/bone.js";
import { isTag } from "../../core/realm/realm.js";

type Shape =
  | { readonly kind: "bar" }
  | { readonly kind: "none" }
  | {
      readonly kind: "cover" | "title" | "stack";
      /** The loaded stack, whose lines its bars keep; none draws two. */
      readonly from: Element | null;
    };

const BAR: Shape = { kind: "bar" };
const NONE: Shape = { kind: "none" };
const COVER: Shape = { kind: "cover", from: null };
const ATTRS = ["col", "priority"] as const;

function shapeOf(cell: Element | undefined): Shape {
  const title = cell?.querySelector(":scope > .cp-title-cell");
  // A title cell its style hides draws nothing, its cover included.
  if (title != null && boxOf(title) === "none") {
    return NONE;
  }
  if (title != null) {
    return {
      kind: title.querySelector(":scope > .cp-cover") === null ? "title" : "cover",
      from: title.querySelector(":scope > .cp-cell-stack"),
    };
  }
  const stack = cell?.querySelector(":scope > .cp-cell-stack");
  return stack == null ? BAR : { kind: "stack", from: stack };
}

interface Spot {
  readonly span: number;
  readonly down: number;
  readonly data: Partial<Record<(typeof ATTRS)[number], string>>;
  readonly shape: Shape;
  /** The loaded cell it stands for, whose width it keeps as its least. */
  readonly cell?: HTMLTableCellElement;
}

function boneCell(row: HTMLTableRowElement, spot: Spot): void {
  const cell = row.insertCell();
  cell.colSpan = spot.span;
  cell.rowSpan = spot.down;
  for (const name of ATTRS) {
    const value = spot.data[name];
    if (value !== undefined) {
      cell.dataset[name] = value;
    }
  }
  const { shape } = spot;
  if (shape.kind === "none") {
    return;
  }
  if (shape.kind === "bar") {
    cell.append(bone());
    return;
  }
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  stackBones(stack, shape.from, 2);
  if (shape.kind === "stack") {
    if (stack.childElementCount > 1) {
      stack.lastElementChild?.setAttribute("data-variant", "last");
    }
    cell.append(stack);
    return;
  }
  const title = document.createElement("div");
  title.className = "cp-title-cell";
  if (shape.kind === "cover") {
    title.append(bone());
  }
  title.append(stack);
  cell.append(title);
}

/** `rows` laid out as a grid: per row, the cell over each column, and each
 *  cell's first column. A tr's `cells` lacks a cell spanning down from a
 *  row above, so its index is not its column. */
function layOut(rows: readonly HTMLTableRowElement[]): {
  readonly slots: (HTMLTableCellElement | undefined)[][];
  readonly start: Map<HTMLTableCellElement, number>;
} {
  const slots: (HTMLTableCellElement | undefined)[][] = rows.map(() => []);
  const start = new Map<HTMLTableCellElement, number>();
  rows.forEach((tr, r) => {
    let c = 0;
    for (const cell of tr.cells) {
      while (slots[r]?.[c] !== undefined) {
        c += 1;
      }
      start.set(cell, c);
      const down = cell.rowSpan === 0 ? rows.length - r : Math.min(cell.rowSpan, rows.length - r);
      for (const line of slots.slice(r, r + down)) {
        for (let k = c; k < c + cell.colSpan; k += 1) {
          line[k] = cell;
        }
      }
      c += cell.colSpan;
    }
  });
  return { slots, start };
}

/** Per body column, the head cell over it in the last head row, nearest
 *  the body. */
function headSlots(head: HTMLTableSectionElement | null): (HTMLTableCellElement | undefined)[] {
  return layOut([...(head?.rows ?? [])]).slots.at(-1) ?? [];
}

/** The head's `data-col` and `data-priority` over `slots`, each only when
 *  every slot's head cell gives the same value. */
function headData(slots: readonly (HTMLTableCellElement | undefined)[]): Spot["data"] {
  const data: Partial<Record<(typeof ATTRS)[number], string>> = {};
  for (const name of ATTRS) {
    const values = new Set(slots.map((th) => th?.dataset[name]));
    const [only] = values;
    if (values.size === 1 && only !== undefined) {
      data[name] = only;
    }
  }
  return data;
}

/** A spot laid over the columns from `at`, standing for `cell`. */
interface Placed extends Spot {
  readonly at: number;
  readonly cell: HTMLTableCellElement;
}

/** Each cell's first column in `loaded`'s section, laid out down to
 *  `loaded`: a cell's column turns only on the rows above it. */
function startsOf(loaded: HTMLTableRowElement): ReadonlyMap<HTMLTableCellElement, number> {
  const section = loaded.parentElement;
  const rows = isTag(section, "thead", "tbody", "tfoot") ? [...section.rows] : [loaded];
  return layOut(rows.slice(0, rows.indexOf(loaded) + 1)).start;
}

/** One spot per cell of `loaded`, its own `data-col` and `data-priority`
 *  first, then the head's over the columns it covers, which a cell
 *  spanning down from a row above in its section moves along. `start`
 *  holds each cell's first column. */
function loadedSpots(
  loaded: HTMLTableRowElement,
  slots: readonly (HTMLTableCellElement | undefined)[],
  start: ReadonlyMap<HTMLTableCellElement, number> = startsOf(loaded),
): Placed[] {
  return [...loaded.cells].map((cell) => {
    const column = start.get(cell) ?? 0;
    const data = { ...headData(slots.slice(column, column + cell.colSpan)) };
    for (const name of ATTRS) {
      const own = cell.dataset[name];
      if (own !== undefined) {
        data[name] = own;
      }
    }
    return { span: cell.colSpan, down: cell.rowSpan, data, shape: shapeOf(cell), at: column, cell };
  });
}

/** `loaded`'s spots as a row of every column that spans none below it: a
 *  column a cell from a row above covers takes a bar under its head cell. */
function wholeSpots(
  loaded: HTMLTableRowElement,
  slots: readonly (HTMLTableCellElement | undefined)[],
): Spot[] {
  const own = loadedSpots(loaded, slots).sort((a, b) => a.at - b.at);
  const last = own.at(-1);
  const end = Math.max(slots.length, last === undefined ? 0 : last.at + last.span);
  const spots: Spot[] = [];
  let c = 0;
  const gap = (to: number): void => {
    while (c < to) {
      const head = slots[c];
      let span = 1;
      while (c + span < to && slots[c + span] === head) {
        span += 1;
      }
      spots.push({ span, down: 1, data: headData(slots.slice(c, c + span)), shape: BAR });
      c += span;
    }
  };
  for (const spot of own) {
    gap(spot.at);
    spots.push({ ...spot, down: 1 });
    c = Math.max(c, spot.at + spot.span);
  }
  gap(end);
  return spots;
}

/** One spot per head cell, for a table with no loaded row: the first
 *  column without a `data-col` holds a cover when `media`. */
function headSpots(slots: readonly (HTMLTableCellElement | undefined)[], media: boolean): Spot[] {
  const heads = slots.filter(
    (cell, i): cell is HTMLTableCellElement => cell !== undefined && cell !== slots[i - 1],
  );
  const lead = heads.findIndex((th) => th.dataset["col"] === undefined);
  const spots = heads.map((head, i) => ({
    span: head.colSpan,
    down: 1,
    data: headData([head]),
    shape: media && i === lead ? COVER : BAR,
  }));
  return spots.length > 0 ? spots : [{ span: 1, down: 1, data: {}, shape: media ? COVER : BAR }];
}

/**
 * A row in the shape of `table`'s loaded rows: per loaded cell, a cover and
 * a bar per line, a bar per line or one bar, with the cell's or its head's
 * `data-col` and `data-priority`. `from`, else the first loaded body row,
 * gives the shapes, and while laid out its height and cells' widths, so give
 * each drawn row its own; with neither, the head's cells and the table's
 * `data-row` do (`media`, or a length).
 */
export function skeletonRow(
  table: HTMLTableElement,
  from?: HTMLTableRowElement,
): HTMLTableRowElement {
  return drawRow(
    table,
    from ??
      [...table.tBodies]
        .flatMap((body) => [...body.rows])
        .find((r) => r.matches(":not([data-skeleton], [data-part])")),
  );
}

/**
 * `skeletonRow(table, row)` for each of `rows`, in order, laying out the
 * head and each section the rows sit in once for them all, where a row at
 * a time lays out its section down to that row.
 */
export function skeletonRows(
  table: HTMLTableElement,
  rows: readonly HTMLTableRowElement[],
): HTMLTableRowElement[] {
  const slots = headSlots(table.tHead);
  const sections = new Map<HTMLTableSectionElement, ReadonlyMap<HTMLTableCellElement, number>>();
  return rows.map((row) => {
    const section = row.parentElement;
    let start: ReadonlyMap<HTMLTableCellElement, number> | undefined;
    if (isTag(section, "thead", "tbody", "tfoot")) {
      start = sections.get(section);
      if (start === undefined) {
        start = layOut([...section.rows]).start;
        sections.set(section, start);
      }
    }
    return drawRow(table, row, false, { slots, start });
  });
}

/** The row a keyed table body's skeletons clone, in a table or not: every
 *  column, none spanning down, so the body leaves out the columns a row
 *  above covers at each place. One outside a table has no head or
 *  `data-row`, so `from` alone shapes it, or one bar stands for the row. */
export function bodySkeleton(
  body: HTMLTableSectionElement,
  from?: HTMLTableRowElement,
): HTMLTableRowElement {
  const table = body.closest("table");
  const loaded =
    from ??
    (table === null
      ? undefined
      : [...table.tBodies]
          .flatMap((b) => [...b.rows])
          .find((r) => r.matches(":not([data-skeleton], [data-part])")));
  return drawRow(table, loaded, true);
}

/** The head's columns, and each cell's first column in its section, laid
 *  out once for a batch of rows. */
interface Laid {
  readonly slots: readonly (HTMLTableCellElement | undefined)[];
  readonly start: ReadonlyMap<HTMLTableCellElement, number> | undefined;
}

function drawRow(
  table: HTMLTableElement | null,
  loaded: HTMLTableRowElement | undefined,
  whole = false,
  laid?: Laid,
): HTMLTableRowElement {
  const slots = laid?.slots ?? headSlots(table?.tHead ?? null);
  const declared = table?.dataset["row"];
  const row = document.createElement("tr");
  const spots: Spot[] =
    loaded === undefined
      ? headSpots(slots, declared === "media")
      : whole
        ? wholeSpots(loaded, slots)
        : loadedSpots(loaded, slots, laid?.start);
  for (const spot of spots) {
    boneCell(row, spot);
  }
  // A row's height is the least it takes, so the loaded row's drawn one
  // holds wrapped lines the bars do not draw. A bar has no intrinsic
  // width, so a column its content sized (actions, a number) would give
  // its width to the others: each cell takes its loaded one as its least.
  // Both hold only at the width they were drawn at.
  const height = drawnSize(loaded);
  if (height !== undefined) {
    row.style.blockSize = `${String(height)}px`;
    spots.forEach((spot, i) => {
      const width = drawnSize(spot.cell, "width");
      const stand = row.cells[i];
      if (stand !== undefined && width !== undefined) {
        stand.style.minInlineSize = `${String(width)}px`;
      }
    });
    // The row goes in a body, so its holder, the table's container, sits
    // three levels up; a body out of a table holds it two.
    if (table === null) {
      sizedAt(row, loaded?.parentElement?.parentElement, 2);
    } else {
      sizedAt(row, table.parentElement, 3);
    }
  } else if (loaded === undefined && declared !== undefined && declared !== "media") {
    for (const cell of row.cells) {
      cell.style.blockSize = declared;
    }
  }
  row.dataset["skeleton"] = "";
  row.setAttribute("aria-hidden", "true");
  return row;
}

/**
 * Fits each skeleton in `body` to the columns free at its place, from
 * `template`, the whole row they clone: a column a cell from a row above
 * spans down over is left out, as the table lays a row out. `fitted` keeps
 * the columns each was fit to; one missing from it is fit anew.
 */
export function fitStands(
  body: HTMLTableSectionElement,
  template: HTMLTableRowElement,
  fitted: WeakMap<HTMLTableRowElement, string>,
): void {
  // Per column, how many rows below this one a cell above still covers.
  let below: number[] = [];
  for (const tr of body.rows) {
    if (tr.dataset["skeleton"] !== undefined) {
      const covered = new Set<number>();
      below.forEach((n, c) => {
        if (n > 0) {
          covered.add(c);
        }
      });
      const key = [...covered].join(" ");
      if (fitted.get(tr) !== key) {
        fitted.set(tr, key);
        const cells: HTMLTableCellElement[] = [];
        let c = 0;
        for (const cell of template.cells) {
          let free = 0;
          for (let k = c; k < c + cell.colSpan; k += 1) {
            free += covered.has(k) ? 0 : 1;
          }
          c += cell.colSpan;
          if (free > 0) {
            const copy = cell.cloneNode(true) as HTMLTableCellElement;
            copy.colSpan = free;
            cells.push(copy);
          }
        }
        tr.replaceChildren(...cells);
      }
    }
    const next = below.map((n) => Math.max(0, n - 1));
    let c = 0;
    for (const cell of tr.cells) {
      while ((below[c] ?? 0) > 0) {
        c += 1;
      }
      const down = cell.rowSpan === 0 ? Infinity : cell.rowSpan - 1;
      for (let k = c; k < c + cell.colSpan; k += 1) {
        next[k] = Math.max(next[k] ?? 0, down);
      }
      c += cell.colSpan;
    }
    below = next;
  }
}
