/**
 * held-list.ts — `enhanceHeldList()` keeps a list's rows still while the
 * reader is in it (WCAG 3.2.2). In hold mode a change waits behind an
 * offer, "3 newer rows · Show", whose Show puts the rows in and focuses the
 * first; in insert mode a change goes in at once, rows the reader is away
 * from are counted until seen, and the reader's row stays where it is.
 * @module
 */

import { toggleId } from "../../core/aria-list/aria-list.js";
import { flipRows, leave } from "../../core/flip-rows/flip-rows.js";
import { instances, reducedMotion, until, whenAborted } from "../../core/lifetime/lifetime.js";
import { announce } from "../../feedback/announce/announce.js";
import { focusOn, landing } from "../list-row/row.js";
import { coveredEnd, endUnseen, scrollerOf, seenOf, viewOf } from "../../core/scroller/scroller.js";
import { safely } from "../../core/safely/safely.js";
import { uid } from "../../core/tree/tree.js";
import { isHTML, isTag, windowOf } from "../../core/realm/realm.js";

export interface HeldListWords {
  /** The offer's count of `n` rows. Default "1 newer row", "3 newer
   *  rows". */
  readonly count?: (n: number) => string;
  /** The line's button. Default "Show". */
  readonly show?: string;
}

export interface HeldListOptions {
  /** Where the list's new rows go: its start (default), as in a log newest
   *  first, or its end, as in a log oldest first. */
  readonly edge?: "start" | "end";
  /** `"hold"` keeps a change behind the offer while the reader is in the
   *  list, until Show; `"insert"` puts it in at once, following the edge
   *  when the reader is within 2rem of it in the scroller's view and
   *  counting it otherwise. Default `"hold"` at the start edge, `"insert"`
   *  at the end. */
  readonly arrive?: "hold" | "insert";
  /** The element the offer line goes before at the start edge, and after
   *  at the end. Default: the list; for a tbody, the `.cp-panel` its table
   *  opens, else the table. */
  readonly beside?: Element;
  readonly words?: HeldListWords;
  /** What else counts as the reader being in the list, such as a row's menu
   *  that is open outside it. */
  readonly reading?: () => boolean;
  /** How long the count stays the same before it is said, in ms. Default
   *  500. */
  readonly settle?: number;
  /** Drops what is held or counted, removes the line, and
   *  removes the listeners and every tabindex the module gave; focus on the
   *  offer moves as Show's would. A later change runs at once, uncounted. */
  readonly signal?: AbortSignal;
}

/** A change to the list. `leave` fades a row the reader sees out before
 *  removing it, as a keyed list's own leaving rows do, and removes one out
 *  of view at once. */
export type HeldListApply = (leave: (row: Element) => void) => Iterable<Element> | undefined;

export interface HeldList {
  /**
   * A change that adds, removes or moves rows. In hold mode it runs now
   * when the reader is not in the list and nothing is held, else waits
   * behind the offer, which counts `rows` more (default 1). In insert mode
   * it runs now, and the rows it placed that the reader does not see are
   * counted. `apply` may return the rows it placed; else the new children
   * are taken.
   */
  change(apply: HeldListApply, rows?: number): void;
  /** Runs `apply` now, whatever is held: a change to rows already in the
   *  list, such as a row's own fields, never counted, with the reader's
   *  row kept where it is. */
  patch(apply: (leave: (row: Element) => void) => void): void;
  /** Does what Show does, and leaves focus where it is. */
  show(): void;
  /** In hold mode the rows waiting behind the offer; in insert mode the
   *  rows counted and not yet seen. */
  readonly held: number;
  /** Drops what is held or counted and the offer, such as before the app
   *  replaces the list whole. */
  discard(): void;
}

const record = instances();

const defaultCount = (n: number): string => (n === 1 ? "1 newer row" : `${String(n)} newer rows`);

/** How near its new-rows edge a reader is still at it, in rem. */
const EDGE_REM = 2;

const inPageOrder = (a: Node, b: Node): number =>
  a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;

const marginEnd = (el: Element): number =>
  Number.parseFloat(getComputedStyle(el).scrollMarginBlockEnd) || 0;

const remPx = (el: Element): number =>
  Number.parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16;

/** A row Show may focus: never a group heading item, a since line, the
 *  foot or a leaving row. */
const isRow = (el: Element): boolean =>
  !el.hasAttribute("data-cp-leaving") &&
  !el.matches(".cp-since, .cp-list-foot, li:has(> .cp-list-heading), [aria-hidden='true']");

/**
 * Keeps `list`, a `.cp-list` of `li` rows or a `.cp-table`'s `tbody`, still
 * while the reader is in it. In hold mode the reader is in it while focus
 * or the pointer is in the list or the view has scrolled past its start,
 * and once one change is held every later one waits behind it, in order,
 * until Show or `discard()`. A second call on the same list replaces the
 * first.
 */
export function enhanceHeldList(
  list: HTMLUListElement | HTMLOListElement | HTMLTableSectionElement,
  options: HeldListOptions = {},
): HeldList {
  const { settle = 500 } = options;
  // Null only for a signal that has already aborted, which installs nothing.
  const signal = record.replace(list, options.signal) ?? options.signal;
  const atEnd = options.edge === "end";
  const insert = (options.arrive ?? (atEnd ? "insert" : "hold")) === "insert";
  const own = options.words?.count ?? defaultCount;
  // Run from the settle timer and the scroll listeners, where a throw would
  // leave the offer's words behind its count.
  const count = (n: number): string =>
    safely(
      () => own(n),
      () => defaultCount(n),
    );
  const region = isTag(list, "thead", "tbody", "tfoot") ? (list.closest("table") ?? list) : list;
  // The line sits right above the table's frame: its panel when the table
  // opens it, else the table, below a heading or toolbar the panel holds.
  const panel = region === list ? null : region.parentElement;
  const beside =
    options.beside ??
    (panel?.matches(".cp-panel") === true && panel.firstElementChild === region ? panel : region);
  const listen = until(signal);
  // The module keeps the reader's place itself in every engine: WebKit has
  // no scroll anchoring, and the others' would correct a second time.
  const anchoring = list.style.overflowAnchor;
  if (signal?.aborted !== true) {
    list.style.overflowAnchor = "none";
  }

  const queue: HeldListApply[] = [];
  let rows = 0;
  /** In insert mode, the rows counted and not yet seen, each with how many
   *  rows it stands for. */
  const counted = new Map<Element, number>();
  /** Show's smooth scroll to the end is under way, so a row that arrives
   *  meanwhile is followed rather than counted. */
  let going = false;
  let said: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const given = new Set<HTMLElement>();

  const line = document.createElement("div");
  line.className = "cp-list-pending";
  const words = document.createElement("span");
  words.id = uid("held");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cp-button";
  button.dataset["size"] = "sm";
  button.textContent = options.words?.show ?? "Show";
  toggleId(button, "aria-describedby", words.id, true);
  line.append(words, button);
  if (insert) {
    line.dataset["edge"] = atEnd ? "end" : "start";
  }
  const waiting = (): number => {
    if (!insert) {
      return rows;
    }
    let n = 0;
    for (const w of counted.values()) {
      n += w;
    }
    return n;
  };

  const focus = (el: Element, preventScroll = false): void => {
    if (focusOn(el, { preventScroll }) && isHTML(el)) {
      given.add(el);
      el.addEventListener("blur", () => given.delete(el), { once: true });
    }
  };

  const inList = (): boolean => {
    if (options.reading?.() === true) {
      return true;
    }
    const active = list.ownerDocument.activeElement;
    if ((active !== null && region.contains(active)) || region.matches(":hover")) {
      return true;
    }
    if (region.scrollTop > 0) {
      return true;
    }
    return (
      region.getClientRects().length > 0 &&
      region.getBoundingClientRect().top < seenOf(region).top - 0.5
    );
  };

  // A row's end scroll margin is the clearance it needs to be seen, such as
  // a pinned foot's height. The end line is left out, since it leaves as
  // the newest row reaches the view's end.
  const below = (el: Element): boolean =>
    el.getClientRects().length > 0 && endUnseen(el, marginEnd(el));

  /** The scroller's view, its covered start and end left out. */
  const band = (): { top: number; bottom: number } => {
    const scroller = scrollerOf(region);
    const view = viewOf(scroller);
    return { top: view.top, bottom: view.bottom - coveredEnd(scroller) };
  };

  /** How far the list's new-rows edge lies past the edge of the view. */
  const away = (): number => {
    if (region.getClientRects().length === 0) {
      return 0;
    }
    const box = region.getBoundingClientRect();
    const view = band();
    return atEnd ? box.bottom - view.bottom : view.top - box.top;
  };

  const atEdge = (): boolean => {
    if (away() <= EDGE_REM * remPx(list)) {
      return true;
    }
    const last = [...list.children].findLast(isRow);
    return atEnd && last !== undefined && !below(last);
  };

  /** Whether the reader sees all of `row`, or `row` fills the view, clear
   *  of the sticky offer line and of what a zoom or the keyboard hides. At
   *  the end edge a row past a scroller's last position is seen, since
   *  nothing is left to reach. */
  const seen = (row: Element): boolean => {
    if (row.getClientRects().length === 0) {
      return false;
    }
    if (atEnd) {
      const end = row.getBoundingClientRect().bottom + marginEnd(row);
      const covered = line.isConnected && end > line.getBoundingClientRect().top + 1;
      return !below(row) && !covered;
    }
    const view = band();
    const shown = seenOf(row);
    let top = Math.max(view.top, shown.top);
    const bottom = Math.min(view.bottom, shown.bottom);
    if (line.isConnected && line.dataset["edge"] !== undefined) {
      top = Math.max(top, line.getBoundingClientRect().bottom);
    }
    const box = row.getBoundingClientRect();
    // An entering row is drawn up to its 0.25rem settle above its place.
    const slack = 0.25 * remPx(list) + 1;
    return (
      (box.top >= top - slack && box.bottom <= bottom + slack) ||
      (box.top <= top + slack && box.bottom >= bottom - slack)
    );
  };

  // The engine's own scroll anchoring is off for the one write, so it never
  // adds its correction to this one.
  const scrollBy = (by: number): void => {
    const scroller = scrollerOf(region);
    const was = scroller.style.overflowAnchor;
    scroller.style.overflowAnchor = "none";
    scroller.scrollTo({ top: scroller.scrollTop + by, behavior: "instant" });
    scroller.style.overflowAnchor = was;
  };

  /** The first row the reader sees and its top, to keep it there. */
  const markOf = (): { readonly el: Element; readonly top: number } | undefined => {
    if (region.getClientRects().length === 0) {
      return undefined;
    }
    const view = band();
    for (const el of list.children) {
      if (el.hasAttribute("data-cp-leaving")) {
        continue;
      }
      const box = el.getBoundingClientRect();
      if (box.height > 0 && box.bottom > view.top && box.top < view.bottom) {
        return { el, top: box.top };
      }
    }
    return undefined;
  };

  /** Puts `mark`'s row back where it was, unless the change scrolled the
   *  view itself, which the app then owns. */
  const keep = (
    mark: { readonly el: Element; readonly top: number } | undefined,
    scroll: number,
  ): void => {
    if (mark?.el.isConnected !== true || scrollerOf(region).scrollTop !== scroll) {
      return;
    }
    const by = mark.el.getBoundingClientRect().top - mark.top;
    if (Math.abs(by) >= 0.5) {
      scrollBy(by);
    }
  };

  const putLine = (): void => {
    const top = region.getBoundingClientRect().top;
    const kept = top < seenOf(region).bottom;
    beside.before(line);
    const by = region.getBoundingClientRect().top - top;
    if (kept && by !== 0) {
      scrollBy(by);
    }
  };

  // Pinned clear of what covers its scroller's end, such as a bar fixed at
  // the window's foot, which that end padding names.
  const pin = (): void => {
    const covered = coveredEnd(scrollerOf(region));
    line.style.insetBlockEnd = covered > 0 ? `${String(covered)}px` : "";
  };

  /** Says the count once its words have stayed the same for `settle` ms. */
  const arm = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const now = count(waiting());
      if (now !== said && waiting() > 0) {
        said = now;
        announce(now, "polite", { from: list });
      }
    }, settle);
  };

  /** Shows the offer with the count, said once it settles. */
  const offerIt = (): void => {
    words.textContent = count(waiting());
    if (!line.isConnected && atEnd) {
      pin();
      beside.after(line);
    } else if (!line.isConnected) {
      putLine();
    }
    arm();
  };

  /** Drops what is held or counted and the offer, and says whether the
   *  offer had focus. */
  const drop = (): boolean => {
    queue.length = 0;
    rows = 0;
    counted.clear();
    said = undefined;
    clearTimeout(timer);
    timer = undefined;
    const had = line.contains(list.ownerDocument.activeElement);
    line.remove();
    return had;
  };

  const live = (placed: Iterable<Element>): Element[] =>
    [...placed].filter((el) => el.isConnected && isRow(el)).sort(inPageOrder);

  /** The first of `placed` in the page's order. */
  const firstOf = (placed: Iterable<Element>): Element | undefined => live(placed)[0];

  /** The newest of `placed`: the nearest the new-rows edge. */
  const newestOf = (placed: Iterable<Element>): Element | undefined => {
    const all = live(placed);
    return atEnd ? all.at(-1) : all[0];
  };

  /** The newest row counted, else the list's row at its new-rows edge. */
  const target = (): Element | undefined => {
    const rowsIn = [...list.children].filter(isRow);
    return newestOf(counted.keys()) ?? (atEnd ? rowsIn.at(-1) : rowsIn[0]);
  };

  /** Where focus on the offer goes as it leaves, so it never drops to the
   *  page: `row`, else the list. */
  const land = (row: Element | undefined): void => {
    focus(row === undefined ? region : landing(row), atEnd);
  };

  const dropAndLand = (): void => {
    const row = insert ? target() : undefined;
    if (drop()) {
      land(row);
    }
  };

  /** The rows still counted, those that left or were seen let go. */
  const recount = (): void => {
    if (!insert || waiting() === 0) {
      return;
    }
    const reached = atEdge();
    const to = target();
    for (const row of counted.keys()) {
      if (reached || !row.isConnected || row.hasAttribute("data-cp-leaving") || seen(row)) {
        counted.delete(row);
      }
    }
    if (counted.size === 0) {
      if (drop()) {
        land(to?.isConnected === true ? to : target());
      }
      return;
    }
    // Lowered by the reader's own reading: the words change, unsaid. A count
    // still waiting to settle waits again from the change, since keeping the
    // reader's place scrolls the view before it settles.
    const text = count(waiting());
    if (timer === undefined) {
      said = text;
    } else if (text !== words.textContent) {
      arm();
    }
    words.textContent = text;
  };

  /** A row the reader sees fades out; one out of view goes at once, so
   *  the reader's place is kept around it. */
  const letGo = (row: Element): void => {
    const view = band();
    const box = row.getBoundingClientRect();
    if (row.getClientRects().length > 0 && box.bottom > view.top && box.top < view.bottom) {
      leave(row);
    } else {
      row.remove();
    }
  };

  /** Runs `apply` with the glide, keeping the reader's row in place when
   *  `still`, and returns the rows it placed. */
  const run = (apply: HeldListApply, still: boolean): Element[] => {
    const before = new Set(list.children);
    const mark = still ? markOf() : undefined;
    const scroll = scrollerOf(region).scrollTop;
    const placed = flipRows(list, () => {
      const out = apply(letGo);
      keep(mark, scroll);
      return out;
    });
    const rowsOf =
      placed === undefined ? [...list.children].filter((el) => !before.has(el)) : [...placed];
    return rowsOf.filter((el) => el.isConnected && isRow(el));
  };

  const reveal = (row: Element, smooth: boolean): void => {
    // scrollIntoView aims at the drawn box, which an arrival's or a glide's
    // translate still offsets from the row's resting place.
    for (const motion of row.getAnimations()) {
      if (Number.isFinite(motion.effect?.getComputedTiming().endTime)) {
        motion.finish();
      }
    }
    row.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "instant" });
  };

  /** Hold mode's Show: puts in what is held, and focuses its first row. */
  const putIn = (move: boolean): void => {
    const had = line.contains(list.ownerDocument.activeElement);
    const applies = queue.splice(0);
    // One change that names no rows makes the new children the rows placed.
    const placed = run((go) => {
      const out: Element[] = [];
      let named = true;
      for (const apply of applies) {
        const rowsOf = apply(go);
        named &&= rowsOf !== undefined;
        out.push(...(rowsOf ?? []));
      }
      return named ? out : undefined;
    }, false);
    drop();
    if (move || had) {
      land(firstOf(placed));
    }
  };

  /** Insert mode's Show: goes to the newest counted row and focuses it. */
  const goTo = (move: boolean): void => {
    const row = newestOf(counted.keys());
    const had = drop();
    if (row === undefined) {
      if (move || had) {
        focus(region);
      }
      return;
    }
    if (!seen(row)) {
      going = atEnd && !reducedMotion();
      reveal(row, going);
    }
    if (move || had) {
      focus(landing(row), true);
    }
  };

  const showAll = (move: boolean): void => {
    if (insert) {
      goTo(move);
    } else {
      putIn(move);
    }
  };

  button.addEventListener(
    "click",
    () => {
      showAll(true);
    },
    listen,
  );

  if (insert) {
    const scrolled = (): void => {
      going &&= !atEdge();
      recount();
    };
    list.ownerDocument.addEventListener("scroll", scrolled, {
      ...until(signal, true),
      passive: true,
    });
    windowOf(list).visualViewport?.addEventListener("resize", recount, listen);
    windowOf(list).addEventListener(
      "resize",
      () => {
        if (line.isConnected && atEnd) {
          pin();
        }
        recount();
      },
      listen,
    );
    // The reader taking the scroll over ends Show's scroll to the end.
    for (const type of ["wheel", "touchstart", "pointerdown", "keydown"] as const) {
      list.ownerDocument.addEventListener(
        type,
        () => {
          going = false;
        },
        { ...until(signal, true), passive: true },
      );
    }
  }

  // A focused element whose tabindex goes loses focus to the page, so the
  // tabindex goes before focus leaves the offer, which gives one anew.
  whenAborted(signal, () => {
    for (const el of given) {
      el.removeAttribute("tabindex");
    }
    given.clear();
    dropAndLand();
    list.style.overflowAnchor = anchoring;
  });

  const arrive = (apply: HeldListApply, n: number): void => {
    const from = scrollerOf(region).scrollTop;
    const edge = atEdge();
    const placed = run(apply, !edge);
    // A change that scrolls the view itself owns it: what it leaves unseen
    // is counted, never followed.
    const steered = edge && scrollerOf(region).scrollTop !== from;
    if (signal?.aborted === true) {
      return;
    }
    for (const row of counted.keys()) {
      if (!row.isConnected || row.hasAttribute("data-cp-leaving")) {
        counted.delete(row);
      }
    }
    const last = placed.sort(inPageOrder).at(-1);
    if ((edge && !steered) || going) {
      // At the edge new rows are in view; at the end the newest is followed.
      if (atEnd && last !== undefined && below(last)) {
        going ||= !reducedMotion();
        reveal(last, going);
      }
    } else {
      const unseen = placed.filter((row) => !seen(row));
      unseen.forEach((row, i) => {
        // The last row stands for the rest of the `n` the app counted.
        counted.set(row, i === unseen.length - 1 ? Math.max(1, n - i) : 1);
      });
    }
    if (counted.size > 0) {
      offerIt();
    } else if (waiting() === 0 && !line.contains(list.ownerDocument.activeElement)) {
      drop();
    }
  };

  return {
    change(apply, n = 1) {
      if (signal?.aborted === true) {
        run(apply, false);
      } else if (insert) {
        arrive(apply, n);
      } else if (queue.length === 0 && !inList()) {
        run(apply, false);
      } else {
        queue.push(apply);
        rows += n;
        offerIt();
      }
    },
    patch(apply) {
      run((go) => {
        apply(go);
        return [];
      }, true);
      recount();
    },
    show() {
      showAll(false);
    },
    get held() {
      return waiting();
    },
    discard: dropAndLand,
  };
}
