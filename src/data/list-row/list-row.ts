/**
 * list-row.ts — a list row's states that a script sets. `markKept()` mutes
 * a row the app could not refresh beside the time it is from and the
 * reason, in a `.cp-list` or a `.cp-table` alike, and `skeletonListRow()`
 * gives the row standing for one that loads.
 * @module
 */

import { bone, shownLines } from "../../feedback/skeleton/bone.js";
import { rowOf } from "./row.js";

export interface KeptOptions {
  /** The kept line's words for the time the row is from and the reason.
   *  Default "Kept from 03:00: Sonarr walk partial". */
  readonly words?: (time: string, reason: string) => string;
  /** A BCP 47 language tag for the time. Default: the browser's. */
  readonly locale?: string;
}

export interface Kept {
  /** When the row's content is from. */
  readonly from: Date | number;
  /** Why it could not be refreshed, such as "Sonarr walk partial". */
  readonly reason: string;
}

const defaultKept = (time: string, reason: string): string => `Kept from ${time}: ${reason}`;

interface Marked {
  readonly line: HTMLElement;
  readonly hid: readonly HTMLElement[];
  /** The stack markKept made a table cell with none, its text first. */
  readonly made: HTMLElement | null;
}

const marked = new WeakMap<Element, Marked>();

function clock(at: number, locale: string | undefined): string {
  const today = new Date(at).toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(
    locale,
    today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
  ).format(at);
}

/**
 * Marks `row`, an item, a `.cp-list-row` or a `tr`, kept since `kept.from`
 * beside `kept.reason`, in muted ink: the `small` and `.cp-meta` lines of
 * its first `.cp-cell-stack` give way to a `small.cp-kept` line, whose clock
 * the stylesheet draws; a table row with no stack takes the line under its
 * first cell's content, the two in a new `.cp-cell-stack`. The time is the
 * time of day when it is today's, else the date and time. Null marks it
 * fresh again. Throws a TypeError for an invalid date.
 */
export function markKept(row: Element, kept: Kept | null, options: KeptOptions = {}): void {
  const target = rowOf(row);
  const prior = marked.get(target);
  if (kept === null) {
    target.removeAttribute("data-kept");
    if (prior !== undefined) {
      prior.line.remove();
      for (const el of prior.hid) {
        el.hidden = false;
      }
      prior.made?.replaceWith(...(prior.made.firstElementChild?.childNodes ?? []));
      marked.delete(target);
    }
    return;
  }
  const at = typeof kept.from === "number" ? kept.from : kept.from.getTime();
  if (!Number.isFinite(at)) {
    throw new TypeError("list-row: not a valid date");
  }
  const text = (options.words ?? defaultKept)(clock(at, options.locale), kept.reason);
  target.setAttribute("data-kept", "");
  if (prior !== undefined) {
    prior.line.textContent = text;
    return;
  }
  const line = document.createElement("small");
  line.className = "cp-kept";
  line.textContent = text;
  const stack = target.querySelector(".cp-cell-stack");
  const hid: HTMLElement[] = [];
  const cell =
    target instanceof HTMLTableRowElement ? target.querySelector(":scope > :is(td, th)") : null;
  let made: HTMLElement | null = null;
  if (stack !== null) {
    for (const el of stack.querySelectorAll<HTMLElement>(
      ":scope > :is(small, .cp-meta):not([hidden])",
    )) {
      el.hidden = true;
      hid.push(el);
    }
    stack.append(line);
  } else if (cell !== null) {
    // A cell's text over a line is a stack, which sets the row's height.
    const title = document.createElement("span");
    title.append(...cell.childNodes);
    made = document.createElement("div");
    made.className = "cp-cell-stack";
    made.append(title, line);
    cell.append(made);
  } else {
    target.append(line);
  }
  marked.set(target, { line, hid, made });
}

/** The lead's attributes that set its size or shape. */
const LEAD_ATTRS = ["data-part", "data-size", "data-cp-icon-size"] as const;

/** A bar per line `from` shows. */
function bones(from: Element | null | undefined, fallback: number): HTMLElement[] {
  return Array.from({ length: shownLines(from, fallback) }, () => bone());
}

/**
 * An item in the shape of `list`'s loaded rows, so it keeps their height:
 * the row's lead, empty, and a bar per line of its stack and its end.
 * `from`, else the list's first loaded item, gives the shape; with
 * neither, the list's `data-row` does (`media` for a cover beside two
 * lines, or a length). Clone it once per row.
 */
export function skeletonListRow(
  list: HTMLUListElement | HTMLOListElement,
  from?: HTMLLIElement,
): HTMLLIElement {
  const loaded =
    from === undefined
      ? list.querySelector(":scope > li > .cp-list-row:not([data-skeleton])")
      : from.querySelector(":scope > .cp-list-row:not([data-skeleton])");
  const declared = list.dataset["row"];
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.dataset["skeleton"] = "";
  const lead = loaded?.firstElementChild;
  if (lead != null && !lead.matches(':is(.cp-cell-stack, [data-part="end"])')) {
    const stand = document.createElement("span");
    stand.className = lead.className;
    for (const name of LEAD_ATTRS) {
      const value = lead.getAttribute(name);
      if (value !== null) {
        stand.setAttribute(name, value);
      }
    }
    row.append(stand);
  } else if (loaded == null && declared === "media") {
    const cover = document.createElement("span");
    cover.className = "cp-cover";
    row.append(cover);
  }
  const stack = document.createElement("span");
  stack.className = "cp-cell-stack";
  stack.append(...bones(loaded?.querySelector(":scope > .cp-cell-stack"), 2));
  row.append(stack);
  const end = loaded?.querySelector(':scope > [data-part="end"]');
  if (end != null) {
    const bars = document.createElement("span");
    bars.dataset["part"] = "end";
    bars.append(...bones(end, 0));
    row.append(bars);
  }
  if (loaded == null && declared !== undefined && declared !== "media") {
    row.style.minBlockSize = declared;
  }
  const li = document.createElement("li");
  li.setAttribute("aria-hidden", "true");
  li.append(row);
  return li;
}
