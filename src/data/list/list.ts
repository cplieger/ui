/**
 * list.ts — the one list. It takes items and says how each is shown, and it
 * draws itself: as rows or as a table, in groups, with what can be done with a
 * row, while it loads, when it is empty and when a reading fails.
 *
 * News for the list a person is reading waits behind an offer, a row keeps its
 * element and the focus, and a long list draws only the rows in view.
 * @module
 */

import { begin, draw, h, release, type Described } from "../../core/draw/draw.js";
import { instances, whenAborted } from "../../core/lifetime/lifetime.js";
import { safely } from "../../core/safely/safely.js";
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
import {
  changeOf,
  entriesOf,
  freshen,
  isHead,
  type Entry,
  type GroupBy,
  type RowEntry,
} from "./model.js";
import {
  brokenRow,
  headRow,
  listRow,
  partsOf,
  tableHead,
  tableRow,
  type Column,
  type RowOptions,
  type RowParts,
} from "./rows.js";
import { ticksOf, type ManyAct } from "./ticks.js";
import { wordsOf, type ListWords } from "./words.js";

export type { Act } from "./acts.js";
export type { ManyAct } from "./ticks.js";
export type { Column, RowParts, Show } from "./rows.js";
export type { ListWords, TickWords } from "./words.js";
export type { StateThing, Thing, Tone } from "../../core/shown/shown.js";

export interface ListOptions<T> extends RowOptions<T> {
  /** The list's name, as a screen reader says it. */
  readonly name: string;
  readonly key: (item: T) => string;
  /** What a row shows. One of `row` and `columns` is needed. Beside
   *  `columns`, it is what a narrow page shows. */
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
  /** Why the last reading failed, as a sentence. What is left out beside it,
   *  such as the items, stays as it was. */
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
  if (options.signal?.aborted === true) {
    return { show: () => undefined };
  }
  const { by, columns, key } = options;
  const signal = lists.replace(host, options.signal) ?? options.signal;
  const over = (): boolean => signal?.aborted === true;
  const words = wordsOf(options.words);
  const menu = uid("list-menu");
  const asRows = options.row ?? partsOf(columns ?? []);
  let table = false;
  let slim = false;
  /** Takes the list's width. One that is hidden has none. */
  const measure = (): void => {
    const rem = host.clientWidth / remPx();
    if (rem > 0) {
      table = columns !== undefined && rem >= TABLE_REM;
      slim = rem < SLIM_REM;
    }
  };
  let shown: Shown<T> = {};
  /** The entries of `shown`. */
  let coming: readonly Entry<T>[] = [];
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
  let paging: number | undefined;
  /** The list is being drawn in its other form under a person's hands. */
  let changing = false;
  const standsFor = new WeakMap<Element, Entry<T>>();
  installRowActions(signal === undefined ? {} : { signal });
  const ticks =
    options.many === undefined
      ? undefined
      : ticksOf<T>(options.many, words.ticks, {
          items: () =>
            new Map(entries.flatMap((e) => (isHead(e) ? [] : [[e.id, e.item] as const]))),
          total: () => shown.total ?? shown.items?.length ?? 0,
          changed: () => {
            if (!over()) {
              repaint();
              shell();
            }
          },
          state: (text) => {
            announce(text, "polite", { from: host });
          },
        });
  const isMenuOpen = (): boolean =>
    document.getElementById(menu)?.matches(":popover-open") === true;
  const rowOf = (entry: Entry<T> | undefined): HTMLElement | undefined =>
    entry === undefined ? undefined : body?.engine.rowOf(entry.id);

  // ---- the focus
  /** Runs `draws`. When that takes away what has the focus, `to` gets it, so
   *  it never falls to the page. */
  const holding = (draws: () => void, to: (was: Element) => Element | null | undefined): void => {
    const was = document.activeElement;
    const inside = was !== null && was !== host && host.contains(was);
    draws();
    if (inside && !host.contains(document.activeElement)) {
      const next = to(was);
      if (next !== null && next !== undefined) {
        focusOn(landing(next), { preventScroll: true });
      }
    }
  };
  /** Where the focus goes from a part round the rows that has gone. */
  const nearest = (was: Element): Element | null | undefined => {
    const drawn = entries.filter((e) => !isHead(e) && rowOf(e) !== undefined);
    const chosen = was.closest(".cp-batchbar") === null ? undefined : ticks?.last();
    const entry = was.closest(".cp-list-foot") === null ? drawn[0] : drawn.at(-1);
    return (
      (chosen === undefined ? undefined : body?.engine.rowOf(chosen)) ??
      rowOf(entry) ??
      host.querySelector(".cp-empty, .cp-list, .cp-table") ??
      host.firstElementChild
    );
  };

  // ---- one row
  const boxOf = (entry: RowEntry<T>): Described | undefined =>
    ticks?.box(entry.id, entry.item, textOf(asRows.title(entry.item)));
  /** How many columns the table has. */
  const wide = (): number =>
    (columns?.length ?? 0) + Number(options.acts !== undefined) + Number(ticks !== undefined);
  const fill = (el: HTMLElement, entry: Entry<T>): void => {
    if (isHead(entry)) {
      draw(el, headRow(entry, by?.head, table ? wide() : 0));
      return;
    }
    const drawing = { menu, slim, words, box: boxOf(entry) };
    if (!table) {
      draw(el, listRow(entry.item, asRows, options, drawing));
      return;
    }
    draw(el, ...tableRow(entry.item, columns ?? [], options, drawing));
    setAttr(el, "data-unread", options.fresh?.(entry.item) === true ? "" : null);
    setAttr(el, "data-kept", options.old?.(entry.item) === true ? "" : null);
  };
  const paint = (el: HTMLElement, entry: Entry<T>): void => {
    standsFor.set(el, entry);
    holding(
      () => {
        // One item the app cannot show must not take the others with it.
        safely(
          () => {
            fill(el, entry);
          },
          () => {
            draw(el, brokenRow(words.broken, table ? wide() : 0));
          },
        );
      },
      // An act that cannot be done any more stands in the menu, with why.
      () => el.querySelector("[popovertarget]") ?? el,
    );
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
  const stand = (next: readonly Entry<T>[]): void => {
    entries = next;
    byId = new Map(next.map((e) => [e.id, e]));
    ticks?.news();
  };
  const repaint = (): void => {
    for (const entry of entries) {
      const el = rowOf(entry);
      if (el !== undefined) {
        paint(el, entry);
      }
    }
  };
  /** Shows `next` in place of what stands. `anew` is another list, from its
   *  start. */
  const place = (next: readonly Entry<T>[], anew = false): void => {
    holding(() => {
      const had = body;
      waiting = undefined;
      stand(next);
      frame();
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
    }, nearest);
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
        // The first of several places what the last one brought.
        if (waiting === undefined) {
          return [];
        }
        const now = waiting.entries;
        const rows = changeOf(entries, now).added;
        place(now);
        return rows.flatMap((id) => body?.engine.rowOf(id) ?? []);
      },
      added.length - (before ?? 0),
    );
    // The offer says its count itself, but not when it counts none.
    if (before === undefined && added.length === 0 && isWaiting()) {
      announce(words.held(0));
    }
  };
  const isWaiting = (): boolean => waiting !== undefined;

  // ---- what stands round the rows
  const attach = (el: Element, ends: AbortSignal): void => {
    const rows = el as HTMLUListElement;
    watch.observe(rows, { childList: true });
    body = {
      engine: enhanceKeyedList(rows, { keys: entries.map((e) => e.id), row, signal: ends }),
      held: enhanceHeldList(rows, {
        words: { count: words.held, show: words.show },
        reading: () => changing || isMenuOpen(),
        signal: ends,
      }),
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
        h(
          "thead",
          null,
          tableHead(
            columns ?? [],
            options.acts === undefined ? undefined : words.actions,
            ticks?.head(),
          ),
        ),
        h("tbody", { use: attach }),
      ),
    );
  };
  /** What the notice or the empty list says, said again only when it is
   *  something else or a person has asked anew. */
  let heard = "";
  const hear = (text: string): void => {
    if (text !== heard && text !== "") {
      announce(text);
    }
    heard = text;
  };
  const notice = (text: string, tone: "danger" | "warning", retry?: () => void): Described =>
    h(
      "div",
      { key: "notice", class: "cp-notice", "data-tone": tone },
      h("span", {
        class: "cp-icon",
        "data-cp-icon": tone === "danger" ? "circle-x" : "triangle-alert",
        "aria-hidden": "true",
      }),
      h("div", { "data-part": "body" }, text),
      retry !== undefined &&
        h(
          "button",
          {
            class: "cp-button",
            type: "button",
            "data-size": "sm",
            on: {
              click: () => {
                heard = "";
                retry();
              },
            },
          },
          words.retry,
        ),
    );
  /** One page of further rows: the rows that are new, for the focus and the
   *  count. A failure `show` was told of is one here too, so the button
   *  offers another try. */
  const read = async (): Promise<LoadMorePage> => {
    const mine = turn;
    const before = new Set([...entries, ...(waiting?.entries ?? [])].map((e) => e.id));
    paging = mine;
    try {
      await options.more?.();
      if (mine === turn && shown.failed !== undefined) {
        throw new Error(shown.failed);
      }
    } finally {
      // The button goes only after the focus has left it.
      setTimeout(() => {
        if (paging === mine) {
          paging = undefined;
          if (!over()) {
            shell();
          }
        }
      });
    }
    // News that came along stands among the rows of before, a page after
    // them, unless groups take it apart.
    const added = entries.filter((e) => !isHead(e) && !before.has(e.id));
    const page = entries.slice(entries.findLastIndex((e) => before.has(e.id)) + 1);
    const items = by === undefined && page.length > 0 ? page : added;
    return {
      items: mine === turn ? items.flatMap((e) => rowOf(e) ?? []) : [],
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
            enhanceLoadMore(button as HTMLButtonElement, {
              signal: ends,
              load: read,
              words: {
                busy: words.loading,
                count: words.added,
                failed: words.pageFailed,
                retry: words.retry,
              },
            });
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
  /** The acts of the row `el` stands in, as they are now: none once it has
   *  gone. */
  const actsAt = (el: Element): readonly Act[] => {
    const at = el.closest("li, tr");
    const entry = byId.get((at === null ? undefined : standsFor.get(at)?.id) ?? "");
    return entry === undefined || isHead(entry) ? [] : (options.acts?.(entry.item) ?? []);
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
    }
  };
  const frame = (bones = false): void => {
    const { items, failed } = shown;
    const more = options.more !== undefined && (shown.more === true || paging === turn);
    const none = items !== undefined && !twice && !more && entries.length === 0;
    const stands = !twice && !none && (items !== undefined || bones);
    const empty = none && failed === undefined;
    const wrong = failed ?? (twice ? words.twice : undefined);
    draw(
      host,
      h(
        "div",
        { class: "cp-list-frame", on: { keydown: escape } },
        wrong !== undefined &&
          notice(
            wrong,
            stands ? "warning" : "danger",
            failed === undefined ? undefined : options.retry,
          ),
        ticks?.bar(),
        empty && h("div", { key: "empty", class: "cp-empty" }, describe(options.empty)),
        stands && rows(),
        stands && more && foot(),
        options.acts !== undefined && menuOf(menu, words.menu, actsAt),
      ),
    );
    hear(wrong ?? (empty ? textOf(options.empty) : ""));
  };
  const shell = (bones = false): void => {
    holding(() => {
      frame(bones);
    }, nearest);
  };

  // ---- another list
  /** The set that began last. */
  let begun: { readonly set: string | undefined } | undefined;
  const start = (): void => {
    turn += 1;
    measure();
    body?.held.discard();
    place(coming, true);
    if (begun !== undefined && begun.set !== shown.set && entries.length > 0) {
      announce(words.count(shown.total ?? shown.items?.length ?? 0), "polite", { from: host });
    }
    begun = { set: shown.set };
  };

  // ---- a first reading shows bones, but not when it is quick
  let bones: ReturnType<typeof skeletonTiming> | undefined;
  const wait = (): void => {
    heard = "";
    bones ??= skeletonTiming(
      () => {
        measure();
        body?.held.discard();
        waiting = undefined;
        shell(true);
        body?.engine.reset(Array.from({ length: FIRST_ROWS }, () => undefined));
      },
      { ...BONES, ...(signal !== undefined && { signal }) },
    );
  };
  /** Shows what has come by the time the bones may go. */
  const arrive = (): void => {
    bones = undefined;
    if (over()) {
      return;
    }
    if (shown.items === undefined) {
      wait();
    } else {
      start();
    }
  };

  let began = false;
  const show = (given: Shown<T>): void => {
    if (over()) {
      return;
    }
    const last = shown;
    const same = given.set === undefined || given.set === last.set;
    const next = given.failed !== undefined && same ? { ...last, ...given } : given;
    // Where the app's `key` or `by` throws, nothing has changed yet.
    const got = entriesOf(next.items ?? [], key, by);
    if (!began) {
      began = true;
      host.replaceChildren();
    }
    shown = next;
    coming = got.entries;
    twice = got.twice !== undefined;
    if (next.items === undefined) {
      if (next.failed === undefined) {
        wait();
      } else {
        bones?.cancel();
        bones = undefined;
        start();
      }
      return;
    }
    if (bones !== undefined) {
      bones.commit(arrive);
      return;
    }
    if (last.items === undefined || next.set !== last.set) {
      start();
      return;
    }
    if (paging === turn || body === undefined || twice) {
      body?.held.discard();
      place(coming);
      return;
    }
    // What stands shows its news at once, and what went wrong too; what would
    // move a row waits while a person reads.
    const { moves } = changeOf(entries, coming);
    body.held.patch(() => {
      stand(moves ? freshen(entries, coming) : coming);
      repaint();
    });
    shell();
    offer(coming);
  };

  const resized = (): void => {
    // Bones stay in the form they began in.
    if (bones !== undefined) {
      return;
    }
    const was = { table, slim };
    measure();
    if (table === was.table || body === undefined) {
      if (slim !== was.slim) {
        repaint();
      }
      return;
    }
    // Rows and a table are other elements: the focus goes to the same item.
    // An open menu gives it back to its row first.
    if (isMenuOpen()) {
      document.getElementById(menu)?.hidePopover();
    }
    const focused = document.activeElement;
    const from = focused?.closest("li, tr") ?? undefined;
    const id = from !== undefined && host.contains(from) ? standsFor.get(from)?.id : undefined;
    const pending = ".cp-list-pending button";
    const atOffer = focused !== null && focused === host.querySelector(pending);
    const later = waiting?.entries;
    body.held.discard();
    place(entries);
    const to = id === undefined ? undefined : body.engine.reveal(id, { scroll: false });
    if (to !== undefined) {
      focusOn(landing(to), { preventScroll: true });
    }
    if (later !== undefined) {
      changing = true;
      offer(later);
      changing = false;
      if (atOffer) {
        host.querySelector<HTMLElement>(pending)?.focus({ preventScroll: true });
      }
    }
  };
  // Drawing in the observer's own turn would resize what it observes.
  let asked = 0;
  const sizes = new ResizeObserver(() => {
    cancelAnimationFrame(asked);
    asked = requestAnimationFrame(resized);
  });
  sizes.observe(host);
  whenAborted(signal, () => {
    sizes.disconnect();
    cancelAnimationFrame(asked);
    bones?.cancel();
    release(host);
  });
  return { show };
}
