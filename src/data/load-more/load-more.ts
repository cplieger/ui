/**
 * load-more.ts — `enhanceLoadMore()` adds a list's next page after its
 * last row, from the list's foot. A press turns the button busy, puts the
 * page in, focuses the first item it added and says how many came; a page
 * that fails is said and the button reads Retry.
 * @module
 */

import { enhanceConfirm } from "../../buttons/confirm/confirm.js";
import { until, whenAborted } from "../../core/lifetime/lifetime.js";
import { rollText } from "../../core/roll/roll.js";
import { announce } from "../../feedback/announce/announce.js";
import { glyph } from "../../foundations/icons/glyph.js";
import { focusOn, landing } from "../list-row/row.js";
import { isTag, isText } from "../../core/realm/realm.js";

export interface LoadMorePage {
  /** The items to add, in their order: rows and a group's heading items, or
   *  a table's rows or bodies.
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
   *  row", "20 more rows". */
  readonly count?: (n: number) => string;
  /** The button's words while a page loads. Default "Loading…". */
  readonly busy?: string;
  /** Said when a page fails, or built from what `load` rejected with, such
   *  as the server's reason. Default "The next page did not load." */
  readonly failed?: string | ((reason: unknown) => string);
  /** The button's words after a page failed. Default "Retry". */
  readonly retry?: string;
}

export interface LoadMoreOptions {
  /** Loads the next page. Its signal aborts with the module's, and a page
   *  that comes after that is dropped. */
  readonly load: (signal: AbortSignal) => Promise<LoadMorePage>;
  /** Where the items go. Default: the list the button's `li.cp-list-foot`
   *  ends, or what its `div.cp-list-foot` follows: a list, a table, or a
   *  panel holding one. A table takes rows in its last body and bodies
   *  after it. */
  readonly list?: Element;
  readonly words?: LoadMoreWords;
  /** Ends a load under way and the button's wiring, and puts it at rest. */
  readonly signal?: AbortSignal;
}

/** Items that mark a place in a list rather than stand for a thing. */
const MARKS = ".cp-since, .cp-list-foot";

/** A group's heading item, which a page may start with but is no row. */
const HEADING = "li:has(> .cp-list-heading)";

const more = (n: number): string => (n === 1 ? "1 more row" : `${String(n)} more rows`);

const isBody = (el: Element): el is HTMLTableSectionElement =>
  isTag(el, "thead", "tbody", "tfoot") && el.tagName === "TBODY";

/** The rows `el` stands for: itself when it is one, else its own rows as a
 *  list, a table or a body, or those of the table directly inside it, as a
 *  panel's; never the steps of a row's track or another list in a row. */
function rowsOf(el: Element): readonly Element[] {
  if (el.matches("li, tr")) {
    return el.matches(`${MARKS}, ${HEADING}`) ? [] : [el];
  }
  if (isTag(el, "table")) {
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

/** Where a page goes: `put` adds its items at the end, in their order,
 *  but those already in the list; `lastRow` is the row at the end. */
interface Place {
  readonly put: (items: readonly Element[]) => void;
  readonly lastRow: () => Element;
}

function inList(list: Element): Place {
  return {
    put(items) {
      const fresh = items.filter((el) => !list.contains(el));
      const foot = list.querySelector(":scope > .cp-list-foot");
      if (foot === null) {
        list.append(...fresh);
      } else {
        foot.before(...fresh);
      }
    },
    lastRow: () => rowsOf(list).at(-1) ?? list,
  };
}

/** A page's rows go in the table's last body, made when it has only its
 *  head, and its bodies after that body. A made body goes before the
 *  `tfoot`, where `createTBody()` would not: it appends after the foot
 *  (https://html.spec.whatwg.org/multipage/tables.html#dom-table-createtbody). */
function inTable(table: HTMLTableElement): Place {
  const lastBody = (): HTMLTableSectionElement | undefined =>
    table.tBodies[table.tBodies.length - 1];
  const addBody = (body: HTMLTableSectionElement): void => {
    const at = lastBody();
    if (at === undefined) {
      table.insertBefore(body, table.tFoot);
    } else {
      at.after(body);
    }
  };
  return {
    put(items) {
      for (const el of items.filter((item) => !table.contains(item))) {
        if (isBody(el)) {
          addBody(el);
          continue;
        }
        let body = lastBody();
        if (body === undefined) {
          body = document.createElement("tbody");
          addBody(body);
        }
        body.append(el);
      }
    },
    lastRow: () => {
      const body = lastBody();
      return body?.rows[body.rows.length - 1] ?? body ?? table;
    },
  };
}

function placeIn(list: Element): Place {
  return isTag(list, "table") ? inTable(list) : inList(list);
}

function placeOf(button: HTMLButtonElement): Place | null {
  const foot = button.closest(".cp-list-foot");
  if (isTag(foot, "li")) {
    return foot.parentElement === null ? null : inList(foot.parentElement);
  }
  const before = foot?.previousElementSibling ?? null;
  if (foot === null || before === null) {
    return null;
  }
  if (before.matches("ul, ol")) {
    return inList(before);
  }
  const table = isTag(before, "table") ? before : before.querySelector(":scope > table");
  return isTag(table, "table") ? inTable(table) : null;
}

/** Gives `button` the `.cp-roll` its words roll in and the busy spinner,
 *  unless the page wrote them, as every button whose work it confirms has. */
function prepare(button: HTMLButtonElement): void {
  let words = button.querySelector<HTMLElement>(":scope > .cp-roll");
  if (words === null) {
    words = document.createElement("span");
    words.className = "cp-roll";
    for (const node of [...button.childNodes]) {
      if (isText(node)) {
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
 * Wires `button`, in a list's `.cp-list-foot`, to add the pages `load`
 * gives at the list's end. Focus moves to the first item a page added
 * while it is still on the button or on the page, and to the last row
 * when a last, empty page takes the button away. Throws a TypeError when
 * there is no list to add to.
 */
export function enhanceLoadMore(button: HTMLButtonElement, options: LoadMoreOptions): void {
  const { load, signal } = options;
  // Asked at each page: the app may have drawn the list as another element.
  const placeNow = (): Place => {
    const place = options.list === undefined ? placeOf(button) : placeIn(options.list);
    if (place === null) {
      throw new TypeError("enhanceLoadMore: the button is in no list's foot");
    }
    return place;
  };
  placeNow();
  if (signal?.aborted === true) {
    return;
  }
  const count = options.words?.count ?? more;
  const retry = options.words?.retry ?? "Retry";
  const failed = options.words?.failed ?? "The next page did not load.";
  const part = button.closest(".cp-list-foot") ?? button;
  prepare(button);
  button.dataset["cpLoadMore"] = "";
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
    button.contains(button.ownerDocument.activeElement) ||
    button.ownerDocument.activeElement === button.ownerDocument.body;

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
    placeNow().put(items);
    label = next.label ?? label;
    cycle.setRest(label);
    const first = items.find((el) => !el.matches(MARKS) && el.isConnected);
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
            const to = button.contains(button.ownerDocument.activeElement)
              ? placeNow().lastRow()
              : undefined;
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
