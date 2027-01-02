/**
 * list.ts — the one list. It takes items and says how each is shown, and it
 * draws itself: as rows or as a table, in groups, with what can be done with a
 * row, while it loads, when it is empty and when a reading fails.
 *
 * News for the list a person is reading waits behind an offer, a row keeps its
 * element and the focus, and a long list draws only the rows in view.
 * @module
 */

import { begin, draw, h, release, type Described, type Use } from "../../core/draw/draw.js";
import { instances, whenAborted } from "../../core/lifetime/lifetime.js";
import { localeOf } from "../../core/locale/locale.js";
import { safely } from "../../core/safely/safely.js";
import { shown as describe, marked, textOf } from "../../core/shown/shown.js";
import { setAttr, uid } from "../../core/tree/tree.js";
import { announce } from "../../feedback/announce/announce.js";
import { skeletonTiming } from "../../feedback/skeleton/skeleton.js";
import { enhanceHeldList, type HeldList } from "../held-list/held-list.js";
import { enhanceKeyedList, type KeyedList } from "../keyed-list/keyed-list.js";
import { installRowActions } from "../list-row/list-row.js";
import { focusOn, landing } from "../list-row/row.js";
import { enhanceLoadMore, type LoadMorePage } from "../load-more/load-more.js";
import { guardLeaving } from "../../forms/form/leaving.js";
import { busyOf, menuOf, type Act, type Busy } from "./acts.js";
import { foot, notice, orderMenu, pagerOf, rangeOf, reach, termsOf } from "./around.js";
import { editsOf } from "./edits.js";
import {
  changeOf,
  entriesOf,
  freshen,
  isHead,
  rowId,
  treeOf,
  type Entry,
  type RowEntry,
} from "./model.js";
import type { List, ListOptions, Shown } from "./options.js";
import { ordersOf } from "./orders.js";
import { panesOf } from "./panes.js";
import {
  brokenRow,
  headRow,
  listRow,
  partsOf,
  rowFields,
  tableHead,
  tableRow,
  type FieldOf,
  type Fold,
} from "./rows.js";
import { ticksOf } from "./ticks.js";
import { wordsOf } from "./words.js";

export type { Act } from "./acts.js";
export type { Term } from "./around.js";
export type { Change, FieldValue, Refusal, RowField } from "./edits.js";
export type { SortValue } from "./model.js";
export type { List, ListOptions, Shown } from "./options.js";
export type { Order } from "./orders.js";
export type { Unfold } from "./panes.js";
export type { ManyAct } from "./ticks.js";
export type { Column, RowParts, Show } from "./rows.js";
export type { ListWords, TickWords } from "./words.js";
export { textOf } from "../../core/shown/shown.js";
export type {
  CodeThing,
  IconThing,
  LinkThing,
  StateThing,
  Thing,
  TimeThing,
  Tone,
} from "../../core/shown/shown.js";

/** How long a first reading shows nothing, and then at least its bones, in ms. */
const BONES = { showDelayMs: 200, minVisibleMs: 400 };
/** Under this width of the list, in rem, a table is drawn as rows. */
const TABLE_REM = 44;
/** Under this one, in rem, a row's states stand under its words. */
const SLIM_REM = 30;
const FIRST_ROWS = 5;

const remPx = (): number =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** What is open in a row stands under this and the row's own key. */
const OPENED = "open ";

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
  const { by, columns, key, parent, open = new Set<string>() } = options;
  if (parent !== undefined && [by, columns, options.unfold].some((other) => other !== undefined)) {
    throw new TypeError("list: a tree has no `by`, `columns` or `unfold`");
  }
  const signal = lists.replace(host, options.signal) ?? options.signal;
  const over = (): boolean => signal?.aborted === true;
  const words = wordsOf(options.words);
  const menu = uid("list-menu");
  const fields = options.save === undefined ? [] : (columns ?? []).filter(({ field }) => field);
  const asRows = options.row ?? partsOf(columns ?? [], (column) => fields.includes(column));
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
  /** Bones stand in place of rows. */
  let boned = false;
  let body: Body | undefined;
  /** The place of the term taken away last, and those whose going the app has
   *  not shown yet. */
  let taken = 0;
  let going: readonly string[] = [];
  /** Grows with each set of rows asked for, so what was begun for an earlier
   *  one is known. */
  let turn = 0;
  /** The turn whose further rows are being read. */
  let paging: number | undefined;
  /** How often something was shown, so a page knows whether it is the newest. */
  let shows = 0;
  /** What waits is carried over, whoever reads the list. */
  let changing = false;
  const standsFor = new WeakMap<Element, Entry<T>>();
  installRowActions(signal === undefined ? {} : { signal });
  /** The items in the page, by their entries. */
  const standing = (): Map<string, T> =>
    new Map(entries.flatMap((e) => (isHead(e) ? [] : [[e.id, e.item] as const])));
  const redraw = (): void => {
    if (!over()) {
      repaint();
      shell();
    }
  };
  /** The rows a person does something with, until it is done and the list was
   *  shown again. What it takes away goes at once, also while they read. */
  const acted = new Map<string, { isDone: boolean }>();
  /** The rows that went by that. One that a person takes back comes at once. */
  const took = new Set<string>();
  /** Runs `work` on the rows of these ids. Whether it was done. */
  const acting = async (ids: readonly string[], work: () => Promise<unknown>): Promise<boolean> => {
    const mine = { isDone: false };
    for (const id of ids) {
      acted.set(id, mine);
    }
    try {
      mine.isDone = (await work()) !== false;
    } finally {
      for (const id of mine.isDone ? [] : ids) {
        if (acted.get(id) === mine) {
          acted.delete(id);
        }
      }
    }
    return mine.isDone;
  };
  const runs = busyOf(signal);
  const busy: Busy = (button, work) => {
    const row = button.closest("li, tr");
    const id = row === null ? undefined : standsFor.get(row)?.id;
    runs(button, () => acting(id === undefined ? [] : [id], work));
  };
  const ticks =
    options.many === undefined || options.many.length === 0
      ? undefined
      : ticksOf<T>(options.many, words.ticks, {
          items: standing,
          total: () => shown.total ?? shown.items?.length ?? 0,
          changed: redraw,
          state: (text) => {
            if (!over()) {
              announce(text, "polite", { from: host });
            }
          },
          unclear: words.unclear,
          busy,
          acting,
        });
  const panes = options.unfold === undefined ? undefined : panesOf(options.unfold, words.broken);
  const edits =
    options.save === undefined
      ? undefined
      : editsOf<T>({
          fields: fields.flatMap(({ head, field }) =>
            field === undefined ? [] : [{ head, field }],
          ),
          save: options.save,
          each: options.each === true,
          key,
          name: (item) => textOf(marked(asRows.title(item))),
          items: () => standing().values(),
          changed: () => {
            redraw();
            leaving?.changed();
          },
          tell: (text) => {
            if (!over()) {
              announce(text);
            }
          },
          words,
          busy,
          id: menu,
        });
  // Another order or another search keeps the changes, so only another page
  // would lose them.
  const leaving =
    edits &&
    guardLeaving(host, {
      waiting: () => edits.waiting(),
      drop: () => {
        edits.discard();
      },
      within: (to) => to.origin === location.origin && to.pathname === location.pathname,
      ...(signal !== undefined && { signal }),
    });
  const fieldOf: FieldOf<T> | undefined =
    edits && (({ field, head }, item) => field && edits.field(field, head, item));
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
    if (!inside) {
      return;
    }
    // One that is closed now loses it a moment later.
    const shut = was.matches(":disabled");
    if (!shut && host.contains(document.activeElement)) {
      return;
    }
    if (!shut && host.contains(was)) {
      // It was moved with what is open in a row.
      (was as HTMLElement).focus({ preventScroll: true });
      return;
    }
    const next = to(was);
    if (next !== null && next !== undefined) {
      focusOn(landing(next), { preventScroll: true });
    }
  };
  /** Where the focus goes from a part round the rows that has gone. */
  const nearest = (was: Element): Element | null | undefined => {
    if (was.closest(".cp-active-filters, .cp-token") !== null) {
      const left = [...host.querySelectorAll(".cp-active-filters > .cp-token")];
      const next = left[taken] ?? left.at(-1);
      if (next !== undefined) {
        return next;
      }
    }
    // The button for the whole set goes once it is pressed; its bar stays.
    const clear = host.querySelector(".cp-batchbar > [data-part=clear]");
    if (was.matches("[data-part=every]") && clear !== null) {
      return clear;
    }
    const drawn = entries.filter((e) => !isHead(e) && rowOf(e) !== undefined);
    const chosen =
      was.closest(".cp-batchbar") !== null
        ? ticks?.last()
        : was.closest(".cp-savebar") !== null
          ? rowId(edits?.last() ?? "")
          : undefined;
    const entry = was.closest(".cp-list-foot") === null ? drawn[0] : drawn.at(-1);
    return (
      (chosen === undefined ? undefined : body?.engine.rowOf(chosen)) ??
      rowOf(entry) ??
      host.querySelector(".cp-empty, .cp-list, .cp-table") ??
      host.firstElementChild
    );
  };

  // ---- one row
  /** How many columns the table has. */
  const wide = (): number =>
    (columns?.length ?? 0) +
    [options.acts, ticks, panes].filter((part) => part !== undefined).length;
  const foldOf = (entry: RowEntry<T>, name: string): Fold | null | undefined => {
    if (entry.branch !== undefined) {
      const { has, open: isOpen } = entry.branch;
      return has
        ? {
            name: words.under(name),
            open: isOpen,
            toggle: () => {
              turnBranch(key(entry.item));
            },
          }
        : null;
    }
    if (panes === undefined) {
      return undefined;
    }
    return panes.has(entry.item)
      ? {
          name: words.open(name),
          id: paneId(entry.id),
          open: panes.isOpen(entry.id),
          toggle: () => {
            turnRow(entry.id);
          },
        }
      : null;
  };
  const fill = (el: HTMLElement, entry: Entry<T>): void => {
    if (isHead(entry)) {
      const words = by?.head?.(entry.head, entry.items, (item) => edits?.now(item) ?? {});
      draw(el, headRow(words ?? entry.head, table ? wide() : 0, by?.level));
      return;
    }
    const name = textOf(marked(asRows.title(entry.item)));
    const fold = foldOf(entry, name);
    const drawing = {
      menu,
      slim,
      words,
      busy,
      name,
      box: ticks?.box(entry.id, entry.item, name),
      fold,
    };
    if (!table) {
      const { branch } = entry;
      setAttr(el, "aria-level", branch === undefined ? null : String(branch.level));
      el.style.setProperty("--cp-list-level", String(branch?.level ?? 1));
      const detail = fold?.open === true && fold.id !== undefined;
      draw(
        el,
        listRow(entry.item, asRows, options, drawing),
        fieldOf !== undefined && fields.length > 0 && rowFields(entry.item, fields, fieldOf),
        detail && h("div", { key: "detail", "data-part": "detail", id: fold.id }),
      );
      if (detail && el.lastElementChild !== null) {
        panes?.put(entry.id, el.lastElementChild);
      }
      return;
    }
    draw(el, ...tableRow(entry.item, columns ?? [], options, drawing, fieldOf));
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
  /** A table's row for what is open in the row before it. */
  const paneRow = (entry: Entry<T>): HTMLElement => {
    const el = document.createElement("tr");
    // The boxes' column stays empty, so what opens stands under the words.
    if (ticks !== undefined) {
      el.insertCell();
    }
    const slot = el.insertCell();
    slot.colSpan = wide() - Number(ticks !== undefined);
    el.id = paneId(entry.id);
    el.dataset["part"] = "detail";
    standsFor.set(el, entry);
    panes?.put(entry.id, slot);
    return el;
  };
  const row = (id: string): HTMLElement => {
    const opened = byId.get(id.slice(OPENED.length));
    if (id.startsWith(OPENED) && opened !== undefined) {
      return paneRow(opened);
    }
    const el = document.createElement(table ? "tr" : "li");
    const entry = byId.get(id);
    if (entry !== undefined) {
      paint(el, entry);
    }
    return el;
  };
  const paneId = (id: string): string => `${menu}-${id}`.replaceAll(/\s+/gu, "_");
  /** The rows' keys for the engine. In a table what is open is a row too. */
  const ids = (): string[] =>
    entries.flatMap(({ id }) =>
      table && panes?.isOpen(id) === true ? [id, `${OPENED}${id}`] : [id],
    );
  /** Shows what is under a row of a tree, or puts it away. */
  const turnBranch = (branch: string): void => {
    if (!open.delete(branch)) {
      open.add(branch);
    }
    arrangeAnew();
  };
  /** Opens a row or closes it, and the others glide. */
  const turnRow = (id: string): void => {
    const entry = byId.get(id);
    if (entry === undefined || isHead(entry)) {
      return;
    }
    panes?.toggle(id);
    body?.held.patch(() => {
      const el = rowOf(entry);
      if (el !== undefined) {
        paint(el, entry);
      }
      if (table) {
        body?.engine.update(ids());
      }
    });
    panes?.fill(id, entry.item);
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
    edits?.news();
    leaving?.changed();
    // Only rows that came can say that one is gone.
    if (shown.items !== undefined) {
      panes?.news(standing());
    }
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
      if (next === coming) {
        standsNow();
      }
      stand(next);
      frame();
      // A body made just now has drawn them already.
      if (had !== undefined && had === body) {
        if (anew) {
          had.engine.reset(ids());
        } else {
          had.engine.update(ids());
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
  /** Shows `next` at once and holds `later` back as before. */
  const carry = (next: readonly Entry<T>[], later: readonly Entry<T>[] | undefined): void => {
    const show = (): HTMLElement | null => host.querySelector(".cp-list-pending button");
    const focused = document.activeElement;
    const atOffer = focused !== null && focused === show();
    body?.held.discard();
    place(next);
    if (later !== undefined) {
      changing = true;
      offer(later);
      changing = false;
      if (atOffer) {
        show()?.focus({ preventScroll: true });
      }
    }
  };

  // ---- what stands round the rows
  const attach = (el: Element, ends: AbortSignal): void => {
    const rows = el as HTMLUListElement;
    watch.observe(rows, { childList: true });
    body = {
      engine: enhanceKeyedList(rows, { keys: ids(), row, signal: ends }),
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
            (column) => orders.head(column),
            { box: ticks?.head(), fold: panes === undefined ? undefined : words.details },
            options.acts === undefined ? undefined : words.actions,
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
  /** The rows of now with what a page adds to those of its beginning, `from`:
   *  news that came while it was read is newer than what it says of them. */
  const joined = (from: readonly T[] = [], page: readonly T[] = []): readonly T[] => {
    const now = shown.items ?? [];
    const known = new Set([...from, ...now].map(key));
    return [...now, ...page.filter((item) => !known.has(key(item)))];
  };
  /** One page of further rows: those that are new, for the focus and the
   *  count. A failure it tells of is one here too, so the button offers
   *  another try. */
  const read = async (ends: AbortSignal): Promise<LoadMorePage> => {
    const mine = turn;
    const from = shown.items;
    const told = shows;
    paging = mine;
    try {
      const page = await options.more?.(ends);
      if (page === undefined || mine !== turn || ends.aborted) {
        return { items: [], more: true };
      }
      // News since then is newer than what the page says of anything else.
      const next: Shown<T> =
        shows === told
          ? page
          : {
              items: joined(from, page.items),
              ...(page.more !== undefined && { more: page.more }),
              ...(page.failed !== undefined && { failed: page.failed }),
            };
      const known = new Set(shown.items?.map(key));
      take(next, true);
      if (next.failed !== undefined) {
        throw new Error(next.failed);
      }
      // The page follows the rows of before in what came, whatever the order
      // and the groups make of it. What came among those is news.
      const items = shown.items ?? [];
      const fresh = items.slice(items.findLastIndex((item) => known.has(key(item))) + 1);
      const ids = new Set(fresh.map((item) => rowId(key(item))));
      return {
        items: entries.flatMap((e) => (ids.has(e.id) ? (rowOf(e) ?? []) : [])),
        more: shown.more === true,
      };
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
  };
  const wire: Use = (button, ends) => {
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
  };

  // ---- one page at a time
  /** What the rows that stand came with. That of news waits with their rows. */
  let stood: Pick<Shown<T>, "set" | "page" | "total"> | undefined;
  const standsNow = (): void => {
    const { set, page, total } = shown;
    stood = {
      ...(set !== undefined && { set }),
      ...(page !== undefined && { page }),
      ...(total !== undefined && { total }),
    };
  };
  const range = (): string =>
    rangeOf(stood?.page?.first ?? 0, entries.filter((e) => !isHead(e)).length, stood?.total, words);
  /** The side a person has asked for. */
  let turning: { readonly to: "before" | "after" } | undefined;
  const turnTo = (to: "before" | "after"): void => {
    const next = stood?.page?.[to];
    if (next === undefined || options.turn === undefined) {
      return;
    }
    const mine = { to };
    const ends = (): void => {
      if (turning === mine && !over()) {
        turning = undefined;
        shell();
      }
    };
    turning = mine;
    shell();
    options.turn(next).then(
      (isComing) => {
        if (!isComing) {
          ends();
        }
      },
      (error: unknown) => {
        ends();
        reportError(error);
      },
    );
  };
  /** Another page stands there: whoever has asked for it reads it from its top. */
  const tellPage = (isAsked: boolean): void => {
    if (isAsked) {
      if (host.getBoundingClientRect().top < 0) {
        host.scrollIntoView({ block: "start" });
      }
      const row = rowOf(entries.find((e) => !isHead(e)));
      if (row !== undefined) {
        focusOn(landing(row));
      }
    }
    if (entries.length > 0) {
      announce(range(), "polite", { from: host });
    }
  };

  // ---- the order and the terms
  const tellOrder = (): void => {
    announce(orders.said(), "polite", { from: host });
  };
  const orders = ordersOf(columns ?? [], {
    ask: options.order,
    changed: () => {
      arrangeAnew();
      if (bones === undefined) {
        tellOrder();
      }
    },
    lang: () => localeOf(host),
    words,
  });
  const arrange = (items: readonly T[]): ReturnType<typeof entriesOf<T>> => {
    const got = entriesOf(orders.sort(items), key, by);
    return parent === undefined || got.twice !== undefined
      ? got
      : { entries: treeOf(items, key, parent, open) };
  };
  /** Shows the items there are as they are to stand now. */
  const arrangeAnew = (): void => {
    coming = arrange(shown.items ?? []).entries;
    // While bones stand, the rows that come are the first to stand so.
    if (bones === undefined) {
      body?.held.discard();
      place(coming);
    }
  };
  /** Whether the server's order is another one since the last list began. */
  let turned = false;
  const remove = (names: readonly string[]): void => {
    const all = (shown.terms ?? []).map(({ name }) => name);
    taken = Math.max(0, all.indexOf(names[0] ?? ""));
    going = [...going, ...names];
    options.terms?.(all.filter((name) => !going.includes(name)));
  };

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
      // Not for a list in an open row.
      (event.target as Element).closest(".cp-list-frame") === event.currentTarget &&
      ticks !== undefined &&
      ticks.any() &&
      document.querySelector(OPEN) === null
    ) {
      event.preventDefault();
      ticks.clear();
    }
  };
  const frame = (): void => {
    const { items, failed } = shown;
    const more = options.more !== undefined && (shown.more === true || paging === turn);
    const none = items !== undefined && !twice && !more && entries.length === 0;
    // While nothing has come, the rows of before stand, or bones.
    const stands =
      items === undefined ? failed === undefined && (boned || body !== undefined) : !twice && !none;
    const saving = edits?.bar();
    const empty = none && failed === undefined;
    const { terms = [] } = shown;
    const count = entries.filter((e) => !isHead(e)).length;
    const again =
      options.retry === undefined
        ? undefined
        : (): void => {
            heard = "";
            options.retry?.();
          };
    const wrong = failed ?? (twice ? words.twice : undefined);
    draw(
      host,
      h(
        "div",
        { class: "cp-list-frame", "data-edited": saving != null, on: { keydown: escape } },
        wrong !== undefined &&
          notice(
            wrong,
            stands ? "warning" : "danger",
            failed === undefined ? undefined : again,
            words,
          ),
        terms.length > 0 && termsOf(terms, options.terms === undefined ? undefined : remove, words),
        !table && stands && orders.choices.length > 0 && orderMenu(orders, words),
        ticks?.bar(),
        empty && h("div", { key: "empty", class: "cp-empty" }, describe(options.empty)),
        stands && rows(),
        stands && more && foot(String(turn), wire, words),
        stands && more && shown.total !== undefined && reach(count, shown.total, words),
        stands &&
          !boned &&
          options.turn !== undefined &&
          stood?.page !== undefined &&
          (stood.page.before ?? stood.page.after) !== undefined &&
          pagerOf(stood.page, range(), turning?.to, turnTo, words),
        // After the foot, which finds the rows right before it.
        saving,
        options.acts !== undefined && menuOf(menu, words.menu, actsAt, busy),
      ),
    );
    hear(wrong ?? (empty ? textOf(options.empty) : ""));
  };
  const shell = (): void => {
    holding(frame, nearest);
  };

  // ---- another list
  const start = (): void => {
    boned = false;
    turn += 1;
    const last = stood;
    const isTurned = last?.set === shown.set && last?.page?.at !== shown.page?.at;
    const { activeElement: focused } = document;
    const isAsked =
      turning !== undefined &&
      (focused === document.body || host.querySelector(".cp-pager")?.contains(focused) === true);
    turning = undefined;
    measure();
    body?.held.discard();
    place(coming, true);
    if (last !== undefined && isTurned) {
      tellPage(isAsked);
    } else if (last !== undefined && turned) {
      tellOrder();
    } else if (last !== undefined && last.set !== shown.set && entries.length > 0) {
      announce(words.count(shown.total ?? shown.items?.length ?? 0), "polite", { from: host });
    }
    turned = false;
  };

  // ---- a first reading shows bones, but not when it is quick
  let bones: ReturnType<typeof skeletonTiming> | undefined;
  const wait = (): void => {
    bones ??= skeletonTiming(
      () => {
        measure();
        body?.held.discard();
        waiting = undefined;
        // What is chosen in them would be of the last set. What is open in a
        // row waits for the rows that come: its own may be among them.
        entries = [];
        byId = new Map();
        boned = true;
        shell();
        body?.engine.reset(Array.from({ length: FIRST_ROWS }, () => undefined));
      },
      { ...BONES, ...(signal !== undefined && { signal }) },
    );
  };
  /** Shows what has come by the time the bones may go. They stay where the
   *  app has begun another reading since. */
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

  /** The rows that stand and come no more since a person has done something
   *  with them, each with those under it in a tree. What is done and was read
   *  since then is forgotten. */
  const takenAway = (): ReadonlySet<string> => {
    const there = new Set(coming.map((e) => e.id));
    const gone = new Set<string>();
    let under = Infinity;
    for (const entry of entries) {
      const level = isHead(entry) ? 1 : (entry.branch?.level ?? 1);
      const isUnder = level > under;
      if (!there.has(entry.id) && (isUnder || acted.has(entry.id))) {
        gone.add(entry.id);
      }
      if (!isUnder) {
        under = gone.has(entry.id) ? level : Infinity;
      }
    }
    for (const [id, { isDone }] of acted) {
      if (isDone || gone.has(id)) {
        acted.delete(id);
      }
    }
    for (const id of gone) {
      took.add(id);
    }
    return gone;
  };

  let began = false;
  /** Shows `given`. A `page` a person has asked for waits for nobody. */
  const take = (given: Shown<T>, page: boolean): void => {
    shows += 1;
    const last = shown;
    const same = given.set === undefined || given.set === last.set;
    // A failure and a page leave the rest as it was.
    const { failed: before, ...rest } = last;
    const next: Shown<T> =
      (given.failed !== undefined && same) || page
        ? { ...rest, ...(given.failed === undefined && { more: false }), ...given }
        : given;
    const isMoved = next.set !== last.set || next.page?.at !== last.page?.at;
    if (given.failed !== undefined) {
      turning = undefined;
    }
    // Where the app's `key` or `by` throws, nothing has changed yet.
    turned = orders.news(next.order) || turned;
    const got = arrange(next.items ?? []);
    if (!began) {
      began = true;
      host.replaceChildren();
    }
    shown = next;
    coming = got.entries;
    twice = got.twice !== undefined;
    const gone = page || given.items === undefined ? new Set<string>() : takenAway();
    going = going.filter((name) => next.terms?.some((term) => term.name === name));
    if (isMoved) {
      acted.clear();
      took.clear();
      turn += 1;
    }
    if (next.set !== last.set) {
      ticks?.another();
    }
    if (next.items === undefined) {
      if (next.failed === undefined) {
        wait();
        shell();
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
    if (last.items === undefined || isMoved || turned) {
      start();
      return;
    }
    if (page && waiting !== undefined && body !== undefined && !twice) {
      // The page comes in, and what waits goes on waiting.
      const held = new Set(waiting.entries.map((e) => e.id));
      const added = next.items.filter((item) => {
        const id = rowId(key(item));
        return !held.has(id) && !byId.has(id);
      });
      carry(arrange([...standing().values(), ...added]).entries, coming);
      return;
    }
    if (page || body === undefined || twice) {
      body?.held.discard();
      place(coming);
      return;
    }
    if (gone.size > 0) {
      const left = freshen(
        entries.filter((e) => !gone.has(e.id)),
        coming,
      ).filter((e) => !isHead(e) || e.items.length > 0);
      // Without a row nobody reads the list, and nothing has to wait.
      if (left.length === 0) {
        carry(coming, undefined);
      } else {
        carry(left, coming);
      }
      return;
    }
    const back = coming.filter(({ id }) => took.has(id) && !byId.has(id));
    if (back.length > 0) {
      for (const { id } of back) {
        took.delete(id);
      }
      carry(coming, undefined);
      return;
    }
    // What stands shows its news at once, and what went wrong too; what would
    // move a row waits while a person reads.
    const { moves } = changeOf(entries, coming);
    if (!moves) {
      standsNow();
    }
    body.held.patch(() => {
      stand(moves ? freshen(entries, coming) : coming);
      repaint();
      if (table && panes !== undefined) {
        // What was open may have nothing to show any more.
        body?.engine.update(ids());
      }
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
    carry(entries, waiting?.entries);
    const to = id === undefined ? undefined : body.engine.reveal(id, { scroll: false });
    if (to !== undefined && document.activeElement !== focused) {
      focusOn(landing(to), { preventScroll: true });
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
    panes?.end();
    release(host);
  });
  return {
    show: (given) => {
      if (!over()) {
        take(given, false);
      }
    },
  };
}
