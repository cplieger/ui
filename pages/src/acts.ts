/**
 * acts.ts: what can be done to the entries of a list: at each entry its
 * first press as a button and the rest in a menu, and above the list what can
 * be done to all that are ticked.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { enhanceMenu } from "../../src/overlays/menu/menu.js";
import { button, glyph, h, uid, type Child } from "./draw.js";
import { pressButton, pressesOf, sourceOf, type Asked, type EntryLook, type Row } from "./entry.js";
import type { Drawn } from "./icons.js";
import type { Page } from "./run.js";
import { inWindow } from "./window.js";

// ---- one entry ----

type Offered = ReturnType<typeof pressesOf>[number];
/** The press that stands at the entry, and those behind the menu: never at
 *  the entry one that takes something away. */
function split(all: readonly Offered[]): { first: Offered | undefined; rest: readonly Offered[] } {
  const first = all.find((x) => x.press.ask?.danger !== true);
  return { first, rest: all.filter((x) => x !== first) };
}

export interface Acts {
  /** Shared by all entries: the presses after the first, and the way to the
   *  entry's page elsewhere. */
  readonly menu: HTMLElement;
  /** What stands at the end of an entry. */
  readonly at: (row: Row, title: string, runs: boolean) => readonly Child[];
}
export function actsOf(
  page: Page,
  look: EntryLook,
  o: {
    /** The entry an opened menu belongs to. */
    readonly entry: (inside: Element) =>
      | {
          readonly row: Row;
          readonly title: string;
          readonly runs: boolean;
          readonly run: (nth: number) => void;
        }
      | undefined;
    readonly signal: AbortSignal;
  },
): Acts {
  const id = uid("more");
  const menu = h("div", { class: "cp-popover cp-menu", id, popover: "", role: "menu" });
  const item = (
    words: string,
    icon: Drawn | undefined,
    attrs: Record<string, string>,
  ): HTMLElement =>
    h(
      "button",
      { class: "cp-list-row", role: "menuitem", type: "button", ...attrs },
      icon !== undefined && glyph(icon),
      words,
    );
  enhanceMenu(menu, {
    signal: o.signal,
    onOpen: (opener) => {
      const e = o.entry(opener);
      if (e === undefined) {
        return;
      }
      menu.setAttribute("aria-label", page.say("page.more", { title: e.title }));
      const { rest } = split(pressesOf(page, look, e.row));
      const source = sourceOf(page, look, e.row);
      if (source !== false) {
        source.className = "cp-list-row";
        source.setAttribute("role", "menuitem");
        source.prepend(...source.querySelectorAll(".cp-icon")); // the menu's icons stand in one line
      }
      menu.replaceChildren(
        ...rest.map(({ press, nth }) =>
          item(page.say(press.word), press.icon, {
            "data-press": String(nth),
            ...(press.ask?.danger === true ? { "data-tone": "danger" } : {}),
            ...(e.runs ? { "aria-disabled": "true" } : {}),
          }),
        ),
        ...(source === false ? [] : [source]),
      );
    },
    onSelect: (chosen, opener) => {
      const nth = chosen.dataset["press"];
      if (nth !== undefined && opener !== null) {
        o.entry(opener)?.run(Number(nth));
      }
    },
  });
  return {
    menu,
    at: (row, title, runs) => {
      const { first, rest } = split(pressesOf(page, look, row));
      const source = sourceOf(page, look, row);
      if (rest.length === 0 && (first === undefined || source === false)) {
        return [
          first === undefined ? source : pressButton(page, first, title, { small: true, runs }),
        ];
      }
      const main = first !== undefined && pressButton(page, first, title, { small: true, runs });
      if (main !== false) {
        main.dataset["part"] = "primary"; // where it has no room, the menu holds it too
      }
      return [
        main,
        h(
          "button",
          {
            class: "cp-button",
            type: "button",
            "data-variant": "quiet",
            "data-size": "sm",
            "aria-label": page.say("page.more", { title }),
            popovertarget: id,
          },
          glyph("ellipsis"),
        ),
      ];
    },
  };
}

// ---- many entries ----

export interface Many {
  readonly word: string;
  readonly icon?: Drawn;
  readonly call: string;
  readonly ids: string;
  readonly of: string;
  readonly most: number;
  readonly and?: Readonly<Record<string, unknown>>;
  readonly ask?: Asked;
}
interface Answered {
  readonly done: number;
  readonly refused: readonly {
    readonly id: unknown;
    readonly code: string;
    readonly detail?: Readonly<Record<string, unknown>> | null;
  }[];
}
export interface Picking {
  /** Stands above the list while something is ticked. */
  readonly bar: HTMLElement;
  /** The tick at an entry. */
  readonly tick: (key: string, title: string) => HTMLElement;
  readonly has: (key: string) => boolean;
  /** Forgets the entries that are gone. */
  readonly only: (there: { has: (key: string) => boolean }) => void;
  /** Nothing can be done while the list waits for the answer to another
   *  question. */
  readonly rest: (on: boolean) => void;
}
/** How many refused entries are named one by one. */
const NAMED = 10;

export function picking(
  page: Page,
  many: readonly Many[],
  o: {
    readonly list: HTMLElement;
    readonly rows: () => ReadonlyMap<string, Row>;
    /** Whether more match than were loaded. */
    readonly more: () => boolean;
    readonly title: (row: Row) => string;
    /** Where it is said what was refused. */
    readonly trouble: HTMLElement;
    /** The entries whose press got no answer. */
    readonly lost: (keys: readonly string[]) => void;
    readonly again: () => Promise<void>;
    readonly heading: HTMLElement;
    readonly signal: AbortSignal;
  },
): Picking {
  const { say } = page.said;
  const chosen = new Set<string>();
  const offered = many.filter((m) => page.may(m.call));
  const count = h("span", { class: "cp-batch-count" });
  const all = button("", { small: true, quiet: true });
  const clear = button(say("many.clear"), { small: true });
  const buttons = offered.map((m, i) =>
    button("", { small: true, icon: m.icon, primary: i === 0 }),
  );
  const bar = h(
    "section",
    { class: "cp-batchbar", "aria-label": say("many.chosen_ones"), hidden: "" },
    count,
    all,
    clear,
    ...buttons,
  );
  let runs = false;
  const show = (): void => {
    const n = chosen.size;
    const held = bar.contains(document.activeElement);
    bar.hidden = n === 0;
    count.textContent = say("many.chosen", { count: n });
    const { size } = o.rows();
    all.hidden = n >= size;
    all.textContent = say(o.more() ? "many.loaded" : "many.all", { count: size });
    buttons.forEach((b, i) => {
      const words = say("many.do", { word: page.say(offered[i]?.word ?? ""), count: n });
      const last = b.lastChild;
      if (last?.nodeType === Node.TEXT_NODE) {
        last.nodeValue = words;
      } else {
        b.append(words);
      }
      b.toggleAttribute("aria-disabled", false);
      if (runs) {
        b.setAttribute("aria-disabled", "true");
      }
    });
    if (n === 0 && held) {
      o.heading.focus({ preventScroll: true });
    }
  };
  /** Makes the ticks on the page say what is chosen. */
  const mirror = (): void => {
    for (const box of o.list.querySelectorAll<HTMLInputElement>("[data-pick]")) {
      box.checked = chosen.has(box.dataset["pick"] ?? "");
    }
    show();
  };
  const none = (): void => {
    if (chosen.size > 0) {
      chosen.clear();
      mirror();
      announce(say("many.cleared"));
    }
  };
  o.list.addEventListener("change", (e) => {
    const box = e.target;
    const key = box instanceof HTMLInputElement ? box.dataset["pick"] : undefined;
    if (key === undefined || !(box instanceof HTMLInputElement)) {
      return;
    }
    if (box.checked) {
      chosen.add(key);
    } else {
      chosen.delete(key);
    }
    show();
  });
  const escape = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && chosen.size > 0 && document.querySelector(":popover-open") === null) {
      e.preventDefault();
      none();
    }
  };
  o.list.addEventListener("keydown", escape);
  bar.addEventListener("keydown", escape);
  clear.addEventListener("click", none);
  all.addEventListener("click", () => {
    for (const key of o.rows().keys()) {
      chosen.add(key);
    }
    mirror();
    clear.focus({ preventScroll: true }); // the button that was pressed is gone
    announce(count.textContent);
  });

  /** Sends the entries the person chose, part after part, and says what
   *  became of them. Those that were refused, and those that were not sent
   *  any more, stay chosen. */
  const run = async (m: Many, keys: readonly string[]): Promise<string | undefined> => {
    const not: string[] = []; // each with why
    let done = 0;
    let unknown = 0;
    let wrong: string | undefined;
    for (let i = 0; i < keys.length && wrong === undefined && unknown === 0; i += m.most) {
      const rows = o.rows();
      const part = keys.slice(i, i + m.most).filter((k) => rows.has(k));
      const byId = new Map(part.map((k) => [String(rows.get(k)?.[m.of]), k]));
      const a = await page.send(m.call, {
        body: { ...m.and, [m.ids]: part.map((k) => rows.get(k)?.[m.of]) },
      });
      if (a.ok) {
        const got = a.value as Answered;
        done += got.done;
        for (const k of part) {
          chosen.delete(k);
        }
        for (const r of got.refused) {
          const key = byId.get(String(r.id));
          const row = key === undefined ? undefined : rows.get(key);
          if (key !== undefined) {
            chosen.add(key);
          }
          const why = page.why({
            ok: false,
            code: r.code,
            refusal: { detail: r.detail ?? {} },
          } as never);
          not.push(say("many.one", { name: row === undefined ? String(r.id) : o.title(row), why }));
        }
      } else if (a.code === "no_answer") {
        unknown = part.length;
        o.lost(part);
        for (const k of part) {
          chosen.delete(k);
        }
      } else {
        wrong = page.why(a);
      }
    }
    o.trouble.replaceChildren();
    if (not.length === 0 && unknown === 0 && wrong === undefined) {
      announce(say("many.done", { count: done }));
      return undefined;
    }
    const more = not.length - NAMED;
    const head =
      not.length > 0
        ? say("many.partly", { done, refused: not.length })
        : say("many.stopped", { done });
    const lines = [
      ...not.slice(0, NAMED),
      ...(more > 0 ? [say("many.more", { count: more })] : []),
      ...(unknown > 0 ? [say("many.unknown", { count: unknown })] : []),
      ...(wrong === undefined ? [] : [wrong]),
      ...(unknown > 0 || wrong !== undefined ? [say("many.rest")] : []),
    ];
    o.trouble.append(notice("warning", head, { foot: lines }));
    announce([head, ...lines.slice(not.length)].join(" "), "assertive");
    return undefined;
  };
  buttons.forEach((b, i) => {
    const m = offered[i];
    if (m === undefined) {
      return;
    }
    b.addEventListener("click", () => {
      if (runs) {
        return;
      }
      runs = true; // one press, one call for each part
      show();
      const keys = [...chosen]; // what the question names is what is sent
      const values = { count: keys.length };
      const { ask } = m;
      const work =
        ask === undefined
          ? run(m, keys)
          : inWindow(page.said, {
              title: page.say(ask.title, values),
              body: () => [h("p", {}, page.say(ask.lead, values))],
              go: say("many.do", { word: page.say(m.word), ...values }),
              danger: ask.danger === true,
              send: () => run(m, keys),
            });
      void Promise.resolve(work)
        .then(o.again)
        .finally(() => {
          runs = false;
          mirror();
        });
    });
  });
  return {
    bar,
    tick: (key, title) => {
      const box = h("input", {
        class: "cp-checkbox",
        type: "checkbox",
        "data-pick": key,
        "aria-label": say("many.choose", { title }),
      });
      box.checked = chosen.has(key);
      return h("label", { "data-part": "select" }, box);
    },
    has: (key) => chosen.has(key),
    rest: (on) => {
      bar.inert = on;
    },
    only: (there) => {
      for (const key of [...chosen]) {
        if (!there.has(key)) {
          chosen.delete(key);
        }
      }
      mirror();
    },
  };
}
