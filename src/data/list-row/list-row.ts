/**
 * list-row.ts — a list row's states that a script sets. `markKept()` mutes
 * a row the app could not refresh beside the time it is from and the
 * reason, in a `.cp-list` or a `.cp-table` alike, and `skeletonListRow()`
 * gives the row standing for one that loads. `installRowActions()` makes a
 * row whose one action is a link or a button that action, whole.
 * @module
 */

import { shared } from "../../core/lifetime/lifetime.js";
import { bone, drawnSize, shownLines, sizedAt, stackBones } from "../../feedback/skeleton/bone.js";
import { setAttr } from "../../core/tree/tree.js";
import { holdFocus, rowOf } from "./row.js";
import { isElement, isHTML, isTag, isText } from "../../core/realm/realm.js";

export interface RowActionsOptions {
  /** Ends the hold this call takes. Default: none, held for the page's life. */
  readonly signal?: AbortSignal;
}

const ROWS = "div.cp-list-row, .cp-table tbody tr";
const ACTIONS =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], [role="slider"], [role="combobox"], [role="menuitem"], [role="option"]';
const ROW = "data-cp-row-action";
const TIP_TOGGLE = "[data-cp-tip-toggle]";
const STRETCH = "data-cp-stretch";
/** text.css's cut line, for a row inside one; list-row.node.test.ts holds
 *  the two selectors equal. */
const CUT = ".cp-truncate, .cp-title-cell > .cp-cell-stack > *";
const CUT_HOLDS = "data-cp-stretch-line";

/** The one link or button `row` holds, or null when it holds none, more
 *  than one action, or one that is neither. A popover in the row, such as
 *  a ⋯ menu's, belongs to its opener, so its items are not counted, and a
 *  tip toggle only shows words, keeping its own target over the row's. A
 *  nested row's actions are counted, but its one action is its own. */
function oneAction(row: Element): Element | null {
  const actions = [...row.querySelectorAll(ACTIONS)].filter((el) => {
    if (el.matches(TIP_TOGGLE)) {
      return false;
    }
    const popover = el.parentElement?.closest("[popover]");
    return popover == null || popover.contains(row);
  });
  const [only] = actions;
  return actions.length === 1 &&
    only?.matches("a[href], button") === true &&
    only.closest(ROWS) === row
    ? only
    : null;
}

function mark(row: Element): void {
  const only = oneAction(row);
  for (const el of row.querySelectorAll(`[${STRETCH}]`)) {
    if (el !== only && el.closest(ROWS) === row) {
      el.removeAttribute(STRETCH);
    }
  }
  row.toggleAttribute(ROW, only !== null);
  if (only !== null) {
    setAttr(only, STRETCH, "");
  }
  // Each element round the stretched action is marked, in place of a :has()
  // on a cut line, which would restyle every line on any write. Below the
  // row every one is, so a class write that makes one a cut line needs no
  // re-read; from the row up only cut lines are, as few elements are.
  for (const line of [...row.querySelectorAll(`[${CUT_HOLDS}]`), ...above(row, `[${CUT_HOLDS}]`)]) {
    line.toggleAttribute(CUT_HOLDS, line.querySelector(`[${STRETCH}]`) !== null);
  }
  if (only === null) {
    return;
  }
  for (let up = only.parentElement; up !== null && up !== row; up = up.parentElement) {
    setAttr(up, CUT_HOLDS, "");
  }
  for (const line of above(row, CUT)) {
    setAttr(line, CUT_HOLDS, "");
  }
}

/** `row` and the elements round it that match `selector`, nearest first. */
function* above(row: Element, selector: string): Generator<Element> {
  for (
    let up: Element | null | undefined = row.closest(selector);
    up != null;
    up = up.parentElement?.closest(selector)
  ) {
    yield up;
  }
}

/** Whether `node` lies under one of `nodes`, itself not counted. */
const under = (node: Node, nodes: ReadonlySet<Node>): boolean => {
  for (let up = node.parentNode; up !== null; up = up.parentNode) {
    if (nodes.has(up)) {
      return true;
    }
  }
  return false;
};

const page = shared((signal) => {
  for (const row of document.querySelectorAll(ROWS)) {
    mark(row);
  }
  // A removal or an attribute changes only the row round its target, so a
  // batch reads each target's row once and each added subtree once, never
  // the rows under a target: a list's thousand insertions stay linear.
  const watch = new MutationObserver((records) => {
    const targets = new Set<Node>();
    const added = new Set<Node>();
    for (const r of records) {
      targets.add(r.target);
      for (const n of r.addedNodes) {
        added.add(n);
      }
    }
    const rows = new Set<Element>();
    for (const t of targets) {
      const own = isElement(t) ? t.closest(ROWS) : null;
      if (own !== null) {
        rows.add(own);
      }
    }
    for (const n of added) {
      if (isElement(n) && n.isConnected && !under(n, added)) {
        if (n.matches(ROWS)) {
          rows.add(n);
        }
        for (const row of n.querySelectorAll(ROWS)) {
          rows.add(row);
        }
      }
    }
    // A row round a changed one counts its actions too.
    for (const row of [...rows]) {
      for (
        let up = row.parentElement?.closest(ROWS);
        up != null;
        up = up.parentElement?.closest(ROWS)
      ) {
        rows.add(up);
      }
    }
    for (const row of rows) {
      mark(row);
    }
  });
  watch.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["href", "role", "type", "contenteditable", "data-cp-tip-toggle"],
  });
  signal.addEventListener("abort", () => {
    watch.disconnect();
  });
});

/**
 * Makes each list row and table body row holding exactly one
 * link or button that action whole, with the row hover and its focus ring:
 * the row takes `data-cp-row-action`, the action `data-cp-stretch`, over the
 * row, and each element round it `data-cp-stretch-line`, read on a cut line.
 * A row of two actions or none takes neither. The marks are kept up to date
 * until every caller's signal has aborted, and stay as they are after it.
 */
export function installRowActions(options: RowActionsOptions = {}): void {
  page.install(options);
}

export interface KeptOptions {
  /** The kept line's words for the time the block is from and the reason,
   *  when there is one. Default "As of 14:02: Sonarr walk partial", and
   *  "As of 14:02" with no reason. */
  readonly words?: (time: string, reason?: string) => string;
  /** A BCP 47 language tag for the time. Default: the browser's. */
  readonly locale?: string;
}

export interface Kept {
  /** When the row's content is from. */
  readonly from: Date | number;
  /** Why it could not be refreshed, such as "Sonarr walk partial". */
  readonly reason?: string;
}

const defaultKept = (time: string, reason?: string): string =>
  reason === undefined || reason === "" ? `As of ${time}` : `As of ${time}: ${reason}`;

/** What markKept treats as a row, whose own lines give way to the kept line;
 *  any other element is a block, which keeps all it shows. */
const ROW_LIKE = "li, .cp-list-row, tr";

interface Marked {
  readonly line: HTMLElement;
  readonly hid: readonly HTMLElement[];
  /** The stack markKept made round a row's title, and the span it wrapped
   *  the title's nodes in, if it did, to unwrap with null. */
  readonly made: { readonly stack: HTMLElement; readonly title: HTMLElement | null } | null;
}

const marked = new WeakMap<Element, Marked>();

function clock(at: number, locale: string | undefined): string {
  const today = new Date(at).toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(
    locale,
    today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
  ).format(at);
}

/** A list row's children that are slots of their own, never its title. */
const SLOTS =
  ".cp-icon, [data-part], .cp-avatar, .cp-cover, .cp-swatch, .cp-dot, input, progress, .cp-track, .cp-track-compact, details, .cp-button, button, [popover], .cp-menu";

/** A table's control columns, which never hold a row's title. */
const CONTROL_COLS = '[data-col="select"], [data-col="expand"], [data-col="actions"]';

const shows = (n: Node): boolean =>
  isText(n) ? n.data.trim() !== "" : isElement(n) && !n.matches(SLOTS);

/** The nodes of `row`'s title when it has no stack: a table row's first
 *  cell that is not a control column, whole, or a list row's first run of
 *  text and elements that are none of its slots. */
function titleOf(row: Element): { readonly nodes: readonly ChildNode[]; readonly block: boolean } {
  if (isTag(row, "tr")) {
    const cell = row.querySelector(`:scope > :is(td, th):not(${CONTROL_COLS})`);
    return { nodes: cell === null ? [] : [...cell.childNodes], block: true };
  }
  const kids = [...row.childNodes];
  const start = kids.findIndex(shows);
  if (start === -1) {
    return { nodes: [], block: false };
  }
  const end = kids.findIndex((n, i) => i > start && isElement(n) && n.matches(SLOTS));
  const run = kids.slice(start, end === -1 ? undefined : end);
  return { nodes: run.slice(0, run.findLastIndex(shows) + 1), block: false };
}

/**
 * Wraps `row`'s title in a stack, so the kept line goes under it as its
 * second line, or returns null when the row shows no title. One element is
 * the title itself; anything else is wrapped in a `<span>`.
 */
function makeStack(row: Element): Marked["made"] {
  const { nodes, block } = titleOf(row);
  const first = nodes[0];
  if (first === undefined || !nodes.some(shows)) {
    return null;
  }
  const refocus = holdFocus(row);
  const stack = document.createElement(block ? "div" : "span");
  stack.className = "cp-cell-stack";
  first.before(stack);
  const shown = nodes.filter((n) => isElement(n) || (isText(n) && n.data.trim() !== ""));
  let title: HTMLElement | null = null;
  if (shown.length === 1 && isElement(shown[0])) {
    stack.append(...nodes);
  } else {
    title = document.createElement("span");
    title.append(...nodes);
    stack.append(title);
  }
  refocus();
  return { stack, title };
}

/** The kept line for `stack`, a `small`. A title cell cuts it, so its full
 *  words go in a tip too; outside a whole-row link or button it is then a
 *  tip toggle, a button named by its words, which the keys, a click and a
 *  tap reach. */
function keptLine(stack: Element, text: string): HTMLElement {
  const cut = stack.closest(".cp-title-cell") !== null;
  const toggle = cut && stack.closest("a.cp-list-row, button.cp-list-row") === null;
  const line = document.createElement(toggle ? "button" : "small");
  line.className = "cp-kept";
  line.textContent = text;
  if (cut) {
    line.dataset["cpTip"] = text;
  }
  if (toggle) {
    line.setAttribute("type", "button");
    line.setAttribute("data-cp-tip-toggle", "");
  }
  return line;
}

/** The kept line a page wrote with no script for `block`, in its place. */
function written(block: Element): Marked | undefined {
  if (block.matches(ROW_LIKE) || !block.hasAttribute("data-kept")) {
    return undefined;
  }
  const line = block.matches(".cp-figure") ? block.lastElementChild : block.nextElementSibling;
  return isHTML(line) && line.matches(".cp-kept") ? { line, hid: [], made: null } : undefined;
}

/**
 * Marks `el` kept since `kept.from`, with `kept.reason` if any, in muted ink
 * and one `.cp-kept` line. A row (an item, a `.cp-list-row` or a `tr`) gives
 * its first stack's `small` and `.cp-meta` lines to the line, making a stack
 * round its title when it has none; any other block keeps all it shows and
 * takes the line as its next sibling, a `.cp-figure` as its last child.
 * Null marks it fresh. Throws a TypeError for an invalid date.
 */
export function markKept(el: Element, kept: Kept | null, options: KeptOptions = {}): void {
  const target = rowOf(el);
  const prior = marked.get(target) ?? written(target);
  if (kept === null) {
    target.removeAttribute("data-kept");
    if (prior !== undefined) {
      prior.line.remove();
      for (const line of prior.hid) {
        line.hidden = false;
      }
      if (prior.made !== null) {
        const { stack, title } = prior.made;
        const refocus = holdFocus(stack);
        if (title?.parentNode === stack) {
          title.replaceWith(...title.childNodes);
        }
        stack.replaceWith(...stack.childNodes);
        refocus();
      }
      marked.delete(target);
    }
    return;
  }
  const at = typeof kept.from === "number" ? kept.from : kept.from.getTime();
  if (!Number.isFinite(at)) {
    throw new TypeError("list-row: not a valid date");
  }
  const text = (options.words ?? defaultKept)(clock(at, options.locale), kept.reason);
  setAttr(target, "data-kept", "");
  if (prior !== undefined) {
    prior.line.textContent = text;
    if (prior.line.dataset["cpTip"] !== undefined) {
      setAttr(prior.line, "data-cp-tip", text);
    }
    marked.set(target, prior);
    return;
  }
  if (!target.matches(ROW_LIKE)) {
    const line = document.createElement("small");
    line.className = "cp-kept";
    line.textContent = text;
    if (target.matches(".cp-figure")) {
      target.append(line);
    } else {
      target.after(line);
    }
    marked.set(target, { line, hid: [], made: null });
    return;
  }
  const found = target.querySelector<HTMLElement>(".cp-cell-stack");
  const made = found === null ? makeStack(target) : null;
  const stack = found ?? made?.stack;
  if (stack === undefined) {
    return;
  }
  const line = keptLine(stack, text);
  const hid: HTMLElement[] = [];
  for (const el of stack.querySelectorAll<HTMLElement>(
    ":scope > :is(small, .cp-meta):not([hidden])",
  )) {
    el.hidden = true;
    hid.push(el);
  }
  stack.append(line);
  marked.set(target, { line, hid, made });
}

/** The lead's attributes that set its size or shape. */
const LEAD_ATTRS = ["data-part", "data-size", "data-cp-icon-size"] as const;

/** A bar per line `from` shows. */
function bones(from: Element | null | undefined, fallback: number): HTMLElement[] {
  return Array.from({ length: shownLines(from, fallback) }, () => bone());
}

/** A stand of `part`'s class and `data-part`, holding `children`. */
function standOf(part: Element, children: readonly Node[] = []): HTMLElement {
  const stand = document.createElement("span");
  stand.className = part.className;
  for (const name of LEAD_ATTRS) {
    const value = part.getAttribute(name);
    if (value !== null) {
      stand.setAttribute(name, value);
    }
  }
  stand.append(...children);
  return stand;
}

/** A control's bone for `control`, at its drawn width while laid out. */
function controlBone(control: Element): HTMLElement {
  const stand = bone();
  stand.dataset["part"] = "control";
  const width = drawnSize(control, "width");
  if (width !== undefined) {
    stand.style.inlineSize = `${String(width)}px`;
  }
  return stand;
}

/** A loading stand for `part`, a row's child after its body and end: a
 *  control's bone for a button, a stand of its class and `data-part` with
 *  a control's bone per shown control for its actions line or a part of
 *  controls only, a bar across the row for a part under its lines, and a
 *  bar per line else. */
function partBones(part: Element): HTMLElement {
  if (part.matches(".cp-button")) {
    return controlBone(part);
  }
  const shown = [...part.querySelectorAll(":scope > :not([hidden])")];
  if (
    part.matches('[data-part="actions"]') ||
    (shown.length > 0 && shown.every((c) => c.matches(".cp-button")))
  ) {
    return standOf(part, shown.map(controlBone));
  }
  if (part.matches("progress, .cp-track, details")) {
    const under = bone();
    under.dataset["part"] = "under";
    return under;
  }
  const lines = document.createElement("span");
  lines.dataset["part"] = "lines";
  lines.append(...bones(part, 1));
  return lines;
}

/**
 * An item in the shape of `list`'s loaded rows: the lead, empty, a bar per
 * line of its stack and end, and a stand for each part after them. `from`,
 * else the list's first loaded item, gives the shape, and while laid out
 * its height; with neither, the list's `data-row` does (`media` for a
 * cover beside two lines, or a length for one line that tall).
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
  const sized = loaded == null && declared !== undefined && declared !== "media";
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.dataset["skeleton"] = "";
  const lead = loaded?.firstElementChild;
  const body = loaded?.querySelector(":scope > .cp-cell-stack");
  if (lead != null && !lead.matches(':is(.cp-cell-stack, [data-part="end"])')) {
    row.append(standOf(lead));
    // A part between the lead and the body, such as a reorder rank, keeps
    // its slot empty, at its drawn width while laid out.
    for (
      let part = body == null ? null : lead.nextElementSibling;
      part != null && part !== body;
      part = part.nextElementSibling
    ) {
      if (!(isHTML(part) && part.hidden)) {
        const stand = standOf(part);
        const width = drawnSize(part, "width");
        if (width !== undefined) {
          stand.style.inlineSize = `${String(width)}px`;
        }
        row.append(stand);
      }
    }
  } else if (loaded == null && declared === "media") {
    const cover = document.createElement("span");
    cover.className = "cp-cover";
    row.append(cover);
  }
  const stack = document.createElement("span");
  stack.className = "cp-cell-stack";
  stackBones(stack, body, sized ? 1 : 2);
  row.append(stack);
  const end = loaded?.querySelector(':scope > [data-part="end"]');
  if (end != null) {
    const bars = document.createElement("span");
    bars.dataset["part"] = "end";
    bars.append(...bones(end, 0));
    row.append(bars);
  }
  const after = body ?? lead ?? null;
  for (let part = after?.nextElementSibling; part != null; part = part.nextElementSibling) {
    if (part !== end && !(isHTML(part) && part.hidden)) {
      row.append(partBones(part));
    }
  }
  const height = drawnSize(loaded);
  if (height !== undefined) {
    row.style.blockSize = `${String(height)}px`;
    sizedAt(row, list, 2);
  } else if (sized) {
    row.style.minBlockSize = declared;
  }
  const li = document.createElement("li");
  li.setAttribute("aria-hidden", "true");
  li.append(row);
  return li;
}
