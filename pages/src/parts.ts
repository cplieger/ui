/**
 * parts.ts: a page made of parts: one thing with its details, or an overview.
 * Each part stands on the answer of one call, is read again when that
 * changes, and fails by itself, without the rest of the page.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { button, failure, h, link, uid, type Child } from "./draw.js";
import {
  at,
  factsOf,
  foreign,
  lacking,
  pressed,
  pressButton,
  pressesOf,
  sourceOf,
  away,
  stateOf,
  unanswered,
  valuesOf,
  when,
  type EntryLook,
  type Fact,
  type Press,
  type Row,
} from "./entry.js";
import { enhanceMeter } from "../../src/data/meter/meter.js";
import { enhanceRelativeTime } from "../../src/data/relative-time/relative-time.js";
import { actsOf } from "./acts.js";
import { outside, place, type Place } from "./address.js";
import type { captions, CaptionsPart, Unsaved } from "./captions.js";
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
  readonly rows: readonly {
    readonly word: string;
    readonly field: string;
    readonly as?: "link";
  }[];
}
interface TextPart {
  readonly kind: "text";
  readonly heading: string;
  readonly field: string;
  readonly none: string;
  readonly as?: "markdown";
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
interface MetersPart {
  readonly kind: "meters";
  readonly heading: string;
  readonly of: string;
  readonly name: string;
  readonly have: string;
  readonly all: string;
  readonly none: string;
}
interface RowsPart extends EntryLook {
  readonly kind: "rows";
  readonly heading: string;
  readonly of: string;
  readonly none: string;
  readonly id: string;
  readonly title: string;
  readonly facts?: readonly Fact[];
  readonly when?: string;
  readonly opens?: { readonly screen: string; readonly id: string };
  readonly all?: Opens;
}
type Part =
  FactsPart | TextPart | FiguresPart | PairPart | RowsPart | ChartPart | CaptionsPart | MetersPart;

interface Spec extends Omit<EntryLook, "press"> {
  readonly path: string;
  readonly heading?: string;
  readonly back?: string;
  readonly read?: string;
  readonly title?: string;
  readonly facts?: readonly Fact[];
  readonly press?: readonly Press[];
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
  readonly work?: Unsaved;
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

/** An address of somebody else's as a link, or as text when a link may not
 *  lead there. */
function elsewhere(page: Page, v: unknown): Child {
  const to = typeof v === "string" ? outside(v) : undefined;
  if (to === undefined) {
    return written(page, undefined, v);
  }
  const { host, pathname } = new URL(to);
  return away(page, to, host + (pathname === "/" ? "" : pathname));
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
          h(
            "dd",
            {},
            r.as === "link"
              ? elsewhere(page, row[r.field])
              : written(page, fields[r.field], row[r.field]),
          ),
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

/** A text with its own headings, lists and code, as somebody else wrote it.
 *  The code that reads it comes only to pages that show one. */
function prosePart(page: Page, part: TextPart, signal: AbortSignal): Drawer {
  const none = h("p", { class: "cp-meta" }, page.say(part.none));
  const text = h("div", { class: "cp-prose" });
  let shown: string | undefined;
  const code = import("../../src/content/markdown/markdown.js");
  code.catch(() => undefined); // then it stands as it was written
  return {
    root: box(page.say(part.heading), h("div", { class: "cp-panel" }, none, text)),
    show: (row) => {
      const v = row[part.field];
      const now = typeof v === "string" ? v : "";
      none.hidden = now !== "";
      text.hidden = now === "";
      if (now === shown) {
        return; // whoever reads it keeps their place
      }
      shown = now;
      code.then(
        ({ renderMarkdown }) => {
          if (shown === now && !signal.aborted) {
            text.replaceChildren();
            // Its highest heading stands right under the part's own.
            const top = Math.min(
              ...[...now.matchAll(/^(#{1,6})\s/gm)].map((m) => m[1]?.length ?? 1),
            );
            const level = Number.isFinite(top) ? Math.max(1, 4 - top) : 3;
            renderMarkdown(text, foreign(now), { signal, headingLevel: level as 1 | 2 | 3 });
          }
        },
        () => {
          text.replaceChildren(h("pre", { class: "cp-page-text" }, foreign(now)));
        },
      );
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

function metersPart(page: Page, part: MetersPart, signal: AbortSignal): Drawer {
  const room = h("div", { class: "cp-stack" });
  const number = new Intl.NumberFormat(page.lang);
  return {
    root: box(page.say(part.heading), h("div", { class: "cp-panel" }, room)),
    show: (row, fields) => {
      const found = row[part.of];
      const shapes = page.shape(page.items(fields[part.of]));
      const all = (Array.isArray(found) ? found : []) as readonly Row[];
      room.replaceChildren(
        ...(all.length === 0 ? [h("p", { class: "cp-meta" }, page.say(part.none))] : []),
        ...all.map((x) => {
          const id = uid("meter");
          const { [part.have]: have, [part.all]: most } = x;
          const name = h("bdi", {}, String(valuesOf(page, shapes, x)[part.name] ?? ""));
          if (typeof have !== "number" || typeof most !== "number") {
            return h(
              "div",
              { class: "cp-meter" },
              h("span", { "data-part": "label" }, name),
              h("small", { "data-part": "words" }, page.say("page.not_counted")),
            );
          }
          const words = page.say("page.of", {
            have: number.format(have),
            all: number.format(most),
          });
          const meter = h(
            "meter",
            { id, min: "0", max: String(most), "aria-describedby": `${id}-words` },
            words,
          );
          meter.value = have;
          const one = h(
            "div",
            { class: "cp-meter" },
            h("label", { "data-part": "label", for: id }, name),
            h("div", { "data-part": "bar" }, meter),
            h("small", { "data-part": "words", id: `${id}-words` }, words),
          );
          enhanceMeter(one, { signal });
          return one;
        }),
      );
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
  const items = (): readonly Row[] => {
    const found = last?.row[part.of];
    return (Array.isArray(found) ? found : []) as readonly Row[];
  };
  const shapes = (): Fields => page.shape(page.items(last?.fields[part.of]));
  const run = (x: Row, nth: number): void => {
    const id = String(x[part.id]);
    const found = pressesOf(page, part, x).find((p) => p.nth === nth);
    if (found === undefined || running.has(id)) {
      return;
    }
    running.add(id); // one press, one call, however often this is drawn
    trouble.replaceChildren();
    draw();
    void pressed(page, found.press, valuesOf(page, shapes(), x), x, {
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
  };
  const titleOf = (x: Row): string => String(valuesOf(page, shapes(), x)[part.title] ?? "");
  const acts = actsOf(page, part, {
    entry: (inside) => {
      const at_ = [...room.querySelectorAll("li")].findIndex((li) => li.contains(inside));
      const row = items()[at_];
      return row === undefined
        ? undefined
        : {
            row,
            title: titleOf(row),
            runs: running.has(String(row[part.id])),
            run: (nth) => {
              run(row, nth);
            },
          };
    },
    signal,
  });
  room.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-press]") : null;
    const at_ = [...room.querySelectorAll("li")].findIndex((li) => li.contains(b));
    const row = items()[at_];
    if (b !== null && row !== undefined && b.getAttribute("aria-disabled") !== "true") {
      run(row, Number(b.dataset["press"]));
    }
  });
  const root = box(page.say(part.heading), trouble, room, acts.menu);
  if (all !== undefined) {
    root.append(
      h("div", {}, link(all, { class: "cp-button", "data-size": "sm" }, page.say("page.all"))),
    );
  }
  const draw = (): void => {
    if (last === undefined) {
      return;
    }
    const { row } = last;
    const now = items();
    const fields = shapes();
    keepFocus(room, () => {
      room.replaceChildren(
        now.length === 0
          ? h(
              "p",
              { class: "cp-meta" },
              page.say(lacking(page, row) === "" ? part.none : "list.none_read"),
            )
          : rows(now, (x) => {
              const id = String(x[part.id]);
              const values = valuesOf(page, fields, x);
              const title = String(values[part.title] ?? "");
              const to =
                part.opens === undefined
                  ? undefined
                  : page.at(part.opens.screen, String(x[part.opens.id]));
              const name = h("bdi", {}, title);
              const time = part.when !== undefined && when(x[part.when]);
              if (time !== false) {
                enhanceRelativeTime(time, { signal });
              }
              return {
                title: to === undefined ? name : link(to, { "data-open": "" }, name),
                facts: factsOf(page, fields, part.facts, x).join(" · "),
                end: h(
                  "span",
                  { class: "cp-cluster" },
                  lost.has(id) ? unanswered(page) : stateOf(page, fields, part, x),
                  time,
                ),
                act: lost.has(id) ? false : acts.at(x, title, running.has(id)),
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

/** The place of a video with captions. */
function captionsPart(
  page: Page,
  part: CaptionsPart,
  again: () => Promise<void>,
  signal: AbortSignal,
): Drawer {
  const room = h("div", {}, h("p", { class: "cp-meta" }, page.say("list.loading")));
  let made: ReturnType<typeof captions> | undefined;
  const code = import("./captions.js").then((m) => {
    made = m.captions(page, part, room, again, signal);
    return made;
  });
  code.catch(() => {
    room.replaceChildren(h("p", { class: "cp-meta" }, page.say("page.no_code")));
  });
  return {
    root: box(page.say(part.heading), room),
    show: (row) => {
      void code.then(
        ({ draw }) => {
          if (!signal.aborted) {
            draw(row);
          }
        },
        () => undefined,
      );
    },
    work: {
      unsaved: () => made?.unsaved() === true,
      leave: () => made?.leave() ?? Promise.resolve(true),
      drop: () => {
        made?.drop();
      },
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
      return part.as === "markdown" ? prosePart(page, part, signal) : textPart(page, part);
    case "figures":
      return figuresPart(page, part);
    case "pair":
      return pairPart(page, part);
    case "rows":
      return rowsPart(page, part, again, signal);
    case "meters":
      return metersPart(page, part, signal);
    case "captions":
      return captionsPart(page, part, again.read, signal);
    default:
      return chartPart(page, part, signal);
  }
}

interface Group {
  readonly root: HTMLElement;
  readonly read: () => Promise<void>;
  readonly work: readonly Unsaved[];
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
): Group {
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
  return {
    root: h("div", { class: "cp-page-sections" }, loading, trouble, room),
    read,
    work: drawers.flatMap((d) => (d.work === undefined ? [] : [d.work])),
  };
}

export const partsView: Draw<Screen> = (page, screen, _url, id, signal) => {
  const spec = screen as unknown as Spec;
  const { read: call } = spec;
  const back = spec.back === undefined ? undefined : page.app.screens[spec.back]?.path;
  const heading = spec.heading === undefined ? page.say("list.loading") : page.say(spec.heading);
  const s = sheet(page, heading, () => again(), back);
  s.meta.textContent = "";
  s.root.classList.replace("cp-page-form", "cp-page-parts");
  const groups: Group[] = [];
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
    const running = new Set<number>();
    const head = (row: Row): void => {
      newest = row;
      const values = valuesOf(page, shapes, row);
      const title = String(values[spec.title ?? ""] ?? "");
      s.heading.replaceChildren(h("bdi", {}, title));
      document.title = `${title} · ${page.app.name}`;
      s.meta.textContent = factsOf(page, shapes, spec.facts, row).join(" · ");
      const { edit } = spec;
      const change = edit === undefined ? undefined : page.at(edit.screen, id ?? "");
      const look: EntryLook = spec.state === undefined ? {} : { state: spec.state };
      keepFocus(s.tools, () => {
        s.tools.replaceChildren(
          ...[
            stateOf(page, shapes, look, row),
            ...pressesOf(page, { press: spec.press ?? [] }, row).map((x) => {
              const { press, nth } = x;
              const b = pressButton(page, x, title, { small: false, runs: running.has(nth) });
              b.addEventListener("click", () => {
                if (running.has(nth)) {
                  return;
                }
                running.add(nth); // one press, one call, however often this is drawn
                b.setAttribute("aria-disabled", "true");
                s.trouble.replaceChildren();
                void pressed(page, press, values, row, {
                  lost: () => {
                    s.complain(page.say("press.unanswered"));
                  },
                  again,
                  say: s.complain,
                }).finally(() => {
                  running.delete(nth);
                  if (!signal.aborted) {
                    head(newest);
                  }
                });
              });
              return b;
            }),
            sourceOf(page, spec.source === undefined ? {} : { source: spec.source }, row),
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
  const work = groups.flatMap((g) => g.work);
  return {
    root: s.root,
    title: spec.heading === undefined ? page.app.name : heading,
    unsaved: () => work.some((w) => w.unsaved()),
    leave: async () => {
      const [first, ...rest] = work.filter((w) => w.unsaved());
      const go = (await first?.leave()) !== false; // one question for the whole page
      if (go) {
        for (const w of rest) {
          w.drop();
        }
      }
      return go;
    },
  };
};
