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
import { whenAborted } from "../../core/lifetime/lifetime.js";
import { shown as describe, type Thing } from "../../core/shown/shown.js";
import { setAttr, uid } from "../../core/tree/tree.js";
import { skeletonTiming } from "../../feedback/skeleton/skeleton.js";
import { enhanceHeldList, type HeldList } from "../held-list/held-list.js";
import { enhanceKeyedList, type KeyedList } from "../keyed-list/keyed-list.js";
import { installRowActions } from "../list-row/list-row.js";
import { focusOn, landing } from "../list-row/row.js";
import { enhanceLoadMore } from "../load-more/load-more.js";
import { menuOf } from "./acts.js";
import { changeOf, entriesOf, isHead, type Entry, type GroupBy } from "./model.js";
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

export type { Act } from "./acts.js";
export type { Column, RowParts, Show } from "./rows.js";
export type { StateThing, Thing, Tone } from "../../core/shown/shown.js";

export interface ListWords {
  /** The offer of what waits, for how many new rows. None is a change of the
   *  rows that are there. */
  readonly held?: (rows: number) => string;
  readonly more?: string;
  readonly retry?: string;
  readonly twice?: string;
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

const WORDS: Required<ListWords> = {
  held: (n) => (n === 0 ? "The list has changed" : n === 1 ? "1 new row" : `${String(n)} new rows`),
  more: "Show more",
  retry: "Try again",
  twice: "Two rows of this list have the same key, so it cannot be shown.",
};

const remPx = (): number =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** The rows' own element with what keeps them. */
interface Body {
  readonly engine: KeyedList;
  readonly held: HeldList;
}

/**
 * Draws a list into `host`. Nothing shows until `show` is called. Aborting
 * `signal` ends everything in it; what is drawn stays.
 */
export function list<T>(host: HTMLElement, options: ListOptions<T>): List<T> {
  const { signal, by, columns, key } = options;
  const words = { ...WORDS, ...options.words };
  const menu = uid("list-menu");
  const asRows = options.row ?? partsOf(columns ?? []);
  const rem = (): number => host.clientWidth / remPx();
  let table = columns !== undefined && rem() >= TABLE_REM;
  let slim = rem() < SLIM_REM;
  let shown: Shown<T> = {};
  let entries: readonly Entry<T>[] = [];
  let twice = false;
  let byId = new Map<string, Entry<T>>();
  let body: Body | undefined;
  let set: string | undefined;
  let reading = false; // a press on "Show more" is under way
  // The new rows the offer has counted already.
  let offered = new Set<string>();
  const standsFor = new WeakMap<Element, Entry<T>>();
  installRowActions(signal === undefined ? {} : { signal });

  // ---- one row
  const paint = (el: HTMLElement, entry: Entry<T>): void => {
    standsFor.set(el, entry);
    if (isHead(entry)) {
      const wide = table ? (columns?.length ?? 0) + (options.acts === undefined ? 0 : 1) : 0;
      draw(el, headRow(entry, by?.head, wide));
    } else if (table) {
      setAttr(el, "data-unread", options.fresh?.(entry.item) === true ? "" : null);
      setAttr(el, "data-kept", options.old?.(entry.item) === true ? "" : null);
      draw(el, ...tableRow(entry.item, columns ?? [], options, menu));
    } else {
      draw(el, listRow(entry.item, asRows, options, menu, slim));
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
  /** A row begins once it stands in the page, and ends when it has left for
   *  good: neither when it only moves nor while the engine keeps it pinned. */
  const watch = new MutationObserver((records) => {
    for (const el of new Set(records.flatMap((r) => [...r.addedNodes, ...r.removedNodes]))) {
      const id = standsFor.get(el as Element)?.id;
      if (el.isConnected) {
        begin(el as Element);
      } else if (id !== undefined && body?.engine.rowOf(id) !== el) {
        release(el as Element);
      }
    }
  });

  // ---- all rows
  const take = (): void => {
    const next = entriesOf(shown.items ?? [], key, by);
    entries = next.entries;
    twice = next.twice !== undefined;
    byId = new Map(entries.map((e) => [e.id, e]));
  };
  /** Draws the newest items into the rows that stand. */
  const repaint = (): void => {
    for (const entry of entries) {
      const el = body?.engine.rowOf(entry.id);
      if (el !== undefined) {
        paint(el, entry);
      }
    }
  };
  const place = (anew: boolean): void => {
    const ids = entries.map((e) => e.id);
    if (anew) {
      body?.engine.reset(ids);
    } else {
      body?.engine.update(ids);
    }
    repaint();
  };

  // ---- what stands round the rows
  const attach = (el: Element, ends: AbortSignal): void => {
    const rows = el as HTMLUListElement;
    body = {
      engine: enhanceKeyedList(rows, { keys: entries.map((e) => e.id), row, signal: ends }),
      held: enhanceHeldList(rows, { words: { count: words.held }, signal: ends }),
    };
    watch.observe(rows, { childList: true });
    begin(rows);
    for (const child of rows.children) {
      begin(child);
    }
    ends.addEventListener("abort", () => {
      body = undefined;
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
        h("thead", null, tableHead(columns ?? [], options.acts !== undefined)),
        h("tbody", { use: attach }),
      ),
    );
  };
  const notice = (text: string, tone: "danger" | "warning"): Described =>
    h(
      "div",
      { key: "notice", class: "cp-notice", "data-tone": tone, role: "status" },
      h("span", {
        class: "cp-icon",
        "data-cp-icon": tone === "danger" ? "circle-x" : "triangle-alert",
        "aria-hidden": "true",
      }),
      h("div", { "data-part": "body" }, text),
      options.retry !== undefined &&
        h(
          "button",
          { class: "cp-button", type: "button", "data-size": "sm", on: { click: options.retry } },
          words.retry,
        ),
    );
  const foot = (): Described =>
    h(
      "div",
      { key: "foot", class: "cp-list-foot" },
      h(
        "button",
        {
          class: "cp-button",
          type: "button",
          // The words stand as load-more wants them, so it moves none.
          use: (button, ends) => {
            enhanceLoadMore(button as HTMLButtonElement, {
              signal: ends,
              load: async () => {
                const before = new Set(entries.map((e) => e.id));
                reading = true;
                try {
                  await options.more?.();
                } finally {
                  // The button goes only after the focus has left it.
                  setTimeout(() => {
                    reading = false;
                    shell(false);
                  });
                }
                const added = entries.filter((e) => !before.has(e.id));
                return {
                  items: added.flatMap((e) => body?.engine.rowOf(e.id) ?? []),
                  more: shown.more === true,
                };
              },
            });
          },
        },
        h("span", { class: "cp-icon", "data-cp-icon": "spinner-arc", "data-part": "busy", "aria-hidden": "true" }),
        h("span", { class: "cp-roll" }, words.more),
      ),
    );
  const shell = (loading: boolean): void => {
    const { items, failed, more } = shown;
    const nothing = items?.length === 0;
    draw(
      host,
      h(
        "div",
        { class: "cp-list-frame" },
        twice && notice(words.twice, "danger"),
        failed !== undefined && notice(failed, items === undefined ? "danger" : "warning"),
        nothing && failed === undefined && h("div", { key: "empty", class: "cp-empty" }, describe(options.empty)),
        !twice && !nothing && (items !== undefined || loading) && rows(),
        (more === true || reading) && options.more !== undefined && foot(),
        options.acts !== undefined &&
          menuOf(menu, (opener) => {
            const el = opener.closest("li, tr");
            const entry = el === null ? undefined : standsFor.get(el);
            return entry === undefined || isHead(entry) ? [] : (options.acts?.(entry.item) ?? []);
          }),
      ),
    );
  };

  // ---- the first reading shows bones, but not for one that is quick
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

  const now = (anew: boolean): void => {
    const had = body;
    offered = new Set();
    take();
    shell(false);
    // A body made just now has drawn the entries already.
    if (had !== undefined && had === body) {
      place(anew);
    }
  };

  const show = (next: Shown<T>): void => {
    if (signal?.aborted === true) {
      return;
    }
    const last = shown;
    shown = next;
    if (next.items === undefined) {
      if (next.failed === undefined) {
        wait();
      } else {
        bones?.cancel();
        bones = undefined;
        shell(false);
      }
      return;
    }
    if (last.items === undefined || bones !== undefined) {
      const timing = bones;
      bones = undefined;
      set = next.set;
      if (timing === undefined) {
        now(true);
      } else {
        timing.commit(() => {
          now(true);
        });
      }
      return;
    }
    if (next.set !== set) {
      set = next.set;
      body?.held.discard();
      now(true);
      return;
    }
    const coming = entriesOf(next.items, key, by).entries;
    const { added, moves } = changeOf(entries, coming);
    const go = (): Iterable<Element> => {
      now(false);
      return added.flatMap((id) => body?.engine.rowOf(id) ?? []);
    };
    if (body === undefined || !moves || reading) {
      go();
      return;
    }
    // The rows that are there show their news at once; what would move them
    // waits while a person is reading the list.
    const fresh = new Map(coming.map((e) => [e.id, e]));
    body.held.patch(() => {
      entries = entries.map((e) => fresh.get(e.id) ?? e);
      byId = new Map(entries.map((e) => [e.id, e]));
      repaint();
      return undefined;
    });
    const news = added.filter((id) => !offered.has(id));
    offered = new Set([...offered, ...news]);
    if (body.held.held === 0 || news.length > 0) {
      body.held.change(go, news.length);
    }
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
    const from = document.activeElement?.closest("li, tr") ?? undefined;
    const id = from !== undefined && host.contains(from) ? standsFor.get(from)?.id : undefined;
    body?.held.discard();
    take();
    shell(false);
    const to = id === undefined ? undefined : body?.engine.reveal(id, { scroll: false });
    if (to !== undefined) {
      focusOn(landing(to), { preventScroll: true });
    }
  };
  // Drawing in the observer's own turn would resize what it observes.
  let turn = 0;
  const sizes = new ResizeObserver(() => {
    cancelAnimationFrame(turn);
    turn = requestAnimationFrame(resized);
  });
  sizes.observe(host);
  whenAborted(signal, () => {
    sizes.disconnect();
    cancelAnimationFrame(turn);
    bones?.cancel();
    release(host);
  });
  return { show };
}
