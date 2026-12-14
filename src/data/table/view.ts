/**
 * view.ts — a table view: the `.cp-table` an element shows in its drawing's
 * place, such as a chart's or a state history's, written from a
 * `TableModel` by `syncTable()` and kept in place across updates, and
 * `tableView()`, the app's Table view button that switches to it and back.
 * @module
 */

import { until } from "../../core/lifetime/lifetime.js";
import { setAttr } from "../../core/tree/tree.js";
import { dateAt } from "../scale/time.js";

/** Text, or an instant written in a `<time datetime>`, as a calendar date
 *  (the UTC day of `at`) when `date` is set. HTML's date strings take a
 *  year above 0 with no sign, so an instant before year 1 is its text alone
 *  (https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#dates). */
export type Part = string | { readonly at: number; readonly text: string; readonly date?: boolean };

export interface Cell {
  readonly parts: readonly Part[];
  readonly num: boolean;
}

export interface Row {
  /** Unique within its `<tbody>`, such as a chart's x or its category. */
  readonly key: string;
  readonly head: readonly Part[];
  /** A group's head row's header names its `<tbody>`; any other row's its row. */
  readonly scope?: "rowgroup";
  /** How many columns the header spans, when it stands across the row. */
  readonly span?: number;
  readonly cells: readonly Cell[];
}

/** A run of a table's rows in a `<tbody>` of its own, after its head row. */
export interface Group {
  /** The group's name, unique among the table's groups. */
  readonly key: string;
  readonly head: Row;
  /** How many of the table's rows, in order from the last group's, it holds. */
  readonly count: number;
}

/** A head over a run of the table's columns, a `<colgroup>` of them. */
interface Band {
  readonly text: string;
  readonly span: number;
}

export interface TableModel {
  readonly corner: string;
  readonly columns: readonly { readonly text: string; readonly num: boolean }[];
  /** Heads over the columns after the first `lead`, in a row above
   *  theirs; the corner and the lead columns head both rows. */
  readonly bands?: readonly Band[];
  readonly lead?: number;
  readonly rows: readonly Row[];
  /** Groups that split `rows` into a `<tbody>` each, such as a tree's;
   *  one `<tbody>` for every row without them. */
  readonly groups?: readonly Group[];
  /** A Total row, in the table's `<tfoot>`. */
  readonly foot?: Row;
  /** The sentences after the table, such as a chart's rules and notes. */
  readonly after: string;
}

function write(el: HTMLElement, parts: readonly Part[], isolate: boolean): void {
  const text = (s: string): Node | string => {
    if (!isolate) {
      return s;
    }
    const bdi = document.createElement("bdi");
    bdi.textContent = s;
    return bdi;
  };
  const nodes = document.createDocumentFragment();
  for (const p of parts) {
    if (typeof p === "string") {
      nodes.append(text(p));
      continue;
    }
    const at = dateAt(p.at, "renderChart: an instant the table writes");
    if (at.getUTCFullYear() < 1) {
      nodes.append(text(p.text));
      continue;
    }
    const time = document.createElement("time");
    const iso = at.toISOString().replace(/^\+/u, "");
    time.dateTime = p.date === true ? iso.slice(0, iso.indexOf("T")) : iso;
    time.textContent = p.text;
    nodes.append(time);
  }
  el.replaceChildren(nodes);
}

function headCell(text: string, num: boolean): HTMLTableCellElement {
  const th = document.createElement("th");
  th.scope = "col";
  if (num) {
    th.dataset["col"] = "num";
  }
  write(th, [text], true);
  return th;
}

function bodyRow(row: Row, isolate: boolean): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.dataset["key"] = row.key;
  const th = document.createElement("th");
  th.scope = row.scope ?? "row";
  if (row.span !== undefined) {
    th.colSpan = row.span;
  }
  // A group's head is always the app's name: a tree's group, a panel.
  write(th, row.head, isolate || row.scope === "rowgroup");
  tr.append(th);
  for (const c of row.cells) {
    const td = document.createElement("td");
    if (c.num) {
      td.dataset["col"] = "num";
    }
    write(td, c.parts, false);
    tr.append(td);
  }
  return tr;
}

// An empty corner is a plain cell, since a header must name something.
function cornerCell(text: string): HTMLTableCellElement {
  if (text === "") {
    return document.createElement("td");
  }
  const th = document.createElement("th");
  th.scope = "col";
  th.textContent = text;
  return th;
}

const headSignature = (t: TableModel): string =>
  JSON.stringify([t.corner, t.columns.map((c) => c.text), t.bands ?? [], t.lead ?? 0]);

// The head's rows: the column heads, under the bands' heads when the table
// has bands, beside the corner and the lead columns, which head both rows.
function writeHead(table: HTMLTableElement, t: TableModel): void {
  const bands = t.bands ?? [];
  const lead = t.lead ?? 0;
  const tall = bands.length > 0;
  if (tall) {
    // scope="colgroup" names the columns of the <colgroup> its cell starts.
    const outside = document.createElement("colgroup");
    outside.span = 1 + lead;
    table.append(outside);
    for (const b of bands) {
      const group = document.createElement("colgroup");
      group.span = b.span;
      table.append(group);
    }
  }
  const thead = table.createTHead();
  const top = thead.insertRow();
  const corner = cornerCell(t.corner);
  top.append(corner);
  const columns = t.columns.map((c) => headCell(c.text, c.num));
  if (!tall) {
    for (const th of columns) {
      top.append(th);
    }
    return;
  }
  corner.rowSpan = 2;
  for (const th of columns.slice(0, lead)) {
    th.rowSpan = 2;
    top.append(th);
  }
  for (const b of bands) {
    const th = document.createElement("th");
    th.scope = "colgroup";
    th.colSpan = b.span;
    write(th, [b.text], true);
    top.append(th);
  }
  const below = thead.insertRow();
  for (const th of columns.slice(lead)) {
    below.append(th);
  }
}

// Rewrites `el`'s children only when they differ, so the cell itself, and
// a reader's place on it, stays.
function rewrite(el: Element, fresh: Element): void {
  if (el.innerHTML !== fresh.innerHTML) {
    const children = document.createRange();
    children.selectNodeContents(fresh);
    el.replaceChildren(children.extractContents());
  }
}

// Writes `foot` as the table's `<tfoot>` row, its cells rewritten in place.
function syncFoot(table: HTMLTableElement, foot: Row | undefined, named: boolean): void {
  if (foot === undefined) {
    table.tFoot?.remove();
    return;
  }
  const fresh = bodyRow(foot, named);
  const tr = table.tFoot?.rows[0];
  if (tr === undefined) {
    table.createTFoot().append(fresh);
    return;
  }
  [...tr.cells].forEach((cell, k) => {
    const now = fresh.cells[k];
    if (now !== undefined) {
      rewrite(cell, now);
    }
  });
}

// Each `<tbody>` of `t` with its rows: a group's head row first, or one
// `<tbody>` keyed "" for every row.
function bodiesOf(t: TableModel): { readonly key: string; readonly rows: readonly Row[] }[] {
  if (t.groups === undefined) {
    return [{ key: "", rows: t.rows }];
  }
  let from = 0;
  return t.groups.map((g) => {
    const rows = [g.head, ...t.rows.slice(from, from + g.count)];
    from += g.count;
    return { key: g.key, rows };
  });
}

// Puts `rows` in `body` by key: changed cells rewritten in place, new rows
// inserted and rows that left removed.
function syncRows(body: HTMLTableSectionElement, rows: readonly Row[], named: boolean): void {
  // Rows that left go first, so no kept row is moved, which would blur it.
  const keys = new Set(rows.map((r) => r.key));
  const old = new Map<string, HTMLTableRowElement>();
  for (const tr of [...body.rows]) {
    const key = tr.dataset["key"] ?? "";
    if (keys.has(key)) {
      old.set(key, tr);
    } else {
      tr.remove();
    }
  }
  let after: HTMLTableRowElement | null = null;
  for (const row of rows) {
    const fresh = bodyRow(row, named);
    let tr = old.get(row.key);
    if (tr === undefined) {
      tr = fresh;
    } else {
      [...tr.cells].forEach((cell, k) => {
        const now = fresh.cells[k];
        if (now !== undefined) {
          rewrite(cell, now);
        }
      });
    }
    const placed: boolean =
      after === null ? body.firstElementChild === tr : after.nextElementSibling === tr;
    if (!placed) {
      if (after === null) {
        body.prepend(tr);
      } else {
        after.after(tr);
      }
    }
    after = tr;
  }
}

// Puts `t`'s `<tbody>`s after `table`'s head by key, as `syncRows` puts rows.
function syncBodies(table: HTMLTableElement, t: TableModel, named: boolean): void {
  const bodies = bodiesOf(t);
  const keys = new Set(bodies.map((b) => b.key));
  const old = new Map<string, HTMLTableSectionElement>();
  for (const tb of [...table.tBodies]) {
    const key = tb.dataset["key"] ?? "";
    if (keys.has(key)) {
      old.set(key, tb);
    } else {
      tb.remove();
    }
  }
  let after: Element | null = table.tHead;
  for (const b of bodies) {
    let tb = old.get(b.key);
    if (tb === undefined) {
      tb = document.createElement("tbody");
      if (b.key !== "") {
        tb.dataset["key"] = b.key;
      }
    }
    syncRows(tb, b.rows, named);
    if (after?.nextElementSibling !== tb) {
      after?.after(tb);
    }
    after = tb;
  }
}

/** The table's name: the element `by` names, such as a chart's title, or
 *  `label` itself. */
export type TableName = { readonly by: string } | { readonly label: string };

/**
 * Shows `t` in `panel`, the element's `.cp-panel`, as a table named `name`,
 * each row head in a `<bdi>` when `named` says they are the app's names. A
 * table with the same columns keeps its rows: changed cells are rewritten in
 * place, new rows inserted and rows that left removed.
 */
export function syncTable(
  panel: HTMLElement,
  t: TableModel,
  name: TableName,
  named: boolean,
): void {
  let table = panel.querySelector("table");
  if (table?.dataset["head"] !== headSignature(t)) {
    table = document.createElement("table");
    table.className = "cp-table";
    table.dataset["head"] = headSignature(t);
    if ("by" in name) {
      setAttr(table, "aria-labelledby", name.by);
    } else {
      setAttr(table, "aria-label", name.label);
    }
    writeHead(table, t);
    // Filled before it is shown, so its rows cost no layout.
    syncBodies(table, t, named);
    panel.querySelector("table")?.remove();
    panel.prepend(table);
  } else {
    syncBodies(table, t, named);
  }
  syncFoot(table, t.foot, named);
  let after = panel.querySelector<HTMLElement>('[data-part="after"]');
  if (t.after === "") {
    after?.remove();
  } else {
    if (after === null) {
      after = document.createElement("p");
      after.dataset["part"] = "after";
      panel.append(after);
    }
    if (after.textContent !== t.after) {
      after.textContent = t.after;
    }
  }
}

/** The switch between an element's drawing and its table. */
export interface TableView {
  /** Whether the table is the view, or will be once there is a drawing. */
  readonly on: boolean;
  /** Shows the table (true) or the drawing, as a press does. */
  set(on: boolean): void;
  /** Shows the toggle while there is a drawing to switch from. */
  offer(drawing: boolean): void;
}

/**
 * Runs `toggle`, the app's Table view button, written `hidden`, whose
 * `aria-pressed` says the table is the view; pressed at the start starts
 * on the table. A press while it is shown flips the view and calls `show`.
 * `signal` removes the listener; the element hides the toggle with
 * `offer(false)` as it tears down, where it keeps focus off the body.
 */
export function tableView(
  toggle: HTMLButtonElement | undefined,
  show: (on: boolean) => void,
  signal: AbortSignal | undefined,
): TableView {
  let on = toggle?.getAttribute("aria-pressed") === "true";
  const view: TableView = {
    get on() {
      return on;
    },
    set(next) {
      on = next;
      if (toggle !== undefined) {
        setAttr(toggle, "aria-pressed", String(on));
      }
      show(on);
    },
    offer(drawing) {
      if (toggle !== undefined) {
        setAttr(toggle, "hidden", drawing ? null : "");
      }
    },
  };
  toggle?.addEventListener(
    "click",
    () => {
      if (!toggle.hidden) {
        view.set(!on);
      }
    },
    until(signal),
  );
  return view;
}
