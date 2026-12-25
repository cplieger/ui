/**
 * list.ts: the list view: search, sorting, filters with counts, thousands
 * of rows, and every state a list can be in.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { enhanceKeyedList, type KeyedList } from "../../src/data/keyed-list/keyed-list.js";
import { enhanceRelativeTime } from "../../src/data/relative-time/relative-time.js";
import { enhanceSearch } from "../../src/forms/search/search.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { skeletonListRow } from "../../src/data/list-row/list-row.js";
import { become, button, empty, failure, h, iconButton, link, select, ticks, uid } from "./draw.js";
import {
  at,
  factsOf,
  foreign,
  lacking,
  pressed,
  pressesOf,
  stateOf,
  unanswered,
  valuesOf,
  when,
  type EntryLook,
  type Fact,
  type Row,
} from "./entry.js";
import { actsOf, picking, type Many } from "./acts.js";
import type { Draw } from "./run.js";
import type { Screen } from "./screens.js";

interface Spec extends EntryLook {
  readonly heading: string;
  readonly call: string;
  readonly search?: string;
  readonly search_word?: string;
  readonly sort?: { readonly by: string; readonly values: string };
  readonly filters?: readonly {
    readonly by: string;
    readonly values: string;
    readonly heading: string;
  }[];
  readonly id: string;
  readonly title: string;
  readonly facts?: readonly Fact[];
  readonly when?: string;
  readonly opens?: { readonly screen: string; readonly id: string };
  readonly many?: readonly Many[];
}
interface Read {
  readonly items: readonly Row[];
  readonly total?: number | null;
  readonly next: string | null;
  readonly as_of?: string | null;
  readonly missing?: readonly string[];
  readonly counts?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}
interface Kept {
  readonly rows: Map<string, Row>;
  readonly order: readonly string[];
  readonly last: Read;
  readonly readAt: number;
  /** The entry the person was at, how far down the window it stood, and
   *  whether it takes the focus again. */
  readonly at: { readonly key: string; readonly top: number; readonly focus: boolean } | undefined;
}

const PAGE = 50;
/** A list that is read again leaves its rows where they are for so long
 *  after the last move, touch or key in it. */
const STILL = 1500;

export const listView: Draw<Screen> = (page, screen, url, _id, signal, before) => {
  const spec = screen as unknown as Spec;
  const fields = page.fields(spec.call);
  const { api } = page.app;
  const filters = spec.filters ?? [];
  const kept = before as Kept | undefined;
  const sortBy = spec.sort?.by ?? "";

  // ---- what is asked: search, sorting, filters ----
  const asked = new URLSearchParams();
  /** The known words an address may hold for a sorting or a filter. */
  const words = new Map(
    [...filters, ...(spec.sort === undefined ? [] : [spec.sort])].map((f) => [
      f.by,
      api.WORDS[f.values] ?? [],
    ]),
  );
  for (const [k, v] of url.searchParams) {
    if (k === spec.search ? v !== "" : words.get(k)?.includes(v) === true) {
      asked.append(k, v);
    }
  }
  const input = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const k of new Set(asked.keys())) {
      out[k] = filters.some((f) => f.by === k) ? asked.getAll(k) : asked.get(k);
    }
    // What "Sort by" shows is what is asked, also before anybody chose.
    const [first] = spec.sort === undefined ? [] : (page.app.api.WORDS[spec.sort.values] ?? []);
    if (first !== undefined) {
      out[sortBy] ??= first;
    }
    return out;
  };

  // ---- what is there ----
  let rows = kept?.rows ?? new Map<string, Row>();
  let order: readonly string[] = kept?.order ?? [];
  let last: Read | undefined = kept?.last;
  let readAt = kept?.readAt ?? 0;
  let reading = new AbortController();
  signal.addEventListener("abort", () => {
    reading.abort();
  });

  // ---- the elements ----
  const heading = h("h1", { tabindex: "-1" }, page.say(spec.heading));
  const count = h("p", { class: "cp-meta" }, page.say("list.loading"));
  const said = h("div", { class: "cp-stack", "data-gap": "tight" });
  /** What a press was refused with: it stays until the next press. */
  const refused = h("div", { class: "cp-stack", "data-gap": "tight" });
  const list = h("ul", {
    class: "cp-list cp-page-list",
    role: "list",
    "aria-label": page.say(spec.heading),
  });
  const room = h("div", {}, list);

  const field = h("input", {
    class: "cp-input",
    type: "search",
    placeholder: page.say(spec.search_word ?? "list.search"),
    "aria-label": page.say(spec.search_word ?? "list.search"),
    autocomplete: "off",
    enterkeyhint: "search",
    maxlength: "100",
  });
  field.value = asked.get(spec.search ?? "") ?? "";
  const clear = iconButton(page.say("list.search_clear"), "x");
  const search = h("div", { class: "cp-search" }, field, clear);
  enhanceSearch(search, { signal });

  const sorts = spec.sort === undefined ? [] : (api.WORDS[spec.sort.values] ?? []);
  const sortId = uid("sort");
  const sort = select(
    sorts.map((v) => ({ value: v, words: page.word(spec.sort?.values, v) })),
    asked.get(sortBy) ?? sorts[0] ?? "",
    { id: sortId },
  );

  const rail = h("aside", { class: "cp-rail", "aria-label": page.say("list.filters") });
  const boxes = h("form", { class: "cp-stack" });
  const drawFilters = (): void => {
    const fresh = h("form", { class: "cp-stack" });
    for (const f of filters) {
      const id = `filter-${f.by}`;
      const on = new Set(asked.getAll(f.by));
      const n = last?.counts?.[f.by];
      const options = (api.WORDS[f.values] ?? []).map((v) => ({
        value: v,
        words: page.word(f.values, v),
        on: on.has(v),
        count: n?.[v] === undefined ? undefined : new Intl.NumberFormat(page.lang).format(n[v]),
      }));
      fresh.append(
        h(
          "div",
          { role: "group", "aria-labelledby": id },
          h("div", { class: "cp-list-heading", id }, page.say(f.heading)),
          ticks(f.by, options),
        ),
      );
    }
    become(boxes, fresh);
    for (const box of boxes.querySelectorAll("input")) {
      box.checked = asked.getAll(box.name).includes(box.value);
    }
    const on = filters.reduce((sum, f) => sum + asked.getAll(f.by).length, 0);
    toFilters.lastChild?.replaceWith(
      on === 0 ? page.say("list.filters") : page.say("list.filters_on", { count: on }),
    );
    noFilters.hidden = on === 0;
    done.textContent = page.say("list.filters_done", { total: last?.total ?? order.length });
  };
  const toFilters = button(page.say("list.filters"), {
    icon: "funnel",
    attrs: { class: "cp-button cp-rail-toggle" },
  });
  const noFilters = button(page.say("list.filters_clear"), {
    quiet: true,
    attrs: { class: "cp-button cp-rail-toggle", hidden: "" },
  });
  const done = button("", { primary: true });
  const sheetName = uid("sheet");
  const sheetBody = h("div", { class: "cp-dialog-body" });
  const shut = iconButton(page.say("list.filters_done", { total: 0 }), "x");
  const sheet = h(
    "dialog",
    { class: "cp-dialog", "data-variant": "sheet", "aria-labelledby": sheetName, closedby: "any" },
    h(
      "div",
      { "data-part": "frame" },
      h("header", {}, h("h2", { id: sheetName }, page.say("list.filters")), shut),
      sheetBody,
      h("footer", {}, done),
    ),
  );
  shut.setAttribute("aria-label", page.say("page.back"));
  shut.dataset["cpTip"] = page.say("page.back");
  for (const b of [done, shut]) {
    b.addEventListener("click", () => {
      sheet.close();
    });
  }
  sheet.addEventListener("close", () => {
    rail.append(boxes);
  });
  toFilters.addEventListener("click", () => {
    sheetBody.append(boxes);
    sheet.showModal();
  });
  rail.append(boxes);

  /** The entry an element stands in. */
  const keyOf = (el: Element): string | undefined =>
    el.closest<HTMLElement>("[data-key]")?.dataset["key"];
  const acts = actsOf(page, spec, {
    entry: (inside) => {
      const key = keyOf(inside);
      const row = key === undefined ? undefined : rows.get(key);
      return key === undefined || row === undefined
        ? undefined
        : {
            row,
            title: titleOf(row),
            runs: pressing.has(key),
            run: (nth) => {
              run(key, nth);
            },
          };
    },
    signal,
  });
  const pick =
    spec.many?.some((m) => page.may(m.call)) === true
      ? picking(page, spec.many, {
          list,
          rows: () => rows,
          more: () => last?.next != null,
          title: (r) => titleOf(r),
          trouble: refused,
          lost: (keys) => {
            for (const key of keys) {
              open.add(key);
              redraw(key);
            }
          },
          again: () => reread(),
          heading,
          signal,
        })
      : undefined;

  const root = h(
    "div",
    { class: "cp-stack" },
    h("div", { class: "cp-heading-row" }, h("div", {}, heading, count)),
    h(
      "div",
      { class: "cp-page-tools" },
      spec.search !== undefined && search,
      filters.length > 0 && toFilters,
      sorts.length > 0 &&
        h(
          "div",
          { class: "cp-cluster" },
          h("label", { class: "cp-label", for: sortId }, page.say("list.sort")),
          sort,
        ),
      filters.length > 0 && noFilters,
    ),
    refused,
    said,
    pick?.bar,
    room,
    sheet,
    acts.menu,
  );

  // ---- a row ----
  /** Entries whose press got no answer: whether it arrived is known when
   *  they are read again. */
  const open = new Set<string>();
  /** Entries whose press runs: a row drawn again meanwhile takes no second. */
  const pressing = new Set<string>();
  const titleOf = (r: Row): string => foreign(String(r[spec.title]));
  const draw = (key: string): HTMLElement => {
    const r = rows.get(key) ?? {};
    const title = titleOf(r);
    const to =
      spec.opens === undefined ? undefined : page.at(spec.opens.screen, String(r[spec.opens.id]));
    const time = spec.when === undefined ? undefined : r[spec.when];
    const facts = factsOf(page, fields, spec.facts, r);
    return h(
      "div",
      { class: "cp-list-row" },
      pick?.tick(key, title),
      h(
        "span",
        { class: "cp-cell-stack" },
        to === undefined
          ? h("bdi", { class: "cp-truncate" }, title)
          : link(to, { class: "cp-truncate", "data-open": "" }, h("bdi", {}, title)),
        facts.length > 0 &&
          h(
            "small",
            { class: "cp-truncate" },
            ...facts.flatMap((f, i) => (i === 0 ? [f] : [" · ", f])),
          ),
      ),
      h(
        "span",
        { "data-part": "end" },
        when(time),
        open.has(key) ? unanswered(page) : stateOf(page, fields, spec, r),
      ),
      ...(open.has(key) ? [] : acts.at(r, title, pressing.has(key))),
    );
  };
  const dress = (li: Element): void => {
    const time = li.querySelector<HTMLTimeElement>("time");
    if (time !== null) {
      enhanceRelativeTime(time, { signal });
    }
  };

  let keyed: KeyedList | undefined;
  /** The rows the list knows, and a few still to come, whose place in view
   *  asks for the next page. */
  const keys = (): (string | undefined)[] => {
    const left =
      last?.next == null ? 0 : Math.min(8, Math.max(1, (last.total ?? Infinity) - order.length));
    return [...order, ...Array.from({ length: left }, () => undefined)];
  };
  const make = (key: string): HTMLElement => {
    const li = h("li", { "data-key": key }, draw(key));
    dress(li);
    return li;
  };

  // ---- the states of the list ----
  const tell = (): void => {
    const total = last?.total;
    count.textContent = total == null ? "" : page.say("list.count", { total });
    said.replaceChildren();
    const time = last?.as_of;
    const less = lacking(page, last);
    if (less !== "") {
      const since = time == null ? "" : `${page.say("list.as_of", { time: at(time, page.lang) })} `;
      said.append(notice("warning", since + less));
    }
  };
  const instead = (box: HTMLElement | undefined): void => {
    const now = box ?? list;
    // Moving the list would drop the focus in it, and the same words again
    // must not take a button away under a finger.
    if (room.firstChild !== now && (now === list || room.firstChild?.isEqualNode(now) !== true)) {
      room.replaceChildren(now);
    }
  };
  const paint = (start: boolean): void => {
    list.removeAttribute("aria-busy");
    list.inert = false;
    pick?.only(rows);
    pick?.rest(false);
    tell();
    drawFilters();
    if (order.length === 0) {
      keyed?.reset([], 0); // it must ask for no row that is gone
      const wide = asked.size === 0 || (asked.size === 1 && asked.has(sortBy));
      const none =
        lacking(page, last) !== "" ? "list.none_read" : wide ? "list.none" : "list.none_found";
      const all = button(page.say("list.filters_clear"));
      all.addEventListener("click", () => {
        clearAll();
        heading.focus();
      });
      instead(wide ? empty("inbox", page.say(none)) : empty("search", page.say(none), all));
      announce(page.say(none));
      return;
    }
    instead(undefined);
    if (keyed === undefined) {
      list.replaceChildren();
      keyed = enhanceKeyedList(list, { keys: keys(), row: make, need: () => void more(), signal });
    } else if (start) {
      keyed.reset(keys(), last?.total ?? order.length);
    } else {
      keyed.update(keys(), last?.total ?? order.length);
    }
  };
  const failed = (words: string, denied: boolean): void => {
    list.removeAttribute("aria-busy");
    if (denied || list.inert) {
      // The rows are not for this person any more, or answer another question.
      list.inert = false;
      rows = new Map();
      order = [];
      last = undefined;
      pick?.only(rows);
      pick?.rest(false);
      keyed?.reset([], 0);
      drawFilters();
    }
    const again = button(page.say("page.again"), { icon: "refresh-cw" });
    again.addEventListener("click", () => void ask());
    if (order.length === 0) {
      count.textContent = "";
      said.replaceChildren();
      instead(failure(page.say("page.failed"), words, !denied && again));
      announce(`${page.say("page.failed")} ${words}`);
      return;
    }
    tell();
    const old = page.say("list.old", { time: at(new Date(readAt).toISOString(), page.lang) });
    said.append(notice("warning", old, { foot: [words], action: again }));
    announce(old);
  };

  // ---- reading ----
  const get = async (
    limit: number,
    next: string | undefined,
    stop: AbortSignal,
  ): Promise<Read | undefined> => {
    const a = await page.send(
      spec.call,
      { ...input(), limit, ...(next === undefined ? {} : { next }) },
      { signal: stop },
    );
    if (stop.aborted) {
      return undefined;
    } // an answer to an older question
    if (a.ok) {
      return a.value as Read;
    }
    if (a.code === "invalid_next" && next !== undefined) {
      void ask();
    } else {
      failed(page.why(a), a.code === "permission_needed");
    }
    return undefined;
  };
  /** A new question: from the start. The old rows stay to be seen, not to be
   *  used, until it is answered. `aloud` says the count, for a person whose
   *  eyes are not on the list. */
  const ask = async (aloud = false): Promise<void> => {
    reading.abort();
    reading = new AbortController();
    const stop = reading.signal;
    list.setAttribute("aria-busy", "true");
    list.inert = order.length > 0;
    pick?.rest(true);
    if (order.length === 0) {
      instead(undefined);
      if (keyed === undefined) {
        list.replaceChildren(...Array.from({ length: 8 }, () => skeletonListRow(list)));
      }
    }
    const got = await get(PAGE, undefined, stop);
    if (got === undefined) {
      return;
    }
    clearTimeout(waiting);
    place = undefined;
    open.clear();
    rows = new Map(got.items.map((r) => [String(r[spec.id]), r]));
    order = [...rows.keys()];
    last = got;
    readAt = Date.now();
    paint(true);
    if (aloud && order.length > 0) {
      announce(count.textContent);
    }
  };
  let fetching = false;
  const more = async (): Promise<void> => {
    if (fetching || last?.next == null) {
      return;
    }
    fetching = true;
    place?.(); // the next page goes on where the newest reading ends
    const before = last;
    const got = await get(PAGE, before.next ?? undefined, reading.signal);
    fetching = false;
    if (got === undefined) {
      return;
    }
    if (last !== before) {
      void more(); // read again meanwhile, and that reading may end elsewhere
      return;
    }
    for (const r of got.items) {
      rows.set(String(r[spec.id]), r);
    }
    order = [...rows.keys()];
    last = { ...got, total: got.total ?? before.total ?? null };
    paint(false);
  };

  const redraw = (key: string): void => {
    const li = keyed?.rowOf(key);
    const el = li?.firstElementChild;
    if (li == null || el == null) {
      return;
    }
    become(el, draw(key));
    const box = li.querySelector<HTMLInputElement>("[data-pick]");
    if (box !== null) {
      box.checked = pick?.has(key) === true;
    }
    dress(li);
  };
  let moved = 0;
  const stir = (): void => {
    moved = performance.now();
  };
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) {
    list.addEventListener(type, stir, { signal, passive: true });
  }
  let waiting: ReturnType<typeof setTimeout> | undefined;
  /** Puts the new order in place now, while one waits for the person. */
  let place: (() => void) | undefined;
  /** Puts what was read again on the page: each row at once where it
   *  stands, the new order only when nobody is at the list. */
  const settle = (fresh: Map<string, Row>, got: Read): void => {
    for (const [key, r] of fresh) {
      const old = rows.get(key);
      rows.set(key, r);
      if (open.delete(key) || JSON.stringify(old) !== JSON.stringify(r)) {
        redraw(key);
      }
    }
    last = got;
    readAt = Date.now();
    clearTimeout(waiting);
    place = (): void => {
      clearTimeout(waiting);
      place = undefined;
      rows = fresh;
      order = [...fresh.keys()];
      paint(false);
    };
    const wait = (): void => {
      const left = STILL - (performance.now() - moved);
      if (left > 0 && moved > 0) {
        waiting = setTimeout(wait, left);
      } else {
        place?.();
      }
    };
    tell();
    drawFilters();
    wait();
  };
  const readAgain = async (): Promise<void> => {
    if (signal.aborted) {
      return;
    }
    const stop = reading.signal;
    const want = Math.max(order.length, PAGE);
    const fresh = new Map<string, Row>();
    let got: Read | undefined;
    do {
      got = await get(Math.min(200, want - fresh.size), got?.next ?? undefined, stop);
      if (got === undefined) {
        return;
      }
      for (const r of got.items) {
        fresh.set(String(r[spec.id]), r);
      }
    } while (got.next !== null && fresh.size < want);
    if (order.length === 0 || keyed === undefined) {
      rows = fresh;
      order = [...fresh.keys()];
      last = got;
      readAt = Date.now();
      paint(true);
    } else {
      settle(fresh, got);
    }
  };
  let typing: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let owed: Promise<void> | undefined;
  /** Reads everything again that is shown; done when that is on the page.
   *  While it runs, one more is owed at most, and a list that keeps
   *  changing is read once a second. */
  const reread = (): Promise<void> => {
    if (running !== undefined) {
      owed ??= running.then(() => {
        owed = undefined;
        return reread();
      });
      return owed;
    }
    const read = readAgain();
    running = read
      .then(() => new Promise<void>((r) => setTimeout(r, 1000)))
      .finally(() => {
        running = undefined;
      });
    return read;
  };
  signal.addEventListener("abort", () => {
    clearTimeout(waiting);
    clearTimeout(typing);
  });
  page.hear(spec.call, () => void reread(), signal);

  // ---- what the person does ----
  const change = (): void => {
    page.address(asked);
    void ask(true);
  };
  field.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      const words = field.value.trim();
      if (spec.search === undefined || words === (asked.get(spec.search) ?? "")) {
        return;
      }
      if (words === "") {
        asked.delete(spec.search);
      } else {
        asked.set(spec.search, words);
      }
      change();
    }, 250);
  });
  sort.addEventListener("change", () => {
    const value = sort.querySelector("select")?.value ?? "";
    if (value === sorts[0]) {
      asked.delete(sortBy);
    } else {
      asked.set(sortBy, value);
    }
    change();
  });
  boxes.addEventListener("change", () => {
    for (const f of filters) {
      asked.delete(f.by);
    }
    for (const box of boxes.querySelectorAll("input")) {
      if (box.checked) {
        asked.append(box.name, box.value);
      }
    }
    change();
  });
  const clearAll = (): void => {
    const by = asked.get(sortBy);
    for (const k of [...asked.keys()]) {
      asked.delete(k);
    }
    if (by !== null) {
      asked.set(sortBy, by);
    }
    field.value = "";
    change();
  };
  noFilters.addEventListener("click", clearAll);
  let opened: string | undefined;
  let pressedAt = -Infinity;
  // A press may take its button away, so the second half of a double press
  // would land on the row under it and open the entry.
  list.addEventListener(
    "click",
    (e) => {
      if (
        e.timeStamp - pressedAt > 500 ||
        (e.target instanceof Element && e.target.closest("button[data-press]") !== null)
      ) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true, signal },
  );
  list.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) {
      return;
    }
    const key = e.target.closest<HTMLElement>("[data-key]")?.dataset["key"];
    const r = key === undefined ? undefined : rows.get(key);
    if (key === undefined || r === undefined) {
      return;
    }
    if (e.target.closest("a") !== null) {
      opened = key;
    } // Safari gives a pressed link no focus
    const b = e.target.closest<HTMLButtonElement>("button[data-press]");
    if (b !== null && b.getAttribute("aria-disabled") !== "true") {
      pressedAt = e.timeStamp;
      run(key, Number(b.dataset["press"]));
    }
  });
  const run = (key: string, nth: number): void => {
    const r = rows.get(key);
    const found = r === undefined ? undefined : pressesOf(page, spec, r).find((x) => x.nth === nth);
    if (r === undefined || found === undefined || pressing.has(key)) {
      return;
    }
    pressing.add(key); // one press, one call
    refused.replaceChildren();
    redraw(key);
    void pressed(page, found.press, valuesOf(page, fields, r), r, {
      lost: () => {
        open.add(key);
        redraw(key);
      },
      again: reread,
      say: (words) => {
        refused.replaceChildren(notice("danger", words));
        announce(words, "assertive");
      },
    }).finally(() => {
      pressing.delete(key);
      redraw(key);
    });
  };

  /** Where the person stands: at the entry they opened, or the first one in
   *  view. */
  const standing = (): Kept["at"] => {
    const key =
      opened ?? document.activeElement?.closest<HTMLElement>("[data-key]")?.dataset["key"];
    const li =
      key === undefined
        ? [...list.querySelectorAll<HTMLElement>("[data-key]")].find(
            (x) => x.getBoundingClientRect().bottom > 0,
          )
        : keyed?.rowOf(key);
    const at_ = li?.dataset["key"];
    return li === undefined || at_ === undefined
      ? undefined
      : { key: at_, top: li.getBoundingClientRect().top, focus: key !== undefined };
  };

  // ---- begin, or go on where the person left ----
  drawFilters();
  if (kept !== undefined && order.length > 0) {
    queueMicrotask(() => {
      paint(true);
      const stand = kept.at;
      if (stand !== undefined) {
        // By the entry, not by a number of pixels: rows above that were
        // never drawn are only guessed in height.
        const put = (): HTMLElement | undefined => {
          const li = keyed?.reveal(stand.key);
          if (li !== undefined) {
            scrollBy({ top: li.getBoundingClientRect().top - stand.top, behavior: "instant" });
          }
          return li;
        };
        put();
        requestAnimationFrame(() => {
          const li = put();
          if (stand.focus) {
            li?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
          }
        });
      }
      void reread();
    });
  } else {
    void ask();
  }

  return {
    root,
    ...(filters.length > 0 ? { rail } : {}),
    title: page.say(spec.heading),
    keep: (): Kept | undefined =>
      last === undefined ? undefined : { rows, order, last, readAt, at: standing() },
  };
};
