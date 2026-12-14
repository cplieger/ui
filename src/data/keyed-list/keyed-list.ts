/**
 * keyed-list.ts — `enhanceKeyedList()` keeps a list's rows keyed through
 * live updates: a row keeps its element while it is drawn, and a reorder
 * keeps focus and the row at the top of the view. A long list draws only
 * the rows in view, in flow between spacers.
 * @module
 */

import { count, number } from "../../core/format/format.js";
import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { localeOf } from "../../core/locale/locale.js";
import { announce } from "../../feedback/announce/announce.js";
import { skeletonListRow } from "../list-row/list-row.js";
import { focusOn, holdFocus, landing } from "../list-row/row.js";
import { flipRows, leave } from "../../core/flip-rows/flip-rows.js";
import { scrollerOf, seenOf, viewOf } from "../../core/scroller/scroller.js";
import { bodySkeleton, fitStands } from "../table/skeleton-row.js";
import { mergePins } from "./pins.js";
import { isElement, isNode, isTag, windowOf } from "../../core/realm/realm.js";

/** A row's key, or `undefined` for a row not loaded yet. */
export type KeyedListKeys = readonly (string | undefined)[];

export interface KeyedListWords {
  /** The count of `n` rows of `of`. Default "5 of 640 titles". */
  readonly count?: (n: number, of: number) => string;
}

export interface KeyedListOptions {
  /** The rows' keys in order; each key once. Its length is the list's. */
  readonly keys: KeyedListKeys;
  /** The host's row for `key`: an `li` in a list, a `tr` in a table body,
   *  and not another drawn key's. Called when the row is first drawn; its
   *  element is kept while drawn. */
  readonly row: (key: string, index: number) => HTMLElement;
  /** Draws only the rows in view and `overscan` each side. Default true;
   *  false draws every row. */
  readonly window?: boolean;
  /** Asks for the drawn rows from `start` to `end` (exclusive) that are not
   *  loaded; the host answers with `update()`. */
  readonly need?: (start: number, end: number) => void;
  /** Every row before any filter, for the count. Default: the keys' length. */
  readonly of?: number;
  /** Where the count is written; with none, nothing is written or said. */
  readonly count?: HTMLElement;
  readonly words?: KeyedListWords;
  /** Rows drawn past each edge of the view. Default 5. */
  readonly overscan?: number;
  /** How long a new count stays the same before `reset()` says it, in ms.
   *  Default 500. */
  readonly settle?: number;
  /** Removes the listeners and the observer; the drawn rows stay. */
  readonly signal?: AbortSignal;
}

export interface KeyedListRevealOptions {
  /** Scrolls the row into view. Default true. */
  readonly scroll?: boolean;
}

export interface KeyedList {
  /** A live change: the keys in their new order. A drawn row keeps its
   *  element, the row at the top of the view stays where it was, focus
   *  stays, and the count is written without being said. A row in view
   *  whose key left fades out through `leave`, marked `data-cp-leaving`;
   *  while the list is `aria-busy="true"` it goes at once. */
  update(keys: KeyedListKeys, of?: number): void;
  /** A new set of rows, such as after a filter: back to the list's start,
   *  and the count written and said once it settles. Rows still fading
   *  out go at once. */
  reset(keys: KeyedListKeys, of?: number): void;
  /** The row of `key`, where the host patches a live change: drawn, or a
   *  pinned row out of view. */
  rowOf(key: string): HTMLElement | undefined;
  /** Pins `key`, a row the person acted on, at its place through every
   *  update that omits it, keeping its element while it is out of view,
   *  or unpins it, so the next such update lets it go. A key not in the
   *  list is left alone; `reset()` drops every pin. */
  pin(key: string, pinned: boolean): void;
  /** Draws `key`'s row at its place, scrolls it into view unless `scroll`
   *  is false, and returns it. A held change takes it with `scroll: false`,
   *  so nothing moves before the reader's Show focuses it. */
  reveal(key: string, options?: KeyedListRevealOptions): HTMLElement | undefined;
  /** How many rows the list has, drawn or not, the pinned ones included. */
  readonly length: number;
}

type Body = HTMLUListElement | HTMLOListElement | HTMLTableSectionElement;

interface Mark {
  readonly key: string;
  readonly top: number;
}

interface Pass {
  /** The keys' places before this change, for the anchor. */
  readonly before?: ReadonlyMap<string, number>;
  readonly anchor?: boolean;
  /** A departing row that keeps focus until `refocus` moves it, run once
   *  the rows are drawn and before the view is put back. */
  readonly linger?: Element | undefined;
  readonly refocus?: () => void;
  /** A row to draw whether it is in view or not. */
  readonly also?: number | undefined;
  /** The key of the row the view keeps, in place of the first in view. */
  readonly keep?: string;
}

const TITLES = { one: "title", other: "titles" } as const;

/** The default count, "5 of 640 titles", in the language of `el`. */
const countIn =
  (el: Element) =>
  (n: number, of: number): string => {
    const locale = localeOf(el);
    return `${number(n, undefined, locale)} of ${count(of, TITLES, locale)}`;
  };

const clamp = (n: number, low: number, high: number): number => Math.min(Math.max(n, low), high);

/** The first index of the rising `sums` whose value is past `y`, or their
 *  length. */
function past(sums: Float64Array, y: number): number {
  let lo = 0;
  let hi = sums.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sums[mid] ?? 0) > y) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return lo;
}

/** The rows a reconcile can leave where they are: a longest increasing
 *  subsequence of `seq` through the members of `must` that rise in it. */
function steady(seq: readonly number[], must: ReadonlySet<number>): Set<number> {
  const out = new Set<number>();
  let low = -1;
  let run: number[] = [];
  for (const v of seq) {
    if (must.has(v) && v > low) {
      for (const r of rising(run.filter((x) => x > low && x < v))) {
        out.add(r);
      }
      out.add(v);
      low = v;
      run = [];
    } else {
      run.push(v);
    }
  }
  for (const r of rising(run.filter((x) => x > low))) {
    out.add(r);
  }
  return out;
}

/** The followers of a leaving row past the last drawn one: the tail
 *  spacer, the foot or the list's end. */
const FOOT = Symbol("foot");

/** A row fading out, its key and its neighbours' keys when it began. */
interface Leaver {
  readonly key: string;
  readonly next: string | typeof FOOT | undefined;
  readonly prev: string | undefined;
}

/** A longest strictly increasing subsequence of `seq`. */
function rising(seq: readonly number[]): number[] {
  const tails: number[] = [];
  const from: number[] = Array.from({ length: seq.length }, () => -1);
  seq.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((seq[tails[mid] ?? 0] ?? 0) < v) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    from[i] = lo > 0 ? (tails[lo - 1] ?? -1) : -1;
    tails[lo] = i;
  });
  const out: number[] = [];
  for (let i = tails.at(-1) ?? -1; i !== -1; i = from[i] ?? -1) {
    out.push(seq[i] ?? 0);
  }
  return out.reverse();
}

/** Puts `nodes` back as `container`'s children, in order, moving the fewest
 *  and never `hold`, since a re-inserted node loses focus and selection. */
function putBack(container: Node, nodes: readonly Node[], hold: Node | undefined): void {
  const order = new Map<Node, number>(nodes.map((n, i) => [n, i]));
  for (const child of [...container.childNodes]) {
    if (!order.has(child)) {
      container.removeChild(child);
    }
  }
  const present = [...container.childNodes].map((n) => order.get(n) ?? -1);
  const at = hold === undefined ? undefined : order.get(hold);
  const keep = steady(present, new Set(at === undefined ? [] : [at]));
  let next: Node | null = null;
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const n = nodes[i];
    if (n === undefined) {
      continue;
    }
    if (!keep.has(i) || n.parentNode !== container) {
      container.insertBefore(n, next);
    }
    next = n;
  }
}

/**
 * Keeps the rows of `container`, a `ul.cp-list` or `ol.cp-list` of `li`
 * rows or a `.cp-table`'s `tbody`, keyed by `options.keys`. The module owns
 * the container's children but a `.cp-list-foot`, which stays last. A draw
 * whose `row()` throws, the first or an `update()` or `reset()`, puts the
 * list and every lookup back as they were and rethrows.
 */
export function enhanceKeyedList(container: Body, options: KeyedListOptions): KeyedList {
  const { row, need, signal, overscan = 5, settle = 500 } = options;
  const windowed = options.window ?? true;
  // Tiles share a line, so a grid's rows have no height of their own: it
  // is drawn whole, and windowed again once it is back to rows.
  const windows = (): boolean => windowed && container.dataset["layout"] !== "grid";
  const table = isTag(container, "thead", "tbody", "tfoot");
  // WebKit reads a list drawn with no markers as a group unless its role
  // says list: https://scottohara.me/blog/2019/01/12/lists-and-safari.html
  // A role the page gave stays.
  if (!table && signal?.aborted !== true && !container.hasAttribute("role")) {
    container.setAttribute("role", "list");
  }
  const words = options.words?.count ?? countIn(container);
  const counter = options.count;

  // `keys` is the order drawn: the app's keys, `given`, with the pins they
  // omit merged in.
  let keys: KeyedListKeys = [];
  let given: KeyedListKeys = [];
  const pins = new Set<string>();
  // A pinned row's element while it is out of view.
  const pinned = new Map<string, HTMLElement>();
  // The pins the app's keys omit, which the list merged in.
  let merged = new Set<string>();
  let at = new Map<string, number>();
  let of: number | undefined;
  const drawn = new Map<string, HTMLElement>();
  const keyOf = new Map<Element, string>();
  // Each handing of an element to a key, numbered: a press compares it.
  const owners = new WeakMap<Element, number>();
  let handed = 0;
  const loading = new Map<number, HTMLElement>();
  const sized = new WeakMap<HTMLElement, number>();
  const mids: HTMLElement[] = [];
  // A row's slot is its height, its line included, and the gap before it.
  // A row drawn once keeps its slot by key; the rest take the mean of the
  // rows past the first, which has no line above it.
  const slots = new Map<string, number>();
  const pool = new Map<string, number>();
  let sum = 0;
  // A skeleton takes its rows' shape, so until one is measured its slot is
  // theirs.
  let blank: number | undefined;
  const seed =
    3 *
    (Number.parseFloat(getComputedStyle(container.ownerDocument.documentElement).fontSize) || 16);
  let gap = 0;
  let sums = new Float64Array(1);
  let stale = true;
  let asked = "";
  let said: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  const soon = (): void => {
    if (frame === 0) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
    }
  };
  // A drawn row or the list resizing, such as at a pointer media change,
  // moves the slots. Drawing inside the observer's own callback resizes
  // what it observes and raises "ResizeObserver loop completed", so it
  // waits a frame.
  const sizes = windowed
    ? new ResizeObserver(() => {
        hold();
        soon();
      })
    : undefined;
  // A list drawn whole observes no row, so it observes the model while
  // skeletons take its height.
  const shaper = windowed ? undefined : new ResizeObserver(soon);
  let watched: HTMLElement | undefined;

  const spacer = (): HTMLElement => {
    const el = document.createElement(table ? "tr" : "li");
    el.dataset["part"] = "spacer";
    el.setAttribute("aria-hidden", "true");
    if (isTag(el, "tr")) {
      el.insertCell();
    }
    return el;
  };
  const head = spacer();
  const tail = spacer();

  // Rows fading out, kept in place by their neighbours until `leave` takes
  // them out; `starting` those this change lets go of, which `leave` gets
  // once the change has drawn whole. Only a live update fades.
  const leavers = new Map<Element, Leaver>();
  const starting = new Set<Element>();
  let fading = false;

  // The attributes a change wrote, each one's value before it, kept until
  // the change is drawn whole so a throw can put them back.
  let journal: Map<Element, Map<string, string | null>> | undefined;
  const note = (el: Element, name: string): void => {
    if (journal === undefined) {
      return;
    }
    let names = journal.get(el);
    if (names === undefined) {
      names = new Map();
      journal.set(el, names);
    }
    if (!names.has(name)) {
      names.set(name, el.getAttribute(name));
    }
  };
  // Each handing a change made, the number each element had before it.
  let handings: Map<Element, number | undefined> | undefined;

  const put = (el: Element, name: string, value: string | null): void => {
    if (el.getAttribute(name) === value) {
      return;
    }
    note(el, name);
    if (value === null) {
      el.removeAttribute(name);
    } else {
      el.setAttribute(name, value);
    }
  };

  const foot = (): Element | null => container.querySelector(":scope > .cp-list-foot");

  /** A table's column count, from its head or a drawn row. */
  const columns = (): number => {
    const tr =
      container.closest("table")?.tHead?.rows[0] ??
      [...container.children].find((el) => keyOf.has(el));
    let n = 0;
    for (const cell of isTag(tr, "tr") ? tr.cells : []) {
      n += cell.colSpan;
    }
    return Math.max(1, n);
  };

  // The first row drawn, never a heading, shapes every skeleton even after
  // it leaves the window. Once its key leaves the list it is retired but
  // still shapes them, until a row of the new keys is drawn. A data-row
  // shape is not kept: a loaded row replaces it. `shape` is the skeleton
  // every one not loaded clones, taken at `shapedAt`'s width and text size;
  // `unmeasured` while taken from a model out of the document.
  let model: { readonly key: string; readonly el: HTMLElement; retired: boolean } | undefined;
  let shape: HTMLElement | undefined;
  let shapedAt = "";
  let unmeasured = false;
  // The model row as it was when it left the window: row() may hand its
  // element to another key, whose row would then shape the skeletons.
  let copy: HTMLElement | undefined;
  const owned = (): boolean => model !== undefined && drawn.get(model.key) === model.el;
  const shapes = (el: HTMLElement): boolean =>
    table || el.querySelector(":scope > .cp-list-row") !== null;
  const adopt = (key: string, el: HTMLElement): void => {
    model = { key, el, retired: false };
    copy = undefined;
    shape = undefined;
    blank = undefined;
    loading.clear();
    stale = true;
  };

  const setKeys = (app: KeyedListKeys, total: number | undefined): void => {
    const seen = new Set<string>();
    for (const key of app) {
      if (key !== undefined && seen.has(key)) {
        throw new TypeError(`enhanceKeyedList: the key "${key}" is given twice`);
      }
      if (key !== undefined) {
        seen.add(key);
      }
    }
    const next = mergePins(keys, app, pins);
    const index = new Map<string, number>();
    next.forEach((key, i) => {
      if (key !== undefined) {
        index.set(key, i);
      }
    });
    for (const key of pinned.keys()) {
      if (!index.has(key)) {
        pinned.delete(key);
      }
    }
    given = app;
    merged = new Set([...pins].filter((key) => !seen.has(key)));
    keys = next;
    at = index;
    of = total ?? of;
    if (model !== undefined && !index.has(model.key)) {
      model.retired = true;
    }
    for (const key of slots.keys()) {
      if (!index.has(key)) {
        slots.delete(key);
        sum -= pool.get(key) ?? 0;
        pool.delete(key);
      }
    }
    stale = true;
  };

  /** A slot for a row not drawn yet: the drawn rows' mean, or the last
   *  one known. */
  const guess = (): number => (pool.size > 0 ? sum / pool.size : seed);

  /** `sums[i]` is the sum of the slots before row `i`, `sums[n]` of all. */
  const sumsOf = (): Float64Array => {
    if (stale) {
      const n = keys.length;
      const mean = guess();
      sums = new Float64Array(n + 1);
      for (let i = 0; i < n; i += 1) {
        const key = keys[i];
        sums[i + 1] =
          (sums[i] ?? 0) + (key === undefined ? (blank ?? mean) : (slots.get(key) ?? mean));
      }
      stale = false;
    }
    return sums;
  };

  const rowFor = (key: string, i: number): HTMLElement => {
    let el = drawn.get(key) ?? pinned.get(key);
    if (el !== undefined && !drawn.has(key)) {
      pinned.delete(key);
      drawn.set(key, el);
      keyOf.set(el, key);
      sizes?.observe(el);
    }
    if (el === undefined) {
      el = row(key, i);
      if (!(table ? isTag(el, "tr") : isTag(el, "li"))) {
        throw new TypeError(`enhanceKeyedList: row() must give a ${table ? "tr" : "li"}`);
      }
      // A row drawn for another key: one node cannot stand at two places.
      // An undrawn key's element is free to hand over: layout drops it first.
      const other = keyOf.get(el);
      if (other !== undefined && drawn.get(other) === el) {
        throw new TypeError(`enhanceKeyedList: row() gave the row of "${other}" for "${key}"`);
      }
      // A fading row given back for its key that came back stays: ending
      // its leave cancels the fade, and leave() then removes nothing.
      if (leavers.delete(el)) {
        starting.delete(el);
        el.removeAttribute("data-cp-leaving");
        el.inert = false;
      }
      drawn.set(key, el);
      keyOf.set(el, key);
      if (handings !== undefined && !handings.has(el)) {
        handings.set(el, owners.get(el));
      }
      handed += 1;
      owners.set(el, handed);
      sizes?.observe(el);
    }
    return el;
  };

  /** A skeleton in the model's shape, or in the host's `data-row` shape
   *  without one. */
  const shaped = (): HTMLElement => {
    const from = owned() ? model?.el : (copy ?? model?.el);
    return isTag(container, "thead", "tbody", "tfoot")
      ? bodySkeleton(container, isTag(from, "tr") ? from : undefined)
      : skeletonListRow(container, isTag(from, "li") ? from : undefined);
  };

  /** Takes the skeletons' shape anew, and draws every one again, once the
   *  model's lines, parts or drawn height or the table around a body has
   *  changed. A model out of the window keeps the shape it last gave until
   *  the width or text size changes, which moves the drawn height it
   *  cannot give again: its shape alone stands then. */
  const reshape = (): void => {
    const text = getComputedStyle(container.ownerDocument.documentElement).fontSize;
    const now = `${text} ${String(container.clientWidth)}`;
    const away = model !== undefined && (!owned() || !model.el.isConnected);
    if (shape !== undefined && away && now === shapedAt) {
      return;
    }
    shapedAt = now;
    unmeasured = away;
    const next = shaped();
    if (shape?.outerHTML === next.outerHTML) {
      return;
    }
    shape = next;
    blank = undefined;
    loading.clear();
    stale = true;
  };

  // The columns each body skeleton was fit to, by fitStands.
  let fits = new WeakMap<HTMLTableRowElement, string>();

  const skeleton = (i: number): HTMLElement => {
    let el = loading.get(i);
    if (el === undefined) {
      el = (shape ?? shaped()).cloneNode(true) as HTMLElement;
      loading.set(i, el);
    }
    return el;
  };

  /** The top of row 0's slot, in px of the viewport. */
  const startOf = (): number => {
    const first = container.firstElementChild;
    if (first !== null && first !== foot()) {
      return first.getBoundingClientRect().top;
    }
    const style = getComputedStyle(container);
    return (
      container.getBoundingClientRect().top +
      container.clientTop +
      (Number.parseFloat(style.paddingBlockStart) || 0) -
      container.scrollTop
    );
  };

  const shown = (): boolean => container.getClientRects().length > 0;

  /** The rows to draw, about `mark`'s row put back at its top when given,
   *  as the draw's correction will. */
  const range = (mark?: Mark): readonly [number, number] => {
    const n = keys.length;
    if (!windows()) {
      return [0, n];
    }
    if (!shown()) {
      return [0, Math.min(n, Math.max(1, overscan))];
    }
    const band = seenOf(container, true);
    const tops = sumsOf();
    const i = mark === undefined ? undefined : at.get(mark.key);
    // A row measured since the last layout moves the slots the page has not
    // taken yet, so the rows' start is read off the kept row, never the page.
    const top =
      mark === undefined || i === undefined || !drawn.has(mark.key)
        ? startOf()
        : mark.top - (tops[i] ?? 0);
    // Row i spans tops[i] to tops[i + 1] - gap below the first child's top.
    const start = clamp(past(tops, band.top - top + gap) - 1 - overscan, 0, n);
    return [start, clamp(past(tops, band.bottom - top) + overscan, start, n)];
  };

  /** The container's child that holds focus, if any. */
  const focused = (): Element | undefined => {
    let el: Element | null = container.ownerDocument.activeElement;
    if (el === null || el === container || !container.contains(el)) {
      return undefined;
    }
    while (el !== null && el.parentElement !== container) {
      el = el.parentElement;
    }
    return el ?? undefined;
  };

  /**
   * The row the view keeps across a change: the first one in view whose
   * index moved as most of those in view did, so a row that moved itself
   * is passed over. None at the list's start, so a row put first shows.
   */
  const anchorOf = (before: ReadonlyMap<string, number>): Mark | undefined => {
    if (!shown()) {
      return undefined;
    }
    const band = seenOf(container, true);
    if (startOf() >= band.top - 0.5) {
      return undefined;
    }
    const seen: { readonly key: string; readonly top: number; readonly shift: number }[] = [];
    for (const child of container.children) {
      const key = keyOf.get(child);
      const now = key === undefined ? undefined : at.get(key);
      const was = key === undefined ? undefined : before.get(key);
      if (key === undefined || now === undefined || was === undefined) {
        continue;
      }
      const box = child.getBoundingClientRect();
      if (box.top >= band.bottom) {
        break;
      }
      if (box.bottom > band.top + 0.5) {
        seen.push({ key, top: box.top, shift: now - was });
      }
    }
    const tally = new Map<number, number>();
    for (const { shift } of seen) {
      tally.set(shift, (tally.get(shift) ?? 0) + 1);
    }
    const most = Math.max(...tally.values());
    return seen.find((s) => tally.get(s.shift) === most);
  };

  /** Lets go of `el`, the row of `key`, whose key left: fading out when a
   *  live update finds it in view, else at once. */
  const letGo = (el: Element, key: string, left: ReadonlyMap<Element, string>): void => {
    const band = fading && shown() ? seenOf(container, true) : undefined;
    const box = el.getBoundingClientRect();
    if (band === undefined || box.bottom <= band.top || box.top >= band.bottom) {
      el.remove();
      return;
    }
    const keyAt = (sib: Element | null): string | undefined =>
      sib === null ? undefined : (keyOf.get(sib) ?? leavers.get(sib)?.key ?? left.get(sib));
    const after = el.nextElementSibling;
    leavers.set(el, {
      key,
      next: after === null || after === tail || after === foot() ? FOOT : keyAt(after),
      prev: keyAt(el.previousElementSibling),
    });
    starting.add(el);
  };

  /** `want` with each leaving row put back by its neighbours: before the
   *  row that followed it, else after the row before it, on its side of
   *  the focused row; one with neither drawn goes at once. */
  const withLeavers = (want: readonly HTMLElement[], hold: Element | undefined): Element[] => {
    const target: Element[] = [...want];
    const placed = new Set<Element>(want);
    for (const child of [...container.children]) {
      const leaver = leavers.get(child);
      if (leaver === undefined) {
        continue;
      }
      const follower =
        leaver.next === FOOT || leaver.next === undefined ? leaver.next : drawn.get(leaver.next);
      let at: number | undefined;
      if (follower === FOOT) {
        at = placed.has(tail) ? target.indexOf(tail) : target.length;
      } else if (follower !== undefined && placed.has(follower)) {
        at = target.indexOf(follower);
      } else {
        const prev = target.findLastIndex(
          (el) =>
            leaver.prev !== undefined && (keyOf.get(el) ?? leavers.get(el)?.key) === leaver.prev,
        );
        if (prev !== -1) {
          at = prev + 1;
          for (let el = target[at]; el !== undefined && leavers.has(el); el = target[at]) {
            at += 1;
          }
        }
      }
      if (at === undefined) {
        leavers.delete(child);
        starting.delete(child);
        child.remove();
        continue;
      }
      target.splice(at, 0, child);
      placed.add(child);
    }
    if (hold === undefined || !placed.has(hold)) {
      return target;
    }
    // A swap never carries the focused row past a leaver.
    for (const el of [...target]) {
      if (!leavers.has(el)) {
        continue;
      }
      const before = (el.compareDocumentPosition(hold) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      if (before !== target.indexOf(el) < target.indexOf(hold)) {
        target.splice(target.indexOf(el), 1);
        target.splice(target.indexOf(hold) + (before ? 0 : 1), 0, el);
      }
    }
    return target;
  };

  /**
   * Puts `want` in the container in order, before the foot, moving the
   * fewest children and never `hold` or a leaving row, since a re-inserted
   * node loses focus and hover and restarts its fade. `linger` stays until
   * the caller lets go of it. A row of `left`, whose key left, fades out
   * on a live update while in view, else goes at once.
   */
  const place = (
    want: readonly HTMLElement[],
    hold: Element | undefined,
    linger: Element | undefined,
    left: ReadonlyMap<Element, string>,
  ): void => {
    for (const el of leavers.keys()) {
      if (el.parentElement !== container) {
        leavers.delete(el);
        starting.delete(el);
      }
    }
    const wanted = new Set<Element>(want);
    const end = foot();
    for (const child of [...container.children]) {
      if (wanted.has(child) || child === end || child === linger || leavers.has(child)) {
        continue;
      }
      const key = left.get(child);
      if (key === undefined) {
        child.remove();
      } else {
        letGo(child, key, left);
      }
    }
    const target = withLeavers(want, hold);
    const order = new Map<Element, number>(target.map((el, i) => [el, i]));
    const present: number[] = [];
    for (const child of container.children) {
      const i = order.get(child);
      if (i !== undefined) {
        present.push(i);
      }
    }
    const fixed = new Set<number>();
    for (const el of [hold, ...leavers.keys()]) {
      const i = el === undefined ? undefined : order.get(el);
      if (i !== undefined) {
        fixed.add(i);
      }
    }
    const keep = steady(present, fixed);
    let next: Node | null = end;
    for (let i = target.length - 1; i >= 0; i -= 1) {
      const el = target[i];
      if (el === undefined) {
        continue;
      }
      if (!keep.has(i) || el.parentNode !== container) {
        container.insertBefore(el, next);
      }
      next = el;
    }
  };

  /** Draws the rows from `start` to `end` and `extra`, and returns the
   *  drawn rows with their indices, in order. */
  const layout = (
    start: number,
    end: number,
    extra: readonly (number | undefined)[],
    linger: Element | undefined,
  ): { readonly el: HTMLElement; readonly i: number }[] => {
    const n = keys.length;
    const wanted = new Set<number>();
    for (let i = start; i < end; i += 1) {
      wanted.add(i);
    }
    for (const i of extra) {
      if (i !== undefined && i >= 0 && i < n) {
        wanted.add(i);
      }
    }
    const left = new Map<Element, string>();
    for (const [key, el] of drawn) {
      const i = at.get(key);
      if (i === undefined) {
        left.set(el, key);
      }
      if (i === undefined || !wanted.has(i)) {
        if (model?.el === el) {
          copy = el.cloneNode(true) as HTMLElement;
        }
        if (i !== undefined && pins.has(key)) {
          pinned.set(key, el);
        }
        drawn.delete(key);
        keyOf.delete(el);
        sizes?.unobserve(el);
      }
    }
    for (const [i, el] of loading) {
      if (!wanted.has(i) || keys[i] !== undefined) {
        loading.delete(i);
        el.remove();
      }
    }
    const order = [...wanted].sort((a, b) => a - b);
    // Rows are drawn before any skeleton, so a row that replaces a missing
    // or retired model shapes this pass's skeletons.
    let first: { readonly key: string; readonly el: HTMLElement } | undefined;
    for (const i of order) {
      const key = keys[i];
      if (key === undefined) {
        continue;
      }
      const el = rowFor(key, i);
      if (first === undefined && shapes(el)) {
        first = { key, el };
      }
    }
    if (first !== undefined && (model === undefined || model.retired)) {
      adopt(first.key, first.el);
    } else if (model !== undefined) {
      // row() made the model's key anew after it left the window: the new
      // element is the model, shaped again however the width stands.
      const el = drawn.get(model.key);
      if (el !== undefined && el !== model.el) {
        model = { key: model.key, el, retired: false };
        copy = undefined;
        shapedAt = "";
      }
    }
    if (order.some((i) => keys[i] === undefined)) {
      reshape();
    }
    const want: HTMLElement[] = [];
    const rows: { el: HTMLElement; i: number }[] = [];
    const tops = sumsOf();
    let mid = 0;
    let next = 0;
    const fill = (from: number, to: number): void => {
      if (to <= from) {
        return;
      }
      let el = from === 0 ? head : to === n ? tail : mids[mid];
      if (el === undefined) {
        el = spacer();
        mids.push(el);
      }
      if (el !== head && el !== tail) {
        mid += 1;
      }
      // A spacer's own line is inside its border-box height, and the gap
      // before it stands for the first of its rows' gaps.
      const px = Math.max(0, (tops[to] ?? 0) - (tops[from] ?? 0) - gap);
      if (sized.get(el) !== px) {
        note(el, "style");
        sized.set(el, px);
        el.style.blockSize = `${String(px)}px`;
      }
      if (isTag(el, "tr")) {
        const cell = el.cells[0];
        const span = columns();
        if (cell !== undefined && cell.colSpan !== span) {
          note(cell, "colspan");
          cell.colSpan = span;
        }
      }
      want.push(el);
    };
    for (const i of order) {
      fill(next, i);
      const key = keys[i];
      const el = key === undefined ? skeleton(i) : rowFor(key, i);
      want.push(el);
      rows.push({ el, i });
      next = i + 1;
    }
    fill(next, n);
    place(want, focused(), linger, left);
    if (isTag(container, "thead", "tbody", "tfoot") && loading.size > 0) {
      const template = shape ?? shaped();
      if (isTag(template, "tr")) {
        fitStands(container, template, fits);
      }
    }
    // A row out of the document is missing from the count a screen reader
    // makes, so a windowed row says its place itself.
    const placed = windows();
    const head0 = container.closest("table")?.tHead?.rows.length ?? 0;
    for (const { el, i } of rows) {
      if (keys[i] === undefined) {
        continue;
      }
      if (table) {
        put(el, "aria-rowindex", placed ? String(head0 + i + 1) : null);
      } else {
        put(el, "aria-setsize", placed ? String(n) : null);
        put(el, "aria-posinset", placed ? String(i + 1) : null);
      }
    }
    if (isTag(container, "thead", "tbody", "tfoot")) {
      const t = container.closest("table");
      const others = t === null ? 0 : t.rows.length - container.rows.length;
      if (t !== null) {
        put(t, "aria-rowcount", placed ? String(others + n) : null);
      }
    }
    put(container, "aria-busy", loading.size > 0 ? "true" : null);
    return rows;
  };

  /** Keeps each drawn row's slot, and says whether one is half a px or
   *  more from the slot it was placed in. */
  const measure = (rows: readonly { readonly el: HTMLElement; readonly i: number }[]): boolean => {
    const placed = sumsOf();
    let moved = false;
    for (const { el, i } of rows) {
      const slot = el.getBoundingClientRect().height + gap;
      moved ||= Math.abs(slot - ((placed[i + 1] ?? 0) - (placed[i] ?? 0))) >= 0.5;
      const key = keys[i];
      const was = key === undefined ? blank : slots.get(key);
      if (slot === was) {
        continue;
      }
      if (key === undefined) {
        blank = slot;
      } else {
        sum += (i > 0 ? slot : 0) - (pool.get(key) ?? 0);
        slots.set(key, slot);
        if (i > 0) {
          pool.set(key, slot);
        } else {
          pool.delete(key);
        }
      }
      stale = true;
    }
    return moved;
  };

  const ask = (rows: readonly { readonly i: number }[]): void => {
    const missing = rows.filter(({ i }) => keys[i] === undefined).map(({ i }) => i);
    const first = missing[0];
    const last = missing.at(-1);
    if (first === undefined || last === undefined) {
      asked = "";
      return;
    }
    // The host pages its own keys, so the pins merged before a row are
    // taken off its index.
    const own = (i: number): number =>
      i - [...merged].filter((key) => (at.get(key) ?? i) < i).length;
    const start = own(first);
    const end = own(last) + 1;
    const span = `${String(start)}-${String(end)}`;
    if (span !== asked) {
      asked = span;
      need?.(start, end);
    }
  };

  /** The row the last draw kept in view, where it was in the scroller's
   *  view, and the scroller and its offset then. */
  let last:
    | {
        readonly key: string;
        readonly off: number;
        readonly scroller: HTMLElement;
        readonly scroll: number;
      }
    | undefined;

  /** Puts the row the last draw kept in view back where it was when the
   *  scroller has not moved since, so a row above growing never shows the
   *  reader a shifted frame. It runs after layout and before paint, so it
   *  lands in the frame the growth paints whether or not the engine
   *  anchors: WebKit stops anchoring every scroller of a page once it has
   *  laid out an element placed with position-anchor. */
  const hold = (): void => {
    const el = last === undefined ? undefined : drawn.get(last.key);
    if (last === undefined || el === undefined || last.scroller.scrollTop !== last.scroll) {
      return;
    }
    const by = el.getBoundingClientRect().top - (viewOf(last.scroller).top + last.off);
    if (Math.abs(by) >= 0.5) {
      last.scroller.scrollBy({ top: by, behavior: "instant" });
      last = { ...last, scroll: last.scroller.scrollTop };
    }
  };

  const markOf = (key: string): Mark | undefined => {
    const el = drawn.get(key);
    return el === undefined ? undefined : { key, top: el.getBoundingClientRect().top };
  };

  const draw = (pass: Pass = {}): void => {
    // The list itself only while its rows overflow it: a list set to scroll
    // whose box grows with its rows moves with the box around it.
    const scroller = scrollerOf(container, true);
    const anchoring = scroller.style.overflowAnchor;
    // The engine's own anchoring would add its correction to this one.
    scroller.style.overflowAnchor = "none";
    let rows: readonly { readonly el: HTMLElement; readonly i: number }[] = [];
    try {
      // A slot kept through a new gap, width or text size is taken again
      // when its row is drawn.
      gap = Number.parseFloat(getComputedStyle(container).rowGap) || 0;
      // With no scroll since the last draw, a row that moved moved because
      // one above it changed height, so it goes back to where it was.
      const still =
        last !== undefined &&
        pass.before === undefined &&
        scroller === last.scroller &&
        scroller.scrollTop === last.scroll
          ? last
          : undefined;
      let mark =
        pass.anchor === false
          ? undefined
          : pass.keep !== undefined
            ? markOf(pass.keep)
            : still !== undefined && drawn.has(still.key)
              ? { key: still.key, top: viewOf(scroller).top + still.off }
              : anchorOf(pass.before ?? at);
      for (let round = 0; round < 6; round += 1) {
        const [start, end] = range(mark);
        rows = layout(
          start,
          end,
          [focusIndex(), mark === undefined ? undefined : at.get(mark.key), pass.also],
          round === 0 ? pass.linger : undefined,
        );
        if (round === 0) {
          pass.refocus?.();
        }
        const kept = mark === undefined ? undefined : drawn.get(mark.key);
        const by =
          kept === undefined || mark === undefined
            ? 0
            : kept.getBoundingClientRect().top - mark.top;
        const scrolled = Math.abs(by) >= 0.5;
        if (scrolled) {
          // Relative, so a scroll the reader makes meanwhile is added to,
          // never undone by an offset read before it.
          scroller.scrollBy({ top: by, behavior: "instant" });
        }
        // A shape taken before its model was placed has no height yet.
        const owed = unmeasured && owned() && model?.el.isConnected === true && loading.size > 0;
        if (!windows()) {
          if (!owed) {
            break;
          }
          continue;
        }
        // A row placed in the wrong slot or a scroll moves the window, so
        // it is drawn again, about the row in view.
        const moved = measure(rows);
        if (!moved && !scrolled && !owed) {
          break;
        }
        mark ??= anchorOf(at);
      }
    } finally {
      scroller.style.overflowAnchor = anchoring;
    }
    const follow = loading.size > 0 && signal?.aborted !== true && owned() ? model?.el : undefined;
    if (shaper !== undefined && follow !== watched) {
      if (watched !== undefined) {
        shaper.unobserve(watched);
      }
      if (follow !== undefined) {
        shaper.observe(follow);
      }
      watched = follow;
    }
    const seen = anchorOf(at);
    last =
      seen === undefined
        ? undefined
        : {
            key: seen.key,
            off: seen.top - viewOf(scroller).top,
            scroller,
            scroll: scroller.scrollTop,
          };
    ask(rows);
  };

  const focusIndex = (): number | undefined => {
    const child = focused();
    const key = child === undefined ? undefined : keyOf.get(child);
    return key === undefined ? undefined : at.get(key);
  };

  const writeCount = (say: boolean): void => {
    if (counter === undefined) {
      return;
    }
    const text = words(given.length, of ?? given.length);
    if (counter.textContent !== text) {
      counter.textContent = text;
    }
    if (!say || signal?.aborted === true) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      const now = words(given.length, of ?? given.length);
      if (now !== said) {
        said = now;
        announce(now, "polite", { from: container });
      }
    }, settle);
  };

  /** Scrolls the list's start into view by a relative scroll, as `draw`'s
   *  correction does. */
  const toStart = (): void => {
    const scroller = scrollerOf(container, true);
    const by =
      scroller === container
        ? -container.scrollTop
        : shown()
          ? startOf() - seenOf(container, true).top
          : 0;
    if (by < 0) {
      scroller.scrollBy({ top: by, behavior: "instant" });
    }
  };

  /** Runs `change`, and when it throws puts the rows, their marks, focus,
   *  the scroll and every lookup back as they were before rethrowing. */
  const atomically = (change: () => void): void => {
    const was = {
      keys,
      given,
      merged,
      pinned: [...pinned],
      at,
      of,
      drawn: [...drawn],
      keyOf: [...keyOf],
      loading: [...loading],
      slots: [...slots],
      pool: [...pool],
      sum,
      blank,
      gap,
      asked,
      last,
      model: model === undefined ? undefined : { ...model },
      shape,
      shapedAt,
      unmeasured,
      copy,
      mids: mids.length,
    };
    const nodes = [...container.childNodes];
    const refocus = holdFocus(container);
    const scroller = scrollerOf(container, true);
    const top = scroller.scrollTop;
    const writes = new Map<Element, Map<string, string | null>>();
    const handing = new Map<Element, number | undefined>();
    journal = writes;
    handings = handing;
    try {
      change();
    } catch (error) {
      const kept = new Set(was.drawn.map(([, el]) => el));
      for (const el of drawn.values()) {
        if (!kept.has(el)) {
          sizes?.unobserve(el);
        }
      }
      const now = new Set(drawn.values());
      for (const el of kept) {
        if (!now.has(el)) {
          sizes?.observe(el);
        }
      }
      const refill = <K, V>(map: Map<K, V>, entries: readonly (readonly [K, V])[]): void => {
        map.clear();
        for (const [k, v] of entries) {
          map.set(k, v);
        }
      };
      ({ keys, given, merged, at, of, sum, blank, gap, asked, last } = was);
      refill(pinned, was.pinned);
      ({ model, shape, shapedAt, unmeasured, copy } = was);
      refill(drawn, was.drawn);
      refill(keyOf, was.keyOf);
      refill(loading, was.loading);
      refill(slots, was.slots);
      refill(pool, was.pool);
      for (const [el, n] of handing) {
        if (n === undefined) {
          owners.delete(el);
        } else {
          owners.set(el, n);
        }
      }
      for (const el of [head, tail, ...mids]) {
        sized.delete(el);
      }
      mids.length = was.mids;
      // A skeleton the change fit anew is put back with its new cells.
      fits = new WeakMap();
      stale = true;
      let hold: Node | null = container.ownerDocument.activeElement;
      while (hold !== null && hold.parentNode !== container) {
        hold = hold.parentNode;
      }
      putBack(container, nodes, hold ?? undefined);
      for (const [el, names] of writes) {
        for (const [name, value] of names) {
          if (value === null) {
            el.removeAttribute(name);
          } else {
            el.setAttribute(name, value);
          }
        }
      }
      refocus();
      if (scroller.scrollTop !== top) {
        scroller.scrollTo({ top, behavior: "instant" });
      }
      throw error;
    } finally {
      journal = undefined;
      handings = undefined;
    }
  };

  const apply = (next: KeyedListKeys, total: number | undefined, fresh: boolean): void => {
    fading = !fresh && container.closest('[aria-busy="true"]') === null;
    if (!fading) {
      for (const el of leavers.keys()) {
        el.remove();
      }
      leavers.clear();
    }
    const before = at;
    const child = focused();
    const key = child === undefined ? undefined : keyOf.get(child);
    setKeys(next, total);
    const gone = child !== undefined && key !== undefined && !at.has(key);
    const target = gone ? Math.min(before.get(key) ?? 0, keys.length - 1) : undefined;
    // Focus leaves a row whose key left for the row now in its place, and
    // only then does the row go, so focus never drops to the page. A row
    // row() handed to another key stays, and focus with it.
    const refocus = (): void => {
      if (child !== undefined && keyOf.has(child)) {
        return;
      }
      const k = target === undefined ? undefined : keys[target];
      // A new set has gone back to its start, so focus moves without
      // scrolling the row it lands on back into view.
      focusOn(
        k === undefined ? container : landing(rowFor(k, target ?? 0)),
        fresh ? { preventScroll: true } : undefined,
      );
      if (child !== undefined && key !== undefined) {
        letGo(child, key, new Map());
      }
    };
    if (fresh) {
      // A new set's rows are new spans, asked for even where an earlier
      // set's request for the same places is still out.
      asked = "";
      toStart();
    }
    draw(
      gone
        ? { before, anchor: !fresh, linger: child, refocus, also: target }
        : { before, anchor: !fresh },
    );
  };

  try {
    atomically(() => {
      setKeys(options.keys, options.of);
      draw();
    });
  } catch (error) {
    sizes?.disconnect();
    shaper?.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
    throw error;
  }
  writeCount(false);
  said = counter?.textContent ?? undefined;

  if (sizes !== undefined && signal?.aborted !== true) {
    const listen = until(signal);
    container.ownerDocument.addEventListener(
      "scroll",
      (e) => {
        const t = e.target;
        if (t === container.ownerDocument || (isNode(t) && t.contains(container))) {
          // Laying out a change inside a scroll event's dispatch stops WebKit
          // anchoring that scroller for good (the FIXME in
          // https://commits.webkit.org/325991@main), so the draw waits for
          // the frame's animation callbacks, which run before its paint.
          soon();
        }
      },
      { ...until(signal, true), passive: true },
    );
    windowOf(container).addEventListener("resize", soon, listen);
    windowOf(container).visualViewport?.addEventListener("resize", soon, listen);
    windowOf(container).visualViewport?.addEventListener("scroll", soon, listen);
    sizes.observe(container);
  }
  whenAborted(signal, () => {
    sizes?.disconnect();
    shaper?.disconnect();
    cancelAnimationFrame(frame);
  });
  whenAborted(signal, () => {
    clearTimeout(timer);
  });

  // A press acts only on the record it began on: a row row() hands to
  // another key before the release would run the new record's action at
  // the click the release makes (https://www.w3.org/TR/uievents/#click).
  // Only the press's own trusted click is judged, its pointer's or "mouse"
  // (WebKit labels a touch's click so), so a press that made no click
  // never meets a click from the keys or el.click(). Window capture runs
  // before the page's own listeners.
  let press:
    | {
        readonly el: Element;
        readonly owner: number | undefined;
        readonly id: number;
        readonly type: string;
      }
    | undefined;
  const rowAt = (t: EventTarget | null): Element | undefined => {
    let el = isElement(t) ? t : undefined;
    while (el !== undefined && el.parentElement !== container) {
      el = el.parentElement ?? undefined;
    }
    return el;
  };
  // A Tab into a row the list cuts scrolls only the control into view,
  // which may leave the ring drawn round the row cut at the clip, so the
  // whole row comes in; a focus the list or the app places moves nothing.
  let tabbing = false;
  for (const type of ["keydown", "keyup"] as const) {
    windowOf(container).addEventListener(
      type,
      (e) => {
        tabbing = type === "keydown" && e.key === "Tab";
      },
      until(signal, true),
    );
  }
  // A Tab whose keyup went to the browser's own chrome ends with the window.
  windowOf(container).addEventListener(
    "blur",
    (e) => {
      if (e.target === windowOf(container)) {
        tabbing = false;
      }
    },
    until(signal),
  );
  container.addEventListener(
    "focusin",
    (e) => {
      const el = rowAt(e.target);
      if (tabbing && el !== undefined && keyOf.has(el)) {
        el.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
      tabbing = false;
    },
    until(signal),
  );
  windowOf(container).addEventListener(
    "pointerdown",
    (e) => {
      // Only a keyed row's press is judged: the foot and any other child
      // the list does not own keep their clicks.
      const el = rowAt(e.target);
      press =
        el === undefined || !keyOf.has(el)
          ? undefined
          : { el, owner: owners.get(el), id: e.pointerId, type: e.pointerType };
    },
    until(signal, true),
  );
  windowOf(container).addEventListener(
    "click",
    (e) => {
      const was = press;
      if (
        was === undefined ||
        !e.isTrusted ||
        (e.pointerType !== "mouse" && (e.pointerType !== was.type || e.pointerId !== was.id))
      ) {
        return;
      }
      press = undefined;
      if (
        was.el.contains(e.target as Node | null) &&
        (!keyOf.has(was.el) || owners.get(was.el) !== was.owner)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    until(signal, true),
  );

  // An update() or reset() made during another's draw, such as from row()
  // or a focus listener, waits for that draw to end: drawn inside it, its
  // rows would be laid out by the outer draw's stale order and dropped.
  // A change that throws drops the ones waiting on it.
  let changing = false;
  const waiting: (() => void)[] = [];
  const change = (run: () => void): void => {
    if (changing) {
      waiting.push(run);
      return;
    }
    changing = true;
    try {
      run();
      for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
        next();
      }
    } finally {
      changing = false;
      waiting.length = 0;
    }
  };

  return {
    update(next, total) {
      change(() => {
        flipRows(container, () => {
          try {
            atomically(() => {
              apply(next, total, false);
            });
          } catch (error) {
            for (const el of starting) {
              leavers.delete(el);
            }
            starting.clear();
            throw error;
          } finally {
            fading = false;
          }
          // Inside the glide's measure, so a leaver is never glided.
          for (const el of [...starting]) {
            starting.delete(el);
            leave(el);
          }
        });
        writeCount(false);
      });
    },
    reset(next, total) {
      change(() => {
        pins.clear();
        pinned.clear();
        try {
          atomically(() => {
            apply(next, total, true);
          });
        } finally {
          fading = false;
        }
        writeCount(true);
      });
    },
    rowOf(key) {
      return drawn.get(key) ?? pinned.get(key);
    },
    pin(key, on) {
      if (!on) {
        pins.delete(key);
        if (pinned.delete(key) && merged.has(key)) {
          // Out of view, it has nothing to fade: it leaves the order now.
          change(() => {
            try {
              atomically(() => {
                apply(given, of, false);
              });
            } finally {
              fading = false;
            }
          });
        }
      } else if (at.has(key)) {
        pins.add(key);
      }
    },
    reveal(key, how) {
      const i = at.get(key);
      if (i === undefined) {
        return undefined;
      }
      draw({ also: i });
      if (how?.scroll !== false) {
        drawn.get(key)?.scrollIntoView({ block: "nearest", behavior: "instant" });
        draw({ also: i, keep: key });
      }
      return drawn.get(key);
    },
    get length() {
      return keys.length;
    },
  };
}
