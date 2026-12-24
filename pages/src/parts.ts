/**
 * parts.ts: a page made of parts: one thing with its details, or an overview.
 * Each part stands on the answer of one call, is read again when that
 * changes, and fails by itself, without the rest of the page.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { place, type Place } from "./address.js";
import { button, failure, h, link, uid, type Child } from "./draw.js";
import {
  at,
  foreign,
  lacking,
  pressed,
  pressOf,
  stateOf,
  unanswered,
  valuesOf,
  when,
  type EntryLook,
  type Row,
} from "./entry.js";
import { enhanceRelativeTime } from "../../src/data/relative-time/relative-time.js";
import type { ChartPart } from "./charts.js";
import type { Drawn } from "./icons.js";
import type { From } from "./overview.js";
import type { Draw, Page } from "./run.js";
import type { Answer, Screen, Shape } from "./screens.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { keepFocus, rows, sheet } from "./sheet.js";

// ---- the parts, their types spent ----

interface Opens {
  readonly screen: string;
  readonly with?: Readonly<Record<string, string>>;
}
interface FactsPart {
  readonly kind: "facts";
  readonly heading: string;
  readonly rows: readonly { readonly word: string; readonly field: string }[];
}
interface TextPart {
  readonly kind: "text";
  readonly heading: string;
  readonly field: string;
  readonly none: string;
}
interface FiguresPart {
  readonly kind: "figures";
  readonly heading: string;
  readonly figures: readonly {
    readonly word: string;
    readonly help: string;
    readonly field: string;
    readonly opens?: Opens;
  }[];
}
interface PairPart {
  readonly kind: "pair";
  readonly heading: string;
  readonly left: { readonly field: string; readonly word: string };
  readonly right: { readonly field: string; readonly word: string };
  readonly rows: readonly { readonly word: string; readonly field: string }[];
}
interface RowsPart extends EntryLook {
  readonly kind: "rows";
  readonly heading: string;
  readonly of: string;
  readonly none: string;
  readonly id: string;
  readonly title: string;
  readonly facts?: readonly string[];
  readonly when?: string;
  readonly opens?: { readonly screen: string; readonly id: string };
  readonly all?: Opens;
}
type Part = FactsPart | TextPart | FiguresPart | PairPart | RowsPart | ChartPart;

interface Spec extends Omit<EntryLook, "press"> {
  readonly path: string;
  readonly heading?: string;
  readonly back?: string;
  readonly read?: string;
  readonly title?: string;
  readonly facts?: readonly string[];
  readonly press?: readonly NonNullable<EntryLook["press"]>[];
  readonly edit?: { readonly screen: string; readonly word: string };
  readonly icon?: Drawn;
  readonly parts: readonly (Part | From)[];
  readonly more?: readonly From[];
}
type Fields = Readonly<Record<string, Shape>>;
/** A part on the page: drawn once, then given what was read. */
interface Drawer {
  readonly root: HTMLElement;
  readonly show: (row: Row, fields: Fields) => void;
}

/** The address of a screen of the app, with a filter perhaps. */
function wayTo(page: Page, opens: Opens): Place | undefined {
  const path = page.app.screens[opens.screen]?.path;
  const query = new URLSearchParams(opens.with).toString();
  return path === undefined ? undefined : place(query === "" ? path : `${path}?${query}`);
}

/** A value written as what it is. */
function written(page: Page, s: Shape | undefined, v: unknown): Child {
  const { say } = page.said;
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) {
    return h("span", { class: "cp-meta" }, say("form.nothing"));
  }
  if (typeof v === "boolean") {
    return say(v ? "set.yes" : "set.no");
  }
  if (typeof v === "number") {
    return new Intl.NumberFormat(page.lang).format(v);
  }
  if (Array.isArray(v)) {
    return String(valuesOf(page, { v: s ?? {} }, { v })["v"]);
  }
  const text = typeof v === "string" ? v : JSON.stringify(v);
  if (s?.r !== undefined) {
    return page.word(s.r, foreign(text));
  }
  // A moment as the app writes it, never a text that only begins like one.
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(text)
    ? at(text, page.lang)
    : h("bdi", {}, foreign(text));
}

const box = (heading: string, ...kids: readonly Child[]): HTMLElement => {
  const id = uid("part");
  return h(
    "section",
    { class: "cp-stack", "aria-labelledby": id },
    h("h2", { id, tabindex: "-1" }, heading),
    ...kids,
  );
};

function factsPart(page: Page, part: FactsPart): Drawer {
  const list = h("dl", { class: "cp-facts" });
  return {
    root: box(page.say(part.heading), h("div", { class: "cp-panel" }, list)),
    show: (row, fields) => {
      list.replaceChildren(
        ...part.rows.flatMap((r) => [
          h("dt", {}, page.say(r.word)),
          h("dd", {}, written(page, fields[r.field], row[r.field])),
        ]),
      );
    },
  };
}

function textPart(page: Page, part: TextPart): Drawer {
  const heading = page.say(part.heading);
  const text = h("pre", { class: "cp-page-text", tabindex: "0", role: "group" });
  text.setAttribute("aria-label", heading);
  const none = h("p", { class: "cp-meta" }, page.say(part.none));
  return {
    root: box(heading, none, text),
    show: (row) => {
      const v = row[part.field];
      const now = typeof v === "string" ? foreign(v) : "";
      none.hidden = now !== "";
      text.hidden = now === "";
      if (text.textContent === now) {
        return;
      }
      // Whoever looks at its end stays there while it grows.
      const end = text.scrollHeight - text.scrollTop - text.clientHeight < 8;
      text.textContent = now;
      if (end) {
        text.scrollTop = text.scrollHeight;
      }
    },
  };
}

function figuresPart(page: Page, part: FiguresPart): Drawer {
  const grid = h("div", { class: "cp-grid cp-page-figures" });
  return {
    root: box(page.say(part.heading), grid),
    show: (row) => {
      keepFocus(grid, () => {
        grid.replaceChildren(
          ...part.figures.map((f) => {
            const words = page.say(f.word);
            const help = page.say(f.help);
            const v = row[f.field];
            const number =
              typeof v === "number"
                ? h("data", { value: String(v) }, new Intl.NumberFormat(page.lang).format(v))
                : h("span", {}, page.say("form.nothing"));
            const value = h("span", { "data-part": "value" }, number);
            const to = f.opens === undefined ? undefined : wayTo(page, f.opens);
            if (to !== undefined) {
              return link(
                to,
                { class: "cp-figure", "data-cp-tip": help },
                h("span", { "data-part": "label" }, words),
                " ",
                value,
              );
            }
            const about = h(
              "button",
              {
                type: "button",
                class: "cp-info",
                "data-cp-tip": help,
                "data-cp-tip-toggle": "",
              },
              h("span", { class: "cp-visually-hidden" }, page.say("page.about", { what: words })),
            );
            return h(
              "div",
              { class: "cp-figure" },
              h("span", { "data-part": "label" }, words, about),
              " ",
              value,
            );
          }),
        );
      });
    },
  };
}

function pairPart(page: Page, part: PairPart): Drawer {
  const body = h("tbody", {});
  const heading = page.say(part.heading);
  const id = uid("pair");
  const root = box(
    heading,
    h(
      "div",
      { class: "cp-panel", "data-flush": "" },
      h(
        "table",
        { class: "cp-table cp-page-pair", "aria-label": heading, id },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("td", {}),
            h("th", { scope: "col" }, page.say(part.left.word)),
            h("th", { scope: "col" }, page.say(part.right.word)),
          ),
        ),
        body,
      ),
    ),
  );
  const inner = (v: unknown): Row => (typeof v === "object" && v !== null ? (v as Row) : {});
  return {
    root,
    show: (row, fields) => {
      const [l, r] = [inner(row[part.left.field]), inner(row[part.right.field])];
      const left = page.shape(fields[part.left.field]);
      const right = page.shape(fields[part.right.field]);
      body.replaceChildren(
        ...part.rows.map((x) => {
          const other = JSON.stringify(l[x.field]) !== JSON.stringify(r[x.field]);
          return h(
            "tr",
            { "data-differs": other ? "" : undefined },
            h("th", { scope: "row" }, page.say(x.word)),
            h("td", {}, written(page, left[x.field], l[x.field])),
            h(
              "td",
              {},
              written(page, right[x.field], r[x.field]),
              other && h("span", { class: "cp-visually-hidden" }, `, ${page.say("page.differs")}`),
            ),
          );
        }),
      );
    },
  };
}

function rowsPart(
  page: Page,
  part: RowsPart,
  again: { readonly call: string; readonly read: () => Promise<void> },
  signal: AbortSignal,
): Drawer {
  const room = h("div", {});
  const trouble = h("div", {});
  const all = part.all === undefined ? undefined : wayTo(page, part.all);
  const lost = new Set<string>(); // a press got no answer, and nothing was read since
  const running = new Set<string>();
  let last: { row: Row; fields: Fields } | undefined;
  const root = box(page.say(part.heading), trouble, room);
  if (all !== undefined) {
    root.append(h("div", {}, link(all, { class: "cp-link-pill" }, page.say("page.all"))));
  }
  const draw = (): void => {
    if (last === undefined) {
      return;
    }
    const { row, fields } = last;
    const found = row[part.of];
    const items = (Array.isArray(found) ? found : []) as readonly Row[];
    const shapes = page.shape(page.items(fields[part.of]));
    keepFocus(room, () => {
      room.replaceChildren(
        items.length === 0
          ? h(
              "p",
              { class: "cp-meta" },
              page.say(lacking(page, row) === "" ? part.none : "list.none_read"),
            )
          : rows(items, (x) => {
              const id = String(x[part.id]);
              const values = valuesOf(page, shapes, x);
              const title = String(values[part.title] ?? "");
              const to =
                part.opens === undefined
                  ? undefined
                  : page.at(part.opens.screen, String(x[part.opens.id]));
              const name = h("bdi", {}, title);
              const press = !lost.has(id) && pressOf(page, part, x, title, true, running.has(id));
              if (press !== false) {
                press.addEventListener("click", () => {
                  if (running.has(id)) {
                    return;
                  }
                  running.add(id); // one press, one call, however often this is drawn
                  press.setAttribute("aria-disabled", "true");
                  trouble.replaceChildren();
                  void pressed(page, part, x, {
                    lost: () => lost.add(id),
                    again: again.read,
                    say: (words) => {
                      trouble.replaceChildren(h("p", { class: "cp-field-error" }, words));
                      announce(words, "assertive");
                    },
                  }).finally(() => {
                    running.delete(id);
                    draw();
                  });
                });
              }
              const time = part.when !== undefined && when(x[part.when]);
              if (time !== false) {
                enhanceRelativeTime(time, { signal });
              }
              return {
                title: to === undefined ? name : link(to, { "data-open": "" }, name),
                facts: (part.facts ?? []).map((w) => page.say(w, values)).join(" · "),
                end: h(
                  "span",
                  { class: "cp-cluster" },
                  lost.has(id) ? unanswered(page) : stateOf(page, shapes, part, x),
                  time,
                ),
                act: press,
              };
            }),
      );
    });
  };
  return {
    root,
    show: (row, fields) => {
      last = { row, fields };
      lost.clear();
      draw();
    },
  };
}

/** The numbers of a chart whose code did not come. */
function plain(page: Page, part: ChartPart, row: Row, fields: Fields): HTMLElement {
  const found = row[part.of];
  const shapes = page.shape(page.items(fields[part.of]));
  const days = "every" in part && part.every === "day";
  const [first, values] = "at" in part ? [part.at, part.values] : [part.name, [part.value]];
  return h(
    "table",
    { class: "cp-table", "aria-label": page.say(part.heading) },
    h(
      "thead",
      {},
      h(
        "tr",
        {},
        h("td", {}),
        ...values.map((v) => h("th", { scope: "col", "data-col": "num" }, page.say(v.word))),
      ),
    ),
    h(
      "tbody",
      {},
      ...((Array.isArray(found) ? found : []) as readonly Row[]).map((r) =>
        h(
          "tr",
          {},
          h(
            "th",
            { scope: "row" },
            days ? String(r[first]).slice(0, 10) : written(page, shapes[first], r[first]),
          ),
          ...values.map((v) =>
            h(
              "td",
              { "data-col": "num" },
              r[v.field] == null
                ? h("span", { class: "cp-meta" }, page.say("page.not_counted"))
                : written(page, shapes[v.field], r[v.field]),
            ),
          ),
        ),
      ),
    ),
  );
}

/** The place of a chart. Its code comes only to pages that have one. */
function chartPart(page: Page, part: ChartPart, signal: AbortSignal): Drawer {
  const heading = page.say(part.heading);
  const say = (words: string): readonly HTMLElement[] => [
    h("h2", {}, heading),
    h("p", { class: "cp-meta" }, words),
  ];
  const root = h("section", { class: "cp-panel", "aria-label": heading });
  root.append(...say(page.say("list.loading")));
  const code = import("./charts.js").then((m) => m.chart(page, part, root, signal));
  code.catch(() => undefined); // said once there are numbers to show instead
  return {
    root,
    show: (row, fields) => {
      void code.then(
        (draw) => {
          if (!signal.aborted) {
            draw(row, fields);
          }
        },
        () => {
          root.replaceChildren(...say(page.say("page.no_chart")), plain(page, part, row, fields));
        },
      );
    },
  };
}

function drawerOf(
  page: Page,
  part: Part,
  again: { readonly call: string; readonly read: () => Promise<void> },
  signal: AbortSignal,
): Drawer {
  switch (part.kind) {
    case "facts":
      return factsPart(page, part);
    case "text":
      return textPart(page, part);
    case "figures":
      return figuresPart(page, part);
    case "pair":
      return pairPart(page, part);
    case "rows":
      return rowsPart(page, part, again, signal);
    default:
      return chartPart(page, part, signal);
  }
}

/** Parts that stand on one call: its own place, its own failure. */
function group(
  page: Page,
  call: string,
  parts: readonly Part[],
  ask: () => Promise<Answer>,
  signal: AbortSignal,
  shown?: (row: Row) => void,
  failed?: (words: string) => void,
): { readonly root: HTMLElement; readonly read: () => Promise<void> } {
  const trouble = h("div", {});
  const room = h("div", { class: "cp-page-sections", hidden: "" });
  const loading = h("p", { class: "cp-meta" }, page.say("list.loading"));
  let turn = 0; // which reading counts: only the newest
  const read = async (): Promise<void> => {
    const mine = ++turn;
    const a = await ask();
    if (signal.aborted || mine !== turn) {
      return;
    }
    loading.remove();
    if (!a.ok) {
      const again = button(page.say("page.again"), { icon: "refresh-cw" });
      again.addEventListener("click", () => void read());
      // What was read before stays, and says that it may be old.
      const words = page.say(room.hidden ? "page.failed" : "page.old");
      const now = failure(words, page.why(a), again);
      if (trouble.firstElementChild?.isEqualNode(now) !== true) {
        // Said once; a button under a finger is not taken away by the next try.
        trouble.replaceChildren(now);
        announce(`${words} ${page.why(a)}`);
      }
      if (room.hidden) {
        failed?.(page.why(a));
      }
      return;
    }
    const row = a.value as Row;
    const less = lacking(page, row);
    trouble.replaceChildren(...(less === "" ? [] : [notice("warning", less)]));
    room.hidden = false;
    shown?.(row);
    const fields = page.shape(page.app.api.CALLS[call]?.out);
    for (const d of drawers) {
      d.show(row, fields);
    }
  };
  const drawers = parts.map((p) => drawerOf(page, p, { call, read }, signal));
  room.append(...drawers.map((d) => d.root));
  page.hear(call, () => void read(), signal);
  return { root: h("div", { class: "cp-page-sections" }, loading, trouble, room), read };
}

export const partsView: Draw<Screen> = (page, screen, _url, id, signal) => {
  const spec = screen as unknown as Spec;
  const { read: call } = spec;
  const back = spec.back === undefined ? undefined : page.app.screens[spec.back]?.path;
  const heading = spec.heading === undefined ? page.say("list.loading") : page.say(spec.heading);
  const s = sheet(page, heading, () => again(), back);
  s.meta.textContent = "";
  s.root.classList.replace("cp-page-form", "cp-page-parts");
  const groups: { readonly root: HTMLElement; readonly read: () => Promise<void> }[] = [];
  const again = async (): Promise<void> => {
    await Promise.all(groups.map((g) => g.read()));
  };
  const own = (x: From): (() => Promise<Answer>) => {
    const input = Object.fromEntries(
      Object.entries(x.input).map(([k, v]) => [k, v === ":id" ? id : v]),
    );
    return () => page.send(x.call, input, { signal });
  };
  if (call !== undefined) {
    const shapes = page.shape(page.app.api.CALLS[call]?.out);
    let newest: Row = {};
    const running = new Set<string>();
    const head = (row: Row): void => {
      newest = row;
      const values = valuesOf(page, shapes, row);
      const title = String(values[spec.title ?? ""] ?? "");
      s.heading.replaceChildren(h("bdi", {}, title));
      document.title = `${title} · ${page.app.name}`;
      s.meta.textContent = (spec.facts ?? []).map((w) => page.say(w, values)).join(" · ");
      const { edit } = spec;
      const change = edit === undefined ? undefined : page.at(edit.screen, id ?? "");
      const look: EntryLook = spec.state === undefined ? {} : { state: spec.state };
      keepFocus(s.tools, () => {
        s.tools.replaceChildren(
          ...[
            stateOf(page, shapes, look, row),
            ...(spec.press ?? []).map((press) => {
              const b = pressOf(page, { press }, row, title, false, running.has(press.call));
              if (b !== false) {
                b.addEventListener("click", () => {
                  if (running.has(press.call)) {
                    return;
                  }
                  running.add(press.call); // one press, one call, however often this is drawn
                  b.setAttribute("aria-disabled", "true");
                  s.trouble.replaceChildren();
                  void pressed(page, { press }, row, {
                    lost: () => {
                      s.complain(page.say("press.unanswered"));
                    },
                    again,
                    say: s.complain,
                  }).finally(() => {
                    running.delete(press.call);
                    if (!signal.aborted) {
                      head(newest);
                    }
                  });
                });
              }
              return b;
            }),
            change !== undefined &&
              edit !== undefined &&
              link(change, { class: "cp-button" }, page.say(edit.word)),
          ].filter((x) => typeof x === "object"),
        );
      });
    };
    groups.push(
      group(
        page,
        call,
        spec.parts as readonly Part[],
        () => page.send(call, { id }, { signal }),
        signal,
        head,
        (why) => {
          s.heading.textContent = why;
        },
      ),
    );
  }
  const others = [
    ...(call === undefined ? (spec.parts as readonly From[]) : []),
    ...(spec.more ?? []),
  ];
  for (const x of others) {
    if (page.may(x.call)) {
      groups.push(group(page, x.call, x.parts as readonly Part[], own(x), signal));
    }
  }
  s.room.append(...groups.map((g) => g.root));
  void again();
  return { root: s.root, title: spec.heading === undefined ? page.app.name : heading };
};
