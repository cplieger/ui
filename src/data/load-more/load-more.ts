/**
 * load-more.ts — `enhanceLoadMore()` adds a list's next page at one edge:
 * after its last row from the list's foot, or before a feed's first entry
 * from its head. A press turns the button busy, puts the page in, focuses
 * the first item it added and says how many came; a page that fails is
 * said and the button reads Retry.
 * @module
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { rollText } from "../../core/roll/roll.js";
import { announce } from "../../feedback/announce/announce.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { focusOn, landing } from "../list-row/row.js";

export interface LoadMorePage {
  /** The items to add, in their order: rows and a group's heading items,
   *  a feed's entries and its day separators, or a table's rows or bodies.
   *  An item already in the list, such as a row a keyed list drew, stays
   *  where it is. */
  readonly items: Iterable<Element>;
  /** Whether another page is left after this one. */
  readonly more: boolean;
  /** The button's words from now on, such as "Show the last 3". Default:
   *  the words it had. */
  readonly label?: string;
}

export interface LoadMoreWords {
  /** Said once a page is in, for its `n` rows or entries. Default "1 more
   *  row", "20 more rows" at the end; "1 older message", "20 older
   *  messages" at the start. */
  readonly count?: (n: number) => string;
  /** The button's words while a page loads. Default "Loading…". */
  readonly busy?: string;
  /** Said when a page fails, or built from what `load` rejected with, such
   *  as the server's reason. Default "The next page did not load." */
  readonly failed?: string | ((reason: unknown) => string);
  /** The button's words after a page failed. Default "Retry". */
  readonly retry?: string;
}

/** `"end"` adds a page after the last row; `"start"` before the first. */
export type LoadMoreEdge = "start" | "end";

export interface LoadMoreOptions {
  /** Loads the next page. Its signal aborts with the module's, and a page
   *  that comes after that is dropped. */
  readonly load: (signal: AbortSignal) => Promise<LoadMorePage>;
  /** Where the items go. Default: at `"end"`, the list the button's
   *  `li.cp-list-foot` ends, or what its `div.cp-list-foot` follows: a
   *  list, a table, or a panel holding one; at `"start"`, the element after
   *  its `.cp-feed-head`. A table takes rows in its body at the edge and
   *  bodies beside it. */
  readonly list?: Element;
  /** Default `"end"`. */
  readonly edge?: LoadMoreEdge;
  readonly words?: LoadMoreWords;
  /** Ends a load under way and the button's wiring, and puts it at rest. */
  readonly signal?: AbortSignal;
}

/** Items that mark a place in a list rather than stand for a thing. */
const MARKS = ".cp-feed-day, .cp-since, .cp-list-foot";

/** A group's heading item, which a page may start with but is no row. */
const HEADING = "li:has(> .cp-list-heading)";

const counts: Record<LoadMoreEdge, (n: number) => string> = {
  end: (n) => (n === 1 ? "1 more row" : `${String(n)} more rows`),
  start: (n) => (n === 1 ? "1 older message" : `${String(n)} older messages`),
};

const isBody = (el: Element): el is HTMLTableSectionElement =>
  el instanceof HTMLTableSectionElement && el.tagName === "TBODY";

/** The rows `el` stands for: itself when it is one, else its own rows as a
 *  list, a table or a body, or those of the table directly inside it, as a
 *  panel's; never the steps of a row's track or another list in a row. */
function rowsOf(el: Element): readonly Element[] {
  if (el.matches("li, tr")) {
    return el.matches(`${MARKS}, ${HEADING}`) ? [] : [el];
  }
  if (el instanceof HTMLTableElement) {
    return [...el.tBodies].flatMap((body) => [...body.rows]);
  }
  if (isBody(el)) {
    return [...el.rows];
  }
  if (el.matches("ul, ol")) {
    return [...el.querySelectorAll(`:scope > li:not(${MARKS}, ${HEADING})`)];
  }
  return [...el.querySelectorAll(":scope > table > tbody > tr")];
}

function rowsIn(items: readonly Element[]): number {
  return items.reduce((n, el) => n + rowsOf(el).length, 0);
}

/** Where a page goes: `put` adds its items at the edge, in their order,
 *  but those already in the list; `edgeRow` is the row at that edge. */
interface Place {
  readonly put: (items: readonly Element[]) => void;
  readonly edgeRow: () => Element;
}

/** The row at `edge` of `list`. */
function edgeOf(list: Element, edge: LoadMoreEdge): Element {
  const rows = rowsOf(list);
  return (edge === "start" ? rows[0] : rows.at(-1)) ?? list;
}

function inList(list: Element, edge: LoadMoreEdge): Place {
  return {
    put(items) {
      const fresh = items.filter((el) => !list.contains(el));
      const foot = list.querySelector(":scope > .cp-list-foot");
      if (edge === "start") {
        list.prepend(...fresh);
      } else if (foot === null) {
        list.append(...fresh);
      } else {
        foot.before(...fresh);
      }
    },
    edgeRow: () => edgeOf(list, edge),
  };
}

/** A page's rows go in the table's body at `edge`, made when it has only
 *  its head, and its bodies beside that body. A made body goes before the
 *  `tfoot`, where `createTBody()` would not: it appends after the foot
 *  (https://html.spec.whatwg.org/multipage/tables.html#dom-table-createtbody). */
function inTable(table: HTMLTableElement, edge: LoadMoreEdge): Place {
  const edgeBody = (): HTMLTableSectionElement | undefined => {
    const bodies = table.tBodies;
    return edge === "start" ? bodies[0] : bodies[bodies.length - 1];
  };
  const addBody = (body: HTMLTableSectionElement): void => {
    const at = edgeBody();
    if (at === undefined) {
      table.insertBefore(body, table.tFoot);
    } else if (edge === "start") {
      at.before(body);
    } else {
      at.after(body);
    }
  };
  return {
    put(items) {
      const fresh = items.filter((el) => !table.contains(el));
      // At the start each item goes first, so the page goes in from its end.
      for (const el of edge === "start" ? fresh.toReversed() : fresh) {
        if (isBody(el)) {
          addBody(el);
          continue;
        }
        let body = edgeBody();
        if (body === undefined) {
          body = document.createElement("tbody");
          addBody(body);
        }
        if (edge === "start") {
          body.prepend(el);
        } else {
          body.append(el);
        }
      }
    },
    edgeRow: () => {
      const body = edgeBody();
      const rows = body?.rows;
      return (edge === "start" ? rows?.[0] : rows?.[rows.length - 1]) ?? body ?? table;
    },
  };
}

function placeIn(list: Element, edge: LoadMoreEdge): Place {
  return list instanceof HTMLTableElement ? inTable(list, edge) : inList(list, edge);
}

function placeOf(button: HTMLButtonElement, edge: LoadMoreEdge): Place | null {
  if (edge === "start") {
    const feed = button.closest(".cp-feed-head")?.nextElementSibling;
    return feed === null || feed === undefined ? null : inList(feed, edge);
  }
  const foot = button.closest(".cp-list-foot");
  if (foot instanceof HTMLLIElement) {
    return foot.parentElement === null ? null : inList(foot.parentElement, edge);
  }
  const before = foot?.previousElementSibling ?? null;
  if (foot === null || before === null) {
    return null;
  }
  if (before.matches("ul, ol")) {
    return inList(before, edge);
  }
  const table =
    before instanceof HTMLTableElement ? before : before.querySelector(":scope > table");
  return table instanceof HTMLTableElement ? inTable(table, edge) : null;
}

/** Gives `button` the `.cp-roll` its words roll in and the busy spinner,
 *  unless the page wrote them, as every button whose work it confirms has. */
function prepare(button: HTMLButtonElement): void {
  let words = button.querySelector<HTMLElement>(":scope > .cp-roll");
  if (words === null) {
    words = document.createElement("span");
    words.className = "cp-roll";
    for (const node of [...button.childNodes]) {
      if (node instanceof Text) {
        words.append(node.data);
        node.remove();
      }
    }
    words.textContent = words.textContent.trim();
    button.append(words);
  }
  const busy = button.querySelector<HTMLElement>(':scope > .cp-icon[data-part="busy"]');
  if (busy === null) {
    words.before(glyph("spinner-arc", "busy"));
  } else {
    busy.dataset["cpIcon"] ??= "spinner-arc";
  }
}

/**
 * Wires `button`, in a list's `.cp-list-foot` or a feed's `.cp-feed-head`,
 * to add the pages `load` gives at the list's `edge`. Focus moves to the
 * first item a page added while it is still on the button or on the page,
 * and to the edge's row when a last, empty page takes the button away.
 * Throws a TypeError when there is no list to add to.
 */
export function enhanceLoadMore(button: HTMLButtonElement, options: LoadMoreOptions): void {
  const { load, signal } = options;
  const edge = options.edge ?? "end";
  const place = options.list === undefined ? placeOf(button, edge) : placeIn(options.list, edge);
  if (place === null) {
    throw new TypeError("enhanceLoadMore: the button is in no list's foot or feed's head");
  }
  if (signal?.aborted === true) {
    return;
  }
  const count = options.words?.count ?? counts[edge];
  const retry = options.words?.retry ?? "Retry";
  const failed = options.words?.failed ?? "The next page did not load.";
  const part = button.closest(".cp-list-foot, .cp-feed-head") ?? button;
  prepare(button);
  button.dataset["cpLoadMore"] = edge;
  const cycle = enhanceConfirm(button, {
    busy: options.words?.busy ?? "Loading…",
    done: false,
    width: "fixed",
    ...(signal === undefined ? {} : { signal }),
  });
  const roll = button.querySelector<HTMLElement>(":scope > .cp-roll");
  let label = roll === null ? "" : rollText(roll);
  const life = new AbortController();
  whenAborted(signal, () => {
    life.abort();
  });

  const waiting = (): boolean =>
    button.contains(document.activeElement) || document.activeElement === document.body;

  const page = async (): Promise<boolean> => {
    let next: LoadMorePage;
    try {
      next = await load(life.signal);
    } catch (err) {
      if (!life.signal.aborted) {
        cycle.setRest(retry);
        announce(typeof failed === "function" ? failed(err) : failed);
      }
      throw err;
    }
    if (life.signal.aborted) {
      return false;
    }
    const items = [...next.items];
    const focus = waiting();
    place.put(items);
    label = next.label ?? label;
    cycle.setRest(label);
    const first = items.find((el) => !el.matches(MARKS) && el.isConnected);
    // A feed puts the reader's place back in its mutation observer's
    // microtask; focus moves after it, so the scroll focus makes is the one
    // that stays, and the feed takes it as the reader's new place.
    await Promise.resolve();
    if (focus && first !== undefined) {
      focusOn(first.querySelector(`:scope:is(${HEADING}) > .cp-list-heading`) ?? landing(first));
    }
    const n = rowsIn(items);
    if (n > 0) {
      announce(count(n));
    }
    return next.more;
  };

  button.addEventListener(
    "click",
    () => {
      let more = true;
      void cycle
        .run(async () => {
          more = await page();
        })
        .then(
          (ran) => {
            if (!ran || more || life.signal.aborted) {
              return;
            }
            const to = button.contains(document.activeElement) ? place.edgeRow() : undefined;
            part.remove();
            if (to !== undefined) {
              focusOn(landing(to));
            }
          },
          () => undefined,
        );
    },
    until(signal),
  );
}
