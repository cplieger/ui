/**
 * list.ts — the one list. It takes items and says how each is shown, and it
 * draws itself: as rows or as a table, in groups, with what can be done with a
 * row, while it loads, when it is empty and when a reading fails.
 *
 * News for the list a person is reading waits behind an offer, a row keeps its
 * element and the focus, and a long list draws only the rows in view.
 * @module
 */

import { begin, draw, h, release, type Described, type Kid } from "../../core/draw/draw.js";
import { instances, whenAborted } from "../../core/lifetime/lifetime.js";
import { shown as describe, textOf, type Thing } from "../../core/shown/shown.js";
import { setAttr, uid } from "../../core/tree/tree.js";
import { announce } from "../../feedback/announce/announce.js";
import { skeletonTiming } from "../../feedback/skeleton/skeleton.js";
import { enhanceHeldList, type HeldList } from "../held-list/held-list.js";
import { enhanceKeyedList, type KeyedList } from "../keyed-list/keyed-list.js";
import { installRowActions } from "../list-row/list-row.js";
import { focusOn, landing } from "../list-row/row.js";
import { enhanceLoadMore, type LoadMorePage } from "../load-more/load-more.js";
import { menuOf, type Act } from "./acts.js";
import { changeOf, entriesOf, isHead, type Entry, type GroupBy, type RowEntry } from "./model.js";
import {
  headRow,
  listRow,
  partsOf,
  tableHead,
  tableRow,
  type Column,
  type RowOptions,
  type RowParts,
} from "./rows.js";
import { TICK_WORDS, ticksOf, type ManyAct, type TickWords } from "./ticks.js";

export type { Act } from "./acts.js";
export type { ManyAct, TickWords } from "./ticks.js";
export type { Column, RowParts, Show } from "./rows.js";
export type { StateThing, Thing, Tone } from "../../core/shown/shown.js";

export interface ListWords {
  /** The offer of what waits, for how many new rows. None is a change of the
   *  rows that are there. */
  readonly held?: (rows: number) => string;
  readonly more?: string;
  readonly retry?: string;
  readonly twice?: string;
  /** Those of the boxes and their bar. */
  readonly ticks?: Partial<TickWords>;
}

export interface ListOptions<T> extends RowOptions<T> {
  /** The list's name, as a screen reader says it. */
  readonly name: string;
  readonly key: (item: T) => string;
  /** What a row shows. One of `row` and `columns` is needed. */
  readonly row?: RowParts<T>;
  /** Draws a table. On a narrow page the same columns are drawn as rows. */
  readonly columns?: readonly Column<T>[];
  readonly by?: GroupBy<T> & { readonly head?: (name: string, items: readonly T[]) => Thing };
  /** What can be done with several items at once. Each row then has a box. */
  readonly many?: readonly ManyAct<T>[];
  /** What stands there when there is no item. */
  readonly empty: Thing;
  /** Reads further rows and calls `show` with them. */
  readonly more?: () => Promise<void>;
  /** Reads again after a failure. */
  readonly retry?: () => void;
  readonly words?: ListWords;
  readonly signal?: AbortSignal;
}

export interface Shown<T> {
  /** The items, or `undefined` while none have ever come. */
  readonly items?: readonly T[];
  /** Names the rows asked for, such as the search terms. Another name is
   *  another list and begins at its start; the same name is news for the one
   *  a person is reading. */
  readonly set?: string;
  /** Further rows are there to read. */
  readonly more?: boolean;
  /** How many rows the set has in all. Default: the items. */
  readonly total?: number;
  /** Why the last reading failed, as a sentence. Items beside it are older. */
  readonly failed?: string;
}

export interface List<T> {
  show(shown: Shown<T>): void;
}

/** How long a first reading shows nothing, and then at least its bones, in ms. */
const BONES = { showDelayMs: 200, minVisibleMs: 400 };
/** Under this width of the list, in rem, a table is drawn as rows. */
const TABLE_REM = 44;
/** Under this one, in rem, a row's states stand under its words. */
const SLIM_REM = 30;
const FIRST_ROWS = 5;

const WORDS: Required<Omit<ListWords, "ticks">> = {
  held: (n) => (n === 0 ? "The list has changed" : n === 1 ? "1 new row" : `${String(n)} new rows`),
  more: "Show more",
  retry: "Try again",
  twice: "Two rows of this list have the same key, so it cannot be shown.",
};

const remPx = (): number =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** An automatic popover takes Escape to close itself. */
const OPEN = '[popover]:popover-open:not([popover="manual" i], [popover="hint" i])';

const lists = instances();

/** The rows' own element with what keeps them. */
interface Body {
  readonly engine: KeyedList;
  readonly held: HeldList;
}

/**
 * Draws a list into `host`, which holds nothing else from then on. Nothing
 * shows until `show` is called. Aborting `signal` ends everything in it; what
 * is drawn stays. A second list in the same host ends the first.
 */
export function list<T>(host: HTMLElement, options: ListOptions<T>): List<T> {
  const { by, columns, key } = options;
  // Null only for a signal that has already aborted: nothing is drawn then.
  const signal = lists.replace(host, options.signal) ?? options.signal;
  const words = { ...WORDS, ...options.words };
  const menu = uid("list-menu");
  const asRows = options.row ?? partsOf(columns ?? []);
  const rem = (): number => host.clientWidth / remPx();
  let table = columns !== undefined && rem() >= TABLE_REM;
  let slim = rem() < SLIM_REM;
  let shown: Shown<T> = {};
  /** What stands in the page. */
  let entries: readonly Entry<T>[] = [];
  let byId = new Map<string, Entry<T>>();
  /** What came last and waits behind the offer, with how many new rows the
   *  offer has counted. */
  let waiting: { readonly entries: readonly Entry<T>[]; readonly rows: number } | undefined;
  let twice = false;
  let body: Body | undefined;
  /** Grows with each set of rows asked for, so what was begun for an earlier
   *  one is known. */
  let turn = 0;
  /** The turn whose further rows are being read. */
  let reading: number | undefined;
  const standsFor = new WeakMap<Element, Entry<T>>();
  installRowActions(signal === undefined ? {} : { signal });
  const ticks =
    options.many === undefined
      ? undefined
      : ticksOf<T>(
          options.many,
          { ...TICK_WORDS, ...options.words?.ticks },
          {
            items: () =>
              new Map(entries.flatMap((e) => (isHead(e) ? [] : [[e.id, e.item] as const]))),
            total: () => shown.total ?? shown.items?.length ?? 0,
            changed: () => {
              const was = document.activeElement;
              repaint();
              shell();
              // The bar went from under the focus.
              if (was !== document.activeElement) {
                toBoxes();
              }
            },
            say: (text) => {
              announce(text, "polite", { from: host });
            },
          },
        );
  const toBoxes = (): void => {
    host
      .querySelector<HTMLElement>(
        ":is([data-col], label)[data-col='select'] input, label[data-part='select'] input",
      )
      ?.focus();
  };

  // ---- one row
  const boxOf = (entry: RowEntry<T>): Described | undefined =>
    ticks?.box(entry.id, entry.item, textOf(asRows.title(entry.item)));
  const paint = (el: HTMLElement, entry: Entry<T>): void => {
    standsFor.set(el, entry);
    if (isHead(entry)) {
      const wide = table
        ? (columns?.length ?? 0) +
          (options.acts === undefined ? 0 : 1) +
          (ticks === undefined ? 0 : 1)
        : 0;
      draw(el, headRow(entry, by?.head, wide));
    } else if (table) {
      setAttr(el, "data-unread", options.fresh?.(entry.item) === true ? "" : null);
      setAttr(el, "data-kept", options.old?.(entry.item) === true ? "" : null);
      draw(el, ...tableRow(entry.item, columns ?? [], options, menu, boxOf(entry)));
    } else {
      draw(el, listRow(entry.item, asRows, options, menu, slim, boxOf(entry)));
    }
  };
  const row = (id: string): HTMLElement => {
    const el = document.createElement(table ? "tr" : "li");
    const entry = byId.get(id);
    if (entry !== undefined) {
      paint(el, entry);
    }
    return el;
  };
  /** A row begins once it stands in the page and ends when it has left. One
   *  that only moves is in the page again by the time this runs. */
  const settle = (records: readonly MutationRecord[]): void => {
    for (const el of new Set(records.flatMap((r) => [...r.addedNodes, ...r.removedNodes]))) {
      if (el.isConnected) {
        begin(el as Element);
      } else {
        release(el as Element);
      }
    }
  };
  const watch = new MutationObserver(settle);

  // ---- all rows
  const isWaiting = (): boolean => waiting !== undefined;
  const stand = (next: readonly Entry<T>[]): void => {
    entries = next;
    byId = new Map(next.map((e) => [e.id, e]));
    ticks?.news();
  };
  const repaint = (): void => {
    for (const entry of entries) {
      const el = body?.engine.rowOf(entry.id);
      if (el !== undefined) {
        paint(el, entry);
      }
    }
  };
  /** Shows `next` in place of what stands. */
  const place = (next: readonly Entry<T>[], anew = false): void => {
    const had = body;
    waiting = undefined;
    stand(next);
    shell();
    // A body made just now has drawn them already.
    if (had !== undefined && had === body) {
      const ids = next.map((e) => e.id);
      if (anew) {
        had.engine.reset(ids);
      } else {
        had.engine.update(ids);
      }
      repaint();
    }
  };
  /** Holds `next` back while a person reads the list, else shows it. */
  const offer = (next: readonly Entry<T>[]): void => {
    const { added, moves } = changeOf(entries, next);
    if (body === undefined || !moves) {
      // Nothing to wait for, also when what waited has gone again.
      body?.held.discard();
      waiting = undefined;
      return;
    }
    const before = waiting?.rows;
    waiting = { entries: next, rows: added.length };
    body.held.change(
      () => {
        const now = waiting?.entries ?? entries;
        const rows = changeOf(entries, now).added;
        place(now);
        return rows.flatMap((id) => body?.engine.rowOf(id) ?? []);
      },
      added.length - (before ?? 0),
    );
    // The offer says its count itself, but not when it counts none.
    if (before === undefined && isWaiting() && added.length === 0) {
      announce(words.held(0), "polite", { from: host });
    }
  };

  // ---- what stands round the rows
  const attach = (el: Element, ends: AbortSignal): void => {
    const rows = el as HTMLUListElement;
    watch.observe(rows, { childList: true });
    body = {
      engine: enhanceKeyedList(rows, { keys: entries.map((e) => e.id), row, signal: ends }),
      held: enhanceHeldList(rows, { words: { count: words.held }, signal: ends }),
    };
    whenAborted(ends, () => {
      body = undefined;
      settle(watch.takeRecords());
      watch.disconnect();
      for (const child of rows.children) {
        release(child);
      }
    });
  };
  const rows = (): Described => {
    const busy = shown.items === undefined ? "true" : undefined;
    if (!table) {
      return h("ul", {
        key: "rows",
        class: "cp-list",
        role: "list",
        "aria-label": options.name,
        "aria-busy": busy,
        use: attach,
      });
    }
    return h(
      "div",
      { key: "table", class: "cp-panel", "data-flush": true },
      h(
        "table",
        { class: "cp-table", "aria-label": options.name, "aria-busy": busy },
        h("thead", null, tableHead(columns ?? [], options.acts !== undefined, ticks?.head())),
        h("tbody", { use: attach }),
      ),
    );
  };
  const notice = (text: string, tone: "danger" | "warning", retry?: () => void): Described =>
    h(
      "div",
      { key: "notice", class: "cp-notice", "data-tone": tone, role: "status" },
      h("span", {
        class: "cp-icon",
        "data-cp-icon": tone === "danger" ? "circle-x" : "triangle-alert",
        "aria-hidden": "true",
      }),
      h("div", { "data-part": "body" }, text),
      retry !== undefined &&
        h(
          "button",
          { class: "cp-button", type: "button", "data-size": "sm", on: { click: retry } },
          words.retry,
        ),
    );
  /** One page of further rows: the rows that are new, for the focus and the
   *  count. A failure `show` was told of is one here too, so the button
   *  offers another try. */
  const read = async (): Promise<LoadMorePage> => {
    const mine = turn;
    const before = new Set(entries.map((e) => e.id));
    reading = mine;
    try {
      await options.more?.();
      if (mine === turn && shown.failed !== undefined) {
        throw new Error(shown.failed);
      }
    } finally {
      // The button goes only after the focus has left it.
      setTimeout(() => {
        if (reading === mine) {
          reading = undefined;
          if (signal?.aborted !== true) {
            shell();
          }
        }
      });
    }
    const added = entries.filter((e) => !isHead(e) && !before.has(e.id));
    return {
      items: mine === turn ? added.flatMap((e) => body?.engine.rowOf(e.id) ?? []) : [],
      more: shown.more === true,
    };
  };
  const foot = (): Described =>
    h(
      "div",
      { key: `foot ${String(turn)}`, class: "cp-list-foot" },
      h(
        "button",
        {
          class: "cp-button",
          type: "button",
          use: (button, ends) => {
            enhanceLoadMore(button as HTMLButtonElement, { signal: ends, load: read });
          },
        },
        // As load-more wants them, so it moves no words of ours.
        h("span", {
          class: "cp-icon",
          "data-cp-icon": "spinner-arc",
          "data-part": "busy",
          "aria-hidden": "true",
        }),
        h("span", { class: "cp-roll" }, words.more),
      ),
    );
  const actsAt = (el: Element): readonly Act[] => {
    const at = el.closest("li, tr");
    const entry = at === null ? undefined : standsFor.get(at);
    return entry === undefined || isHead(entry) ? [] : (options.acts?.(entry.item) ?? []);
  };
  const said = (): Kid => {
    if (twice) {
      return notice(words.twice, "danger");
    }
    const { items, failed } = shown;
    return (
      failed !== undefined &&
      notice(failed, items === undefined ? "danger" : "warning", options.retry)
    );
  };
  /** Escape gives up what is chosen, unless something open takes it. */
  const escape = (event: Event): void => {
    const { key: pressed, defaultPrevented } = event as KeyboardEvent;
    if (
      pressed === "Escape" &&
      !defaultPrevented &&
      ticks !== undefined &&
      ticks.any() &&
      document.querySelector(OPEN) === null
    ) {
      event.preventDefault();
      ticks.clear();
      toBoxes();
    }
  };
  const shell = (bones = false): void => {
    const { items } = shown;
    const more = options.more !== undefined && (shown.more === true || reading === turn);
    const empty = items?.length === 0 && !more;
    const body = !twice && !empty && (items !== undefined || bones);
    draw(
      host,
      h(
        "div",
        { class: "cp-list-frame", on: { keydown: escape } },
        said(),
        ticks?.bar(),
        empty &&
          shown.failed === undefined &&
          h("div", { key: "empty", class: "cp-empty" }, describe(options.empty)),
        body && rows(),
        body && more && foot(),
        options.acts !== undefined && menuOf(menu, actsAt),
      ),
    );
  };

  // ---- a first reading shows bones, but not when it is quick
  let bones: ReturnType<typeof skeletonTiming> | undefined;
  const wait = (): void => {
    bones ??= skeletonTiming(
      () => {
        shell(true);
        body?.engine.reset(Array.from({ length: FIRST_ROWS }, () => undefined));
      },
      { ...BONES, ...(signal !== undefined && { signal }) },
    );
  };

  let began = false;
  const show = (next: Shown<T>): void => {
    if (signal?.aborted === true) {
      return;
    }
    if (!began) {
      began = true;
      host.replaceChildren();
    }
    const last = shown;
    shown = next;
    if (next.items === undefined) {
      if (next.failed === undefined) {
        wait();
      } else {
        bones?.cancel();
        bones = undefined;
        shell();
      }
      return;
    }
    const got = entriesOf(next.items, key, by);
    twice = got.twice !== undefined;
    const anew = last.items === undefined || next.set !== last.set;
    if (anew || bones !== undefined) {
      turn += 1;
      const timing = bones;
      bones = undefined;
      const begun = turn;
      const go = (): void => {
        body?.held.discard();
        place(got.entries, true);
      };
      if (timing === undefined) {
        go();
      } else {
        // A later `show` may have been drawn by then.
        timing.commit(() => {
          if (begun === turn && signal?.aborted !== true) {
            place(entriesOf(shown.items ?? [], key, by).entries, true);
          }
        });
      }
      return;
    }
    if (reading === turn || body === undefined || twice) {
      body?.held.discard();
      place(got.entries);
      return;
    }
    // What stands shows its news at once, and what went wrong too; what would
    // move a row waits while a person reads.
    const fresh = new Map(got.entries.map((e) => [e.id, e]));
    body.held.patch(() => {
      stand(entries.map((e) => fresh.get(e.id) ?? e));
      repaint();
      return undefined;
    });
    shell();
    offer(got.entries);
  };

  const resized = (): void => {
    const was = { table, slim };
    table = columns !== undefined && rem() >= TABLE_REM;
    slim = rem() < SLIM_REM;
    if (table === was.table || shown.items === undefined) {
      if (slim !== was.slim) {
        repaint();
      }
      return;
    }
    // Rows and a table are other elements: the focus goes to the same item.
    // An open menu gives it back to its row first.
    const open = document.getElementById(menu);
    if (open?.matches(":popover-open") === true) {
      open.hidePopover();
    }
    const from = document.activeElement?.closest("li, tr") ?? undefined;
    const id = from !== undefined && host.contains(from) ? standsFor.get(from)?.id : undefined;
    const later = waiting?.entries;
    body?.held.discard();
    place(entries);
    const to = id === undefined ? undefined : body?.engine.reveal(id, { scroll: false });
    if (to !== undefined) {
      focusOn(landing(to), { preventScroll: true });
    }
    if (later !== undefined) {
      offer(later);
    }
  };
  // Drawing in the observer's own turn would resize what it observes.
  let frame = 0;
  const sizes = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(resized);
  });
  sizes.observe(host);
  whenAborted(signal, () => {
    sizes.disconnect();
    cancelAnimationFrame(frame);
    bones?.cancel();
    release(host);
  });
  return { show };
}
