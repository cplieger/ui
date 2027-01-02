/**
 * list.ts — the piece `list`, by ui's one list.
 * @module
 */

import { date } from "@cplieger/ui/format";
import { list as draw, textOf, type Column, type ListOptions, type Thing } from "@cplieger/ui/list";

import type { Act, ListPlan, Row, Shown, Term } from "../../plan.ts";
import type { Terms } from "../address.ts";
import { thingOf } from "../shown.ts";
import { at, holds, isMissing, plain, type Here } from "../values.ts";
import { editsOf } from "./edit.ts";
import { groupsOf } from "./groups.ts";
import { manyOf } from "./many.ts";
import { buttonsOf, thingsOf, type PieceMaker, type Site, type View } from "./piece.ts";

type Drawn = Parameters<ReturnType<typeof draw<unknown>>["show"]>[0];

export const list: PieceMaker<ListPlan> = (host, plan, site) => {
  const { app, read, set, turn, signal, retry, name } = site;
  let view: View = { here: {}, title: "", terms: {} };
  /** Further rows are on their way, and the list itself takes them. */
  let isAdding = false;
  const here = (row: unknown): Here => ({ ...view.here, row });
  /** What stood round each row when it came, in the order of coming. A person
   *  may still be changing one that has come anew since. */
  const came = new WeakMap<object, { readonly nth: number; readonly here: Here }>();
  let nth = 0;
  const oldest = (rows: readonly unknown[]): Here => {
    const { here } = rows
      .flatMap((one) => came.get(one as object) ?? [])
      .reduce((a, b) => (b.nth < a.nth ? b : a), { nth: Infinity, here: view.here });
    // What had not come by then is taken as it is now.
    const then = Object.entries(here.data ?? {}).filter(([, one]) => one !== undefined);
    return { ...here, data: { ...view.here.data, ...Object.fromEntries(then) } };
  };
  const one =
    (part: Shown | undefined) =>
    (row: unknown): Thing =>
      thingOf(part, here(row), app);
  const some =
    (parts: readonly Shown[] | undefined) =>
    (row: unknown): Thing =>
      thingsOf(parts, here(row), app);
  const { row, columns, go, mark, kinds, by, many, edit } = plan;
  /** What is different for rows of its kind. */
  const kindOf = (item: unknown) => {
    const kind = kinds && at(item, kinds.at);
    return isMissing(kind) || !Object.hasOwn(kinds?.of ?? {}, plain(kind))
      ? undefined
      : kinds?.of[plain(kind)];
  };
  const part =
    <K extends keyof Row>(name: K) =>
    (item: unknown): Row[K] | undefined =>
      (kindOf(item)?.row ?? row)?.[name];
  const parts = (name: "line" | "facts" | "state" | "end") => (item: unknown) =>
    some(part(name)(item))(item);
  const acts = (item: unknown): readonly Act[] => [
    ...(plan.acts ?? []),
    ...(kindOf(item)?.acts ?? []),
  ];
  const titleOf = (item: unknown): Thing =>
    one(columns?.find(({ title }) => title !== undefined)?.title ?? part("title")(item))(item);
  const key = (item: unknown): string =>
    JSON.stringify(plan.key.map((pointer) => at(item, pointer) ?? null));
  const edits =
    edit &&
    editsOf(edit, {
      here,
      key,
      came: oldest,
      changed: () => {
        made?.show(drawn());
      },
      site,
    });
  const order = read.terms.find(({ kind }) => kind === "order");
  const { turns } = read;

  const options: ListOptions<unknown> = {
    name,
    signal,
    retry,
    key,
    empty: thingOf(plan.empty, {}, app),
    ...((plan.acts ?? kinds) && {
      acts: (item) => buttonsOf(acts(item), here(item), site),
    }),
    ...(many && {
      many: manyOf(
        many,
        { here, came: oldest, acts, title: (item) => textOf(titleOf(item)) },
        site,
      ),
    }),
    ...(edits && { save: edits.save }),
    // A list with a title of its own stands under that, one without under the
    // page's.
    ...(by && { by: { ...groupsOf(by, edit, here, app), level: plan.title ? 3 : 2 } }),
    ...(row && {
      row: {
        title: (item) => one(part("title")(item))(item),
        lead: (item) => one(part("lead")(item))(item),
        line: parts("line"),
        facts: parts("facts"),
        state: parts("state"),
        end: parts("end"),
      },
    }),
    ...(columns && {
      columns: columns.map(({ label, title, value, line, sort }): Column<unknown> => {
        const field = edits?.field(value);
        return {
          head: app.words[label] ?? "",
          value: one(title ?? value),
          ...(line && { line: some(line) }),
          ...(title !== undefined && { kind: "title" }),
          ...(isNumber(value) && { kind: "number" }),
          ...(sort !== undefined && { sort }),
          ...(field && { field }),
        };
      }),
    }),
    ...((go ?? kinds) && {
      go: (item) => {
        const to = kindOf(item)?.go ?? go;
        return to && app.href(to, here(item));
      },
    }),
    ...(mark?.new && { fresh: (item) => holds(mark.new, here(item)) }),
    ...(mark?.old && { old: (item) => holds(mark.old, here(item)) }),
    ...(order && {
      order: ({ by, down }) => {
        set({ [order.name]: down ? `-${by}` : by }, false);
      },
    }),
    terms: (left) => {
      set(
        Object.fromEntries(
          unseen(site, view.terms)
            .filter((term) => !left.includes(term.name))
            .map((term) => [term.name, null]),
        ),
        false,
      );
    },
    // A table shows one page at a time, and every other list grows.
    ...(turns !== undefined
      ? { turn }
      : {
          more: async () => {
            isAdding = true;
            try {
              await view.more?.();
            } finally {
              isAdding = false;
            }
            return drawn();
          },
        }),
  };

  const drawn = (): Drawn => {
    const items = at(view.here.row, plan.rows);
    nth += 1;
    for (const item of Array.isArray(items) ? (items as readonly object[]) : []) {
      if (!came.has(item)) {
        came.set(item, { nth, here: view.here });
      }
    }
    const total = at(view.here.row, "/total");
    const sorted = order && (view.terms[order.name] ?? order.choices?.[0]?.value);
    return {
      set: view.set ?? "",
      ...(Array.isArray(items) && { items: items as readonly unknown[] }),
      ...(typeof total === "number" && { total }),
      ...(view.failed !== undefined && {
        failed:
          view.asOf === undefined
            ? view.failed
            : `${view.failed} ${asOfWords(date(view.asOf, "near"))}`,
      }),
      ...(typeof sorted === "string" && {
        order: { by: sorted.replace(/^-/u, ""), down: sorted.startsWith("-") },
      }),
      ...(turns !== undefined ? pageIn(view) : { more: view.more !== undefined }),
      terms: unseen(site, view.terms).map((term) => ({
        name: term.name,
        text: wordsOf(term, view.terms[term.name], app.words),
      })),
    };
  };

  let made: ReturnType<typeof draw<unknown>> | undefined;
  let about: string | undefined;
  return {
    show: (next) => {
      view = next;
      const now = JSON.stringify(next.here.path);
      if (made === undefined || now !== about) {
        // The page is about another thing: nothing that was chosen or changed
        // goes along.
        made = draw(host, options);
        about = now;
        isAdding = false;
      }
      if (!isAdding) {
        made.show(drawn());
      }
    },
  };
};

/** Which page of all rows an answer holds. */
const pageIn = ({ here: { row }, place = "" }: View): Pick<Drawn, "page"> => {
  const first = at(row, "/offset");
  const [before, after] = [at(row, "/prev_cursor"), at(row, "/next_cursor")];
  return {
    page: {
      at: place,
      first: typeof first === "number" ? first : 0,
      ...(typeof before === "string" && { before }),
      ...(typeof after === "string" && { after }),
    },
  };
};

const asOfWords = (time: string): string => `What you see is as of ${time}.`;

/** Numbers stand at the end of a column. */
const isNumber = (shown: Shown | undefined): boolean =>
  shown !== undefined &&
  "show" in shown &&
  ["count", "bytes", "duration", "percent"].includes(shown.show);

/** The terms in force that nothing else on the page shows, so that nothing is
 *  left out of a list without a word. */
const unseen = ({ read, seen }: Site, terms: Terms): readonly Term[] =>
  read.terms.filter(
    ({ name, kind }) => kind !== "order" && !seen.includes(name) && !isMissing(terms[name]),
  );

/** A term in words, such as "Kind: TV, Film". */
function wordsOf(
  { label, choices = [] }: Term,
  value: Terms[string] | undefined,
  words: Readonly<Record<string, string>>,
): string {
  const name = words[label] ?? "";
  const word = (one: string): string => {
    const key = choices.find((choice) => choice.value === one)?.words;
    return (key === undefined ? undefined : words[key]) ?? one;
  };
  if (value === true) {
    return name;
  }
  const values = Array.isArray(value) ? value : [String(value)];
  return `${name}: ${values.map(word).join(", ")}`;
}
